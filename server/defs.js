// Shared game definitions — served to the browser too (/defs.js).
import { BAL } from './balance.js';
export { BAL, xpForLevel, levelOf } from './balance.js';
// Balance numbers live here; change them and restart the server.

// cls: civ | inf | arch | cav | siege | animal ; bonus: extra damage vs a class ; armor: base damage reduction
export const UNITS = {
  villager: { cls: 'civ', hp: 25, atk: 3, range: 0.9, cd: 1.5, speed: 1.7, sight: 5, cost: { f: 50 }, time: 12, bvs: 1, bonus: { animal: 3 } },
  swordsman: { cls: 'inf', hp: 60, atk: 8, range: 0.9, cd: 1.4, speed: 1.5, sight: 6, cost: { f: 60, g: 20 }, time: 16, bvs: 1.3 },
  archer: { cls: 'arch', hp: 35, atk: 5, range: 5, cd: 1.8, speed: 1.6, sight: 7, cost: { w: 25, g: 45 }, time: 16, bvs: 0.3 },
  horseman: { cls: 'cav', hp: 90, atk: 7, range: 0.9, cd: 1.6, speed: 2.5, sight: 7, cost: { f: 80, g: 40 }, time: 20, bvs: 1, bonus: { arch: 4 } },
  nun: { cls: 'civ', hp: 30, atk: 0, range: 3.5, cd: 1, speed: 1.5, sight: 7, cost: { f: 40, g: 60 }, time: 18, bvs: 0, heal: 3, healB: 8 },
  priest: { cls: 'civ', hp: 35, atk: 0, range: 0, cd: 1, speed: 1.4, sight: 6, cost: { f: 60, g: 90 }, time: 25, bvs: 0, aura: 6 },
  spearman: { cls: 'inf', hp: 55, atk: 5, range: 1.1, cd: 1.5, speed: 1.5, sight: 6, cost: { f: 35, w: 25 }, time: 14, bvs: 0.8, bonus: { cav: 12 } },
  slinger: { cls: 'arch', hp: 35, atk: 4, range: 4, cd: 1.4, speed: 1.65, sight: 7, cost: { f: 30, s: 25 }, time: 14, bvs: 0.5, bonus: { inf: 3 } },
  khevsur: { cls: 'inf', hp: 115, atk: 11, range: 0.9, cd: 1.3, speed: 1.45, sight: 6, cost: { f: 90, g: 60 }, time: 24, bvs: 1.2, armor: 2 },
  aznauri: { cls: 'cav', hp: 150, atk: 12, range: 0.9, cd: 1.6, speed: 2.3, sight: 7, cost: { f: 120, g: 90 }, time: 30, bvs: 1, armor: 2, bonus: { arch: 4 } },
  ram: { cls: 'siege', hp: 220, atk: 45, range: 0.9, cd: 3, speed: 0.9, sight: 4, cost: { w: 160, g: 60 }, time: 30, bvs: 1, armor: 4, onlyBuildings: true },
  // 1.4 counters: the catapult out-ranges towers and throws stones that hit an area (can't hit closer than minRange); sappers tear down walls
  catapult: { cls: 'siege', hp: 120, atk: 28, range: 9.5, minRange: 3, cd: 5.5, speed: 0.75, sight: 10, cost: { w: 200, g: 120 }, time: 35, bvs: 2.5, armor: 1, splash: 1.3, rock: true },
  sapper: { cls: 'inf', hp: 50, atk: 4, range: 0.9, cd: 1.3, speed: 1.6, sight: 6, cost: { f: 50, g: 30 }, time: 15, bvs: 0.6, wallBvs: 9 },
  // wild animals & bandits (owned by the "nature" / "bandits" system players)
  deer: { cls: 'animal', hp: 20, atk: 0, range: 0.9, cd: 1.5, speed: 1.35, sight: 5, food: 80, wild: true },
  boar: { cls: 'animal', hp: 45, atk: 5, range: 0.9, cd: 1.4, speed: 1.7, sight: 3, food: 120, wild: true, defends: true },
  wolf: { cls: 'animal', hp: 40, atk: 5, range: 0.9, cd: 1.2, speed: 2.2, sight: 6, food: 0, wild: true, hunts: true },
  bear: { cls: 'animal', hp: 140, atk: 12, range: 0.9, cd: 1.6, speed: 1.6, sight: 4, food: 200, wild: true, hunts: true },
  bandit: { cls: 'inf', hp: 60, atk: 7, range: 0.9, cd: 1.4, speed: 1.6, sight: 7, loot: 25, wild: true, hunts: true },
  scout: { cls: 'cav', hp: 45, atk: 0, range: 0.9, cd: 1.5, speed: 2.9, sight: 18, cost: { f: 60, g: 30 }, time: 18, bvs: 0 },
  // boats (trained at the პორტი). naval: sail on sea, lakes and rivers
  fishboat: { cls: 'ship', hp: 70, atk: 0, range: 0.9, cd: 2, speed: 2.0, sight: 6, cost: { w: 60 }, time: 18, naval: true, fisher: true },
  transport: { cls: 'ship', hp: 160, atk: 0, range: 0.9, cd: 2, speed: 2.3, sight: 6, cost: { w: 120 }, time: 25, naval: true, cap: 10, armor: 2 },
  warboat: { cls: 'ship', hp: 150, atk: 7, range: 6, cd: 1.8, speed: 2.1, sight: 8, cost: { w: 110, g: 40 }, time: 28, naval: true, armor: 1, bvs: 0.6 },
  fireboat: { cls: 'ship', hp: 200, atk: 9, range: 2.2, cd: 2, speed: 2.4, sight: 6, cost: { w: 100, g: 60 }, time: 28, naval: true, armor: 2, bvs: 1.2, bonus: { ship: 14 } },
  goldram: { cls: 'animal', hp: 140, atk: 0, range: 0.9, cd: 1.5, speed: 2.2, sight: 8, food: 0, wild: true },
  // boss armies (owned by the "boss" system player, started by the admin). They never damage town halls.
  b_cav: { cls: 'cav', hp: 100, atk: 9, range: 0.9, cd: 1.6, speed: 2.3, sight: 8, bvs: 1.3, armor: 1, boss: true },
  b_arch: { cls: 'arch', hp: 45, atk: 6, range: 5, cd: 1.8, speed: 2.0, sight: 8, bvs: 0.4, boss: true },
  b_inf: { cls: 'inf', hp: 80, atk: 9, range: 0.9, cd: 1.4, speed: 1.5, sight: 7, bvs: 1.6, armor: 1, boss: true },
  b_lord: { cls: 'cav', hp: 1600, atk: 24, range: 1.2, cd: 1.5, speed: 2.0, sight: 9, bvs: 3, armor: 4, boss: true, lord: true },
  devi: { cls: 'inf', hp: 2600, atk: 40, range: 1.5, cd: 2.2, speed: 1.3, sight: 9, bvs: 4, armor: 5, boss: true, lord: true },
  kaji: { cls: 'inf', hp: 40, atk: 6, range: 0.9, cd: 1.1, speed: 2.0, sight: 7, bvs: 1, boss: true },
  veshapi: { cls: 'cav', hp: 1500, atk: 16, range: 4, cd: 2, speed: 1.8, sight: 9, bvs: 2.5, armor: 3, boss: true, firebreath: true },
  dragon: { cls: 'siege', hp: BAL.dragon.hp, atk: 1, range: BAL.dragon.breathRange, cd: BAL.dragon.breathEvery, speed: BAL.dragon.speed, sight: BAL.dragon.sight, armor: 2, fly: true, noTrain: true },
  caravan: { cls: 'civ', hp: BAL.caravan.hp, atk: 0, range: 1, cd: 1, speed: BAL.caravan.speed, sight: 6, cost: BAL.caravan.cost, time: BAL.caravan.time, bvs: 0, lvl: BAL.caravan.level, max: BAL.caravan.max, trade: true },   // 2.4 ქარავანი (LVL 4)
  amirani: { cls: 'inf', hp: BAL.amirani.hp, atk: BAL.amirani.atk, range: 1, cd: 1.2, speed: BAL.amirani.speed, sight: 8, armor: BAL.amirani.armor, cost: BAL.amirani.cost, time: BAL.amirani.time, bvs: 1, lvl: BAL.amirani.level, max: 1, hero: true }, // 2.4 ამირანი (LVL 5) // 2.3: the player's dragon in flight
};
export const WILD = ['deer', 'boar', 'wolf', 'bear', 'bandit'];
export const MILITARY_TYPES = ['swordsman', 'archer', 'horseman', 'spearman', 'slinger', 'khevsur', 'aznauri', 'ram', 'warboat', 'fireboat', 'catapult', 'sapper'];

