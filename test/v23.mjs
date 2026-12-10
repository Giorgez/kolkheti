// 2.3 rules: farm pens fill to 8/8 from any side, moats (delete, boats), fortress upgrades, town-hall coin,
// XP and levels, lighthouse, dragon, banner, no shards
import { Game, ST, NATURE } from '../server/game.js';
import { BUILDINGS, RULES, BAL, xpForLevel, levelOf, UNITS } from '../server/defs.js';
import { W, H, T } from '../server/map.js';
import { Loot } from '../server/loot.js';
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const g = new Game(2323); g.worldId = 'geo1';
const A = g.addPlayer('ტესტერი', 'ta'); g.spawnPlayer(A, 'imereti');
const B = g.addPlayer('მეზობელი', 'tb'); g.spawnPlayer(B, 'guria');
for (const p of [A, B]) { Object.assign(p.res, { w: 90000, f: 90000, g: 90000, s: 90000 }); p.protUntil = 0; p.online = true; }
const tcA = g.townHall(A);
const run = (sec) => { for (let i = 0; i < sec * 10; i++) g.tick(0.1); };
const told = (p, e) => { let f = null; while (p.notify) { if (p.notify.e === e) f = p.notify; p.notify = null; } return f; };
const free = (cx, cy, size = 1, r0 = 3, ok2 = () => true) => { for (let r = r0; r < 80; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = cx + dx, y = cy + dy; if (Math.max(Math.abs(dx), Math.abs(dy)) === r && g.canPlace(x, y, size) && ok2(x, y)) return [x, y]; } return null; };
const place = (p, type, x, y) => { const b = g.placeAt(p, type, x, y, true); b.progress = 1; b.hp = BUILDINGS[type].hp; g.onBuilt(b); return b; };

// ---- A1: a pen fills to exactly 8, from every side including corners; the 9th is refused
A.tech.push('taming');
const ranch = place(A, 'ranch', ...free(tcA.x, tcA.y, 3, 8));
const spots = [[-0.6, -0.6], [3.6, -0.6], [3.6, 3.6], [-0.6, 3.6], [1.5, -0.7], [3.7, 1.5], [1.5, 3.7], [-0.7, 1.5], [-0.6, -0.6]];
let filled = 0;
for (const [ox, oy] of spots) {
  const v = g.createUnit(A, 'villager', ranch.x + ox, ranch.y + oy), deer = g.createUnit(g.players.get(NATURE), 'deer', v.x + 0.3, v.y + 0.3);
  const r = g.cmdRightClick(A, [v.id], deer.x, deer.y, deer.id);
  for (let i = 0; i < 80 && g.ents.has(deer.id) && v.task; i++) g.tick(0.1);
  if (!g.ents.has(deer.id)) filled++;
  else told(A, ''), g.removeEnt(deer, 0, true);
}
ok(ranch.pen === 8 && filled === 8, `pen filled from all sides and corners: ${ranch.pen}/8`);
ok(g.ranchTaken(ranch) === 8 && !g.nearestRanch(A, ranch.x, ranch.y), 'a full pen is not offered for a 9th animal');

// ---- A3: moat — delete your own tile, boats pass at half speed
const ms = free(tcA.x, tcA.y, 1, 6, (x, y) => g.tiles[y * W + x] === T.GRASS);
const mb = g.placeAt(A, 'moat', ms[0], ms[1], true); mb.progress = 1; g.onBuilt(mb);
const mi = ms[1] * W + ms[0];
ok(g.tiles[mi] === T.MOAT && g.moatOwner[mi] === A.id, 'moat tile built');
ok(g.cmdDelTile(B, ms[0], ms[1]).err === 'bad', "cannot delete someone else's moat");
ok(g.cmdDelTile(A, ms[0], ms[1]).ack === 'del' && g.tiles[mi] === T.GRASS && !g.moatOwner[mi], 'own moat tile deleted');
ok(BAL.moatBoatSpeed === 0.5, 'boats move at 50 % in a moat (config)');

