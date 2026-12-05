import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authed, isBlocked, publicUser, type Ctx, type UserRow } from '../ctx.js';
import { rtcToken } from '../rtc.js';
import { HttpError, id, now } from '../util.js';
import { adjustCoins, creditEarnings } from '../wallet.js';
import { trackMission } from '../services/missions.js';
import type { CallRow } from '../services/calls.js';

interface LiveRow { id: string; host_id: string; title: string; room: string; state: string; viewers: number; peak_viewers: number; started_at: number; ended_at: number | null }

export function callRoutes(app: FastifyInstance, ctx: Ctx) {
  const { cfg, db } = ctx;

  const view = (c: CallRow) => ({
    id: c.id, callerId: c.caller_id, calleeId: c.callee_id, state: c.state, pricePerMin: Number(c.price_per_min),
    freeSeconds: Number(c.free_seconds_left), billedMinutes: Number(c.billed_minutes), coinsSpent: Number(c.coins_spent),
    createdAt: Number(c.created_at), answeredAt: c.answered_at ? Number(c.answered_at) : null,
    endedAt: c.ended_at ? Number(c.ended_at) : null, endReason: c.end_reason,
  });

  const tokenFor = async (c: CallRow, uid: string) => {
    const u = await db.get<UserRow>(`SELECT nickname FROM users WHERE id = ?`, [uid] as string[]);
    return rtcToken(cfg, { room: c.room, identity: uid, name: u?.nickname ?? 'user', canPublish: true, ttlSec: 2 * 3600 });
  };

  app.post('/v1/calls', authed(ctx, async (req, reply, uid) => {
    const b = z.object({ calleeId: z.string() }).parse(req.body);
    const c = await ctx.calls.start(uid, b.calleeId);
    reply.code(201);
    return { call: view(c), rtc: await tokenFor(c, uid) };
  }));

  app.post('/v1/calls/:callId/accept', authed(ctx, async (req, _p, uid) => {
    const { callId } = z.object({ callId: z.string() }).parse(req.params);
    const c = await ctx.calls.accept(uid, callId);
    return { call: view(c), rtc: await tokenFor(c, uid) };
  }));

  /** Encerrar, recusar (callee, tocando) ou cancelar (caller, tocando). */
  app.post('/v1/calls/:callId/end', authed(ctx, async (req, _p, uid) => {
    const { callId } = z.object({ callId: z.string() }).parse(req.params);
    return { call: view(await ctx.calls.end(uid, callId)) };
  }));

  /** Token de vídeo só é emitido com a chamada ativa (ambos já aceitaram). */
  app.get('/v1/calls/:callId/rtc', authed(ctx, async (req, _p, uid) => {
    const { callId } = z.object({ callId: z.string() }).parse(req.params);
    const c = await ctx.calls.get(callId);
    if (c.caller_id !== uid && c.callee_id !== uid) throw new HttpError(403, 'not_participant');
    if (c.state !== 'active') throw new HttpError(409, 'call_not_active');
    return { call: view(c), rtc: await tokenFor(c, uid) };
  }));

  app.get('/v1/calls/:callId', authed(ctx, async (req, _p, uid) => {
    const { callId } = z.object({ callId: z.string() }).parse(req.params);
    const c = await ctx.calls.get(callId);
    if (c.caller_id !== uid && c.callee_id !== uid) throw new HttpError(403, 'not_participant');
    return { call: view(c) };
  }));

  app.get('/v1/calls', authed(ctx, async (req, _p, uid) => {
    const q = z.object({ missed: z.coerce.boolean().default(false) }).parse(req.query);
    const rows = await db.all<CallRow>(
      `SELECT * FROM calls WHERE (caller_id = ? OR callee_id = ?) ${q.missed ? `AND state = 'missed' AND callee_id = ?` : ''}
       ORDER BY created_at DESC LIMIT 50`, q.missed ? [uid, uid, uid] : [uid, uid]);
    const items = [];
    for (const c of rows) {
      const otherId = c.caller_id === uid ? c.callee_id : c.caller_id;
      const o = await db.get<UserRow>(`SELECT * FROM users WHERE id = ?`, [otherId]);
      items.push({ ...view(c), direction: c.caller_id === uid ? 'out' : 'in', user: o ? publicUser(o) : null });
    }
    return { items };
  }));
}

