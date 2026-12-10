// 2.4 rules: lighthouse beam to the map edge, dragon control + fly-by, ხელი-ხელს ბანს, fortress +30,
// LVL 3–5 rewards (royal stable, caravan, Amirani), ideas box clean-up
import { Game, ST, NATURE } from '../server/game.js';
import { BUILDINGS, UNITS, BAL, xpForLevel } from '../server/defs.js';
import { W, H, T } from '../server/map.js';
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const g = new Game(2424); g.worldId = 'geo1';
const A = g.addPlayer('ტესტერი', 'ta'); g.spawnPlayer(A, 'imereti');
const B = g.addPlayer('მეგობარი', 'tb'); g.spawnPlayer(B, 'guria');
const E = g.addPlayer('მტერი', 'te'); g.spawnPlayer(E, 'kakheti');
for (const p of [A, B, E]) { Object.assign(p.res, { w: 90000, f: 90000, g: 90000, s: 90000 }); p.protUntil = 0; p.online = true; }
A.xp = xpForLevel(5); A.lvl = 5;
const tcA = g.townHall(A);
const run = (sec) => { for (let i = 0; i < sec * 10; i++) g.tick(0.1); };
const told = (p, e) => { let f = null; while (p.notify) { if (p.notify.e === e) f = p.notify; p.notify = null; } return f; };
const free = (cx, cy, size = 1, r0 = 3, okf = () => true) => { for (let r = r0; r < 90; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = cx + dx, y = cy + dy; if (Math.max(Math.abs(dx), Math.abs(dy)) === r && g.canPlace(x, y, size) && okf(x, y)) return [x, y]; } return null; };
const place = (p, type, x, y) => { const b = g.placeAt(p, type, x, y, true); b.progress = 1; b.hp = BUILDINGS[type].hp; g.onBuilt(b); return b; };

// ---- lighthouse beam: lights its direction far away, only while the beam is there
let coast = null; for (let y = 5; y < H - 8 && !coast; y++) for (let x = 5; x < W - 8 && !coast; x++) if (g.canPlace(x, y, 3) && g.coastOK(x, y, 3)) coast = [x, y];
const lh = place(A, 'lighthouse', coast[0], coast[1]);
const t0 = Date.now(), ang = g.beamAngle(t0), cx = lh.x + 1.5, cy = lh.y + 1.5;
let far = null; for (let r = 120; r > 40 && !far; r -= 5) { const x = Math.floor(cx + Math.cos(ang) * r), y = Math.floor(cy + Math.sin(ang) * r); if (x >= 0 && y >= 0 && x < W && y < H) far = [x, y, r]; }
A.explored = new Uint8Array(W * H); g.updateVision([A.id]);
const vis = g.vis.get(g.gid(A));
ok(far && vis[far[1] * W + far[0]] > 0, `the beam lights a tile ${far && far[2]} tiles away`);
ok(far && !A.explored[far[1] * W + far[0]], 'beam light is not kept on the map (only while lit)');
const behind = [Math.floor(cx - Math.cos(ang) * 60), Math.floor(cy - Math.sin(ang) * 60)];
ok(behind[0] < 0 || behind[1] < 0 || behind[0] >= W || behind[1] >= H || !vis[behind[1] * W + behind[0]], 'the opposite side stays dark');

// ---- dragon: right-click moves it anywhere; a drawn line makes it fly over and burn
const nest = place(A, 'dragonnest', ...free(tcA.x, tcA.y, 3, 10));
g.cmdDragon(A, nest.id, 'fly'); const dr = g.ents.get(nest.fly);
const dest = [dr.x + 12, dr.y + 5]; g.cmdRightClick(A, [dr.id], dest[0], dest[1], 0); run(6);
ok(Math.hypot(dr.x - dest[0] - 0.5, dr.y - dest[1] - 0.5) < 1.5, 'right-click flies the dragon there');
const tcE = g.townHall(E); const houses = []; for (let k = 0; k < 3; k++) houses.push(place(E, 'house', ...free(tcE.x, tcE.y, 2, 4 + k * 3)));
const hp0 = houses.map(h => h.hp);
const a0 = [houses[0].x + 1, houses[0].y + 1], a1 = [houses[2].x + 1, houses[2].y + 1];
dr.flyEnd = g.time + 200; dr.x = a0[0] - 8; dr.y = a0[1] - 8; g.rebucket(dr); // start nearby (the real flight to Kakheti takes minutes)
E.protUntil = 0; A.protUntil = 0; ok(g.cmdDragonLine(A, dr.id, a0[0], a0[1], a1[0], a1[1]).ack === 'dragonLine', 'fire line accepted');
run(40);
ok(houses.some((h, i) => h.hp < hp0[i]), `fly-by burns buildings on the line (${houses.map((h, i) => Math.round(hp0[i] - h.hp)).join('/')} hp)`);
ok(!dr.line, 'the dragon finishes the line');
ok(g.cmdDragonLine(E, dr.id, 1, 1, 5, 5).err === 'bad', "nobody else can order your dragon");