export const BUILDINGS = {
  tc: { size: 3, hp: 2400, cost: { w: 275, s: 100 }, time: 90, pop: 5, drop: true, trains: ['villager', 'scout', 'amirani'], atk: 7, range: 6, cd: 2,
    researches: ['axe', 'pick', 'plough', 'basket', 'kalamani', 'masonry'], gar: 15 },
  house: { size: 2, hp: 300, cost: { w: 30 }, time: 15, pop: 5, wood: true, gar: 5 },
  camp: { size: 2, hp: 400, cost: { w: 100 }, time: 25, drop: true, wood: true },
  farm: { size: 2, hp: 150, cost: { w: 60 }, time: 12, farm: true, wood: true, workers: 2 },   // 2.1: workers produce like a mine
  fence: { needs: 'market', size: 1, hp: 150, cost: { w: 3 }, time: 3, wall: true, wood: true },
  palisade: { size: 1, hp: 350, cost: { w: 6 }, time: 4, wall: true, wood: true },              // პალისადი: cheap, quick wooden wall (drawn as a line)
  bastion: { size: 1, hp: 1100, cost: { s: 60, w: 20 }, time: 25, wall: true, atk: 5, range: 6.5, cd: 1.8, sight: 8 }, // ბასტიონი: a wall piece that shoots
  wall: { size: 1, hp: 700, cost: { s: 5 }, time: 7, wall: true },
  gate: { size: 1, hp: 1000, cost: { s: 30 }, time: 20, wall: true, gate: true },
  barracks: { size: 3, hp: 900, cost: { w: 175 }, time: 35, trains: ['swordsman', 'spearman', 'archer', 'slinger', 'sapper'], wood: true },
  stable: { size: 3, hp: 900, cost: { w: 175, g: 30 }, time: 35, trains: ['horseman', 'aznauri'], wood: true },
  market: { trains: ['caravan'], size: 3, hp: 1200, cost: { w: 175 }, time: 40, market: true, needs: 'palace', wood: true },
  palace: { size: 4, hp: 4000, cost: { w: 400, s: 600, g: 300 }, time: 120, pop: 10, limit: 1, researches: ['banners', 'royalsteel', 'irrigation', 'wheelbarrow', 'mapshare', 'teamhand'] },
  fortress: { size: 4, hp: 3600, cost: { s: 450, w: 100 }, time: 80, trains: ['khevsur', 'ram', 'catapult'], atk: 9, range: 7, cd: 1.5, gar: 20, researches: ['fort1', 'fort2', 'fort3'] },
  banner: { size: 1, hp: 150, cost: BAL.banner.cost, time: 6, deco: true, banner: true, limit: BAL.banner.limit, small: true, wood: true }, // 2.3 ბანერი: text anyone can read
  lighthouse: { size: BAL.lighthouse.size, hp: BAL.lighthouse.hp, cost: BAL.lighthouse.cost, time: BAL.lighthouse.time, limit: BAL.lighthouse.limit, coast: true, lvl: BAL.lighthouse.level, sight: 8 }, // 2.3 შუქურა (LVL 1)
  royalstable: { size: BAL.royalStable.size, hp: BAL.royalStable.hp, cost: BAL.royalStable.cost, time: BAL.royalStable.time, limit: BAL.royalStable.limit, lvl: BAL.royalStable.level, wood: true, trains: ['horseman', 'aznauri'], researches: ['rsguard'] }, // 2.4 სამეფო თავლა (LVL 3)
  dragonnest: { size: BAL.dragon.size, hp: BAL.dragon.hp, cost: {}, time: 1, limit: BAL.dragon.limit, lvl: BAL.dragon.level, nest: true }, // 2.3 დრაკონი (LVL 2): rests here as a decoration
  tunnel: { size: BAL.tunnel.size, hp: BAL.tunnel.hp, cost: BAL.tunnel.cost, time: BAL.tunnel.time, limit: 1, lvl: BAL.tunnel.level, indestr: true, nearOwn: true }, // 2.5 გვირაბი (LVL 6): the entrance
  tunnelout: { size: BAL.tunnel.size, hp: BAL.tunnel.hp, cost: {}, time: BAL.tunnel.digSec, limit: 1, lvl: BAL.tunnel.level, indestr: true, dug: true }, // 2.5 გვირაბის გასასვლელი: placed from the entrance, digs itself out
  royalflag: { size: 1, hp: BAL.royalFlag.hp, cost: BAL.royalFlag.cost, time: BAL.royalFlag.time, limit: BAL.royalFlag.limit, lvl: BAL.royalFlag.level }, // 2.5 სამეფო დროშა (LVL 10)
  smithy: { size: 2, hp: 800, cost: { w: 150 }, time: 30, researches: ['atk1', 'atk2', 'atk3', 'arm1', 'arm2', 'arm3', 'range', 'longbow1', 'longbow2', 'spikes', 'burnarrows'], wood: true },
  church: { size: 3, hp: 1600, cost: { w: 120, s: 150 }, time: 50, trains: ['nun', 'priest'], researches: ['prayer', 'balm'] },
  tower: { size: 1, hp: 600, cost: { w: 25, s: 125 }, time: 40, atk: 6, range: 7, cd: 2, sight: 9, gar: 5 },
  catplat: { size: 2, hp: 900, cost: { s: 200, w: 100 }, time: 45, sight: 11, cat: { min: 3, range: 10, cd: 5, dmg: 26, r: 1.4, bdmg: 45 } }, // ქვამსროლი: long range, hits groups, not close
  bell: { size: 1, hp: 400, cost: { w: 60, s: 40 }, time: 15, bell: true, limit: 2, small: true },  // განგაშის ზარი: villagers hide in buildings and shoot
  infirmary: { size: 2, hp: 600, cost: { w: 100, s: 60 }, time: 25, heal: true, healAmt: 3, healR: 5.5 }, // ლაზარეთი: heals nearby units (not with a campfire on top)
  marani: { size: 2, hp: 500, cost: { w: 120, s: 60 }, time: 30, limit: 2, wine: true, workers: 3 },          // მარანი: food → gold every minute, more with vines nearby
  table: { size: 1, hp: 400, cost: { w: 400, g: 400 }, time: 30, limit: 1, truce: true, wood: true },       // მოლაპარაკების მაგიდა: unlocks ზავი
  mine: { size: 2, hp: 700, cost: { w: 150, s: 100 }, time: 30, limit: 3, mine: true, workers: 5 },
  ranch: { size: 3, hp: 900, cost: { w: 150, s: 50 }, time: 35, limit: 2, ranch: true, wood: true, pens: 8, researches: ['taming'] }, // ფერმა: tamed animals give food
  bcamp: { size: 2, hp: 1200, cost: {}, time: 1, sysOnly: true, wood: true }, // ყაჩაღების ბანაკი (only the bandits own one) // მაღარო: must touch rocky ground
  // decorations (bought at the market, placed instantly; looks only, fires glow)
  d_flag: { size: 1, hp: 150, cost: { g: 500 }, deco: true }, d_skulls: { size: 1, hp: 150, cost: { g: 600 }, deco: true },
  d_bonfire: { size: 1, hp: 150, cost: { g: 500 }, deco: true, fire: true }, d_torch: { size: 1, hp: 100, cost: { g: 500 }, deco: true, fire: true },
  d_lantern: { size: 1, hp: 100, cost: { g: 500 }, deco: true, fire: true }, d_qvevri: { size: 1, hp: 150, cost: { g: 700 }, deco: true },
  d_vine: { size: 1, hp: 150, cost: { g: 800 }, deco: true }, d_cart: { size: 1, hp: 150, cost: { g: 700 }, deco: true },
  d_hay: { size: 1, hp: 100, cost: { g: 500 }, deco: true }, d_cross: { size: 1, hp: 300, cost: { g: 1200 }, deco: true },
  d_tree: { size: 1, hp: 200, cost: { g: 1200 }, deco: true }, d_horse: { size: 1, hp: 400, cost: { g: 1500 }, deco: true },
  d_david: { size: 1, hp: 500, cost: { g: 2000 }, deco: true }, d_tamar: { size: 1, hp: 500, cost: { g: 2000 }, deco: true },
  d_roses: { size: 1, hp: 80, cost: { g: 60 }, deco: true }, d_poppies: { size: 1, hp: 80, cost: { g: 60 }, deco: true }, d_tulips: { size: 1, hp: 80, cost: { g: 80 }, deco: true }, d_flowerpot: { size: 1, hp: 80, cost: { g: 120 }, deco: true }, // flowers
  // coin-shop decorations (premium: placed only with a token from the shop or a box)
  d_rustaveli: { size: 1, hp: 300, cost: {}, deco: true, premium: true }, d_fleece: { size: 1, hp: 300, cost: {}, deco: true, premium: true }, d_wolf: { size: 1, hp: 300, cost: {}, deco: true, premium: true }, d_fountain: { size: 1, hp: 300, cost: {}, deco: true, premium: true }, d_church: { size: 1, hp: 300, cost: {}, deco: true, premium: true }, d_vineyard: { size: 1, hp: 300, cost: {}, deco: true, premium: true }, d_supra: { size: 1, hp: 300, cost: {}, deco: true, premium: true }, d_svan: { size: 1, hp: 300, cost: {}, deco: true, premium: true }, d_garland: { size: 1, hp: 300, cost: {}, deco: true, premium: true, fire: true }, d_garden: { size: 1, hp: 300, cost: {}, deco: true, premium: true }, d_ship: { size: 1, hp: 300, cost: {}, deco: true, premium: true }, d_stable: { size: 1, hp: 300, cost: {}, deco: true, premium: true }, d_belltower: { size: 1, hp: 300, cost: {}, deco: true, premium: true }, d_pomegranate: { size: 1, hp: 300, cost: {}, deco: true, premium: true }, d_arch: { size: 1, hp: 300, cost: {}, deco: true, premium: true },
  // v1.0 useful little buildings. road/bridge: drag a line, villagers lay it, then it turns into ground everyone walks on
  port: { size: 3, hp: 1600, cost: { w: 175 }, time: 40, shore: true, wood: true, boatDrop: true, trains: ['fishboat', 'transport', 'warboat', 'fireboat'], sight: 8 }, // პორტი: on the shore
  road: { size: 1, hp: 60, cost: { s: 2 }, time: 2, line: true, tile: 'ROAD', small: true, needs: 'market' },
  bridge: { size: 1, hp: 200, cost: { w: 15, s: 10 }, time: 8, line: true, tile: 'BRIDGE', onWater: true, small: true, needs: 'market' },
  moat: { size: 1, hp: 80, cost: { w: 2, s: 2 }, time: 4, line: true, tile: 'MOAT', small: true },  // თხრილი: enemies cross slowly, own and team units at normal speed
  post: { size: 1, hp: 300, cost: { w: 60 }, time: 15, sight: 15, small: true, wood: true },                 // საგუშაგო: sees far, no attack
  well: { size: 1, hp: 400, cost: { s: 60 }, time: 15, well: true, small: true, needs: 'market' },                // ჭა: villagers nearby +10%, puts out fires
  campfire: { size: 1, hp: 200, cost: { w: 50 }, time: 10, heal: true, small: true, needs: 'market', wood: true },           // კოცონი: nearby units heal slowly
  sign: { size: 1, hp: 100, cost: { w: 20 }, time: 5, limit: 5, sign: true, small: true, needs: 'market' },      // ნიშანი: new units gather here, label on the map
};
// events, started by the admin. top 3 by score get a gift box, an upgrade card offer and a title for the week
export const EVENTS = { bandits: { min: 60 }, fleece: { min: 60 }, festival: { min: 60 }, fair: { min: 60 },
  shah: { min: 45, boss: true }, jalal: { min: 45, boss: true }, mongol: { min: 60, boss: true }, devi: { min: 45, boss: true } };
