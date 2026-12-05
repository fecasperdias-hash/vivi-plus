import type { Config } from '../config.js';
import type { Db } from '../db.js';
import type { Hub } from '../hub.js';
import { HttpError, id, now } from '../util.js';
import { adjustCoins, creditEarnings } from '../wallet.js';
import { trackMission } from './missions.js';
import { isBlocked, publicUser, type UserRow } from '../ctx.js';

export interface CallRow {
  id: string; caller_id: string; callee_id: string; room: string; state: 'ringing' | 'active' | 'ended' | 'missed' | 'declined' | 'cancelled';
  price_per_min: number; free_seconds_left: number; billed_minutes: number; coins_spent: number;
  created_at: number; answered_at: number | null; ended_at: number | null; end_reason: string | null;
}

const RING_TIMEOUT_MS = 30_000;
const TICK_MS = 2_000;

/**
 * Chamadas 1:1 com cobrança por minuto adiantado.
 * - O primeiro "passe" de vídeo não usado vira segundos grátis.
 * - Depois dos segundos grátis, cada minuto é cobrado ao começar; sem saldo a chamada termina.
 * - Quem recebe é pago (parte do valor) somente se for criador; entre usuários comuns a chamada é grátis.
 */
export class Calls {
  private ring = new Map<string, NodeJS.Timeout>();
  private ticks = new Map<string, NodeJS.Timeout>();

  constructor(private cfg: Config, private db: Db, private hub: Hub) {}

  async sweepStale() {
    await this.db.run(
      `UPDATE calls SET state = 'ended', ended_at = ?, end_reason = 'server_restart' WHERE state IN ('ringing','active')`,
      [now()]);
  }

  stop() {
    for (const t of [...this.ring.values(), ...this.ticks.values()]) clearTimeout(t);
    this.ring.clear(); this.ticks.clear();
  }

  async isBusy(userId: string): Promise<boolean> {
    return !!(await this.db.get(
      `SELECT 1 AS x FROM calls WHERE (caller_id = ? OR callee_id = ?) AND state IN ('ringing','active')`, [userId, userId]));
  }

  async get(callId: string): Promise<CallRow> {
    const c = await this.db.get<CallRow>(`SELECT * FROM calls WHERE id = ?`, [callId]);
    if (!c) throw new HttpError(404, 'call_not_found');
    return c;
  }

