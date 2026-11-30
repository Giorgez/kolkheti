// 2.0 over the network (server started with GOOGLE_TEST=1): Google-only login, name pick, admin by email, capital, ad rewards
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
A.send({ t: 'join', name: 'ძველი', pass: 'pass1234' });
ok((await A.until(m => m.t === 'err'))?.e === 'gNeed', 'name + password login is refused');
A.clear(); A.send({ t: 'join', g: 'garbage-token-that-is-long-enough-xx' });
ok((await A.until(m => m.t === 'err', 10000))?.e === 'gBad', 'a fake Google token is refused');
A.clear(); A.send({ t: 'join', g: 'test|111|player@example.com' });
ok(await A.until(m => m.t === 'needName'), 'new Google account is asked for a name');
A.clear(); A.send({ t: 'join', g: 'test|111|player@example.com', name: 'ადმინი' });
ok((await A.until(m => m.t === 'err'))?.e === 'badName', 'look-alike admin name refused');
A.clear(); A.send({ t: 'join', g: 'test|111|player@example.com', name: 'ვახტანგი', region: 'kakheti', w: 'geo1' });
const ia = await A.until(m => m.t === 'init');
ok(ia && !ia.adm && ia.cap && ia.cap.length === 3, 'joined with a picked name; capital sent; not admin');
const tok = ia.token;
const B = conn(); await B.open; B.send({ t: 'join', g: 'test|222|other@example.com', name: 'ვახტანგი' });
ok((await B.until(m => m.t === 'err'))?.e === 'nameTaken', 'names are unique');
B.clear(); const AE = JSON.parse((await import('fs')).readFileSync(new globalThis.URL('../server/admin.json', import.meta.url), 'utf8')).email; // never written in the repo
B.send({ t: 'join', g: 'test|999|' + AE.toUpperCase(), name: 'გიორგი', w: 'geo1' });
const ib = await B.until(m => m.t === 'init');
ok(ib && ib.adm === 1, 'the admin email from admin.json is admin');
B.ws.close();
const A2 = conn(); await A2.open; A2.send({ t: 'join', token: tok, w: 'geo1' });
const ia2 = await A2.until(m => m.t === 'init');
ok(ia2 && ia2.you === ia.you, 'saved session logs back in');
const A3 = conn(); await A3.open; A3.send({ t: 'join', g: 'test|111|player@example.com', w: 'geo1' });
const ia3 = await A3.until(m => m.t === 'init');
ok(ia3 && ia3.you === ia.you, 'same Google account → same player, no name asked');
A3.clear(); A3.send({ t: 'adReward', k: 'box' });
ok((await A3.until(m => m.t === 'r'))?.err === 'adsOff', 'ad rewards off until the admin sets an AdSense id');
const st = await (await fetch(URL.replace('ws://', 'http://').replace('/ws', '/status'))).json();
ok(st.gid && st.gid.endsWith('.apps.googleusercontent.com') && /^2\.\d/.test(st.version), '/status gives the Google client id and a 2.x version');
for (const b of [A, A2, A3]) b.ws.close();
setTimeout(() => process.exit(), 200);