// boss armies: where they come from (dir), colour, and the mix of troops per 8 soldiers of strength
export const BOSSES = {
  shah: { year: 1616, dir: [1, 0.2], color: '#9c2a24', lord: 'b_lord', mix: { b_cav: 4, b_arch: 2, b_inf: 2 } },      // შაჰ-აბასი, კახეთი
  jalal: { year: 1226, dir: [0.2, 1], color: '#2f6b3a', lord: 'b_lord', mix: { b_cav: 5, b_arch: 3 } },                 // ჯალალ ად-დინი, თბილისი
  mongol: { year: 1236, dir: [1, 0], color: '#2b3550', lord: 'b_lord', mix: { b_arch: 5, b_cav: 3 }, edge: true, waves: true }, // მონღოლთა ურდო
  devi: { year: 0, dir: [-0.1, -1], color: '#4a2a5a', lord: 'devi', mix: { kaji: 8 }, dragon: 3 },                      // დევი და ვეშაპი
};
// cosmetics: bought with real money (bank transfer, approved by the admin); owned forever, survive wipes
// cosmetics, priced in მონეტა (coins). 1 ₾ = 10 coins.
export const SHOP = {
  skin_svan: { k: 'skin', coins: 60 }, skin_royal: { k: 'skin', coins: 100 }, skin_colchis: { k: 'skin', coins: 60 },
  ban_lion: { k: 'banner', coins: 30 }, ban_eagle: { k: 'banner', coins: 30 }, ban_borjgali: { k: 'banner', coins: 40 }, ban_vine: { k: 'banner', coins: 20 },
  col_gold: { k: 'color', coins: 50, c: '#d4af37' }, col_silver: { k: 'color', coins: 40, c: '#c4ccd4' }, col_black: { k: 'color', coins: 50, c: '#26222a' },
  fr_wood: { k: 'frame', coins: 20 }, fr_gold: { k: 'frame', coins: 40 }, fr_royal: { k: 'frame', coins: 60 },
  pass: { k: 'pass', coins: 50, days: 7 }, // season pass: +1 gift box a day + pass banner and frame for a week
};
// coin packs bought with lari by bank transfer (the admin confirms the payment)
export const COIN_PACKS = { c50: { gel: 5, coins: 50 }, c110: { gel: 10, coins: 110 }, c240: { gel: 20, coins: 240 } };
// coins for the weekly top 10 at the wipe
export const WIPE_COINS = [50, 30, 20, 10, 10, 10, 10, 10, 10, 10];
// weather: chance of each kind when the sky changes on its own
export const WEATHER = { clear: 40, rain: 25, wind: 20, snow: 15 };
export const DECOS = Object.keys(BUILDINGS).filter(k => BUILDINGS[k].deco);