export function liveRoutes(app: FastifyInstance, ctx: Ctx) {
  const { cfg, db, hub } = ctx;

  const liveView = async (l: LiveRow) => {
    const h = await db.get<UserRow>(`SELECT * FROM users WHERE id = ?`, [l.host_id]);
    return {
      id: l.id, title: l.title, viewers: Number(l.viewers), startedAt: Number(l.started_at),
      host: h ? publicUser(h) : null,
    };
  };

  app.get('/v1/lives', authed(ctx, async (req, _p, uid) => {
    const q = z.object({ country: z.string().length(2).toUpperCase().optional(), cursor: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(30).default(12) }).parse(req.query);
    const rows = await db.all<LiveRow>(
      `SELECT l.* FROM lives l JOIN users u ON u.id = l.host_id
       WHERE l.state = 'live' ${q.country ? 'AND u.country = ?' : ''}
       AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = u.id AND b.blocked_id = ?) OR (b.blocker_id = ? AND b.blocked_id = u.id))
       ORDER BY l.viewers DESC, l.started_at DESC LIMIT ? OFFSET ?`,
      [...(q.country ? [q.country] : []), uid, uid, q.limit, q.cursor]);
    const items = [];
    for (const l of rows) items.push(await liveView(l));
    return { items, nextCursor: rows.length === q.limit ? q.cursor + rows.length : null };
  }));

  app.post('/v1/lives', authed(ctx, async (req, reply, uid) => {
    const b = z.object({ title: z.string().trim().min(2).max(60) }).parse(req.body);
    const me = await db.get<UserRow>(`SELECT * FROM users WHERE id = ?`, [uid]);
    if (!me?.is_creator) throw new HttpError(403, 'creator_only');
    if (await ctx.calls.isBusy(uid)) throw new HttpError(409, 'busy');
    const open = await db.get(`SELECT 1 AS x FROM lives WHERE host_id = ? AND state = 'live'`, [uid]);
    if (open) throw new HttpError(409, 'already_live');
    const lid = id();
    await db.run(`INSERT INTO lives (id,host_id,title,room,state,started_at) VALUES (?,?,?,?,?,?)`, [lid, uid, b.title, `live_${lid}`, 'live', now()]);
    hub.joinRoom(lid, uid);
    reply.code(201);
    return {
      id: lid, rtc: await rtcToken(cfg, { room: `live_${lid}`, identity: uid, name: me.nickname, canPublish: true, ttlSec: 6 * 3600 }),
    };
  }));

  app.post('/v1/lives/:liveId/join', authed(ctx, async (req, _p, uid) => {
    const { liveId } = z.object({ liveId: z.string() }).parse(req.params);
    const l = await db.get<LiveRow>(`SELECT * FROM lives WHERE id = ? AND state = 'live'`, [liveId]);
    if (!l) throw new HttpError(404, 'live_not_found');
    if (await isBlocked(db, uid, l.host_id)) throw new HttpError(403, 'blocked');
    const me = await db.get<UserRow>(`SELECT nickname FROM users WHERE id = ?`, [uid] as string[]);
    const already = hub.roomMembers(liveId).includes(uid);
    hub.joinRoom(liveId, uid);
    if (!already && uid !== l.host_id) {
      await db.run(`UPDATE lives SET viewers = viewers + 1, peak_viewers = CASE WHEN viewers + 1 > peak_viewers THEN viewers + 1 ELSE peak_viewers END WHERE id = ?`, [liveId]);
      const cur = await db.get<{ viewers: number }>(`SELECT viewers FROM lives WHERE id = ?`, [liveId]);
      hub.broadcastRoom(liveId, { type: 'live.viewers', liveId, viewers: Number(cur!.viewers) });
    }
    return {
      live: await liveView((await db.get<LiveRow>(`SELECT * FROM lives WHERE id = ?`, [liveId]))!),
      rtc: await rtcToken(cfg, { room: l.room, identity: uid, name: me?.nickname ?? 'viewer', canPublish: false, ttlSec: 3600 }),
    };
  }));

  const leave = async (liveId: string, uid: string) => {
    const l = await db.get<LiveRow>(`SELECT * FROM lives WHERE id = ?`, [liveId]);
    if (!l) return;
    const was = hub.roomMembers(liveId).includes(uid);
    hub.leaveRoom(liveId, uid);
    if (was && uid !== l.host_id && l.state === 'live') {
      await db.run(`UPDATE lives SET viewers = CASE WHEN viewers > 0 THEN viewers - 1 ELSE 0 END WHERE id = ?`, [liveId]);
      const cur = await db.get<{ viewers: number }>(`SELECT viewers FROM lives WHERE id = ?`, [liveId]);
      hub.broadcastRoom(liveId, { type: 'live.viewers', liveId, viewers: Number(cur!.viewers) });
    }
  };
  ctx.hub.onUserGone = async (uid, rooms) => { for (const r of rooms) await leave(r, uid); };

  app.post('/v1/lives/:liveId/leave', authed(ctx, async (req, _p, uid) => {
    const { liveId } = z.object({ liveId: z.string() }).parse(req.params);
    await leave(liveId, uid);
    return { ok: true };
  }));

  app.post('/v1/lives/:liveId/end', authed(ctx, async (req, _p, uid) => {
    const { liveId } = z.object({ liveId: z.string() }).parse(req.params);
    const l = await db.get<LiveRow>(`SELECT * FROM lives WHERE id = ?`, [liveId]);
    if (!l) throw new HttpError(404, 'live_not_found');
    if (l.host_id !== uid) throw new HttpError(403, 'not_host');
    await db.run(`UPDATE lives SET state = 'ended', ended_at = ?, viewers = 0 WHERE id = ? AND state = 'live'`, [now(), liveId]);
    hub.broadcastRoom(liveId, { type: 'live.ended', liveId });
    for (const m of hub.roomMembers(liveId)) hub.leaveRoom(liveId, m);
    return { ok: true, peakViewers: Number(l.peak_viewers) };
  }));

  // ---------- Presentes ----------
  app.get('/v1/gifts', async () => ({ items: await db.all(`SELECT id,name,price,icon FROM gifts ORDER BY position`) }));

  app.post('/v1/gifts/send', authed(ctx, async (req, reply, uid) => {
    const b = z.object({
      giftId: z.string(), recipientId: z.string(),
      context: z.enum(['live', 'call', 'chat']), contextId: z.string().optional(),
      idempotencyKey: z.string().max(100).optional(),
    }).parse(req.body);
    if (b.recipientId === uid) throw new HttpError(400, 'self_gift');
    const gift = await db.get<{ id: string; name: string; price: number; icon: string }>(`SELECT * FROM gifts WHERE id = ?`, [b.giftId]);
    if (!gift) throw new HttpError(404, 'gift_not_found');
    const rec = await db.get<UserRow>(`SELECT * FROM users WHERE id = ? AND banned = 0`, [b.recipientId]);
    if (!rec) throw new HttpError(404, 'user_not_found');
    if (await isBlocked(db, uid, b.recipientId)) throw new HttpError(403, 'blocked');
    if (b.context === 'live') {
      const l = b.contextId ? await db.get<LiveRow>(`SELECT * FROM lives WHERE id = ? AND state = 'live'`, [b.contextId]) : undefined;
      if (!l || l.host_id !== b.recipientId) throw new HttpError(422, 'invalid_context');
    }
    const sid = id();
    const balance = await adjustCoins(db, uid, -Number(gift.price), 'gift_sent', sid, b.idempotencyKey ? `gift:${uid}:${b.idempotencyKey}` : undefined);
    await creditEarnings(db, b.recipientId, Math.floor(Number(gift.price) * cfg.CREATOR_SHARE), 'gift_received', sid);
    await db.run(
      `INSERT INTO gift_sends (id,gift_id,sender_id,recipient_id,context,context_id,price,created_at) VALUES (?,?,?,?,?,?,?,?)`,
      [sid, gift.id, uid, b.recipientId, b.context, b.contextId ?? null, gift.price, now()]);
    await trackMission(db, uid, 'gift1');
    const sender = await db.get<UserRow>(`SELECT * FROM users WHERE id = ?`, [uid]);
    const ev = { type: 'gift.received', sendId: sid, gift: { id: gift.id, name: gift.name, icon: gift.icon, price: Number(gift.price) }, from: publicUser(sender!), context: b.context, contextId: b.contextId ?? null };
    hub.send(b.recipientId, ev);
    if (b.context === 'live' && b.contextId) hub.broadcastRoom(b.contextId, { ...ev, type: 'live.gift' });
    reply.code(201);
    return { ok: true, balance };
  }));
}