// ---- B4: fortress upgrades in order
const fort = place(A, 'fortress', ...free(tcA.x, tcA.y, 4, 10));
ok(g.cmdResearch(A, fort.id, 'fort2').err === 'needTech', 'upgrade 2 needs upgrade 1 first');
const base = g.maxBld(A); A.tech.push('fort1'); ok(g.maxBld(A) === base + 10, '+10 building limit');
g.recalcPop(A); const cap0 = A.popCap; A.tech.push('fort2'); g.recalcPop(A); ok(A.popCap === cap0 + 20, `+20 population (${cap0} → ${A.popCap})`);
A.explored = new Uint8Array(W * H); fort.q.push({ tech: 'fort3', t: 0.01 }); run(1);
ok(A.tech.includes('fort3') && A.explored.every(v => v === 1) && A.exDirty, 'რუკის გახსნა reveals the whole map');

// ---- B8: a town hall pays 1 coin once, with anti-farm limits
const tcB = g.townHall(B); const c0 = A.coins || 0; tcB.builtAt = Date.now() - 3600e3;
const killer = g.createUnit(A, 'swordsman', tcB.x - 1, tcB.y); g.damage(killer, tcB, 1e7, A.id); run(0.5);
ok((A.coins || 0) === c0 + 1 && told(A, 'tcReward'), 'destroying a town hall gives 1 coin');
const tc2 = place(B, 'tc', ...free(tcB.x, tcB.y, 3, 6)); tc2.builtAt = Date.now() - 3600e3;
g.damage(killer, tc2, 1e7, A.id); run(0.5); ok((A.coins || 0) === c0 + 1, 'the same player\'s next hall within 24 h pays nothing');
const C = g.addPlayer('ახალი', 'tc3'); g.spawnPlayer(C, 'kakheti'); const tcC = g.townHall(C); tcC.builtAt = Date.now();
g.damage(killer, tcC, 1e7, A.id); run(0.5); ok((A.coins || 0) === c0 + 1, 'a freshly built hall pays nothing');

// ---- D10: XP and levels
ok(xpForLevel(1) === 300 && levelOf(299) === 0 && levelOf(300) === 1 && xpForLevel(3) - xpForLevel(2) > xpForLevel(2) - xpForLevel(1), 'level curve gets steeper');
const x0 = A.xp || 0; ok(x0 === BAL.xp.tcKill, `town hall kill gave ${x0} XP`);
const bar = place(A, 'barracks', ...free(tcA.x, tcA.y, 3, 14)); bar.q.push({ type: 'swordsman', t: 0.01 }); run(1);
ok(A.xp === x0 + BAL.xp.unit, 'training a warrior gives a little XP');
A.atkRec = { dmg: 500, start: Date.now() - 200e3, last: Date.now() - 120e3 }; A.surviveAt = 0; g.surviveTick(Date.now());
ok(A.xp === x0 + BAL.xp.unit + BAL.xp.survive && told(A, 'survived'), 'surviving an attack gives XP');
const gm = new Game(1); const P = gm.addPlayer('მატჩი', 'm'); gm.spawnPlayer(P, 'imereti'); gm.addXP(P, 500); ok(!P.xp, 'no XP in custom matches');

// ---- D11: lighthouse (LVL 1): level, coast, light, free hour, then gold
A.xp = 0; A.lvl = 0;
const vil = g.createUnit(A, 'villager', tcA.x + 4, tcA.y + 4);
ok(g.cmdBuild(A, [vil.id], 'lighthouse', tcA.x + 6, tcA.y + 6).err === 'needLevel', 'lighthouse needs level 1');
A.xp = xpForLevel(1); A.lvl = 1;
let inland = free(tcA.x, tcA.y, 3, 5, (x, y) => !g.coastOK(x, y, 3));
ok(g.cmdBuild(A, [vil.id], 'lighthouse', inland[0], inland[1]).err === 'needSea', 'lighthouse must touch the sea');
let coast = null; for (let y = 2; y < H - 5 && !coast; y++) for (let x = 2; x < W - 5 && !coast; x++) if (g.canPlace(x, y, 3) && g.coastOK(x, y, 3)) coast = [x, y];
const lh = place(A, 'lighthouse', coast[0], coast[1]);
ok(lh.lit && g.sightOf(lh) === BAL.lighthouse.sight, `a lit lighthouse sees ${g.sightOf(lh)} tiles`);
const gold0 = A.res.g; g.lighthouseTick(); ok(A.res.g === gold0 && A.lhSec === 1, 'the first hour is free');
A.lhSec = BAL.lighthouse.freeMin * 60; g.lighthouseTick(); ok(A.res.g < gold0, 'after an hour it burns gold');
A.res.g = 0; g.lighthouseTick(); ok(!lh.lit && told(A, 'lhOut'), 'no gold: the light goes out');
ok(g.cmdLight(A, lh.id, false).ack === 'lhOff' && g.sightOf(lh) === BUILDINGS.lighthouse.sight, 'switched off it sees only around itself');
A.res.g = 90000;

