// v1.1: island map, port + boats, transport, coins, gift-box decorations, suggestions, attack-move, market build page
import { Game, ST } from '../server/game.js';
import { T, W, H, MAP_VERSION } from '../server/map.js';
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const g = new Game(4242);
let edge = 0; for (let x = 0; x < W; x++) edge += (g.tiles[x] !== T.SEA) + (g.tiles[(H - 1) * W + x] !== T.SEA); for (let y = 0; y < H; y++) edge += (g.tiles[y * W] !== T.SEA) + (g.tiles[y * W + W - 1] !== T.SEA);
ok(MAP_VERSION === 3 && edge === 0, `island map ${W}x${H}, sea all around`);
let fish = 0; for (const t of g.tiles) if (t === T.FISH) fish++; ok(fish > 150, `${fish} fish tiles`);
const p = g.addPlayer('sailor', 'tk'); g.spawnPlayer(p, 'adjara');
Object.assign(p.res, { w: 9000, f: 9000, g: 9000, s: 9000 });
const tc = [...g.ents.values()].find(e => e.type === 'tc' && e.owner === p.id);
let hn = 0; for (let r = 3; r < 30 && hn < 5; r++) for (let dx = -r; dx <= r && hn < 5; dx += 2) { const x = tc.x + dx, y = tc.y - r; if (g.canPlace(x, y, 2)) { const h = g.placeAt(p, 'house', x, y, true); h.progress = 1; h.hp = 600; g.onBuilt(h); hn++; } }
let spot = null;
for (let r = 3; r < 70 && !spot; r++) for (let dy = -r; dy <= r && !spot; dy++) for (let dx = -r; dx <= r; dx++) { const x = tc.x + dx, y = tc.y + dy; if (g.canPlaceType('port', x, y) && [[-1, 1], [3, 1], [1, -1], [1, 3]].some(([a, b]) => g.tiles[(y + b) * W + x + a] === T.SEA)) { spot = [x, y]; break; } }
ok(!!spot && !g.canPlaceType('port', tc.x + 5, tc.y), 'port only on the shore');
const port = g.placeAt(p, 'port', spot[0], spot[1], true); port.progress = 1; port.hp = 1600; g.onBuilt(port);
for (const t of ['fishboat', 'transport', 'warboat']) g.cmdTrain(p, port.id, t);
for (let i = 0; i < 800; i++) g.tick(0.1);
const boats = [...g.ents.values()].filter(e => e.owner === p.id && e.k === 'u' && ['fishboat', 'transport', 'warboat'].includes(e.type));
ok(boats.length === 3 && boats.every(b => [T.SEA, T.WATER, T.FISH].includes(g.tiles[Math.floor(b.y) * W + Math.floor(b.x)])), 'port trains boats onto the water');
const fb = boats.find(b => b.type === 'fishboat'), f0 = p.res.f, fsh = g.nearestRes(fb.x, fb.y, 40, 'f', null, true);
g.cmdRightClick(p, [fb.id], fsh[0] + 0.5, fsh[1] + 0.5, 0);
for (let i = 0; i < 3000; i++) g.tick(0.1);
ok(p.res.f - f0 > 50, `fishing boat brought ${p.res.f - f0} food to the port`);
const tr = boats.find(b => b.type === 'transport'), vs = [...g.ents.values()].filter(e => e.owner === p.id && e.type === 'villager').slice(0, 3);
g.cmdRightClick(p, vs.map(v => v.id), tr.x, tr.y, tr.id);
for (let i = 0; i < 1500; i++) g.tick(0.1);
ok((tr.cargo || []).length === 3, 'three villagers boarded the transport');
let land = null; for (let r = 20; r < 60 && !land; r += 2) for (let k = 0; k < 24 && !land; k++) { const a = k / 24 * 6.28, x = Math.floor(tr.x + Math.cos(a) * r), y = Math.floor(tr.y + Math.sin(a) * r); if (x > 1 && y > 1 && x < W - 2 && y < H - 2 && g.walk(y * W + x) && g.nearestSail(x, y, 2)) land = [x, y]; }
g.cmdRightClick(p, [tr.id], land[0] + 0.5, land[1] + 0.5, 0);
for (let i = 0; i < 1500; i++) g.tick(0.1);
ok(!(tr.cargo || []).length && vs.every(v => g.ents.has(v.id)), 'transport sailed and put them ashore');
// coins
ok(g.cmdBuy(p, 'skin_svan').err === 'noCoins', 'cannot buy a skin without coins');
g.cmdShopReq(p, 'c50'); g.grantItem(p, 'c50'); ok(p.coins === 50 && g.cmdBuy(p, 'ban_borjgali').ack === 'bought' && p.coins === 10, 'coin pack 50 → banner for 40, 10 left');
p.boxPending = [{ k: 'deco', n: 1, d: 'd_roses' }, { k: 'coins', n: 2 }, { k: 'res', res: { f: 1 } }]; g.cmdBoxPick(p, 0);
ok(p.decoTokens && p.decoTokens.d_roses === 1, 'gift box gave a free decoration');
// market build page
{ const v2 = [...g.ents.values()].find(e => e.owner === p.id && e.type === 'villager'); ok(g.cmdBuild(p, [v2.id], 'well', Math.floor(v2.x) + 2, Math.floor(v2.y) + 2).err === 'needMarket', 'well needs a market'); }
// suggestions
ok(g.cmdSuggest(p, 'idea', 'მეტი ნავის სახეობა დაამატეთ').ack === 'sugg', 'suggestion sent');
const fan = g.addPlayer('fan', 'u'); g.spawnPlayer(fan, 'kakheti');
ok(g.suggFor(fan).pub.length === 0, 'new ideas are not public yet');
const boxes0 = (p.bonusBoxes || 0) + (p.boxes || []).length; g.suggSet(1, 'planned'); g.cmdLike(fan, 1);
ok(g.suggFor(fan).pub[0].likes === 1 && (p.bonusBoxes || 0) + (p.boxes || []).length === boxes0 + 1, 'approved idea is public, liked, author got a gift box');
// attack-move
const sw = g.createUnit(p, 'swordsman', tc.x + 4, tc.y + 4);
g.cmdAttackMove(p, [sw.id], tc.x + 12, tc.y + 4);
ok(sw.st === ST.move && !!sw.amove, 'attack-move order');
// wipe coins
p.res.g = 99999; const c0 = p.coins || 0; g.wipe(); ok((p.coins || 0) - c0 === 50, 'weekly #1 gets 50 coins');
