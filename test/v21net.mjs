// 2.1 over the network (server started with GOOGLE_TEST=1, fresh DATA dir): menu, two servers, shared account,
// town hall actions (directed trade, gift), tile info, unit-type list, attack log
import WebSocket from '../server/node_modules/ws/index.js';
const URL = process.argv[2] || 'ws://localhost:8099/ws';
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const wait = ms => new Promise(r => setTimeout(r, ms));
function conn() {
  const b = { ws: new WebSocket(URL), msgs: [] };
  b.send = o => b.ws.send(JSON.stringify(o));
  b.ws.on('message', d => b.msgs.push(JSON.parse(d)));
  b.open = new Promise(r => b.ws.on('open', r));
  b.until = async (f, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const m = b.msgs.find(f); if (m) return m; await wait(30); } return null; };
  b.clear = () => { b.msgs = []; };
  return b;
}
const A = conn(); await A.open;
A.send({ t: 'join', g: 'test|501|a@example.com', name: 'ანა' });
const menu = await A.until(m => m.t === 'menu');
ok(menu && menu.worlds && menu.worlds.length === 2 && menu.worlds.map(w => w.name).join() === 'GEO 1,GEO 2', 'login shows the menu with GEO 1 and GEO 2');
A.clear(); A.send({ t: 'enter', w: 'geo1', region: 'imereti' });
const i1 = await A.until(m => m.t === 'init');
ok(i1 && i1.srv === 'geo1', 'entered GEO 1');
const coins0 = (await A.until(m => m.t === 's' && m.cn, 3000))?.cn[0];
A.clear(); A.send({ t: 'toMenu' });
ok(await A.until(m => m.t === 'menu'), 'home button returns to the menu');
A.clear(); A.send({ t: 'enter', w: 'geo2', region: 'guria' });
const i2 = await A.until(m => m.t === 'init');
ok(i2 && i2.srv === 'geo2', 'entered GEO 2 with the same account');
const coins1 = (await A.until(m => m.t === 's' && m.cn, 3000))?.cn[0];
ok(coins0 !== undefined && coins0 === coins1, 'coins are shared between servers (' + coins0 + ')');
// second player on GEO 2
const B = conn(); await B.open;
B.send({ t: 'join', g: 'test|502|b@example.com', name: 'ბექა', w: 'geo2', region: 'kakheti' });
const ib = await B.until(m => m.t === 'init');
ok(ib && ib.srv === 'geo2', 'second player auto-entered GEO 2');
ok(Array.isArray(ib.alog), 'init carries the attack log');
// unit-type list arrives every 10 ticks
ok(await B.until(m => m.t === 's' && m.uty, 3000), 'snapshot carries own unit types for the side bar');
// tile info
A.clear(); A.send({ t: 'tile', x: 10, y: 10 });
const ti = await A.until(m => m.t === 'tile');
ok(ti && ti.x === 10 && typeof ti.tt === 'number', 'tile info answers with tile type and amount');
// directed trade: needs palace + market, so expect that error rather than a crash
B.clear(); B.send({ t: 'offer', to: i2.you ?? i2.me, gr: 'w', gn: 100, wr: 'g', wn: 50 });
const ro = await B.until(m => m.t === 'r');
ok(ro && (ro.err || ro.ack), 'directed offer answered (' + (ro && (ro.err || ro.ack)) + ')');
// gift without tokens is refused
B.clear(); B.send({ t: 'giftDeco', to: i2.you ?? i2.me, d: 'fountain' });
const rg = await B.until(m => m.t === 'r');
ok(rg && rg.err === 'noToken', 'gift without a decoration token is refused');
B.clear(); B.send({ t: 'giftDeco', to: 999999, d: 'fountain' });
ok((await B.until(m => m.t === 'r'))?.err === 'notHere', 'gift to someone not on this server is refused');
// private message across servers: A goes to GEO 1, B (GEO 2) writes to A
A.clear(); A.send({ t: 'toMenu' }); await A.until(m => m.t === 'menu');
A.send({ t: 'enter', w: 'geo1' }); await A.until(m => m.t === 'init');
A.clear(); B.send({ t: 'chat', ch: 'pm', to: 'ანა', text: 'გამარჯობა' });
ok(await A.until(m => m.t === 'chat' && m.text === 'გამარჯობა'), 'private message reaches a player on the other server');
// status shows both worlds
const st = await (await fetch(URL.replace('ws://', 'http://').replace('/ws', '/status'))).json();
ok(st.worlds && st.worlds.length === 2 && st.worlds[1].n >= 2, '/status lists both servers with town counts');
A.ws.close(); B.ws.close(); await wait(200); process.exit();