// Upgrades. req = must be researched first.
export const TECHS = {
  axe: { cost: { f: 75, w: 50 }, time: 25 },            // +25% wood
  pick: { cost: { f: 75, w: 75 }, time: 25 },           // +25% gold & stone
  plough: { cost: { f: 100, w: 75 }, time: 25 },        // +25% farm food
  basket: { cost: { f: 100, w: 50 }, time: 25 },        // +5 carry
  kalamani: { cost: { f: 100 }, time: 20 },             // +15% villager speed
  masonry: { cost: { w: 100, s: 100 }, time: 35 },      // buildings take 20% less damage
  atk1: { cost: { f: 100, g: 50 }, time: 30 },          // +1 attack (soldiers)
  atk2: { cost: { f: 200, g: 100 }, time: 40, req: 'atk1' },
  atk3: { cost: { f: 300, g: 200 }, time: 50, req: 'atk2' }, // +2
  arm1: { cost: { f: 100, w: 50 }, time: 30 },          // +1 armor (soldiers)
  arm2: { cost: { f: 200, g: 100 }, time: 40, req: 'arm1' },
  arm3: { cost: { f: 300, g: 200 }, time: 50, req: 'arm2' },
  range: { cost: { w: 150, g: 100 }, time: 35 },        // +1 archer & tower range
  prayer: { cost: { g: 150 }, time: 30 },               // priest aura bigger & stronger
  balm: { cost: { f: 100, g: 100 }, time: 30 },         // nuns heal 2x
  banners: { cost: { f: 300, g: 200 }, time: 45 },
  mapshare: { cost: { f: 200, g: 150 }, time: 40 },     // 2.2.1 palace: see every place your teammates have explored       // palace: soldiers +1 armor, +5% speed
  royalsteel: { cost: { f: 300, g: 300 }, time: 50 },    // palace: soldiers +1 attack
  irrigation: { cost: { w: 250, g: 150 }, time: 40 },    // palace: farms +15%
  wheelbarrow: { cost: { f: 200, w: 200 }, time: 40 },   // palace: villagers +3 carry, +10% speed
  spikes: { cost: { w: 2000 }, time: 600 },              // ეკლები: walls + gates hurt melee attackers 3/hit, enemies beside them 30% slower
  longbow1: { cost: { w: 200, g: 100 }, time: 40 },      // archers +1 range and sight
  longbow2: { cost: { w: 400, g: 250 }, time: 50, req: 'longbow1' },
  burnarrows: { cost: { w: 250, g: 150 }, time: 40 },
  taming: { cost: { w: 200, g: 100 }, time: 45 },
  fort1: { cost: BAL.fort.fort1.cost, time: BAL.fort.fort1.time },                  // 2.3 fortress: +10 buildings
  fort2: { cost: BAL.fort.fort2.cost, time: BAL.fort.fort2.time, req: 'fort1' },   // +20 population
  fort3: { cost: BAL.fort.fort3.cost, time: BAL.fort.fort3.time, req: 'fort2' },   // რუკის გახსნა
  rsguard: { cost: BAL.royalStable.guard.cost, time: BAL.royalStable.guard.time }, // 2.5.1 სამეფო თავლა: cavalry in the დაცვა stance +5 attack, +5 armor
  teamhand: { cost: BAL.teamHand.cost, time: BAL.teamHand.time },                 // 2.4 ხელი-ხელს ბანს      // ფერმა: villagers lead deer and boars into the farm    // ცეცხლოვანი ისრები: archers and towers do 3× damage to wooden buildings
};
export const TECH_LIST = Object.keys(TECHS);
export const TECH_AT = {};
for (const [b, d] of Object.entries(BUILDINGS)) for (const t of d.researches || []) TECH_AT[t] = b;

