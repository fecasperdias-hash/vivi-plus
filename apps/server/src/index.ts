import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { openDb } from './db.js';

const cfg = loadConfig();
const db = await openDb(cfg.DATABASE_URL);
const { app } = await buildApp(cfg, db);

const close = async () => { await app.close(); await db.close(); process.exit(0); };
process.on('SIGINT', close);
process.on('SIGTERM', close);

await app.listen({ port: cfg.PORT, host: cfg.HOST });
