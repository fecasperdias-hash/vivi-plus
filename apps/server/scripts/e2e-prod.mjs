// Teste de ponta a ponta em PRODUÇÃO (somente leitura de dados alheios; cria e apaga 2 contas de teste).
// Uso: API=https://api.exemplo.com node scripts/e2e-prod.mjs
import WebSocket from 'ws';
import { SignalResponse } from '@livekit/protocol';

const API = process.env.API;
if (!API) throw new Error('defina API=https://...');
const j = async (method, path, body, token) => {
  const r = await fetch(API + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(data)}`);
  return data;
};
const ok = (m) => console.log('✓', m);
const sfx = Math.random().toString(36).slice(2, 8);
const reg = (n) => j('POST', '/v1/auth/register', { email: `e2e-${n}-${sfx}@example.com`, password: 'senha-forte-123', nickname: `Teste${n}`, birthDate: '1990-01-01' });
const [a, b] = await Promise.all([reg('a'), reg('b')]);
ok('2 contas criadas em produção (Postgres)');
const sockets = [a, b].map((u) => { const ws = new WebSocket(API.replace('http', 'ws') + `/v1/ws?token=${u.accessToken}`); ws.events = []; ws.on('message', (d) => ws.events.push(JSON.parse(d))); return ws; });
await new Promise((r) => setTimeout(r, 800));
ok('WebSocket wss conectado');

await j('POST', `/v1/chats/${b.user.id}/messages`, { body: 'oi, teste em produção' }, a.accessToken);
await new Promise((r) => setTimeout(r, 300));
if (!sockets[1].events.some((e) => e.type === 'message.new')) throw new Error('mensagem não chegou em tempo real');
ok('mensagem entregue em tempo real');

const start = await j('POST', '/v1/calls', { calleeId: b.user.id }, a.accessToken);
await new Promise((r) => setTimeout(r, 300));
const inc = sockets[1].events.find((e) => e.type === 'call.incoming');
if (!inc) throw new Error('call.incoming não chegou');
const acc = await j('POST', `/v1/calls/${inc.callId}/accept`, {}, b.accessToken);
const callerRtc = (await j('GET', `/v1/calls/${inc.callId}/rtc`, undefined, a.accessToken)).rtc;
ok(`chamada atendida; URL do LiveKit entregue ao app: ${callerRtc.url}`);

const join = (grant, who) => new Promise((resolve, reject) => {
  const ws = new WebSocket(`${grant.url}/rtc?access_token=${grant.token}&auto_subscribe=1&sdk=js&version=2.0.0&protocol=16`);
  const t = setTimeout(() => reject(new Error(`${who}: sem JoinResponse`)), 8000);
  ws.on('message', (data, bin) => {
    if (!bin) return;
    const r = SignalResponse.fromBinary(new Uint8Array(data));
    if (r.message.case === 'join') { clearTimeout(t); resolve({ ws, join: r.message.value }); }
  });
  ws.on('unexpected-response', (_q, res) => { clearTimeout(t); reject(new Error(`${who}: HTTP ${res.statusCode}`)); });
  ws.on('error', reject);
});
const [la, lb] = await Promise.all([join(callerRtc, 'chamador'), join(acc.rtc, 'destinatário')]);
for (const [x, u] of [[la, a], [lb, b]]) if (x.join.participant?.identity !== u.user.id || x.join.room?.name !== `call_${start.call.id}`) throw new Error('JoinResponse inconsistente');
ok('os dois entraram na sala de vídeo via wss com a identidade correta');

await j('POST', `/v1/calls/${inc.callId}/end`, {}, a.accessToken);
ok('chamada encerrada');

for (const u of [a, b]) await j('DELETE', '/v1/me', undefined, u.accessToken);
ok('contas de teste apagadas (anonimizadas)');
[la.ws, lb.ws, ...sockets].forEach((s) => s.close());
console.log('\nPRODUÇÃO OK');
process.exit(0);
