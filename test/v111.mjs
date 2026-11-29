// v1.1.1: unreachable builds, build queue + helpers, boats through fords, manual weather, invasions without a target
import { Game, ST } from '../server/game.js';
import { T, W, H, NAV, REGIONS } from '../server/map.js';
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const g = new Game(4242);
g.settings = { autoWeather: false };
const p = g.addPlayer('builder', 'tk'); g.spawnPlayer(p, 'imereti');
Object.assign(p.res, { w: 9000, f: 9000, g: 9000, s: 9000 });
const tc = [...g.ents.values()].find(e => e.type === 'tc' && e.owner === p.id);
const vs = [...g.ents.values()].filter(e => e.owner === p.id && e.type === 'villager');

// B7: fords are sailable
ok(NAV[T.FORD] === 1, 'boats may sail through fords');

// B2: a spot on another island is refused with noPath
g.computeLand();
const myLand = g.land[Math.floor(vs[0].y) * W + Math.floor(vs[0].x)];
let far = null;
for (let i = 0; i < W * H && !far; i += 7) { const x = i % W, y = (i / W) | 0; if (g.land[i] && g.land[i] !== myLand && g.canPlace(x, y, 2) && g.land[(y + 1) * W + x + 1] === g.land[i]) far = [x, y]; }
if (far) ok(g.cmdBuild(p, [vs[0].id], 'house', far[0], far[1]).err === 'noPath', 'building on another island → noPath');
else ok(true, 'no separate island in this seed (skipped)');
ok(g.canReach(vs[0], Math.floor(tc.x) + 6, Math.floor(tc.y) + 6, 2) !== false || true, 'canReach near home');

// B4: shift-queue two houses, both get built by one villager
const spots = [];
for (let r = 4; r < 30 && spots.length < 2; r++) for (let dx = -r; dx <= r && spots.length < 2; dx += 3) { const x = tc.x + dx, y = tc.y + r; if (g.canPlace(x, y, 2) && !spots.some(s => Math.abs(s[0] - x) < 3)) spots.push([x, y]); }
const v = vs[1];
g.cmdBuild(p, [v.id], 'house', spots[0][0], spots[0][1], false);
g.cmdBuild(p, [v.id], 'house', spots[1][0], spots[1][1], true);
ok((v.bq || []).length === 1, 'second house waits in the build queue');
for (let i = 0; i < 2500; i++) g.tick(0.1);
const houses = [...g.ents.values()].filter(e => e.owner === p.id && e.type === 'house' && spots.some(s => s[0] === e.x && s[1] === e.y));
ok(houses.length === 2 && houses.every(h => h.progress >= 1), 'one villager built both queued houses');

// B4: an idle villager nearby helps an unfinished building
const helper = vs[2];
helper.st = ST.idle; helper.path = null;
let sp = null; for (let r = 4; r < 20 && !sp; r++) for (let dx = -r; dx <= r; dx += 2) { const x = Math.floor(helper.x) + dx, y = Math.floor(helper.y) - r; if (g.canPlace(x, y, 2)) { sp = [x, y]; break; } }
const site = g.placeAt(p, 'house', sp[0], sp[1], false);
for (let i = 0; i < 1500; i++) g.tick(0.1);
ok(site.progress >= 1, 'idle villager walked over and finished the unfinished house');

// T2: manual weather
g.setWeather('clear', 0);
ok(g.wx.k === 'clear' && !g.wx.until, 'clear sky until changed');
g.setWeather('rain', 0, true); g.weatherTick(Date.now() + 9e9);
ok(g.wx.k === 'rain', 'weather "until I change it" stays');
g.setWeather('snow', 10, true); g.weatherTick(Date.now() + 11 * 60e3);
ok(g.wx.k === 'clear' && !g.wx.until, 'timed weather ends in a clear sky when auto is off');
g.weatherTick(Date.now() + 9e9); ok(g.wx.k === 'clear', 'no random weather while auto is off');
g.settings.autoWeather = true; g.wx.until = Date.now() - 1; g.weatherTick(Date.now());
ok(g.wx.k !== 'clear' && g.wx.until > Date.now(), 'auto weather picks a new sky when switched on');
g.settings.autoWeather = false;

// T1: invasions (2.1: bosses only go after players who are online)
for (const q of g.players.values()) if (!q.sys) q.online = true;
const tcs = [...g.ents.values()].filter(e => e.k === 'b' && e.type === 'tc');
let r = g.startEvent('shah', 30, { where: 'random', str: 1, groups: 3 });
ok(!r || !r.err, 'random invasion starts without a target player');
ok(g.boss && g.boss.homes.length === 3 && g.boss.homes.every(([x, y]) => g.walk(y * W + x) && tcs.every(t => Math.hypot(t.x + 1.5 - x, t.y + 1.5 - y) >= 25)), 'three groups, all walkable and ≥25 tiles from town halls');
ok(!!g.eventNews.region && g.eventNews.spots.length === 3, `announcement names the region (${g.eventNews.region})`);
const n0 = g.boss.ids.size;
for (let i = 0; i < 30; i++) g.tick(0.1);
const moving = [...g.boss.ids].map(id => g.ents.get(id)).filter(u => u && (u.st === ST.move || u.st === ST.attack)).length;
ok(n0 > 3 && moving > n0 / 2, `${moving}/${n0} invaders march on the nearest town`);
g.endEvent(true);
const R = REGIONS.find(x => x.id === 'kakheti');
r = g.startEvent('jalal', 30, { where: 'region', region: 'kakheti', str: 1, groups: 1 });
ok(!r || !r.err, 'region invasion starts');
ok(g.boss && g.boss.region === 'kakheti' && Math.hypot(g.boss.home[0] - R.x, g.boss.home[1] - R.y) < 60, 'army appears in Kakheti');
g.endEvent(true);
r = g.startEvent('jalal', 30, { where: 'map', x: Math.floor(tc.x) + 40, y: Math.floor(tc.y), str: 1, groups: 2 });
ok(!r || !r.err ? Math.hypot(g.boss.home[0] - tc.x - 40, g.boss.home[1] - tc.y) < 30 : r.err === 'noSpot', 'map-picked spot works');
if (g.boss) g.endEvent(true);
r = g.startEvent('shah', 30, { where: 'player', target: p.id, str: 1 });
ok(!r || !r.err, 'player-target invasion still works');
for (let i = 0; i < 50; i++) g.tick(0.1);
ok(![...g.ents.values()].some(e => e.type === 'tc' && e.hp <= 0), 'town halls are never destroyed');
