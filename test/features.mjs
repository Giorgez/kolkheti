// Tests: walls+gates pathing, upgrades, nuns healing, priest farm boost, surrender.
import { Game } from '../server/game.js';
import { BUILDINGS } from '../server/defs.js';
const g = new Game();
const a = g.addPlayer('A', 'ta'), b = g.addPlayer('B', 'tb');
g.spawnPlayer(a); g.spawnPlayer(b); a.protUntil = b.protUntil = 0;
const tcA = [...g.ents.values()].find(e => e.k === 'b' && e.owner === a.id);
const run = (s) => { for (let t = 0; t < s; t += 0.1) g.tick(0.1); };
a.res = { f: 5000, w: 5000, g: 5000, s: 5000 };
const vills = [...g.ents.values()].filter(e => e.k === 'u' && e.owner === a.id);
const ids = vills.map(v => v.id);
// fence line
const fx = tcA.x - 3, fy = tcA.y + 6;
const line = Array.from({ length: 8 }, (_, i) => [fx + i, fy]);
console.log('line', JSON.stringify(g.cmdBuildLine(a, ids, 'fence', line)));
run(40);
const fences = [...g.ents.values()].filter(e => e.type === 'fence' && e.owner === a.id);
console.log('fences', fences.length, 'done', fences.filter(f => f.progress >= 1).length);
// gate: put gate at a free spot next to tc, check walkability per owner
const gate = g.createBuilding(a, 'gate', tcA.x + 5, tcA.y, true);
const gi = gate.y * 320 + gate.x;
console.log('gate walk A', g.walkFor(a.id)(gi), 'walk B', g.walkFor(b.id)(gi));
// research
console.log('research axe', JSON.stringify(g.cmdResearch(a, tcA.id, 'axe')), 'atk2 at tc', JSON.stringify(g.cmdResearch(a, tcA.id, 'atk2')));
run(26);
console.log('techs', a.tech, 'wood mult', a.mods.wood);
// smithy + attack upgrades
const sm = g.createBuilding(a, 'smithy', tcA.x - 6, tcA.y - 6, true);
console.log('atk2 before atk1', JSON.stringify(g.cmdResearch(a, sm.id, 'atk2')));
g.cmdResearch(a, sm.id, 'atk1'); g.cmdResearch(a, sm.id, 'arm1');
run(65); console.log('techs', a.tech, 'atk+', a.mods.atk, 'armor+', a.mods.armor);
// church: nun heals damaged swordsman and building
const ch = g.createBuilding(a, 'church', tcA.x + 6, tcA.y + 6, true);
console.log('train nun', JSON.stringify(g.cmdTrain(a, ch.id, 'nun')), 'priest', JSON.stringify(g.cmdTrain(a, ch.id, 'priest')));
run(45);
const sw = g.createUnit(a, 'swordsman', ch.x + 4, ch.y + 1); sw.hp = 10;
tcA.hp = 1500;
run(20);
console.log('swordsman hp after nun', sw.hp.toFixed(1), '/60; tc hp', tcA.hp.toFixed(0));
// priest farm boost: compare farm gathering with/without priest
function farmTest(withPriest) {
  const gg = new Game(); const p = gg.addPlayer('F', 'tf'); gg.spawnPlayer(p); p.res.w = 1000;
  const tc = [...gg.ents.values()].find(e => e.k === 'b');
  const farm = gg.createBuilding(p, 'farm', tc.x + 4, tc.y, true);
  const v = [...gg.ents.values()].filter(e => e.k === 'u');
  for (const u of v) gg.setGatherFarm(u, farm);
  if (withPriest) gg.createUnit(p, 'priest', farm.x + 2.5, farm.y + 2.5);
  const f0 = p.res.f; for (let t = 0; t < 120; t += 0.1) gg.tick(0.1);
  return p.res.f - f0;
}
console.log('farm food 120s: no priest', farmTest(false), ' with priest', farmTest(true));
// surrender
g.cmdSurrender(a);
console.log('after surrender: ents of A', [...g.ents.values()].filter(e => e.owner === a.id).length, 'defeated', a.defeated);
console.log('serialize/load ok', (() => { const s = JSON.parse(JSON.stringify(g.serialize())); const g2 = new Game(); g2.load(s); return g2.players.size; })());
