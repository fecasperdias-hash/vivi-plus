import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import type { Ctx } from '../ctx.js';
import { now } from '../util.js';
import { fulfillPurchase, getPurchase, reversePurchase } from './purchases.js';

/** Confere `Stripe-Signature` (HMAC-SHA256 sobre `t.corpo`) com tolerância de 5 minutos. Aceita múltiplos v1 (rotação de segredo). */
export function verifyStripeSignature(payload: string, header: string, secret: string): boolean {
  const items = header.split(',').map((kv) => kv.trim().split('=') as [string, string]);
  const t = items.find(([k]) => k === 't')?.[1];
  const sigs = items.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!t || !sigs.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex'));
  return sigs.some((s) => { const b = Buffer.from(s); return b.length === expected.length && timingSafeEqual(expected, b); });
}

interface StripeEvent { id: string; type: string; data: { object: Record<string, any> } }

/**
 * Processa um evento já autenticado. Cada evento é registrado em `stripe_events` para não ser aplicado duas vezes
 * (o Stripe reenvia eventos). Se o processamento falhar, o registro é desfeito e o Stripe tenta de novo.
 */
export async function handleStripeEvent(ctx: Ctx, ev: StripeEvent, log: FastifyBaseLogger): Promise<void> {
  const first = await ctx.db.run(`INSERT INTO stripe_events (id,type,created_at) VALUES (?,?,?) ON CONFLICT (id) DO NOTHING`, [ev.id, ev.type, now()]);
  if (!first.changes) return;
  try {
    await dispatch(ctx, ev, log);
  } catch (e) {
    await ctx.db.run(`DELETE FROM stripe_events WHERE id = ?`, [ev.id]);
    throw e;
  }
}

async function dispatch(ctx: Ctx, ev: StripeEvent, log: FastifyBaseLogger): Promise<void> {
  const o = ev.data.object;
  switch (ev.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const pid = o.client_reference_id as string | undefined;
      if (!pid) return;
      // Pix/boleto: a sessão "completa" antes de o dinheiro entrar. Só credita quando estiver pago.
      if (o.payment_status !== 'paid') return;
      const p = await getPurchase(ctx, pid);
      if (!p) { log.warn({ pid, event: ev.id }, 'stripe: compra desconhecida'); return; }
      // Nunca confie só no evento: o valor e a moeda pagos precisam bater com o pedido.
      if (Number(o.amount_total) !== Number(p.amount_cents) || String(o.currency).toLowerCase() !== String(p.currency).toLowerCase()) {
        log.error({ pid, event: ev.id, paid: o.amount_total, expected: p.amount_cents }, 'stripe: valor/moeda divergentes, compra NÃO creditada');
        await ctx.db.run(`UPDATE purchases SET status = 'failed' WHERE id = ? AND status = 'pending'`, [pid]);
        return;
      }
      await fulfillPurchase(ctx, pid, typeof o.payment_intent === 'string' ? o.payment_intent : null);
      return;
    }
    case 'checkout.session.async_payment_failed':
    case 'checkout.session.expired': {
      const pid = o.client_reference_id as string | undefined;
      if (!pid) return;
      await ctx.db.run(`UPDATE purchases SET status = ? WHERE id = ? AND status = 'pending'`, [ev.type.endsWith('expired') ? 'expired' : 'failed', pid]);
      return;
    }
    case 'charge.refunded': {
      // Só reverte estorno total; estorno parcial fica para análise manual.
      if (Number(o.amount_refunded) < Number(o.amount)) { log.warn({ event: ev.id }, 'stripe: estorno parcial, sem reversão automática'); return; }
      await reverseByPaymentIntent(ctx, o.payment_intent, 'refunded', log, ev.id);
      return;
    }
    case 'charge.dispute.created': {
      await reverseByPaymentIntent(ctx, o.payment_intent, 'disputed', log, ev.id);
      return;
    }
    default:
      return; // eventos não usados são aceitos (200) para o Stripe não reenviar
  }
}

async function reverseByPaymentIntent(ctx: Ctx, pi: unknown, status: 'refunded' | 'disputed', log: FastifyBaseLogger, eventId: string) {
  if (typeof pi !== 'string') return;
  const p = await ctx.db.get<{ id: string }>(`SELECT id FROM purchases WHERE payment_intent = ?`, [pi]);
  if (!p) { log.warn({ pi, eventId }, 'stripe: payment_intent sem compra correspondente'); return; }
  const r = await reversePurchase(ctx, p.id, status);
  log.warn({ purchase: p.id, status, ...r }, 'stripe: compra revertida');
}

