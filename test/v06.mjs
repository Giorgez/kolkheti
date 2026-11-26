// v0.6: stances (aggressive chase limit + return, defensive hold, passive) and inspect stats
import { Game } from '../server/game.js';
import { T, PASSABLE, W } from '../server/map.js';
const g = new Game();
const a = g.addPlayer('A', 'ta'), b = g.addPlayer('B', 'tb');
g.spawnPlayer(a); g.spawnPlayer(b); a.protUntil = b.protUntil = 0;
const run = (s) => { for (let t = 0; t < s; t += 0.1) g.tick(0.1); };
// find an open grass area for a clean arena
let ax = 0, ay = 0;
outer: for (let y = 40; y < 400; y += 3) for (let x = 200; x < 840; x += 3) {
  let ok = true; for (let dy = 8; dy < 13 && ok; dy++) for (let dx = 2; dx < 30; dx++) if (!PASSABLE[g.tiles[(y + dy) * W + x + dx]]) { ok = false; break; }
  if (ok) { let near = false; for (const e of g.ents.values()) if (Math.abs(e.x - x - 14) < 20 && Math.abs(e.y - y - 10) < 20) { near = true; break; } if (!near) { ax = x; ay = y; break outer; } }
}
console.log('arena', ax, ay);
const fight = (stance, label) => {
  const s = g.createUnit(a, 'swordsman', ax + 5.5, ay + 10.5); s.stance = stance; s.hp = 5000;
  const e = g.createUnit(b, 'archer', ax + 9.5, ay + 10.5); e.st = 5; e.target = s.id; // archer shoots the swordsman
  run(0.5);
  const start = [s.x, s.y];
  // archer kites away: keep it moving east each second
  let maxD = 0;
  for (let i = 0; i < 20; i++) { if (g.ents.has(e.id)) { e.x = Math.min(ax + 28, e.x + 0.9); } run(1); if (g.ents.has(s.id)) maxD = Math.max(maxD, Math.hypot(s.x - start[0], s.y - start[1])); }
  if (g.ents.has(e.id)) { e.x = ax + 28; g.removeEnt(e); } run(10);
  const back = g.ents.has(s.id) ? Math.hypot(s.x - start[0], s.y - start[1]) : -1;
  console.log(label, 'max distance from spot', maxD.toFixed(1), 'end distance', back.toFixed(1), 'state', s.st);
  g.removeEnt && g.ents.has(s.id) && g.removeEnt(s); g.ents.has(e.id) && g.removeEnt(e);
};
fight(0, 'aggressive');
fight(1, 'defensive ');
fight(2, 'passive   ');
const s = g.createUnit(a, 'archer', ax + 3, ay + 3); a.tech.push('range', 'atk1'); a.mods = g.modsOf(a);
console.log('inspect archer', JSON.stringify(g.inspect(s.id)));
const tc = [...g.ents.values()].find(e => e.k === 'b' && e.owner === a.id);
console.log('inspect tc', JSON.stringify(g.inspect(tc.id)));
