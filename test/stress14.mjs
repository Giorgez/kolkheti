// 1.4 stress: many shooting buildings (towers, bastions, stone towers, catapult platforms, garrisons) against a big army
import { Game } from '../server/game.js';
import { BUILDINGS } from '../server/defs.js';
import { T, W } from '../server/map.js';
const g = new Game(4242);
const A = g.addPlayer('fort', 'ta'); g.spawnPlayer(A, 'imereti');
const B = g.addPlayer('army', 'tb'); g.spawnPlayer(B, 'imereti');
for (const p of [A, B]) { Object.assign(p.res, { w: 1e6, f: 1e6, g: 1e6, s: 1e6 }); p.protUntil = 0; }
const tc = g.townHall(A); let n = 0;
for (let r = 4; r < 40 && n < 160; r += 2) for (let k = 0; k < 24 && n < 160; k++) {
  const a = k / 24 * 6.283, x = Math.floor(tc.x + Math.cos(a) * r), y = Math.floor(tc.y + Math.sin(a) * r);
  const type = n % 8 === 0 ? 'catplat' : n % 3 === 0 ? 'bastion' : n % 5 === 0 ? 'post' : 'tower', s = BUILDINGS[type].size;
  if (!g.canPlace(x, y, s)) continue;
  const b = g.placeAt(A, type, x, y, true); b.progress = 1; b.hp = BUILDINGS[type].hp; g.onBuilt(b); if (type === 'post') b.stone = true; n++;
}
for (let i = 0; i < 300; i++) { const a = Math.random() * 6.283, r = 30 + Math.random() * 15, u = g.createUnit(B, ['swordsman', 'archer', 'horseman', 'catapult', 'sapper'][i % 5], tc.x + Math.cos(a) * r, tc.y + Math.sin(a) * r); g.setMove(u, tc.x + 1, tc.y + 1); }
let worst = 0, sum = 0; const N = 600;
for (let i = 0; i < N; i++) { const t0 = performance.now(); g.tick(0.1); const d = performance.now() - t0; sum += d; worst = Math.max(worst, d); }
console.log(`${n} defences vs 300 attackers, 60 s: avg tick ${(sum / N).toFixed(2)} ms, worst ${worst.toFixed(1)} ms, attackers left ${[...g.ents.values()].filter(e => e.owner === B.id && e.k === 'u').length}`);
