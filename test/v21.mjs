// 2.1 game rules: taming + ფერმა, no food from hunting, farm/marani workers, bandit camps, Tbilisi capture,
// bosses leave offline players alone, decoration gifts, directed trade offers
import { Game, ST, CAPITAL, BOSS, NATURE } from '../server/game.js';
import { BUILDINGS, RULES, BUILD_MENU } from '../server/defs.js';
import { T, W, H } from '../server/map.js';
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const g = new Game(2121); g.worldId = 'geo1';
const A = g.addPlayer('ფერმერი', 'ta'); g.spawnPlayer(A, 'imereti');
const B = g.addPlayer('მეზობელი', 'tb'); g.spawnPlayer(B, 'kakheti');
for (const p of [A, B]) { Object.assign(p.res, { w: 99999, f: 99999, g: 99999, s: 99999 }); p.protUntil = 0; p.online = true; }
const tcA = g.townHall(A);
const run = (sec) => { for (let i = 0; i < sec * 10; i++) g.tick(0.1); };
const free = (cx, cy, size = 1, r0 = 3) => { for (let r = r0; r < 40; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = cx + dx, y = cy + dy; if (Math.max(Math.abs(dx), Math.abs(dy)) === r && g.canPlace(x, y, size)) return [x, y]; } return null; };
const place = (p, type, x, y) => { const b = g.placeAt(p, type, x, y, true); b.progress = 1; b.hp = BUILDINGS[type].hp; g.onBuilt(b); return b; };
const vill = (p, near) => g.createUnit(p, 'villager', near.x + near.size + 0.5, near.y + 0.5);

ok(BUILD_MENU.includes('ranch') && BUILDINGS.ranch.researches.includes('taming') && BUILDINGS.farm.workers === 2 && BUILDINGS.marani.workers === 3, 'ფერმა is buildable; farm 2 and marani 3 workers');

// hunting gives no food
const NAT = g.players.get(NATURE); g.createUnit(NAT, 'deer', tcA.x + 7, tcA.y + 7); g.createUnit(NAT, 'boar', tcA.x - 5, tcA.y + 8);
const hunter = vill(A, tcA); const deer = [...g.ents.values()].filter(e => e.type === 'deer').sort((a, b) => Math.hypot(a.x - hunter.x, a.y - hunter.y) - Math.hypot(b.x - hunter.x, b.y - hunter.y))[0];
ok(!!deer, 'a deer to hunt'); if (deer) { const f0 = A.res.f; deer.hp = 1; g.damage(hunter, deer, 5, A.id); run(1); ok(A.res.f === f0 || A.res.f - f0 < 1, 'killing a deer gives no food'); }

// taming needs the research and a ფერმა
const ds = free(tcA.x, tcA.y, 3, 6); const ranch = place(A, 'ranch', ds[0], ds[1]);
const tamer = vill(A, ranch);
const wild = [...g.ents.values()].filter(e => e.k === 'u' && (e.type === 'deer' || e.type === 'boar') && !e.ledBy).sort((a, b) => Math.hypot(a.x - ranch.x, a.y - ranch.y) - Math.hypot(b.x - ranch.x, b.y - ranch.y))[0];
ok(!!wild, 'a wild animal exists to tame');
const r0 = g.cmdRightClick ? g.cmdRightClick(A, [tamer.id], wild.x, wild.y, wild.id) : null;
ok(!(A.tech || []).includes('taming') && (!r0 || r0.msg === 'needTaming' || r0.err === 'needTaming'), 'taming without the research is refused');
A.tech.push('taming');
wild.x = ranch.x + 6; wild.y = ranch.y + 1; g.rebucket(wild); wild.st = ST.idle; wild.path = null;
g.cmdRightClick(A, [tamer.id], wild.x, wild.y, wild.id);
let penned = false; for (let s = 0; s < 60 && !penned; s++) { run(1); penned = (ranch.pen || 0) > 0; }
ok(penned && !g.ents.has(wild.id), `the villager led the animal into the pen (${ranch.pen || 0})`);
{ const f0 = A.res.f; run(RULES.ranchEvery + 1); ok(A.res.f > f0, `penned animals give food (+${Math.round(A.res.f - f0)})`); }

// farm workers produce food directly
{ const fs = free(tcA.x, tcA.y, 3, 10); const farm = place(A, 'farm', fs[0], fs[1]); vill(A, farm); vill(A, farm);
  const r = g.cmdMineFill(A, farm.id); run(6); const f0 = A.res.f; run(RULES.mineEvery + 4);
  ok(r && !r.err && A.res.f > f0, `two farm workers produce food (+${Math.round(A.res.f - f0)})`); }

