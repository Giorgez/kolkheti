// v1.5 over the network (server with GOOGLE_TEST=1): lobby → match world → surrender → results → back to the public world
import WebSocket from '../server/node_modules/ws/index.js';
const URL = process.argv[2] || 'ws://localhost:8099/ws';
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const wait = ms => new Promise(r => setTimeout(r, ms));
let botN = 0;
function bot(name, sameAs) {
  const id = sameAs ? sameAs.id : 9500 + (++botN); // 2.5: Google-only login: the test server (GOOGLE_TEST=1) accepts 'test|id|email' tokens
  const b = { id, ws: new WebSocket(URL), msgs: [], last: {} };
  b.send = o => b.ws.send(JSON.stringify(o));
  b.ws.on('message', d => { const m = JSON.parse(d); b.msgs.push(m); b.last[m.t] = m; if (m.t === 'init') b.init = m; });
  b.open = new Promise(r => b.ws.on('open', () => { b.send({ t: 'join', g: `test|${id}|v15bot${id}@example.com`, name, w: 'geo1', region: 'imereti' }); r(); }));
  b.until = async (f, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const m = b.msgs.find(f); if (m) return m; await wait(30); } return null; };
  b.clear = () => { b.msgs = []; };
  return b;
}
const A = bot('მასპინძელი'), B = bot('სტუმარი');
await A.open; await B.open;
ok(await A.until(m => m.t === 'init') && await B.until(m => m.t === 'init'), 'both joined the public world');
const pubA = A.init.you;
A.clear(); A.send({ t: 'mCreate', s: { name: 'ტესტი', mode: 'conquest', region: 'imereti', slots: 2, res: 'high' } });
const room = (await A.until(m => m.t === 'room' && m.room))?.room;
ok(room && room.code && room.set.mode === 'conquest', 'room created with a code');
B.clear(); B.send({ t: 'mList' });
const lst = await B.until(m => m.t === 'rooms');
ok(lst && lst.list.some(r => r.id === room.id) && !JSON.stringify(lst).includes('"pass"'), 'room shows in the list (no passwords)');
B.send({ t: 'mJoin', code: room.code });
ok(await A.until(m => m.t === 'room' && m.room && m.room.players.length === 2), 'host sees the guest join');
A.clear(); A.send({ t: 'mStart' });
ok(await A.until(m => m.t === 'r' && m.err), 'cannot start before everyone is ready');
B.send({ t: 'mMe', f: { ready: true } }); A.send({ t: 'mMe', f: { ready: true } });
await wait(200); A.clear(); B.clear(); A.send({ t: 'mStart' });
const ia = await A.until(m => m.t === 'init'), ib = await B.until(m => m.t === 'init');
ok(ia && ib && ia.match && ib.match && ia.match.id === room.id, 'both get the match world');
ok(ia.you !== ib.you && ia.wipeAt === 0, 'separate players in the match world');
const sa = await A.until(m => m.t === 's' && m.mt);
ok(sa && sa.mt.mode === 'conquest' && sa.mt.left > 0, 'snapshots carry the match bar');
ok(sa.r[0] >= 400, 'start-resource preset applied');
// chat stays in the match
B.clear(); A.send({ t: 'chat', text: 'გამარჯობა', ch: 'all' });
ok(await B.until(m => m.t === 'chat' && m.text === 'გამარჯობა'), 'chat reaches the other match player');
const C = bot('გარეშე'); await C.open; await C.until(m => m.t === 'init'); C.clear();
A.send({ t: 'chat', text: 'საიდუმლო', ch: 'all' }); await wait(400);
ok(!C.msgs.some(m => m.t === 'chat' && m.text === 'საიდუმლო'), 'public world does not see match chat');
ok(!C.msgs.some(m => m.t === 's' && m.e && m.e.some(e => e[2] === ia.you)) , 'public world does not get match units');
// disconnect + rejoin
B.ws.close(); await wait(300);
const B2 = bot('სტუმარი', B); // same Google account await B2.open;
const ib2 = await B2.until(m => m.t === 'init');
ok(ib2 && ib2.match && ib2.you === ib.you, 'rejoin after a disconnect lands back in the match');
// trade is blocked inside a match
B2.clear(); B2.send({ t: 'respawn', region: 'kakheti' });
ok(await B2.until(m => m.t === 'r' && m.err === 'mNotHere'), 'no respawn inside a match');
A.clear(); B2.clear(); B2.send({ t: 'surrender' });
const endA = await A.until(m => m.t === 'mEnd', 6000), endB = await B2.until(m => m.t === 'mEnd', 6000);
ok(endA && endB && endA.res.rows.find(r => r.won)?.name === 'მასპინძელი', 'surrender: the host wins, both see results');
A.clear(); A.send({ t: 'mBack' });
ok(await A.until(m => m.t === 'menu'), 'results → back to the menu screen');
A.send({ t: 'enter', w: 'geo1' });
const back = await A.until(m => m.t === 'init');
ok(back && !back.match && back.you === pubA, 'back to the public world, same player');
const st = await (await fetch(URL.replace('ws://', 'http://').replace('/ws', '/status'))).json();
ok(typeof st.matches === 'number', '/status shows matches: ' + st.matches);
for (const b of [A, B2, C]) b.ws.close();
setTimeout(() => process.exit(), 200);
