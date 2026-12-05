import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authed, publicUser, selfUser, type Ctx, type UserRow } from '../ctx.js';
import { issueTokens, rotateRefresh } from '../auth.js';
import { HttpError, ageFromBirthDate, hashPassword, id, now, sha256, verifyPassword } from '../util.js';

const birthDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const gender = z.enum(['male', 'female', 'other', 'unspecified']);

const registerBody = z.object({
  email: z.string().email().max(200).transform((s) => s.toLowerCase()),
  password: z.string().min(8).max(200),
  nickname: z.string().trim().min(2).max(30),
  gender: gender.default('unspecified'),
  birthDate,
  country: z.string().length(2).toUpperCase().default('BR'),
  interests: z.array(z.string()).max(10).default([]),
});

async function interestsOf(ctx: Ctx, userId: string): Promise<string[]> {
  const rows = await ctx.db.all<{ interest_id: string }>(`SELECT interest_id FROM user_interests WHERE user_id = ?`, [userId]);
  return rows.map((r) => r.interest_id);
}

async function setInterests(ctx: Ctx, userId: string, ids: string[]) {
  await ctx.db.tx(async (t) => {
    await t.run(`DELETE FROM user_interests WHERE user_id = ?`, [userId]);
    for (const iid of new Set(ids)) {
      const ok = await t.get(`SELECT 1 AS x FROM interests WHERE id = ?`, [iid]);
      if (ok) await t.run(`INSERT INTO user_interests (user_id, interest_id) VALUES (?,?)`, [userId, iid]);
    }
  });
}

async function fullSelf(ctx: Ctx, userId: string) {
  const u = await ctx.db.get<UserRow>(`SELECT * FROM users WHERE id = ?`, [userId]);
  if (!u) throw new HttpError(404, 'user_not_found');
  const photos = await ctx.db.all<{ id: string; url: string }>(
    `SELECT id,url FROM photos WHERE user_id = ? ORDER BY position, created_at`, [userId]);
  return { ...selfUser(u), photos, interests: await interestsOf(ctx, userId) };
}