// bandit camps: six per public server, the tent gives an Upgrade box
g.campTick(Date.now());
const tents = [...g.ents.values()].filter(e => e.type === 'bcamp');
ok(tents.length === RULES.camps.n, `${tents.length} bandit camps on the server`);
const guards = [...g.ents.values()].filter(e => e.campG === tents[0].id).length;
ok(guards >= RULES.camps.guards[0] && guards <= RULES.camps.guards[1], `camp has ${guards} guards`);
ok([...g.ents.values()].some(e => e.type === 'palisade' && e.campWall === tents[0].id), 'camp has a palisade ring');
{ const boxes0 = (A.boxes || []).length; const k = g.createUnit(A, 'swordsman', tents[0].x - 1, tents[0].y); g.damage(k, tents[0], 1e6, A.id); run(1);
  ok(!g.ents.has(tents[0].id) && (A.boxes || []).length === boxes0 + 1 && A.boxes[A.boxes.length - 1].t === 'upgrade', 'breaking the tent gives one Upgrade box');
  ok(![...g.ents.values()].some(e => e.campWall === tents[0].id), 'the camp walls go with it');
  g.campTick(Date.now()); ok([...g.ents.values()].filter(e => e.type === 'bcamp').length === RULES.camps.n - 1, 'no instant respawn (20 minutes)');
  g.campTick(Date.now() + 21 * 60e3); ok([...g.ents.values()].filter(e => e.type === 'bcamp').length === RULES.camps.n, 'a new camp after 20 minutes'); }

// Tbilisi: capture makes it yours
if (!g.capital) g.setupCapital();
const pal = g.ents.get(g.capital.palace);
ok(pal && pal.owner === CAPITAL, 'Tbilisi palace belongs to the capital');
ok(g.hostile(CAPITAL, A.id) && g.hostile(A.id, CAPITAL), 'the capital garrison fights invaders');
{ const k = g.createUnit(A, 'swordsman', pal.x - 1, pal.y); g.damage(k, pal, 1e7, A.id); run(0.5);
  ok(g.capital.holder === A.id && g.ents.has(pal.id) && pal.hp > 0, 'destroying the palace captures it (it stays standing)');
  ok(!g.hostile(CAPITAL, A.id) && g.allies(CAPITAL, A.id), 'the garrison now sides with the holder');
  const h0 = pal.hp; run(5); ok(pal.hp > h0, 'the held city mends over time'); }

// bosses: never attack offline players
B.online = false;
ok(g.hostile(BOSS, B.id) === false && g.hostile(BOSS, A.id) === true, 'bosses leave offline players alone (but fight online ones)');
B.online = true;

// decoration gift
A.decoTokens = { d_cart: 1 };
ok(g.cmdGiftDeco(A, B.id, 'd_flag').err === 'noToken', 'cannot gift a token you do not have');
ok(g.cmdGiftDeco(A, B.id, 'd_cart').ack === 'gifted' && !A.decoTokens.d_cart && B.decoTokens.d_cart === 1, 'gift moves one decoration token');

// directed offer: only the target may accept
const C = g.addPlayer('მესამე', 'tc'); g.spawnPlayer(C, 'guria'); C.res.g = 9999; C.res.w = 9999;
for (const p of [A, B, C]) { const tc = g.townHall(p); const s1 = free(tc.x, tc.y, 3, 8); place(p, 'palace', s1[0], s1[1]); const s2 = free(tc.x, tc.y, 3, 8); place(p, 'market', s2[0], s2[1]); }
const ro = g.cmdOffer(A, { to: B.id, gr: 'w', gn: 100, wr: 'g', wn: 50 });
ok(ro && ro.ack === 'offer', 'directed offer placed (' + JSON.stringify(ro) + ')');
const off = g.offers[g.offers.length - 1];
ok(off && off.to === B.id && !g.marketView(C).offers.some(o => o.id === off.id) && g.marketView(B).offers.some(o => o.id === off.id), 'only the target sees it');
const g0 = C.res.g; g.cmdAcceptOffer(C, off.id); ok(g.offers.includes(off) && C.res.g === g0, 'someone else cannot take it');
g.cmdAcceptOffer(B, off.id); ok(!g.offers.includes(off), 'the target can');
