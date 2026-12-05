import type { Db } from './db.js';

// SQL portátil (SQLite e Postgres). Datas em epoch ms (INTEGER/BIGINT).
const TABLES = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE,
    google_sub TEXT UNIQUE,
    password_hash TEXT,
    nickname TEXT NOT NULL,
    gender TEXT NOT NULL DEFAULT 'unspecified',
    birth_date TEXT NOT NULL,
    country TEXT NOT NULL DEFAULT 'BR',
    bio TEXT NOT NULL DEFAULT '',
    avatar_url TEXT,
    lat DOUBLE PRECISION,
    lng DOUBLE PRECISION,
    is_creator INTEGER NOT NULL DEFAULT 0,
    call_price INTEGER NOT NULL DEFAULT 60,
    coins INTEGER NOT NULL DEFAULT 0,
    earnings INTEGER NOT NULL DEFAULT 0,
    vip_until BIGINT NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'offline',
    banned INTEGER NOT NULL DEFAULT 0,
    last_seen BIGINT NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS refresh_tokens (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
    token_hash TEXT NOT NULL UNIQUE, expires_at BIGINT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS photos (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
    url TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS interests (id TEXT PRIMARY KEY, label TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS user_interests (
    user_id TEXT NOT NULL REFERENCES users(id), interest_id TEXT NOT NULL REFERENCES interests(id),
    PRIMARY KEY (user_id, interest_id)
  )`,
  `CREATE TABLE IF NOT EXISTS follows (
    follower_id TEXT NOT NULL REFERENCES users(id), followee_id TEXT NOT NULL REFERENCES users(id),
    created_at BIGINT NOT NULL, PRIMARY KEY (follower_id, followee_id)
  )`,
  `CREATE TABLE IF NOT EXISTS blocks (
    blocker_id TEXT NOT NULL REFERENCES users(id), blocked_id TEXT NOT NULL REFERENCES users(id),
    created_at BIGINT NOT NULL, PRIMARY KEY (blocker_id, blocked_id)
  )`,
  `CREATE TABLE IF NOT EXISTS reports (
    id TEXT PRIMARY KEY, reporter_id TEXT NOT NULL REFERENCES users(id),
    target_user_id TEXT NOT NULL REFERENCES users(id), reason TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '', context TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open',
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL,
    sender_id TEXT NOT NULL REFERENCES users(id), recipient_id TEXT NOT NULL REFERENCES users(id),
    body TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'text', read_at BIGINT, created_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS ledger (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL, amount INTEGER NOT NULL, balance_after INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'coins', ref TEXT, idem_key TEXT UNIQUE, created_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ledger_user ON ledger(user_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS gifts (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL, icon TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS gift_sends (
    id TEXT PRIMARY KEY, gift_id TEXT NOT NULL REFERENCES gifts(id),
    sender_id TEXT NOT NULL REFERENCES users(id), recipient_id TEXT NOT NULL REFERENCES users(id),
    context TEXT NOT NULL, context_id TEXT, price INTEGER NOT NULL, created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS calls (
    id TEXT PRIMARY KEY, caller_id TEXT NOT NULL REFERENCES users(id), callee_id TEXT NOT NULL REFERENCES users(id),
    room TEXT NOT NULL, state TEXT NOT NULL, price_per_min INTEGER NOT NULL,
    free_seconds_left INTEGER NOT NULL DEFAULT 0, billed_minutes INTEGER NOT NULL DEFAULT 0,
    coins_spent INTEGER NOT NULL DEFAULT 0, created_at BIGINT NOT NULL,
    answered_at BIGINT, ended_at BIGINT, end_reason TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS lives (
    id TEXT PRIMARY KEY, host_id TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL,
    room TEXT NOT NULL, state TEXT NOT NULL, viewers INTEGER NOT NULL DEFAULT 0,
    peak_viewers INTEGER NOT NULL DEFAULT 0, started_at BIGINT NOT NULL, ended_at BIGINT
  )`,
  `CREATE TABLE IF NOT EXISTS purchases (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), package_id TEXT NOT NULL,
    provider TEXT NOT NULL, provider_ref TEXT UNIQUE, payment_intent TEXT, coins INTEGER NOT NULL, amount_cents INTEGER NOT NULL,
    currency TEXT NOT NULL, status TEXT NOT NULL, created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS stripe_events (
    id TEXT PRIMARY KEY, type TEXT NOT NULL, created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS checkins (
    user_id TEXT NOT NULL REFERENCES users(id), day TEXT NOT NULL, streak INTEGER NOT NULL,
    PRIMARY KEY (user_id, day)
  )`,
  `CREATE TABLE IF NOT EXISTS mission_progress (
    user_id TEXT NOT NULL REFERENCES users(id), day TEXT NOT NULL, mission_id TEXT NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0, claimed INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, day, mission_id)
  )`,
  `CREATE TABLE IF NOT EXISTS call_passes (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), seconds INTEGER NOT NULL,
    used INTEGER NOT NULL DEFAULT 0, expires_at BIGINT NOT NULL, created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS payouts (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), amount INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'requested', created_at BIGINT NOT NULL
  )`,
];

// Colunas acrescentadas depois da primeira versão (bancos já existentes precisam de ALTER).
const COLUMNS: [table: string, column: string, ddl: string][] = [
  ['purchases', 'payment_intent', 'TEXT'],
];

async function addColumnIfMissing(db: Db, table: string, column: string, ddl: string) {
  try {
    await db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  } catch (e) {
    const msg = String((e as Error).message);
    if (!/duplicate column|already exists/i.test(msg)) throw e;
  }
}

export async function migrate(db: Db): Promise<void> {
  for (const sql of TABLES) await db.run(sql);
  for (const [t, c, d] of COLUMNS) await addColumnIfMissing(db, t, c, d);
  await db.run(`CREATE INDEX IF NOT EXISTS idx_purchases_pi ON purchases(payment_intent)`);
}

export const GIFT_SEED = [
  { id: 'rose', name: 'Rosa', price: 10, icon: '🌹' },
  { id: 'coffee', name: 'Café', price: 20, icon: '☕' },
  { id: 'heart', name: 'Coração', price: 50, icon: '💖' },
  { id: 'cake', name: 'Bolo', price: 100, icon: '🎂' },
  { id: 'rocket', name: 'Foguete', price: 500, icon: '🚀' },
  { id: 'crown', name: 'Coroa', price: 1000, icon: '👑' },
];

export const INTEREST_SEED = ['Música', 'Viagens', 'Games', 'Filmes', 'Esportes', 'Culinária', 'Arte', 'Tecnologia', 'Idiomas', 'Fitness', 'Livros', 'Pets'];

export async function seed(db: Db): Promise<void> {
  for (const [i, g] of GIFT_SEED.entries()) {
    await db.run(
      `INSERT INTO gifts (id,name,price,icon,position) VALUES (?,?,?,?,?) ON CONFLICT (id) DO NOTHING`,
      [g.id, g.name, g.price, g.icon, i],
    );
  }
  for (const label of INTEREST_SEED) {
    await db.run(`INSERT INTO interests (id,label) VALUES (?,?) ON CONFLICT (id) DO NOTHING`, [label.toLowerCase(), label]);
  }
}
