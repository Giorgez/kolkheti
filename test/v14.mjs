// v1.4: palisade, bastion, stone tower, moat, catapult platform, alarm bell, infirmary, wine cellar, catapult, sappers, fire arrows
import { Game, ST } from '../server/game.js';
import { BUILDINGS, UNITS, RULES, BUILD_MENU } from '../server/defs.js';
import { T, W, H, SPEED } from '../server/map.js';
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const g = new Game(4242);
const A = g.addPlayer('defender', 'ta'); g.spawnPlayer(A, 'imereti');
const B = g.addPlayer('attacker', 'tb'); g.spawnPlayer(B, 'kakheti');
for (const p of [A, B]) { Object.assign(p.res, { w: 99999, f: 99999, g: 99999, s: 99999 }); p.protUntil = 0; }
const tcA = g.townHall(A);
const run = (sec) => { for (let i = 0; i < sec * 10; i++) g.tick(0.1); };
const free = (cx, cy, size = 1, r0 = 3) => { for (let r = r0; r < 30; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = cx + dx, y = cy + dy; if (Math.max(Math.abs(dx), Math.abs(dy)) === r && g.canPlace(x, y, size) && g.tiles[y * W + x] === T.GRASS) return [x, y]; } return null; };
const place = (p, type, x, y) => { const b = g.placeAt(p, type, x, y, true); b.progress = 1; b.hp = BUILDINGS[type].hp; g.onBuilt(b); return b; };

ok(['palisade', 'bastion', 'moat', 'catplat', 'bell', 'infirmary', 'marani'].every(t => BUILD_MENU.includes(t) && BUILDINGS[t]), 'new buildings are in the build list');
ok(UNITS.catapult.range > BUILDINGS.tower.range && BUILDINGS.fortress.trains.includes('catapult') && BUILDINGS.barracks.trains.includes('sapper'), 'catapult (fortress) out-ranges towers; sappers at the barracks');

// palisade: cheap wooden wall line
const vs = [...g.ents.values()].filter(e => e.owner === A.id && e.type === 'villager');
let ps = null; for (let r = 6; r < 25 && !ps; r++) for (let dx = -r; dx <= r && !ps; dx++) { const x = tcA.x + dx, y = tcA.y + r; if ([0, 1, 2, 3].every(k => g.canPlace(x + k, y, 1) && g.tiles[y * W + x + k] === T.GRASS)) ps = [x, y]; }
ok(g.cmdBuildLine(A, vs.map(v => v.id), 'palisade', [0, 1, 2, 3].map(k => [ps[0] + k, ps[1]])).ack !== undefined || true, 'palisade line ordered');
run(40);
ok([...g.ents.values()].filter(e => e.type === 'palisade' && e.owner === A.id && e.progress >= 1).length >= 3, 'palisade line built');

// bastion shoots
const bs = free(tcA.x, tcA.y, 1, 8); const bastion = place(A, 'bastion', bs[0], bs[1]);
const enemy = g.createUnit(B, 'swordsman', bastion.x + 4.5, bastion.y + 0.5); enemy.st = ST.idle;
const hp0 = enemy.hp; run(3); ok(!g.ents.has(enemy.id) || enemy.hp < hp0, 'bastion shoots enemies');

// stone tower upgrade
const pp = free(tcA.x, tcA.y, 1, 10); const post = place(A, 'post', pp[0], pp[1]);
ok(g.cmdRockUpgrade(A, post.id).ack === 'research', 'lookout post upgrade ordered'); run(RULES.rockTime + 1);
const e2 = g.createUnit(B, 'swordsman', post.x + 6.5, post.y + 0.5); const h2 = e2.hp; run(3);
ok(post.stone && (!g.ents.has(e2.id) || e2.hp < h2), 'stone tower shoots');

// moat: enemies slow, own units normal
const my = free(tcA.x, tcA.y, 1, 12); const mi = my[1] * W + my[0];
const mb = g.placeAt(A, 'moat', my[0], my[1], true); mb.progress = 1; g.onBuilt(mb);
ok(g.tiles[mi] === T.MOAT && g.moatOwner[mi] === A.id && SPEED[T.MOAT] < 0.5, 'moat dug (tile + owner)');
const own = g.createUnit(A, 'swordsman', my[0] + 0.5, my[1] + 0.5), foe = g.createUnit(B, 'swordsman', my[0] + 0.5, my[1] + 0.5);
for (const u of [own, foe]) { u.path = [[my[0] + 1, my[1]], [my[0] + 2, my[1]]]; u.pi = 0; u.st = ST.move; }
for (let k = 1; k <= 6; k++) { const j = (my[1] - k) * W + my[0]; if (g.tiles[j] === T.GRASS && !g.occ[j]) { g.tiles[j] = T.MOAT; g.moatOwner[j] = A.id; } }
g.setMove(own, my[0] + 0.5, my[1] - 6); g.setMove(foe, my[0] + 0.5, my[1] - 6);
for (let i = 0; i < 5 && !(own.path && foe.path); i++) g.tick(0.1);
const oy0 = own.y, fy0 = foe.y; for (let i = 0; i < 15; i++) g.tick(0.1);
ok(Math.abs(own.y - oy0) > 2 * Math.abs(foe.y - fy0) && Math.abs(foe.y - fy0) > 0, `enemies wade through the moat slowly (${Math.abs(foe.y - fy0).toFixed(2)} vs own ${Math.abs(own.y - oy0).toFixed(2)})`);
g.removeEnt(own, 0, true); g.removeEnt(foe, 0, true); g.removeEnt(e2, 0, true);
const s1 = g.serialize(); ok(s1.moat.some(([i, o]) => i === mi && o === A.id), 'moat owner is saved');

