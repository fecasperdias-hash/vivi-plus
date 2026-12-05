import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import WebSocket from 'ws';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDb, type Db } from '../src/db.js';
import type { Ctx } from '../src/ctx.js';
import { accountHash, pollVoided, type GooglePlay, type GoogleProduct } from '../src/services/googleplay.js';

let app: FastifyInstance; let db: Db; let ctx: Ctx; let base: string;

/** Google Play falso: recibos em memória. */
const play = {
  tokens: new Map<string, GoogleProduct & { productId: string }>(),
  consumeFails: false, voidedOrders: [] as string[],
  add(token: string, over: Partial<GoogleProduct> & { productId: string }) {
    this.tokens.set(token, { purchaseState: 0, consumptionState: 0, orderId: `GPA.${token}`, ...over });
  },
};
const fakeGoogle: GooglePlay = {
  async getProduct(productId, token) {
    const t = play.tokens.get(token);
    if (!t || t.productId !== productId) throw new Error('google play 404');
    return t;
  },
  async consume(_productId, token) {
    if (play.consumeFails) throw new Error('google play 500');
    play.tokens.get(token)!.consumptionState = 1;
  },
  async voided() { return play.voidedOrders.map((orderId) => ({ orderId })); },
};

const cfg = loadConfig({ NODE_ENV: 'test', DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'sqlite::memory:', JWT_SECRET: 'test-secret-test-secret-123', AUTH_RATE_LIMIT: '10000', STRIPE_WEBHOOK_SECRET: 'whsec_test_secret' } as NodeJS.ProcessEnv);

beforeAll(async () => {
  db = await openDb(cfg.DATABASE_URL);
  ({ app, ctx } = await buildApp(cfg, db, { google: fakeGoogle }));
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
});
afterAll(async () => { await app.close(); await db.close(); });

