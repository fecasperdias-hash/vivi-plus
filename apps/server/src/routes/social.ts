import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authed, conversationId, isBlocked, publicUser, type Ctx, type UserRow } from '../ctx.js';
import { HttpError, haversineKm, id, now } from '../util.js';
import { trackMission } from '../services/missions.js';

export function socialRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, hub } = ctx;

  const statusOf = async (uid: string) =>
    hub.isOnline(uid) ? ((await ctx.calls.isBusy(uid)) ? 'busy' : 'online') : 'offline';

  /** Vitrine de perfis. Filtros: país, gênero, apenas online. Paginação por cursor numérico. */
  app.get('/v1/discover', authed(ctx, async (req, _p, uid) => {
    const q = z.object({
      country: z.string().length(2).toUpperCase().optional(),
      gender: z.enum(['male', 'female', 'other']).optional(),
      creatorsOnly: z.coerce.boolean().default(false),
      onlineOnly: z.coerce.boolean().default(false),
      cursor: z.coerce.number().int().min(0).default(0),
      limit: z.coerce.number().int().min(1).max(50).default(20),
    }).parse(req.query);

    const where = [`u.id <> ?`, `u.banned = 0`,
      `NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = u.id AND b.blocked_id = ?) OR (b.blocker_id = ? AND b.blocked_id = u.id))`];
    const params: (string | number)[] = [uid, uid, uid];
    if (q.country) { where.push(`u.country = ?`); params.push(q.country); }
    if (q.gender) { where.push(`u.gender = ?`); params.push(q.gender); }
    if (q.creatorsOnly) where.push(`u.is_creator = 1`);
    // Ordena por atividade recente: quem está online aparece primeiro.
    const rows = await db.all<UserRow>(
      `SELECT u.* FROM users u WHERE ${where.join(' AND ')} ORDER BY u.last_seen DESC, u.created_at DESC LIMIT ? OFFSET ?`,
      [...params, q.limit * 3, q.cursor]);
    const items = [];
    for (const r of rows) {
      const status = await statusOf(r.id);
      if (q.onlineOnly && status === 'offline') continue;
      items.push(publicUser(r, { status }));
      if (items.length >= q.limit) break;
    }
    return { items, nextCursor: rows.length ? q.cursor + rows.length : null };
  }));

  /** Mapa de "pessoas por perto" com distância aproximada (arredondada, sem coordenadas exatas). */
  app.get('/v1/nearby', authed(ctx, async (_req, _p, uid) => {
    const me = await db.get<UserRow>(`SELECT * FROM users WHERE id = ?`, [uid]);
    if (me?.lat == null || me.lng == null) return { items: [], total: 0 };
    const rows = await db.all<UserRow>(
      `SELECT u.* FROM users u WHERE u.id <> ? AND u.banned = 0 AND u.lat IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = u.id AND b.blocked_id = ?) OR (b.blocker_id = ? AND b.blocked_id = u.id))
       LIMIT 200`, [uid, uid, uid]);
    const items = rows
      .map((r) => ({ r, km: haversineKm({ lat: me.lat!, lng: me.lng! }, { lat: r.lat!, lng: r.lng! }) }))
      .filter((x) => hub.isOnline(x.r.id))
      .sort((a, b) => a.km - b.km).slice(0, 12)
      .map((x) => publicUser(x.r, { distanceKm: Math.max(1, Math.round(x.km)) }));
    return { items, total: items.length };
  }));

  /** Match: escolhe aleatoriamente alguém online e livre (criadores primeiro quando o usuário gasta moedas). */
  app.post('/v1/match', authed(ctx, async (_req, _p, uid) => {
    const rows = await db.all<UserRow>(
      `SELECT u.* FROM users u WHERE u.id <> ? AND u.banned = 0
       AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = u.id AND b.blocked_id = ?) OR (b.blocker_id = ? AND b.blocked_id = u.id))
       ORDER BY u.last_seen DESC LIMIT 100`, [uid, uid, uid]);
    const pool = [];
    for (const r of rows) if ((await statusOf(r.id)) === 'online') pool.push(r);
    if (!pool.length) throw new HttpError(404, 'no_one_available');
    const pick = pool[Math.floor(Math.random() * pool.length)]!;
    const call = await ctx.calls.start(uid, pick.id);
    return { callId: call.id, calleeId: pick.id };
  }));

  app.post('/v1/follows/:userId', authed(ctx, async (req, _p, uid) => {
    const { userId } = z.object({ userId: z.string() }).parse(req.params);
    if (userId === uid) throw new HttpError(400, 'self_follow');
    if (await isBlocked(db, uid, userId)) throw new HttpError(403, 'blocked');
    await db.run(`INSERT INTO follows (follower_id,followee_id,created_at) VALUES (?,?,?) ON CONFLICT DO NOTHING`, [uid, userId, now()]);
    return { ok: true };
  }));
  app.delete('/v1/follows/:userId', authed(ctx, async (req, _p, uid) => {
    const { userId } = z.object({ userId: z.string() }).parse(req.params);
    await db.run(`DELETE FROM follows WHERE follower_id = ? AND followee_id = ?`, [uid, userId]);
    return { ok: true };
  }));

  const listFollow = (kind: 'following' | 'fans' | 'friends') => authed(ctx, async (_r, _p, uid) => {
    const sql = kind === 'following'
      ? `SELECT u.* FROM follows f JOIN users u ON u.id = f.followee_id WHERE f.follower_id = ? AND u.banned = 0`
      : kind === 'fans'
        ? `SELECT u.* FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.followee_id = ? AND u.banned = 0`
        : `SELECT u.* FROM follows f JOIN users u ON u.id = f.followee_id
           WHERE f.follower_id = ? AND u.banned = 0
           AND EXISTS (SELECT 1 FROM follows g WHERE g.follower_id = u.id AND g.followee_id = f.follower_id)`;
    const rows = await db.all<UserRow>(sql, [uid]);
    const items = [];
    for (const r of rows) items.push(publicUser(r, { status: await statusOf(r.id) }));
    return { items };
  });
  app.get('/v1/following', listFollow('following'));
  app.get('/v1/fans', listFollow('fans'));
  app.get('/v1/friends', listFollow('friends'));

  app.post('/v1/blocks/:userId', authed(ctx, async (req, _p, uid) => {
    const { userId } = z.object({ userId: z.string() }).parse(req.params);
    if (userId === uid) throw new HttpError(400, 'self_block');
    await db.run(`INSERT INTO blocks (blocker_id,blocked_id,created_at) VALUES (?,?,?) ON CONFLICT DO NOTHING`, [uid, userId, now()]);
    await db.run(`DELETE FROM follows WHERE (follower_id = ? AND followee_id = ?) OR (follower_id = ? AND followee_id = ?)`, [uid, userId, userId, uid]);
    return { ok: true };
  }));
  app.delete('/v1/blocks/:userId', authed(ctx, async (req, _p, uid) => {
    const { userId } = z.object({ userId: z.string() }).parse(req.params);
    await db.run(`DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?`, [uid, userId]);
    return { ok: true };
  }));
  app.get('/v1/blocks', authed(ctx, async (_r, _p, uid) => {
    const rows = await db.all<UserRow>(
      `SELECT u.* FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ?`, [uid]);
    return { items: rows.map((r) => publicUser(r)) };
  }));

  app.post('/v1/reports', authed(ctx, async (req, reply, uid) => {
    const b = z.object({
      userId: z.string(),
      reason: z.enum(['harassment', 'nudity', 'minor', 'spam', 'scam', 'impersonation', 'violence', 'other']),
      details: z.string().max(1000).default(''),
      context: z.string().max(200).default(''),
    }).parse(req.body);
    await db.run(
      `INSERT INTO reports (id,reporter_id,target_user_id,reason,details,context,created_at) VALUES (?,?,?,?,?,?,?)`,
      [id(), uid, b.userId, b.reason, b.details, b.context, now()]);
    reply.code(201);
    return { ok: true };
  }));

  // ---------- Mensagens ----------
  app.get('/v1/chats', authed(ctx, async (_r, _p, uid) => {
    const rows = await db.all<{ conversation_id: string; other_id: string; body: string; kind: string; created_at: number; unread: number }>(
      `SELECT m.conversation_id,
              CASE WHEN m.sender_id = ? THEN m.recipient_id ELSE m.sender_id END AS other_id,
              m.body, m.kind, m.created_at,
              (SELECT COUNT(*) FROM messages x WHERE x.conversation_id = m.conversation_id AND x.recipient_id = ? AND x.read_at IS NULL) AS unread
       FROM messages m
       WHERE m.created_at = (SELECT MAX(created_at) FROM messages y WHERE y.conversation_id = m.conversation_id)
         AND (m.sender_id = ? OR m.recipient_id = ?)
       ORDER BY m.created_at DESC LIMIT 100`, [uid, uid, uid, uid]);
    const items = [];
    for (const r of rows) {
      const u = await db.get<UserRow>(`SELECT * FROM users WHERE id = ? AND banned = 0`, [r.other_id]);
      if (!u || (await isBlocked(db, uid, u.id))) continue;
      items.push({
        user: publicUser(u, { status: await statusOf(u.id) }),
        lastMessage: { body: r.body, kind: r.kind, at: Number(r.created_at) }, unread: Number(r.unread),
      });
    }
    return { items };
  }));

  app.get('/v1/chats/:userId/messages', authed(ctx, async (req, _p, uid) => {
    const { userId } = z.object({ userId: z.string() }).parse(req.params);
    const q = z.object({ before: z.coerce.number().optional(), limit: z.coerce.number().int().min(1).max(100).default(30) }).parse(req.query);
    const rows = await db.all<{ id: string; sender_id: string; body: string; kind: string; created_at: number; read_at: number | null }>(
      `SELECT id,sender_id,body,kind,created_at,read_at FROM messages
       WHERE conversation_id = ? AND created_at < ? ORDER BY created_at DESC LIMIT ?`,
      [conversationId(uid, userId), q.before ?? Number.MAX_SAFE_INTEGER, q.limit]);
    return { items: rows.reverse().map((m) => ({ id: m.id, from: m.sender_id, body: m.body, kind: m.kind, at: Number(m.created_at), readAt: m.read_at ? Number(m.read_at) : null })) };
  }));

  app.post('/v1/chats/:userId/messages', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, authed(ctx, async (req, reply, uid) => {
    const { userId } = z.object({ userId: z.string() }).parse(req.params);
    const b = z.object({ body: z.string().trim().min(1).max(2000) }).parse(req.body);
    const target = await db.get(`SELECT 1 AS x FROM users WHERE id = ? AND banned = 0`, [userId]);
    if (!target) throw new HttpError(404, 'user_not_found');
    if (await isBlocked(db, uid, userId)) throw new HttpError(403, 'blocked');
    const mid = id(), at = now();
    await db.run(
      `INSERT INTO messages (id,conversation_id,sender_id,recipient_id,body,kind,created_at) VALUES (?,?,?,?,?,?,?)`,
      [mid, conversationId(uid, userId), uid, userId, b.body, 'text', at]);
    const msg = { id: mid, from: uid, to: userId, body: b.body, kind: 'text', at };
    hub.send(userId, { type: 'message.new', message: msg });
    hub.send(uid, { type: 'message.sent', message: msg });
    const talked = await db.get<{ c: number }>(
      `SELECT COUNT(DISTINCT recipient_id) AS c FROM messages WHERE sender_id = ? AND created_at > ?`, [uid, at - 24 * 3600 * 1000]);
    await trackMission(db, uid, 'chat3', 0);
    await db.run(
      `UPDATE mission_progress SET progress = ? WHERE user_id = ? AND day = ? AND mission_id = 'chat3'`,
      [Math.min(3, Number(talked!.c)), uid, new Date().toISOString().slice(0, 10)]);
    reply.code(201);
    return msg;
  }));

  app.post('/v1/chats/:userId/read', authed(ctx, async (req, _p, uid) => {
    const { userId } = z.object({ userId: z.string() }).parse(req.params);
    await db.run(
      `UPDATE messages SET read_at = ? WHERE conversation_id = ? AND recipient_id = ? AND read_at IS NULL`,
      [now(), conversationId(uid, userId), uid]);
    hub.send(userId, { type: 'message.read', by: uid });
    return { ok: true };
  }));
}
