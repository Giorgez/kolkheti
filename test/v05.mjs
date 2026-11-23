// v0.5 feature tests: wildlife, hunting, auto-villagers, teams, market, boxes, TC limit, cards, decay
import { Game, NATURE } from '../server/game.js';
import { RULES } from '../server/defs.js';
const g = new Game();
const run = (s) => { for (let t = 0; t < s; t += 0.1) g.tick(0.1); };
const a = g.addPlayer('A', 'ta'), b = g.addPlayer('B', 'tb'), c = g.addPlayer('C', 'tc');
for (const p of [a, b, c]) { g.spawnPlayer(p); p.res = { f: 5000, w: 5000, g: 5000, s: 5000 }; }
const units = (p, type) => [...g.ents.values()].filter(e => e.k === 'u' && e.owner === p.id && (!type || e.type === type));
const tcOf = (p) => [...g.ents.values()].find(e => e.type === 'tc' && e.owner === p.id);
run(12);
const wild = {}; for (const e of g.ents.values()) if (e.owner < 0) wild[e.type] = (wild[e.type] || 0) + 1;
console.log('wildlife after 12s', JSON.stringify(wild));
// auto villagers: wood
const v = units(a, 'villager'); const ids = v.map(u => u.id);
console.log('auto wood', JSON.stringify(g.cmdAuto(a, ids, 'w')));
const w0 = a.res.w; run(60); console.log('wood gathered in 60s (4 auto villagers):', Math.round(a.res.w - w0), 'idle:', units(a, 'villager').filter(u => u.st === 0).length);
// auto food builds/uses farms or hunts
g.cmdAuto(a, ids.slice(0, 2), 'f'); const f0 = a.res.f; run(60);
console.log('auto food 60s:', Math.round(a.res.f - f0), 'farms:', [...g.ents.values()].filter(e => e.type === 'farm' && e.owner === a.id).length);
// hunting a deer placed next to a villager
const deer = g.createUnit(g.players.get(NATURE), 'deer', v[2].x + 1, v[2].y);
g.cmdRightClick(a, [v[2].id], deer.x, deer.y, deer.id); const f1 = a.res.f; run(15);
console.log('deer hunted:', !g.ents.has(deer.id), 'food +', Math.round(a.res.f - f1));
// TC limit
let ok = 0; for (let i = 0; i < 4; i++) { const tc = tcOf(a); const r = g.cmdBuild(a, ids, 'tc', tc.x + 6 + i * 4, tc.y + 6); if (r && r.ack) ok++; else console.log('tc', i, JSON.stringify(r)); }
console.log('extra TCs placed (limit 3 total):', ok);
g.createBuilding(a, 'palace', tcOf(a).x + 8, tcOf(a).y - 10, true); g.createBuilding(c, 'palace', tcOf(c).x + 8, tcOf(c).y - 10, true); g.createBuilding(b, 'palace', tcOf(b).x + 8, tcOf(b).y - 10, true);
// teams
console.log('invite', JSON.stringify(g.cmdInvite(a, 'B')), 'accept', JSON.stringify(g.cmdTeamAccept(b)), 'allies', g.allies(a.id, b.id), 'hostile A-C', g.hostile(a.id, c.id) || 'protected');
// market
const mk = g.createBuilding(a, 'market', tcOf(a).x - 8, tcOf(a).y - 8, true);
const g0 = a.res.g; g.cmdMarket(a, { op: 'sell', r: 'f' }); console.log('sold 100 food for', a.res.g - g0, 'gold; price now', JSON.stringify(g.marketView().prices));
console.log('offer', JSON.stringify(g.cmdOffer(a, { gr: 'w', gn: 200, wr: 'g', wn: 50 })));
g.createBuilding(c, 'market', tcOf(c).x - 8, tcOf(c).y - 8, true);
const off = g.offers[0]; const cw = c.res.w; console.log('accept', JSON.stringify(g.cmdAcceptOffer(c, off.id)), 'C got wood', c.res.w - cw);
// boxes
console.log('box', JSON.stringify(g.cmdBoxOpen(a)), 'pick', JSON.stringify(g.cmdBoxPick(a, 1)));
for (let i = 0; i < 3; i++) { g.cmdBoxOpen(a); g.cmdBoxPick(a, 0); } console.log('4th box today:', JSON.stringify(g.cmdBoxOpen(a)));
// destroy C's town hall -> A gets a card offer, C starts decaying
a.protUntil = 0; c.protUntil = 0;
const ctc = tcOf(c); g.damage(null, ctc, 99999, a.id);
console.log('A tcKills', a.tcKills, 'card offer', JSON.stringify(a.cardOffers[0]), 'pick', JSON.stringify(g.cmdPickCard(a, 0)), 'cards', a.cards);
run(1.2); console.log('C decaying in min:', c.decayAt ? Math.round((c.decayAt - Date.now()) / 60000) : 'no', 'defeated', c.defeated);
c.decayAt = Date.now() - 1; run(1.2); console.log('after decay: C defeated', c.defeated, 'C ents', [...g.ents.values()].filter(e => e.owner === c.id).length);
// persistence
const s = JSON.parse(JSON.stringify(g.serialize())); const g2 = new Game(); g2.load(s); console.log('save/load ok, teams', g2.teams.size, 'offers', g2.offers.length, 'ents', g2.ents.size);
// palace gating + protection rewards
const d = g.addPlayer('D', 'td'); g.spawnPlayer(d); d.res = { f: 9999, w: 9999, g: 9999, s: 9999 }; d.protUntil = 0;
const dv = [...g.ents.values()].filter(e => e.k === 'u' && e.owner === d.id).map(e => e.id), dtc = [...g.ents.values()].find(e => e.type === 'tc' && e.owner === d.id);
console.log('market before palace:', JSON.stringify(g.cmdBuild(d, dv, 'market', dtc.x + 5, dtc.y)), 'invite before palace:', JSON.stringify(g.cmdInvite(d, 'A')));
g.createBuilding(d, 'palace', dtc.x - 9, dtc.y - 9, true);
console.log('2nd palace:', JSON.stringify(g.cmdBuild(d, dv, 'palace', dtc.x + 6, dtc.y + 6)), 'invite after palace:', JSON.stringify(g.cmdInvite(d, 'A')));
d.boxPending = [{ k: 'shield', n: 15 }, { k: 'res' }, { k: 'res' }]; g.cmdBoxPick(d, 0); console.log('shield box -> protected min:', Math.round((d.protUntil - Date.now()) / 60000));
d.cardOffers = [['shield', 'swift', 'drill']]; d.protUntil = 0; g.cmdPickCard(d, 0); console.log('shield card -> protected min:', Math.round((d.protUntil - Date.now()) / 60000), 'cards kept', d.cards);
