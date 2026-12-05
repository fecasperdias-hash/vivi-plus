/**
 * Cria usuários de demonstração (pessoas fictícias claramente marcadas como "demo") para desenvolvimento.
 * Uso: npm -w apps/server run seed:demo
 * Não rode em produção. Todos têm a senha "demo-12345".
 */
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';
import { migrate, seed } from '../src/schema.js';
import { hashPassword, id, now } from '../src/util.js';

const cfg = loadConfig();
if (cfg.NODE_ENV === 'production') throw new Error('seed:demo não pode rodar em produção');
const db = await openDb(cfg.DATABASE_URL);
await migrate(db);
await seed(db);

const people = [
  { nick: 'Demo Ana', gender: 'female', country: 'BR', creator: true, price: 60, lat: -23.55, lng: -46.63 },
  { nick: 'Demo Bia', gender: 'female', country: 'BR', creator: true, price: 90, lat: -22.9, lng: -43.17 },
  { nick: 'Demo Caio', gender: 'male', country: 'BR', creator: false, price: 0, lat: -23.5, lng: -46.6 },
  { nick: 'Demo Dani', gender: 'other', country: 'PT', creator: true, price: 40, lat: 38.72, lng: -9.14 },
  { nick: 'Demo Edu', gender: 'male', country: 'BR', creator: false, price: 0, lat: -19.92, lng: -43.94 },
];

const pw = await hashPassword('demo-12345');
for (const [i, p] of people.entries()) {
  const email = `demo${i + 1}@lumo.test`;
  if (await db.get(`SELECT 1 AS x FROM users WHERE email = ?`, [email])) continue;
  await db.run(
    `INSERT INTO users (id,email,password_hash,nickname,gender,birth_date,country,bio,is_creator,call_price,coins,lat,lng,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id(), email, pw, p.nick, p.gender, '1994-04-04', p.country, 'Conta de demonstração.', p.creator ? 1 : 0, p.price, 500, p.lat, p.lng, now()]);
  console.log('criado', email);
}
await db.close();
