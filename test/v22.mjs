// 2.2: burning buildings collapse after 30 minutes unless a well puts them out; nuns repair for resources;
// moving decorations; teammates share the explored map; worker-full message names the building
import { Game, ST } from '../server/game.js';
import { BUILDINGS, RULES } from '../server/defs.js';
import { W, H } from '../server/map.js';
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const g = new Game(2222); g.worldId = 'geo1';
const A = g.addPlayer('მეხანძრე', 'fa'); g.spawnPlayer(A, 'imereti');
const B = g.addPlayer('მოკავშირე', 'fb'); g.spawnPlayer(B, 'kakheti');
for (const p of [A, B]) { Object.assign(p.res, { w: 5000, f: 5000, g: 5000, s: 5000 }); p.protUntil = 0; p.online = true; }
const tcA = g.townHall(A);
const told = (p, e) => { let f = null; while (p.notify) { if (p.notify.e === e) f = p.notify; p.notify = null; } return f; };
const run = (sec) => { for (let i = 0; i < sec * 10; i++) g.tick(0.1); };
const free = (cx, cy, size = 1, r0 = 3) => { for (let r = r0; r < 40; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = cx + dx, y = cy + dy; if (Math.max(Math.abs(dx), Math.abs(dy)) === r && g.canPlace(x, y, size)) return [x, y]; } return null; };
const place = (p, type, x, y) => { const b = g.placeAt(p, type, x, y, true); b.progress = 1; b.hp = BUILDINGS[type].hp; g.onBuilt(b); return b; };

// fire: collapses after RULES.burnMin minutes of the owner's play time
const s1 = free(tcA.x, tcA.y, 2, 12); const house = place(A, 'house', s1[0], s1[1]);
house.hp = BUILDINGS.house.hp * 0.5;
g.fireTick(); ok(house.burnT === 1 && told(A, 'burning'), 'a building below 60 % starts burning and the owner is told');
const enc = g.encodeView(A, [house.x - 2, house.y - 2, house.x + 4, house.y + 4]).find(r => r[0] === house.id);
ok(enc && enc[13] === RULES.burnMin, `the owner sees "collapses in ${enc && enc[13]} minutes"`);
A.online = false; g.fireTick(); ok(house.burnT === 1, 'the clock stops while the owner is offline'); A.online = true;
house.burnT = RULES.burnMin * 60 - 1; g.fireTick();
ok(!g.ents.has(house.id) && told(A, 'burnDown'), 'after 30 minutes it collapses (with a message)');

// a well nearby puts the fire out
const s2 = free(tcA.x, tcA.y, 2, 16); const h2 = place(A, 'house', s2[0], s2[1]);
const s3 = free(h2.x, h2.y, 1, 2); place(A, 'well', s3[0], s3[1]);
h2.hp = BUILDINGS.house.hp * 0.45; g.fireTick(); ok(h2.burnT > 0, 'second house burning');
run(15); ok(h2.hp >= BUILDINGS.house.hp * 0.6 && !h2.burnT, 'a well next to it puts the fire out');

// a nun repairs by herself and pays for it
const church = place(A, 'church', ...free(tcA.x, tcA.y, 3, 20));
const s4 = free(church.x, church.y, 2, 4); const h3 = place(A, 'house', s4[0], s4[1]); h3.hp = BUILDINGS.house.hp * 0.3;
const nun = g.createUnit(A, 'nun', church.x + church.size + 0.5, church.y + 0.5);
const w0 = A.res.w; run(25);
ok(h3.hp > BUILDINGS.house.hp * 0.3 + 20, `an idle nun repairs a burning house nearby (${Math.round(h3.hp)}/${BUILDINGS.house.hp})`);
ok(A.res.w < w0, `repairs cost wood (${Math.round(w0 - A.res.w)})`);
told(A, ''); A.res.w = 0; h3.hp = BUILDINGS.house.hp * 0.3; nun.st = ST.idle; nun.scan = 0; run(4);
const rn = told(A, 'repairNoRes'); ok(rn && nun.st !== ST.heal, 'without resources she stops and the owner is told'); // (a well nearby may still lift it to 60 %)
A.res.w = 5000;

// moving a decoration
A.decoTokens = { d_cart: 1 };
const s5 = free(tcA.x, tcA.y, 1, 4); ok(g.cmdBuild(A, [], 'd_cart', s5[0], s5[1]).ack === 'build', 'decoration placed');
const deco = [...g.ents.values()].find(e => e.type === 'd_cart' && e.owner === A.id);
const s6 = free(tcA.x, tcA.y, 1, 6), w1 = A.res.w, st1 = A.res.s;
ok(g.cmdMoveDeco(A, deco.id, s6[0], s6[1]).ack === 'moved' && deco.x === s6[0] && deco.y === s6[1], 'decoration moved');
ok(A.res.w === w1 - RULES.decoMove.w && A.res.s === st1 - RULES.decoMove.s, 'moving costs a little wood and stone');
ok(g.occ[s6[1] * W + s6[0]] === deco.id && g.occ[s5[1] * W + s5[0]] !== deco.id, 'the old spot is free, the new one taken');
ok(g.cmdMoveDeco(A, deco.id, tcA.x, tcA.y).err === 'badPlace', 'cannot move onto a building');
ok(g.cmdMoveDeco(B, deco.id, s5[0], s5[1]).err === 'badPlace', "cannot move someone else's decoration");

// team: explored maps are merged
A.explored = new Uint8Array(W * H); B.explored = new Uint8Array(W * H); A.explored[100] = 1; B.explored[200] = 1;
for (const p of [A, B]) { const tc = g.townHall(p); place(p, 'palace', ...free(tc.x, tc.y, 3, 8)); }
A.tech.push('mapshare'); // 2.2.1: only A has the palace research
g.cmdInvite(A, B.name); const r = g.cmdTeamAccept(B);
ok(r && r.ack === 'team' && A.explored[200] === 1 && A.exDirty, 'with „რუკების გაცვლა“ you get your teammates\' explored map');
ok(B.explored[100] !== 1, 'without the research a teammate does not');
B.tech.push('mapshare'); g.shareExplored(g.teams.get(B.team)); ok(B.explored[100] === 1, 'researching it later fills the map in');

// worker-full message names the building
const farm = place(A, 'farm', ...free(tcA.x, tcA.y, 3, 24));
for (let i = 0; i < 3; i++) g.createUnit(A, 'villager', farm.x + farm.size + 0.5, farm.y + 0.5);
g.cmdMineFill(A, farm.id); run(8);
const extra = g.createUnit(A, 'villager', farm.x + farm.size + 0.5, farm.y + 1.5); told(A, ''); g.setMine(extra, farm); const mf = told(A, 'mineFull');
ok(mf && mf.b === 'farm' && mf.n === 2, 'a full farm says "ყანაში უკვე 2 მუშაა"');
