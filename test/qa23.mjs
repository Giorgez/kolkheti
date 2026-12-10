// 2.3 full sweep: every building, unit, research, shop item and box type, then a long mixed simulation.
// Looks for crashes, NaN resources, stuck queues and anything that is offered but can't be used.
import { Game, ST } from '../server/game.js';
import { BUILDINGS, UNITS, TECHS, BUILD_MENU, MARKET_BUILDS, DECOS, BAL, xpForLevel, MILITARY_TYPES } from '../server/defs.js';
import { W, H, T } from '../server/map.js';
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const g = new Game(777); g.worldId = 'geo1';
const A = g.addPlayer('QA', 'qa'); g.spawnPlayer(A, 'imereti'); A.online = true; A.protUntil = 0;
const B = g.addPlayer('QB', 'qb'); g.spawnPlayer(B, 'kakheti'); B.online = true; B.protUntil = 0;
const fill = (p) => Object.assign(p.res, { f: 1e6, w: 1e6, g: 1e6, s: 1e6 });
fill(A); fill(B); A.coins = 1e6; A.xp = xpForLevel(10); A.lvl = 10;
const tc = g.townHall(A); const errs = [];
const seenBad = new Set();
const run = (sec) => { for (let i = 0; i < sec * 10; i++) { try { g.tick(0.1); } catch (e) { errs.push(String(e.stack).slice(0, 300)); } if (process.env.QA_DEBUG && i % 10 === 0) for (const e of g.ents.values()) if (!Number.isFinite(e.hp) && !seenBad.has(e.id)) { seenBad.add(e.id); console.log('BAD HP', e.k, e.type, e.hp, e.progress, e.owner, JSON.stringify([...g.ents.values()].filter(u => u.k === 'u' && u.st === ST.heal).map(u => [u.type, u.target === e.id]))); } } };
const free = (cx, cy, size, r0 = 3, okf = () => true) => { for (let r = r0; r < 90; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = cx + dx, y = cy + dy; if (Math.max(Math.abs(dx), Math.abs(dy)) === r && g.canPlace(x, y, size) && okf(x, y)) return [x, y]; } return null; };
const finite = (p) => Object.values(p.res).every(Number.isFinite);