export function accountRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, cfg } = ctx;

  app.post('/v1/auth/register', { config: { rateLimit: { max: cfg.AUTH_RATE_LIMIT, timeWindow: '1 minute' } } }, async (req, reply) => {
    const b = registerBody.parse(req.body);
    if (ageFromBirthDate(b.birthDate) < cfg.MIN_AGE) throw new HttpError(403, 'underage', `É preciso ter ${cfg.MIN_AGE}+ anos.`);
    if (await db.get(`SELECT 1 AS x FROM users WHERE email = ?`, [b.email])) throw new HttpError(409, 'email_taken');
    const uid = id();
    await db.run(
      `INSERT INTO users (id,email,password_hash,nickname,gender,birth_date,country,created_at) VALUES (?,?,?,?,?,?,?,?)`,
      [uid, b.email, await hashPassword(b.password), b.nickname, b.gender, b.birthDate, b.country, now()]);
    await setInterests(ctx, uid, b.interests);
    reply.code(201);
    return { user: await fullSelf(ctx, uid), ...(await issueTokens(cfg, db, uid)) };
  });

  app.post('/v1/auth/login', { config: { rateLimit: { max: cfg.AUTH_RATE_LIMIT, timeWindow: '1 minute' } } }, async (req) => {
    const b = z.object({ email: z.string().email().transform((s) => s.toLowerCase()), password: z.string() }).parse(req.body);
    const u = await db.get<UserRow & { password_hash: string | null; banned: number }>(
      `SELECT * FROM users WHERE email = ?`, [b.email]);
    // Mesma resposta para e-mail inexistente e senha errada.
    if (!u || !u.password_hash || !(await verifyPassword(b.password, u.password_hash))) throw new HttpError(401, 'bad_credentials');
    if (u.banned) throw new HttpError(403, 'banned');
    return { user: await fullSelf(ctx, u.id), ...(await issueTokens(cfg, db, u.id)) };
  });

  app.post('/v1/auth/refresh', async (req) => {
    const b = z.object({ refreshToken: z.string().min(10) }).parse(req.body);
    const r = await rotateRefresh(cfg, db, b.refreshToken);
    return { accessToken: r.accessToken, refreshToken: r.refreshToken, expiresIn: r.expiresIn };
  });

  app.post('/v1/auth/logout', async (req) => {
    const b = z.object({ refreshToken: z.string().min(10) }).parse(req.body);
    await db.run(`UPDATE refresh_tokens SET revoked = 1 WHERE token_hash = ?`, [sha256(b.refreshToken)]);
    return { ok: true };
  });

  /**
   * Login com Google: o app envia o idToken; validamos com o endpoint público do Google
   * e conferimos `aud` contra GOOGLE_CLIENT_IDS. Conta nova exige data de nascimento (18+).
   */
  app.post('/v1/auth/google', async (req, reply) => {
    const b = z.object({
      idToken: z.string().min(20),
      nickname: z.string().trim().min(2).max(30).optional(),
      birthDate: birthDate.optional(),
      gender: gender.optional(),
    }).parse(req.body);
    const allowed = cfg.GOOGLE_CLIENT_IDS.split(',').map((s) => s.trim()).filter(Boolean);
    if (!allowed.length) throw new HttpError(501, 'google_not_configured');
    const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(b.idToken)}`);
    if (!res.ok) throw new HttpError(401, 'invalid_google_token');
    const info = (await res.json()) as { sub: string; aud: string; email?: string; email_verified?: string; name?: string };
    if (!allowed.includes(info.aud)) throw new HttpError(401, 'invalid_google_audience');
    let u = await db.get<UserRow>(`SELECT * FROM users WHERE google_sub = ?`, [info.sub]);
    if (!u) {
      if (!b.birthDate) throw new HttpError(422, 'birth_date_required');
      if (ageFromBirthDate(b.birthDate) < cfg.MIN_AGE) throw new HttpError(403, 'underage');
      const uid = id();
      await db.run(
        `INSERT INTO users (id,email,google_sub,nickname,gender,birth_date,created_at) VALUES (?,?,?,?,?,?,?)`,
        [uid, info.email_verified === 'true' ? (info.email ?? null) : null, info.sub,
          b.nickname ?? info.name?.slice(0, 30) ?? 'Usuário', b.gender ?? 'unspecified', b.birthDate, now()]);
      u = await db.get<UserRow>(`SELECT * FROM users WHERE id = ?`, [uid]);
      reply.code(201);
    }
    return { user: await fullSelf(ctx, u!.id), ...(await issueTokens(cfg, db, u!.id)) };
  });

  app.get('/v1/me', authed(ctx, async (_r, _p, uid) => fullSelf(ctx, uid)));

  app.patch('/v1/me', authed(ctx, async (req, _p, uid) => {
    const b = z.object({
      nickname: z.string().trim().min(2).max(30),
      bio: z.string().max(300),
      gender,
      country: z.string().length(2).toUpperCase(),
      avatarUrl: z.string().url().startsWith('https://').nullable(),
      lat: z.number().min(-90).max(90).nullable(),
      lng: z.number().min(-180).max(180).nullable(),
      interests: z.array(z.string()).max(10),
    }).partial().parse(req.body);
    const sets: string[] = []; const vals: (string | number | null)[] = [];
    const map: Record<string, string> = { nickname: 'nickname', bio: 'bio', gender: 'gender', country: 'country', avatarUrl: 'avatar_url', lat: 'lat', lng: 'lng' };
    for (const [k, col] of Object.entries(map)) {
      const v = (b as Record<string, unknown>)[k];
      if (v !== undefined) { sets.push(`${col} = ?`); vals.push(v as string | number | null); }
    }
    if (sets.length) await db.run(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, [...vals, uid]);
    if (b.interests) await setInterests(ctx, uid, b.interests);
    return fullSelf(ctx, uid);
  }));

  app.post('/v1/me/photos', authed(ctx, async (req, reply, uid) => {
    const b = z.object({ url: z.string().url().startsWith('https://') }).parse(req.body);
    const n = await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM photos WHERE user_id = ?`, [uid]);
    if (Number(n!.c) >= 9) throw new HttpError(422, 'photo_limit');
    const pid = id();
    await db.run(`INSERT INTO photos (id,user_id,url,position,created_at) VALUES (?,?,?,?,?)`, [pid, uid, b.url, Number(n!.c), now()]);
    reply.code(201);
    return { id: pid, url: b.url };
  }));

  app.delete('/v1/me/photos/:photoId', authed(ctx, async (req, _p, uid) => {
    const { photoId } = z.object({ photoId: z.string() }).parse(req.params);
    await db.run(`DELETE FROM photos WHERE id = ? AND user_id = ?`, [photoId, uid]);
    return { ok: true };
  }));

  /** Torna-se criador (recebe por chamadas/presentes). Em produção, exija verificação de identidade antes. */
  app.post('/v1/me/creator', authed(ctx, async (req, _p, uid) => {
    const b = z.object({ callPrice: z.number().int().min(0).max(5000).default(cfg.DEFAULT_CALL_PRICE) }).parse(req.body ?? {});
    await db.run(`UPDATE users SET is_creator = 1, call_price = ? WHERE id = ?`, [b.callPrice, uid]);
    return fullSelf(ctx, uid);
  }));

  /** Exclusão de conta: anonimiza dados pessoais e revoga sessões. */
  app.delete('/v1/me', authed(ctx, async (_r, _p, uid) => {
    await db.tx(async (t) => {
      await t.run(`UPDATE refresh_tokens SET revoked = 1 WHERE user_id = ?`, [uid]);
      await t.run(`DELETE FROM photos WHERE user_id = ?`, [uid]);
      await t.run(`DELETE FROM user_interests WHERE user_id = ?`, [uid]);
      await t.run(
        `UPDATE users SET email = NULL, google_sub = NULL, password_hash = NULL, nickname = 'Conta excluída',
         bio = '', avatar_url = NULL, lat = NULL, lng = NULL, banned = 1, status = 'offline' WHERE id = ?`, [uid]);
    });
    return { ok: true };
  }));

  app.get('/v1/interests', async () => ({ items: await db.all(`SELECT id,label FROM interests ORDER BY label`) }));

  app.get('/v1/users/:userId', authed(ctx, async (req, _p, uid) => {
    const { userId } = z.object({ userId: z.string() }).parse(req.params);
    const u = await db.get<UserRow>(`SELECT * FROM users WHERE id = ? AND banned = 0`, [userId]);
    if (!u) throw new HttpError(404, 'user_not_found');
    const blocked = await db.get(`SELECT 1 AS x FROM blocks WHERE blocker_id = ? AND blocked_id = ?`, [userId, uid]);
    if (blocked) throw new HttpError(404, 'user_not_found');
    const photos = await db.all(`SELECT id,url FROM photos WHERE user_id = ? ORDER BY position`, [userId]);
    const following = !!(await db.get(`SELECT 1 AS x FROM follows WHERE follower_id = ? AND followee_id = ?`, [uid, userId]));
    const counts = await db.get<{ fans: number }>(`SELECT COUNT(*) AS fans FROM follows WHERE followee_id = ?`, [userId]);
    return publicUser(u, {
      photos, following, fans: Number(counts!.fans), interests: await interestsOf(ctx, userId),
      status: ctx.hub.isOnline(userId) ? ((await ctx.calls.isBusy(userId)) ? 'busy' : 'online') : 'offline',
    });
  }));
}
