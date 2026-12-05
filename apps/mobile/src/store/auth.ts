import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import { bindTokenStore, get, post } from '@/api/client';
import type { AuthResult, Me, Tokens } from '@/api/types';

const KEY = 'lumo.tokens.v1';

interface AuthState {
  ready: boolean;
  tokens: Tokens | null;
  me: Me | null;
  bootstrap(): Promise<void>;
  login(email: string, password: string): Promise<void>;
  register(input: RegisterInput): Promise<void>;
  refreshMe(): Promise<void>;
  setMe(me: Me): void;
  setCoins(coins: number): void;
  logout(): Promise<void>;
}

export interface RegisterInput {
  email: string; password: string; nickname: string; gender: string; birthDate: string; country: string; interests: string[];
}

export const useAuth = create<AuthState>((set, getState) => {
  const persist = async (t: Tokens | null) => {
    set({ tokens: t });
    try {
      if (t) await SecureStore.setItemAsync(KEY, JSON.stringify(t));
      else await SecureStore.deleteItemAsync(KEY);
    } catch { /* armazenamento indisponível: mantém só em memória */ }
  };

  bindTokenStore({
    get: () => getState().tokens,
    set: persist,
    onLoggedOut: () => set({ me: null }),
  });

  const apply = async (r: AuthResult) => { await persist({ accessToken: r.accessToken, refreshToken: r.refreshToken, expiresIn: r.expiresIn }); set({ me: r.user }); };

  return {
    ready: false, tokens: null, me: null,
    async bootstrap() {
      try {
        const raw = await SecureStore.getItemAsync(KEY);
        if (raw) {
          set({ tokens: JSON.parse(raw) as Tokens });
          await getState().refreshMe();
        }
      } catch { /* sessão inválida: segue deslogado */ }
      set({ ready: true });
    },
    async login(email, password) {
      await apply(await post<AuthResult>('/v1/auth/login', { email, password }).catch((e) => { throw e; }));
    },
    async register(input) { await apply(await post<AuthResult>('/v1/auth/register', input)); },
    async refreshMe() { set({ me: await get<Me>('/v1/me') }); },
    setMe: (me) => set({ me }),
    setCoins: (coins) => { const m = getState().me; if (m) set({ me: { ...m, coins } }); },
    async logout() {
      const t = getState().tokens;
      if (t) await post('/v1/auth/logout', { refreshToken: t.refreshToken }).catch(() => undefined);
      await persist(null);
      set({ me: null });
    },
  };
});
