import type { Ctx } from '../ctx.js';
import { HttpError, now } from '../util.js';
import { adjustCoins } from '../wallet.js';

export interface Package {
  id: string; type: 'coins' | 'vip'; coins: number; bonus: number; vipDays: number; amountCents: number; currency: 'BRL';
}

export const PACKAGES: Package[] = [
  { id: 'coins_400', type: 'coins', coins: 400, bonus: 0, vipDays: 0, amountCents: 1490, currency: 'BRL' },
  { id: 'coins_750', type: 'coins', coins: 750, bonus: 50, vipDays: 0, amountCents: 2490, currency: 'BRL' },
  { id: 'coins_1500', type: 'coins', coins: 1500, bonus: 150, vipDays: 0, amountCents: 4790, currency: 'BRL' },
  { id: 'coins_3000', type: 'coins', coins: 3000, bonus: 400, vipDays: 0, amountCents: 9790, currency: 'BRL' },
  { id: 'vip_week', type: 'vip', coins: 0, bonus: 0, vipDays: 7, amountCents: 4990, currency: 'BRL' },
  { id: 'vip_month', type: 'vip', coins: 0, bonus: 0, vipDays: 30, amountCents: 14990, currency: 'BRL' },
  { id: 'vip_quarter', type: 'vip', coins: 0, bonus: 0, vipDays: 90, amountCents: 34990, currency: 'BRL' },
];

export interface PurchaseRow {
  id: string; user_id: string; package_id: string; provider: string; provider_ref: string | null;
  payment_intent: string | null; coins: number; amount_cents: number; currency: string; status: string;
}

export const getPurchase = (ctx: Ctx, purchaseId: string) =>
  ctx.db.get<PurchaseRow>(`SELECT * FROM purchases WHERE id = ?`, [purchaseId]);

/**
 * Efetiva uma compra paga. Atômico: a marca "paid" e o crédito acontecem na mesma transação,
 * então uma falha no meio desfaz tudo e o reenvio do webhook consegue concluir.
 */
export async function fulfillPurchase(ctx: Ctx, purchaseId: string, paymentIntent?: string | null): Promise<void> {
  await ctx.db.tx(async (t) => {
    const p = await t.get<PurchaseRow>(`SELECT * FROM purchases WHERE id = ?`, [purchaseId]);
    if (!p) throw new HttpError(404, 'purchase_not_found');
    if (p.status === 'paid') return;
    if (p.status === 'refunded' || p.status === 'disputed') return; // nunca "ressuscita" compra revertida
    const pkg = PACKAGES.find((x) => x.id === p.package_id);
    if (!pkg) throw new HttpError(500, 'unknown_package');
    const claimed = await t.run(
      `UPDATE purchases SET status = 'paid', payment_intent = COALESCE(?, payment_intent) WHERE id = ? AND status NOT IN ('paid','refunded','disputed')`,
      [paymentIntent ?? null, purchaseId]);
    if (!claimed.changes) return;
    if (pkg.type === 'coins') {
      await adjustCoins(t, p.user_id, pkg.coins + pkg.bonus, 'purchase', purchaseId, `purchase:${purchaseId}`);
    } else {
      const u = await t.get<{ vip_until: number }>(`SELECT vip_until FROM users WHERE id = ?`, [p.user_id]);
      const base = Math.max(now(), Number(u!.vip_until));
      await t.run(`UPDATE users SET vip_until = ? WHERE id = ?`, [base + pkg.vipDays * 86_400_000, p.user_id]);
    }
  });
}

/**
 * Reverte uma compra paga (estorno ou disputa): retira as moedas que ainda existem no saldo
 * (nunca deixa o saldo negativo) ou o período de VIP. Idempotente.
 * Retorna quantas moedas foram retiradas e quantas ficaram sem poder ser retiradas (já gastas).
 */
export async function reversePurchase(
  ctx: Ctx, purchaseId: string, newStatus: 'refunded' | 'disputed',
): Promise<{ reversed: boolean; clawedBack: number; shortfall: number }> {
  return ctx.db.tx(async (t) => {
    const p = await t.get<PurchaseRow>(`SELECT * FROM purchases WHERE id = ?`, [purchaseId]);
    if (!p) throw new HttpError(404, 'purchase_not_found');
    const r = await t.run(`UPDATE purchases SET status = ? WHERE id = ? AND status = 'paid'`, [newStatus, purchaseId]);
    if (!r.changes) {
      // Disputa depois de estorno (ou o contrário) não reverte duas vezes; só registra o estado mais grave.
      if (p.status === 'refunded' && newStatus === 'disputed') await t.run(`UPDATE purchases SET status = 'disputed' WHERE id = ?`, [purchaseId]);
      return { reversed: false, clawedBack: 0, shortfall: 0 };
    }
    const pkg = PACKAGES.find((x) => x.id === p.package_id);
    if (!pkg) throw new HttpError(500, 'unknown_package');
    if (pkg.type === 'coins') {
      const total = pkg.coins + pkg.bonus;
      const u = await t.get<{ coins: number }>(`SELECT coins FROM users WHERE id = ?`, [p.user_id]);
      const take = Math.min(total, Number(u?.coins ?? 0));
      if (take > 0) await adjustCoins(t, p.user_id, -take, 'refund', purchaseId, `reverse:${purchaseId}`);
      return { reversed: true, clawedBack: take, shortfall: total - take };
    }
    const u = await t.get<{ vip_until: number }>(`SELECT vip_until FROM users WHERE id = ?`, [p.user_id]);
    const next = Math.max(now(), Number(u!.vip_until) - pkg.vipDays * 86_400_000);
    await t.run(`UPDATE users SET vip_until = ? WHERE id = ?`, [next, p.user_id]);
    return { reversed: true, clawedBack: 0, shortfall: 0 };
  });
}