// market first (decorations and market items need it), palace for teams
for (const t of ['market', 'palace']) { const s = free(tc.x, tc.y, BUILDINGS[t].size, 6); const b = g.placeAt(A, t, s[0], s[1], true); b.progress = 1; b.hp = BUILDINGS[t].hp; g.onBuilt(b); }
// 1. every building in the menus
const vills = []; for (let i = 0; i < 12; i++) vills.push(g.createUnit(A, 'villager', tc.x + 4 + (i % 4), tc.y + 4 + (i >> 2)));
const types = [...new Set([...BUILD_MENU, ...MARKET_BUILDS, ...DECOS.filter(d => !BUILDINGS[d].premium)])];
const refused = {};
for (const t of types) {
  const d = BUILDINGS[t]; fill(A);
  let s = d.coast ? (() => { for (let y = 2; y < H - 5; y++) for (let x = 2; x < W - 5; x++) if (g.canPlace(x, y, d.size) && g.coastOK(x, y, d.size)) return [x, y]; })()
    : d.shore || d.onWater ? null : free(tc.x, tc.y, d.size, 5, (x, y) => !d.mine || g.rocky(x, y, d.size));
  if (!s) { refused[t] = 'no spot (needs water/rock)'; continue; }
  let r; try { r = d.line || d.wall ? g.cmdBuildLine(A, vills.map(v => v.id), t, [[s[0], s[1]]]) : g.cmdBuild(A, vills.map(v => v.id), t, s[0], s[1]); } catch (e) { errs.push(t + ': ' + e.message); continue; }
  if (!r || r.err) refused[t] = r ? r.err : 'no answer';
}
run(60);
const expected = (t, e) => ['port', 'bridge', 'mine'].includes(t) && e.startsWith('no spot') || (t === 'palace' && e === 'onlyOne') || e === 'decoLimit' || (t === 'lighthouse' && e === 'noPath'); // (the first coast found may be another island) // real limits, not bugs
ok(Object.entries(refused).filter(([t, e]) => !expected(t, e)).length === 0, 'every building can be placed: ' + (Object.entries(refused).map(([t, e]) => `${t}=${e}`).join(', ') || 'all'));
for (const b of g.ents.values()) if (b.k === 'b' && b.owner === A.id && b.progress < 1) { b.progress = 1; b.hp = BUILDINGS[b.type].hp; g.onBuilt(b); }
// 2. every unit each building trains, every research
let trained = 0, researched = 0;
for (const b of [...g.ents.values()].filter(e => e.k === 'b' && e.owner === A.id && e.progress >= 1)) {
  const d = BUILDINGS[b.type];
  for (const u of d.trains || []) { fill(A); A.popCap = 9999; const r = g.cmdTrain(A, b.id, u, 1); if (r && r.err && !['needShore', 'unitMax', 'heroWait'].includes(r.err)) errs.push(`train ${u} at ${b.type}: ${r.err}`); else trained++; }
}
for (let round = 0; round < 6; round++) { // researches in rounds: queues hold 5, some need an earlier one
  for (const b of [...g.ents.values()].filter(e => e.k === 'b' && e.owner === A.id && e.progress >= 1)) for (const t of BUILDINGS[b.type].researches || []) {
    if (A.tech.includes(t) || (A.researching || []).includes(t)) continue; fill(A);
    const r = g.cmdResearch(A, b.id, t); if (r && r.err && !['needTech', 'done', 'queueFull', 'busy'].includes(r.err)) errs.push(`research ${t}: ${r.err}`); else if (!r || !r.err) researched++;
  }
  run(round === 0 ? 400 : 330);
}
const ownTypes = new Set([...g.ents.values()].filter(e => e.k === 'u' && e.owner === A.id).map(e => e.type));
const allTrain = new Set(Object.values(BUILDINGS).flatMap(d => d.trains || [])), missing = [...allTrain].filter(u => !ownTypes.has(u) && !UNITS[u].naval);
ok(missing.length === 0, `every land unit was trained (${trained} orders) ${missing.join(',')}`);
const notDone = Object.keys(TECHS).filter(t => !A.tech.includes(t) && Object.values(BUILDINGS).some(d => (d.researches || []).includes(t)));
ok(notDone.length === 0, `every research at a building finished: ${A.tech.length} (${notDone.join(',') || 'all'})`);
// 3. shop and boxes
let bought = 0; for (const [id, it] of Object.entries(g.shop ? g.shop.all : {})) { if (!it.on || it.k === 'rename' || it.k === 'annmsg') continue; try { const r = g.cmdBuy(A, id, it.k === 'townname' ? 'ქალაქი' : '', false); if (!r || !r.err) bought++; } catch (e) { errs.push('buy ' + id + ': ' + e.message); } }
ok(bought > 10, `shop items bought: ${bought}`);
let opened = 0; for (const t of Object.keys(g.loot.types)) { for (let k = 0; k < 15; k++) { g.giveBox(A, t, 'qa'); const i = A.boxes.length - 1; try { const r = g.cmdBoxOpen(A, i); if (r && r.pick) g.cmdBoxPick ? g.cmdBoxPick(A, 0) : null; opened++; } catch (e) { errs.push('box ' + t + ': ' + e.message); } } }
ok(opened >= 30, `boxes opened: ${opened}`);
ok(!JSON.stringify(A).includes('shards'), 'no shards anywhere on the player');
// 4. a long fight: A's army against B's town, the dragon, the lighthouse; everything keeps running
for (const u of g.ents.values()) if (u.k === 'u' && u.owner === A.id && MILITARY_TYPES.includes(u.type)) g.setAttack(u, g.townHall(B));
const nest = [...g.ents.values()].find(e => e.type === 'dragonnest' && e.owner === A.id); if (nest) { g.cmdDragon(A, nest.id, 'fly'); const d = g.ents.get(nest.fly); if (d) g.setAttack(d, g.townHall(B)); }
run(600);
ok(finite(A) && finite(B), 'resources stay valid numbers through a long fight');
ok(errs.length === 0, 'no errors: ' + errs.slice(0, 6).join(' | '));
const json = JSON.stringify(g.serialize()); const g2 = new Game(1); g2.load(JSON.parse(json)); g2.worldId = 'geo1';
ok(g2.ents.size > 50 && [...g2.players.values()].some(p => p.name === 'QA' && p.xp === A.xp), `save and load keep the world and XP (${g2.ents.size} entities)`);