// ---- ხელი-ხელს ბანს
for (const p of [A, B]) place(p, 'palace', ...free(g.townHall(p).x, g.townHall(p).y, 3, 8));
g.cmdInvite(A, B.name); g.cmdTeamAccept(B);
const vA = [...g.ents.values()].find(e => e.k === 'u' && e.owner === A.id && e.type === 'villager');
ok(g.ownUnits(B, [vA.id]).length === 0, "without the upgrade a teammate can't command your villagers");
A.tech.push('teamhand');
ok(g.ownUnits(B, [vA.id]).length === 1 && g.lends(A.id, B) && !g.lends(B.id, A), 'with it the teammate can (and only one way)');
const sw = g.createUnit(A, 'swordsman', tcA.x + 4, tcA.y + 4); ok(g.ownUnits(B, [sw.id]).length === 0, 'soldiers stay yours');
const farm = place(A, 'farm', ...free(tcA.x, tcA.y, 3, 14)); for (let k = 0; k < 2; k++) g.createUnit(A, 'villager', farm.x + 3.5, farm.y + k);
ok(g.cmdMineFill(B, farm.id)?.ack === 'gather', "the teammate fills your farm with your villagers");
const tw = place(A, 'tower', ...free(tcA.x, tcA.y, 1, 6)); const bg = B.res.s;
ok(g.cmdRockUpgrade(B, tw.id).ack === 'research' && B.res.s < bg, 'the teammate upgrades (and pays for) your Mestia tower');
ok(g.cmdRockUpgrade(E, tw.id).err === 'bad', 'an enemy cannot');

// ---- fortress +30
g.recalcPop(A); const c0 = A.popCap; A.tech.push('fort2'); g.recalcPop(A); ok(A.popCap === c0 + 30, `fortress upgrade 2 gives +30 (${c0} → ${A.popCap})`);

// ---- LVL 3 royal stable
const stab = place(A, 'stable', ...free(tcA.x, tcA.y, 3, 18));
g.cmdTrain(A, stab.id, 'horseman'); const tBefore = stab.q[stab.q.length - 1].t; stab.q.length = 0;
place(A, 'royalstable', ...free(tcA.x, tcA.y, 3, 22));
g.cmdTrain(A, stab.id, 'horseman'); const tAfter = stab.q[stab.q.length - 1].t; stab.q.length = 0;
ok(A.rstable && Math.abs(tAfter - tBefore * 0.7) < 0.01, `cavalry trains 30 % faster (${tBefore} → ${tAfter} s)`);
const cav = g.createUnit(A, 'horseman', tcA.x + 6, tcA.y); const ch = cav.hp; const atk = g.createUnit(E, 'swordsman', cav.x + 1, cav.y); g.damage(atk, cav, 5, E.id);
ok(ch - cav.hp <= 4.01, `cavalry takes 1 less damage (${(ch - cav.hp).toFixed(1)})`);

// ---- LVL 4 caravan
const mk = place(A, 'market', ...free(tcA.x, tcA.y, 3, 26));
A.lvl = 3; ok(g.cmdTrain(A, mk.id, 'caravan').err === 'needLevel', 'caravan needs LVL 4'); A.lvl = 5;
ok(!g.cmdTrain(A, mk.id, 'caravan')?.err, 'caravan training');
const mkB = place(B, 'market', ...free(g.townHall(B).x, g.townHall(B).y, 3, 8, (x, y) => Math.hypot(x - mk.x, y - mk.y) > BAL.caravan.minDist + 5));
const car = g.createUnit(A, 'caravan', mk.x + 3.5, mk.y + 1);
const dist = Math.hypot(mk.x - mkB.x, mk.y - mkB.y);
ok(g.cmdRightClick(A, [car.id], mkB.x + 1, mkB.y + 1, mkB.id)?.ack === 'trade', `caravan sent to a friendly market ${Math.round(dist)} tiles away`);
const gold0 = A.res.g; let trip = false; for (let s = 0; s < 1800 && !trip; s += 5) { run(5); trip = A.res.g > gold0; }
ok(trip, `a round trip brings gold (+${Math.round(A.res.g - gold0)})`);
for (let k = 0; k < 3; k++) g.createUnit(A, 'caravan', mk.x + 3.5, mk.y + 2);
ok(g.cmdTrain(A, mk.id, 'caravan').err === 'unitMax', 'at most 3 caravans');

// ---- LVL 5 Amirani
ok(!g.cmdTrain(A, tcA.id, 'amirani')?.err, 'Amirani training'); run(UNITS.amirani.time + 3);
const hero = [...g.ents.values()].find(e => e.type === 'amirani' && e.owner === A.id); ok(!!hero, 'Amirani appears');
ok(g.cmdTrain(A, tcA.id, 'amirani').err === 'unitMax', 'only one Amirani');
const hurt = g.createUnit(A, 'swordsman', hero.x + 0.6, hero.y); hurt.hp = 20; hero.st = ST.idle; hero.path = null; run(4); ok(hurt.hp > 24, `he heals soldiers near him (${hurt.hp.toFixed(0)} hp, ${Math.hypot(hurt.x - hero.x, hurt.y - hero.y).toFixed(1)} tiles)`);
g.removeEnt(hero, E.id); ok(A.heroAt > Date.now(), 'killed: he rests'); ok(g.cmdTrain(A, tcA.id, 'amirani').err === 'heroWait', 'cannot be trained while resting');
A.heroAt = Date.now() - 1; g.heroTick(Date.now()); ok([...g.ents.values()].some(e => e.type === 'amirani' && e.owner === A.id) && told(A, 'heroBack'), 'he returns at the town hall');

// ---- ideas box
g.sugg = []; for (let i = 0; i < 3; i++) g.cmdSuggest(A, 'bug', 'ტესტური შეცდომა ნომერი ' + i);
g.suggSet(g.sugg[0].id, 'planned'); g.cmdSuggHide(A, g.sugg[0].id);
ok(g.suggFor(A).mine.length === 2, 'a player can clear an entry from their list');
ok(g.suggDel([g.sugg[1].id]) === 1 && g.sugg.length === 2, 'the admin can delete entries');
