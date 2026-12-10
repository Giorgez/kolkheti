// 2.5 rules: LVL 6 გვირაბი (one-way tunnel, never destroyed, only its owner), LVL 10 სამეფო დროშა (buildings near it take less damage),
// moats next to rivers / the sea
import { Game, ST } from '../server/game.js';
import { BUILDINGS, BAL, xpForLevel, BUILD_MENU } from '../server/defs.js';
import { W, H, T } from '../server/map.js';
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const g = new Game(2525); g.worldId = 'geo1';
const A = g.addPlayer('ტესტერი', 'ta'); g.spawnPlayer(A, 'imereti');
const B = g.addPlayer('მეგობარი', 'tb'); g.spawnPlayer(B, 'guria');
const E = g.addPlayer('მტერი', 'te'); g.spawnPlayer(E, 'kakheti');
for (const p of [A, B, E]) { Object.assign(p.res, { w: 90000, f: 90000, g: 90000, s: 90000 }); p.protUntil = 0; p.online = true; }
A.xp = xpForLevel(5); A.lvl = 5;
const tcA = g.townHall(A), tcE = g.townHall(E);
const run = (sec) => { for (let i = 0; i < sec * 10; i++) g.tick(0.1); };
const told = (p, e) => { let f = null; while (p.notify) { if (p.notify.e === e) f = p.notify; p.notify = null; } return f; };
const free = (cx, cy, size = 1, r0 = 3, okf = () => true) => { for (let r = r0; r < 120; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = cx + dx, y = cy + dy; if (Math.max(Math.abs(dx), Math.abs(dy)) === r && x >= 0 && y >= 0 && g.canPlace(x, y, size) && okf(x, y)) return [x, y]; } return null; };
const place = (p, type, x, y) => { const b = g.placeAt(p, type, x, y, true); b.progress = 1; b.hp = BUILDINGS[type].hp; g.onBuilt(b); return b; };
const vills = (p) => [...g.ents.values()].filter(e => e.k === 'u' && e.owner === p.id && e.type === 'villager').map(e => e.id);

// ---- LVL 6 გვირაბი: the entrance
ok(BUILD_MENU.includes('tunnel') && !BUILD_MENU.includes('tunnelout'), 'tunnel in the build menu, the exit is not');
const spot = free(tcA.x, tcA.y, 2, 5);
ok(g.cmdBuild(A, vills(A), 'tunnel', spot[0], spot[1]).err === 'needLevel', 'tunnel needs LVL 6');
A.xp = xpForLevel(6); A.lvl = 6;
const farSpot = free(tcA.x, tcA.y, 2, 30, (x, y) => [...g.bset(A)].every(id => { const b = g.ents.get(id); return Math.hypot(b.x - x, b.y - y) > 25; }));
ok(g.cmdBuild(A, vills(A), 'tunnel', farSpot[0], farSpot[1]).err === 'nearOwn', 'the entrance must be near your own buildings');
ok(g.cmdBuild(A, vills(A), 'tunnel', spot[0], spot[1]).ack === 'build', 'entrance placed near the town');
ok(g.cmdBuild(A, vills(A), 'tunnel', spot[0] + 6, spot[1] + 6).err === 'onlyOne', 'only one tunnel');
ok(g.cmdBuild(A, vills(A), 'tunnelout', spot[0] + 9, spot[1] + 9).err === 'bad', 'the exit cannot be built by hand');
const tun = [...g.ents.values()].find(e => e.type === 'tunnel' && e.owner === A.id);
ok(g.cmdTunnelExit(A, tun.id, tcA.x + 20, tcA.y + 20).err === 'tunnelBuild', 'no exit before the entrance is built');
tun.progress = 1; tun.hp = BUILDINGS.tunnel.hp; g.onBuilt(tun);

// never damaged, never removed, never a target
const sw = g.createUnit(E, 'swordsman', tun.x - 1, tun.y + 0.5);
g.damage(sw, tun, 5000, E.id); ok(tun.hp === BUILDINGS.tunnel.hp, 'damage does nothing to the tunnel');
g.cmdDelete(A, tun.id); ok(g.ents.has(tun.id), 'the owner cannot remove it');
g.setAttack(sw, tun); ok(sw.st !== ST.attack, 'enemies cannot attack it');
ok(g.findEnemy(tun.x + 1, tun.y + 1, 3, E.id) !== tun, 'enemies never pick it as a target');
g.removeEnt(sw, 0, true);

