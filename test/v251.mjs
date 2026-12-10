// 2.5.1: lighthouse beam 30% of the map, Amirani can't be repeated, the royal stable trains cavalry and has the სამეფო გვარდია upgrade,
// a fire line ends your own protection (with it on, it hit nothing)
import { Game, ST } from '../server/game.js';
import { BUILDINGS, BAL, UNITS, xpForLevel } from '../server/defs.js';
import { W, H } from '../server/map.js';
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const g = new Game(2511); g.worldId = 'geo1';
const A = g.addPlayer('ტესტერი', 'ta'); g.spawnPlayer(A, 'imereti');
const E = g.addPlayer('მტერი', 'te'); g.spawnPlayer(E, 'guria');
for (const p of [A, E]) { Object.assign(p.res, { w: 90000, f: 90000, g: 90000, s: 90000 }); p.protUntil = 0; p.online = true; }
A.xp = xpForLevel(5); A.lvl = 5;
const tcA = g.townHall(A), tcE = g.townHall(E);
const run = (sec) => { for (let i = 0; i < sec * 10; i++) g.tick(0.1); };
const free = (cx, cy, size = 1, r0 = 3) => { for (let r = r0; r < 120; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = cx + dx, y = cy + dy; if (Math.max(Math.abs(dx), Math.abs(dy)) === r && x >= 0 && y >= 0 && g.canPlace(x, y, size)) return [x, y]; } return null; };
const place = (p, type, x, y) => { const b = g.placeAt(p, type, x, y, true); b.progress = 1; b.hp = BUILDINGS[type].hp; g.onBuilt(b); return b; };

// ---- lighthouse: about 30% of the map's width
ok(BAL.lighthouse.beamLen >= W * 0.28 && BAL.lighthouse.beamLen <= W * 0.32, `beam length ${BAL.lighthouse.beamLen} tiles (map ${W})`);
let coast = null; for (let y = 5; y < H - 8 && !coast; y++) for (let x = 5; x < W - 8 && !coast; x++) if (g.canPlace(x, y, 3) && g.coastOK(x, y, 3)) coast = [x, y];
const lh = place(A, 'lighthouse', coast[0], coast[1]);
const ang = g.beamAngle(Date.now()), cx = lh.x + 1.5, cy = lh.y + 1.5;
const at = (r) => { const x = Math.floor(cx + Math.cos(ang) * r), y = Math.floor(cy + Math.sin(ang) * r); return x >= 0 && y >= 0 && x < W && y < H ? [x, y] : null; };
A.explored = new Uint8Array(W * H); g.updateVision([A.id]);
const vis = g.vis.get(g.gid(A));
let near = null; for (let r = 150; r > 40 && !near; r -= 5) near = at(r);
ok(near && vis[near[1] * W + near[0]] > 0, 'the beam still lights far away');
const past = at(BAL.lighthouse.beamLen + 25);
ok(!past || !vis[past[1] * W + past[0]], 'but not past its length');

// ---- Amirani: never on repeat
const r1 = g.cmdRepeat(A, tcA.id, 'amirani');
ok(r1 && r1.err === 'noRepeat' && !tcA.rep, 'Amirani cannot be put on repeat');
ok(g.cmdRepeat(A, tcA.id, 'villager').ack === 'repeat', 'villagers still can');
tcA.rep = 'amirani'; tcA.q = []; // an old save with Amirani on repeat
run(3); run(BAL.amirani.time + 5);
const heroes = () => [...g.ents.values()].filter(e => e.k === 'u' && e.owner === A.id && e.type === 'amirani').length + tcA.q.filter(q => q.type === 'amirani').length;
run(BAL.amirani.time + 5);
ok(heroes() <= 1, `repeat can never make more than one Amirani (${heroes()})`);
tcA.rep = null;

// ---- სამეფო თავლა: trains cavalry, სამეფო გვარდია upgrade
const rsPos = free(tcA.x, tcA.y, 3, 5);
const rs = place(A, 'royalstable', rsPos[0], rsPos[1]);
ok(BUILDINGS.royalstable.trains.includes('horseman') && BUILDINGS.royalstable.trains.includes('aznauri'), 'royal stable trains horsemen and aznauri');
ok(g.cmdTrain(A, rs.id, 'horseman').ack === 'train', 'a horseman is queued there'); rs.q = []; // (pop is full in this test: clear it so the research runs)
const h = g.createUnit(A, 'horseman', tcA.x + 5, tcA.y), foe = g.createUnit(E, 'swordsman', tcA.x + 6, tcA.y);
const hit = (a, t) => { const h0 = t.hp; g.damage(a, t, 10, a.owner); const d = h0 - t.hp; t.hp = h0; return d; };
g.cmdStance(A, [h.id], 1);
const d0 = hit(h, foe), t0 = hit(foe, h);
ok(g.cmdResearch(A, rs.id, 'rsguard').ack === 'research', 'სამეფო გვარდია can be researched at the royal stable');
run(BAL.royalStable.guard.time + UNITS.horseman.time + 5); // the horseman in the queue goes first
ok((A.tech || []).includes('rsguard'), `research finished (queue ${JSON.stringify(rs.q)}, pop ${A.pop}/${A.popCap})`);
ok(Math.abs(hit(h, foe) - d0 - BAL.royalStable.guard.atk) < 0.01, `დაცვა stance: +${BAL.royalStable.guard.atk} attack`);
ok(Math.abs(t0 - hit(foe, h) - BAL.royalStable.guard.armor) < 0.01, `დაცვა stance: +${BAL.royalStable.guard.armor} armor`);
g.cmdStance(A, [h.id], 0);
ok(Math.abs(hit(h, foe) - d0) < 0.01 && Math.abs(hit(foe, h) - t0) < 0.01, 'no bonus in other stances');
const sw = g.createUnit(A, 'swordsman', tcA.x + 5, tcA.y + 1); g.cmdStance(A, [sw.id], 1);
ok(!g.rsGuard(sw), 'only cavalry get it');

// ---- the dragon: a fire line by a protected player ends the protection and does damage
const nest = place(A, 'dragonnest', ...free(tcA.x, tcA.y, 2, 6));
g.cmdDragon(A, nest.id, 'fly'); const d = g.ents.get(nest.fly);
d.x = tcE.x - 6; d.y = tcE.y + 1.5; d.flyEnd = g.time + 300; g.rebucket(d);
A.protUntil = Date.now() + 900000;
ok(g.isProt(A.id), 'attacker starts under protection');
ok(g.cmdDragonLine(A, d.id, tcE.x - 3, tcE.y + 1.5, tcE.x + 6, tcE.y + 1.5).ack === 'dragonLine', 'fire line ordered');
ok(!g.isProt(A.id), 'ordering a fire line ends your own protection');
const hp0 = tcE.hp; run(15);
ok(tcE.hp < hp0, `the fire hits the town hall (${hp0} → ${Math.round(tcE.hp)})`);
ok(UNITS.dragon.fly, 'the dragon is a flying unit (drawn above buildings)');
