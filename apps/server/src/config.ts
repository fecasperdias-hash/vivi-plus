import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  HOST: z.string().default('0.0.0.0'),
  APP_NAME: z.string().default('VIVI+'),
  DATABASE_URL: z.string().default('sqlite:./lumo.db'),
  JWT_SECRET: z.string().min(16).default('dev-only-secret-change-me-please'),
  ACCESS_TTL_SEC: z.coerce.number().default(15 * 60),
  REFRESH_TTL_SEC: z.coerce.number().default(30 * 24 * 3600),
  LIVEKIT_URL: z.string().default('ws://127.0.0.1:7880'),
  LIVEKIT_API_KEY: z.string().default('devkey'),
  LIVEKIT_API_SECRET: z.string().default('devsecret-devsecret-devsecret-123'),
  GOOGLE_CLIENT_IDS: z.string().default(''),
  PAYMENTS_PROVIDER: z.enum(['mock', 'stripe']).default('mock'),
  STRIPE_SECRET_KEY: z.string().default(''),
  STRIPE_WEBHOOK_SECRET: z.string().default(''),
  // Percentual dos ganhos que vai para quem recebe (criador).
  CREATOR_SHARE: z.coerce.number().min(0).max(1).default(0.5),
  DEFAULT_CALL_PRICE: z.coerce.number().int().default(60),
  FREE_PASS_SECONDS: z.coerce.number().int().default(20),
  MIN_AGE: z.coerce.number().int().default(18),
  AUTH_RATE_LIMIT: z.coerce.number().int().default(10),
  GOOGLE_PLAY_PACKAGE: z.string().default('app.vivi.mobile'),
  // Caminho do JSON da conta de serviço (Play Console > Configuração > Acesso à API). Vazio = Play Billing desligado.
  GOOGLE_PLAY_SERVICE_ACCOUNT_FILE: z.string().default(''),
  PUBLIC_SITE_URL: z.string().url().default('https://example.com'),
  CORS_ORIGINS: z.string().default('*'),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const cfg = schema.parse(env);
  if (cfg.NODE_ENV === 'production') {
    if (cfg.JWT_SECRET.startsWith('dev-only')) throw new Error('JWT_SECRET must be set in production');
    if (cfg.PAYMENTS_PROVIDER === 'mock') throw new Error('PAYMENTS_PROVIDER=mock is not allowed in production');
  }
  return cfg;
}