// ---- the exit
A.explored = new Uint8Array(W * H);
const exSpot = free(tcA.x, tcA.y, 2, 40, (x, y) => [...g.ents.values()].every(e => e.k !== 'b' || e.owner === A.id || Math.hypot(e.x - x, e.y - y) > 20));
ok(g.cmdTunnelExit(A, tun.id, exSpot[0] + 1, exSpot[1] + 1).err === 'notExplored', 'the exit must be on explored land');
A.explored.fill(1);
const nearE = free(tcE.x, tcE.y, 2, 4);
ok(g.cmdTunnelExit(A, tun.id, nearE[0] + 1, nearE[1] + 1).err === 'tunnelEnemy', `not within ${BAL.tunnel.enemyDist} tiles of enemy buildings`);
ok(g.cmdTunnelExit(E, tun.id, exSpot[0] + 1, exSpot[1] + 1).err === 'bad', "nobody else can place your exit");
ok(g.cmdTunnelExit(A, tun.id, exSpot[0] + 1, exSpot[1] + 1).ack === 'build', 'exit placed far away');
const out = g.ents.get(tun.to);
ok(out && out.type === 'tunnelout' && out.progress < 1, 'the exit starts digging');
ok(g.cmdTunnelExit(A, tun.id, exSpot[0] + 5, exSpot[1] + 5).err === 'onlyOne', 'only one exit');
const army = []; for (let k = 0; k < 4; k++) army.push(g.createUnit(A, 'swordsman', tun.x - 1.5, tun.y + k * 0.5));
ok(g.cmdRightClick(A, army.map(u => u.id), tun.x + 1, tun.y + 1, tun.id)?.msg === 'tunnelDig', 'right-click while digging: told to wait');
run(BAL.tunnel.digSec + 2);
ok(out.progress >= 1, `the exit digs itself out in ${BAL.tunnel.digSec} s`);
ok(!!told(A, 'tunnelReady'), 'the player is told the tunnel is ready');
g.damage(null, out, 5000, E.id); ok(out.hp === BUILDINGS.tunnelout.hp, 'the exit cannot be damaged either');

// ---- travel: in at the entrance, out at the exit after 5 s, one way
const door = g.freeTileNear(tun.x, tun.y, tun.x + 1, tun.y + 1); // start on walkable ground next to the entrance
for (const [k, u] of army.entries()) { u.x = door[0] + 0.2 + k * 0.15; u.y = door[1] + 0.5; u.st = ST.idle; u.path = null; g.rebucket(u); }
ok(g.cmdRightClick(A, army.map(u => u.id), tun.x + 1, tun.y + 1, tun.id)?.ack === 'board', 'right-click on the entrance sends them in');
let gone = false; for (let i = 0; i < 80 && !gone; i++) { g.tick(0.1); gone = army.every(u => !g.ents.has(u.id)); }
if (!gone) console.log('DEBUG', JSON.stringify({ tun: [tun.x, tun.y], army: army.map(u => [g.ents.has(u.id), +u.x.toFixed(2), +u.y.toFixed(2), u.st, u.boardFail, !!u.path, u.inQ, g.walk(Math.floor(u.y) * W + Math.floor(u.x))]) }));
ok(gone && tun.trav.length === 4, 'they go underground');
const tIn = g.time;
let back = false; for (let i = 0; i < 100 && !back; i++) { g.tick(0.1); back = army.every(u => g.ents.has(u.id)); }
ok(back, 'they come out');
ok(Math.abs(g.time - tIn - BAL.tunnel.travelSec) < 0.4, `after about ${BAL.tunnel.travelSec} s (${(g.time - tIn).toFixed(1)})`);
ok(army.every(u => Math.hypot(u.x - out.x - 1, u.y - out.y - 1) < 5), 'at the exit');
ok(g.cmdRightClick(A, army.map(u => u.id), out.x + 1, out.y + 1, out.id)?.ack !== 'board', 'the exit is not a way back');
const es = g.createUnit(E, 'swordsman', tun.x - 1.5, tun.y + 1);
g.cmdRightClick(E, [es.id], tun.x + 1, tun.y + 1, tun.id); run(4);
ok(!tun.trav.length && es.target !== tun.id && tun.hp === BUILDINGS.tunnel.hp, "an enemy cannot use it (or attack it)");
g.removeEnt(es, 0, true);

