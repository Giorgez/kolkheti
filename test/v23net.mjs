// 2.3 over the network (server with GOOGLE_TEST=1 and a fresh DATA_DIR given as argv[3]):
// server cards show the reset rule, GEO 2 never resets, an admin reset of GEO 1 backs up first, logs it,
// sends GEO 1 players to the menu and leaves GEO 2 alone; XP info arrives in snapshots
import WebSocket from '../server/node_modules/ws/index.js';
import fs from 'fs'; import path from 'path';
const URL = process.argv[2] || 'ws://localhost:8099/ws', DATA = process.argv[3];
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const admin = JSON.parse(fs.readFileSync(new globalThis.URL('../server/admin.json', import.meta.url), 'utf8')).email;
function conn() {
  const b = { ws: new WebSocket(URL), msgs: [] };
  b.send = o => b.ws.send(JSON.stringify(o)); b.ws.on('message', d => b.msgs.push(JSON.parse(d)));
  b.open = new Promise(r => b.ws.on('open', r));
  b.until = async (f, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const m = b.msgs.find(f); if (m) return m; await wait(30); } return null; };
  b.clear = () => { b.msgs = []; }; return b;
}
const A = conn(); await A.open; A.send({ t: 'join', g: `test|9001|${admin}`, name: 'ადმინი' });
const menu = await A.until(m => m.t === 'menu');
const g1 = menu && menu.worlds.find(w => w.id === 'geo1'), g2 = menu && menu.worlds.find(w => w.id === 'geo2');
ok(g1 && g1.wipeDays === 14 && g1.wipeAt > Date.now(), `GEO 1 resets every 14 days (next ${g1 && new Date(g1.wipeAt).toISOString()})`);
ok(g2 && g2.wipeDays === 0 && g2.wipeAt === 0, 'GEO 2 never resets');
const B = conn(); await B.open; B.send({ t: 'join', g: 'test|9002|b@example.com', name: 'მეორე', w: 'geo2', region: 'guria' });
const ib = await B.until(m => m.t === 'init'); ok(ib && ib.wipeAt === 0, 'in GEO 2 the game shows no reset countdown');
ok(await B.until(m => m.t === 's' && Array.isArray(m.rw), 3000), 'snapshots carry XP and level');
A.clear(); A.send({ t: 'enter', w: 'geo1', region: 'imereti' }); const ia = await A.until(m => m.t === 'init'); ok(ia && ia.wipeAt > 0, 'in GEO 1 the countdown is shown');
const C = conn(); await C.open; C.send({ t: 'join', g: 'test|9003|c@example.com', name: 'მესამე', w: 'geo1', region: 'kakheti' }); await C.until(m => m.t === 'init');
const towns2 = (await (await fetch(URL.replace('ws://', 'http://').replace('/ws', '/status'))).json()).worlds[1].n;
C.clear(); A.send({ t: 'adm', a: 'wipe' });
ok(await C.until(m => m.t === 'wipe', 5000) && await C.until(m => m.t === 'menu', 5000), 'GEO 1 players are sent back to the menu');
const st = await (await fetch(URL.replace('ws://', 'http://').replace('/ws', '/status'))).json();
ok(st.worlds[1].n === towns2 && towns2 >= 1, `GEO 2 untouched (${st.worlds[1].n} towns)`);
if (DATA) {
  const bk = fs.readdirSync(path.join(DATA, 'backups'));
  ok(bk.some(f => f.startsWith('world-geo1-')) && bk.some(f => f.startsWith('accounts-')), 'backup written before the reset');
  const log = fs.readFileSync(path.join(DATA, 'wipes.log'), 'utf8');
  ok(/GEO 1: RESET/.test(log) && /backup/.test(log), 'the reset is logged');
}
// admin XP tools
A.clear(); A.send({ t: 'enter', w: 'geo2', region: 'imereti' }); await A.until(m => m.t === 'init');
A.send({ t: 'adm', a: 'players' }); const pl = await A.until(m => m.t === 'admPlayers'); const bp = pl && pl.list.find(x => x.name === 'მეორე');
A.clear(); A.send({ t: 'adm', a: 'xp', pid: bp.id, op: 'lvl', v: 2 }); const ax = await A.until(m => m.t === 'admXp');
ok(ax && ax.lvl === 2 && ax.xp >= 1275, 'admin set the level to 2');
A.clear(); A.send({ t: 'adm', a: 'admLog' }); const lg = await A.until(m => m.t === 'admLog'); ok(lg && /XP მეორე/.test(lg.text), 'the change is in the admin log');
const rw = await B.until(m => m.t === 's' && m.rw && m.rw[1] === 2, 4000); ok(!!rw, 'the player sees LVL 2');
A.ws.close(); B.ws.close(); C.ws.close(); await wait(200); process.exit();
