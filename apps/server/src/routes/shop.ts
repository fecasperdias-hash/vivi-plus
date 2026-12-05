import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authed, type Ctx } from '../ctx.js';
import { HttpError, id, now, today } from '../util.js';
import { adjustCoins } from '../wallet.js';
import { PACKAGES, fulfillPurchase } from '../services/purchases.js';
import { accountHash } from '../services/googleplay.js';
import { handleStripeEvent, verifyStripeSignature } from '../services/stripe.js';
import { CHECKIN_REWARDS, MISSIONS } from '../services/missions.js';

export function shopRoutes(app: FastifyInstance, ctx: Ctx) {
  const { cfg, db } = ctx;
  const site = cfg.PUBLIC_SITE_URL.replace(/\/$/, '');
  /** O Stripe só pode devolver o usuário para o nosso próprio site (evita redirecionar para endereços de terceiros). */
  const safeReturn = (url: string | undefined, fallback: string) => (url && (url === site || url.startsWith(`${site}/`)) ? url : fallback);

  app.get('/v1/shop/packages', async () => ({ items: PACKAGES }));

  app.get('/v1/wallet', authed(ctx, async (_r, _p, uid) => {
    const u = await db.get<{ coins: number; earnings: number; vip_until: number }>(`SELECT coins,earnings,vip_until FROM users WHERE id = ?`, [uid]);
    const passes = await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM call_passes WHERE user_id = ? AND used = 0 AND expires_at > ?`, [uid, now()]);
    return { coins: Number(u!.coins), earnings: Number(u!.earnings), vipUntil: Number(u!.vip_until), videoPasses: Number(passes!.n) };
  }));

  app.get('/v1/wallet/ledger', authed(ctx, async (req, _p, uid) => {
    const q = z.object({ before: z.coerce.number().optional(), limit: z.coerce.number().int().min(1).max(100).default(30) }).parse(req.query);
    const rows = await db.all(
      `SELECT id,kind,amount,balance_after,currency,created_at FROM ledger WHERE user_id = ? AND created_at < ? ORDER BY created_at DESC LIMIT ?`,
      [uid, q.before ?? Number.MAX_SAFE_INTEGER, q.limit]);
    return { items: rows };
  }));

  app.get('/v1/passes', authed(ctx, async (_r, _p, uid) => ({
    items: await db.all(`SELECT id,seconds,expires_at FROM call_passes WHERE user_id = ? AND used = 0 AND expires_at > ? ORDER BY expires_at`, [uid, now()]),
  })));

  /** Inicia o pagamento. Mock (somente dev) devolve um pedido pendente; Stripe cria uma Checkout Session. */
  app.post('/v1/shop/checkout', authed(ctx, async (req, reply, uid) => {
    const b = z.object({ packageId: z.string(), successUrl: z.string().url().optional(), cancelUrl: z.string().url().optional() }).parse(req.body);
    const pkg = PACKAGES.find((p) => p.id === b.packageId);
    if (!pkg) throw new HttpError(404, 'package_not_found');
    const pid = id();
    await db.run(
      `INSERT INTO purchases (id,user_id,package_id,provider,provider_ref,coins,amount_cents,currency,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [pid, uid, pkg.id, cfg.PAYMENTS_PROVIDER, null, pkg.coins + pkg.bonus, pkg.amountCents, pkg.currency, 'pending', now()]);
    reply.code(201);
    if (cfg.PAYMENTS_PROVIDER === 'mock') return { purchaseId: pid, provider: 'mock', status: 'pending' };

    const form = new URLSearchParams({
      mode: 'payment', 'client_reference_id': pid,
      'success_url': safeReturn(b.successUrl, `${site}/pago.html`), 'cancel_url': safeReturn(b.cancelUrl, `${site}/cancelado.html`),
      'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': pkg.currency.toLowerCase(),
      'line_items[0][price_data][unit_amount]': String(pkg.amountCents),
      'line_items[0][price_data][product_data][name]': `${cfg.APP_NAME} · ${pkg.id}`,
      'metadata[purchase_id]': pid,
      'payment_intent_data[metadata][purchase_id]': pid,
      'payment_intent_data[metadata][user_id]': uid,
      // Sessão válida por ~31 min (mínimo do Stripe é 30): pedido abandonado expira e vira 'expired'.
      'expires_at': String(Math.floor(Date.now() / 1000) + 31 * 60),
    });
    if (!cfg.STRIPE_SECRET_KEY) throw new HttpError(503, 'payments_not_configured');
    const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST', body: form,
      // Idempotência: repetir a mesma chamada (rede instável) nunca cria duas sessões para o mesmo pedido.
      headers: { Authorization: `Bearer ${cfg.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': `checkout:${pid}` },
    });
    if (!res.ok) {
      req.log.error({ status: res.status, body: (await res.text()).slice(0, 300) }, 'stripe: falha ao criar checkout');
      await db.run(`UPDATE purchases SET status = 'failed' WHERE id = ?`, [pid]);
      throw new HttpError(502, 'payment_provider_error');
    }
    const s = (await res.json()) as { id: string; url: string };
    await db.run(`UPDATE purchases SET provider_ref = ? WHERE id = ?`, [s.id, pid]);
    return { purchaseId: pid, provider: 'stripe', status: 'pending', checkoutUrl: s.url };
  }));

  // ---------- Google Play Billing ----------
  /** Identificador opaco que o app envia ao Google na compra (liga o recibo a esta conta). */
  app.get('/v1/shop/google/account', authed(ctx, async (_r, _p, uid) => ({ accountId: accountHash(uid), enabled: !!ctx.google })));

  /**
   * Confirma uma compra feita no Google Play: valida o recibo direto com o Google, amarra à conta, credita
   * uma única vez (orderId é único) e consome o item para poder ser comprado de novo.
   */
  app.post('/v1/shop/google/verify', authed(ctx, async (req, reply, uid) => {
    const g = ctx.google;
    if (!g) throw new HttpError(503, 'play_billing_not_configured');
    const b = z.object({ productId: z.string().max(100), purchaseToken: z.string().min(10).max(2000) }).parse(req.body);
    const pkg = PACKAGES.find((p) => p.id === b.productId);
    if (!pkg) throw new HttpError(404, 'package_not_found');

    let prod;
    try { prod = await g.getProduct(b.productId, b.purchaseToken); }
    catch (e) { req.log.warn({ err: e }, 'google play: recibo recusado'); throw new HttpError(400, 'invalid_purchase'); }

    if (prod.purchaseState === 2) { reply.code(202); return { status: 'pending' }; } // pagamento pendente (ex.: boleto/dinheiro)
    if (prod.purchaseState !== 0) throw new HttpError(409, 'purchase_not_completed');
    if (prod.obfuscatedExternalAccountId !== accountHash(uid)) throw new HttpError(403, 'account_mismatch');

    const existing = await db.get<{ id: string; user_id: string; status: string }>(
      `SELECT id,user_id,status FROM purchases WHERE provider = 'google' AND provider_ref = ?`, [prod.orderId]);
    if (existing && existing.user_id !== uid) throw new HttpError(409, 'purchase_belongs_to_another_account');

    let purchaseId = existing?.id;
    if (!purchaseId) {
      purchaseId = id();
      try {
        await db.run(
          `INSERT INTO purchases (id,user_id,package_id,provider,provider_ref,coins,amount_cents,currency,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
          [purchaseId, uid, pkg.id, 'google', prod.orderId, pkg.coins + pkg.bonus, pkg.amountCents, pkg.currency, 'pending', now()]);
      } catch {
        // Corrida: outra requisição inseriu o mesmo orderId; reaproveita.
        const again = await db.get<{ id: string }>(`SELECT id FROM purchases WHERE provider = 'google' AND provider_ref = ?`, [prod.orderId]);
        if (!again) throw new HttpError(500, 'purchase_insert_failed');
        purchaseId = again.id;
      }
    }
    if (existing?.status === 'refunded' || existing?.status === 'disputed') throw new HttpError(409, 'purchase_reversed');
    await fulfillPurchase(ctx, purchaseId);

    // Consumir libera o item para nova compra e confirma (acknowledge) ao Google. Se falhar, o app repete a chamada.
    if (prod.consumptionState === 0) {
      try { await g.consume(b.productId, b.purchaseToken); }
      catch (e) { req.log.error({ err: e, purchaseId }, 'google play: falha ao consumir (será repetido pelo app)'); throw new HttpError(502, 'consume_failed'); }
    }
    const u = await db.get<{ coins: number; vip_until: number }>(`SELECT coins,vip_until FROM users WHERE id = ?`, [uid]);
    return { ok: true, coins: Number(u!.coins), vipUntil: Number(u!.vip_until) };
  }));

  /** Só existe com provedor mock (dev/testes): confirma a compra sem cobrar. */
  if (cfg.PAYMENTS_PROVIDER === 'mock') {
    app.post('/v1/shop/mock/confirm', authed(ctx, async (req, _p, uid) => {
      const b = z.object({ purchaseId: z.string() }).parse(req.body);
      const p = await db.get<{ user_id: string }>(`SELECT user_id FROM purchases WHERE id = ?`, [b.purchaseId]);
      if (!p || p.user_id !== uid) throw new HttpError(404, 'purchase_not_found');
      await fulfillPurchase(ctx, b.purchaseId);
      return { ok: true };
    }));
  }

  /** Webhook do Stripe (corpo cru para validar a assinatura). */
  app.register(async (scope) => {
    scope.removeAllContentTypeParsers(); // este escopo precisa do corpo cru para validar a assinatura
    scope.addContentTypeParser('application/json', { parseAs: 'string' }, (_r, body, done) => done(null, body));
    scope.post('/v1/webhooks/stripe', async (req) => {
      const raw = req.body as string;
      const sig = String(req.headers['stripe-signature'] ?? '');
      if (!cfg.STRIPE_WEBHOOK_SECRET || !verifyStripeSignature(raw, sig, cfg.STRIPE_WEBHOOK_SECRET)) throw new HttpError(400, 'bad_signature');
      let ev: Parameters<typeof handleStripeEvent>[1];
      try { ev = JSON.parse(raw); } catch { throw new HttpError(400, 'bad_payload'); }
      await handleStripeEvent(ctx, ev, req.log);
      return { received: true };
    });
  });

  // ---------- Recompensas: check-in diário e missões ----------
  app.get('/v1/rewards', authed(ctx, async (_r, _p, uid) => {
    const day = today();
    const last = await db.get<{ day: string; streak: number }>(`SELECT day,streak FROM checkins WHERE user_id = ? ORDER BY day DESC LIMIT 1`, [uid]);
    const yesterday = today(new Date(Date.now() - 86_400_000));
    const streak = last && (last.day === day || last.day === yesterday) ? Number(last.streak) : 0;
    const prog = await db.all<{ mission_id: string; progress: number; claimed: number }>(`SELECT mission_id,progress,claimed FROM mission_progress WHERE user_id = ? AND day = ?`, [uid, day]);
    return {
      checkin: { claimedToday: last?.day === day, streak, rewards: CHECKIN_REWARDS },
      missions: MISSIONS.map((m) => {
        const p = prog.find((x) => x.mission_id === m.id);
        return { ...m, progress: Number(p?.progress ?? 0), claimed: !!p?.claimed };
      }),
    };
  }));

  app.post('/v1/rewards/checkin', authed(ctx, async (_r, _p, uid) => {
    const day = today();
    if (await db.get(`SELECT 1 AS x FROM checkins WHERE user_id = ? AND day = ?`, [uid, day])) throw new HttpError(409, 'already_claimed');
    const last = await db.get<{ day: string; streak: number }>(`SELECT day,streak FROM checkins WHERE user_id = ? ORDER BY day DESC LIMIT 1`, [uid]);
    const streak = last && last.day === today(new Date(Date.now() - 86_400_000)) ? Number(last.streak) + 1 : 1;
    const reward = CHECKIN_REWARDS[(streak - 1) % CHECKIN_REWARDS.length]!;
    await db.run(`INSERT INTO checkins (user_id,day,streak) VALUES (?,?,?)`, [uid, day, streak]);
    const balance = await adjustCoins(db, uid, reward, 'checkin', day, `checkin:${uid}:${day}`);
    return { streak, reward, balance };
  }));

  app.post('/v1/rewards/missions/:missionId/claim', authed(ctx, async (req, _p, uid) => {
    const { missionId } = z.object({ missionId: z.string() }).parse(req.params);
    const m = MISSIONS.find((x) => x.id === missionId);
    if (!m) throw new HttpError(404, 'mission_not_found');
    const day = today();
    const r = await db.run(
      `UPDATE mission_progress SET claimed = 1 WHERE user_id = ? AND day = ? AND mission_id = ? AND claimed = 0 AND progress >= ?`,
      [uid, day, missionId, m.target]);
    if (!r.changes) throw new HttpError(409, 'not_claimable');
    let balance: number | undefined;
    if (m.rewardCoins) balance = await adjustCoins(db, uid, m.rewardCoins, 'mission', missionId, `mission:${uid}:${day}:${missionId}`);
    if (m.rewardPassSeconds) {
      await db.run(`INSERT INTO call_passes (id,user_id,seconds,used,expires_at,created_at) VALUES (?,?,?,?,?,?)`,
        [id(), uid, m.rewardPassSeconds, 0, now() + 24 * 3600_000, now()]);
    }
    return { ok: true, balance };
  }));

  // ---------- Repasse de criadores ----------
  app.post('/v1/payouts', authed(ctx, async (req, reply, uid) => {
    const b = z.object({ amount: z.number().int().min(1000) }).parse(req.body);
    const u = await db.get<{ is_creator: number }>(`SELECT is_creator FROM users WHERE id = ?`, [uid]);
    if (!u?.is_creator) throw new HttpError(403, 'creator_only');
    const r = await db.run(`UPDATE users SET earnings = earnings - ? WHERE id = ? AND earnings >= ?`, [b.amount, uid, b.amount]);
    if (!r.changes) throw new HttpError(402, 'insufficient_earnings');
    const pid = id();
    await db.run(`INSERT INTO payouts (id,user_id,amount,status,created_at) VALUES (?,?,?,?,?)`, [pid, uid, b.amount, 'requested', now()]);
    reply.code(201);
    return { id: pid, status: 'requested' };
  }));
}
