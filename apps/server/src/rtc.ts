import { AccessToken } from 'livekit-server-sdk';
import type { Config } from './config.js';

/** Emite tokens do LiveKit (WebRTC SFU). Cada sala = uma chamada 1:1 ou uma live. */
export async function rtcToken(
  cfg: Config, opts: { room: string; identity: string; name: string; canPublish: boolean; ttlSec?: number },
): Promise<{ url: string; token: string }> {
  const at = new AccessToken(cfg.LIVEKIT_API_KEY, cfg.LIVEKIT_API_SECRET, {
    identity: opts.identity, name: opts.name, ttl: opts.ttlSec ?? 3600,
  });
  at.addGrant({
    room: opts.room, roomJoin: true, canPublish: opts.canPublish,
    canSubscribe: true, canPublishData: opts.canPublish,
  });
  return { url: cfg.LIVEKIT_URL, token: await at.toJwt() };
}