// ---- D11: dragon (LVL 2)
ok(g.cmdBuild(A, [vil.id], 'dragonnest', tcA.x + 6, tcA.y + 6).err === 'needLevel', 'dragon needs level 2');
A.xp = xpForLevel(2); A.lvl = 2;
const nest = place(A, 'dragonnest', ...free(tcA.x, tcA.y, 3, 16));
ok(g.cmdDragon(A, nest.id, 'fly').ack === 'dragonFly', 'dragon flies');
const dr = g.ents.get(nest.fly); ok(dr && dr.type === 'dragon', 'dragon unit in the air');
ok(g.cmdDragon(A, nest.id, 'fly').err === 'dragonOut', 'only one flight at a time');
const tower = place(B, 'house', ...free(nest.x, nest.y, 2, 6));
const hp0 = tower.hp; g.setAttack(dr, tower); run(8);
ok(tower.hp < hp0 && hp0 - tower.hp >= BUILDINGS.house.hp * BAL.dragon.bldDmg * 0.9, `fire breath hurts buildings (${Math.round(hp0 - tower.hp)} hp)`);
const sw = g.createUnit(B, 'swordsman', tower.x + 0.5, tower.y - 0.5); const shp = sw.hp; g.setAttack(dr, sw); run(4);
ok(!g.ents.has(sw.id) || sw.hp <= shp - UNITS.swordsman.hp * BAL.dragon.unitDmg * 0.9, 'fire breath hurts units');
const melee = g.createUnit(B, 'swordsman', dr.x, dr.y); const dh = dr.hp; g.damage(melee, dr, 50, B.id); ok(dr.hp === dh, 'swords cannot reach a flying dragon');
g.cmdDragon(A, nest.id, 'back'); run(20);
ok(!g.ents.has(dr.id) && !nest.fly && nest.cdUntil > Date.now(), 'it flies home and rests');
ok(g.cmdDragon(A, nest.id, 'fly').err === 'dragonRest', 'cannot fly while resting');
nest.cdUntil = 0; g.cmdDragon(A, nest.id, 'fly'); g.cmdDragon(A, nest.id, 'back'); run(15); nest.cdUntil = 0; g.cmdDragon(A, nest.id, 'fly'); g.cmdDragon(A, nest.id, 'back'); run(15); nest.cdUntil = 0;
const f0 = A.res.f; ok(A.dragonUses === 3 && g.cmdDragon(A, nest.id, 'fly').ack === 'dragonFly' && A.res.f === f0 - BAL.dragon.useCost.f, '3 free flights, then it costs food');
const d2 = g.ents.get(nest.fly); d2.flyEnd = g.time; run(15); ok(!g.ents.has(d2.id), 'after 2 minutes it must land');

// ---- C5: banner
place(A, 'market', ...free(tcA.x, tcA.y, 3, 18)); const bs = free(tcA.x, tcA.y, 1, 4); g.cmdBuild(A, [], 'banner', bs[0], bs[1]);
const ban = [...g.ents.values()].find(e => e.type === 'banner' && e.owner === A.id);
ok(!!ban, 'banner placed');
g.cmdBanner(A, ban.id, '<script>alert(1)</script> გაუმარჯოს კოლხეთს! ' + 'x'.repeat(100));
ok(!/[<>]/.test(ban.label) && ban.label.length <= BAL.banner.maxLen, `banner text cleaned and cut: "${ban.label.slice(0, 30)}…"`);
ok(g.cmdBanner(B, ban.id, 'hi').err === 'bad', "cannot edit someone else's banner");
const rec = g.encodeView(B, [ban.x - 3, ban.y - 3, ban.x + 3, ban.y + 3]).find(r => r[0] === ban.id);
ok(!rec || rec[11] === ban.label, 'others see the text (when in view)');
const adm = g.addPlayer('ადმინი', 'tadm'); adm.admin = true; g.cmdDelete(adm, ban.id); ok(!g.ents.has(ban.id), 'the admin can remove any banner');

// ---- B9: no shards anywhere
const L = new Loot(null); ok(!JSON.stringify(L.types).includes('shards') && L.settings.dupe === 'coins', 'boxes no longer give ნამსხვრევი');
