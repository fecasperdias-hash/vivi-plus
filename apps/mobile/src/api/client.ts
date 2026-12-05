import { API_URL } from '@/config';
import type { Tokens } from './types';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}

/** Ponte com a store de autenticação (evita import circular). */
export interface TokenStore {
  get(): Tokens | null;
  set(t: Tokens | null): Promise<void>;
  onLoggedOut(): void;
}

let store: TokenStore = { get: () => null, set: async () => {}, onLoggedOut: () => {} };
export const bindTokenStore = (s: TokenStore) => { store = s; };

let refreshing: Promise<Tokens | null> | null = null;

/** Renovação com single-flight: várias requisições 401 simultâneas compartilham um único refresh. */
async function refresh(): Promise<Tokens | null> {
  const cur = store.get();
  if (!cur) return null;
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${API_URL}/v1/auth/refresh`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: cur.refreshToken }),
      });
      if (!res.ok) { await store.set(null); store.onLoggedOut(); return null; }
      const next = (await res.json()) as Tokens;
      await store.set(next);
      return next;
    } catch {
      return null; // falha de rede: mantém a sessão
    } finally {
      setTimeout(() => { refreshing = null; }, 0);
    }
  })();
  return refreshing;
}

async function raw(method: string, path: string, body: unknown, token: string | null): Promise<Response> {
  return fetch(`${API_URL}${path}`, {
    method,
    headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export async function api<T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown, opts: { auth?: boolean } = {}): Promise<T> {
  const auth = opts.auth ?? true;
  let res = await raw(method, path, body, auth ? store.get()?.accessToken ?? null : null);
  if (res.status === 401 && auth) {
    const next = await refresh();
    if (next) res = await raw(method, path, body, next.accessToken);
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'error', data.message);
  return data as T;
}

export const get = <T>(path: string) => api<T>('GET', path);
export const post = <T>(path: string, body: unknown = {}) => api<T>('POST', path, body);
export const patch = <T>(path: string, body: unknown) => api<T>('PATCH', path, body);
export const del = <T>(path: string) => api<T>('DELETE', path);

/** Mensagem amigável a partir de um código de erro da API. */
export function errorMessage(e: unknown): string {
  if (!(e instanceof ApiError)) return 'Sem conexão. Tente novamente.';
  const m: Record<string, string> = {
    bad_credentials: 'E-mail ou senha incorretos.', email_taken: 'Este e-mail já está em uso.',
    underage: 'É preciso ter 18 anos ou mais.', insufficient_coins: 'Você não tem moedas suficientes.',
    callee_offline: 'A pessoa está offline.', busy: 'A pessoa está ocupada em outra chamada.',
    blocked: 'Não é possível interagir com este usuário.', no_one_available: 'Ninguém disponível agora. Tente de novo em instantes.',
    validation_error: 'Confira os dados informados.', banned: 'Conta suspensa.', creator_only: 'Disponível apenas para criadores.',
    already_claimed: 'Recompensa já resgatada hoje.',
  };
  return m[e.code] ?? e.message ?? 'Algo deu errado.';
}
