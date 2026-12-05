import { SignJWT, jwtVerify } from 'jose';
import type { FastifyRequest } from 'fastify';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { HttpError, id, now, randomToken, sha256 } from './util.js';

export interface AuthUser { id: string }

const key = (cfg: Config) => new TextEncoder().encode(cfg.JWT_SECRET);

export async function signAccess(cfg: Config, userId: string): Promise<string> {
  return new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(userId)
    .setIssuedAt().setExpirationTime(`${cfg.ACCESS_TTL_SEC}s`).setIssuer(cfg.APP_NAME).sign(key(cfg));
}

export async function verifyAccess(cfg: Config, token: string): Promise<AuthUser> {
  try {
    const { payload } = await jwtVerify(token, key(cfg), { issuer: cfg.APP_NAME });
    if (!payload.sub) throw new Error('no sub');
    return { id: payload.sub };
  } catch {
    throw new HttpError(401, 'invalid_token');
  }
}

export async function issueTokens(cfg: Config, db: Db, userId: string) {
  const refresh = randomToken();
  await db.run(
    `INSERT INTO refresh_tokens (id,user_id,token_hash,expires_at,created_at) VALUES (?,?,?,?,?)`,
    [id(), userId, sha256(refresh), now() + cfg.REFRESH_TTL_SEC * 1000, now()],
  );
  return { accessToken: await signAccess(cfg, userId), refreshToken: refresh, expiresIn: cfg.ACCESS_TTL_SEC };
}

/** Rotação: o refresh usado é revogado e um novo par é emitido. */
export async function rotateRefresh(cfg: Config, db: Db, token: string) {
  const row = await db.get<{ id: string; user_id: string; expires_at: number; revoked: number }>(
    `SELECT id,user_id,expires_at,revoked FROM refresh_tokens WHERE token_hash = ?`, [sha256(token)]);
  if (!row || row.revoked || Number(row.expires_at) < now()) {
    // Reuso de token já revogado: invalida todas as sessões do usuário.
    if (row?.revoked) await db.run(`UPDATE refresh_tokens SET revoked = 1 WHERE user_id = ?`, [row.user_id]);
    throw new HttpError(401, 'invalid_refresh');
  }
  await db.run(`UPDATE refresh_tokens SET revoked = 1 WHERE id = ?`, [row.id]);
  return { userId: row.user_id, ...(await issueTokens(cfg, db, row.user_id)) };
}

export async function requireUser(cfg: Config, db: Db, req: FastifyRequest): Promise<AuthUser> {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) throw new HttpError(401, 'missing_token');
  const u = await verifyAccess(cfg, h.slice(7));
  const row = await db.get<{ banned: number }>(`SELECT banned FROM users WHERE id = ?`, [u.id]);
  if (!row) throw new HttpError(401, 'unknown_user');
  if (row.banned) throw new HttpError(403, 'banned');
  return u;
}
