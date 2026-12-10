// Load test: N bots join, gather, build, train and fight; reports server tick time and bandwidth.
import WebSocket from '../server/node_modules/ws/index.js';
const URL = process.argv[2] || 'ws://localhost:8080/ws', N = +process.argv[3] || 100, SECS = +process.argv[4] || 60;
let bytes = 0, msgs = 0, joined = 0, errors = 0;
const bots = [];
function bot(i) {
  const ws = new WebSocket(URL);
  const b = { ws, me: 0, home: null, ents: new Map(), map: null, W: 0, step: 0 };
  const send = o => ws.readyState === 1 && ws.send(JSON.stringify(o));
  ws.on('open', () => send({ t: 'join', g: 'test|' + (7000 + i) + '|bot' + i + '@example.com', name: 'bot' + i, w: i % 2 ? 'geo2' : 'geo1' }));
  ws.on('message', d => {
    bytes += d.length; msgs++;
    const m = JSON.parse(d);
    if (m.t === 'init') { joined++; b.me = m.you; b.home = m.home; b.W = m.W; b.map = Buffer.from(m.map, 'base64'); send({ t: 'view', v: [b.home[0] - 22, b.home[1] - 22, b.home[0] + 22, b.home[1] + 22] }); }
    if (m.t === 's') b.ents = new Map(m.e.map(e => [e[0], e]));
    if (m.t === 'err') errors++;
  });
  ws.on('error', () => errors++);
  b.tick = () => {
    if (!b.home) return;
    b.step++;
    const mine = [...b.ents.values()].filter(e => e[2] === b.me);
    const vills = mine.filter(e => e[1] === 0), tc = mine.find(e => e[1] === 10);
    const idle = vills.filter(v => v[6] === 0);
    if (idle.length) {
      const want = [3, 11, 9][b.step % 3];
      let best;
      for (let r = 1; r < 14 && !best; r++) for (let dy = -r; dy <= r && !best; dy++) for (let dx = -r; dx <= r; dx++) { const x = b.home[0] + dx, y = b.home[1] + dy; if (b.map[y * b.W + x] === want) { best = [x, y]; break; } }
      if (best) send({ t: 'rc', ids: idle.map(v => v[0]), x: best[0] + .5, y: best[1] + .5 });
    }
    if (tc && b.step % 4 === 0) send({ t: 'train', id: tc[0], type: 'villager' });
    if (b.step % 9 === 0 && vills.length) send({ t: 'build', ids: [vills[0][0]], type: 'house', x: b.home[0] + ((b.step * 7) % 15) - 7, y: b.home[1] + ((b.step * 3) % 13) - 6 });
    if (b.step % 13 === 0 && vills.length) send({ t: 'line', ids: [vills[0][0]], type: 'fence', tiles: Array.from({ length: 6 }, (_, k) => [b.home[0] - 6 + k, b.home[1] + 7]) });
    send({ t: 'view', v: [b.home[0] - 22, b.home[1] - 22, b.home[0] + 22, b.home[1] + 22] });
  };
  return b;
}
for (let i = 0; i < N; i++) { bots.push(bot(i)); await new Promise(r => setTimeout(r, 15)); }
const t0 = Date.now();
const iv = setInterval(() => bots.forEach(b => b.tick()), 1000);
setTimeout(async () => {
  clearInterval(iv);
  const secs = (Date.now() - t0) / 1000;
  const st = await (await fetch(URL.replace('ws://', 'http://').replace('/ws', '/status'))).json();
  console.log(`bots ${N}, joined ${joined}, errors ${errors}, ${secs.toFixed(0)}s`);
  console.log(`download per player: ${(bytes / N / secs / 1024).toFixed(1)} KB/s (${(msgs / N / secs).toFixed(1)} msgs/s)`);
  console.log('server status', JSON.stringify(st));
  bots.forEach(b => b.ws.close());
  process.exit(0);
}, SECS * 1000);
