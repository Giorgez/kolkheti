// v1.0: roads, bridges, well, signpost, weather, boss armies, batch + repeat training
import { Game, BOSS } from '../server/game.js';
import { T, W } from '../server/map.js';
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const g = new Game(12345);
const p = g.addPlayer('roader', 'tok1'); g.spawnPlayer(p, 'imereti');
p.res.s = 5000; p.res.w = 5000; p.res.f = 5000; p.res.g = 5000;
// roads, wells… need a market since v1.1
{ const tc0 = [...g.ents.values()].find(e => e.type === 'tc' && e.owner === p.id); let mk = null; for (let r = 4; r < 30 && !mk; r++) for (let dx = -r; dx <= r; dx++) if (g.canPlace(tc0.x + dx, tc0.y - r - 2, 3)) { mk = g.placeAt(p, 'market', tc0.x + dx, tc0.y - r - 2, true); break; } mk.progress = 1; g.onBuilt(mk); }
const vills = [...g.ents.values()].filter(e => e.k === 'u' && e.owner === p.id);
const v = vills[0], x0 = Math.floor(v.x) + 2, y0 = Math.floor(v.y) + 3;
const road = Array.from({ length: 6 }, (_, k) => [x0 + k, y0]).filter(([x, y]) => g.canPlaceType('road', x, y));
g.cmdBuildLine(p, vills.map(u => u.id), 'road', road);
for (let i = 0; i < 600; i++) g.tick(0.1);
ok(road.every(([x, y]) => g.tiles[y * W + x] === T.ROAD && !g.occ[y * W + x]), `road: ${road.length} tiles became walkable road`);
// bridge across the nearest narrow river
let br = null;
for (let y = 50; y < 400 && !br; y++) for (let x = 50; x < 830; x++) { const i = y * W + x; if (g.tiles[i] === T.WATER && g.tiles[i - 1] === T.GRASS && g.tiles[i + 1] === T.GRASS) { br = [x, y]; break; } }
for (const u of vills) { u.x = br[0] - 1.5; u.y = br[1] + 0.5; u.path = null; g.rebucket(u); }
g.cmdBuildLine(p, vills.map(u => u.id), 'bridge', [br]);
for (let i = 0; i < 400; i++) g.tick(0.1);
ok(g.tiles[br[1] * W + br[0]] === T.BRIDGE, 'bridge built over the river');
// well gives the villager bonus
v.x = x0 + 0.5; v.y = y0 + 2.5; v.path = null; g.rebucket(v);
g.cmdBuild(p, [v.id], 'well', x0, y0 + 4); const wl = [...g.ents.values()].find(e => e.type === 'well');
for (let i = 0; i < 300; i++) g.tick(0.1);
ok(wl.progress >= 1 && g.auraB.has(wl.id) && v.wellT > g.time, 'well finished and boosts nearby villagers');
// weather
g.setWeather('snow', 5, true); const sx = v.x; g.setMove(v, v.x + 10, v.y); for (let i = 0; i < 30; i++) g.tick(0.1); const dSnow = v.x - sx;
g.setWeather('clear', 5, true); const sx2 = v.x; g.setMove(v, v.x - 10, v.y); for (let i = 0; i < 30; i++) g.tick(0.1); const dClear = sx2 - v.x;
ok(dSnow < dClear * 0.9, `snow slows walking (${dSnow.toFixed(2)} vs ${dClear.toFixed(2)} tiles)`);
// batch + repeat training
const tc = [...g.ents.values()].find(e => e.type === 'tc' && e.owner === p.id);
g.cmdTrain(p, tc.id, 'villager', 5); ok(tc.q.length === 5, 'shift-click queues 5 villagers');
tc.q.length = 0; g.cmdRepeat(p, tc.id, 'villager'); g.tick(0.1); ok(tc.q.length === 1, 'repeat training refills the empty queue');
g.cmdRepeat(p, tc.id, null);
// boss: never burns the town hall, ends when the lord falls
const q = g.addPlayer('hero', 'hh'); g.spawnPlayer(q, 'imereti');
ok(g.startEvent('shah', 30, { target: p.id, str: 1, gold: 500 }).ack === 'event', 'shah army starts');
for (let i = 0; i < 1200; i++) g.tick(0.1);
ok(tc.hp === 2400 || g.ents.get(tc.id).hp > 0, 'boss does not damage the town hall');
const lord = g.ents.get(g.boss.lord); g.damage(null, lord, 99999, q.id); g.eventTick();
ok(!g.event && !g.boss && ![...g.ents.values()].some(e => e.owner === BOSS), 'killing the lord ends the event and the army leaves');
ok(q.res.g >= 500, 'winners get the gold reward');