async function api(method: string, path: string, body?: unknown, token?: string) {
  const res = await app.inject({
    method: method as 'GET', url: path, payload: body as object | undefined,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  return { status: res.statusCode, body: res.json() as any };
}

let n = 0;
async function newUser(over: Record<string, unknown> = {}) {
  n++;
  const r = await api('POST', '/v1/auth/register', {
    email: `u${n}@test.dev`, password: 'senha-forte-123', nickname: `User${n}`, gender: 'male', birthDate: '1995-05-05', country: 'BR', ...over,
  });
  expect(r.status).toBe(201);
  return { id: r.body.user.id as string, token: r.body.accessToken as string, refresh: r.body.refreshToken as string };
}

const connect = (token: string) => new Promise<{ ws: WebSocket; events: any[] }>((resolve, reject) => {
  const ws = new WebSocket(base.replace('http', 'ws') + `/v1/ws?token=${token}`);
  const events: any[] = [];
  ws.on('message', (d) => events.push(JSON.parse(d.toString())));
  ws.on('open', () => setTimeout(() => resolve({ ws, events }), 50));
  ws.on('error', reject);
});
const waitFor = async (events: any[], type: string, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const e = events.find((x) => x.type === type); if (e) return e; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error(`timeout waiting for ${type}; got ${events.map((e) => e.type)}`);
};
const grantCoins = (id: string, amount: number) => db.run(`UPDATE users SET coins = coins + ? WHERE id = ?`, [amount, id]);

describe('contas', () => {
  it('bloqueia menores de idade', async () => {
    const r = await api('POST', '/v1/auth/register', { email: 'kid@test.dev', password: 'senha-forte-123', nickname: 'Kid', birthDate: '2015-01-01' });
    expect(r.status).toBe(403);
    expect(r.body.error).toBe('underage');
  });

  it('login, e-mail duplicado e senha errada', async () => {
    const u = await newUser();
    expect((await api('POST', '/v1/auth/register', { email: `u${n}@test.dev`, password: 'senha-forte-123', nickname: 'Dup', birthDate: '1990-01-01' })).status).toBe(409);
    expect((await api('POST', '/v1/auth/login', { email: `u${n}@test.dev`, password: 'errada-errada' })).status).toBe(401);
    const ok = await api('POST', '/v1/auth/login', { email: `u${n}@test.dev`, password: 'senha-forte-123' });
    expect(ok.status).toBe(200);
    expect((await api('GET', '/v1/me', undefined, u.token)).body.nickname).toBe(`User${n}`);
    expect((await api('GET', '/v1/me')).status).toBe(401);
  });

  it('refresh rotaciona e reuso revoga a sessão', async () => {
    const u = await newUser();
    const r1 = await api('POST', '/v1/auth/refresh', { refreshToken: u.refresh });
    expect(r1.status).toBe(200);
    expect((await api('POST', '/v1/auth/refresh', { refreshToken: u.refresh })).status).toBe(401);
    expect((await api('POST', '/v1/auth/refresh', { refreshToken: r1.body.refreshToken })).status).toBe(401);
  });

  it('exclusão anonimiza a conta', async () => {
    const u = await newUser();
    expect((await api('DELETE', '/v1/me', undefined, u.token)).status).toBe(200);
    expect((await api('GET', '/v1/me', undefined, u.token)).status).toBe(403);
  });
});

describe('social e chat', () => {
  it('descobrir respeita bloqueios; chat e não lidas', async () => {
    const a = await newUser(); const b = await newUser();
    expect((await api('GET', '/v1/discover', undefined, a.token)).body.items.some((x: any) => x.id === b.id)).toBe(true);
    const msg = await api('POST', `/v1/chats/${b.id}/messages`, { body: 'oi!' }, a.token);
    expect(msg.status).toBe(201);
    const chats = await api('GET', '/v1/chats', undefined, b.token);
    expect(chats.body.items[0].unread).toBe(1);
    await api('POST', `/v1/chats/${a.id}/read`, {}, b.token);
    expect((await api('GET', '/v1/chats', undefined, b.token)).body.items[0].unread).toBe(0);

    await api('POST', `/v1/blocks/${a.id}`, {}, b.token);
    expect((await api('GET', '/v1/discover', undefined, a.token)).body.items.some((x: any) => x.id === b.id)).toBe(false);
    expect((await api('POST', `/v1/chats/${b.id}/messages`, { body: 'ainda aí?' }, a.token)).status).toBe(403);
    expect((await api('GET', `/v1/users/${b.id}`, undefined, a.token)).status).toBe(404); // quem bloqueou fica invisível
    expect((await api('GET', `/v1/users/${a.id}`, undefined, b.token)).status).toBe(200);
  });

  it('mensagem chega por WebSocket em tempo real', async () => {
    const a = await newUser(); const b = await newUser();
    const wb = await connect(b.token);
    await api('POST', `/v1/chats/${b.id}/messages`, { body: 'tempo real' }, a.token);
    const ev = await waitFor(wb.events, 'message.new');
    expect(ev.message.body).toBe('tempo real');
    wb.ws.close();
  });

  it('WebSocket recusa token inválido', async () => {
    await expect(new Promise((resolve) => {
      const ws = new WebSocket(base.replace('http', 'ws') + '/v1/ws?token=x');
      ws.on('close', (code) => resolve(code));
    })).resolves.toBe(4401);
  });
});

describe('moedas, presentes e loja', () => {
  it('compra mock é idempotente e credita bônus', async () => {
    const u = await newUser();
    const c = await api('POST', '/v1/shop/checkout', { packageId: 'coins_750' }, u.token);
    expect(c.status).toBe(201);
    await api('POST', '/v1/shop/mock/confirm', { purchaseId: c.body.purchaseId }, u.token);
    await api('POST', '/v1/shop/mock/confirm', { purchaseId: c.body.purchaseId }, u.token);
    expect((await api('GET', '/v1/wallet', undefined, u.token)).body.coins).toBe(800);
  });

  it('presente debita o remetente e paga a parte do criador', async () => {
    const s = await newUser(); const h = await newUser();
    await api('POST', '/v1/me/creator', { callPrice: 60 }, h.token);
    await grantCoins(s.id, 100);
    const g = await api('POST', '/v1/gifts/send', { giftId: 'heart', recipientId: h.id, context: 'chat', idempotencyKey: 'k1' }, s.token);
    expect(g.status).toBe(201);
    expect(g.body.balance).toBe(50);
    expect((await api('POST', '/v1/gifts/send', { giftId: 'heart', recipientId: h.id, context: 'chat', idempotencyKey: 'k1' }, s.token)).body.balance).toBe(50);
    expect((await api('GET', '/v1/wallet', undefined, h.token)).body.earnings).toBe(25 * 2);
    const broke = await api('POST', '/v1/gifts/send', { giftId: 'crown', recipientId: h.id, context: 'chat' }, s.token);
    expect(broke.status).toBe(402);
  });

  it('check-in diário só uma vez por dia', async () => {
    const u = await newUser();
    const r = await api('POST', '/v1/rewards/checkin', {}, u.token);
    expect(r.body.reward).toBe(10);
    expect((await api('POST', '/v1/rewards/checkin', {}, u.token)).status).toBe(409);
  });
});

describe('chamadas 1:1', () => {
  it('toca, atende, cobra o primeiro minuto, divide ganhos e encerra', async () => {
    const caller = await newUser(); const host = await newUser({ gender: 'female' });
    await api('POST', '/v1/me/creator', { callPrice: 60 }, host.token);
    await grantCoins(caller.id, 100);
    const wh = await connect(host.token); const wc = await connect(caller.token);

    const start = await api('POST', '/v1/calls', { calleeId: host.id }, caller.token);
    expect(start.status).toBe(201);
    expect(start.body.rtc.token).toBeTruthy();
    const incoming = await waitFor(wh.events, 'call.incoming');
    expect(incoming.pricePerMin).toBe(60);

    // segunda chamada para quem já está tocando: ocupado
    const third = await newUser();
    expect((await api('POST', '/v1/calls', { calleeId: host.id }, third.token)).status).toBe(409);

    expect((await api('GET', `/v1/calls/${incoming.callId}/rtc`, undefined, caller.token)).status).toBe(409);
    const acc = await api('POST', `/v1/calls/${incoming.callId}/accept`, {}, host.token);
    expect(acc.body.call.state).toBe('active');
    expect((await api('GET', `/v1/calls/${incoming.callId}/rtc`, undefined, caller.token)).body.rtc.token).toBeTruthy();
    expect((await api('GET', `/v1/calls/${incoming.callId}/rtc`, undefined, third.token)).status).toBe(403);
    await waitFor(wc.events, 'call.accepted');
    const billing = await waitFor(wc.events, 'call.billing');
    expect(billing.balance).toBe(40);

    const end = await api('POST', `/v1/calls/${incoming.callId}/end`, {}, caller.token);
    expect(end.body.call.state).toBe('ended');
    await waitFor(wh.events, 'call.ended');
    expect((await api('GET', '/v1/wallet', undefined, host.token)).body.earnings).toBe(30);
    expect((await api('GET', '/v1/wallet', undefined, caller.token)).body.coins).toBe(40);
    wh.ws.close(); wc.ws.close();
  });

  it('exige saldo para chamar criador e usa passe grátis', async () => {
    const caller = await newUser(); const host = await newUser();
    await api('POST', '/v1/me/creator', { callPrice: 60 }, host.token);
    const wh = await connect(host.token);
    expect((await api('POST', '/v1/calls', { calleeId: host.id }, caller.token)).body.error).toBe('insufficient_coins');

    await db.run(`INSERT INTO call_passes (id,user_id,seconds,used,expires_at,created_at) VALUES ('p1',?,?,0,?,?)`, [caller.id, 20, Date.now() + 100000, Date.now()]);
    const start = await api('POST', '/v1/calls', { calleeId: host.id }, caller.token);
    expect(start.status).toBe(201);
    const incoming = await waitFor(wh.events, 'call.incoming');
    const acc = await api('POST', `/v1/calls/${incoming.callId}/accept`, {}, host.token);
    expect(acc.body.call.freeSeconds).toBe(20);
    expect((await api('GET', '/v1/wallet', undefined, caller.token)).body.coins).toBe(0);
    await api('POST', `/v1/calls/${incoming.callId}/end`, {}, host.token);
    wh.ws.close();
  });

  it('cancelar antes de atender não cobra; offline não toca', async () => {
    const caller = await newUser(); const host = await newUser();
    expect((await api('POST', '/v1/calls', { calleeId: host.id }, caller.token)).body.error).toBe('callee_offline');
    const wh = await connect(host.token);
    const start = await api('POST', '/v1/calls', { calleeId: host.id }, caller.token);
    const end = await api('POST', `/v1/calls/${start.body.call.id}/end`, {}, caller.token);
    expect(end.body.call.state).toBe('cancelled');
    wh.ws.close();
  });
});

describe('lives', () => {
  it('só criador transmite; viewer entra, presenteia e host encerra', async () => {
    const host = await newUser(); const viewer = await newUser();
    expect((await api('POST', '/v1/lives', { title: 'Bate-papo' }, host.token)).status).toBe(403);
    await api('POST', '/v1/me/creator', {}, host.token);
    const live = await api('POST', '/v1/lives', { title: 'Bate-papo' }, host.token);
    expect(live.status).toBe(201);
    expect((await api('GET', '/v1/lives', undefined, viewer.token)).body.items).toHaveLength(1);

    const wv = await connect(viewer.token);
    const join = await api('POST', `/v1/lives/${live.body.id}/join`, {}, viewer.token);
    expect(join.body.live.viewers).toBe(1);
    await grantCoins(viewer.id, 60);
    await api('POST', '/v1/gifts/send', { giftId: 'rose', recipientId: host.id, context: 'live', contextId: live.body.id }, viewer.token);
    expect((await waitFor(wv.events, 'live.gift')).gift.id).toBe('rose');

    expect((await api('POST', `/v1/lives/${live.body.id}/end`, {}, viewer.token)).status).toBe(403);
    expect((await api('POST', `/v1/lives/${live.body.id}/end`, {}, host.token)).status).toBe(200);
    await waitFor(wv.events, 'live.ended');
    wv.ws.close();
  });
});

describe('webhook do Stripe', () => {
  const SECRET = 'whsec_test_secret';
  let evN = 0;
  const post = (type: string, object: Record<string, unknown>, id = `evt_${++evN}_${Math.random().toString(36).slice(2, 8)}`, secret = SECRET, age = 0) => {
    const body = JSON.stringify({ id, type, data: { object } });
    const t = Math.floor(Date.now() / 1000) - age;
    const sig = `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
    return app.inject({ method: 'POST', url: '/v1/webhooks/stripe', headers: { 'content-type': 'application/json', 'stripe-signature': sig }, payload: body });
  };
  let pn = 0;
  async function purchase(userId: string, pkg = 'coins_750', amount = 2490) {
    const id = `pur${++pn}_${Math.random().toString(36).slice(2, 8)}`;
    await db.run(`INSERT INTO purchases (id,user_id,package_id,provider,provider_ref,coins,amount_cents,currency,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [id, userId, pkg, 'stripe', `cs_${id}`, 800, amount, 'BRL', 'pending', Date.now()]);
    return id;
  }
  const paid = (pid: string, over: Record<string, unknown> = {}) => ({ client_reference_id: pid, payment_status: 'paid', amount_total: 2490, currency: 'brl', payment_intent: `pi_${pid}`, ...over });
  const coins = async (u: { token: string }) => (await api('GET', '/v1/wallet', undefined, u.token)).body.coins as number;
  const status = async (pid: string) => (await db.get<{ status: string }>(`SELECT status FROM purchases WHERE id = ?`, [pid]))!.status;

  it('recusa assinatura errada, timestamp antigo e corpo inválido', async () => {
    const u = await newUser(); const pid = await purchase(u.id);
    expect((await post('checkout.session.completed', paid(pid), undefined, 'whsec_outro')).statusCode).toBe(400);
    expect((await post('checkout.session.completed', paid(pid), undefined, SECRET, 1000)).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/v1/webhooks/stripe', headers: { 'content-type': 'application/json', 'stripe-signature': 'x' }, payload: '{' })).statusCode).toBe(400);
    expect(await coins(u)).toBe(0);
  });

  it('credita uma vez só, mesmo com o mesmo evento ou outro evento para a mesma compra', async () => {
    const u = await newUser(); const pid = await purchase(u.id);
    expect((await post('checkout.session.completed', paid(pid), 'evt_dup')).statusCode).toBe(200);
    expect((await post('checkout.session.completed', paid(pid), 'evt_dup')).statusCode).toBe(200);
    expect((await post('checkout.session.async_payment_succeeded', paid(pid))).statusCode).toBe(200);
    expect(await coins(u)).toBe(800);
    expect((await db.get<{ payment_intent: string }>(`SELECT payment_intent FROM purchases WHERE id = ?`, [pid]))!.payment_intent).toBe(`pi_${pid}`);
  });

  it('não credita quando valor ou moeda divergem do pedido', async () => {
    const u = await newUser(); const pid = await purchase(u.id); const pid2 = await purchase(u.id);
    await post('checkout.session.completed', paid(pid, { amount_total: 100 }));
    await post('checkout.session.completed', paid(pid2, { currency: 'usd' }));
    expect(await coins(u)).toBe(0);
    expect(await status(pid)).toBe('failed');
    expect(await status(pid2)).toBe('failed');
  });

  it('Pix/boleto: só credita quando o pagamento assíncrono é confirmado', async () => {
    const u = await newUser(); const pid = await purchase(u.id);
    await post('checkout.session.completed', paid(pid, { payment_status: 'unpaid' }));
    expect(await coins(u)).toBe(0);
    expect(await status(pid)).toBe('pending');
    await post('checkout.session.async_payment_succeeded', paid(pid));
    expect(await coins(u)).toBe(800);
  });

  it('pagamento assíncrono que falha e sessão expirada encerram o pedido', async () => {
    const u = await newUser(); const a = await purchase(u.id); const b = await purchase(u.id);
    await post('checkout.session.async_payment_failed', { client_reference_id: a });
    await post('checkout.session.expired', { client_reference_id: b });
    expect(await status(a)).toBe('failed');
    expect(await status(b)).toBe('expired');
    await post('checkout.session.completed', paid(b)); // pago depois de expirar não pode ser ignorado se vier 'paid'
    expect(await coins(u)).toBe(800);
  });

  it('estorno total retira as moedas, uma vez só; parcial é ignorado', async () => {
    const u = await newUser(); const pid = await purchase(u.id);
    await post('checkout.session.completed', paid(pid));
    await post('charge.refunded', { payment_intent: `pi_${pid}`, amount: 2490, amount_refunded: 500 });
    expect(await coins(u)).toBe(800);
    await post('charge.refunded', { payment_intent: `pi_${pid}`, amount: 2490, amount_refunded: 2490 });
    await post('charge.refunded', { payment_intent: `pi_${pid}`, amount: 2490, amount_refunded: 2490 });
    expect(await coins(u)).toBe(0);
    expect(await status(pid)).toBe('refunded');
    await post('checkout.session.completed', paid(pid), 'evt_late'); // reenvio tardio não ressuscita a compra
    expect(await coins(u)).toBe(0);
  });

  it('estorno depois de gastar parte das moedas retira só o que resta, sem saldo negativo', async () => {
    const u = await newUser(); const h = await newUser();
    await api('POST', '/v1/me/creator', { callPrice: 60 }, h.token);
    const pid = await purchase(u.id);
    await post('checkout.session.completed', paid(pid));
    await api('POST', '/v1/gifts/send', { giftId: 'crown', recipientId: h.id, context: 'chat' }, u.token); // gasta 1000? só tem 800
    await api('POST', '/v1/gifts/send', { giftId: 'cake', recipientId: h.id, context: 'chat' }, u.token); // gasta 100
    expect(await coins(u)).toBe(700);
    await post('charge.dispute.created', { payment_intent: `pi_${pid}`, amount: 2490 });
    expect(await coins(u)).toBe(0);
    expect(await status(pid)).toBe('disputed');
  });

  it('estorno de VIP retira o período comprado', async () => {
    const u = await newUser(); const pid = await purchase(u.id, 'vip_week', 4990);
    await post('checkout.session.completed', paid(pid, { amount_total: 4990 }));
    const vip = async () => (await api('GET', '/v1/me', undefined, u.token)).body.vipUntil as number;
    expect(await vip()).toBeGreaterThan(Date.now() + 6 * 86_400_000);
    await post('charge.refunded', { payment_intent: `pi_${pid}`, amount: 4990, amount_refunded: 4990 });
    expect(await vip()).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it('eventos desconhecidos e compras inexistentes retornam 200 sem efeito', async () => {
    expect((await post('customer.created', { id: 'cus_1' })).statusCode).toBe(200);
    expect((await post('checkout.session.completed', paid('nao-existe'))).statusCode).toBe(200);
    expect((await post('charge.refunded', { payment_intent: 'pi_nada', amount: 1, amount_refunded: 1 })).statusCode).toBe(200);
  });
});

describe('Google Play Billing', () => {
  let tn = 0;
  const verify = (u: { token: string }, productId: string, purchaseToken: string) =>
    api('POST', '/v1/shop/google/verify', { productId, purchaseToken }, u.token);
  const coins = async (u: { token: string }) => (await api('GET', '/v1/wallet', undefined, u.token)).body.coins as number;
  const newToken = (u: { id: string }, productId: string, over: Partial<GoogleProduct> = {}) => {
    const token = `tok_${++tn}_${Math.random().toString(36).slice(2, 10)}`;
    play.add(token, { productId, obfuscatedExternalAccountId: accountHash(u.id), ...over });
    return token;
  };

  it('expõe o id de conta que o app envia ao Google', async () => {
    const u = await newUser();
    const r = await api('GET', '/v1/shop/google/account', undefined, u.token);
    expect(r.body).toEqual({ accountId: accountHash(u.id), enabled: true });
  });

  it('credita, consome e é idempotente', async () => {
    const u = await newUser(); const t = newToken(u, 'coins_750');
    const r = await verify(u, 'coins_750', t);
    expect(r.status).toBe(200);
    expect(r.body.coins).toBe(800);
    expect(play.tokens.get(t)!.consumptionState).toBe(1);
    expect((await verify(u, 'coins_750', t)).status).toBe(200); // reenvio do app
    expect(await coins(u)).toBe(800);
  });

  it('recusa recibo de outra conta, inválido, ou produto diferente', async () => {
    const a = await newUser(); const b = await newUser();
    const t = newToken(a, 'coins_400');
    expect((await verify(b, 'coins_400', t)).body.error).toBe('account_mismatch');
    expect((await verify(a, 'coins_400', 'token-que-nao-existe-123')).body.error).toBe('invalid_purchase');
    expect((await verify(a, 'coins_750', t)).body.error).toBe('invalid_purchase'); // recibo é de outro produto
    expect((await verify(a, 'produto_falso', t)).status).toBe(404);
    expect(await coins(a)).toBe(0); expect(await coins(b)).toBe(0);
  });

  it('o mesmo pedido do Google não vale para duas contas', async () => {
    const a = await newUser(); const b = await newUser();
    const ta = newToken(a, 'coins_400', { orderId: 'GPA.mesmo-pedido' });
    expect((await verify(a, 'coins_400', ta)).status).toBe(200);
    const tb = newToken(b, 'coins_400', { orderId: 'GPA.mesmo-pedido' });
    expect((await verify(b, 'coins_400', tb)).body.error).toBe('purchase_belongs_to_another_account');
    expect(await coins(b)).toBe(0);
  });

  it('pagamento pendente não credita; cancelado é recusado', async () => {
    const u = await newUser();
    const pending = newToken(u, 'coins_400', { purchaseState: 2 });
    const r = await verify(u, 'coins_400', pending);
    expect(r.status).toBe(202); expect(r.body.status).toBe('pending');
    expect((await verify(u, 'coins_400', newToken(u, 'coins_400', { purchaseState: 1 }))).status).toBe(409);
    expect(await coins(u)).toBe(0);
    play.tokens.get(pending)!.purchaseState = 0; // pagamento confirmou depois
    expect((await verify(u, 'coins_400', pending)).status).toBe(200);
    expect(await coins(u)).toBe(400);
  });

  it('falha ao consumir: moedas já creditadas, nova tentativa não duplica', async () => {
    const u = await newUser(); const t = newToken(u, 'coins_400');
    play.consumeFails = true;
    expect((await verify(u, 'coins_400', t)).body.error).toBe('consume_failed');
    expect(await coins(u)).toBe(400);
    play.consumeFails = false;
    expect((await verify(u, 'coins_400', t)).status).toBe(200);
    expect(await coins(u)).toBe(400);
    expect(play.tokens.get(t)!.consumptionState).toBe(1);
  });

  it('VIP pelo Google estende o período', async () => {
    const u = await newUser();
    const r = await verify(u, 'vip_week', newToken(u, 'vip_week'));
    expect(r.status).toBe(200);
    expect(r.body.vipUntil).toBeGreaterThan(Date.now() + 6 * 86_400_000);
  });

  it('compra anulada no Google é revertida uma única vez', async () => {
    const u = await newUser(); const t = newToken(u, 'coins_400', { orderId: 'GPA.vai-ser-anulada' });
    await verify(u, 'coins_400', t);
    expect(await coins(u)).toBe(400);
    play.voidedOrders = ['GPA.vai-ser-anulada', 'GPA.desconhecida'];
    expect(await pollVoided(ctx)).toBe(1);
    expect(await pollVoided(ctx)).toBe(0);
    expect(await coins(u)).toBe(0);
    play.voidedOrders = [];
    expect((await verify(u, 'coins_400', t)).body.error).toBe('purchase_reversed'); // não "ressuscita"
  });
});

describe('corpo vazio', () => {
  it('DELETE/POST com Content-Type json e sem corpo funciona (cliente móvel)', async () => {
    const u = await newUser(); const other = await newUser();
    const hdr = { authorization: `Bearer ${u.token}`, 'content-type': 'application/json' };
    expect((await app.inject({ method: 'POST', url: `/v1/follows/${other.id}`, headers: hdr })).statusCode).toBe(200);
    expect((await app.inject({ method: 'DELETE', url: `/v1/follows/${other.id}`, headers: hdr })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/v1/auth/login', headers: { 'content-type': 'application/json' }, payload: '{bad' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'DELETE', url: '/v1/me', headers: hdr })).statusCode).toBe(200);
  });
});

describe('validação', () => {
  it('rejeita payload inválido com 400', async () => {
    const r = await api('POST', '/v1/auth/register', { email: 'x', password: '1' });
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('validation_error');
  });
  it('ctx exposto', () => { expect(ctx.cfg.MIN_AGE).toBe(18); });
});
