import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx, UserRow } from '../ctx.js';
import { isBlocked, publicUser } from '../ctx.js';
import { verifyAccess } from '../auth.js';
import { now } from '../util.js';

const clientEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ping') }),
  z.object({ type: z.literal('typing'), to: z.string() }),
  z.object({ type: z.literal('live.chat'), liveId: z.string(), body: z.string().trim().min(1).max(300) }),
]);

const DISCONNECT_GRACE_MS = 15_000;

/**
 * Canal em tempo real: mensagens, digitando, sinalização de chamadas e chat/presentes de lives.
 * Autenticação por `?token=<accessToken>` (WebSocket do RN não envia cabeçalhos customizados).
 */
export function realtimeRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, hub, cfg } = ctx;

  app.get('/v1/ws', { websocket: true }, async (socket, req) => {
    let uid: string;
    try {
      const token = z.string().parse((req.query as Record<string, unknown>).token);
      uid = (await verifyAccess(cfg, token)).id;
      const u = await db.get<{ banned: number }>(`SELECT banned FROM users WHERE id = ?`, [uid]);
      if (!u || u.banned) throw new Error('banned');
    } catch {
      socket.close(4401, 'unauthorized');
      return;
    }

    hub.add(uid, socket);
    await db.run(`UPDATE users SET status = 'online', last_seen = ? WHERE id = ?`, [now(), uid]);
    socket.send(JSON.stringify({ type: 'ready', userId: uid }));

    socket.on('message', async (raw: Buffer) => {
      let ev: z.infer<typeof clientEvent>;
      try { ev = clientEvent.parse(JSON.parse(raw.toString())); } catch { return; }
      if (ev.type === 'ping') { socket.send(JSON.stringify({ type: 'pong', at: now() })); return; }
      if (ev.type === 'typing') {
        if (!(await isBlocked(db, uid, ev.to))) hub.send(ev.to, { type: 'typing', from: uid });
        return;
      }
      if (ev.type === 'live.chat') {
        if (!hub.roomMembers(ev.liveId).includes(uid)) return;
        const me = await db.get<UserRow>(`SELECT * FROM users WHERE id = ?`, [uid]);
        if (!me) return;
        hub.broadcastRoom(ev.liveId, { type: 'live.chat', liveId: ev.liveId, from: publicUser(me), body: ev.body, at: now() });
      }
    });

    socket.on('close', async () => {
     try {
      const last = hub.drop(uid, socket);
      if (!last) return;
      await db.run(`UPDATE users SET status = 'offline', last_seen = ? WHERE id = ?`, [now(), uid]);
      const rooms = hub.leaveAllRooms(uid);
      await hub.onUserGone?.(uid, rooms);
      // Queda de conexão durante chamada: espera a reconexão antes de encerrar (cobrança só vale com os dois presentes).
      setTimeout(async () => {
        if (hub.isOnline(uid)) return;
        const open = await db.all<{ id: string }>(
          `SELECT id FROM calls WHERE (caller_id = ? OR callee_id = ?) AND state IN ('ringing','active')`, [uid, uid]);
        for (const c of open) await ctx.calls.end(uid, c.id).catch(() => undefined);
      }, DISCONNECT_GRACE_MS).unref();
     } catch (err) {
      req.log.warn({ err }, 'ws close cleanup failed');
     }
    });
  });
}
