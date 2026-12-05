import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import { ZodError } from 'zod';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { migrate, seed } from './schema.js';
import { Hub } from './hub.js';
import { Calls } from './services/calls.js';
import type { Ctx } from './ctx.js';
import { HttpError } from './util.js';
import { accountRoutes } from './routes/accounts.js';
import { socialRoutes } from './routes/social.js';
import { callRoutes, liveRoutes } from './routes/live.js';
import { shopRoutes } from './routes/shop.js';
import { realtimeRoutes } from './routes/realtime.js';
import { createGooglePlay, startVoidedPoller, type GooglePlay } from './services/googleplay.js';

export async function buildApp(cfg: Config, db: Db, opts: { google?: GooglePlay | null } = {}): Promise<{ app: FastifyInstance; ctx: Ctx }> {
  await migrate(db);
  await seed(db);

  const hub = new Hub();
  const calls = new Calls(cfg, db, hub);
  await calls.sweepStale();
  const ctx: Ctx = { cfg, db, hub, calls, google: opts.google !== undefined ? opts.google : createGooglePlay(cfg) };

  const app = Fastify({
    logger: cfg.NODE_ENV === 'test' ? false : { level: 'info', redact: ['req.headers.authorization'] },
    trustProxy: true,
  });

  await app.register(helmet);
  await app.register(cors, { origin: cfg.CORS_ORIGINS === '*' ? true : cfg.CORS_ORIGINS.split(',') });
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute' });
  await app.register(websocket, { options: { maxPayload: 16 * 1024 } });

  // Corpo JSON vazio (ex.: DELETE com Content-Type json) vale como "sem corpo" em vez de erro 400.
  const defaultJson = app.getDefaultJsonParser('error', 'error');
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    if (body === '' || body == null) return done(null, undefined);
    defaultJson(req, body as string, done);
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.code, message: err.message });
    if (err instanceof ZodError) return reply.code(400).send({ error: 'validation_error', issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.code(status).send({ error: 'bad_request', message: (err as Error).message });
    app.log.error(err);
    return reply.code(500).send({ error: 'internal_error' });
  });

  ctx.log = app.log;
  const poller = cfg.NODE_ENV === 'test' ? null : startVoidedPoller(ctx);

  app.get('/health', async () => ({ ok: true, name: cfg.APP_NAME }));

  accountRoutes(app, ctx);
  socialRoutes(app, ctx);
  callRoutes(app, ctx);
  liveRoutes(app, ctx);
  shopRoutes(app, ctx);
  realtimeRoutes(app, ctx);

  app.addHook('onClose', async () => { calls.stop(); if (poller) clearInterval(poller); });
  return { app, ctx };
}
