// Direct simulation test: two players fight; checks combat, towers, death, defeat.
import { Game } from '../server/game.js';
const g = new Game();
const a = g.addPlayer('A', 'ta'), b = g.addPlayer('B', 'tb');
g.spawnPlayer(a); g.spawnPlayer(b);
a.protUntil = 0; b.protUntil = 0;
const tcA = [...g.ents.values()].find(e => e.k === 'b' && e.owner === a.id);
const tcB = [...g.ents.values()].find(e => e.k === 'b' && e.owner === b.id);
console.log('TC A', tcA.x, tcA.y, 'TC B', tcB.x, tcB.y);
// give A an army next to B's base
const army = [];
for (let i = 0; i < 12; i++) army.push(g.createUnit(a, i % 3 === 0 ? 'archer' : i % 3 === 1 ? 'swordsman' : 'horseman', tcB.x - 6 + (i % 4), tcB.y - 6 + (i / 4 | 0)));
g.cmdRightClick(a, army.map(u => u.id), tcB.x + 1, tcB.y + 1, tcB.id);
let t = 0;
for (; t < 600; t += 0.1) {
  g.tick(0.1);
  if (!g.ents.has(tcB.id)) break;
}
const aliveA = army.filter(u => g.ents.has(u.id)).length;
console.log('after', t.toFixed(1), 's: TC B alive?', g.ents.has(tcB.id), 'tcB hp', tcB.hp.toFixed(0), 'army left', aliveA, '/12', 'B villagers', b.pop, 'B defeated', b.defeated, 'A kills', a.kills, 'A glory', a.glory);
// economy check for perf: 150 players
const g2 = new Game(); let n = 0;
for (let i = 0; i < 150; i++) { const p = g2.addPlayer('p' + i, 't' + i); if (g2.spawnPlayer(p)) n++; }
console.log('spawned', n, 'of 150, entities', g2.ents.size);
// order everyone's villagers to gather wood
for (const p of g2.players.values()) {
  const vs = [...g2.ents.values()].filter(e => e.k === 'u' && e.owner === p.id);
  if (!vs.length) continue;
  const n = g2.nearestRes(vs[0].x, vs[0].y, 14, 'w');
  if (n) g2.cmdRightClick(p, vs.map(v => v.id), n[0] + .5, n[1] + .5, 0);
}
let worst = 0, tot = 0;
for (let i = 0; i < 300; i++) { const t0 = performance.now(); g2.tick(0.1); const ms = performance.now() - t0; worst = Math.max(worst, ms); tot += ms; }
const wood = [...g2.players.values()].reduce((s, p) => s + p.res.w - 250, 0);
console.log('150 players / 30s sim: avg tick', (tot / 300).toFixed(2), 'ms, worst', worst.toFixed(1), 'ms, total wood gathered', wood);
