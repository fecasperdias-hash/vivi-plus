export type Gender = 'male' | 'female' | 'other' | 'unspecified';
export type Presence = 'online' | 'busy' | 'offline';

export interface PublicUser {
  id: string; nickname: string; gender: Gender; country: string; bio: string;
  avatarUrl: string | null; isCreator: boolean; callPrice: number; isVip: boolean;
  status?: Presence; distanceKm?: number;
}

export interface Me extends PublicUser {
  email: string | null; birthDate: string; coins: number; earnings: number; vipUntil: number;
  photos: { id: string; url: string }[]; interests: string[];
}

export interface Profile extends PublicUser {
  photos: { id: string; url: string }[]; following: boolean; fans: number; interests: string[];
}

export interface Tokens { accessToken: string; refreshToken: string; expiresIn: number }
export interface AuthResult extends Tokens { user: Me }

export interface Message { id: string; from: string; to?: string; body: string; kind: string; at: number; readAt?: number | null }
export interface ChatPreview { user: PublicUser; lastMessage: { body: string; kind: string; at: number }; unread: number }

export type CallState = 'ringing' | 'active' | 'ended' | 'missed' | 'declined' | 'cancelled';
export interface Call {
  id: string; callerId: string; calleeId: string; state: CallState; pricePerMin: number;
  freeSeconds: number; billedMinutes: number; coinsSpent: number; createdAt: number;
  answeredAt: number | null; endedAt: number | null; endReason: string | null;
}
export interface RtcGrant { url: string; token: string }
export interface CallHistoryItem extends Call { direction: 'in' | 'out'; user: PublicUser | null }

export interface Live { id: string; title: string; viewers: number; startedAt: number; host: PublicUser | null }
export interface Gift { id: string; name: string; price: number; icon: string }

export interface Wallet { coins: number; earnings: number; vipUntil: number; videoPasses: number }
export interface Package { id: string; type: 'coins' | 'vip'; coins: number; bonus: number; vipDays: number; amountCents: number; currency: string }
export interface LedgerItem { id: string; kind: string; amount: number; balance_after: number; currency: string; created_at: number }

export interface Mission { id: string; title: string; target: number; rewardCoins: number; rewardPassSeconds?: number; progress: number; claimed: boolean }
export interface Rewards { checkin: { claimedToday: boolean; streak: number; rewards: number[] }; missions: Mission[] }

/** Eventos do servidor via WebSocket. */
export type ServerEvent =
  | { type: 'ready'; userId: string }
  | { type: 'pong'; at: number }
  | { type: 'message.new' | 'message.sent'; message: Message }
  | { type: 'message.read'; by: string }
  | { type: 'typing'; from: string }
  | { type: 'call.incoming'; callId: string; pricePerMin: number; from: PublicUser }
  | { type: 'call.accepted'; callId: string; freeSeconds: number }
  | { type: 'call.billing'; callId: string; minute: number; charged: number; balance: number }
  | { type: 'call.ended'; callId: string; reason: string }
  | { type: 'live.viewers'; liveId: string; viewers: number }
  | { type: 'live.chat'; liveId: string; from: PublicUser; body: string; at: number }
  | { type: 'live.gift' | 'gift.received'; sendId: string; gift: Gift; from: PublicUser; context: string; contextId: string | null; liveId?: string }
  | { type: 'live.ended'; liveId: string };
