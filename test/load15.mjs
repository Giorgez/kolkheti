// v1.5 load: K matches (2 bots each) running next to the public world; bots gather, train and attack inside their match
import WebSocket from '../server/node_modules/ws/index.js';
const URL = process.argv[2] || 'ws://localhost:8080/ws', K = +process.argv[3] || 5, SECS = +process.argv[4] || 60;
const wait = ms => new Promise(r => setTimeout(r, ms));
function bot(name) {
  const b = { ws: new WebSocket(URL), ents: new Map(), inMatch: false };
  b.send = o => b.ws.readyState === 1 && b.ws.send(JSON.stringify(o));
  b.ws.on('open', () => b.send({ t: 'join', name, pass: 'pass1234', w: 'geo1' }));
  b.ws.on('message', d => { const m = JSON.parse(d);
    if (m.t === 'init') { b.me = m.you; b.home = m.home; b.inMatch = !!m.match; b.W = m.W; b.map = Buffer.from(m.map, 'base64'); b.send({ t: 'view', v: [b.home[0] - 25, b.home[1] - 25, b.home[0] + 25, b.home[1] + 25] }); }
    if (m.t === 'room' && m.room) b.room = m.room;
    if (m.t === 's') b.ents = new Map(m.e.map(e => [e[0], e]));
    if (m.t === 'mEnd') b.ended = true; });
  return b;
}
const pairs = [];
for (let i = 0; i < K; i++) {
  const A = bot('lm' + i + 'a'), B = bot('lm' + i + 'b'); pairs.push([A, B]);
}
await wait(2500);
for (const [A, B, ] of pairs) { A.send({ t: 'mCreate', s: { mode: 'score', region: 'all', slots: 2, res: 'vhigh', gather: 3, time: 20 } }); }
await wait(800);
for (const [A, B] of pairs) { B.send({ t: 'mJoin', code: A.room.code }); }
await wait(800);
for (const [A, B] of pairs) { B.send({ t: 'mMe', f: { ready: true } }); }
await wait(500);
for (const [A] of pairs) A.send({ t: 'mStart' });
await wait(3000);
const all = pairs.flat();
console.log('in matches:', all.filter(b => b.inMatch).length, '/', all.length);
const mine = (b, f) => [...b.ents.values()].filter(e => e[2] === b.me && f(e));
const near = (b, type) => { let best, bd = 1e9; for (let dy = -14; dy <= 14; dy++) for (let dx = -14; dx <= 14; dx++) { const x = b.home[0] + dx, y = b.home[1] + dy; if (b.map[y * b.W + x] === type) { const d = dx * dx + dy * dy; if (d < bd) { bd = d; best = [x, y]; } } } return best; };
for (let s = 0; s < SECS; s++) {
  for (const b of all) {
    if (!b.inMatch) continue;
    const v = mine(b, e => e[1] === 0), tc = mine(b, e => e[1] === 50 + 0)[0] || mine(b, e => e[1] >= 50)[0];
    if (s % 5 === 1) { const t = near(b, 3) || near(b, 11); if (t && v.length) b.send({ t: 'rc', ids: v.map(e => e[0]), x: t[0] + .5, y: t[1] + .5 }); }
    if (s % 3 === 0 && tc) b.send({ t: 'train', id: tc[0], type: 'villager' });
    if (s % 7 === 0 && v.length) b.send({ t: 'build', ids: [v[0][0]], type: 'house', x: b.home[0] + 2 + (s % 9), y: b.home[1] - 5 - (s % 4) });
  }
  await wait(1000);
}
const st = await (await fetch(URL.replace('ws://', 'http://').replace('/ws', '/status'))).json();
console.log('status: matches', st.matches, 'tick', st.tickMs, 'ms, worst', st.tickMaxMs, 'ms, mem', st.mem, 'MB, online', st.online);
for (const b of all) b.ws.close();
setTimeout(() => process.exit(), 300);
