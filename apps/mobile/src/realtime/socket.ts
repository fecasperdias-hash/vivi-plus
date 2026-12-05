import { WS_URL } from '@/config';
import type { ServerEvent } from '@/api/types';

type Listener = (ev: ServerEvent) => void;

/**
 * Cliente WebSocket com reconexão exponencial, heartbeat e fila de assinantes.
 * O token é renovado pela camada HTTP; aqui só pedimos o token atual a cada tentativa.
 */
export class Socket {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private statusListeners = new Set<(online: boolean) => void>();
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private stopped = true;
  online = false;

  constructor(private getToken: () => Promise<string | null>) {}

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    void this.open();
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.ws?.close();
    this.ws = null;
    this.setOnline(false);
  }

  on(l: Listener) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  onStatus(l: (online: boolean) => void) { this.statusListeners.add(l); return () => { this.statusListeners.delete(l); }; }

  send(payload: object) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(payload));
  }

  private setOnline(v: boolean) {
    if (this.online === v) return;
    this.online = v;
    this.statusListeners.forEach((l) => l(v));
  }

  private async open() {
    const token = await this.getToken();
    if (!token || this.stopped) return;
    const ws = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}`);
    this.ws = ws;
    ws.onopen = () => {
      this.attempt = 0;
      this.heartbeat = setInterval(() => this.send({ type: 'ping' }), 25_000);
    };
    ws.onmessage = (e) => {
      try {
        const ev = JSON.parse(String(e.data)) as ServerEvent;
        if (ev.type === 'ready') this.setOnline(true);
        this.listeners.forEach((l) => l(ev));
      } catch { /* ignora mensagens malformadas */ }
    };
    ws.onclose = () => {
      if (this.heartbeat) clearInterval(this.heartbeat);
      this.setOnline(false);
      if (this.stopped) return;
      const delay = Math.min(30_000, 500 * 2 ** this.attempt++) + Math.random() * 300;
      this.timer = setTimeout(() => void this.open(), delay);
    };
    ws.onerror = () => ws.close();
  }
}