export const BUILD_MENU = ['house', 'farm', 'ranch', 'camp', 'mine', 'palisade', 'wall', 'gate', 'bastion', 'moat', 'barracks', 'stable', 'smithy', 'port', 'church', 'infirmary', 'marani', 'tower', 'post', 'catplat', 'bell', 'fortress', 'palace', 'market', 'table', 'tc', 'lighthouse', 'dragonnest', 'royalstable', 'tunnel', 'royalflag'];
// the ბაზარი page of the villager's build list (needs a finished market)
export const MARKET_BUILDS = ['road', 'bridge', 'well', 'fence', 'campfire', 'sign'];
export const FLOWERS = ['d_roses', 'd_poppies', 'd_tulips', 'd_flowerpot'];

export const UNIT_TYPES = Object.keys(UNITS);          // index 0..5
export const BLD_TYPES = Object.keys(BUILDINGS);      // encoded as 10 + index
export const RES_KEYS = ['f', 'w', 'g', 's'];

export const RULES = {
  burnMin: 30, // 2.2: a burning building (below 60 %) collapses after this many minutes while its owner is online; a well nearby puts it out
  repairCost: 0.5, // 2.2: a nun's full repair of a building costs this share of its build price
  decoMove: { w: 20, s: 10 }, // 2.2: moving a decoration

  capital: { garrison: 10, units: ['spearman', 'archer', 'swordsman', 'archer', 'horseman'], respawnSec: 45, leash: 14, payEvery: 60, pay: { g: 40, f: 60 }, keepHp: 0.5 }, // Tbilisi
  startRes: { f: 200, w: 250, g: 100, s: 150 },
  startVillagers: 4,
  carryMax: 10,
  gatherTime: { w: 0.8, f: 0.7, g: 1.0, s: 1.0 },
  farmGatherTime: 1.1,
  maxPop: 200,
  protectionMin: 15,      // new players can't be attacked for 15 minutes
  maxQueue: 5,
  buildRadius: 14,        // must build within N tiles of one of your units
  maxTC: 3,               // town hall limit (stops one player taking over the map)
  maxBuildings: 300,      // per player, incl. walls
  decayMin: 30,           // base crumbles N minutes after its last town hall falls
  boxesPerDay: 3,
  teamMax: 3,
  cityRadius: 7,          // buildings within N tiles control a city
  maxWallLine: 40,
  rockCost: { w: 150, s: 100, g: 50 }, rockTime: 45,  // შურდული per-tower upgrade
  stoneTowerCost: { s: 150, w: 30 }, stoneTower: { atk: 5, range: 8, cd: 2 }, // საგუშაგო → ციხე-კოშკი (same build time as the rock upgrade)
  alarmMin: 3, alarmR: 15, hideR: 12, garArrow: { atk: 3, range: 6, cd: 2, max: 5 }, // განგაშის ზარი
  wine: { every: 60, f: 60, g: 30, vines: 1.5, r: 6, perWorker: [4, 2] }, farmWork: 4, ranchEvery: 5, tameR: 1.6,
  camps: { n: 6, respawnMin: 20, guards: [6, 10], r: 3 }, burnMul: 3, moatSpeed: 0.35,
  revealSec: 120,
  truceGold: 1000, truceMin: 60, truceCooldownMin: 5,  // ზავი: 1 hour of protection for 1000 gold
  maxDecos: 15, mineEvery: 10,
  weatherMin: [20, 40],   // automatic weather changes every 20–40 minutes
  rainFarm: 0.1, rainRange: 0.85, snowSpeed: 0.85, windMiss: 0.12,
  maxBridge: 12, adsOn: false, adCoins: 1, adEveryMin: 30, suggPerDay: 5, suggLen: 400, wellRadius: 6, wellBonus: 0.1, fireRadius: 4, fireHeal: 1, signLen: 24,                          // mine: each worker gives 1 gold + 2 stone every 10 s
};