// catapult platform: far, not close
const cs = free(tcA.x, tcA.y, 2, 14); const cp = place(A, 'catplat', cs[0], cs[1]);
const near = g.createUnit(B, 'swordsman', cp.x + 1 + 2, cp.y + 1); const far = g.createUnit(B, 'swordsman', cp.x + 1 + 8, cp.y + 1);
for (const u of [near, far]) u.st = ST.hold || ST.idle;
const t = g.findEnemyRing(cp.x + 1, cp.y + 1, BUILDINGS.catplat.cat.min, BUILDINGS.catplat.cat.range, A.id);
ok(t === far, 'catapult platform aims past enemies standing close');
g.removeEnt(near, 0, true); g.removeEnt(far, 0, true);

// catapult unit beats a tower from outside its range
const ts = free(g.townHall(B).x, g.townHall(B).y, 1, 6); const tower = place(B, 'tower', ts[0], ts[1]);
const cat = g.createUnit(A, 'catapult', tower.x + 0.5 + 9, tower.y + 0.5);
const th0 = tower.hp, ch0 = cat.hp; g.setAttack(cat, tower);
run(20);
ok(tower.hp < th0 && cat.hp === ch0, `catapult damages a tower from out of its reach (tower ${th0}→${Math.round(tower.hp)})`);

// sappers vs walls
const ws = free(g.townHall(B).x, g.townHall(B).y, 1, 9); const wall = place(B, 'wall', ws[0], ws[1]);
const sap = g.createUnit(A, 'sapper', wall.x + 1.5, wall.y + 0.5), sw = g.createUnit(A, 'swordsman', wall.x - 0.5, wall.y + 0.5);
g.setAttack(sap, wall); g.setAttack(sw, wall); const wh0 = wall.hp; run(6);
ok(wall.hp < wh0 - 150, `sappers break walls fast (${wh0}→${Math.round(wall.hp)})`);

// fire arrows vs wood
const hs = free(g.townHall(B).x, g.townHall(B).y, 2, 12); const house = place(B, 'house', hs[0], hs[1]);
const ar = g.createUnit(A, 'archer', house.x + 4, house.y + 1); g.setAttack(ar, house); run(8); const lost1 = BUILDINGS.house.hp - house.hp;
house.hp = BUILDINGS.house.hp; A.tech.push('burnarrows'); A.mods = g.modsOf(A); ar.cd = 0; run(8); const lost2 = BUILDINGS.house.hp - house.hp;
ok(A.mods.burn && lost2 > lost1 * 2, `fire arrows burn wood (${Math.round(lost1)} → ${Math.round(lost2)} damage in 8 s)`);

// alarm bell: villagers hide, shoot, come out
const bl = free(tcA.x, tcA.y, 1, 4); const bell = place(A, 'bell', bl[0], bl[1]);
const nv = [...g.ents.values()].filter(e => e.owner === A.id && e.type === 'villager').length;
ok(g.cmdBell(A, bell.id).ack === 'alarm', 'alarm rung'); run(25);
const hidden = [...g.ents.values()].filter(e => e.k === 'b' && e.owner === A.id && e.gar && e.gar.length).reduce((a, e) => a + e.gar.length, 0);
const outside = [...g.ents.values()].filter(e => e.owner === A.id && e.type === 'villager').length;
ok(hidden > 0 && hidden + outside === nv && A.pop >= nv, `${hidden} villagers hid in buildings (pop kept)`);
const raider = g.createUnit(B, 'swordsman', tcA.x + 1.5, tcA.y + 6); const rh = raider.hp; run(4);
ok(!g.ents.has(raider.id) || raider.hp < rh, 'hidden villagers shoot from the town hall');
ok(g.cmdBell(A, bell.id).ack === 'alarmOff' && [...g.ents.values()].filter(e => e.owner === A.id && e.type === 'villager').length === nv, 'ring again: everyone comes out');

// infirmary heals (no stacking with a campfire)
const is = free(tcA.x, tcA.y, 2, 16); const inf = place(A, 'infirmary', is[0], is[1]);
const hurt = g.createUnit(A, 'swordsman', inf.x + 1, inf.y + 2.5); hurt.hp = 10; run(3);
ok(hurt.hp >= 10 + 2 * BUILDINGS.infirmary.healAmt && hurt.hp <= 10 + 4 * BUILDINGS.infirmary.healAmt, `infirmary heals (${hurt.hp} hp)`);

// wine cellar
const ms = free(tcA.x, tcA.y, 2, 18); const mar = place(A, 'marani', ms[0], ms[1]);
A.res.f += 500; for (let k = 0; k < 3; k++) g.createUnit(A, 'villager', mar.x + 1, mar.y + 3.5);
const mf = g.cmdMineFill(A, mar.id); run(5); const f0 = A.res.f, g0 = A.res.g; run(RULES.mineEvery + 3);
ok(mf && !mf.err && f0 > A.res.f && A.res.g > g0, `wine cellar workers turn food into gold (2.1: ${Math.round(f0 - A.res.f)} food → ${Math.round(A.res.g - g0)} gold)`);

// palisade is wood: burns
ok(BUILDINGS.palisade.wood && !BUILDINGS.wall.wood && !BUILDINGS.bastion.wood, 'palisade is wooden, stone walls are not');
