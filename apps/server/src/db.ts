import { createRequire } from 'node:module';
import type { DatabaseSync as DatabaseSyncT } from 'node:sqlite';
import pg from 'pg';

// Carregado via require: bundlers como o Vite não conhecem o módulo embutido `node:sqlite`.
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');

export type Row = Record<string, any>;
export type Param = string | number | null | bigint;

export interface Db {
  get<T = Row>(sql: string, params?: Param[]): Promise<T | undefined>;
  all<T = Row>(sql: string, params?: Param[]): Promise<T[]>;
  run(sql: string, params?: Param[]): Promise<{ changes: number }>;
  /** Executa fn numa transação; rollback se lançar. */
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  dialect: 'sqlite' | 'postgres';
}

class SqliteDb implements Db {
  dialect = 'sqlite' as const;
  private chain: Promise<unknown> = Promise.resolve();
  constructor(private h: DatabaseSyncT, private inTx = false) {}
  async get<T>(sql: string, p: Param[] = []) { return this.h.prepare(sql).get(...p) as T | undefined; }
  async all<T>(sql: string, p: Param[] = []) { return this.h.prepare(sql).all(...p) as T[]; }
  async run(sql: string, p: Param[] = []) { return { changes: Number(this.h.prepare(sql).run(...p).changes) }; }
  async tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
    if (this.inTx) return fn(this);
    const exec = async () => {
      this.h.exec('BEGIN IMMEDIATE');
      try {
        const r = await fn(new SqliteDb(this.h, true));
        this.h.exec('COMMIT');
        return r;
      } catch (e) {
        this.h.exec('ROLLBACK');
        throw e;
      }
    };
    const next = this.chain.then(exec, exec);
    this.chain = next.catch(() => undefined);
    return next;
  }
  async close() { this.h.close(); }
}

// BIGINT (int8) e COUNT(*) voltam como string no driver; todos os nossos valores cabem em Number (epoch ms, contagens).
pg.types.setTypeParser(20, (v) => Number(v));

const toPg = (sql: string) => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };

class PgDb implements Db {
  dialect = 'postgres' as const;
  constructor(private q: pg.Pool | pg.PoolClient, private pool?: pg.Pool) {}
  async get<T>(sql: string, p: Param[] = []) { return (await this.q.query(toPg(sql), p as any[])).rows[0] as T | undefined; }
  async all<T>(sql: string, p: Param[] = []) { return (await this.q.query(toPg(sql), p as any[])).rows as T[]; }
  async run(sql: string, p: Param[] = []) { return { changes: (await this.q.query(toPg(sql), p as any[])).rowCount ?? 0 }; }
  async tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
    if (!this.pool) return fn(this);
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      const r = await fn(new PgDb(c));
      await c.query('COMMIT');
      return r;
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally { c.release(); }
  }
  async close() { await this.pool?.end(); }
}

export async function openDb(url: string): Promise<Db> {
  if (url.startsWith('postgres://') || url.startsWith('postgresql://')) {
    const pool = new pg.Pool({ connectionString: url });
    return new PgDb(pool, pool);
  }
  const file = url.replace(/^sqlite:/, '');
  const h = new DatabaseSync(file === ':memory:' ? ':memory:' : file);
  h.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  return new SqliteDb(h);
}
