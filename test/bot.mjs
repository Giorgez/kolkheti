// Headless bot: joins, gathers, builds, trains — verifies the economy loop works.
import WebSocket from '../server/node_modules/ws/index.js';
const URL = process.argv[2] || 'ws://localhost:8080/ws';
const NAME = process.argv[3] || 'ბოტი';
const SECS = +process.argv[4] || 60;
const ws = new WebSocket(URL);
let me, home, ents = new Map(), last, map, Wd;
const send = o => ws.send(JSON.stringify(o));
ws.on('open', () => send({ t: 'join', name: NAME, pass: 'botpass' }));
ws.on('message', d => {
  const m = JSON.parse(d);
  if (m.t === 'init') { me = m.you; home = m.home; Wd = m.W; map = Buffer.from(m.map, 'base64');
    send({ t: 'view', v: [home[0]-20, home[1]-20, home[0]+20, home[1]+20] }); }
  if (m.t === 's') { last = m; ents = new Map(m.e.map(e => [e[0], e])); }
  if (m.t === 'r' && m.err) console.log(NAME, 'err', m.err);
});
const mine = (pred) => [...ents.values()].filter(e => e[2] === me && pred(e));
function nearestTile(type) { let best, bd=1e9; for (let dy=-12;dy<=12;dy++) for (let dx=-12;dx<=12;dx++){ const x=home[0]+dx,y=home[1]+dy; if(map[y*Wd+x]===type){const d=dx*dx+dy*dy; if(d<bd){bd=d;best=[x,y];}}} return best; }
let step = 0;
const iv = setInterval(() => {
  if (!last) return;
  step++;
  const vills = mine(e => e[1] === 0);
  const tc = mine(e => e[1] === 10)[0];
  if (step === 2) { const t = nearestTile(3); const b = nearestTile(11); 
    send({ t: 'rc', ids: vills.slice(0,2).map(v=>v[0]), x: t[0]+.5, y: t[1]+.5 });
    send({ t: 'rc', ids: vills.slice(2).map(v=>v[0]), x: b[0]+.5, y: b[1]+.5 }); }
  if (step === 3 && tc) { send({ t: 'train', id: tc[0], type: 'villager' }); }
  if (step === 4) { send({ t: 'build', ids: [vills[0][0]], type: 'house', x: home[0]+3, y: home[1]-5 }); }
  if (step % 10 === 0) console.log(NAME, 't=' + step, 'res', last.r.join('/'), 'pop', last.pop.join('/'), 'units', vills.length, 'states', vills.map(v=>v[6]).join(''), 'blds', mine(e=>e[1]>=10).map(b=>b[1]+':'+b[6]+'%').join(' '));
  if (step >= SECS) { clearInterval(iv); ws.close(); }
}, 1000);