// upgrade cards, won by destroying an enemy town hall. r: c=common, r=rare, e=epic, l=legendary
export const CARDS = {
  swift: { r: 'c' }, harvest: { r: 'c' }, masons: { r: 'c' }, fletcher: { r: 'c' }, drill: { r: 'c' },
  anydrop: { r: 'r' }, veterans: { r: 'r' }, quickbuild: { r: 'r' }, riders: { r: 'r' },
  shield: { r: 'r', once: true }, reveal: { r: 'r', once: true }, firearrows: { r: 'e' }, tithe: { r: 'e' }, sharpsteel: { r: 'e' },
  fleece: { r: 'l' }, tamar: { r: 'l' },
};
export const CARD_LIST = Object.keys(CARDS);
export const RARITY_WEIGHT = { c: 60, r: 28, e: 10, l: 2 };

// derived modifiers from researched techs and won cards
export function techMods(tech, cards = []) {
  const has = (t) => tech.includes(t);
  const c = (k) => cards.filter(x => x === k).length;
  return {
    atk: (has('atk1') ? 1 : 0) + (has('atk2') ? 1 : 0) + (has('atk3') ? 2 : 0) + c('drill') + 2 * c('sharpsteel') + (has('royalsteel') ? 1 : 0),
    armor: (has('arm1') ? 1 : 0) + (has('arm2') ? 1 : 0) + (has('arm3') ? 1 : 0) + c('veterans') + (has('banners') ? 1 : 0),
    range: (has('range') ? 1 : 0) + 0.5 * c('fletcher'),
    wood: (has('axe') ? 0.8 : 1) / (1 + 0.05 * c('harvest') + 0.25 * c('fleece')),
    mine: (has('pick') ? 0.8 : 1) / (1 + 0.05 * c('harvest') + 0.25 * c('fleece')),
    farm: (has('plough') ? 0.8 : 1) / (1 + 0.05 * c('harvest') + 0.25 * c('fleece') + (has('irrigation') ? 0.15 : 0)),
    carry: (has('basket') ? 5 : 0) + (has('wheelbarrow') ? 3 : 0),
    vspeed: (has('kalamani') ? 1.15 : 1) * (has('wheelbarrow') ? 1.1 : 1),
    milSpeed: 1 + 0.05 * c('swift') + (has('banners') ? 0.05 : 0),
    cavSpeed: 1 + 0.15 * c('riders'),
    bdmg: (has('masonry') ? 0.8 : 1) * Math.pow(0.9, c('masons')),
    build: 1 + 0.25 * c('quickbuild'),
    towerAtk: 1 + 0.6 * c('firearrows'),
    tithe: c('tithe'),
    anydrop: c('anydrop') > 0,
    regen: c('tamar'),
    aura: has('prayer') ? 9 : 6,
    auraBoost: has('prayer') ? 1.8 : 1.5,
    heal: has('balm') ? 2 : 1,
    spikes: has('spikes'), burn: has('burnarrows'),
    bowRange: (has('longbow1') ? 1 : 0) + (has('longbow2') ? 1 : 0),
  };
}

// box rewards (picked from 3 mystery boxes)
export const BOX_REWARDS = [
  { k: 'villagers', n: 5, w: 30 }, { k: 'soldiers', n: 10, w: 20 }, { k: 'building', n: 1, w: 20 },
  { k: 'res', res: { f: 300, w: 300, g: 150, s: 150 }, w: 30 }, { k: 'shield', n: 15, w: 15 },
  { k: 'reveal', n: 120, w: 15 }, { k: 'deco', n: 1, w: 12 }, { k: 'coins', n: 1, w: 6 }, { k: 'coins', n: 2, w: 3 },
];

// market: gold price for 100 units, shared by all players, moves with trading
export const MARKET = { base: { f: 30, w: 30, s: 40 }, sellCut: 0.7, step: 0.03, min: 8, max: 300 };

export const COLORS = ['#d33c3c', '#2f6fd6', '#e0b424', '#2fae5a', '#9b4fd1', '#e07a24', '#1fb8c4', '#e05aa8',
  '#7a5230', '#f0f0f0', '#4a4a4a', '#9acd32', '#ff8c69', '#5b8db8', '#c0a060', '#8b0000'];
