import { existsSync, readFileSync } from 'node:fs';
import { SignJWT, importPKCS8 } from 'jose';
import type { Config } from '../config.js';
import type { Ctx } from '../ctx.js';
import { sha256 } from '../util.js';
import { reversePurchase } from './purchases.js';

/** Campos do recurso `ProductPurchase` da API Google Play Developer que usamos. */
export interface GoogleProduct {
  purchaseState: number;          // 0 = comprado, 1 = cancelado, 2 = pendente
  consumptionState: number;       // 0 = não consumido, 1 = consumido
  acknowledgementState?: number;
  orderId: string;
  obfuscatedExternalAccountId?: string;
  purchaseTimeMillis?: string;
}
export interface VoidedPurchase { orderId: string; purchaseToken?: string; voidedTimeMillis?: string }

export interface GooglePlay {
  getProduct(productId: string, token: string): Promise<GoogleProduct>;
  consume(productId: string, token: string): Promise<void>;
  voided(sinceMs: number): Promise<VoidedPurchase[]>;
}

/** Identificador opaco da conta enviado ao Google na compra: liga o recibo ao usuário e impede reuso em outra conta. */
export const accountHash = (userId: string) => sha256(`vivi-play:${userId}`).slice(0, 32);

const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';

/** Cliente da API Google Play Developer autenticado por conta de serviço (JWT → token OAuth), sem SDK. */
export function createGooglePlay(cfg: Config): GooglePlay | null {
  // Sem o arquivo da conta de serviço, o Play Billing fica desligado (o servidor sobe normalmente).
  if (!cfg.GOOGLE_PLAY_SERVICE_ACCOUNT_FILE || !existsSync(cfg.GOOGLE_PLAY_SERVICE_ACCOUNT_FILE)) return null;
  const sa = JSON.parse(readFileSync(cfg.GOOGLE_PLAY_SERVICE_ACCOUNT_FILE, 'utf8')) as { client_email: string; private_key: string };
  const pkg = cfg.GOOGLE_PLAY_PACKAGE;
  let cached: { token: string; exp: number } | null = null;

  async function accessToken(): Promise<string> {
    if (cached && cached.exp - 60_000 > Date.now()) return cached.token;
    const key = await importPKCS8(sa.private_key, 'RS256');
    const jwt = await new SignJWT({ scope: 'https://www.googleapis.com/auth/androidpublisher' })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' }).setIssuer(sa.client_email).setSubject(sa.client_email)
      .setAudience('https://oauth2.googleapis.com/token').setIssuedAt().setExpirationTime('55m').sign(key);
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
    });
    if (!res.ok) throw new Error(`google oauth ${res.status}`);
    const j = (await res.json()) as { access_token: string; expires_in: number };
    cached = { token: j.access_token, exp: Date.now() + j.expires_in * 1000 };
    return cached.token;
  }

  async function call(path: string, init: RequestInit = {}) {
    const res = await fetch(`${API}/${pkg}/${path}`, { ...init, headers: { Authorization: `Bearer ${await accessToken()}`, ...(init.headers ?? {}) } });
    if (!res.ok) throw new Error(`google play ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res;
  }
  const enc = encodeURIComponent;

  return {
    async getProduct(productId, token) {
      return (await (await call(`purchases/products/${enc(productId)}/tokens/${enc(token)}`)).json()) as GoogleProduct;
    },
    async consume(productId, token) {
      await call(`purchases/products/${enc(productId)}/tokens/${enc(token)}:consume`, { method: 'POST' });
    },
    async voided(sinceMs) {
      const out: VoidedPurchase[] = [];
      let page = '';
      do {
        const q = new URLSearchParams({ startTime: String(sinceMs), type: '0', maxResults: '100' });
        if (page) q.set('token', page);
        const j = (await (await call(`purchases/voidedpurchases?${q}`)).json()) as { voidedPurchases?: VoidedPurchase[]; tokenPagination?: { nextPageToken?: string } };
        out.push(...(j.voidedPurchases ?? []));
        page = j.tokenPagination?.nextPageToken ?? '';
      } while (page);
      return out;
    },
  };
}

/**
 * Compras anuladas (reembolso ou chargeback no Google): reverte moedas/VIP. Idempotente, então janelas
 * sobrepostas não revertem duas vezes. Retorna quantas compras foram revertidas agora.
 */
export async function pollVoided(ctx: Ctx, windowMs = 3 * 24 * 3600 * 1000): Promise<number> {
  if (!ctx.google) return 0;
  const list = await ctx.google.voided(Date.now() - windowMs);
  let n = 0;
  for (const v of list) {
    const p = await ctx.db.get<{ id: string }>(`SELECT id FROM purchases WHERE provider = 'google' AND provider_ref = ?`, [v.orderId]);
    if (!p) continue;
    const r = await reversePurchase(ctx, p.id, 'refunded');
    if (r.reversed) { n++; ctx.log?.warn({ purchase: p.id, orderId: v.orderId, ...r }, 'google play: compra anulada, revertida'); }
  }
  return n;
}

export function startVoidedPoller(ctx: Ctx, everyMs = 30 * 60 * 1000): NodeJS.Timeout | null {
  if (!ctx.google) return null;
  const t = setInterval(() => { pollVoided(ctx).catch((e) => ctx.log?.error({ err: e }, 'google play: falha ao consultar anuladas')); }, everyMs);
  t.unref();
  return t;
}
