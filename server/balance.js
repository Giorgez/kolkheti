// 2.3 — every new balance number in one place (server and browser both read this file: /balance.js).
// Change a value, restart the server (pm2 restart kolkheti), reload the page.
export const BAL = {
  // A3 moat
  moatBoatSpeed: 0.5,                 // boats inside a moat move at this share of their speed

  // B4 fortress upgrades (researched at a ციხე-სიმაგრე, in order 1 → 2 → 3)
  fort: {
    fort1: { cost: { w: 1200, s: 1500, g: 600 }, time: 90, bld: 10 },          // +10 building limit
    fort2: { cost: { f: 2000, w: 1500, s: 1500, g: 1200 }, time: 120, pop: 30 }, // +30 population limit (2.4: was 20)
    fort3: { cost: { f: 6000, w: 6000, s: 6000, g: 8000 }, time: 300 },        // რუკის გახსნა: the whole map explored
  },

  // 2.4 ხელი-ხელს ბანს (palace research): teammates may command your villagers and boats, fill your farms/mines, upgrade your towers
  teamHand: { cost: { f: 400, g: 300 }, time: 60 },

  // 2.4 level rewards 3–5
  royalStable: { level: 3, size: 3, hp: 1400, cost: { w: 500, g: 300 }, time: 60, limit: 1, cavTime: 0.7, cavArmor: 1,
    guard: { cost: { f: 600, g: 500 }, time: 60, atk: 5, armor: 5 } }, // სამეფო თავლა; 2.5.1 upgrade „სამეფო გვარდია“: cavalry in the დაცვა stance get +5 attack and +5 armor
  caravan: { level: 4, hp: 120, speed: 1.6, cost: { w: 150, g: 100 }, time: 30, max: 3, minDist: 40, goldPerTile: 0.8 },   // ქარავანი
  amirani: { level: 5, hp: 600, atk: 18, armor: 3, speed: 1.7, cost: { f: 800, g: 600 }, time: 60, respawnMin: 5, healR: 4, healPerSec: 2 }, // ამირანი

  // 2.5 level rewards 6 and 10
  tunnel: {                           // LVL 6: გვირაბი — one per player, never destroyed or removed, only its owner may use it
    level: 6, size: 2, hp: 3000, cost: { w: 800, s: 800, g: 400 }, time: 90, // the entrance: built by villagers near your buildings
    digSec: 120,                      // then the exit digs itself out for this long
    travelSec: 5,                     // units are underground this long (one way: entrance → exit)
    enemyDist: 10,                    // the exit must be at least this far from enemy buildings (tiles)
  },
  royalFlag: {                        // LVL 10: სამეფო დროშა — your buildings near it take less damage
    level: 10, size: 1, hp: 900, cost: { w: 300, g: 500 }, time: 60, limit: 1,
    radius: 12,                       // tiles around the flag
    dmgCut: 0.25,                     // 25% less damage = about +33% health for those buildings
  },

  // B7 server resets
  wipe: {
    geo1: { everyDays: 14 },          // GEO 1: every 14 days (Monday 00:00 Tbilisi time)
    geo2: null,                       // GEO 2: never
    backupsKept: 6,                   // world backups kept in server/data/backups
  },

  // B8 coin for destroying a town hall
  tcCoin: { coins: 1, minAgeMin: 30, perPairHours: 24, perDay: 10 }, // the hall must have stood 30 min; one per victim per day; at most 10 a day

  // B9 shards removed: what each old shard became
  shardToCoins: 2,

  // C5 ბანერი
  banner: { maxLen: 60, cost: { w: 40, g: 20 }, limit: 10 },

  // D10 XP and levels
  xp: {
    tcKill: 400,                      // destroying an enemy town hall (same anti-farm rules as the coin)
    survive: 120,                     // an attack on your town ends and your town hall still stands
    surviveMinDmg: 300,               // the attack must have done at least this much damage
    surviveQuietSec: 90,              // the attack counts as over after this long without new damage
    surviveCooldownMin: 15,           // at most one survived attack per this many minutes
    unit: 2,                          // per warrior trained (villagers and boats give nothing)
    curve: { base: 300, pow: 1.7 },   // XP needed to go from level L-1 to L = base * L^pow (total: L1 300, L2 1275, L3 3217 ...)
    maxLevel: 10,
  },

  // D11 level rewards
  lighthouse: {                       // LVL 1: შუქურა
    level: 1, size: 3, hp: 2500, cost: { s: 600, w: 300, g: 200 }, time: 120, limit: 1,
    sight: 26,                        // what it reveals around itself while lit (tiles)
    beamSpeed: 0.16,                  // 2.4: the beam turns this many radians a second (a full turn ≈ 40 s)
    beamHalf: 0.09,                   // half the beam's width (radians)
    beamLen: 230,                     // 2.5.1: the beam reaches this far (tiles) — about 30% of the map's width (768)
    freeMin: 60,                      // the first hour of light is free
    goldPerMin: 25,                   // then it burns this much gold per minute while lit
  },
  dragon: {                           // LVL 2: დრაკონი
    level: 2, size: 3, hp: 1800, limit: 1,
    flySec: 120,                      // longest flight
    cooldownSec: 300,                 // rest between flights (5 minutes)
    freeUses: 3,                      // the first 3 flights are free
    useCost: { f: 2500 },             // then each flight costs this
    speed: 3.2, breathEvery: 2.5, breathRange: 3, breathRadius: 1.6, sight: 14, // 2.4: it sees far from the air
    lineBreathEvery: 0.35, lineMax: 60, // 2.4 fly-by: a breath every 0.35 s along the line, line up to 60 tiles
    bldDmg: 0.20, unitDmg: 0.30,      // each breath: share of the target's full health
  },
};
// XP needed in total to reach a level (level 0 = 0)
export function xpForLevel(L) { let t = 0; for (let i = 1; i <= L; i++) t += Math.round(BAL.xp.curve.base * Math.pow(i, BAL.xp.curve.pow)); return t; }
export function levelOf(xp) { let L = 0; while (L < BAL.xp.maxLevel && xp >= xpForLevel(L + 1)) L++; return L; }