// a save in the middle of a trip keeps the travellers
const sc = g.createUnit(A, 'scout', tun.x - 1.5, tun.y + 1); g.enterTunnel(tun, sc);
const g2 = new Game(1); g2.load(JSON.parse(JSON.stringify(g.serialize())));
const t2 = g2.ents.get(tun.id); for (let i = 0; i < 60; i++) g2.tick(0.1);
ok(t2 && g2.ents.has(sc.id) && !t2.trav.length, 'units underground survive a server restart');

// ---- LVL 10 სამეფო დროშა
ok(g.cmdBuild(A, vills(A), 'royalflag', tcA.x - 3, tcA.y - 3).err === 'needLevel', 'flag needs LVL 10');
A.xp = xpForLevel(10); A.lvl = 10;
const fs = free(tcA.x, tcA.y, 1, 4);
ok(g.cmdBuild(A, vills(A), 'royalflag', fs[0], fs[1]).ack === 'build', 'flag placed');
const flag = [...g.ents.values()].find(e => e.type === 'royalflag' && e.owner === A.id);
const hNear = place(A, 'house', ...free(fs[0], fs[1], 2, 2, (x, y) => Math.hypot(x + 1 - fs[0], y + 1 - fs[1]) < 6));
const hFar = place(A, 'house', ...free(fs[0], fs[1], 2, 25, (x, y) => Math.hypot(x + 1 - fs[0], y + 1 - fs[1]) > BAL.royalFlag.radius + 4));
let d0 = hNear.hp; g.damage(null, hNear, 100, E.id); const before = d0 - hNear.hp;
flag.progress = 1; flag.hp = BUILDINGS.royalflag.hp; g.onBuilt(flag);
d0 = hNear.hp; g.damage(null, hNear, 100, E.id); const after = d0 - hNear.hp;
const f0 = hFar.hp; g.damage(null, hFar, 100, E.id); const far = f0 - hFar.hp;
ok(Math.abs(after - before * (1 - BAL.royalFlag.dmgCut)) < 0.01, `near the flag: ${before.toFixed(1)} → ${after.toFixed(1)} damage`);
ok(Math.abs(far - before) < 0.01, 'far from the flag: full damage');
ok(g.cmdBuild(A, vills(A), 'royalflag', fs[0] + 3, fs[1] + 3).err === 'onlyOne', 'only one flag');
g.removeEnt(flag, E.id); d0 = hNear.hp; g.damage(null, hNear, 100, E.id);
ok(Math.abs(d0 - hNear.hp - before) < 0.01 && !A.rflag, 'flag destroyed: the bonus is gone');

// ---- moat next to water: it can be dug on the bank, and boats sail from the river into it
let bank = null;
for (let y = 3; y < H - 3 && !bank; y++) for (let x = 3; x < W - 3 && !bank; x++) if (g.tiles[y * W + x] === T.GRASS && !g.occ[y * W + x] && g.tiles[y * W + x + 1] === T.WATER) bank = [x, y];
ok(!!bank && g.canPlaceType('moat', bank[0], bank[1]), 'a moat can be dug right next to a river');
const mb = g.placeAt(A, 'moat', bank[0], bank[1], true); mb.progress = 1; g.onBuilt(mb);
ok(g.tiles[bank[1] * W + bank[0]] === T.MOAT, 'the moat tile is made');
const boat = g.createUnit(A, 'transport', bank[0] + 1.5, bank[1] + 0.5);
g.cmdRightClick(A, [boat.id], bank[0] + 0.5, bank[1] + 0.5, 0); run(10);
ok(Math.floor(boat.x) === bank[0] && Math.floor(boat.y) === bank[1], 'a boat sails from the river into the moat');
let land = null; for (let r = 1; r <= 5 && !land; r++) for (let dy = -r; dy <= r && !land; dy++) for (let dx = -r; dx <= r && !land; dx++) { const x = bank[0] + dx, y = bank[1] + dy; if (Math.max(Math.abs(dx), Math.abs(dy)) === r && g.walk(y * W + x) && g.tiles[y * W + x] !== T.MOAT && !g.occ[y * W + x]) land = [x, y]; }
const walker = g.createUnit(A, 'swordsman', land[0] + 0.5, land[1] + 0.5);
g.cmdRightClick(A, [walker.id], bank[0] + 0.5, bank[1] + 0.5, 0); run(10);
ok(Math.hypot(walker.x - bank[0] - 0.5, walker.y - bank[1] - 0.5) < 1.2, `your soldiers still walk onto the moat by the river (${walker.x.toFixed(1)},${walker.y.toFixed(1)} vs ${bank}, st ${walker.st}, alive ${g.ents.has(walker.id)})`);
