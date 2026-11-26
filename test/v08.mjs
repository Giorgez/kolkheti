import { Game } from '../server/game.js';
import { T, PASSABLE } from '../server/map.js';
import { W } from '../server/map.js';
const g = new Game();
const a = g.addPlayer('A', 'ta'), b = g.addPlayer('B', 'tb');
g.spawnPlayer(a); g.spawnPlayer(b); a.protUntil = b.protUntil = 0;
a.res = { f: 9999, w: 9999, g: 9999, s: 9999 };
const run = (s) => { for (let t = 0; t < s; t += 0.1) g.tick(0.1); };
const tc = [...g.ents.values()].find(e => e.k === 'b' && e.owner === a.id);
const vills = [...g.ents.values()].filter(e => e.k === 'u' && e.owner === a.id);
// --- truce table
let spot = null; for (let d = 4; d < 12 && !spot; d++) for (const [x, y] of [[tc.x + d, tc.y], [tc.x, tc.y + d], [tc.x - d, tc.y]]) if (g.canPlace(x, y, 1)) { spot = [x, y]; break; }
const tb = g.createBuilding(a, 'table', spot[0], spot[1], true);
console.log('truce:', JSON.stringify(g.cmdTruce(a, tb.id)), 'protected?', g.isProt(a.id), 'min left', Math.round(g.protLeft(a) / 60000), 'gold', a.res.g);
console.log('extend:', JSON.stringify(g.cmdTruce(a, tb.id)), 'min left', Math.round(g.protLeft(a) / 60000));
// attack B -> truce breaks
const sw = g.createUnit(a, 'swordsman', tc.x - 2, tc.y - 2); const bv = [...g.ents.values()].find(e => e.k === 'u' && e.owner === b.id);
g.damage(sw, bv, 1, a.id);
console.log('after attacking B: protected?', g.isProt(a.id), 'notify', JSON.stringify(a.notify));
console.log('buy right after a fight:', JSON.stringify(g.cmdTruce(a, tb.id)));
// --- mine: needs rocky ground
let rock = null, bad = null;
for (let y = 5; y < 430; y++) for (let x = 5; x < 870; x++) if (g.canPlace(x, y, 2)) { if (g.rocky(x, y, 2)) { if (!rock) rock = [x, y]; } else if (!bad) bad = [x, y]; }
const near = (p) => { const u = vills[0]; u.x = p[0] + 0.5; u.y = p[1] + 3.5; };
near(bad); console.log('mine on plain grass:', JSON.stringify(g.cmdBuild(a, [vills[0].id], 'mine', bad[0], bad[1])));
near(rock); console.log('mine by the rocks:', JSON.stringify(g.cmdBuild(a, [vills[0].id], 'mine', rock[0], rock[1])));
const mine = [...g.ents.values()].find(e => e.type === 'mine'); mine.progress = 1; mine.hp = 700;
const workers = []; for (let k = 0; k < 6; k++) workers.push(g.createUnit(a, 'villager', rock[0] + 0.5 + k * 0.3, rock[1] + 2.6));
const r = workers.map(u => g.cmdRightClick(a, [u.id], 0, 0, mine.id));
console.log('workers on mine:', workers.filter(u => u.task && u.task.mine).length, '(6th refused:', JSON.stringify(a.notify), ')');
const g0 = a.res.g, s0 = a.res.s; run(30);
console.log('mine 30 s, 5 workers: gold +' + (a.res.g - g0).toFixed(0), 'stone +' + (a.res.s - s0).toFixed(0), '(expect about 15 / 30)');
// --- decorations
console.log('deco without market:', JSON.stringify(g.cmdBuild(a, [], 'd_tamar', tc.x + 5, tc.y + 5)));
let ms = null; for (let d = 4; d < 14 && !ms; d++) for (const [x, y] of [[tc.x - d, tc.y + 3], [tc.x + 3, tc.y - d], [tc.x + d, tc.y + 4]]) if (g.canPlace(x, y, 3)) { ms = [x, y]; break; }
g.createBuilding(a, 'market', ms[0], ms[1], true);
let placed = 0, last;
for (let y = tc.y - 8; y < tc.y + 10; y++) for (let x = tc.x - 8; x < tc.x + 10; x++) { if (placed >= 16) break; last = g.cmdBuild(a, [], 'd_bonfire', x, y); if (last && last.ack) placed++; }
console.log('decorations placed', placed, 'last answer', JSON.stringify(last), 'nb', a.nb, 'nd', a.nd);
