import { Game } from '../server/game.js';
import { PASSABLE } from '../server/map.js';
import { W } from '../server/map.js';
const g = new Game();
const a = g.addPlayer('A', 'ta'), b = g.addPlayer('B', 'tb');
g.spawnPlayer(a); g.spawnPlayer(b); a.protUntil = b.protUntil = 0;
const run = (s) => { for (let t = 0; t < s; t += 0.1) { g.tick(0.1); g.tickN = (g.tickN || 0) + 1; if (g.tickN % 5 === 0) g.updateVision(new Set([a.id, b.id])); } };
let ax = 0, ay = 0;
outer: for (let y = 40; y < 400; y += 3) for (let x = 200; x < 840; x += 3) {
  let ok = true; for (let dy = 4; dy < 11 && ok; dy++) for (let dx = 0; dx < 28; dx++) if (!PASSABLE[g.tiles[(y + dy) * W + x + dx]]) { ok = false; break; }
  if (ok) { let near = false; for (const e of g.ents.values()) if (Math.abs(e.x - x - 14) < 25 && Math.abs(e.y - y - 7) < 25) { near = true; break; } if (!near) { ax = x; ay = y; break outer; } }
}
console.log('arena', ax, ay);
// --- fog: B's soldier far from A's units is invisible to A, then visible when A's scout rides close
const enemy = g.createUnit(b, 'swordsman', ax + 25.5, ay + 7.5); enemy.stance = 2;
const scout = g.createUnit(a, 'scout', ax + 1.5, ay + 7.5);
run(0.6);
const seen = () => g.encodeView(a, [ax - 5, ay - 5, ax + 35, ay + 20]).some(r => r[0] === enemy.id);
console.log('fog: enemy visible before scouting?', seen());
g.cmdRightClick(a, [scout.id], ax + 14, ay + 7.5); run(6);
console.log('fog: enemy visible after scout rides near?', seen(), 'scout at', scout.x.toFixed(1), 'explored tiles', a.explored.reduce((s2, v) => s2 + v, 0));
// scout cannot attack
g.cmdRightClick(a, [scout.id], 0, 0, enemy.id); run(1); console.log('scout state after attack order (2 = move):', scout.st, 'enemy hp', enemy.hp);
// --- rock tower
const tw = g.createBuilding(a, 'tower', ax + 12, ay + 1, true);
a.res = { f: 9999, w: 9999, g: 9999, s: 9999 };
console.log('rock upgrade:', JSON.stringify(g.cmdRockUpgrade(a, tw.id)), 'again:', JSON.stringify(g.cmdRockUpgrade(a, tw.id)));
run(46); console.log('tower rock after 46s:', tw.rock);
const victim = g.createUnit(b, 'khevsur', ax + 12.5, ay + 2.6); victim.stance = 2; const own = g.createUnit(a, 'villager', ax + 12.6, ay + 2.8);
const h0 = victim.hp, o0 = own.hp; run(3);
console.log('rock: enemy hp', h0, '->', victim.hp.toFixed(0), ' own villager under tower', o0, '->', g.ents.has(own.id) ? own.hp.toFixed(0) : 'dead');
g.removeEnt(victim); if (g.ents.has(own.id)) g.removeEnt(own); g.removeEnt(tw);
// --- spikes: melee attacker hitting a spiked wall loses hp; slowed next to it
const wl = g.createBuilding(a, 'wall', ax + 5, ay + 10, true);
a.tech.push('spikes'); a.mods = g.modsOf(a);
const sw = g.createUnit(b, 'swordsman', ax + 5.5, ay + 11.6); sw.hp = 500;
g.setAttack(sw, wl); run(6);
console.log('spikes: attacker hp 500 ->', sw.hp.toFixed(0), ' slowed flag', sw.slow);
g.removeEnt(sw);
// --- formation: 6 swordsmen + 4 archers in line moving east
const army = []; for (let k = 0; k < 6; k++) army.push(g.createUnit(a, 'swordsman', ax + 2 + k * 0.6, ay + 4)); for (let k = 0; k < 4; k++) army.push(g.createUnit(a, 'archer', ax + 2 + k * 0.6, ay + 5));
army.push(g.createUnit(a, 'horseman', ax + 3, ay + 6));
g.cmdRightClick(a, army.map(u => u.id), ax + 20, ay + 5, 0, 1); run(1);
console.log('formation speeds', [...new Set(army.map(u => u.fspd.toFixed(2)))].join(','));
run(20);
const sx = army.filter(u => u.type === 'swordsman').map(u => u.x), arx = army.filter(u => u.type === 'archer').map(u => u.x);
console.log('line: swordsmen avg x', (sx.reduce((p, q) => p + q) / sx.length).toFixed(1), ' archers avg x', (arx.reduce((p, q) => p + q) / arx.length).toFixed(1), '(swordsmen should be in front = larger x)');
// --- reveal reward
const r = g.grantReveal(a); g.updateVision(new Set([a.id]));
console.log('reveal target', r && r.name, 'areas', (a._rv || []).length);
// --- longbow
a.tech.push('longbow1', 'longbow2'); a.mods = g.modsOf(a);
console.log('archer stats', JSON.stringify(g.inspect(army.find(u => u.type === 'archer').id).rng), 'sight', g.inspect(army.find(u => u.type === 'archer').id).sight);
// save/load keeps explored
const ex = a.explored.reduce((s2, v) => s2 + v, 0); const g2 = new Game(); g2.load(JSON.parse(JSON.stringify(g.serialize())));
console.log('explored saved', ex, '->', g2.players.get(a.id).explored.reduce((s2, v) => s2 + v, 0));
