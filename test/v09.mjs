import { Game } from '../server/game.js';
const g = new Game(); g.wipeAt = Date.now() + 5 * 864e5;
const a = g.addPlayer('A', 'ta'), b = g.addPlayer('B', 'tb');
g.spawnPlayer(a); g.spawnPlayer(b); a.protUntil = b.protUntil = 0; a.online = b.online = true;
const run = (s) => { for (let t = 0; t < s; t += 0.1) g.tick(0.1); };
// bandits event: a wave marches on every online town
const before = [...g.ents.values()].filter(e => e.type === 'bandit').length;
console.log('start bandits', JSON.stringify(g.startEvent('bandits', 30)), 'news', JSON.stringify(g.eventNews));
console.log('bandits spawned for towns', [...g.ents.values()].filter(e => e.type === 'bandit').length - before);
const band = [...g.ents.values()].filter(e => e.type === 'bandit' && e.raid);
for (const u of band.slice(0, 3)) g.removeEnt(u, a.id); g.removeEnt(band[3], b.id);
console.log('scores', JSON.stringify(g.event.scores));
g.event.until = Date.now() - 1; g.eventTick();
console.log('end news', JSON.stringify(g.eventNews), 'A boxes', a.bonusBoxes, 'A card offers', (a.cardOffers || []).length, 'A title', g.titleOf(a), 'B title', g.titleOf(b));
// fleece
g.startEvent('fleece', 30); const ram = g.ents.get(g.event.ram); console.log('ram spawned', !!ram, 'near city index', g.eventNews.where);
const ga = a.res.g; g.removeEnt(ram, b.id); console.log('fleece caught by B: event over?', !g.event, 'B gold +', b.res.g, 'B title', g.titleOf(b));
// festival doubles farms
g.startEvent('festival', 30); console.log('festival on', g.evOn('festival'));
g.endEvent(true);
// fair halves prices
g.startEvent('fair', 30); const pr = g.cmdMarketInfo ? null : null; console.log('fair on', g.evOn('fair')); g.endEvent(true);
// shop: request, grant, equip
console.log('req', JSON.stringify(g.cmdShopReq(a, 'col_gold')), 'equip before owning', JSON.stringify(g.cmdEquip(a, 'color', 'col_gold')));
g.grantItem(a, 'col_gold'); console.log('equip gold', JSON.stringify(g.cmdEquip(a, 'color', 'col_gold')), 'color', a.color, 'req cleared', a.shopReq);
g.cmdEquip(a, 'color', null); console.log('back to', a.color);
g.grantItem(a, 'pass'); console.log('pass on', g.passOn(a), 'equip pass banner', JSON.stringify(g.cmdEquip(a, 'banner', 'ban_pass')), 'look', g.lookOf(a));
a.boxCount = 0; let opened = 0; for (let k = 0; k < 6; k++) { const r = g.cmdBoxOpen(a); if (r && r.box) { opened++; g.cmdBoxPick(a, 0); } }
console.log('boxes opened today with pass + event box', opened, '(3 + 1 pass + 1 event = 5)');
// survive wipe
g.wipe(); console.log('after wipe owned', JSON.stringify(a.owned), 'look', g.lookOf(a), 'pass', g.passOn(a));