  async start(callerId: string, calleeId: string): Promise<CallRow> {
    if (callerId === calleeId) throw new HttpError(400, 'self_call');
    const [caller, callee] = await Promise.all([
      this.db.get<UserRow>(`SELECT * FROM users WHERE id = ?`, [callerId]),
      this.db.get<UserRow>(`SELECT * FROM users WHERE id = ? AND banned = 0`, [calleeId]),
    ]);
    if (!caller || !callee) throw new HttpError(404, 'user_not_found');
    if (await isBlocked(this.db, callerId, calleeId)) throw new HttpError(403, 'blocked');
    if (!this.hub.isOnline(calleeId)) throw new HttpError(409, 'callee_offline');
    if ((await this.isBusy(callerId)) || (await this.isBusy(calleeId))) throw new HttpError(409, 'busy');

    const price = callee.is_creator ? Number(callee.call_price) : 0;
    const pass = await this.nextPass(callerId);
    if (price > 0 && !pass && Number(caller.coins) < price) throw new HttpError(402, 'insufficient_coins');

    const callId = id();
    const row: CallRow = {
      id: callId, caller_id: callerId, callee_id: calleeId, room: `call_${callId}`, state: 'ringing',
      price_per_min: price, free_seconds_left: 0, billed_minutes: 0, coins_spent: 0,
      created_at: now(), answered_at: null, ended_at: null, end_reason: null,
    };
    await this.db.run(
      `INSERT INTO calls (id,caller_id,callee_id,room,state,price_per_min,free_seconds_left,billed_minutes,coins_spent,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [row.id, callerId, calleeId, row.room, 'ringing', price, 0, 0, 0, row.created_at]);

    this.hub.send(calleeId, {
      type: 'call.incoming', callId, pricePerMin: price, from: publicUser(caller),
    });
    this.ring.set(callId, setTimeout(() => void this.expire(callId), RING_TIMEOUT_MS));
    return row;
  }

  private async nextPass(userId: string) {
    return this.db.get<{ id: string; seconds: number }>(
      `SELECT id, seconds FROM call_passes WHERE user_id = ? AND used = 0 AND expires_at > ? ORDER BY expires_at ASC LIMIT 1`,
      [userId, now()]);
  }

  private async expire(callId: string) {
    this.ring.delete(callId);
    const c = await this.db.get<CallRow>(`SELECT * FROM calls WHERE id = ?`, [callId]);
    if (!c || c.state !== 'ringing') return;
    await this.db.run(`UPDATE calls SET state = 'missed', ended_at = ?, end_reason = 'timeout' WHERE id = ?`, [now(), callId]);
    for (const u of [c.caller_id, c.callee_id]) this.hub.send(u, { type: 'call.ended', callId, reason: 'timeout' });
  }

  async accept(calleeId: string, callId: string): Promise<CallRow> {
    const c = await this.get(callId);
    if (c.callee_id !== calleeId) throw new HttpError(403, 'not_callee');
    if (c.state !== 'ringing') throw new HttpError(409, 'not_ringing');
    clearTimeout(this.ring.get(callId)); this.ring.delete(callId);

    let free = 0;
    if (c.price_per_min > 0) {
      const pass = await this.nextPass(c.caller_id);
      if (pass) {
        const r = await this.db.run(`UPDATE call_passes SET used = 1 WHERE id = ? AND used = 0`, [pass.id]);
        if (r.changes) free = Number(pass.seconds);
      }
    }
    const answeredAt = now();
    await this.db.run(
      `UPDATE calls SET state = 'active', answered_at = ?, free_seconds_left = ? WHERE id = ?`, [answeredAt, free, callId]);
    const next = { ...c, state: 'active' as const, answered_at: answeredAt, free_seconds_left: free };
    this.hub.send(c.caller_id, { type: 'call.accepted', callId, freeSeconds: free });
    await this.tick(callId); // cobra o primeiro minuto imediatamente quando não há segundos grátis
    this.ticks.set(callId, setInterval(() => void this.tick(callId), TICK_MS));
    return next;
  }

  private async tick(callId: string) {
    const c = await this.db.get<CallRow>(`SELECT * FROM calls WHERE id = ?`, [callId]);
    if (!c || c.state !== 'active' || !c.answered_at) { this.clearTick(callId); return; }
    if (c.price_per_min <= 0) return;
    const elapsed = Math.floor((now() - Number(c.answered_at)) / 1000);
    const free = Number(c.free_seconds_left);
    const required = elapsed < free ? 0 : Math.floor((elapsed - free) / 60) + 1;
    let billed = Number(c.billed_minutes);
    while (billed < required) {
      try {
        const bal = await adjustCoins(this.db, c.caller_id, -c.price_per_min, 'call_charge', callId);
        await creditEarnings(this.db, c.callee_id, Math.floor(c.price_per_min * this.cfg.CREATOR_SHARE), 'call_earning', callId);
        billed++;
        await this.db.run(
          `UPDATE calls SET billed_minutes = ?, coins_spent = coins_spent + ? WHERE id = ?`, [billed, c.price_per_min, callId]);
        this.hub.send(c.caller_id, { type: 'call.billing', callId, minute: billed, charged: c.price_per_min, balance: bal });
      } catch (e) {
        if (e instanceof HttpError && e.code === 'insufficient_coins') {
          await this.finish(c, 'insufficient_coins');
          return;
        }
        throw e;
      }
    }
  }

  private clearTick(callId: string) {
    const t = this.ticks.get(callId);
    if (t) { clearInterval(t); this.ticks.delete(callId); }
  }

  async end(userId: string, callId: string): Promise<CallRow> {
    const c = await this.get(callId);
    if (c.caller_id !== userId && c.callee_id !== userId) throw new HttpError(403, 'not_participant');
    if (!['ringing', 'active'].includes(c.state)) return c;
    if (c.state === 'ringing') {
      const reason = userId === c.caller_id ? 'cancelled' : 'declined';
      return this.finish(c, reason, reason);
    }
    return this.finish(c, 'hangup');
  }

  private async finish(c: CallRow, reason: string, state: CallRow['state'] = 'ended'): Promise<CallRow> {
    clearTimeout(this.ring.get(c.id)); this.ring.delete(c.id);
    this.clearTick(c.id);
    const endedAt = now();
    const r = await this.db.run(
      `UPDATE calls SET state = ?, ended_at = ?, end_reason = ? WHERE id = ? AND state IN ('ringing','active')`,
      [state, endedAt, reason, c.id]);
    if (!r.changes) return this.get(c.id);
    if (c.state === 'active' && c.answered_at && endedAt - Number(c.answered_at) >= 10_000) {
      await trackMission(this.db, c.caller_id, 'call1');
    }
    for (const u of [c.caller_id, c.callee_id]) this.hub.send(u, { type: 'call.ended', callId: c.id, reason });
    return this.get(c.id);
  }
}
