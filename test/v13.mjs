// v1.3: coin shop manager + new items, loot boxes (odds, pity, power-ups, sources), no pay-to-win
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Game, ST } from '../server/game.js';
import { Shop, PREMIUM_DECOS } from '../server/shop.js';
import { Loot } from '../server/loot.js';
import { BUILDINGS } from '../server/defs.js';
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k13-'));
const g = new Game(4242);
g.shop = new Shop(dir); g.loot = new Loot(dir); g.settings = { serverEvMin: 60 };
const p = g.addPlayer('buyer', 'tk'); g.spawnPlayer(p, 'imereti');
const q = g.addPlayer('other', 'tk2'); g.spawnPlayer(q, 'kakheti');
Object.assign(p.res, { w: 9000, f: 9000, g: 9000, s: 9000 });
const tc = g.townHall(p);

// ---- shop
ok(PREMIUM_DECOS.length === 15 && PREMIUM_DECOS.every(d => BUILDINGS[d] && BUILDINGS[d].premium), '15 new coin-shop decorations');
ok(g.cmdBuy(p, 'd_svan').err === 'noCoins', 'no coins, no purchase');
p.coins = 1000;
ok(g.cmdBuy(p, 'd_svan').ack === 'bought' && p.decoTokens.d_svan === 1 && p.coins === 955, 'decoration bought → one free placement');
const v = [...g.ents.values()].find(e => e.owner === p.id && e.type === 'villager');
let spot = null; for (let r = 3; r < 15 && !spot; r++) for (let dx = -r; dx <= r; dx++) if (g.canPlace(tc.x + dx, tc.y + r, 1)) { spot = [tc.x + dx, tc.y + r]; break; }
ok(g.cmdBuild(p, [v.id], 'd_wolf', spot[0], spot[1]).err === 'needToken', 'coin decorations cannot be built without buying them');
ok(g.cmdBuild(p, [v.id], 'd_svan', spot[0], spot[1]).ack === 'build' && !p.decoTokens.d_svan, 'bought decoration placed');
ok(g.cmdBuy(p, 'fx_glow').ack === 'bought' && g.cmdBuy(p, 'fx_glow').err === 'owned' && g.cmdEquip(p, 'fx', 'fx_glow').ack && g.lookOf(p).split('|')[3] === 'glow', 'effect bought once, switched on, visible in the look');
ok(g.cmdBuy(p, 'decoslots').ack && g.cmdBuy(p, 'decoslots').err === 'limit' && p.decoExtra === 5, '+5 decoration slots, once');
ok(g.cmdBuy(p, 'rename', 'other').err === 'nameTaken' && g.cmdBuy(p, 'rename', 'ახალი სახელი').ack && p.name === 'ახალი სახელი', 'rename checks the name');
ok(g.cmdBuy(p, 'namecol').ack && g.cmdEquip(p, 'namecol', '2').ack && p.nameCol, 'name colour');
// sale, stock, switched off
g.shop.upsert('fireworks', { sale: { pct: 50, until: Date.now() + 60e3 }, stock: 1 });
const c0 = p.coins; ok(g.cmdBuy(p, 'fireworks').ack && c0 - p.coins === 5 && p.fireworks === 3, 'sale price (−50%)');
ok(g.cmdBuy(p, 'fireworks').err === 'soldOut', 'stock runs out');
g.shop.upsert('ev_show', { on: false }); ok(g.cmdBuy(p, 'ev_show').err === 'bad' && !g.shop.pub().ev_show, 'switched-off item cannot be bought');
ok(g.shop.upsert('my_pack', { k: 'fireworks', n: 10, coins: 40, name: 'ფეიერვერკების ყუთი' }).ok && g.cmdBuy(p, 'my_pack').ack && p.fireworks === 13, 'admin adds an own item');
ok(new Shop(dir).get('my_pack') && new Shop(dir).get('fireworks').stock === 0, 'shop.json survives a restart');
ok(g.cmdFireworks(p).ack && g.events.some(e => e.e === 'fireworks'), 'fireworks over the town hall');
// events
ok(g.cmdBuy(p, 'ev_festival').ack && p.festUntil > Date.now() && g.gatherMul(p) > 1.09, 'own festival: +10% gathering');
ok(g.cmdBuy(p, 'ev_feast').ack && g.feast && g.gatherMul(q) > 1.04, 'server feast: everyone gets +5%');
g.shop.upsert('ev_show', { on: true });
ok(g.cmdBuy(p, 'ev_show').err === 'serverEvWait', 'server-wide events: one per hour');
const cBefore = p.coins; g.cmdBuy(p, 'ev_show'); ok(p.coins === cBefore, 'nothing charged when refused');
ok(g.cmdBuy(p, 'ev_raid2').ack && p.raid && p.raid.ids.length === 12, 'practice raid on the own town');
for (const id of p.raid.ids) { const u = g.ents.get(id); if (u) g.removeEnt(u, p.id); }
g.puTick(p); ok(!p.raid && p.boxes.length === 1, 'raid beaten → reward + box');
ok(g.cmdBuy(p, 'annmsg', 'გამარჯობა ყველას!').ack && g.annQueue.length === 1 && g.annDecide(g.annQueue[0].id, false), 'paid announcement waits for the admin (rejected → coins back)');

