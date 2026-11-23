// Stress: 6 players with 200 soldiers each fighting, plus lots of buildings; measure tick time.
import { Game } from '../server/game.js';
const g = new Game(); const ps = [];
for (let i = 0; i < 6; i++) { const p = g.addPlayer('P' + i, 't' + i); g.spawnPlayer(p); p.protUntil = 0; p.res = { f: 1e6, w: 1e6, g: 1e6, s: 1e6 }; ps.push(p); }
const types = ['swordsman', 'spearman', 'archer', 'slinger', 'khevsur', 'aznauri', 'horseman', 'ram'];
for (const p of ps) { const [hx, hy] = p.home; for (let k = 0; k < 200; k++) { const x = hx + 3 + (k % 15) * 0.7, y = hy + 3 + Math.floor(k / 15) * 0.7; if (g.walk(Math.floor(y) * 320 + Math.floor(x))) g.createUnit(p, types[k % 8], x, y); }
  for (let k = 0; k < 60; k++) { const x = hx - 8 + (k % 20), y = hy - 6 - Math.floor(k / 20); if (g.canPlace(x, y, 1)) g.createBuilding(p, 'wall', x, y, true); } }
// everybody attacks the next player's town hall
ps.forEach((p, i) => { const q = ps[(i + 1) % ps.length]; const tc = [...g.ents.values()].find(e => e.type === 'tc' && e.owner === q.id);
  const ids = [...g.ents.values()].filter(e => e.k === 'u' && e.owner === p.id && e.type !== 'villager').map(e => e.id); g.cmdRightClick(p, ids, tc.x, tc.y, tc.id); });
let worst = 0, sum = 0, n = 0;
for (let i = 0; i < 1200; i++) { const t0 = performance.now(); g.tick(0.1); const ms = performance.now() - t0; worst = Math.max(worst, ms); sum += ms; n++; }
const alive = [...g.ents.values()].filter(e => e.k === 'u' && e.owner > 0).length;
console.log(`120s sim, ${g.ents.size} entities (${alive} player units left): avg tick ${(sum / n).toFixed(2)} ms, worst ${worst.toFixed(1)} ms`);
