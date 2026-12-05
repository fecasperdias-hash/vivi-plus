import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Config } from './config.js';
import type { Db } from './db.js';
import type { Hub } from './hub.js';
import { requireUser } from './auth.js';
import type { Calls } from './services/calls.js';
import type { FastifyBaseLogger } from 'fastify';
import type { GooglePlay } from './services/googleplay.js';

export interface Ctx {
  cfg: Config;
  db: Db;
  hub: Hub;
  calls: Calls;
  /** Cliente do Google Play Developer API; null quando não configurado. */
  google: GooglePlay | null;
  log?: FastifyBaseLogger;
}

/** Envolve um handler exigindo usuário autenticado. */
export function authed<T = unknown>(
  ctx: Ctx,
  fn: (req: FastifyRequest, reply: FastifyReply, userId: string) => Promise<T> | T,
) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const u = await requireUser(ctx.cfg, ctx.db, req);
    return fn(req, reply, u.id);
  };
}

export interface UserRow {
  id: string; email: string | null; nickname: string; gender: string; birth_date: string;
  country: string; bio: string; avatar_url: string | null; lat: number | null; lng: number | null;
  is_creator: number; call_price: number; coins: number; earnings: number; vip_until: number;
  status: string; last_seen: number; created_at: number;
}

export function publicUser(u: UserRow, extra: Record<string, unknown> = {}) {
  return {
    id: u.id, nickname: u.nickname, gender: u.gender, country: u.country, bio: u.bio,
    avatarUrl: u.avatar_url, isCreator: !!u.is_creator,
    callPrice: u.is_creator ? Number(u.call_price) : 0,
    isVip: Number(u.vip_until) > Date.now(), ...extra,
  };
}

export function selfUser(u: UserRow) {
  return {
    ...publicUser(u), email: u.email, birthDate: u.birth_date,
    coins: Number(u.coins), earnings: Number(u.earnings), vipUntil: Number(u.vip_until),
  };
}

export async function isBlocked(db: Db, a: string, b: string): Promise<boolean> {
  const r = await db.get(
    `SELECT 1 AS x FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`,
    [a, b, b, a]);
  return !!r;
}

export const conversationId = (a: string, b: string) => (a < b ? `${a}:${b}` : `${b}:${a}`);