// ---- loot boxes
const L = g.loot;
for (const [id, t] of Object.entries(L.types)) ok(t.mix ? Math.abs(Object.values(t.mix).reduce((a, v) => a + v, 0) - 100) < 0.01 : Math.abs(t.rewards.reduce((a, r) => a + r.w, 0) - 100) < 0.01, `box "${id}" odds total 100%`);
{ // 100,000 openings match the odds
  const t = L.types.upgrade, counts = t.rewards.map(() => 0); let n = 0;
  for (let i = 0; i < 100000 / t.n; i++) for (const e of L.pickEntries(t, null)) { counts[t.rewards.indexOf(e)]++; n++; }
  const worst = Math.max(...t.rewards.map((r, i) => Math.abs(counts[i] / n * 100 - r.w)));
  ok(worst < 0.6, `100,000 simulated rewards match the odds (worst line off by ${worst.toFixed(2)}%)`);
}
{ // pity: after N boxes without a rare, the next one has one
  L.setSettings({ pityN: 5, pityTier: 'r' });
  const t = { n: 1, rewards: [{ k: 'res', w: 99.9, tier: 'c' }, { k: 'coins', w: 0.1, tier: 'r' }] }, pity = { n: 0 };
  const got = []; for (let i = 0; i < 10; i++) got.push(L.pickEntries(t, pity)[0].tier);
  ok(got[4] === 'r' && got[9] === 'r', 'pity: a guaranteed rare every 5th box');
}
{ let u = 0; for (let i = 0; i < 20000; i++) if (L.roll('daily') === 'upgrade') u++; ok(Math.abs(u / 200 - 15) < 1.5, `2.1 daily box: upgrade about 15% of days (${(u / 200).toFixed(1)}%), decor otherwise`); }
const sim = L.simulate('upgrade', 1000); ok(sim && sim.counts.reduce((a, b) => a + b, 0) === 3000, 'simulate 1,000 openings');
ok(L.setType('daily', { rewards: [{ k: 'res', w: 60 }, { k: 'coins', w: 30 }] }).err === 'lootSum', 'odds must total 100%');
ok(L.setType('test', { name: 'სატესტო', n: 1, rewards: [{ k: 'pu', pu: 'combat', w: 100 }] }).ok, 'admin creates a box type');
// power-ups
g.giveBox(p, 'test', 'admin'); const ix = p.boxes.findIndex(b => b.t === 'test');
const res = g.cmdBoxOpen(p, ix); ok(res.boxResult && p.pu.combat && g.puMul(p, 'combat') === 1.15, 'box → +15% attack/armour power-up');
p.pu.combat.until = Date.now() - 1; ok(g.puMul(p, 'combat') === 1, 'power-up ends on time');
L.setType('test', { rewards: [{ k: 'pu', pu: 'gather', w: 100 }] }); g.giveBox(p, 'test'); g.cmdBoxOpen(p, p.boxes.findIndex(b => b.t === 'test'));
const ser = JSON.parse(JSON.stringify(g.serialize())); const g2 = new Game(4242); g2.loadState ? g2.loadState(ser) : g2.load(ser);
const p2 = [...g2.players.values()].find(x => x.name === p.name);
ok(p2 && p2.pu.gather.until > Date.now() && g2.puMul(p2, 'gather') === 1.25, 'power-ups survive a restart');
// shield never during a fight
p.lastFight = Date.now(); p.protUntil = 0; g.givePu(p, 'shield'); ok(p.shieldWait > 0 && p.protUntil < Date.now(), 'shield waits while fighting');
p.lastFight = Date.now() - 6 * 60e3; g.puTick(p); ok(!p.shieldWait && p.protUntil > Date.now(), 'shield starts after 5 quiet minutes');
// daily box: pick one of three
p.boxCount = 0; p.boxDay = new Date().toISOString().slice(0, 10);
g.giveBox(p, 'upgrade'); const d = g.cmdBoxOpen(p, p.boxes.findIndex(b => b.t === 'upgrade')); ok(d.pick === 3, 'upgrade box: pick 1 of 3');
ok(g.cmdBoxPick(p, 1).boxResult.picked === 1, 'picked');
// duplicates
L.setType('test', { rewards: [{ k: 'cosmetic', item: 'fx_glow', w: 100 }] }); L.setSettings({ dupe: 'shards', dupeCoins: 7 }); // 2.3: 'shards' is no longer accepted, duplicates always give coins
const sh = p.coins || 0; g.giveBox(p, 'test'); g.cmdBoxOpen(p, p.boxes.findIndex(b => b.t === 'test')); ok(p.coins === sh + 7 && !p.shards, 'duplicate cosmetic → coins (no shards)');
// inventory limit
L.setSettings({ inventory: 3 }); p.boxes = []; for (let i = 0; i < 5; i++) g.giveBox(p, 'common', 'admin'); ok(p.boxes.length === 3, 'box inventory limit');
// streak + dated
p.loginDay = new Date(Date.now() - 864e5).toISOString().slice(0, 10); p.streak = 6; p.boxes = []; L.setSettings({ inventory: 20 });
g.dailyLogin(p); ok(p.streak === 7 && p.boxes.some(b => b.t === 'decor'), '7-day login streak gives a decor box');
L.setType('newyear', { name: 'ახალი წელი', n: 1, on: true, dates: { from: '12-25', to: '01-07' }, rewards: [{ k: 'coins', w: 100 }] });
ok(L.datedNow(new Date('2026-12-31')).includes('newyear') && L.datedNow(new Date('2026-01-03')).includes('newyear') && !L.datedNow(new Date('2026-06-01')).length, 'dated boxes (New Year across the year end)');
ok(L.log.length > 5, 'history log');
// boxes are never sold
ok(!Object.values(g.shop.all).some(it => /box|loot/.test(it.k)), 'no box is for sale');
// no pay-to-win: nothing in the shop gives soldiers, attack or defence
ok(!Object.values(g.shop.all).some(it => ['units', 'combat'].includes(it.k)), 'no pay-to-win items');
