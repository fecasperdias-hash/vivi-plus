import type { WebSocket } from 'ws';

export type ServerEvent = { type: string; [k: string]: unknown };

/** Registro de conexões WebSocket por usuário e por sala de live. */
export class Hub {
  private users = new Map<string, Set<WebSocket>>();
  private rooms = new Map<string, Set<string>>(); // liveId -> userIds
  /** Chamado quando o usuário perde a última conexão (salas que ele ocupava). */
  onUserGone?: (userId: string, rooms: string[]) => Promise<void>;

  add(userId: string, ws: WebSocket) {
    let s = this.users.get(userId);
    if (!s) this.users.set(userId, (s = new Set()));
    s.add(ws);
  }
  /** Retorna true quando era a última conexão do usuário. */
  drop(userId: string, ws: WebSocket): boolean {
    const s = this.users.get(userId);
    s?.delete(ws);
    if (s && s.size === 0) { this.users.delete(userId); return true; }
    return false;
  }
  isOnline(userId: string) { return this.users.has(userId); }

  send(userId: string, ev: ServerEvent) {
    const payload = JSON.stringify(ev);
    for (const ws of this.users.get(userId) ?? []) if (ws.readyState === 1) ws.send(payload);
  }
  joinRoom(liveId: string, userId: string) {
    let s = this.rooms.get(liveId);
    if (!s) this.rooms.set(liveId, (s = new Set()));
    s.add(userId);
  }
  leaveRoom(liveId: string, userId: string) {
    const s = this.rooms.get(liveId);
    s?.delete(userId);
    if (s && s.size === 0) this.rooms.delete(liveId);
  }
  leaveAllRooms(userId: string): string[] {
    const left: string[] = [];
    for (const [liveId, s] of this.rooms) {
      if (s.delete(userId)) { left.push(liveId); if (s.size === 0) this.rooms.delete(liveId); }
    }
    return left;
  }
  roomMembers(liveId: string) { return [...(this.rooms.get(liveId) ?? [])]; }
  broadcastRoom(liveId: string, ev: ServerEvent) {
    for (const uid of this.roomMembers(liveId)) this.send(uid, ev);
  }
}
