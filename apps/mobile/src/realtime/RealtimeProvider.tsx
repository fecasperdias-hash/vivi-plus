import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { router } from 'expo-router';
import { useAuth } from '@/store/auth';
import { Socket } from './socket';
import type { ServerEvent } from '@/api/types';

const Ctx = createContext<Socket | null>(null);

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const tokens = useAuth((s) => s.tokens);
  const me = useAuth((s) => s.me);
  const loggedIn = !!tokens && !!me;
  const socket = useMemo(() => new Socket(async () => useAuth.getState().tokens?.accessToken ?? null), []);

  useEffect(() => {
    if (loggedIn) socket.start(); else socket.stop();
    return () => socket.stop();
  }, [loggedIn, socket]);

  // Chamada recebida abre a tela de atendimento em qualquer lugar do app.
  useEffect(() => socket.on((ev) => {
    if (ev.type === 'call.incoming') router.push({ pathname: '/incoming/[callId]', params: { callId: ev.callId, name: ev.from.nickname, avatar: ev.from.avatarUrl ?? '', price: String(ev.pricePerMin), from: ev.from.id } });
    if (ev.type === 'call.billing') useAuth.getState().setCoins(ev.balance);
  }), [socket]);

  return <Ctx.Provider value={socket}>{children}</Ctx.Provider>;
}

export const useSocket = () => {
  const s = useContext(Ctx);
  if (!s) throw new Error('RealtimeProvider ausente');
  return s;
};

/** Assina eventos do servidor enquanto o componente estiver montado. */
export function useServerEvents(handler: (ev: ServerEvent) => void) {
  const socket = useSocket();
  useEffect(() => socket.on(handler), [socket, handler]);
}

export function useOnline(): boolean {
  const socket = useSocket();
  const [online, setOnline] = useState(socket.online);
  useEffect(() => socket.onStatus(setOnline), [socket]);
  return online;
}
