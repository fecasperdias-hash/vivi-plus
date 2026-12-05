import type { Db } from './db.js';
import { HttpError, id, now } from './util.js';

export type LedgerKind =
  | 'purchase' | 'gift_sent' | 'gift_received' | 'call_charge' | 'call_earning'
  | 'checkin' | 'mission' | 'points_redeem' | 'payout' | 'refund' | 'bonus';

/** Move moedas (compra/gasto) com lançamento no livro-razão. Nunca deixa o saldo negativo. */
export async function adjustCoins(
  db: Db, userId: string, delta: number, kind: LedgerKind, ref?: string, idemKey?: string,
): Promise<number> {
  return db.tx(async (t) => {
    if (idemKey) {
      const dup = await t.get<{ balance_after: number }>(`SELECT balance_after FROM ledger WHERE idem_key = ?`, [idemKey]);
      if (dup) return Number(dup.balance_after);
    }
    const r = await t.run(
      `UPDATE users SET coins = coins + ? WHERE id = ? AND coins + ? >= 0`, [delta, userId, delta]);
    if (!r.changes) throw new HttpError(402, 'insufficient_coins');
    const u = await t.get<{ coins: number }>(`SELECT coins FROM users WHERE id = ?`, [userId]);
    const bal = Number(u!.coins);
    await t.run(
      `INSERT INTO ledger (id,user_id,kind,amount,balance_after,currency,ref,idem_key,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      [id(), userId, kind, delta, bal, 'coins', ref ?? null, idemKey ?? null, now()]);
    return bal;
  });
}

/** Ganhos de criador (separados das moedas de compra; só saem via repasse). */
export async function creditEarnings(db: Db, userId: string, amount: number, kind: LedgerKind, ref?: string): Promise<void> {
  if (amount <= 0) return;
  await db.tx(async (t) => {
    await t.run(`UPDATE users SET earnings = earnings + ? WHERE id = ?`, [amount, userId]);
    const u = await t.get<{ earnings: number }>(`SELECT earnings FROM users WHERE id = ?`, [userId]);
    await t.run(
      `INSERT INTO ledger (id,user_id,kind,amount,balance_after,currency,ref,created_at) VALUES (?,?,?,?,?,?,?,?)`,
      [id(), userId, kind, amount, Number(u!.earnings), 'earnings', ref ?? null, now()]);
  });
}
