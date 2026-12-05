// Teste manual de ponta a ponta: servidor VIVI+ + LiveKit reais.
// Pré-requisitos: LiveKit em ws://127.0.0.1:7880 (chaves do livekit.yaml) e VIVI+ em API (padrão http://127.0.0.1:4123).
import WebSocket from 'ws';
import { RoomServiceClient } from 'livekit-server-sdk';
import { SignalResponse } from '@livekit/protocol';

const API = process.env.API ?? 'http://127.0.0.1:4123';
const LK_HTTP = 'http://127.0.0.1:7880';
const j = async (method, path, body, token) => {
  const r = await fetch(API + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(data)}`);
  return data;
};
const ok = (m) => console.log('✓', m);
const sfx = Math.random().toString(36).slice(2, 8);
const reg = (n, g) => j('POST', '/v1/auth/register', { email: `e2e-${n}-${sfx}@test.dev`, password: 'senha-forte-123', nickname: `E2E${n}`, gender: g, birthDate: '1990-01-01' });

const [a, b] = await Promise.all([reg('a', 'male'), reg('b', 'female')]);
await j('POST', '/v1/me/creator', { callPrice: 60 }, b.accessToken);
const sockets = [a, b].map((u) => { const ws = new WebSocket(API.replace('http', 'ws') + `/v1/ws?token=${u.accessToken}`); ws.events = []; ws.on('message', (d) => ws.events.push(JSON.parse(d))); return ws; });
await new Promise((r) => setTimeout(r, 400));

// Dá moedas via compra mock para o chamador.
const co = await j('POST', '/v1/shop/checkout', { packageId: 'coins_400' }, a.accessToken);
await j('POST', '/v1/shop/mock/confirm', { purchaseId: co.purchaseId }, a.accessToken);

const start = await j('POST', '/v1/calls', { calleeId: b.user.id }, a.accessToken);
ok(`chamada criada (${start.call.id.slice(0, 8)}), token do chamador emitido`);
await new Promise((r) => setTimeout(r, 300));
const inc = sockets[1].events.find((e) => e.type === 'call.incoming');
if (!inc) throw new Error('callee não recebeu call.incoming');
ok('callee recebeu call.incoming por WebSocket');
const acc = await j('POST', `/v1/calls/${inc.callId}/accept`, {}, b.accessToken);
const callerRtc = (await j('GET', `/v1/calls/${inc.callId}/rtc`, undefined, a.accessToken)).rtc;
const calleeRtc = acc.rtc;

// Conecta os dois à mesma sala no LiveKit real (handshake de sinalização com o token emitido).
const join = (grant) => new Promise((resolve, reject) => {
  const url = `${grant.url}/rtc?access_token=${grant.token}&auto_subscribe=1&sdk=js&version=2.0.0&protocol=16`;
  const ws = new WebSocket(url);
  const t = setTimeout(() => reject(new Error('sem JoinResponse em 5s')), 5000);
  ws.on('message', (data, isBinary) => {
    if (!isBinary) return;
    const r = SignalResponse.fromBinary(new Uint8Array(data));
    if (r.message.case === 'join') { clearTimeout(t); ws.joined = r.message.value; resolve(ws); }
  });
  ws.on('unexpected-response', (_q, res) => { clearTimeout(t); reject(new Error(`LiveKit recusou o token: HTTP ${res.statusCode}`)); });
  ws.on('error', reject);
});
const [la, lb] = await Promise.all([join(callerRtc), join(calleeRtc)]);
for (const [sock, who, u] of [[la, 'chamador', a], [lb, 'destinatário', b]]) {
  const jr = sock.joined;
  if (jr.room?.name !== `call_${start.call.id}`) throw new Error(`${who}: sala errada ${jr.room?.name}`);
  if (jr.participant?.identity !== u.user.id) throw new Error(`${who}: identidade errada ${jr.participant?.identity}`);
}
ok('LiveKit devolveu JoinResponse com a sala da chamada e a identidade correta para os dois lados');

const svc = new RoomServiceClient(LK_HTTP, process.env.LIVEKIT_API_KEY ?? 'devkey', process.env.LIVEKIT_API_SECRET ?? 'devsecret-devsecret-devsecret-123');
await new Promise((r) => setTimeout(r, 500));
const rooms = await svc.listRooms([`call_${start.call.id}`]);
if (rooms.length !== 1) throw new Error('sala não existe no LiveKit');
ok(`sala ${`call_${start.call.id}`} existe no LiveKit (API de administração validou as chaves)`);

// Token inválido deve ser recusado.
await join({ url: callerRtc.url, token: callerRtc.token.slice(0, -4) + 'AAAA' }).then(() => { throw new Error('token adulterado foi aceito!'); }, () => ok('token adulterado é recusado pelo LiveKit'));

const bill = sockets[0].events.find((e) => e.type === 'call.billing');
ok(`cobrança do 1º minuto: saldo ${bill?.balance}`);
await j('POST', `/v1/calls/${inc.callId}/end`, {}, a.accessToken);
await new Promise((r) => setTimeout(r, 300));
const w = await j('GET', '/v1/wallet', undefined, b.accessToken);
ok(`chamada encerrada; ganhos do criador: ${w.earnings}`);

[la, lb, ...sockets].forEach((s) => s.close());
console.log('\nE2E OK');
process.exit(0);
