// Authoritative world simulation for კოლხეთი.
import { W, H, T, PASSABLE, NAV, SPEED, RES_OF, CITIES, REGIONS, MAP_VERSION, generateMap, placeCluster, mulberry32, RES_AMOUNT } from './map.js';
import { findPath, stats as pathStats } from './pathfind.js';
import { KINDS, NAME_COLORS, Shop } from './shop.js';
import { Loot } from './loot.js';
import { FLOWERS, BAL, xpForLevel, levelOf } from './defs.js';
import { UNITS, BUILDINGS, UNIT_TYPES, BLD_TYPES, DECOS, RULES, COLORS, TECHS, TECH_LIST, TECH_AT, techMods, WILD, MILITARY_TYPES, CARDS, CARD_LIST, RARITY_WEIGHT, BOX_REWARDS, MARKET, EVENTS, SHOP, WEATHER, BOSSES, COIN_PACKS, WIPE_COINS } from './defs.js';

const BS = 16;                       // spatial bucket size (tiles)
const BW = Math.ceil(W / BS), BH = Math.ceil(H / BS);
const MILITARY = new Set(MILITARY_TYPES);
export const ACCOUNT_FIELDS = ['name', 'token', 'color', 'baseColor', 'admin', 'gsub', 'banned', 'owned', 'look', 'coins', 'bought', 'boxes', 'boxPending', 'boxCount', 'boxDay',
  'pity', 'streak', 'loginDay', 'dated', 'titles', 'vipUntil', 'pass', 'decoTokens', 'decoExtra', 'puStore', 'instant', 'fireworks', 'nameCol', 'townName', 'shopReq', 'bonusBoxes',
  'suggN', 'suggDay', 'prevNames', 'adDay', 'adAt', 'cgWins', 'cgWeek', 'matchId', 'pass_', 'servers'];
export const NATURE = -1, BANDITS = -2, BOSS = -3, CAPITAL = -4; // system players (CAPITAL: Tbilisi's garrison)
const WALLSET = new Set(['wall', 'gate', 'fence', 'palisade']);
const cleanText = (s, n) => String(s || '').replace(/[<>&"'`\\|]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const rewardStr = (r) => r.k + (r.n ? ':' + r.n : '') + (r.item ? ':' + r.item : '') + (r.d ? ':' + r.d : '') + (r.pu ? ':' + r.pu : '') + (r.box ? ':' + r.box : '') + (r.dupe ? '(dupe)' : '');
const WILD_TARGET = { deer: 140, boar: 50, wolf: 40, bear: 14 }; // 2.1: bandits live in camps (campTick) instead of roaming
const TAMEABLE = new Set(['deer', 'boar']);
let errLogT = 0;
const logErr = (e) => { if (Date.now() - errLogT > 60000) { errLogT = Date.now(); console.error('sim error', e && e.stack || e); } };
const ST = { idle: 0, move: 1, gather: 2, ret: 3, build: 4, attack: 5, heal: 6, board: 7 };

export class Game {
  constructor() {
    this.players = new Map();          // id -> player
    this.tokens = new Map();           // token -> id
    this.shop = new Shop(null); this.loot = new Loot(null); // the server replaces these with the saved ones
    this.ents = new Map();
    this.nextId = 1;
    this.nextPid = 1;
    this.events = [];                  // positional events this tick
    this.tileChanges = [];
    this.pathQueue = [];
    this.time = 0; this.rocks = [];
    this.cityOwner = CITIES.map(() => 0);
    this.teams = new Map(); this.nextTeam = 1;
    this.market = { ...MARKET.base }; this.offers = []; this.nextOffer = 1;
    this.addSystemPlayers();
    this.newWorld(Math.floor(Math.random() * 1e9));
  }

  addSystemPlayers() {
    for (const [id, name, color] of [[NATURE, 'nature', '#8a7a5a'], [BANDITS, 'bandits', '#3a3a3a'], [BOSS, 'enemy', '#9c2a24'], [CAPITAL, 'capital', '#c9a227']]) { // shown as KA.sys[name]
      if (this.players.has(id)) { this.players.get(id).name = name; continue; }
      this.players.set(id, { id, name, color, sys: true, res: { f: 0, w: 0, g: 0, s: 0 }, pop: 0, popCap: 1e9, nb: 0, kills: 0, glory: 0, protUntil: 0, defeated: false, tech: [], cards: [], mods: techMods([]) });
    }
  }


  // ---------- Tbilisi: the NPC capital (public world only; set up by the server) ----------
  // Walls with four openings, four towers, a palace and a garrison that belongs to the system player CAPITAL.
  // Breaking the palace captures the city: the palace, towers and garrison then serve the new holder (allies()).
  setupCapital() {
    const rg = REGIONS.find(r => r.id === 'tbilisi'); if (!rg) return null;
    const R = 7, ok = (x, y) => { const t = this.tiles[y * W + x]; return (t === T.GRASS || t === T.HILL || t === T.SAND) && !this.occ[y * W + x]; };
    let best = null, bestN = -1;
    for (let dy = -14; dy <= 14; dy += 2) for (let dx = -18; dx <= 18; dx += 2) {
      const cx = rg.x + dx, cy = rg.y + dy; if (cx < R + 3 || cy < R + 3 || cx >= W - R - 3 || cy >= H - R - 3) continue;
      let core = true; for (let y = cy - 3; y <= cy + 2 && core; y++) for (let x = cx - 3; x <= cx + 2 && core; x++) if (!ok(x, y)) core = false;
      if (!core) continue;
      let n = 0; for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) if (ok(x, y)) n++;
      n -= (Math.abs(dx) + Math.abs(dy)) * 2; // prefer the middle of the region
      if (n > bestN) { bestN = n; best = [cx, cy]; }
    }
    if (!best) return null;
    const [cx, cy] = best, sp = this.players.get(CAPITAL);
    const palace = this.createBuilding(sp, 'palace', cx - 2, cy - 2, true); palace.cap = 1;
    for (let k = -R; k <= R; k++) for (const [x, y] of [[cx + k, cy - R], [cx + k, cy + R], [cx - R, cy + k], [cx + R, cy + k]]) {
      if (Math.abs(k) <= 1) continue; // an opening in the middle of each side
      if (ok(x, y)) { const w = this.createBuilding(sp, Math.abs(k) === R ? 'tower' : 'wall', x, y, true); w.cap = 1; }
    }
    this.capital = { x: cx, y: cy, holder: 0, since: Date.now(), palace: palace.id, nextUnit: 0, nextPay: Date.now() + RULES.capital.payEvery * 1e3 };
    for (let k = 0; k < RULES.capital.garrison; k++) this.capitalUnit();
    return this.capital;
  }
  capitalUnit() {
    const c = this.capital, pal = c && this.ents.get(c.palace); if (!pal) return;
    const types = RULES.capital.units, n = [...this.ents.values()].filter(e => e.k === 'u' && e.owner === CAPITAL).length;
    const u = this.spawnUnitNear(pal, types[n % types.length]); if (u) { u.cap = 1; u.stance = 0; }
  }
  capitalTick(now) {
    const c = this.capital; if (!c) return;
    const pal = this.ents.get(c.palace); if (!pal) { this.capital = null; return; }
    let n = 0;
    for (const e of this.ents.values()) {
      if (e.k !== 'u' || e.owner !== CAPITAL) continue; n++;
      if (e.st === ST.idle && Math.hypot(e.x - c.x, e.y - c.y) > RULES.capital.leash) this.setMove(e, c.x + (Math.random() * 6 - 3), c.y + (Math.random() * 6 - 3)); // back home
    }
    if (c.holder) for (const e of this.ents.values()) if (e.cap && e.k === 'b') { const mx = BUILDINGS[e.type].hp; if (e.hp < mx) e.hp = Math.min(mx, e.hp + mx / 60); } // the holder's city mends in about a minute
    if (n < RULES.capital.garrison && now >= c.nextUnit) { c.nextUnit = now + RULES.capital.respawnSec * 1e3; this.capitalUnit(); }
    if (now >= c.nextPay) {
      c.nextPay = now + RULES.capital.payEvery * 1e3;
      const h = this.players.get(c.holder);
      if (h && !h.defeated) { for (const [k, v] of Object.entries(RULES.capital.pay)) h.res[k] += v; }
      else if (c.holder) { c.holder = 0; this.capNews = { holder: 0 }; } // the holder fell: the city stands alone again
    }
  }
  captureCapital(pal, by) {
    const c = this.capital, p = this.players.get(by);
    if (!c || !p || p.sys || by === c.holder) { pal.hp = 1; return; }
    c.holder = by; c.since = Date.now();
    pal.hp = BUILDINGS.palace.hp * RULES.capital.keepHp;
    for (const e of this.ents.values()) if (e.cap && e.k === 'b' && e.hp < BUILDINGS[e.type].hp * 0.3) e.hp = BUILDINGS[e.type].hp * 0.3;
    for (const e of this.ents.values()) if (e.k === 'u' && e.owner === CAPITAL && e.target) { e.target = 0; e.st = ST.idle; } // the garrison changes sides
    this.capNews = { holder: by, name: p.name, color: p.color };
    this.events.push({ e: 'capital', o: by });
  }

  // ---------- world setup ----------
  newWorld(seed) {
    this.seed = seed;
    const { tiles, res } = generateMap(seed);
    this.tiles = tiles; this.res = res;
    this.occ = new Int32Array(W * H);
    this.gateOwner = new Int32Array(W * H); this.moatOwner = new Int32Array(W * H);
    this.walkCache = new Map();
    this.auraB = new Set(); // finished wells and campfires
    this.land = null;
    if (!this.wx) this.wx = { k: 'clear', until: 0, ang: 0, forced: false }; // clear sky after start
    this.buckets = Array.from({ length: BW * BH }, () => new Set());
    this.ents.clear(); this.capital = null; this.camps = [];
    this.cityOwner = CITIES.map(() => 0);
    this.rnd = mulberry32(seed ^ 0x5eed);
  }

  walk = (i) => PASSABLE[this.tiles[i]] === 1 && this.occ[i] === 0;
  computeLand() { // which land area (island, enclosed valley) each walkable tile belongs to; buildings are ignored
    const n = W * H, c = this.land = new Int32Array(n), st = new Int32Array(n);
    let id = 0;
    for (let i = 0; i < n; i++) {
      if (c[i] || !PASSABLE[this.tiles[i]]) continue;
      id++; let sp = 0; st[sp++] = i; c[i] = id;
      while (sp) {
        const j = st[--sp], x = j % W;
        if (x > 0 && !c[j - 1] && PASSABLE[this.tiles[j - 1]]) { c[j - 1] = id; st[sp++] = j - 1; }
        if (x < W - 1 && !c[j + 1] && PASSABLE[this.tiles[j + 1]]) { c[j + 1] = id; st[sp++] = j + 1; }
        if (j >= W && !c[j - W] && PASSABLE[this.tiles[j - W]]) { c[j - W] = id; st[sp++] = j - W; }
        if (j < n - W && !c[j + W] && PASSABLE[this.tiles[j + W]]) { c[j + W] = id; st[sp++] = j + W; }
      }
    }
  }
  canReach(u, x, y, size, again = true) { // can this walker get next to the footprint at all?
    if (!this.land) { this.computeLand(); this.landAt = Date.now(); }
    const a = this.land[Math.floor(u.y) * W + Math.floor(u.x)]; if (!a) return true;
    for (let yy = y - 1; yy <= y + size; yy++) for (let xx = x - 1; xx <= x + size; xx++) {
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      if (this.land[yy * W + xx] === a) return true;
    }
    if (again && Date.now() - (this.landAt || 0) > 5000) { this.land = null; return this.canReach(u, x, y, size, false); } // trees may have been cut since: look again
    return false;
  }
  sail = (i) => NAV[this.tiles[i]] === 1 && this.occ[i] === 0; // boats
  walkOf(u) { return UNITS[u.type].naval ? this.sail : this.walkFor(u.owner); }
  // per-player walkability: your own gates are open for you
  walkFor(owner) {
    let f = this.walkCache.get(owner);
    if (!f) {
      const p = this.players.get(owner), team = p && p.team ? this.teams.get(p.team) : null;
      const mates = team ? new Set(team.members) : new Set([owner]);
      f = (i) => PASSABLE[this.tiles[i]] === 1 && (this.occ[i] === 0 || (this.gateOwner[i] !== 0 && mates.has(this.gateOwner[i])));
      this.walkCache.set(owner, f);
    }
    return f;
  }

  // ---------- players ----------
  // ---------- accounts (2.1): one account, a separate town on each server ----------
  // Fields in ACCOUNT_FIELDS live on the shared account; a world player only points at them.
  static linkAccount(p, acc) {
    for (const k of ACCOUNT_FIELDS) {
      const d = Object.getOwnPropertyDescriptor(p, k);
      if (d && 'value' in d) { if (acc[k] === undefined && d.value !== undefined) acc[k] = d.value; delete p[k]; }
      Object.defineProperty(p, k, { get() { return acc[k]; }, set(v) { acc[k] = v; }, enumerable: false, configurable: true });
    }
    Object.defineProperty(p, 'acc', { value: acc, enumerable: false, configurable: true });
    return p;
  }
  static guardRes(p) { // 2.2.2: a resource can never become NaN/Infinity (it used to stick forever and block building); the first bad write is logged with its source
    const r = p.res, v = {};
    for (const k of ['f', 'w', 'g', 's']) {
      v[k] = Number.isFinite(+r[k]) ? +r[k] : 0;
      Object.defineProperty(r, k, { get: () => v[k], set: (x) => { if (Number.isFinite(x)) v[k] = x; else if (!Game._resLog || Game._resLog < 20) { Game._resLog = (Game._resLog || 0) + 1; console.warn(`[res] ${p.name}: bad ${k} = ${x}`, new Error().stack.split('\n').slice(2, 6).join(' | ')); } }, enumerable: true, configurable: true });
    }
    Object.defineProperty(r, '__g', { value: 1, enumerable: false });
  }
  static notifyQueue(p) { // 2.2: several messages in one moment are no longer lost — each is sent in turn
    if (Object.getOwnPropertyDescriptor(p, 'notify')?.get) return;
    const q = []; delete p.notify;
    Object.defineProperty(p, 'notify', { get: () => q[0] || null, set: (v) => { if (v == null) q.shift(); else if (!q.some(o => o.e === v.e && o.b === v.b && o.e !== 'gotGift') && q.length < 6) q.push(v); else if (q.length && q[q.length - 1].e === v.e) q[q.length - 1] = v; }, enumerable: false, configurable: true });
  }
  playerFor(acc) { // this world's player for an account (made on first visit)
    let p = this.players.get(acc.id);
    if (!p) {
      p = { id: acc.id, res: { ...RULES.startRes }, pop: 0, popCap: 0, nb: 0, kills: 0, glory: 0, protUntil: 0, defeated: true, online: false,
        lastAttackWarn: 0, home: null, tech: [], cards: [], mods: techMods([]), team: 0, tcKills: 0, tcCount: 0 };
      Game.notifyQueue(p); this.players.set(acc.id, p);
    }
    if (!p.acc) Game.linkAccount(p, acc);
    return p;
  }
  findByName(name) { const n = name.toLowerCase(); for (const p of this.players.values()) if (!p.sys && p.name.toLowerCase() === n) return p; return null; }

  addPlayer(name, token) {
    const id = this.nextPid++;
    const p = {
      id, name, token, color: COLORS[(id - 1) % COLORS.length],
      res: { ...RULES.startRes }, pop: 0, popCap: 0, nb: 0,
      kills: 0, glory: 0, protUntil: 0, defeated: true, online: false,
      lastAttackWarn: 0, home: null, tech: [], cards: [], mods: techMods([]), team: 0, tcKills: 0, tcCount: 0,
    };
    Game.notifyQueue(p); this.players.set(id, p);
    this.tokens.set(token, id);
    return p;
  }

  spawnPlayer(p, region) {
    const spot = this.findSpawn(region);
    if (!spot) return false;
    const [sx, sy] = spot;
    p.res = { ...RULES.startRes }; if (p.adBonus) { for (const k in p.res) p.res[k] = Math.round(p.res[k] * 1.5); p.adBonus = 0; } // watched an ad after defeat
    p.tech = []; p.researching = []; p.cards = []; p.cardOffers = []; p.mods = techMods([]); p.decayAt = 0; p.freeBuilds = 0;
    p.protUntil = Date.now() + RULES.protectionMin * 60e3;
    p.defeated = false;
    // guarantee fair starting resources
    const r = this.rnd;
    const near = (dx, dy, type, n) => placeCluster(this.tiles, sx + dx, sy + dy, type, n, r);
    near(-5, 2, T.BERRY, 7); near(6, -4, T.GOLD, 6); near(-4, -6, T.STONE, 5);
    if (!this.countNear(sx, sy, 10, T.FOREST)) for (let k = 0; k < 4; k++) near(7, 5 + k, T.FOREST, 8);
    for (let y = sy - 9; y <= sy + 9; y++) for (let x = sx - 9; x <= sx + 9; x++) {
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const i = y * W + x;
      if (RES_AMOUNT[this.tiles[i]] && this.res[i] === 0) { this.res[i] = RES_AMOUNT[this.tiles[i]]; this.tileChanges.push([i, this.tiles[i]]); }
    }
    const tc = this.createBuilding(p, 'tc', sx - 1, sy - 1, true);
    for (let k = 0; k < RULES.startVillagers; k++) this.spawnUnitNear(tc, 'villager');
    p.home = [sx, sy];
    return true;
  }

  countNear(cx, cy, r, type) {
    let n = 0;
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++)
      if (x >= 0 && y >= 0 && x < W && y < H && this.tiles[y * W + x] === type) n++;
    return n;
  }

  findSpawn(region) {
    const tcs = [...this.ents.values()].filter(e => e.k === 'b' || (e.k === 'u' && e.owner === BANDITS));
    const rg = REGIONS.find(r => r.id === region && !(this.capital && r.id === 'tbilisi'));
    // a chosen region is searched first (within ~45 tiles of its centre); otherwise / then the whole map
    for (const area of rg ? [rg, null] : [null]) for (const spacing of [30, 24, 18, 13, 10]) {
      for (let tries = 0; tries < (area ? 500 : 1500); tries++) {
        const x = area ? Math.round(area.x + (Math.random() * 2 - 1) * 45) : 8 + Math.floor(Math.random() * (W - 16));
        const y = area ? Math.round(area.y + (Math.random() * 2 - 1) * 30) : 8 + Math.floor(Math.random() * (H - 16));
        if (x < 8 || y < 8 || x >= W - 8 || y >= H - 8) continue;
        let ok = true;
        const ar = spacing > 12 ? 4 : 3;
        for (let dy = -ar; dy <= ar && ok; dy++) for (let dx = -ar; dx <= ar && ok; dx++) {
          const i = (y + dy) * W + x + dx;
          const t = this.tiles[i];
          if (!(t === T.GRASS || t === T.HILL || t === T.SAND) || this.occ[i]) ok = false;
        }
        if (!ok) continue;
        for (const b of tcs) if (Math.hypot(b.x - x, b.y - y) < spacing) { ok = false; break; }
        if (this.capital && Math.hypot(this.capital.x - x, this.capital.y - y) < 26) continue; // nobody starts inside Tbilisi
        if (!ok) continue;
        if (spacing >= 18 && this.countNear(x, y, 14, T.FOREST) < 15) continue;
        return [x, y];
      }
    }
    return null;
  }

  isProt(pid) { const p = this.players.get(pid); const n = Date.now(); return !!p && !p.sys && (p.protUntil > n || (p.truceUntil || 0) > n); }
  protLeft(p) { return Math.max(0, Math.max(p.protUntil || 0, p.truceUntil || 0) - Date.now()); }
  cmdTruce(p, id) {
    const b = this.ents.get(id), now = Date.now();
    if (!b || b.owner !== p.id || !BUILDINGS[b.type].truce || b.progress < 1) return { err: 'bad' };
    if (now - (p.lastFight || 0) < RULES.truceCooldownMin * 60e3) return { err: 'inFight' };
    if (p.res.g < RULES.truceGold) return { err: 'noRes' };
    p.res.g -= RULES.truceGold;
    p.truceUntil = Math.max(now, p.truceUntil || 0) + RULES.truceMin * 60e3;
    this.events.push({ e: 'truce', x: b.x + 0.5, y: b.y + 0.5 });
    return { ack: 'truce' };
  }
  breakTruce(p) { if ((p.truceUntil || 0) > Date.now()) { p.truceUntil = 0; p.notify = { e: 'truceBroken' }; } }
  allies(a, b) {
    if (a === b) return true;
    if (a < 0 && b < 0) return true; // animals and bandits leave each other alone
    if (a === CAPITAL || b === CAPITAL) { const h = this.capital && this.capital.holder, o = a === CAPITAL ? b : a; if (!h || o <= 0) return false; if (o === h) return true; const ph = this.players.get(h), po = this.players.get(o); return !!(ph && po && ph.team && ph.team === po.team); }
    const pa = this.players.get(a), pb = this.players.get(b);
    return !!(pa && pb && pa.team && pa.team === pb.team);
  }
  hostile(a, b) {
    if (this.allies(a, b)) return false;
    if (a === BOSS && b > 0 && !(this.players.get(b) || {}).online) return false; // bosses leave offline players alone (#10)
    if (a === BOSS && this.boss && b === this.boss.target) return true;
    if (a === BANDITS && b > 0 && (this.players.get(b) || {}).raid) return true; // a practice raid the player bought
    if (a === BOSS && this.boss && !this.boss.target && b > 0 && !(this.players.get(b) || {}).sys) return true; // an untargeted invasion is the admin's event: it ignores newcomer protection
    if (a === CAPITAL) return true; // Tbilisi's garrison and towers defend against everyone (newcomers start far away)
    if (b < 0) return true; // hunting animals / fighting bandits is always allowed
    return !this.isProt(a) && !this.isProt(b);
  }
  modsOf(p) { return techMods(p.tech || [], p.cards || []); }
  // full stats of one entity with the sources of every bonus (for the info panel; enemies included)
  // ---------- events (started by the admin) ----------
  evOn(k) { return this.event && this.event.k === k && this.event.until > Date.now(); }
  evScore(p, n) { if (this.event && this.event.until > Date.now() && p && !p.sys) this.event.scores[p.id] = (this.event.scores[p.id] || 0) + n; }
  startEvent(k, min, opt = {}) {
    if (!EVENTS[k]) return { err: 'bad' };
    if (EVENTS[k].boss && (opt.where || 'player') === 'player') { // check the target before anything is torn down
      const t = this.players.get(+opt.target);
      if (!t || t.sys || t.defeated || !t.home) return { err: 'noTarget' };
    }
    if (this.event) this.endEvent(true);
    this.event = { k, until: Date.now() + (min || EVENTS[k].min) * 60e3, scores: {}, wave: 0 };
    let where = null;
    if (EVENTS[k].boss) {
      const r = this.startBoss(k, opt);
      if (r.err) { this.event = null; return r; }
      where = r.where;
    }
    if (k === 'fleece') { // the golden ram appears somewhere wild; everyone is told the nearest city
      const spot = this.wildSpot() || [Math.floor(W / 2), Math.floor(H / 2)];
      const ram = this.createUnit(this.players.get(NATURE), 'goldram', spot[0] + 0.5, spot[1] + 0.5); ram.hx = spot[0]; ram.hy = spot[1];
      this.event.ram = ram.id;
      let best = null, bd = 1e9; CITIES.forEach((c, i) => { const d = Math.hypot(c.x - spot[0], c.y - spot[1]); if (d < bd) { bd = d; best = i; } });
      where = best;
    }
    if (k === 'bandits') this.banditWave();
    const tgt = this.boss && this.boss.target ? this.players.get(this.boss.target) : null;
    this.eventNews = { e: 'start', k, until: this.event.until, where, target: tgt ? tgt.name : null, str: this.boss ? this.boss.str : 0, region: this.boss ? this.boss.region : null, spots: this.boss ? this.boss.homes.map(h => [h[0], h[1]]) : null };
    return { ack: 'event' };
  }
  banditWave() { // a band of 5 bandits marches on every active town
    this.event.wave++;
    const band = this.players.get(BANDITS);
    for (const p of this.players.values()) {
      if (p.sys || p.defeated || !p.home || !p.online) continue;
      let x = -1, y = -1;
      for (let tries = 0; tries < 20; tries++) {
        const a = Math.random() * 6.28, r = 12 + Math.random() * 6, tx = Math.floor(p.home[0] + Math.cos(a) * r), ty = Math.floor(p.home[1] + Math.sin(a) * r);
        if (tx >= 2 && ty >= 2 && tx < W - 2 && ty < H - 2 && this.walk(ty * W + tx)) { x = tx; y = ty; break; }
      }
      if (x < 0) continue;
      const tc = [...this.bset(p)].map(id => this.ents.get(id)).find(b => b && b.type === 'tc');
      for (let k = 0; k < 5; k++) { const u = this.createUnit(band, 'bandit', x + 0.5 + (k % 3) * 0.6, y + 0.5 + Math.floor(k / 3) * 0.6); u.hx = x; u.hy = y; u.raid = 1; if (tc) this.setAttack(u, tc); }
    }
  }
  endEvent(silent = false) {
    const ev = this.event; if (!ev) return; this.event = null;
    if (ev.ram && this.ents.has(ev.ram)) this.removeEnt(this.ents.get(ev.ram));
    let won = true, gold = 0;
    if (this.boss) { const b = this.boss; won = !!b.lordDown || b.ids.size === 0; gold = b.gold; this.endBoss(); }
    const top = won ? Object.entries(ev.scores).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, ev.k === 'fleece' ? 1 : 3) : [];
    const winners = [];
    for (const [id] of top) {
      const p = this.players.get(+id); if (!p) continue;
      if (!this.giveBox(p, this.loot ? this.loot.sourceType(ev.boss || EVENTS[ev.k].boss ? 'boss' : 'event') : '', ev.k)) p.bonusBoxes = (p.bonusBoxes || 0) + 1;
      (p.cardOffers = p.cardOffers || []).push(this.rollCards());
      if (gold) p.res.g += gold;
      this.giveTitle(p, 'ev_' + ev.k);
      winners.push(p.name);
    }
    if (!silent) this.eventNews = { e: 'end', k: ev.k, winners, lost: !won };
  }

  // ---------- boss armies ----------
  bossSpawnSpot(b, tp) { // a walkable spot outside the target's town, in the boss's direction
    const B = BOSSES[b.k], [hx, hy] = tp.home, n = Math.hypot(B.dir[0], B.dir[1]);
    const dx = B.dir[0] / n, dy = B.dir[1] / n;
    const ok = (x, y) => x >= 2 && y >= 2 && x < W - 2 && y < H - 2 && this.walk(y * W + x);
    let dist = B.edge ? 90 : 30;
    if (B.edge) { while (dist > 30 && !ok(Math.floor(hx + dx * dist), Math.floor(hy + dy * dist))) dist -= 4; }
    for (let r = 0; r < 25; r++) for (let k = 0; k < 16; k++) {
      const a = k / 16 * 6.28, x = Math.floor(hx + dx * dist + Math.cos(a) * r), y = Math.floor(hy + dy * dist + Math.sin(a) * r);
      if (ok(x, y)) return [x, y];
    }
    return null;
  }
  // T1: where the army appears — random spot (default), a spot picked on the map, a region, or a player's town
  freeSpot(cx, cy, r0, r1, minTC = 25) { // walkable, on the main land, at least minTC tiles from every town hall
    if (!this.land) this.computeLand();
    const tcs = [...this.ents.values()].filter(e => e.k === 'b' && e.type === 'tc');
    const mainLand = this.mainLand();
    for (let tries = 0; tries < 400; tries++) {
      const a = Math.random() * 6.283, r = r0 + Math.random() * (r1 - r0), x = Math.floor(cx + Math.cos(a) * r), y = Math.floor(cy + Math.sin(a) * r);
      if (x < 3 || y < 3 || x >= W - 3 || y >= H - 3 || !this.walk(y * W + x) || this.land[y * W + x] !== mainLand) continue;
      if (tcs.some(t => Math.hypot(t.x + 1.5 - x, t.y + 1.5 - y) < minTC)) continue;
      return [x, y];
    }
    return null;
  }
  mainLand() { if (this._mainLand && this._mainLandOf === this.land) return this._mainLand; const cnt = new Map(); for (const v of this.land) if (v) cnt.set(v, (cnt.get(v) || 0) + 1); let best = 0, bn = 0; for (const [k, n] of cnt) if (n > bn) { bn = n; best = k; } this._mainLand = best; this._mainLandOf = this.land; return best; }
  startBoss(k, opt) {
    const where = opt.where || 'player', groups = Math.max(1, Math.min(5, opt.groups | 0 || 1));
    const B = BOSSES[k], bp = this.players.get(BOSS);
    let tp = null, homes = [], region = null;
    if (where === 'player') {
      tp = this.players.get(+opt.target);
      if (!tp || tp.sys || tp.defeated || !tp.home) return { err: 'noTarget' };
      const first = this.bossSpawnSpot({ k }, tp); if (!first) return { err: 'noSpot' };
      homes.push(first); for (let g = 1; g < groups; g++) { const s2 = this.freeSpot(tp.home[0], tp.home[1], 25, 45, 12) || first; homes.push(s2); }
    } else {
      let cx, cy, r0 = 0, r1 = 30;
      if (where === 'map') { cx = +opt.x; cy = +opt.y; r1 = 8; if (!Number.isFinite(cx) || !Number.isFinite(cy)) return { err: 'noSpot' }; }
      else if (where === 'region') { const R = REGIONS.find(r => r.id === opt.region); if (!R) return { err: 'noSpot' }; cx = R.x; cy = R.y; region = R.id; r1 = 30; }
      else { cx = W / 2; cy = H / 2; r1 = Math.max(W, H) / 2; } // random: anywhere on the main land
      for (let g = 0; g < groups; g++) {
        const s2 = (where === 'random' ? this.freeSpot(cx, cy, 0, r1) : this.freeSpot(homes[0] ? homes[0][0] : cx, homes[0] ? homes[0][1] : cy, g ? 6 : r0, g ? 20 : r1, where === 'map' ? 0 : 25)) || this.freeSpot(cx, cy, 0, r1 + 20, 10);
        if (s2) homes.push(s2);
      }
      if (!homes.length) return { err: 'noSpot' };
    }
    if (!region) { let bd = 1e9; for (const R of REGIONS) { const d = Math.hypot(R.x - homes[0][0], R.y - homes[0][1]); if (d < bd) { bd = d; region = R.id; } } }
    bp.color = B.color;
    this.boss = { k, target: tp ? tp.id : 0, str: Math.max(1, Math.min(5, opt.str | 0 || 2)), gold: Math.max(0, Math.min(100000, opt.gold | 0)), ids: new Set(), lord: 0, waves: 0, waveAt: 0, home: homes[0], homes, region };
    this.bossWave(true);
    const ref = tp ? tp.home : homes[0];
    let wc = null, bd = 1e9; CITIES.forEach((c, i) => { const d = Math.hypot(c.x - ref[0], c.y - ref[1]); if (d < bd) { bd = d; wc = i; } });
    return { where: wc };
  }
  bossWave(first = false) {
    const b = this.boss; if (!b) return;
    const B = BOSSES[b.k], bp = this.players.get(BOSS), homes = b.homes || [b.home];
    homes.forEach(([x, y], gi) => {
      const list = [];
      if (first && gi === 0) list.push(B.lord);
      if (first && gi === 0 && B.dragon && b.str >= B.dragon) list.push('veshapi');
      for (let s = 0; s < b.str; s++) for (const [t, n] of Object.entries(B.mix)) for (let i = 0; i < n; i++) list.push(t);
      let k = 0;
      for (const t of list) {
        const a = k * 2.4, r = 0.6 * Math.sqrt(k); k++;
        let ux = x + 0.5 + Math.cos(a) * r, uy = y + 0.5 + Math.sin(a) * r;
        if (!this.walk(Math.floor(uy) * W + Math.floor(ux))) { ux = x + 0.5; uy = y + 0.5; }
        const u = this.createUnit(bp, t, ux, uy); u.bhome = [x, y];
        b.ids.add(u.id); if (UNITS[t].lord && !b.lord) b.lord = u.id;
      }
      this.events.push({ e: 'horn', x: x + 0.5, y: y + 0.5 });
    });
    b.waves++; b.waveAt = this.time;
    this.bossNews = { e: 'wave', n: b.waves };
  }
  bossTick() { // every second: idle boss soldiers look for something to burn near the target town
    const b = this.boss; if (!b) return;
    if (b.lordDown) { this.endEvent(); return; }
    if (b.ids.size === 0 && b.waves > 0 && !b.retreat) { this.endEvent(); return; }
    const B = BOSSES[b.k], tp = this.players.get(b.target);
    if (B.waves && !b.retreat && b.waves < b.str + 1 && this.time - b.waveAt > 180) this.bossWave();
    for (const id of b.ids) {
      const u = this.ents.get(id); if (!u) { b.ids.delete(id); continue; }
      const hm = u.bhome || b.home;
      if (b.retreat) { // march home, vanish there
        if (Math.hypot(u.x - hm[0], u.y - hm[1]) < 3) { this.removeEnt(u, 0, true); continue; }
        if (u.st !== ST.move) this.setMove(u, hm[0] + 0.5, hm[1] + 0.5);
        continue;
      }
      if (u.ctlT > this.time) continue; // the admin is steering this one
      if (u.st === ST.attack) continue;
      const t = this.bossTarget(u, tp);
      if (t) { this.setAttack(u, t); continue; }
      if (u.st === ST.move) continue;
      if (tp && tp.home) this.setMove(u, tp.home[0] + 1.5 + (Math.random() - 0.5) * 8, tp.home[1] + 1.5 + (Math.random() - 0.5) * 8);
      else { // no chosen target: march on the nearest town it may attack (never burns the town hall itself)
        const tc = this.nearestTownFor(u);
        if (tc) this.setMove(u, tc.x + 1.5 + (Math.random() - 0.5) * 10, tc.y + 1.5 + (Math.random() - 0.5) * 10);
      }
    }
    if (b.retreat && b.ids.size === 0) { this.endEvent(); }
  }
  nearestTownFor(u) {
    if (!u.townT || this.time - u.townT > 20) { u.townT = this.time; let best = null, bd = 1e9;
      for (const e of this.ents.values()) if (e.k === 'b' && e.type === 'tc' && this.hostile(BOSS, e.owner)) { const d = Math.hypot(e.x - u.x, e.y - u.y); if (d < bd) { bd = d; best = e; } }
      u.townId = best ? best.id : 0; }
    return this.ents.get(u.townId);
  }
  bossTarget(u, tp) { // nearest enemy unit, else nearest non-town-hall building, within sight
    const r = UNITS[u.type].sight + 2;
    let best = null, bd = 1e9;
    this.query(u.x - r, u.y - r, u.x + r, u.y + r, (e) => {
      if (e.owner <= 0 || !this.hostile(BOSS, e.owner)) return;
      if (e.k === 'b' && BUILDINGS[e.type].tile) return;
      const d = this.distTo(u, e) + (e.k === 'b' ? (e.type === 'tc' ? 6 : 3) : 0); // the town hall last
      if (d < bd && d <= r) { bd = d; best = e; }
    });
    void tp;
    return best;
  }
  bossCmd(a, m) { // admin live control
    const b = this.boss; if (!b) return { err: 'noBoss' };
    if (a === 'retarget') { const t = this.players.get(+m.target); if (!t || t.sys || !t.home) return { err: 'noTarget' }; b.target = t.id; for (const id of b.ids) { const u = this.ents.get(id); if (u && !(u.ctlT > this.time)) { u.st = ST.idle; u.path = null; } } this.bossNews = { e: 'retarget', name: t.name }; return { ack: 'boss' }; }
    if (a === 'wave') { this.bossWave(); return { ack: 'boss' }; }
    if (a === 'retreat') { b.retreat = true; for (const id of b.ids) { const u = this.ents.get(id); if (u) { u.ctlT = 0; const hm = u.bhome || b.home; this.setMove(u, hm[0] + 0.5, hm[1] + 0.5); } } this.bossNews = { e: 'retreat' }; return { ack: 'boss' }; }
    if (a === 'gold') { b.gold = Math.max(0, Math.min(100000, m.gold | 0)); return { ack: 'boss' }; }
    return { err: 'bad' };
  }
  bossOrder(units, x, y, target) { // admin playing as the boss
    for (const u of units) u.ctlT = this.time + 45;
    if (target && target.owner > 0 && !(target.k === 'b' && target.type === 'tc')) { for (const u of units) this.setAttack(u, target); return { ack: 'attack' }; }
    const n = units.length, w = Math.ceil(Math.sqrt(n));
    units.forEach((u, i) => this.setMove(u, x + (i % w - w / 2) * 0.8, y + (Math.floor(i / w) - w / 2) * 0.8));
    return { ack: 'move' };
  }
  endBoss() {
    const b = this.boss; if (!b) return;
    for (const id of b.ids) { const u = this.ents.get(id); if (u) this.removeEnt(u, 0, true); }
    this.boss = null;
  }
  giveTitle(p, t) { p.titles = (p.titles || []).filter(x => x.until > Date.now() && x.t !== t); p.titles.push({ t, until: this.wipeAt || Date.now() + 7 * 864e5 }); }
  titleOf(p) { const l = (p.titles || []).filter(x => x.until > Date.now()); if (!l.length) return ''; const s1 = l.find(x => x.t[0] === 's'); return (s1 || l[l.length - 1]).t; }
  // ---------- suggestion box ----------
  cmdSuggest(p, kind, text) {
    text = String(text || '').replace(/[<>]/g, '').trim().slice(0, RULES.suggLen);
    if (text.length < 8) return { err: 'suggShort' };
    const day = new Date().toISOString().slice(0, 10);
    if (p.suggDay !== day) { p.suggDay = day; p.suggN = 0; }
    if (p.suggN >= RULES.suggPerDay) return { err: 'suggMany' };
    p.suggN++;
    this.sugg = this.sugg || [];
    this.sugg.push({ id: (this.suggId = (this.suggId || 0) + 1), by: p.id, name: p.name, kind: kind === 'bug' ? 'bug' : 'idea', text, at: Date.now(), st: 'new', likes: [] });
    if (this.sugg.length > 500) this.sugg = this.sugg.filter(x => x.st !== 'rejected').slice(-500);
    this.suggNews = true;
    return { ack: 'sugg' };
  }
  suggFor(p) { // public board (approved ideas) + your own entries
    const pub = (this.sugg || []).filter(x => x.kind === 'idea' && (x.st === 'planned' || x.st === 'done'));
    const mine = (this.sugg || []).filter(x => x.by === p.id && !pub.includes(x) && !x.hidden); // 2.4: entries the author removed are hidden
    const map = x => ({ id: x.id, name: x.name, kind: x.kind, text: x.text, at: x.at, st: x.st, likes: x.likes.length, liked: x.likes.includes(p.id), mine: x.by === p.id });
    return { pub: pub.sort((a, b) => b.likes.length - a.likes.length || b.at - a.at).slice(0, 80).map(map), mine: mine.slice(-20).reverse().map(map) };
  }
  cmdSuggHide(p, id) { const x = (this.sugg || []).find(s => s.id === id && s.by === p.id); if (x) x.hidden = true; } // 2.4: the author clears an entry from their list
  suggDel(ids) { const set = new Set(ids); const n = (this.sugg || []).length; this.sugg = (this.sugg || []).filter(x => !set.has(x.id)); return n - this.sugg.length; } // 2.4: admin deletes entries
  cmdLike(p, id) {
    const x = (this.sugg || []).find(s => s.id === id); if (!x || x.kind !== 'idea' || !(x.st === 'planned' || x.st === 'done')) return;
    const i = x.likes.indexOf(p.id); if (i >= 0) x.likes.splice(i, 1); else x.likes.push(p.id);
    return { ack: 'like' };
  }
  suggSet(id, st) { // admin: planned (= approved: author gets a gift box) / done / rejected
    const x = (this.sugg || []).find(s => s.id === id); if (!x || !['planned', 'done', 'rejected', 'new'].includes(st)) return { err: 'bad' };
    const was = x.st; x.st = st;
    const a = this.players.get(x.by);
    if (a && st === 'planned' && was === 'new' && x.kind === 'idea' && !x.rewarded) { x.rewarded = true; if (!this.giveBox(a, this.loot ? this.loot.sourceType('sugg') : '', 'sugg')) a.bonusBoxes = (a.bonusBoxes || 0) + 1; a.notify = { e: 'suggOk', text: x.text.slice(0, 60) }; this.suggAnn = { name: x.name, text: x.text.slice(0, 80) }; }
    if (a && st === 'planned' && x.kind === 'bug' && !x.rewarded) { x.rewarded = true; if (!this.giveBox(a, this.loot ? this.loot.sourceType('sugg') : '', 'sugg')) a.bonusBoxes = (a.bonusBoxes || 0) + 1; a.notify = { e: 'bugOk' }; }
    return { ack: 'sugg' };
  }
  // ---------- cosmetics shop ----------
  passOn(p) { return (p.vipUntil || 0) > Date.now(); }
  // ---------- coin shop (items come from server/shop.js, managed in Admin → მაღაზია) ----------
  shopItem(id) { return this.shop ? this.shop.get(id) : null; }
  cmdEquip(p, kind, item) {
    p.look = p.look || {};
    if (kind === 'fx') { // effects: switch one on or off
      const it = this.shopItem(item); if (!it || it.k !== 'fx' || !(p.owned || []).includes(item)) return { err: 'notOwned' };
      const l = new Set(p.look.fx || []); if (l.has(it.fx)) l.delete(it.fx); else l.add(it.fx); p.look.fx = [...l]; return { ack: 'equip' };
    }
    if (kind === 'namecol') { if (!(p.owned || []).includes('namecol')) return { err: 'notOwned' }; const c = NAME_COLORS[item | 0]; p.nameCol = item === null || item === '' ? null : c || null; return { ack: 'equip' }; }
    if (kind === 'mmflag') { if (!(p.owned || []).includes('mmflag')) return { err: 'notOwned' }; p.look.mm = !p.look.mm; return { ack: 'equip' }; }
    if (!['skin', 'banner', 'color', 'frame'].includes(kind)) return { err: 'bad' };
    if (item) {
      const passItem = item === 'ban_pass' || item === 'fr_pass', it = this.shopItem(item);
      if (passItem ? !this.passOn(p) : !(p.owned || []).includes(item) || !it || it.k !== kind) return { err: 'notOwned' };
    }
    p.look[kind] = item || null;
    if (kind === 'color') { p.baseColor = p.baseColor || p.color; p.color = item ? this.shopItem(item).c : p.baseColor; }
    return { ack: 'equip' };
  }
  cmdShopReq(p, item) { if (!COIN_PACKS[item]) return { err: 'bad' }; p.shopReq = { item, at: Date.now() }; return { ack: 'shopReq' }; } // a coin pack paid on kisa.ge
  // buy an item with coins; arg = a name, text or colour for some items
  cmdBuy(p, id, arg = '', withShards = false) {
    const it = this.shopItem(id); if (!it || !it.on) return { err: 'bad' };
    const perm = KINDS[it.k].perm;
    if (perm && (p.owned || []).includes(id)) return { err: 'owned' };
    if (it.stock != null && it.stock <= 0) return { err: 'soldOut' };
    p.bought = p.bought || {};
    if (it.limit && (p.bought[id] || 0) >= it.limit) return { err: 'limit' };
    const price = this.shop.price(it);
    if (withShards) return { err: 'bad' }; // 2.3: ნამსხვრევი removed
    else if ((p.coins || 0) < price) return { err: 'noCoins' };
    const r = this.applyShopItem(p, id, it, String(arg || '')); if (r && r.err) return r; // checked before paying
    p.coins -= price;
    p.bought[id] = (p.bought[id] || 0) + 1; this.shop.sold(id);
    if (this.loot) this.loot.addLog([p.name, 'buy', id, price]);
    return r || { ack: 'bought' };
  }
  applyShopItem(p, id, it, arg) {
    const now = Date.now();
    switch (it.k) {
      case 'pass': p.vipUntil = Math.max(now, p.vipUntil || 0) + (it.days || 7) * 864e5; break;
      case 'deco': p.decoTokens = p.decoTokens || {}; p.decoTokens[it.d] = (p.decoTokens[it.d] || 0) + 1; break;
      case 'fireworks': p.fireworks = (p.fireworks || 0) + (it.n || 1); break;
      case 'ev_own': {
        const tc = this.townHall(p); if (!tc) return { err: 'noTown' };
        if (it.ev === 'festival') { if ((p.festUntil || 0) > now) return { err: 'evActive' }; p.festUntil = now + (it.min || 15) * 60e3; p.festPct = it.pct || 10; this.events.push({ e: 'fireworks', x: tc.x + 1.5, y: tc.y + 1.5, n: 6 }); p.notify = { e: 'ownEv', k: 'festival' }; }
        else if (it.ev === 'fair') { if ((p.fairUntil || 0) > now) return { err: 'evActive' }; p.fairUntil = now + (it.min || 15) * 60e3; p.fairPct = it.pct || 20; p.notify = { e: 'ownEv', k: 'fair' }; }
        else if (it.ev === 'raid') { if (p.raid) return { err: 'evActive' }; const r = this.startRaid(p, tc, it.str || 1); if (r.err) return r; }
        break;
      }
      case 'ev_server': {
        const cdMin = (this.settings && this.settings.serverEvMin) || 60;
        if (now - (this.serverEvAt || 0) < cdMin * 60e3) return { err: 'serverEvWait', min: Math.ceil((cdMin * 60e3 - (now - this.serverEvAt)) / 60e3) };
        this.serverEvAt = now;
        if (it.ev === 'feast') { this.feast = { until: now + (it.min || 10) * 60e3, pct: it.pct || 5, by: p.name }; this.shopNews = { e: 'feast', by: p.name, min: it.min || 10, pct: it.pct || 5 }; }
        else { this.shopNews = { e: 'show', by: p.name }; for (const tc of [...this.ents.values()].filter(e => e.k === 'b' && e.type === 'tc' && e.owner > 0)) this.events.push({ e: 'fireworks', x: tc.x + 1.5, y: tc.y + 1.5, n: 4 }); }
        break;
      }
      case 'rename': {
        const name = cleanText(arg, 16); if (name.length < 2) return { err: 'badName' };
        if (/ადმინ|admin/i.test(name) || this.findByName(name) || (this.nameTaken && this.nameTaken(name))) return { err: 'nameTaken' }; // text-ok: look-alike admin names
        p.prevNames = (p.prevNames || []).concat(p.name).slice(-5); p.name = name; break;
      }
      case 'townname': { const n = cleanText(arg, 20); if (n.length < 2) return { err: 'badName' }; p.townName = n; break; }
      case 'annmsg': {
        const text = cleanText(arg, 120); if (text.length < 3) return { err: 'badText' };
        this.annQueue = this.annQueue || []; if (this.annQueue.filter(a => a.pid === p.id).length >= 2) return { err: 'limit' };
        this.annQueue.push({ id: (this.annId = (this.annId || 0) + 1), pid: p.id, name: p.name, text, at: now, paid: this.shop.price(it) }); this.annNews = true; break;
      }
      case 'decoslots': p.decoExtra = (p.decoExtra || 0) + (it.n || 5); break;
      default: p.owned = p.owned || []; if (!p.owned.includes(id)) p.owned.push(id);
    }
    return null;
  }
  // admin: a player's paid announcement — approve (shown to all) or reject (coins back)
  annDecide(id, ok) {
    const q = this.annQueue || [], i = q.findIndex(a => a.id === id); if (i < 0) return false;
    const a = q.splice(i, 1)[0], p = this.players.get(a.pid);
    if (ok) this.shopNews = { e: 'ann', by: a.name, text: a.text };
    else if (p) { this.addCoins(p, a.paid, 'refund'); }
    return true;
  }
  addCoins(p, n, why = '') { p.coins = Math.max(0, (p.coins || 0) + n); if (n > 0) p.notify = { e: 'coins', n, why }; }
  cmdAd(p) { // "watch an ad" reward (switched off until an ad network is set up)
    if (!RULES.adsOn) return { err: 'adsOff' };
    if (Date.now() - (p.adAt || 0) < RULES.adEveryMin * 60e3) return { err: 'adWait' };
    p.adAt = Date.now(); this.addCoins(p, RULES.adCoins, 'ad'); return { ack: 'ad' };
  }
  // admin gift of an item or coin pack (also used when the admin approves a paid coin pack)
  grantItem(p, item) {
    if (COIN_PACKS[item]) { this.addCoins(p, COIN_PACKS[item].coins, 'pack'); if (p.shopReq && p.shopReq.item === item) p.shopReq = null; return true; }
    const it = this.shopItem(item); if (!it) return false;
    if (['ev_own', 'ev_server', 'rename', 'townname', 'annmsg'].includes(it.k)) return false;
    this.applyShopItem(p, item, it, '');
    if (p.shopReq && p.shopReq.item === item) p.shopReq = null;
    p.notify = { e: 'granted', item };
    return true;
  }
  cmdFireworks(p) { const tc = this.townHall(p); if (!tc || !(p.fireworks > 0)) return { err: 'bad' }; p.fireworks--; this.events.push({ e: 'fireworks', x: tc.x + 1.5, y: tc.y + 1.5, n: 5, c: p.color }); return { ack: 'fireworks' }; }
  townHall(p) { return [...this.bset(p)].map(id => this.ents.get(id)).find(e => e && e.type === 'tc' && e.progress >= 1) || null; }
  // look string for the player list: skin|banner|frame|effects|name colour|minimap flag|town name
  lookOf(p) {
    const l = p.look || {}; const pass = this.passOn(p);
    const fx = (l.fx || []).filter(f => (p.owned || []).includes('fx_' + f) || Object.entries(this.shop ? this.shop.all : {}).some(([id, it]) => it.fx === f && (p.owned || []).includes(id)));
    return [l.skin || '', l.banner === 'ban_pass' && !pass ? '' : (l.banner || ''), l.frame === 'fr_pass' && !pass ? '' : (l.frame || ''), fx.join(','), p.nameCol || '', l.mm && (p.owned || []).includes('mmflag') ? 1 : '', (p.townName || '').replace(/\|/g, '')].join('|');
  }
  // practice raid on the own town: bandits come from 20 tiles away; beat them all within 10 minutes for a small reward
  startRaid(p, tc, str) {
    const bp = this.players.get(BANDITS);
    let spot = null;
    for (let k = 0; k < 40 && !spot; k++) { const a = Math.random() * 6.283, x = Math.floor(tc.x + 1.5 + Math.cos(a) * 18), y = Math.floor(tc.y + 1.5 + Math.sin(a) * 18); if (x > 2 && y > 2 && x < W - 2 && y < H - 2 && this.walk(y * W + x) && this.canReach({ x: tc.x + 1.5, y: tc.y + 1.5 }, x, y, 1)) spot = [x, y]; }
    if (!spot) return { err: 'noSpot' };
    const ids = [];
    for (let i = 0; i < 4 + str * 4; i++) { const u = this.createUnit(bp, i % 3 ? 'bandit' : (str > 1 ? 'archer' : 'bandit'), spot[0] + 0.5 + (i % 4) * 0.6, spot[1] + 0.5 + Math.floor(i / 4) * 0.6); u.raidOf = p.id; ids.push(u.id); this.setMove(u, tc.x + 1.5, tc.y + 1.5); }
    p.raid = { ids, str, until: Date.now() + 10 * 60e3 };
    p.notify = { e: 'ownEv', k: 'raid' };
    return { ack: 'raid' };
  }
  raidTick(p) { // every second, per player with a raid
    const r = p.raid; if (!r) return;
    const alive = r.ids.filter(id => this.ents.has(id));
    if (!alive.length) { p.raid = null; p.res.g += 100 * r.str; this.giveBox(p, 'upgrade', 'raid'); p.notify = { e: 'raidWon', g: 100 * r.str }; return; }
    if (Date.now() > r.until) { for (const id of alive) { const u = this.ents.get(id); if (u) this.removeEnt(u, 0, true); } p.raid = null; p.notify = { e: 'raidLost' }; return; }
    for (const id of alive) { const u = this.ents.get(id); if (u && u.st === ST.idle) { const tc = this.townHall(p); if (tc) this.setMove(u, tc.x + 1.5 + (Math.random() - 0.5) * 6, tc.y + 1.5 + (Math.random() - 0.5) * 6); } }
  }
  // ---------- power-ups (from boxes) ----------
  puMul(p, k) { const a = p.pu && p.pu[k]; return a && a.until > Date.now() ? 1 + a.pct / 100 : 1; }
  gatherMul(p) {
    const now = Date.now();
    return ((this.opts && this.opts.gather) || 1) * this.puMul(p, 'gather') * ((p.festUntil || 0) > now ? 1 + (p.festPct || 10) / 100 : 1) * (this.feast && this.feast.until > now ? 1 + this.feast.pct / 100 : 1);
  }
  givePu(p, k) {
    const c = this.loot ? this.loot.pu[k] : {}; const now = Date.now();
    p.pu = p.pu || {}; p.puCd = p.puCd || {};
    if (k === 'instant') { p.instant = (p.instant || 0) + (c.n || 1); return; }
    if (k === 'units') { const tc = this.townHall(p); if (!tc) { p.res.f += 300; p.res.g += 100; return; } for (let i = 0; i < (c.villagers || 0); i++) this.spawnUnitNear(tc, 'villager'); for (let i = 0; i < (c.soldiers || 0); i++) this.spawnUnitNear(tc, ['swordsman', 'spearman', 'archer'][i % 3]); return; }
    if (k === 'scout') { this.grantReveal(p); return; }
    if (k === 'shield') { p.shieldWait = (p.shieldWait || 0) + (c.min || 15); this.shieldTick(p); return; }
    const cur = p.pu[k];
    if ((p.puCd[k] || 0) > now && !(cur && cur.until > now)) { p.puStore = p.puStore || {}; p.puStore[k] = (p.puStore[k] || 0) + 1; return; } // in cooldown: kept for later
    const ms = (c.min || 10) * 60e3;
    if (cur && cur.until > now) cur.until = c.stack ? cur.until + ms : Math.max(cur.until, now + ms);
    else p.pu[k] = { until: now + ms, pct: c.pct || 10 };
    if (c.cd) p.puCd[k] = p.pu[k].until + c.cd * 60e3;
  }
  // the shield never starts during a fight: it waits until 5 minutes without one (and honours its cooldown)
  shieldTick(p) {
    if (!p.shieldWait) return;
    const now = Date.now(), c = this.loot ? this.loot.pu.shield : { cd: 120 };
    if (now - (p.lastFight || 0) < 5 * 60e3 || (p.puCd && (p.puCd.shield || 0) > now)) return;
    this.protect(p, p.shieldWait); p.puCd = p.puCd || {}; p.puCd.shield = now + (p.shieldWait + (c.cd || 0)) * 60e3; p.shieldWait = 0;
    p.notify = { e: 'shieldOn' };
  }
  puTick(p) { // stored power-ups start when their cooldown ends
    const now = Date.now();
    if (p.puStore) for (const k of Object.keys(p.puStore)) if (!((p.puCd || {})[k] > now) && p.puStore[k] > 0) { p.puStore[k]--; if (!p.puStore[k]) delete p.puStore[k]; this.givePu(p, k); }
    this.shieldTick(p); if (p.raid) this.raidTick(p);
  }
  cmdInstant(p, bid) { // finish one own unfinished building at once
    const b = this.ents.get(bid);
    if (!b || b.k !== 'b' || b.owner !== p.id || b.progress >= 1 || !(p.instant > 0)) return { err: 'bad' };
    p.instant--; b.progress = 1; b.hp = BUILDINGS[b.type].hp; this.onBuilt(b); return { ack: 'instant' };
  }
  // ---------- loot boxes ----------
  // put a box in the player's inventory (up to the limit; the rest is logged as lost)
  giveBox(p, type, src = 'admin') {
    if (!this.loot || !this.loot.type(type)) return false;
    p.boxes = p.boxes || [];
    if (p.boxes.length >= this.loot.settings.inventory) { this.loot.addLog([p.name, 'full', type, src]); return false; }
    p.boxes.push({ t: type, src, at: Date.now() });
    this.loot.addLog([p.name, 'got', type, src]);
    p.notify = { e: 'boxGot', t: type, src };
    return true;
  }
  // first visit of a day: login streak, dated boxes (New Year, Giorgoba), old bonus boxes move into the inventory
  dailyLogin(p) {
    if (!this.loot) return;
    const d = new Date(), day = d.toISOString().slice(0, 10);
    if (p.loginDay === day) return;
    const y = new Date(d - 864e5).toISOString().slice(0, 10);
    p.streak = p.loginDay === y ? (p.streak || 0) + 1 : 1; p.loginDay = day;
    const st = this.loot.settings;
    if (st.streakDays > 0 && p.streak % st.streakDays === 0) this.giveBox(p, st.streakBox, 'streak');
    for (const t of this.loot.datedNow(d)) { const key = t + d.getFullYear() + (t === 'newyear' && d.getMonth() === 0 ? -1 : 0); p.dated = p.dated || []; if (!p.dated.includes(key)) { p.dated.push(key); p.dated = p.dated.slice(-20); this.giveBox(p, t, 'dated'); } }
    while ((p.bonusBoxes || 0) > 0) { p.bonusBoxes--; this.giveBox(p, this.loot.sourceType('event'), 'old'); }
  }
  dailyLeft(p) {
    const day = new Date().toISOString().slice(0, 10);
    if (p.boxDay !== day) { p.boxDay = day; p.boxCount = 0; }
    return Math.max(0, RULES.boxesPerDay + (this.passOn(p) ? 1 : 0) - p.boxCount);
  }
  // open a box: i = index in the inventory, or -1 for today's free daily box
  cmdBoxOpen(p, i = -1) {
    if (!this.loot) return { err: 'noBoxes' };
    this.fixPending(p);
    if (p.boxPending) return { pick: p.boxPending.list.length, bt: p.boxPending.t };
    let type;
    if (i < 0) { if (this.dailyLeft(p) <= 0) return { err: 'noBoxes' }; type = this.loot.sourceType('daily'); if (!type) return { err: 'noBoxes' }; p.boxCount++; }
    else { const b = (p.boxes || [])[i]; if (!b) return { err: 'noBoxes' }; type = b.t; if (!this.loot.type(type)) return { err: 'noBoxes' }; p.boxes.splice(i, 1); }
    type = this.loot.roll(type); // daily → upgrade or decor; old box kinds → their new kind
    const t = this.loot.type(type); if (!t) return { err: 'noBoxes' };
    p.pity = p.pity || { n: 0 };
    const list = this.loot.pickEntries(t, p.pity).map(e => this.loot.resolve(e, this.shop ? this.shop.all : {}, DECOS.filter(d => !FLOWERS.includes(d))));
    if (t.pick) { p.boxPending = { t: type, list }; return { pick: list.length, bt: type }; } // choose one of the hidden rewards
    const got = list.map(r => this.applyReward(p, r));
    this.loot.addLog([p.name, 'open', type, got.map(rewardStr).join(', ')]);
    return { boxResult: { bt: type, all: got, picked: -1 } };
  }
  // boxes saved by older versions: [{k, n, res, d}, ...] → { t, list } in the new reward format
  fixPending(p) {
    if (!Array.isArray(p.boxPending)) return;
    const conv = (b) => b.k === 'res' ? { k: 'res', r: 'all', n: b.res ? Math.round(Object.values(b.res).reduce((a, v) => a + v, 0) / 4) : 150 } : b.k === 'building' ? { k: 'pu', pu: 'instant' } : b.k === 'shield' ? { k: 'pu', pu: 'shield' } : b.k === 'reveal' ? { k: 'pu', pu: 'scout' } : { ...b };
    p.boxPending = { t: 'daily', list: p.boxPending.map(conv) };
  }
  cmdBoxPick(p, i) {
    this.fixPending(p);
    const box = p.boxPending; if (!box || !(i >= 0 && i < box.list.length)) return;
    p.boxPending = null;
    const r = this.applyReward(p, box.list[i]);
    this.loot.addLog([p.name, 'open', box.t, rewardStr(r)]);
    return { boxResult: { bt: box.t, picked: i, all: box.list.map((x, k) => k === i ? r : x) } };
  }
  // give one reward; duplicates of owned cosmetics become coins
  applyReward(p, r) {
    const out = { ...r };
    if (r.k === 'res') { const ks = r.r === 'all' ? ['f', 'w', 'g', 's'] : [r.r]; for (const k of ks) if (k in p.res) p.res[k] += r.n; }
    else if (r.k === 'coins') this.addCoins(p, r.n, 'box');
    else if (r.k === 'villagers' || r.k === 'soldiers') {
      const tc = this.townHall(p);
      if (!tc) { p.res.f += 300; p.res.g += 100; out.k = 'res'; out.r = 'all'; out.n = 100; }
      else for (let k = 0; k < r.n; k++) this.spawnUnitNear(tc, r.k === 'villagers' ? 'villager' : ['swordsman', 'spearman', 'archer'][k % 3]);
    }
    else if (r.k === 'deco') { p.decoTokens = p.decoTokens || {}; p.decoTokens[r.d] = (p.decoTokens[r.d] || 0) + 1; }
    else if (r.k === 'card') (p.cardOffers = p.cardOffers || []).push(this.rollCards());
    else if (r.k === 'box') { if (!this.giveBox(p, r.box, 'box')) out.lost = 1; }
    else if (r.k === 'pu') { this.givePu(p, r.pu); const c = this.loot.pu[r.pu] || {}; out.pct = c.pct; out.min = c.min; }
    else if (r.k === 'cosmetic') {
      const it = this.shopItem(r.item);
      if (!it) { this.addCoins(p, this.loot.settings.dupeCoins, 'box'); out.k = 'coins'; out.n = this.loot.settings.dupeCoins; }
      else if ((p.owned || []).includes(r.item)) { // duplicate
        const st = this.loot.settings;
        this.addCoins(p, st.dupeCoins, 'box'); out.dupe = 'coins'; out.n = st.dupeCoins;
      } else { p.owned = p.owned || []; p.owned.push(r.item); }
    }
    return out;
  }

  // ---------- fog of war ----------
  // vision is shared by a team; recomputed for online players only, every 0.5 s
  gid(p) { return p.team ? 't' + p.team : 'p' + p.id; }
  sightOf(e, p) {
    if (e.k === 'u') return UNITS[e.type].sight + (e.type === 'archer' && p ? p.mods.bowRange : 0);
    const d = BUILDINGS[e.type]; if (e.type === 'lighthouse' && e.lit && e.progress >= 1) return BAL.lighthouse.sight; return d.wall ? 2 : (d.sight || e.size + 4);
  }
  circle(r) { // cached list of tile offsets inside radius r
    this._circ = this._circ || new Map(); let c = this._circ.get(r);
    if (!c) { c = []; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + r) c.push(dx, dy); c = Int16Array.from(c); this._circ.set(r, c); }
    return c;
  }
  stamp(vis, x, y, r, list) {
    const c = this.circle(Math.round(r)), cx = Math.floor(x), cy = Math.floor(y);
    for (let i = 0; i < c.length; i += 2) { const tx = cx + c[i], ty = cy + c[i + 1]; if (tx >= 0 && ty >= 0 && tx < W && ty < H) { const k = ty * W + tx; if (!vis[k]) { vis[k] = 1; if (list) list.push(k); } } }
  }
  updateVision(onlineIds) {
    this.vis = this.vis || new Map();
    const groups = new Map(); // gid -> members
    for (const id of onlineIds) { const p = this.players.get(id); if (!p || p.sys) continue; const g = this.gid(p); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(p); }
    const ownerG = new Map(); // owner id -> gid (team members of online players count too)
    for (const p of this.players.values()) if (!p.sys && groups.has(this.gid(p))) ownerG.set(p.id, this.gid(p));
    this.visList = this.visList || new Map();
    for (const g of groups.keys()) {
      let v = this.vis.get(g); if (!v) { v = new Uint8Array(W * H); this.vis.set(g, v); }
      const old = this.visList.get(g); if (old) for (const k of old) v[k] = 0;
      this.visList.set(g, []);
    }
    for (const g of [...this.visList.keys()]) if (!groups.has(g)) this.visList.delete(g);
    for (const g of [...this.vis.keys()]) if (!groups.has(g)) this.vis.delete(g);
    this.beamList = this.beamList || new Map(); // 2.4: lighthouse beams light their direction to the map edge, only while the beam is there (not added to the explored map)
    for (const [g, l] of this.beamList) { const v = this.vis.get(g); if (v) for (const k of l) if (v[k] === 2) v[k] = 0; }
    this.beamList.clear();
    for (const e of this.ents.values()) {
      const g = ownerG.get(e.owner); if (!g) continue;
      if (e.k === 'b') this.stamp(this.vis.get(g), e.x + e.size / 2, e.y + e.size / 2, this.sightOf(e) + e.size / 2, this.visList.get(g));
      else this.stamp(this.vis.get(g), e.x, e.y, this.sightOf(e, this.players.get(e.owner)), this.visList.get(g));
    }
    { const L = BAL.lighthouse, ang = this.beamAngle(Date.now());
      for (const b of this.ents.values()) {
        if (b.k !== 'b' || b.type !== 'lighthouse' || !b.lit || b.progress < 1) continue;
        const g = ownerG.get(b.owner); if (!g) continue; const v = this.vis.get(g); if (!this.beamList.has(g)) this.beamList.set(g, []); const list = this.beamList.get(g);
        const cx = b.x + b.size / 2, cy = b.y + b.size / 2, ca = Math.cos(ang), sa = Math.sin(ang);
        for (let r = b.size; r < L.beamLen; r += 0.9) {
          const half = Math.max(1, r * Math.tan(L.beamHalf)), lead = r * Math.tan(L.beamSpeed * 0.6), px = cx + ca * r, py = cy + sa * r; // 2.5.1: lit a little ahead, so the light keeps up with the drawn beam until the next update (every 0.5 s)
          if (px < -half || py < -half || px > W + half || py > H + half) break;
          for (let w = -half; w <= half + lead; w += 0.9) { const tx = Math.floor(px - sa * w), ty = Math.floor(py + ca * w); if (tx >= 0 && ty >= 0 && tx < W && ty < H) { const k = ty * W + tx; if (!v[k]) { v[k] = 2; list.push(k); } } }
        }
      }
    }
    const now = Date.now();
    for (const [g, members] of groups) {
      const v = this.vis.get(g);
      for (const p of members) { // map reveal reward: the target's city for 2 minutes
        p.reveals = (p.reveals || []).filter(r => r.until > now && this.players.has(r.pid));
        p._rv = [];
        for (const r of p.reveals) for (const id of this.bset(this.players.get(r.pid))) { const b = this.ents.get(id); if (b && !BUILDINGS[b.type].wall) { this.stamp(v, b.x + b.size / 2, b.y + b.size / 2, b.size + 6, this.visList.get(g)); p._rv.push([b.x + b.size / 2, b.y + b.size / 2, b.size + 6]); } }
      }
      const list = this.visList.get(g);
      for (const p of members) { const ex = p.explored || (p.explored = new Uint8Array(W * H)); for (const k of list) ex[k] = 1; }
    }
  }
  seesUnit(p, e) { // fog check for one unit
    if (this.allies(p.id, e.owner) || p.seeAll) return true;
    const v = this.vis && this.vis.get(this.gid(p)); return !v || !!v[Math.floor(e.y) * W + Math.floor(e.x)];
  }
  seesTile(p, x, y) {
    if (p.seeAll) return true;
    const v = this.vis && this.vis.get(this.gid(p)); return !v || !!v[Math.floor(y) * W + Math.floor(x)];
  }
  seesBuilding(p, e) {
    if (this.allies(p.id, e.owner) || p.seeAll) return true;
    const ex = p.explored; if (!ex) return true;
    for (let y = e.y; y < e.y + e.size; y++) for (let x = e.x; x < e.x + e.size; x++) if (ex[y * W + x]) return true;
    return false;
  }
  grantReveal(p) { // one random enemy player's city becomes visible for revealSec
    const pool = [...this.players.values()].filter(o => !o.sys && !o.defeated && o.id !== p.id && !this.allies(p.id, o.id) && o.tcCount > 0);
    if (!pool.length) { p.res.g += 100; return null; }
    const o = pool[Math.floor(Math.random() * pool.length)];
    p.reveals = (p.reveals || []).filter(r => r.pid !== o.id); p.reveals.push({ pid: o.id, until: Date.now() + RULES.revealSec * 1000 });
    p.notify = { e: 'reveal', name: o.name, x: o.home ? o.home[0] : 0, y: o.home ? o.home[1] : 0 };
    return o;
  }
  // ---------- 1.4 defences: stone tower, catapult platform, garrison arrows (alarm bell), wine cellar ----------
  defenceTick(b, d, dt) {
    const cx = b.x + b.size / 2, cy = b.y + b.size / 2;
    if (b.stone) { // საგუშაგო upgraded to a stone tower
      b.scd = (b.scd || 0) - dt;
      if (b.scd <= 0) {
        const st = RULES.stoneTower, bm = this.players.get(b.owner).mods;
        const t = this.findEnemy(cx, cy, (st.range + bm.range) * (this.wx.k === 'rain' ? RULES.rainRange : 1), b.owner, true);
        if (t) { b.scd = st.cd; this.events.push({ e: 'arrow', x: cx, y: cy, x2: t.x, y2: t.y, f: bm.towerAtk > 1 ? 1 : 0 }); this.damage(null, t, st.atk * bm.towerAtk, b.owner); } else b.scd = 0.5;
      }
    }
    if (d.cat) { // ქვამსროლი: far stones that hit a group; nothing closer than `min`
      b.ccd = (b.ccd || 0) - dt;
      if (b.ccd <= 0) {
        const c = d.cat, t = this.findEnemyRing(cx, cy, c.min, c.range, b.owner);
        if (t) {
          b.ccd = c.cd;
          const tx = t.k === 'b' ? t.x + t.size / 2 : t.x, ty = t.k === 'b' ? t.y + t.size / 2 : t.y;
          this.rocks.push({ x: tx, y: ty, t: 1.6, owner: b.owner, dmg: c.dmg, r: c.r, bid: t.k === 'b' ? t.id : 0, bdmg: c.bdmg });
          this.events.push({ e: 'rock', x: cx, y: cy - 0.5, x2: tx, y2: ty, big: 1 });
        } else b.ccd = 0.7;
      }
    }
    if (b.gar && b.gar.length) { // villagers hiding inside shoot arrows (more inside = more arrows)
      b.gcd = (b.gcd || 0) - dt;
      if (b.gcd <= 0) {
        const ga = RULES.garArrow, t = this.findEnemy(cx, cy, ga.range + b.size / 2, b.owner, true);
        if (t) { b.gcd = ga.cd; const n = Math.min(ga.max, b.gar.length); for (let k = 0; k < Math.min(n, 3); k++) this.events.push({ e: 'arrow', x: cx + (k - 1) * 0.4, y: cy, x2: t.x, y2: t.y }); this.damage(null, t, ga.atk * n, b.owner); }
        else b.gcd = 0.6;
      }
    }
    if (false && d.wine) { // (before 2.1) მარანი turned food into gold by itself; now its workers do it
      b.wt = (b.wt || 0) + dt;
      if (b.wt >= RULES.wine.every) {
        b.wt = 0; const p = this.players.get(b.owner), w = RULES.wine;
        if (p && p.res.f >= w.f) {
          let vines = false; this.query(cx - w.r, cy - w.r, cx + w.r, cy + w.r, (e) => { if (!vines && e.k === 'b' && e.owner === b.owner && (e.type === 'd_vine' || e.type === 'd_vineyard')) vines = true; });
          p.res.f -= w.f; const g = Math.round(w.g * (vines ? w.vines : 1)); p.res.g += g;
          this.events.push({ e: 'wine', x: cx, y: cy, o: b.owner, g });
        }
      }
    }
  }
  findEnemyRing(x, y, rmin, rmax, owner) { // nearest enemy between rmin and rmax (units first, then buildings)
    let best = null, bd = 1e9, bestB = null, bdB = 1e9;
    this.query(x - rmax, y - rmax, x + rmax, y + rmax, (e) => {
      if (!this.hostile(owner, e.owner)) return;
      if (e.k === 'u' && UNITS[e.type].wild && !UNITS[e.type].hunts) return;
      if (e.k === 'b' && BUILDINGS[e.type].indestr) return;
      const d = e.k === 'u' ? Math.hypot(e.x - x, e.y - y) : Math.hypot(e.x + e.size / 2 - x, e.y + e.size / 2 - y) - e.size / 2;
      if (d < rmin || d > rmax) return;
      if (e.k === 'u') { if (d < bd) { bd = d; best = e; } } else if (d < bdB && !BUILDINGS[e.type].deco) { bdB = d; bestB = e; }
    });
    return best || bestB;
  }
  // ---------- განგაშის ზარი: villagers run into the nearest house / town hall / tower / fortress and shoot from inside ----------
  cmdBell(p, id) {
    const b = this.ents.get(id);
    if (!b || b.k !== 'b' || b.owner !== p.id || !BUILDINGS[b.type].bell || b.progress < 1) return { err: 'bad' };
    if (p.alarm) { this.alarmOff(p); return { ack: 'alarmOff' }; }
    p.alarm = { until: Date.now() + RULES.alarmMin * 60e3, bid: b.id };
    const r = RULES.alarmR, shelters = [...this.bset(p)].map(i => this.ents.get(i)).filter(e => e && e.progress >= 1 && BUILDINGS[e.type].gar);
    const room = new Map(shelters.map(e => [e.id, BUILDINGS[e.type].gar - (e.gar || []).length]));
    this.query(b.x - r, b.y - r, b.x + r, b.y + r, (u) => {
      if (u.k !== 'u' || u.owner !== p.id || u.type !== 'villager' || Math.hypot(u.x - b.x, u.y - b.y) > r) return;
      let best = null, bd = RULES.hideR;
      for (const e of shelters) { if (room.get(e.id) <= 0) continue; const dd = Math.hypot(e.x + e.size / 2 - u.x, e.y + e.size / 2 - u.y); if (dd < bd) { bd = dd; best = e; } }
      if (!best) return;
      room.set(best.id, room.get(best.id) - 1);
      u.hideIn = best.id; u.wasAuto = u.auto; u.auto = false;
      this.setMove(u, best.x + best.size / 2, best.y + best.size + 0.3);
    });
    this.events.push({ e: 'bell', x: b.x + 0.5, y: b.y + 0.5, o: p.id });
    return { ack: 'alarm' };
  }
  alarmOff(p) {
    p.alarm = null;
    for (const id of this.bset(p)) { const e = this.ents.get(id); if (e && e.gar && e.gar.length) this.releaseGarrison(e); }
    for (const u of this.ents.values()) if (u.k === 'u' && u.owner === p.id && u.hideIn) { u.hideIn = 0; u.auto = u.wasAuto; }
  }
  hideTick(p) { // every second while the alarm rings: villagers that reached their shelter go inside
    if (!p.alarm) return;
    if (Date.now() > p.alarm.until || !this.ents.has(p.alarm.bid)) { this.alarmOff(p); p.notify = { e: 'alarmEnd' }; return; }
    for (const u of [...this.ents.values()]) {
      if (u.k !== 'u' || u.owner !== p.id || !u.hideIn) continue;
      const b = this.ents.get(u.hideIn); if (!b) { u.hideIn = 0; continue; }
      if (Math.hypot(b.x + b.size / 2 - u.x, b.y + b.size / 2 - u.y) > b.size / 2 + 1.8) { if (u.st === ST.idle) this.setMove(u, b.x + b.size / 2, b.y + b.size + 0.3); continue; }
      if ((b.gar = b.gar || []).length >= BUILDINGS[b.type].gar) { u.hideIn = 0; u.auto = u.wasAuto; continue; }
      this.ents.delete(u.id); this.buckets[u.bk].delete(u.id);
      u.st = ST.idle; u.path = null; u.task = null; u.target = 0; u.inQ = false; u.goal = null; u.hideIn = 0;
      b.gar.push(u);
    }
  }
  releaseGarrison(b) { // everyone comes out next to the building and goes back to work
    const g = b.gar || []; b.gar = [];
    let k = 0;
    for (const u of g) {
      let placed = false;
      for (let r = 1; r <= 4 && !placed; r++) for (let dy = -r; dy <= b.size + r - 1 && !placed; dy++) for (let dx = -r; dx <= b.size + r - 1 && !placed; dx++) {
        const x = b.x + dx, y = b.y + dy; if (x < 0 || y < 0 || x >= W || y >= H || !this.walk(y * W + x) || (k++ % 2 && r < 2)) continue;
        u.x = x + 0.3 + Math.random() * 0.4; u.y = y + 0.3 + Math.random() * 0.4; placed = true;
      }
      if (!placed) { u.x = b.x + b.size / 2; u.y = b.y + b.size + 0.5; }
      u.st = ST.idle; u.path = null; u.auto = u.wasAuto; u.scan = 0.2;
      this.ents.set(u.id, u); u.bk = this.bucketOf(u); this.buckets[u.bk].add(u.id);
    }
  }
  // ---------- შურდული: per-tower rock upgrade ----------
  cmdRockUpgrade(p, id) {
    const b = this.ents.get(id);
    if (!b || b.k !== 'b' || (b.owner !== p.id && !this.lends(b.owner, p)) || (b.type !== 'tower' && b.type !== 'post') || b.progress < 1) return { err: 'bad' }; // 2.4: teammates may upgrade (and pay for) your towers
    if (b.rock || b.stone || b.upgT > 0) return { err: 'done' };
    const cost = b.type === 'post' ? RULES.stoneTowerCost : RULES.rockCost; // a lookout post becomes a stone tower that shoots
    if (!this.canAfford(p, cost)) return { err: 'res' };
    this.pay(p, cost); b.upgT = RULES.rockTime;
    return { ack: 'research' };
  }
  // ---------- formations: 1 line, 2 box, 3 column, 4 spread ----------
  formation(units, x, y, f) {
    const n = units.length;
    let cx = 0, cy = 0; for (const u of units) { cx += u.x; cy += u.y; } cx /= n; cy /= n;
    let dx = x - cx, dy = y - cy, dl = Math.hypot(dx, dy);
    if (dl < 0.5) { [dx, dy] = units[0].fdir || [0.7071, 0.7071]; dl = 1; }
    dx /= dl; dy /= dl; const px = -dy, py = dx;
    const ranged = (u) => UNITS[u.type].range > 2 || u.type === 'nun' || u.type === 'priest';
    const melee = units.filter(u => !ranged(u)), back = units.filter(u => ranged(u));
    const sp = f === 4 ? 2 : 0.95;
    const cols = f === 1 ? Math.max(Math.ceil(n / 3), Math.min(n, 10)) : f === 3 ? (n > 20 ? 3 : 2) : Math.ceil(Math.sqrt(n));
    // slots: box = melee on the edge, ranged inside; others = melee rows in front, ranged rows behind
    let order = [], rows;
    if (f === 2) {
      rows = Math.ceil(n / cols); const slots = [];
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols && slots.length < n; c++) slots.push({ r, c, edge: r === 0 || r === rows - 1 || c === 0 || c === cols - 1 });
      order = [...slots.filter(q => q.edge), ...slots.filter(q => !q.edge)];
    } else {
      const mr = Math.ceil(melee.length / cols), rr = Math.ceil(back.length / cols); rows = mr + rr;
      melee.forEach((u, k) => order.push({ r: Math.floor(k / cols), c: k % cols }));
      back.forEach((u, k) => order.push({ r: mr + Math.floor(k / cols), c: k % cols }));
    }
    const assign = [...melee, ...back];
    let speed = Infinity;
    for (const u of units) { const p = this.players.get(u.owner), d = UNITS[u.type]; speed = Math.min(speed, d.speed * (MILITARY.has(u.type) ? p.mods.milSpeed * (d.cls === 'cav' ? p.mods.cavSpeed : 1) : 1)); }
    assign.forEach((u, k) => {
      const sl = order[k], ox = (sl.c - (cols - 1) / 2) * sp, oy = (sl.r - (rows - 1) / 2) * sp;
      this.setMove(u, x + px * ox - dx * oy, y + py * ox - dy * oy);
      u.fspd = speed; u.fdir = [dx, dy];
    });
  }

  // stances: 0 აგრესიული (chase up to 8 tiles, then return), 1 დაცვა (hold ground), 2 პასიური (never attack)
  autoEngage(u, t) {
    if (u.stance === 2) return;
    const ax = u.x, ay = u.y; this.setAttack(u, t); u.autoAtk = true; u.ax = ax; u.ay = ay;
  }
  cmdStance(p, ids, s) {
    s = s | 0; if (s < 0 || s > 2) return { err: 'bad' };
    for (const id of ids || []) { const u = this.ents.get(id); if (u && u.k === 'u' && u.owner === p.id && (MILITARY.has(u.type) || u.type === 'scout')) { u.stance = s; if (s === 2 && u.st === ST.attack && u.autoAtk) { u.st = ST.idle; u.path = null; } } }
    return { ack: 'stance' };
  }
  inspect(id) {
    const e = this.ents.get(id); if (!e) return null;
    const p = this.players.get(e.owner) || {}, m = p.mods || techMods([]), tech = p.tech || [], cards = p.cards || [];
    const T = (...l) => l.filter(t => tech.includes(t)).map(t => 't:' + t), C = (...l) => l.filter(c => cards.includes(c)).map(c => 'c:' + c);
    if (e.k === 'u') {
      const d = UNITS[e.type], mil = MILITARY.has(e.type) && e.type !== 'ram';
      const r = { id, k: 'u', hp: [Math.ceil(e.hp), d.hp], sight: d.sight, vs: d.bonus || null, bvs: d.bvs, cd: d.cd };
      r.atk = [d.atk, mil ? m.atk : 0, mil ? [...T('atk1', 'atk2', 'atk3', 'royalsteel'), ...C('drill', 'sharpsteel')] : []];
      r.arm = [d.armor || 0, MILITARY.has(e.type) ? m.armor : 0, MILITARY.has(e.type) ? [...T('arm1', 'arm2', 'arm3', 'banners'), ...C('veterans')] : []];
      if (d.range > 2) r.rng = [d.range, (d.cls === 'arch' ? m.range : 0) + (e.type === 'archer' ? m.bowRange : 0), d.cls === 'arch' ? [...T('range'), ...C('fletcher'), ...(e.type === 'archer' ? T('longbow1', 'longbow2') : [])] : []];
      if (e.type === 'archer' && m.bowRange) r.sight = d.sight + m.bowRange;
      const sm = e.type === 'villager' ? m.vspeed : MILITARY.has(e.type) ? m.milSpeed * (d.cls === 'cav' ? m.cavSpeed : 1) : 1;
      r.spd = [d.speed, Math.round((sm - 1) * 100), e.type === 'villager' ? T('kalamani', 'wheelbarrow') : MILITARY.has(e.type) ? [...T('banners'), ...C('swift'), ...(d.cls === 'cav' ? C('riders') : [])] : []];
      if (d.heal) r.heal = [d.heal, d.healB, m.heal > 1 ? T('balm') : []];
      return r;
    }
    const d = BUILDINGS[e.type];
    const r = { id, k: 'b', hp: [Math.ceil(e.hp), d.hp] };
    if (d.atk) { r.atk = [d.atk, Math.round(d.atk * (m.towerAtk - 1) * 10) / 10, C('firearrows')]; r.rng = [d.range, 0, []]; }
    r.dmg = [Math.round((m.bdmg - 1) * 100), [...T('masonry'), ...C('masons')]];
    return r;
  }

  // ---------- entities ----------
  bucketOf(e) {
    const cx = e.k === 'b' ? e.x + e.size / 2 : e.x, cy = e.k === 'b' ? e.y + e.size / 2 : e.y;
    return Math.min(BH - 1, Math.max(0, (cy / BS) | 0)) * BW + Math.min(BW - 1, Math.max(0, (cx / BS) | 0));
  }
  addEnt(e) { this.ents.set(e.id, e); e.bk = this.bucketOf(e); this.buckets[e.bk].add(e.id); }
  rebucket(e) { const b = this.bucketOf(e); if (b !== e.bk) { this.buckets[e.bk].delete(e.id); e.bk = b; this.buckets[b].add(e.id); } }

  query(x0, y0, x1, y1, fn) {
    const bx0 = Math.max(0, ((x0 - 2) / BS) | 0), by0 = Math.max(0, ((y0 - 2) / BS) | 0);
    const bx1 = Math.min(BW - 1, ((x1 + 2) / BS) | 0), by1 = Math.min(BH - 1, ((y1 + 2) / BS) | 0);
    for (let by = by0; by <= by1; by++) for (let bx = bx0; bx <= bx1; bx++)
      for (const id of this.buckets[by * BW + bx]) fn(this.ents.get(id));
  }

  createUnit(p, type, x, y) {
    const u = { id: this.nextId++, k: 'u', type, owner: p.id, x, y, hp: UNITS[type].hp, st: ST.idle, path: null, pi: 0, cd: 0, carry: null, carryN: 0, task: null, target: 0, gt: 0, scan: Math.random() * 0.5, repath: 0, auto: null };
    if (UNITS[type].wild) { u.hx = x; u.hy = y; u.wander = 3 + Math.random() * 10; }
    this.addEnt(u); p.pop++;
    return u;
  }

  createBuilding(p, type, x, y, done = false) {
    const d = BUILDINGS[type];
    const b = { id: this.nextId++, k: 'b', type, owner: p.id, x, y, size: d.size, hp: done ? d.hp : 1, progress: done ? 1 : 0, q: [], cd: 0, rally: null, housed: false };
    for (let yy = y; yy < y + d.size; yy++) for (let xx = x; xx < x + d.size; xx++) { this.occ[yy * W + xx] = b.id; if (d.gate) this.gateOwner[yy * W + xx] = p.id; }
    this.addEnt(b); p.nb++; if (BUILDINGS[type].deco) p.nd = (p.nd || 0) + 1; this.bset(p).add(b.id);
    if (done) this.onBuilt(b);
    return b;
  }

  onBuilt(b) {
    b.builtAt = Date.now(); if (b.type === 'lighthouse') b.lit = true;
    if (b.type === 'royalstable') { const o = this.players.get(b.owner); if (o) o.rstable = true; }
    if (b.type === 'royalflag') { const o = this.players.get(b.owner); if (o) o.rflag = b.id; }
    if (b.type === 'tunnelout') { const o = this.players.get(b.owner); if (o) o.notify = { e: 'tunnelReady', x: b.x + 1, y: b.y + 1 }; }
    if (!BUILDINGS[b.type].tile && !WALLSET.has(b.type)) this.events.push({ e: 'built', x: b.x + b.size / 2, y: b.y + b.size / 2, o: b.owner });
    const p = this.players.get(b.owner);
    const d = BUILDINGS[b.type];
    if (p && !d.deco) p.builtN = (p.builtN || 0) + 1;
    if (d.tile) { // the foundation becomes a road / bridge tile that everyone can use
      const i = b.y * W + b.x;
      this.removeEnt(b, 0, true);
      this.tiles[i] = T[d.tile]; this.res[i] = 0; this.tileChanges.push([i, this.tiles[i]]);
      if (d.tile === 'MOAT') this.moatOwner[i] = b.owner;
      if (d.onWater) this.computeLand();
      return;
    }
    if (d.heal || d.well) this.auraB.add(b.id);
    this.recalcPop(p);
    if (b.type === 'tc') { this.countTC(p); if (p.tcCount > 0 && p.decayAt) { p.decayAt = 0; p.notify = { e: 'decayStop' }; } }
  }
  countTC(p) { let n = 0; for (const id of this.bset(p)) { const e = this.ents.get(id); if (e && e.type === 'tc' && e.progress >= 1) n++; } p.tcCount = n; return n; }

  bset(p) { if (!p._b) Object.defineProperty(p, '_b', { value: new Set(), writable: true, enumerable: false, configurable: true }); return p._b; }

  recalcPop(p) {
    let cap = 0;
    for (const id of this.bset(p)) { const e = this.ents.get(id); if (e && e.progress >= 1) cap += BUILDINGS[e.type].pop || 0; }
    p.popCap = Math.min(((this.opts && this.opts.maxPop) || RULES.maxPop) + ((p.tech || []).includes('fort2') ? BAL.fort.fort2.pop : 0), cap + ((p.tech || []).includes('fort2') ? BAL.fort.fort2.pop : 0)); // custom games set their own unit limit
  }

  removeEnt(e, killerOwner = 0, quiet = false) {
    if (!this.ents.has(e.id)) return;
    if (e.trav && e.trav.length) { const c = e.trav; e.trav = []; for (const t of c) { const u = t.u; this.ents.set(u.id, u); u.x = e.x; u.y = e.y; u.bk = this.bucketOf(u); this.buckets[u.bk].add(u.id); this.removeEnt(u, killerOwner, true); } }
    if (e.k === 'b' && e.type === 'royalflag') { const fo = this.players.get(e.owner); if (fo && fo.rflag === e.id) fo.rflag = 0; }
    if (e.cargo && e.cargo.length) { const c = e.cargo; e.cargo = []; for (const u of c) { this.ents.set(u.id, u); u.x = e.x; u.y = e.y; u.bk = this.bucketOf(u); this.buckets[u.bk].add(u.id); this.removeEnt(u, killerOwner, true); } }
    this.ents.delete(e.id);
    this.auraB.delete(e.id);
    this.buckets[e.bk].delete(e.id);
    const p = this.players.get(e.owner);
    if (e.k === 'b' && e.gar && e.gar.length) this.releaseGarrison(e); // the building falls: everyone inside runs out
    if (e.k === 'b') {
      for (let y = e.y; y < e.y + e.size; y++) for (let x = e.x; x < e.x + e.size; x++) if (this.occ[y * W + x] === e.id) { this.occ[y * W + x] = 0; this.gateOwner[y * W + x] = 0; }
      for (const it of e.q) if (it.tech) p.researching = (p.researching || []).filter(t => t !== it.tech);
      p.nb--; if (BUILDINGS[e.type].deco) p.nd = Math.max(0, (p.nd || 0) - 1); this.bset(p).delete(e.id); this.recalcPop(p);
      if (e.type === 'dragonnest' && e.fly && this.ents.has(e.fly)) this.removeEnt(this.ents.get(e.fly), 0, true);
      if (e.type === 'royalstable') p.rstable = this.countType(p, 'royalstable') > 0;
      if (!quiet) this.events.push({ e: 'bd', x: e.x + e.size / 2, y: e.y + e.size / 2, ko: killerOwner > 0 ? killerOwner : undefined });
    } else {
      if (e.type === 'amirani' && this.worldId) p.heroAt = Date.now() + BAL.amirani.respawnMin * 60e3; // 2.4: the hero comes back at the town hall
      if (e.type === 'dragon') { p.pop++; const nest = this.ents.get(e.nest); if (nest) { nest.fly = 0; nest.cdUntil = Date.now() + BAL.dragon.cooldownSec * 1000; } } // 2.3: back on its nest (or shot down): it rests
      p.pop--; if (killerOwner > 0 && killerOwner !== e.owner) p.lost = (p.lost || 0) + 1;
      this.events.push({ e: 'ud', x: e.x, y: e.y, t: e.type, ko: killerOwner > 0 ? killerOwner : undefined });
      if (this.boss && e.owner === BOSS) { this.boss.ids.delete(e.id); if (e.id === this.boss.lord) this.boss.lordDown = killerOwner > 0 ? killerOwner : -1; }
    }
    const k = killerOwner && killerOwner !== e.owner ? this.players.get(killerOwner) : null;
    if (k) {
      k.kills++;
      const d = e.k === 'u' ? UNITS[e.type] : null;
      // 2.1 (#26): hunting gives no food any more — animals are tamed and kept in a ფერმა
      if (e.camp && !k.sys) { // a bandit camp falls: an Upgrade box; its fence goes; a new camp appears elsewhere later
        if (this.loot) this.giveBox(k, this.loot.sourceType('camp'), 'camp');
        k.notify = { e: 'campDown' };
        for (const w of [...this.ents.values()]) if (w.campWall === e.id) this.removeEnt(w, 0, true);
        const c = (this.camps || []).find(c => c.id === e.id); if (c) { c.id = 0; c.at = Date.now() + RULES.camps.respawnMin * 60e3; }
      }
      if (d && d.loot && !k.sys) { k.res.g += d.loot; if (this.evOn('bandits')) this.evScore(k, 1); } // bandit loot
      if (e.type === 'goldram' && !k.sys && this.evOn('fleece')) { this.evScore(k, 1); k.res.g += 500; this.endEvent(); }
      if (e.k === 'b' && e.type === 'tc' && e.progress >= 1 && !k.sys && !p.sys) { // enemy town hall destroyed
        k.tcKills = (k.tcKills || 0) + 1;
        k.res.g += 100;
        (k.cardOffers = k.cardOffers || []).push(this.rollCards());
        if (this.loot) this.giveBox(k, this.loot.sourceType('tc'), 'tc'); // 2.1: destroying an enemy town gives an Upgrade box
        this.tcReward(k, p, e); // 2.3: 1 coin + XP, once per town hall, with anti-farm limits
      }
    }
    if (e.k === 'b' && e.type === 'tc') this.countTC(p);
    if (!p.sys && p.nb <= 0 && p.pop <= 0 && !p.defeated) { p.defeated = true; p.decayAt = 0; }
  }

  rollCards() {
    const pick = () => {
      let r = Math.random() * 100, rar = 'c';
      for (const [k, w] of Object.entries(RARITY_WEIGHT)) { if (r < w) { rar = k; break; } r -= w; }
      const pool = CARD_LIST.filter(c => CARDS[c].r === rar);
      return pool[Math.floor(Math.random() * pool.length)];
    };
    const out = [];
    for (let i = 0; out.length < 3 && i < 30; i++) { const c = pick(); if (!out.includes(c)) out.push(c); }
    return out;
  }

  cmdPickCard(p, i) {
    const offer = (p.cardOffers || [])[0];
    if (!offer || !(i >= 0 && i < offer.length)) return;
    const card = offer[i]; p.cardOffers.shift();
    if (CARDS[card].once) { if (card === 'shield') this.protect(p, 15); else if (card === 'reveal') this.grantReveal(p); }
    else { p.cards.push(card); p.mods = this.modsOf(p); }
    return { ack: 'card' };
  }

  spawnUnitNear(b, type) {
    const p = this.players.get(b.owner);
    const spot = this.freeTileNear(b.x, b.y, b.x + b.size - 1, b.y + b.size - 1, UNITS[type].naval ? this.sail : this.walk);
    if (!spot) return null;
    const u = this.createUnit(p, type, spot[0] + 0.3 + Math.random() * 0.4, spot[1] + 0.3 + Math.random() * 0.4);
    if (b.rally) this.cmdRally(u, b.rally);
    else { const sg = this.signFor(p, b); if (sg) this.cmdRally(u, [sg.x + 0.5 + (Math.random() - 0.5) * 2, sg.y + 1.5 + Math.random()]); }
    return u;
  }
  signFor(p, b) { // nearest finished signpost within 60 tiles
    let best = null, bd = 60;
    for (const id of this.bset(p)) { const e = this.ents.get(id); if (e && e.type === 'sign' && e.progress >= 1) { const d = Math.hypot(e.x - b.x, e.y - b.y); if (d < bd) { bd = d; best = e; } } }
    return best;
  }
  cmdMineFill(p, id) { // send the nearest villagers (idle ones first) to fill the mine's free places
    const b = this.ents.get(id);
    if (!b || (b.owner !== p.id && !this.lends(b.owner, p)) || !BUILDINGS[b.type].workers || b.progress < 1) return;
    const wo = b.owner; // 2.4: a teammate fills it with the owner's own villagers
    let free = BUILDINGS[b.type].workers - this.minersOf(b);
    if (free <= 0) return { err: 'mineFullErr' };
    const cx = b.x + 1, cy = b.y + 1;
    const vs = [...this.ents.values()].filter(e => e.k === 'u' && e.owner === wo && e.type === 'villager' && !(e.task && e.task.mine) && e.st !== ST.build && Math.hypot(e.x - cx, e.y - cy) < 40)
      .sort((a, c) => (a.st === ST.idle ? 0 : 1000) + Math.hypot(a.x - cx, a.y - cy) - ((c.st === ST.idle ? 0 : 1000) + Math.hypot(c.x - cx, c.y - cy)));
    let n = 0; for (const v of vs) { if (free <= 0) break; v.auto = null; if (this.setMine(v, b, true)) { free--; n++; } }
    return n ? { ack: 'gather' } : { err: 'noVillagers' };
  }
  cmdSign(p, id, text) {
    const b = this.ents.get(id);
    if (!b || b.owner !== p.id || b.type !== 'sign') return;
    b.label = String(text || '').replace(/[<>&"]/g, '').slice(0, RULES.signLen).trim();
  }

  freeTileNear(x0, y0, x1, y1, ok = this.walk) {
    for (let r = 1; r < 12; r++) {
      const cands = [];
      for (let y = y0 - r; y <= y1 + r; y++) for (let x = x0 - r; x <= x1 + r; x++) {
        if (x > x0 - r && x < x1 + r && y > y0 - r && y < y1 + r) continue;
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        if (ok(y * W + x)) cands.push([x, y]);
      }
      if (cands.length) return cands[Math.floor(Math.random() * cands.length)];
    }
    return null;
  }

  // ---------- commands (from network) ----------
  lends(ownerId, p) { // 2.4 ხელი-ხელს ბანს: the owner researched it and p is in the owner's team
    if (!p || ownerId === p.id) return false; const o = this.players.get(ownerId);
    return !!(o && !o.sys && o.team && o.team === p.team && (o.tech || []).includes('teamhand'));
  }
  ownUnits(p, ids) {
    const out = [];
    if (!Array.isArray(ids)) return out;
    for (const id of ids.slice(0, 200)) { const e = this.ents.get(id); if (e && e.k === 'u' && (e.owner === p.id || (this.lends(e.owner, p) && (e.type === 'villager' || UNITS[e.type].naval)))) out.push(e); } // 2.4: a teammate's villagers and boats with ხელი-ხელს ბანს
    return out;
  }

  // smart right-click
  cmdAttackMove(p, ids, x, y) {
    const units = this.ownUnits(p, ids).filter(u => UNITS[u.type].atk > 0);
    const n = units.length, cols = Math.ceil(Math.sqrt(n));
    units.forEach((u, k) => { const ox = (k % cols) - (cols - 1) / 2, oy = Math.floor(k / cols) - (cols - 1) / 2; this.setMove(u, x + ox * 0.9, y + oy * 0.9); u.amove = [x + ox * 0.9, y + oy * 0.9]; u.ascan = 0; });
    return { ack: 'attack' };
  }
  cmdRightClick(p, ids, x, y, targetId, form = 0) {
    { const t = targetId && this.ents.get(targetId); if (t && t.type === 'market' && t.k === 'b') { const r = this.cmdTrade(p, ids, targetId); if (r) return r; } } // 2.4 ქარავანი
    for (const u of this.ownUnits(p, ids)) if (u.trade) u.trade = null; // any other order ends a trade run
    if (Array.isArray(ids)) for (const id of ids.slice(0, 200)) { const u = this.ents.get(id); if (u && u.owner === p.id) u.amove = null; }
    if (p.admin && this.boss && Array.isArray(ids)) {
      const bu = ids.slice(0, 200).map(id => this.ents.get(id)).filter(e => e && e.k === 'u' && e.owner === BOSS);
      if (bu.length) return this.bossOrder(bu, +x, +y, targetId ? this.ents.get(targetId) : null);
    }
    const units = this.ownUnits(p, ids);
    if (!units.length) return;
    const tx = Math.floor(x), ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= W || ty >= H) return;
    const target = targetId ? this.ents.get(targetId) : null;
    for (const u of units) { u.auto = null; u.bad = null; }
    if (target && target.k === 'b' && target.type === 'tunnel' && target.owner === p.id) { // 2.5 გვირაბი: walk in, come out at the exit
      if (target.progress < 1) return { msg: 'tunnelBuild' };
      if (!this.tunnelReady(target)) return { msg: this.ents.get(target.to) ? 'tunnelDig' : 'tunnelNoExit' };
      const walkers = units.filter(u => !UNITS[u.type].naval && !UNITS[u.type].fly);
      for (const u of walkers) { u.st = ST.board; u.target = target.id; u.task = null; u.path = null; u.repath = 0; }
      if (walkers.length) return { ack: 'board' };
    }
    // walkers clicking their own transport get on board
    if (target && target.k === 'u' && target.type === 'transport' && target.owner === p.id) {
      const riders = units.filter(u => !UNITS[u.type].naval);
      for (const u of riders) { u.st = ST.board; u.target = target.id; u.task = null; u.path = null; u.repath = 0; }
      if (riders.length) return { ack: 'board' };
    }
    if (target && target.k === 'u' && target.owner === NATURE && TAMEABLE.has(target.type)) { // #26: villagers tame, soldiers hunt (no food)
      const vs = units.filter(u => u.type === 'villager');
      if (vs.length) {
        if (!(p.tech || []).includes('taming')) return { msg: 'needTaming' };
        if (!this.nearestRanch(p, target.x, target.y)) return { msg: 'needRanch' };
        if (target.ledBy && this.ents.has(target.ledBy)) return { msg: 'tamed' };
        const v = vs.sort((a, b) => Math.hypot(a.x - target.x, a.y - target.y) - Math.hypot(b.x - target.x, b.y - target.y))[0];
        v.st = ST.gather; v.task = { tame: target.id }; v.target = 0; v.path = null; v.repath = 0; v.auto = null;
        for (const u of units) if (u !== v) this.setMove(u, target.x, target.y);
        return { ack: 'gather' };
      }
    }
    const boats = units.filter(u => UNITS[u.type].naval);
    if (boats.length) {
      const rest = units.filter(u => !UNITS[u.type].naval);
      const r = this.boatOrder(p, boats, x, y, target);
      if (!rest.length) return r;
      units.length = 0; units.push(...rest);
    }
    if (target && !this.allies(p.id, target.owner)) {
      if (this.isProt(target.owner)) return { msg: 'protected' };
      if (target.owner > 0) { p.protUntil = 0; this.breakTruce(p); } // attacking a player ends your own protection (a truce is lost with its gold)
      for (const u of units) this.setAttack(u, target);
      return { ack: 'attack' };
    }
    if (target && (target.owner === p.id || (units.length && units.every(u => u.owner === target.owner) && this.lends(target.owner, p)))) { // 2.4: a teammate's villagers work at that teammate's own buildings
      const nuns = units.filter(u => u.type === 'nun');
      for (const u of nuns) this.setHeal(u, target);
      if (target.k === 'u') { for (const u of units) if (u.type !== 'nun') this.setMove(u, target.x, target.y); return { ack: 'move' }; }
      for (const u of units) {
        if (u.type === 'nun') continue;
        if (u.type !== 'villager') { this.setMove(u, target.x + target.size / 2, target.y + target.size + 0.5); continue; }
        if (target.progress < 1 || target.hp < BUILDINGS[target.type].hp) { u.st = ST.build; u.target = target.id; u.task = null; this.reqPathRect(u, target.x, target.y, target.x + target.size - 1, target.y + target.size - 1, 1); }
        else if (BUILDINGS[target.type].workers) { if (!this.setMine(u, target)) this.setMove(u, target.x + target.size / 2, target.y + target.size + 0.5); }
        else if (BUILDINGS[target.type].drop && u.carryN > 0) { u.st = ST.ret; u.dropId = target.id; u.path = null; }
        else this.setMove(u, target.x + target.size / 2, target.y + target.size + 0.5);
      }
      return { ack: 'move' };
    }
    const t = this.tiles[ty * W + tx];
    if (RES_OF[t] && t !== T.FISH) {
      let any = false;
      for (const u of units) {
        if (u.type === 'villager') { this.setGather(u, tx, ty); any = true; }
        else this.setMove(u, tx + 0.5, ty + 0.5);
      }
      return { ack: any ? 'gather' : 'move' };
    }
    // formation move
    if (form >= 1 && form <= 4 && units.length > 1) { this.formation(units, x, y, form); return { ack: 'move' }; }
    const n = units.length, cols = Math.ceil(Math.sqrt(n));
    units.forEach((u, k) => {
      const ox = (k % cols) - (cols - 1) / 2, oy = Math.floor(k / cols) - (cols - 1) / 2;
      this.setMove(u, x + ox * 0.9, y + oy * 0.9);
    });
    return { ack: 'move' };
  }

  // ---------- boats ----------
  nearestSail(x, y, maxR = 8) { // nearest open water tile to (x, y)
    const tx = Math.floor(x), ty = Math.floor(y);
    for (let r = 0; r <= maxR; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const xx = tx + dx, yy = ty + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      if (this.sail(yy * W + xx)) return [xx, yy];
    }
    return null;
  }
  boatOrder(p, boats, x, y, target) {
    const tx = Math.floor(x), ty = Math.floor(y), t = this.tiles[ty * W + tx];
    if (target && !this.allies(p.id, target.owner)) {
      if (this.isProt(target.owner)) return { msg: 'protected' };
      if (target.owner > 0) { p.protUntil = 0; this.breakTruce(p); }
      for (const u of boats) this.setAttack(u, target);
      return { ack: 'attack' };
    }
    if (target && target.owner === p.id && target.k === 'b' && BUILDINGS[target.type].boatDrop) { // back to the port with the catch
      for (const u of boats) if (u.carryN > 0) { u.st = ST.ret; u.dropId = target.id; u.path = null; } else { const s = this.nearestSail(target.x + 1, target.y + 1, 4); if (s) this.setMove(u, s[0] + 0.5, s[1] + 0.5); }
      return { ack: 'move' };
    }
    let any = false;
    for (const u of boats) {
      if (t === T.FISH && UNITS[u.type].fisher) { this.setGather(u, tx, ty); any = true; continue; }
      if (NAV[t]) { this.setMove(u, x + (Math.random() - 0.5) * Math.min(3, boats.length * 0.3), y + (Math.random() - 0.5) * Math.min(3, boats.length * 0.3)); continue; }
      // clicked on land: sail to the nearest water there; a loaded transport drops its troops on that shore
      const s = this.nearestSail(x, y, 10);
      if (!s) continue;
      this.setMove(u, s[0] + 0.5, s[1] + 0.5);
      if (u.type === 'transport' && u.cargo && u.cargo.length) u.unloadAt = [tx, ty];
    }
    return { ack: any ? 'gather' : 'move' };
  }
  loadUnit(boat, u) { // the unit leaves the map and rides inside the boat
    if ((boat.cargo = boat.cargo || []).length >= UNITS.transport.cap) return false;
    this.ents.delete(u.id); this.buckets[u.bk].delete(u.id);
    u.st = ST.idle; u.path = null; u.task = null; u.target = 0; u.inQ = false; u.bad = null; u.goal = null;
    boat.cargo.push(u);
    return true;
  }
  unload(boat, tx, ty) { // put everyone ashore near (tx, ty), or near the boat
    if (!boat.cargo || !boat.cargo.length) return 0;
    const cx = tx != null ? tx : Math.floor(boat.x), cy = ty != null ? ty : Math.floor(boat.y);
    let n = 0;
    for (let r = 0; r <= 5 && boat.cargo.length; r++) for (let dy = -r; dy <= r && boat.cargo.length; dy++) for (let dx = -r; dx <= r && boat.cargo.length; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= W || y >= H || !this.walk(y * W + x)) continue;
      if (Math.hypot(x + 0.5 - boat.x, y + 0.5 - boat.y) > 3.5) continue; // only the shore next to the boat
      const u = boat.cargo.shift();
      u.x = x + 0.3 + Math.random() * 0.4; u.y = y + 0.3 + Math.random() * 0.4; u.st = ST.idle; u.path = null;
      this.ents.set(u.id, u); u.bk = this.bucketOf(u); this.buckets[u.bk].add(u.id); n++;
    }
    if (n) this.events.push({ e: 'splash', x: boat.x, y: boat.y });
    return n;
  }
  cmdUnload(p, ids) { for (const u of this.ownUnits(p, ids)) if (u.type === 'transport') { if (!this.unload(u)) { const s = this.nearestLand(u.x, u.y); if (s) { u.unloadAt = s; } } } return { ack: 'move' }; }
  nearestLand(x, y) { const tx = Math.floor(x), ty = Math.floor(y); for (let r = 1; r <= 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const xx = tx + dx, yy = ty + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && this.walk(yy * W + xx)) return [xx, yy]; } return null; }

  cmdRally(u, [x, y]) { // a rally point on a resource puts new villagers straight to work
    const tx = Math.floor(x), ty = Math.floor(y);
    if (u.type === 'villager' && tx >= 0 && ty >= 0 && tx < W && ty < H) {
      const i = ty * W + tx, o = this.ents.get(this.occ[i]);
      if (this.res[i] > 0 && RES_OF[this.tiles[i]]) { this.setGather(u, tx, ty); return; }
      if (o && o.type === 'farm' && o.owner === u.owner && o.progress >= 1 && this.setMine(u, o, true)) return;
      if (o && o.type === 'mine' && o.owner === u.owner && o.progress >= 1 && this.setMine(u, o, true)) return;
    }
    this.setMove(u, x, y);
  }

  setMove(u, x, y) {
    x = Math.max(0, Math.min(W - 0.01, x)); y = Math.max(0, Math.min(H - 0.01, y));
    u.st = ST.move; u.task = null; u.target = 0; u.dest = [x, y]; u.fspd = 0;
    this.reqPathRect(u, Math.floor(x), Math.floor(y), Math.floor(x), Math.floor(y), 0);
  }
  setGather(u, tx, ty) {
    u.st = ST.gather; u.task = { tx, ty, farm: 0, r: RES_OF[this.tiles[ty * W + tx]] }; u.target = 0;
    this.reqPathRect(u, tx, ty, tx, ty, 1);
  }
  minersOf(b) { let n = 0; for (const e of this.ents.values()) if (e.k === 'u' && e.task && e.task.mine === b.id) n++; return n; }
  setMine(u, b, quiet = false) {
    let n = 0; for (const e of this.ents.values()) if (e.k === 'u' && e !== u && e.task && e.task.mine === b.id) n++;
    if (n >= BUILDINGS[b.type].workers) { const p = this.players.get(u.owner); if (p && !quiet) p.notify = { e: 'mineFull', x: b.x, y: b.y, b: b.type, n: BUILDINGS[b.type].workers }; return false; }
    u.st = ST.gather; u.task = { mine: b.id, r: 'g' }; u.target = 0; u.mt = 0;
    this.reqPathRect(u, b.x, b.y, b.x + b.size - 1, b.y + b.size - 1, 1);
    return true;
  }
  setGatherFarm(u, b) {
    u.st = ST.gather; u.task = { farm: b.id, r: 'f' }; u.target = 0;
    this.reqPathRect(u, b.x, b.y, b.x + b.size - 1, b.y + b.size - 1, 1);
  }
  setAttack(u, t) { if (t.k === 'b' && BUILDINGS[t.type].indestr) { u.st = ST.idle; u.path = null; u.target = 0; return; } // 2.5: a tunnel can't be attacked
    if (!UNITS[u.type].atk || (UNITS[u.type].onlyBuildings && t.k !== 'b')) { this.setMove(u, t.k === 'b' ? t.x : t.x, t.k === 'b' ? t.y : t.y); return; } u.st = ST.attack; u.target = t.id; u.task = null; u.path = null; u.repath = 0; u.autoAtk = false; }
  setHeal(u, t) { u.st = ST.heal; u.target = t.id; u.task = null; u.path = null; u.repath = 0; }

  onShore(x, y, size) { // at least 2 sea/lake tiles touch the building
    let n = 0;
    for (let yy = y - 1; yy <= y + size; yy++) for (let xx = x - 1; xx <= x + size; xx++) {
      if (xx >= x && xx < x + size && yy >= y && yy < y + size) continue;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const t = this.tiles[yy * W + xx]; if (t === T.SEA || t === T.FISH || (t === T.WATER && this.lakeish(xx, yy))) n++;
    }
    return n >= 2;
  }
  lakeish(x, y) { let n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const t = this.tiles[(y + dy) * W + x + dx]; if (t === T.WATER || t === T.SEA || t === T.FISH) n++; } return n >= 5; } // open water, not a 1-tile river
  canPlace(x, y, size) {
    if (x < 0 || y < 0 || x + size > W || y + size > H) return false;
    for (let yy = y; yy < y + size; yy++) for (let xx = x; xx < x + size; xx++) {
      const i = yy * W + xx, t = this.tiles[i];
      if (!(t === T.GRASS || t === T.HILL || t === T.SAND || t === T.SWAMP || t === T.ROAD) || this.occ[i]) return false;
    }
    return true;
  }
  canPlaceType(type, x, y) { // roads go on open ground (not on roads), bridges on river water, ports on the shore
    const d = BUILDINGS[type];
    if (d.shore) return this.canPlace(x, y, d.size) && this.onShore(x, y, d.size);
    if (!d.tile) return this.canPlace(x, y, d.size);
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    const i = y * W + x, t = this.tiles[i];
    if (this.occ[i]) return false;
    if (d.tile === 'MOAT') return t === T.GRASS || t === T.HILL || t === T.SAND;
    return d.onWater ? (t === T.WATER || t === T.FORD) : (t === T.GRASS || t === T.HILL || t === T.SAND || t === T.SWAMP);
  }

  countType(p, type) { let n = 0; for (const id of this.bset(p)) { const e = this.ents.get(id); if (e && e.type === type) n++; } return n; }

  placeAt(p, type, x, y, free = false) {
    const d = BUILDINGS[type];
    if (!free) this.pay(p, d.cost);
    const b = this.createBuilding(p, type, x, y, false);
    this.query(x, y, x + d.size, y + d.size, (e) => {
      if (e.k === 'u' && e.x >= x && e.x < x + d.size && e.y >= y && e.y < y + d.size) {
        const s = this.freeTileNear(x, y, x + d.size - 1, y + d.size - 1);
        if (s) { e.x = s[0] + 0.5; e.y = s[1] + 0.5; e.path = null; this.rebucket(e); }
      }
    });
    return b;
  }

  rocky(x, y, size) { // a mine must touch mountains, stone or gold
    for (let yy = y - 1; yy <= y + size; yy++) for (let xx = x - 1; xx <= x + size; xx++) {
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const t = this.tiles[yy * W + xx]; if (t === T.MOUNTAIN || t === T.STONE || t === T.GOLD) return true;
    }
    return false;
  }
  cmdBuild(p, ids, type, x, y, q = false) {
    const d = BUILDINGS[type];
    if (!d) return;
    if (d.deco) {
      x = Math.floor(x); y = Math.floor(y);
      const token = p.decoTokens && p.decoTokens[type] > 0;
      if (d.premium && !token) return { err: 'needToken' };
      if (!token && !this.hasDone(p, 'market')) return { err: 'needMarket' };
      if ((p.nd || 0) >= RULES.maxDecos + (p.decoExtra || 0)) return { err: 'decoLimit' };
      if (d.limit && this.countType(p, type) >= d.limit) return { err: 'bannerLimit', n: d.limit };
      if (!this.canPlace(x, y, 1)) return { err: 'badPlace' };
      let near = false;
      for (const id of this.bset(p)) { const b = this.ents.get(id); if (b && Math.hypot(b.x - x, b.y - y) < RULES.buildRadius) { near = true; break; } }
      if (!near) return { err: 'tooFar' };
      if (token) { p.decoTokens[type]--; if (!p.decoTokens[type]) delete p.decoTokens[type]; }
      else { if (!this.canAfford(p, d.cost)) return { err: 'noRes' }; this.pay(p, d.cost); }
      this.createBuilding(p, type, x, y, true);
      return { ack: 'build' };
    }
    if (d.line) return this.cmdBuildLine(p, ids, type, [[x, y]]);
    if (d.dug) return { err: 'bad' }; // 2.5: the tunnel exit is placed from the entrance
    if (d.lvl && (!this.worldId || (p.lvl || 0) < d.lvl)) return { err: 'needLevel', lvl: d.lvl }; // 2.3: level rewards (public servers)
    if (d.coast && !this.coastOK(Math.floor(x), Math.floor(y), d.size)) return { err: 'needSea' };
    if (d.mine && !this.rocky(Math.floor(x), Math.floor(y), d.size)) return { err: 'needRock' };
    const units = this.ownUnits(p, ids).filter(u => u.type === 'villager');
    if (!units.length) return { err: 'needVillager' };
    x = Math.floor(x); y = Math.floor(y);
    if (d.gate) { // a gate may be placed on top of your own fence/wall: it replaces that segment
      const i = y * W + x, o = this.ents.get(this.occ[i]);
      if (o && o.owner === p.id && (o.type === 'fence' || o.type === 'wall')) {
        if (!this.canAfford(p, d.cost)) return { err: 'noRes' };
        this.removeEnt(o);
      }
    }
    if (type === 'tc' && this.countType(p, 'tc') >= RULES.maxTC) return { err: 'tcLimit' };
    if (d.limit && this.countType(p, type) >= d.limit) return { err: 'onlyOne' };
    if (d.needs && !this.hasDone(p, d.needs)) return { err: d.needs === 'market' ? 'needMarket' : 'needPalace' };
    if (!this.canPlace(x, y, d.size)) return { err: 'badPlace' };
    if (d.nearOwn && !this.nearOwnBld(p, x + d.size / 2, y + d.size / 2)) return { err: 'nearOwn' }; // 2.5 გვირაბი
    if (d.shore && !this.onShore(x, y, d.size)) return { err: 'needShore' };
    if (!units.some(u => this.canReach(u, x, y, d.size))) return { err: 'noPath' }; // only when it can't be reached at all (another island)
    if (p.nb - (p.nd || 0) >= this.maxBld(p)) return { err: 'bldLimit' };
    const free = p.freeBuilds > 0 && !d.wall && !d.small;
    if (!free && !this.canAfford(p, d.cost)) return { err: 'noRes' };
    if (free) p.freeBuilds--;
    const b = this.placeAt(p, type, x, y, free);
    for (const u of units) this.orderBuild(u, b, q);
    return { ack: 'build' };
  }

  // fences & walls placed as a line of 1x1 segments
  cmdBuildLine(p, ids, type, tiles, q = false) {
    const d = BUILDINGS[type];
    if (!d || !(d.wall || d.line) || !Array.isArray(tiles) || !tiles.length) return;
    if (d.needs && !this.hasDone(p, d.needs)) return { err: d.needs === 'market' ? 'needMarket' : 'needPalace' };
    const units = this.ownUnits(p, ids).filter(u => u.type === 'villager');
    if (!units.length) return { err: 'needVillager' };
    tiles = tiles.slice(0, d.onWater ? RULES.maxBridge : RULES.maxWallLine).map(t => [Math.floor(+t[0]), Math.floor(+t[1])]).filter(t => Number.isFinite(t[0]) && Number.isFinite(t[1]));
    const [fx, fy] = tiles[0];
    if (!units.some(u => this.canReach(u, fx, fy, 1))) return { err: 'noPath' };
    const placed = [];
    let poor = false;
    for (const [x, y] of tiles) {
      if (Math.abs(x - fx) > RULES.maxWallLine || Math.abs(y - fy) > RULES.maxWallLine) continue;
      if (!this.canPlaceType(type, x, y)) continue;
      if (!this.canAfford(p, d.cost)) { poor = true; break; }
      if (p.nb - (p.nd || 0) >= this.maxBld(p)) break;
      placed.push(this.placeAt(p, type, x, y));
    }
    if (!placed.length) return { err: poor ? 'noRes' : 'badPlace' };
    // everyone gets the whole line as a queue, starting at a different piece (bridges: all from the bank outwards)
    units.forEach((u, k) => {
      const s0 = d.onWater ? 0 : Math.min(placed.length - 1, Math.floor(k * placed.length / units.length));
      const order = placed.slice(s0).concat(placed.slice(0, s0));
      this.orderBuild(u, order[0], q); if (!u.bq) u.bq = []; for (const b of order.slice(1)) u.bq.push(b.id);
    });
    return poor ? { err: 'noRes', ack: 'build' } : { ack: 'build' };
  }

  setBuild(u, b) { if (u.st === ST.gather && u.task) u.prevTask = u.task; u.st = ST.build; u.target = b.id; u.task = null; u.bfail = 0; this.reqPathRect(u, b.x, b.y, b.x + b.size - 1, b.y + b.size - 1, 1); }
  orderBuild(u, b, queue) { // B4: Shift adds to the villager's build queue, otherwise it replaces it
    const cur = this.ents.get(u.target);
    if (queue && u.st === ST.build && cur && cur.progress < 1) { (u.bq = u.bq || []).push(b.id); return; }
    u.bq = []; u.auto = null; this.setBuild(u, b);
  }
  nextQueued(u) { while (u.bq && u.bq.length) { const b = this.ents.get(u.bq.shift()); if (b && b.owner === u.owner && b.progress < 1) return b; } return null; }

  cmdResearch(p, bid, tech) {
    const b = this.ents.get(bid);
    const t = TECHS[tech];
    if (!t || !b || b.k !== 'b' || b.owner !== p.id || b.progress < 1 || TECH_AT[tech] !== b.type) return;
    p.researching = p.researching || [];
    if (p.tech.includes(tech) || p.researching.includes(tech)) return;
    if (t.req && !p.tech.includes(t.req)) return { err: 'needTech' };
    if (b.q.length >= RULES.maxQueue) return { err: 'queueFull' };
    if (!this.canAfford(p, t.cost)) return { err: 'noRes' };
    this.pay(p, t.cost);
    p.researching.push(tech);
    b.q.push({ tech, t: t.time });
    return { ack: 'research' };
  }

  cmdSurrender(p) {
    this.wipeOut(p);
    p.protUntil = 0;
    this.events.push({ e: 'surrender', x: p.home ? p.home[0] : 0, y: p.home ? p.home[1] : 0 });
  }

  wipeOut(p) {
    for (const id of [...this.bset(p)]) { const e = this.ents.get(id); if (e) this.removeEnt(e); }
    for (const e of [...this.ents.values()]) if (e.owner === p.id) this.removeEnt(e);
    p.defeated = true; p.decayAt = 0;
  }

  // ---------- villager auto-work ----------
  cmdAuto(p, ids, r) {
    if (!'fwgs'.includes(r) || r.length !== 1) return;
    let n = 0;
    for (const u of this.ownUnits(p, ids)) if (u.type === 'villager') { u.auto = r; u.bad = null; this.autoJob(u); n++; }
    return n ? { ack: 'gather' } : { err: 'needVillager' };
  }

  // find work for a villager set to auto-gather resource r
  autoJob(u) {
    const r = u.auto; if (!r) return false;
    const p = this.players.get(u.owner);
    const drop = this.nearestDrop(u) || u;
    const dx = drop.k === 'b' ? drop.x + drop.size / 2 : u.x, dy = drop.k === 'b' ? drop.y + drop.size / 2 : u.y;
    if (r === 'f') {
      // 1) a farm with fewer than 2 workers  2) berries  3) hunt deer  4) build a new farm
      let best = null, bd = 1e9;
      for (const id of this.bset(p)) {
        const f = this.ents.get(id);
        if (!f || !BUILDINGS[f.type].farm || f.progress < 1) continue;
        const d = Math.hypot(f.x - u.x, f.y - u.y); if (d > 30) continue;
        const w = this.minersOf(f);
        if (w < BUILDINGS.farm.workers && d < bd) { bd = d; best = f; }
      }
      if (best && this.setMine(u, best, true)) return true;
      const n = this.nearestRes(dx, dy, 14, 'f', u.bad);
      if (n) { this.setGather(u, n[0], n[1]); return true; }
      if (drop.k === 'b' && p.res.w >= BUILDINGS.farm.cost.w) {
        const spot = this.findBuildSpot(drop, 2, 9);
        if (spot) { const f = this.placeAt(p, 'farm', spot[0], spot[1]); this.setBuild(u, f); return true; }
      }
      return false;
    }
    const n = this.nearestRes(dx, dy, 20, r, u.bad);
    if (n) { this.setGather(u, n[0], n[1]); return true; }
    return false;
  }

  findBuildSpot(b, size, r) {
    const cx = b.x + b.size / 2, cy = b.y + b.size / 2;
    for (let rad = b.size; rad <= r; rad++) for (let k = 0; k < 24; k++) {
      const a = Math.random() * Math.PI * 2, x = Math.round(cx + Math.cos(a) * rad - size / 2), y = Math.round(cy + Math.sin(a) * rad - size / 2);
      if (!this.canPlace(x, y, size)) continue;
      let ok = true; // keep a free ring so villagers are not walled in
      for (let yy = y - 1; yy <= y + size && ok; yy++) for (let xx = x - 1; xx <= x + size && ok; xx++) { const i = yy * W + xx; if (xx < 0 || yy < 0 || xx >= W || yy >= H || this.occ[i]) ok = false; }
      if (ok) return [x, y];
    }
    return null;
  }

  // ---------- teams ----------
  team(p) { return p.team ? this.teams.get(p.team) : null; }
  cmdInvite(p, name) {
    if (!this.hasDone(p, 'palace')) return { err: 'needPalace' };
    const q = this.findByName(String(name || '').trim());
    if (!q || q === p) return { err: 'noPlayer' };
    let t = this.team(p);
    if (t && t.members.length >= RULES.teamMax) return { err: 'teamFull' };
    if (q.team && q.team === p.team) return { err: 'alreadyTeam' };
    if (!t) { t = { id: this.nextTeam++, members: [p.id] }; this.teams.set(t.id, t); p.team = t.id; this.walkCache.clear(); }
    q.invite = { tid: t.id, from: p.name, at: Date.now() };
    q.notify = { e: 'teamInvite', from: p.name };
    return { ack: 'invite' };
  }
  shareExplored(t) { // 2.2: teammates see every place any of them has explored
    if (!t) return; // 2.2.1: only players with the palace research „რუკების გაცვლა“ (mapshare) get their teammates' explored map
    const ms = t.members.map(id => this.players.get(id)).filter(Boolean), all = new Uint8Array(W * H);
    for (const m of ms) if (m.explored) for (let i = 0; i < all.length; i++) if (m.explored[i]) all[i] = 1;
    for (const m of ms) if (m.tech.includes('mapshare')) { m.explored = all.slice(); m.exDirty = true; }
  }
  cmdTeamAccept(p) {
    if (!this.hasDone(p, 'palace')) return { err: 'needPalace' };
    const inv = p.invite; p.invite = null;
    const t = inv && this.teams.get(inv.tid);
    if (!t || Date.now() - inv.at > 10 * 60e3) return { err: 'noInvite' };
    if (t.members.length >= RULES.teamMax) return { err: 'teamFull' };
    this.leaveTeam(p);
    t.members.push(p.id); p.team = t.id; this.walkCache.clear();
    for (const id of t.members) { const m = this.players.get(id); if (m && m !== p) m.notify = { e: 'teamJoin', name: p.name }; }
    this.shareExplored(t);
    return { ack: 'team' };
  }
  leaveTeam(p) {
    const t = this.team(p); if (!t) return;
    t.members = t.members.filter(id => id !== p.id); p.team = 0;
    if (t.members.length <= 1) { for (const id of t.members) { const m = this.players.get(id); if (m) m.team = 0; } this.teams.delete(t.id); }
    this.walkCache.clear();
  }

  // ---------- market ----------
  hasDone(p, type) { for (const id of this.bset(p)) { const e = this.ents.get(id); if (e && e.type === type && e.progress >= 1) return true; } return false; }
  protect(p, min) { p.protUntil = Math.max(Date.now(), p.protUntil || 0) + min * 60e3; }
  hasMarket(p) { for (const id of this.bset(p)) { const e = this.ents.get(id); if (e && e.type === 'market' && e.progress >= 1) return true; } return false; }
  cmdMarket(p, m) {
    if (!this.hasDone(p, 'palace')) return { err: 'needPalace' };
    if (!this.hasMarket(p)) return { err: 'needMarket' };
    const r = String(m.r || ''); if (!['f', 'w', 's'].includes(r)) return;
    if (m.op === 'buy') {
      const own = (p.fairUntil || 0) > Date.now() ? 1 - (p.fairPct || 20) / 100 : 1; // own trade fair (shop)
      const price = Math.round(this.market[r] * (this.evOn('fair') ? 0.5 : 1) * own);
      if (p.res.g < price) return { err: 'noRes' };
      p.res.g -= price; p.res[r] += 100; if (this.evOn('fair')) this.evScore(p, price);
      this.market[r] = Math.min(MARKET.max, this.market[r] * (1 + MARKET.step));
    } else if (m.op === 'sell') {
      if (p.res[r] < 100) return { err: 'noRes' };
      const ownS = (p.fairUntil || 0) > Date.now() ? 1 + (p.fairPct || 20) / 100 : 1;
      p.res[r] -= 100; p.res.g += Math.round(this.market[r] * MARKET.sellCut * ownS); if (this.evOn('fair')) this.evScore(p, Math.round(this.market[r] * MARKET.sellCut));
      this.market[r] = Math.max(MARKET.min, this.market[r] * (1 - MARKET.step));
    } else return;
    return { ack: 'trade' };
  }
  cmdOffer(p, m) {
    if (!this.hasDone(p, 'palace')) return { err: 'needPalace' };
    if (!this.hasMarket(p)) return { err: 'needMarket' };
    const gr = String(m.gr), wr = String(m.wr), gn = Math.floor(+m.gn), wn = Math.floor(+m.wn);
    if (!'fwgs'.includes(gr) || !'fwgs'.includes(wr) || gr === wr || gr.length !== 1 || wr.length !== 1) return;
    if (!(gn >= 10 && gn <= 5000 && wn >= 10 && wn <= 5000)) return { err: 'badOffer' };
    if (this.offers.filter(o => o.from === p.id).length >= 3) return { err: 'tooManyOffers' };
    const to = +m.to || 0, tp = to ? this.players.get(to) : null; if (to && (!tp || tp.sys || to === p.id)) return { err: 'notHere' };
    if (p.res[gr] < gn) return { err: 'noRes' };
    p.res[gr] -= gn; // held until accepted or cancelled
    this.offers.push({ id: this.nextOffer++, from: p.id, gr, gn, wr, wn, at: Date.now(), to: to || undefined });
    if (tp) tp.notify = { e: 'offerFor', name: p.name };
    return { ack: 'offer' };
  }
  cmdMoveDeco(p, id, x, y) { // 2.2: move one of your decorations for a little wood and stone
    const b = this.ents.get(+id), d = b && BUILDINGS[b.type]; x = Math.floor(x); y = Math.floor(y);
    if (!b || b.owner !== p.id || !d.deco) return { err: 'badPlace' };
    if (!this.canAfford(p, RULES.decoMove)) return { err: 'noRes' };
    let near = false;
    for (const bid of this.bset(p)) { const o = this.ents.get(bid); if (o && o !== b && !BUILDINGS[o.type].deco && Math.hypot(o.x - x, o.y - y) < RULES.buildRadius) { near = true; break; } }
    if (!near) return { err: 'tooFar' };
    const cells = (bx, by, v) => { for (let yy = by; yy < by + d.size; yy++) for (let xx = bx; xx < bx + d.size; xx++) this.occ[yy * W + xx] = v; };
    cells(b.x, b.y, 0);
    if (!this.canPlace(x, y, d.size)) { cells(b.x, b.y, b.id); return { err: 'badPlace' }; }
    this.pay(p, RULES.decoMove);
    b.x = x; b.y = y; cells(x, y, b.id); this.rebucket(b); if (this.walkCache) this.walkCache.clear();
    this.events.push({ e: 'built', x: x + d.size / 2, y: y + d.size / 2, o: p.id });
    return { ack: 'moved' };
  }
  cmdGiftDeco(p, to, d) { // #15: give one of your decoration tokens to another player
    const q = this.players.get(+to); d = String(d || '');
    if (!q || q.sys || q.id === p.id) return { err: 'notHere' };
    if (!p.decoTokens || !(p.decoTokens[d] > 0) || !BUILDINGS[d] || !BUILDINGS[d].deco) return { err: 'noToken' };
    p.decoTokens[d]--; if (!p.decoTokens[d]) delete p.decoTokens[d];
    q.decoTokens = q.decoTokens || {}; q.decoTokens[d] = (q.decoTokens[d] || 0) + 1;
    q.notify = { e: 'gotGift', name: p.name, d };
    return { ack: 'gifted' };
  }
  cmdAcceptOffer(p, id) {
    const o = this.offers.find(o => o.id === id);
    if (!o || o.from === p.id || (o.to && o.to !== p.id)) return;
    if (!this.hasDone(p, 'palace')) return { err: 'needPalace' };
    if (!this.hasMarket(p)) return { err: 'needMarket' };
    if (p.res[o.wr] < o.wn) return { err: 'noRes' };
    const seller = this.players.get(o.from);
    p.res[o.wr] -= o.wn; p.res[o.gr] += o.gn;
    if (seller) { seller.res[o.wr] += o.wn; seller.notify = { e: 'offerTaken', by: p.name }; }
    this.offers = this.offers.filter(x => x !== o);
    return { ack: 'trade' };
  }
  cmdCancelOffer(p, id) {
    const o = this.offers.find(o => o.id === id && o.from === p.id);
    if (!o) return;
    p.res[o.gr] += o.gn; this.offers = this.offers.filter(x => x !== o);
    return { ack: 'trade' };
  }
  marketView(p = {}) {
    const fk = this.evOn('fair') ? 0.5 : 1;
    return { prices: { f: Math.round(this.market.f * fk), w: Math.round(this.market.w * fk), s: Math.round(this.market.s * fk) }, cut: MARKET.sellCut / fk,
      offers: this.offers.filter(o => !o.to || o.to === p.id || o.from === p.id).map(o => ({ id: o.id, from: (this.players.get(o.from) || {}).name || '?', mine: o.from, gr: o.gr, gn: o.gn, wr: o.wr, wn: o.wn, to: o.to ? (this.players.get(o.to) || {}).name || '?' : undefined })) }; // a directed offer is seen only by its two players
  }

  cmdTrain(p, bid, type, n = 1) {
    const b = this.ents.get(bid);
    if (!b || b.k !== 'b' || b.owner !== p.id || b.progress < 1) return;
    const d = BUILDINGS[b.type];
    if (!d.trains || !d.trains.includes(type)) return;
    n = Math.max(1, Math.min(RULES.maxQueue, n | 0));
    let added = 0;
    for (let i = 0; i < n; i++) {
      if (b.q.length >= RULES.maxQueue) { if (!added) return { err: 'queueFull' }; break; }
      const c = UNITS[type].cost;
      if (!this.canAfford(p, c)) { if (!added) return { err: 'noRes' }; break; }
      const ud = UNITS[type];
      if (ud.lvl && (!this.worldId || (p.lvl || 0) < ud.lvl)) return { err: 'needLevel', lvl: ud.lvl }; // 2.4: LVL rewards
      if (ud.max && this.countUnits(p, type) + this.queued(p, type) >= ud.max) { if (!added) return { err: 'unitMax', n: ud.max }; break; }
      if (ud.hero && p.heroAt) return { err: 'heroWait' };
      this.pay(p, c);
      b.q.push({ type, t: ud.time * (ud.cls === 'cav' && p.rstable ? BAL.royalStable.cavTime : 1) });
      added++;
    }
    return { ack: 'train' };
  }
  cmdRepeat(p, bid, type) { // keep training this unit whenever the queue runs empty (off when type is empty)
    const b = this.ents.get(bid);
    if (!b || b.k !== 'b' || b.owner !== p.id) return;
    const d = BUILDINGS[b.type];
    if (type && UNITS[type] && (UNITS[type].hero || UNITS[type].max === 1)) return { err: 'noRepeat' }; // 2.5.1: a one-of-a-kind unit can't be repeated
    b.rep = type && d.trains && d.trains.includes(type) ? type : null;
    return { ack: 'repeat' };
  }

  cmdCancel(p, bid) {
    const b = this.ents.get(bid);
    if (!b || b.k !== 'b' || b.owner !== p.id || !b.q.length) return;
    const it = b.q.pop();
    if (it.tech) { p.researching = (p.researching || []).filter(t => t !== it.tech); for (const [k, v] of Object.entries(TECHS[it.tech].cost)) p.res[k] += v; return; }
    for (const [k, v] of Object.entries(UNITS[it.type].cost)) p.res[k] += v;
  }

  cmdSetRally(p, bid, x, y) {
    const b = this.ents.get(bid);
    if (!b || b.k !== 'b' || b.owner !== p.id) return;
    b.rally = [Math.max(0, Math.min(W - 1, x)), Math.max(0, Math.min(H - 1, y))];
  }

  cmdStop(p, ids) { for (const u of this.ownUnits(p, ids)) { u.st = ST.idle; u.path = null; u.task = null; u.target = 0; u.amove = null; } }

  countUnits(p, type) { let n = 0; for (const e of this.ents.values()) if (e.k === 'u' && e.owner === p.id && e.type === type) n++; return n; }
  queued(p, type) { let n = 0; for (const id of this.bset(p)) { const b = this.ents.get(id); if (b && b.q) for (const q of b.q) if (q.type === type) n++; } return n; }
  maxBld(p) { return ((this.opts && this.opts.maxBld) || RULES.maxBuildings) + ((p.tech || []).includes('fort1') ? BAL.fort.fort1.bld : 0); }
  // ---------- 2.3 XP and levels ----------
  addXP(p, n, why) {
    if (!p || p.sys || !this.worldId || !(n > 0)) return; // public servers only
    p.xp = (p.xp || 0) + n; const L = levelOf(p.xp);
    if (L > (p.lvl || 0)) { p.lvl = L; p.notify = { e: 'levelUp', lvl: L }; this.events.push({ e: 'lvlup', o: p.id }); }
    p.xpGain = (p.xpGain || 0) + n; p.xpWhy = why;
  }
  heroTick(now) { // 2.4 ამირანი: back at the town hall after his rest; heals soldiers around him
    const A = BAL.amirani;
    for (const p of this.players.values()) if (p.heroAt && now >= p.heroAt) { const tc = this.townHall(p); if (!tc) continue; p.heroAt = 0; const h = this.spawnUnitNear(tc, 'amirani'); if (h) p.notify = { e: 'heroBack' }; }
    for (const u of this.ents.values()) if (u.k === 'u' && u.type === 'amirani') this.query(u.x - A.healR, u.y - A.healR, u.x + A.healR, u.y + A.healR, (e) => {
      if (e.k === 'u' && e !== u && e.owner === u.owner && MILITARY.has(e.type) && e.hp < UNITS[e.type].hp && Math.hypot(e.x - u.x, e.y - u.y) <= A.healR) e.hp = Math.min(UNITS[e.type].hp, e.hp + A.healPerSec);
    });
  }
  cmdTrade(p, ids, targetId) { // 2.4 ქარავანი: right-click a friendly market far away → back and forth, gold for each trip home
    const t = this.ents.get(+targetId), C = BAL.caravan; if (!t || t.type !== 'market' || t.progress < 1 || !this.allies(p.id, t.owner)) return null;
    const cars = this.ownUnits(p, ids).filter(u => UNITS[u.type].trade); if (!cars.length) return null;
    let home = null, bd = 1e9; for (const id of this.bset(p)) { const b = this.ents.get(id); if (b && b.type === 'market' && b.progress >= 1 && b !== t) { const d = Math.hypot(b.x - cars[0].x, b.y - cars[0].y); if (d < bd) { bd = d; home = b; } } }
    if (!home) return { err: 'needMarket' };
    if (Math.hypot(home.x - t.x, home.y - t.y) < C.minDist) return { err: 'tradeNear', n: C.minDist };
    for (const u of cars) { u.trade = { home: home.id, dest: t.id, leg: 1 }; u.st = ST.move; u.path = null; u.task = null; }
    return { ack: 'trade' };
  }
  caravanStep(u, dt) {
    const tr = u.trade, home = this.ents.get(tr.home), dest = this.ents.get(tr.dest), p = this.players.get(u.owner);
    if (!home || !dest || !this.allies(u.owner, dest.owner)) { u.trade = null; u.st = ST.idle; return; }
    const t = tr.leg ? dest : home;
    if (this.distTo(u, t) <= 1.3) {
      if (!tr.leg && p) { const g = Math.round(Math.hypot(home.x - dest.x, home.y - dest.y) * BAL.caravan.goldPerTile * (p.mods.trade || 1)); p.res.g += g; this.events.push({ e: 'trade', x: u.x, y: u.y, o: u.owner, n: g }); }
      tr.leg = tr.leg ? 0 : 1; u.path = null; return;
    }
    u.moving = true;
    if (!u.path && !u.inQ) this.reqPathRect(u, t.x, t.y, t.x + t.size - 1, t.y + t.size - 1, 1);
    else if (u.path) this.follow(u, dt);
  }
  surviveTick(now) { // an attack is over (quiet for a while) and the town hall still stands → XP
    const X = BAL.xp;
    for (const p of this.players.values()) {
      const a = p.atkRec; if (!a || now - a.last < X.surviveQuietSec * 1000) continue;
      p.atkRec = null;
      if (a.dmg >= X.surviveMinDmg && !p.defeated && this.townHall(p) && now - (p.surviveAt || 0) > X.surviveCooldownMin * 60e3) { p.surviveAt = now; this.addXP(p, X.survive, 'survive'); p.notify = { e: 'survived', xp: X.survive }; }
    }
  }
  tcReward(k, victim, e) {
    if (!k || k.sys || !victim || victim.sys || k.id === victim.id || this.allies(k.id, victim.id) || !this.worldId || e.progress < 1) return;
    const C = BAL.tcCoin, now = Date.now(), day = new Date(now + 4 * 3600e3).toISOString().slice(0, 10);
    if (e.builtAt && now - e.builtAt < C.minAgeMin * 60e3) return; // a freshly built hall pays nothing (no farming)
    k.tcPair = k.tcPair || {}; if (now - (k.tcPair[victim.id] || 0) < C.perPairHours * 3600e3) return;
    if (k.tcCoinDay !== day) { k.tcCoinDay = day; k.tcCoinN = 0; } if (k.tcCoinN >= C.perDay) return;
    k.tcPair[victim.id] = now; k.tcCoinN++;
    this.addCoins(k, C.coins, 'tc'); this.addXP(k, BAL.xp.tcKill, 'tc');
    k.notify = { e: 'tcReward', coins: C.coins, xp: BAL.xp.tcKill, name: victim.name };
  }
  // ---------- 2.3 lighthouse (LVL 1) ----------
  beamAngle(ms) { return (ms / 1000 * BAL.lighthouse.beamSpeed) % (Math.PI * 2); } // the same angle the browsers draw
  coastOK(x, y, size) { for (let yy = y - 1; yy <= y + size; yy++) for (let xx = x - 1; xx <= x + size; xx++) { if (xx >= x && xx < x + size && yy >= y && yy < y + size) continue; if (xx >= 0 && yy >= 0 && xx < W && yy < H && this.tiles[yy * W + xx] === T.SEA) return true; } return false; }
  lighthouseTick() {
    const L = BAL.lighthouse;
    for (const b of this.ents.values()) {
      if (b.k !== 'b' || b.type !== 'lighthouse' || !b.lit || b.progress < 1) continue;
      const p = this.players.get(b.owner); if (!p || !p.online) continue;
      p.lhSec = (p.lhSec || 0) + 1;
      if (p.lhSec > L.freeMin * 60) { const c = L.goldPerMin / 60; if (p.res.g < c) { b.lit = false; p.notify = { e: 'lhOut' }; } else p.res.g -= c; }
    }
  }
  cmdLight(p, id, on) { const b = this.ents.get(+id); if (!b || b.owner !== p.id || b.type !== 'lighthouse') return { err: 'bad' }; b.lit = !!on; return { ack: on ? 'lhOn' : 'lhOff' }; }
  // ---------- 2.3 dragon (LVL 2) ----------
  cmdDragon(p, id, act) {
    const b = this.ents.get(+id), D = BAL.dragon;
    if (!b || b.owner !== p.id || b.type !== 'dragonnest' || b.progress < 1) return { err: 'bad' };
    const u = b.fly && this.ents.get(b.fly);
    if (act === 'back') { if (u) u.home = true; return { ack: 'dragonBack' }; }
    if (u) return { err: 'dragonOut' };
    if (Date.now() < (b.cdUntil || 0)) return { err: 'dragonRest' };
    const paid = (p.dragonUses || 0) >= D.freeUses;
    if (paid && !this.canAfford(p, D.useCost)) return { err: 'noRes' };
    if (paid) this.pay(p, D.useCost);
    p.dragonUses = (p.dragonUses || 0) + 1;
    const d = this.createUnit(p, 'dragon', b.x + b.size / 2, b.y + b.size / 2);
    d.nest = b.id; d.flyEnd = this.time + D.flySec; d.st = ST.idle; b.fly = d.id; p.pop--; // the dragon does not take a population place
    this.events.push({ e: 'dragonUp', x: d.x, y: d.y, o: p.id });
    return { ack: 'dragonFly' };
  }
  dragonStep(u, dt) {
    const D = BAL.dragon, p = this.players.get(u.owner), nest = this.ents.get(u.nest);
    u.cd = Math.max(0, u.cd - dt); u.moving = false; u.working = u.cd > D.breathEvery - 0.9; // fire shows for a moment after each breath
    const go = (tx, ty, stop) => { const dx = tx - u.x, dy = ty - u.y, d = Math.hypot(dx, dy); if (d <= stop + 0.05) return true; const m = Math.min(d - stop, D.speed * dt); u.x += dx / d * m; u.y += dy / d * m; u.x = Math.max(0, Math.min(W - 0.01, u.x)); u.y = Math.max(0, Math.min(H - 0.01, u.y)); u.face = dx > 0 ? 1 : -1; u.moving = true; this.rebucket(u); return false; };
    if (!nest || this.time >= u.flyEnd) { u.home = true; u.line = null; }
    if (u.home) {
      if (!nest) { this.removeEnt(u, 0, true); return; }
      if (go(nest.x + nest.size / 2, nest.y + nest.size / 2, 0.3)) this.removeEnt(u, 0, true); // landed: removeEnt starts the rest
      return;
    }
    const t = u.target && this.ents.get(u.target);
    if (t && (u.st === ST.attack) && (t.owner === NATURE || this.hostile(u.owner, t.owner))) {
      const tx = t.k === 'b' ? t.x + t.size / 2 : t.x, ty = t.k === 'b' ? t.y + t.size / 2 : t.y;
      if (go(tx, ty, D.breathRange - 0.4) && u.cd <= 0) {
        u.cd = D.breathEvery;
        this.events.push({ e: 'fire', x: tx, y: ty }); this.events.push({ e: 'breath', x: u.x, y: u.y, tx, ty });
        this.query(tx - D.breathRadius - 2, ty - D.breathRadius - 2, tx + D.breathRadius + 2, ty + D.breathRadius + 2, (e) => {
          if (e === u || !this.ents.has(e.id) || e.owner === u.owner || (e.owner !== NATURE && !this.hostile(u.owner, e.owner))) return;
          const ex = e.k === 'b' ? e.x + e.size / 2 : e.x, ey = e.k === 'b' ? e.y + e.size / 2 : e.y;
          if (Math.hypot(ex - tx, ey - ty) > D.breathRadius + (e.k === 'b' ? e.size / 2 : 0)) return;
          const full = e.k === 'b' ? BUILDINGS[e.type].hp : UNITS[e.type].hp;
          this.damage(u, e, full * (e.k === 'b' ? D.bldDmg : D.unitDmg), u.owner);
        });
      }
      return;
    }
    if (u.st === ST.attack) u.st = ST.idle;
    if (u.line) { // 2.4 fly-by: to the start of the line, then along it breathing fire on everything below
      const L = u.line;
      if (!L.on) { if (go(L.x1, L.y1, 0.2)) { L.on = true; L.hit = new Set(); } return; }
      u.cd2 = (u.cd2 || 0) - dt;
      const done = go(L.x2, L.y2, 0.1);
      if (u.cd2 <= 0) { u.cd2 = D.lineBreathEvery; this.dragonBurn(u, u.x + (L.x2 - L.x1) / (L.len || 1) * 0.8, u.y + (L.y2 - L.y1) / (L.len || 1) * 0.8, L.hit); }
      u.working = true;
      if (done) { u.line = null; u.st = ST.idle; }
      return;
    }
    if (u.st === ST.move && u.goal) { const gx = (u.goal[0] + u.goal[2]) / 2 + 0.5, gy = (u.goal[1] + u.goal[3]) / 2 + 0.5; if (go(gx, gy, 0.1)) { u.st = ST.idle; u.goal = null; } } // 2.4: right-click moves it anywhere (straight over land and sea)
    u.moving = true; // always flapping in the air
  }
  dragonBurn(u, x, y, hit) { // one breath on the ground at x,y; each target is hit once per fly-by
    const D = BAL.dragon, R = D.breathRadius;
    this.events.push({ e: 'fire', x, y }); this.events.push({ e: 'breath', x: u.x, y: u.y, tx: x, ty: y });
    this.query(x - R - 2, y - R - 2, x + R + 2, y + R + 2, (e) => {
      if (e === u || hit.has(e.id) || !this.ents.has(e.id) || e.owner === u.owner || (e.owner !== NATURE && !this.hostile(u.owner, e.owner))) return;
      const ex = e.k === 'b' ? e.x + e.size / 2 : e.x, ey = e.k === 'b' ? e.y + e.size / 2 : e.y;
      if (Math.hypot(ex - x, ey - y) > R + (e.k === 'b' ? e.size / 2 : 0)) return;
      hit.add(e.id); this.damage(u, e, (e.k === 'b' ? BUILDINGS[e.type].hp * D.bldDmg : UNITS[e.type].hp * D.unitDmg), u.owner);
    });
  }
  cmdDragonLine(p, id, x1, y1, x2, y2) { // 2.4: the player draws a line; the dragon flies along it breathing fire
    const u = this.ents.get(+id), D = BAL.dragon;
    if (!u || u.type !== 'dragon' || u.owner !== p.id || u.home) return { err: 'bad' };
    const c = (v, m) => Math.max(0, Math.min(m - 0.01, +v || 0)); x1 = c(x1, W); y1 = c(y1, H); x2 = c(x2, W); y2 = c(y2, H);
    let len = Math.hypot(x2 - x1, y2 - y1); if (len < 1) return { err: 'bad' };
    if (len > D.lineMax) { x2 = x1 + (x2 - x1) / len * D.lineMax; y2 = y1 + (y2 - y1) / len * D.lineMax; len = D.lineMax; }
    if (this.isProt(p.id)) { p.protUntil = 0; this.breakTruce(p); } // 2.5.1: a fire line is an attack: it ends your own protection (with it on, the fire hit nobody)
    u.line = { x1, y1, x2, y2, len, on: false }; u.target = null; u.st = ST.idle; u.goal = null;
    return { ack: 'dragonLine' };
  }
  cmdBanner(p, id, text) { // 2.3 (C5): text on a banner; plain text only, anyone can read it
    const b = this.ents.get(+id);
    if (!b || b.owner !== p.id || b.type !== 'banner') return { err: 'bad' };
    b.label = String(text || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, BAL.banner.maxLen);
    return { ack: 'banner' };
  }
  cmdDelTile(p, x, y) { // 2.3 (A3): remove one of your moat tiles (no refund, like other buildings)
    x |= 0; y |= 0; if (x < 0 || y < 0 || x >= W || y >= H) return { err: 'bad' };
    const i = y * W + x;
    if (this.tiles[i] !== T.MOAT || this.moatOwner[i] !== p.id) return { err: 'bad' };
    for (const e of this.ents.values()) if (e.k === 'u' && UNITS[e.type].naval && Math.floor(e.x) === x && Math.floor(e.y) === y) return { err: 'boatHere' };
    this.tiles[i] = T.GRASS; this.moatOwner[i] = 0; this.res[i] = 0; this.tileChanges.push([i, T.GRASS]); this.walkCache.clear();
    return { ack: 'del' };
  }
  cmdDelete(p, id) {
    const e = this.ents.get(id);
    if (e && e.k === 'b' && BUILDINGS[e.type].indestr) return; // 2.5: a tunnel can't be removed
    if (e && (e.owner === p.id || (p.admin && e.type === 'banner'))) this.removeEnt(e); // 2.3: the admin may remove anyone's banner
  }

  // ---------- 2.5 გვირაბი (LVL 6) and სამეფო დროშა (LVL 10) ----------
  nearOwnBld(p, x, y) { for (const id of this.bset(p)) { const b = this.ents.get(id); if (b && !BUILDINGS[b.type].deco && Math.hypot(b.x + b.size / 2 - x, b.y + b.size / 2 - y) < RULES.buildRadius) return true; } return false; }
  flagMul(p, b) { // your buildings near your finished royal flag take less damage
    const f = this.ents.get(p.rflag), F = BAL.royalFlag;
    if (!f || f.progress < 1) return 1;
    return Math.hypot(b.x + b.size / 2 - f.x - 0.5, b.y + b.size / 2 - f.y - 0.5) <= F.radius ? 1 - F.dmgCut : 1;
  }
  rsGuard(u) { // 2.5.1: cavalry holding ground (დაცვა stance) once the owner has the royal stable upgrade
    if (!u || u.k !== 'u' || u.stance !== 1 || UNITS[u.type].cls !== 'cav') return false;
    const o = this.players.get(u.owner); return !!(o && (o.tech || []).includes('rsguard'));
  }
  tunnelOf(p, type) { for (const id of this.bset(p)) { const b = this.ents.get(id); if (b && b.type === type) return b; } return null; }
  cmdTunnelExit(p, id, x, y) { // the entrance's owner picks where the exit comes up; it digs itself out
    const T0 = BAL.tunnel, b = this.ents.get(id | 0);
    if (!b || b.k !== 'b' || b.owner !== p.id || b.type !== 'tunnel') return { err: 'bad' };
    if (b.progress < 1) return { err: 'tunnelBuild' };
    if (this.tunnelOf(p, 'tunnelout')) return { err: 'onlyOne' };
    const s = T0.size; x = Math.floor(+x - s / 2 + 0.5); y = Math.floor(+y - s / 2 + 0.5);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x + s > W || y + s > H) return { err: 'badPlace' };
    if (!this.canPlace(x, y, s)) return { err: 'badPlace' };
    const ex = p.explored; if (ex) for (let yy = y; yy < y + s; yy++) for (let xx = x; xx < x + s; xx++) if (!ex[yy * W + xx]) return { err: 'notExplored' };
    let near = false; const R = T0.enemyDist + s;
    this.query(x - R, y - R, x + s + R, y + s + R, (e) => { if (!near && e.k === 'b' && e.owner > 0 && e.owner !== p.id && !this.allies(p.id, e.owner) && Math.hypot(e.x + e.size / 2 - x - s / 2, e.y + e.size / 2 - y - s / 2) - e.size / 2 < T0.enemyDist) near = true; });
    if (near) return { err: 'tunnelEnemy', n: T0.enemyDist };
    const o = this.createBuilding(p, 'tunnelout', x, y, false); o.hp = BUILDINGS.tunnelout.hp; o.from = b.id; b.to = o.id;
    this.query(x, y, x + s, y + s, (e) => { if (e.k === 'u' && e.x >= x && e.x < x + s && e.y >= y && e.y < y + s) { const t = this.freeTileNear(x, y, x + s - 1, y + s - 1); if (t) { e.x = t[0] + 0.5; e.y = t[1] + 0.5; e.path = null; this.rebucket(e); } } });
    return { ack: 'build' };
  }
  tunnelReady(b) { const o = b && this.ents.get(b.to); return o && o.progress >= 1 ? o : null; }
  enterTunnel(b, u) { // the unit leaves the map and comes out at the exit after travelSec
    this.ents.delete(u.id); this.buckets[u.bk].delete(u.id);
    u.st = ST.idle; u.path = null; u.task = null; u.target = 0; u.inQ = false; u.bad = null; u.goal = null; u.amove = null;
    (b.trav = b.trav || []).push({ u, left: BAL.tunnel.travelSec }); // time left (not a clock time: survives a restart)
  }
  tunnelTick(b, dt) {
    if (!b.trav || !b.trav.length) return;
    for (const t of b.trav) t.left -= dt;
    const o = this.ents.get(b.to);
    while (b.trav.length && b.trav[0].left <= 1e-6) {
      const { u } = b.trav[0], s = o ? this.freeTileNear(o.x, o.y, o.x + o.size - 1, o.y + o.size - 1) : null;
      if (!s) break; // no room yet: wait
      b.trav.shift();
      u.x = s[0] + 0.3 + Math.random() * 0.4; u.y = s[1] + 0.3 + Math.random() * 0.4; u.st = ST.idle; u.path = null;
      this.ents.set(u.id, u); u.bk = this.bucketOf(u); this.buckets[u.bk].add(u.id);
      this.events.push({ e: 'tunnelOut', x: u.x, y: u.y });
    }
  }

  canAfford(p, c) { for (const k in c) if ((p.res[k] || 0) < c[k]) return false; return true; }
  pay(p, c) { for (const k in c) p.res[k] -= c[k]; }

  // ---------- pathing ----------
  reqPathRect(u, x0, y0, x1, y1, range) {
    u.goal = [x0, y0, x1, y1, range];
    u.path = null; u.pi = 0;
    if (!u.inQ) { u.inQ = true; this.pathQueue.push(u.id); }
  }

  // A* work is budgeted per tick; units with the same goal starting close together share one search
  processPaths(nodeBudget) {
    const cache = new Map();
    while (nodeBudget > 0 && this.pathQueue.length) {
      const u = this.ents.get(this.pathQueue.shift());
      if (!u) continue;
      u.inQ = false;
      if (!u.goal || UNITS[u.type].fly) continue;
      const [x0, y0, x1, y1, r] = u.goal;
      const sx = Math.floor(u.x), sy = Math.floor(u.y);
      const key = u.goal.join(',') + '|' + (sx >> 2) + ',' + (sy >> 2) + '|' + u.owner + (UNITS[u.type].naval ? 'n' : '');
      let p = cache.get(key);
      if (p === undefined) {
        const limit = u.trade ? 120000 : u.type === 'villager' && (u.failN || 0) > 0 ? 12000 : 5000; // 2.6: caravans cross 50-130 tiles; 5000 nodes was not enough and they stalled forever
        p = findPath(sx, sy, x0, y0, x1, y1, r, this.walkOf(u), limit);
        nodeBudget -= pathStats.expanded + 50;
        cache.set(key, p);
      }
      u.path = p ? p.slice() : []; u.pi = 0;
      if (u.st === ST.move && u.dest && p && p.length) {
        const last = p[p.length - 1];
        if (last[0] === Math.floor(u.dest[0]) && last[1] === Math.floor(u.dest[1])) u.finalPos = u.dest; else u.finalPos = null;
      } else u.finalPos = null;
    }
  }

  // returns true when path finished
  follow(u, dt) {
    if (!u.path) return false; // waiting for path
    const def = UNITS[u.type];
    const walk = this.walkOf(u);
    const pm = this.players.get(u.owner).mods;
    const vs = u.type === 'villager' ? pm.vspeed : MILITARY.has(u.type) ? pm.milSpeed * (def.cls === 'cav' ? pm.cavSpeed : 1) : 1;
    let spd = def.speed * vs;
    if (u.fspd && u.st === ST.move) spd = Math.min(spd, u.fspd);
    if ((u.slowT = (u.slowT || 0) - dt) <= 0) { u.slowT = 0.5; u.slow = this.nearSpikes(u); }
    if (u.slow) spd *= 0.7;
    if (this.wx.k === 'snow') spd *= RULES.snowSpeed;
    const ti = Math.floor(u.y) * W + Math.floor(u.x), tt = this.tiles[ti];
    let move = spd * (tt === T.MOAT ? (UNITS[u.type].naval ? BAL.moatBoatSpeed : this.moatOwner[ti] && this.allies(this.moatOwner[ti], u.owner) ? 1 : SPEED[tt]) : SPEED[tt]) * dt; // own and team units use the moat's little bridges
    while (move > 0 && u.pi <= u.path.length) {
      let tx, ty;
      if (u.pi < u.path.length) {
        const [px, py] = u.path[u.pi];
        if (!walk(py * W + px)) { // blocked by a new building — repath
          const g = u.goal; this.reqPathRect(u, g[0], g[1], g[2], g[3], g[4]); return false;
        }
        tx = px + 0.5; ty = py + 0.5;
      } else if (u.finalPos) { [tx, ty] = u.finalPos; } else { u.pi++; break; }
      const dx = tx - u.x, dy = ty - u.y, d = Math.hypot(dx, dy);
      if (d <= move) { u.x = tx; u.y = ty; move -= d; u.pi++; }
      else { u.x += dx / d * move; u.y += dy / d * move; move = 0; }
      u.moving = true;
    }
    this.rebucket(u);
    return u.pi > u.path.length || (u.pi >= u.path.length && !u.finalPos);
  }

  distTo(u, t) {
    if (t.k === 'u') return Math.hypot(t.x - u.x, t.y - u.y);
    const dx = Math.max(t.x - u.x, 0, u.x - (t.x + t.size)), dy = Math.max(t.y - u.y, 0, u.y - (t.y + t.size));
    return Math.hypot(dx, dy);
  }

  nearestDrop(u, exclude = 0) {
    let best = null, bd = 1e9;
    const anyDrop = this.players.get(u.owner).mods.anydrop;
    for (const id of this.bset(this.players.get(u.owner))) {
      const e = this.ents.get(id);
      if (!e || e.progress < 1) continue;
      const bd0 = BUILDINGS[e.type];
      if (UNITS[u.type].naval) { if (!bd0.boatDrop) continue; }
      else if (!bd0.drop && !(anyDrop && !bd0.wall && !bd0.farm && !bd0.boatDrop)) continue;
      if (exclude && exclude === e.id) continue;
      const d = this.distTo(u, e);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  nearestRes(x, y, r, type, bad = null, fisher = false) {
    let best = null, bd = 1e9;
    const cx = Math.floor(x), cy = Math.floor(y);
    for (let yy = cy - r; yy <= cy + r; yy++) for (let xx = cx - r; xx <= cx + r; xx++) {
      if (xx < 1 || yy < 1 || xx >= W - 1 || yy >= H - 1) continue;
      const i = yy * W + xx;
      if (RES_OF[this.tiles[i]] !== type) continue;
      if (bad && bad.has(i)) continue;
      if ((this.tiles[i] === T.FISH) !== fisher) continue; // fish are for boats, the rest for villagers
      if (fisher) { const d = (xx - cx) ** 2 + (yy - cy) ** 2; if (d < bd) { bd = d; best = [xx, yy]; } continue; }
      // must have a walkable neighbour, otherwise nobody can reach it (deep inside a forest)
      if (!(this.walk(i - 1) || this.walk(i + 1) || this.walk(i - W) || this.walk(i + W) || this.walk(i - W - 1) || this.walk(i - W + 1) || this.walk(i + W - 1) || this.walk(i + W + 1))) continue;
      const d = (xx - cx) ** 2 + (yy - cy) ** 2;
      if (d < bd) { bd = d; best = [xx, yy]; }
    }
    return best;
  }

  nearSpikes(u) { // next to an enemy's spiked wall or gate?
    let hit = false;
    this.query(u.x - 1.6, u.y - 1.6, u.x + 1.6, u.y + 1.6, (e) => {
      if (hit || e.k !== 'b' || (e.type !== 'wall' && e.type !== 'gate') || e.progress < 1) return;
      const o = this.players.get(e.owner); if (!o || !o.mods.spikes || !this.hostile(e.owner, u.owner)) return;
      if (Math.abs(e.x + 0.5 - u.x) < 1.5 && Math.abs(e.y + 0.5 - u.y) < 1.5) hit = true;
    });
    return hit;
  }
  findEnemy(x, y, r, owner, unitsOnly = false) {
    let best = null, bd = r;
    this.query(x - r, y - r, x + r, y + r, (e) => {
      if (!this.hostile(owner, e.owner)) return;
      if (unitsOnly && e.k !== 'u') return;
      if (e.k === 'u' && UNITS[e.type].wild && !UNITS[e.type].hunts) return; // don't auto-chase deer & boars
      if (e.k === 'b' && BUILDINGS[e.type].indestr) return; // 2.5 გვირაბი can't be attacked
      const d = e.k === 'u' ? Math.hypot(e.x - x, e.y - y) : Math.hypot(e.x + e.size / 2 - x, e.y + e.size / 2 - y) - e.size / 2;
      if (d < bd) { bd = d; best = e; }
    });
    return best;
  }

  damage(att, target, amount, attackerOwner) {
    if (target.k === 'b' && BUILDINGS[target.type].indestr) return; // 2.5 გვირაბი: never damaged
    if (!Number.isFinite(amount) || amount <= 0) return; // 2.3: a bad number must never reach health (it used to spread to resources via repairs)
    // 2.1 (#10): boss armies may burn town halls too
    const tp = this.players.get(target.owner);
    if (target.owner === BOSS && attackerOwner > 0) { const ap = this.players.get(attackerOwner); this.evScore(ap, Math.ceil(Math.min(amount, Math.max(0, target.hp)))); }
    if (att && att.k === 'u' && UNITS[att.type].firebreath && target.k === 'b') { const mx = BUILDINGS[target.type].hp; if (target.hp > mx * 0.58) amount = Math.max(amount, target.hp - mx * 0.58); } // dragon fire sets buildings alight
    if (attackerOwner && attackerOwner !== target.owner && tp && !tp.sys) {
      const ap = this.players.get(attackerOwner);
      if (ap && !ap.sys && !this.allies(ap.id, tp.id)) { const n = Date.now(); ap.lastFight = tp.lastFight = n; this.breakTruce(ap); }
    }
    if (target.k === 'u' && UNITS[target.type].fly && att && att.k === 'u' && UNITS[att.type].range <= 1.2) return; // melee can't reach a dragon in the air
    if (tp && !tp.sys && attackerOwner && attackerOwner !== NATURE && attackerOwner !== tp.id && !this.allies(attackerOwner, tp.id) && this.worldId) { const now = Date.now(); tp.atkRec = tp.atkRec || { dmg: 0, start: now }; tp.atkRec.dmg += amount; tp.atkRec.last = now; } // 2.3: for 'survived an attack' XP
    if (this.rsGuard(att)) amount += BAL.royalStable.guard.atk; // 2.5.1 სამეფო თავლა upgrade
    if (target.k === 'u' && UNITS[target.type].cls === 'cav' && tp && tp.rstable) amount = Math.max(1, amount - BAL.royalStable.cavArmor); // 2.4 სამეფო თავლა
    if (this.rsGuard(target)) amount = Math.max(1, amount - BAL.royalStable.guard.armor);
    if (target.k === 'u') {
      const td = UNITS[target.type];
      if (att && att.k === 'u' && UNITS[att.type].bonus && UNITS[att.type].bonus[td.cls]) amount += UNITS[att.type].bonus[td.cls];
      amount = Math.max(1, amount - (td.armor || 0) - (MILITARY.has(target.type) ? tp.mods.armor : 0));
      if (MILITARY.has(target.type) && tp.pu) amount /= this.puMul(tp, 'combat');
    } else if (target.k === 'b') {
      amount *= tp.mods.bdmg;
      if (tp.rflag && target.type !== 'royalflag') amount *= this.flagMul(tp, target); // 2.5 სამეფო დროშა
      if (tp.mods.spikes && (target.type === 'wall' || target.type === 'gate') && att && att.k === 'u' && UNITS[att.type].range <= 1.2) { att.hp -= 3; if (att.hp <= 0) this.removeEnt(att, target.owner); }
    }
    target.hp -= amount;
    if (!tp.sys && (target.k === 'b' || target.type === 'villager')) {
      const p = tp;
      // B6: who attacks, what was hit, where (once per attacker every 15 s)
      p.warnBy = p.warnBy || {};
      const key = attackerOwner || 0, now = Date.now();
      if (now - (p.warnBy[key] || 0) > 15000) {
        p.warnBy[key] = now; p.lastAttackWarn = now;
        const ap = this.players.get(attackerOwner), tm = ap && ap.team ? this.teams.get(ap.team) : null;
        const who = attackerOwner === BOSS ? { boss: this.boss ? this.boss.k : 'boss' } : attackerOwner === BANDITS ? { boss: 'bandits' } : attackerOwner === NATURE ? { boss: 'wild' } : ap ? { name: ap.name, color: ap.color, team: tm ? tm.members.filter(id => id !== ap.id).map(id => (this.players.get(id) || {}).name).filter(Boolean).slice(0, 3) : [] } : {};
        p.notify = { e: 'underAttack', x: target.x + (target.size || 1) / 2, y: target.y + (target.size || 1) / 2, hit: target.type, ...who, by: key };
        if (attackerOwner !== NATURE) { p.alog = p.alog || []; const l = p.alog[0]; if (l && l.by === key && now - l.at < 180000) { l.n = (l.n || 1) + 1; l.at = now; } else { p.alog.unshift({ at: now, by: key, hit: target.type, x: Math.round(p.notify.x), y: Math.round(p.notify.y), ...who }); p.alog.length = Math.min(p.alog.length, 30); } } // #18: kept, so the log survives a reload
      }
    }
    if (target.hp <= 0 && target.cap) { this.captureCapital(target, attackerOwner); return; }
    if (target.hp <= 0) { this.removeEnt(target, attackerOwner); return; }
    // idle soldiers retaliate
    if (att && target.k === 'u' && att.k === 'u') {
      const td = UNITS[target.type];
      if (MILITARY.has(target.type) && target.st === ST.idle) { if (target.stance !== 2 && (target.stance !== 1 || this.distTo(target, att) <= Math.max(td.range, 1.3) + 0.3)) this.autoEngage(target, att); }
      else if ((td.defends || td.hunts) && target.st !== ST.attack) this.setAttack(target, att);
      else if (target.type === 'deer' || target.type === 'goldram') { // flee
        const a = Math.atan2(target.y - att.y, target.x - att.x); this.setMove(target, target.x + Math.cos(a) * 2.5, target.y + Math.sin(a) * 2.5);
      }
    }
  }

  // ---------- simulation ----------
  tick(dt) {
    this.time += dt;
    this.processPaths(60000);
    for (const e of [...this.ents.values()]) {
      if (!this.ents.has(e.id)) continue;
      try { if (e.k === 'u') this.updateUnit(e, dt); else this.updateBuilding(e, dt); }
      catch (err) { logErr(err); if (e.k === 'u') { e.st = ST.idle; e.path = null; } }
    }
    this.separate();
    if (this.rocks.length) { // rocks land: everyone underneath is hit, rams take double
      for (const r of this.rocks) r.t -= dt;
      for (const r of this.rocks.filter(r => r.t <= 0)) {
        this.events.push({ e: 'rockHit', x: r.x, y: r.y });
        const rr = r.r || 1.2, hit = []; this.query(r.x - rr - 0.1, r.y - rr - 0.1, r.x + rr + 0.1, r.y + rr + 0.1, (e) => { if (e.k === 'u' && Math.hypot(e.x - r.x, e.y - r.y) <= rr && e.owner !== r.owner && this.hostile(r.owner, e.owner)) hit.push(e); });
        for (const e of hit) { if (!this.ents.has(e.id) || this.isProt(e.owner)) continue; const base = r.dmg || 22; this.damage(null, e, e.type === 'ram' ? base * 2 : base, r.owner); }
        if (r.bid) { const b = this.ents.get(r.bid); if (b && b.k === 'b' && this.hostile(r.owner, b.owner)) this.damage(null, b, r.bdmg || 30, r.owner); }
      }
      this.rocks = this.rocks.filter(r => r.t > 0);
    }
    this.secT = (this.secT || 0) + dt;
    if (this.secT >= 1) { this.secT = 0; try { this.everySecond(); this.eventTick(); for (const p of this.players.values()) { if (p.raid || p.shieldWait || p.puStore) this.puTick(p); if (p.alarm) this.hideTick(p); } } catch (err) { logErr(err); } }
  }

  eventTick() {
    const ev = this.event; if (!ev) return;
    if (this.boss) this.bossTick();
    if (!this.event) return;
    if (ev.until <= Date.now()) { this.endEvent(); return; }
    if (ev.k === 'bandits' && (Date.now() - (ev.waveAt || Date.now())) > 5 * 60e3) { ev.waveAt = Date.now(); this.banditWave(); }
    if (ev.k === 'bandits' && !ev.waveAt) ev.waveAt = Date.now();
  }
  // slow updates: decay of bases without a town hall, card income, wild life, market prices
  idleTick() { // idle villagers / soldiers per player, for the finder buttons; workers inside each mine
    const L = new Map(), mw = new Map(), TY = new Map();
    for (const e of this.ents.values()) {
      if (e.k === 'u' && e.task && e.task.mine && e.working) mw.set(e.task.mine, (mw.get(e.task.mine) || 0) + 1);
      if (e.k === 'u' && e.owner > 0) { let ty = TY.get(e.owner); if (!ty) TY.set(e.owner, ty = {}); const a = ty[e.type] || (ty[e.type] = [0]); a[0]++; if (a.length < 91) a.push(e.id, Math.round(e.x * 10) / 10, Math.round(e.y * 10) / 10); } // #14: every unit type, for the side bar
      if (e.k !== 'u' || e.owner <= 0 || e.st !== ST.idle || e.auto) continue;
      const v = e.type === 'villager', m = MILITARY.has(e.type) || e.type === 'scout';
      if (!v && !m) continue;
      let l = L.get(e.owner); if (!l) L.set(e.owner, l = [[], []]);
      const a = l[v ? 0 : 1]; if (a.length < 60) a.push(e.id, Math.round(e.x * 10) / 10, Math.round(e.y * 10) / 10);
    }
    for (const p of this.players.values()) if (!p.sys) { p._idle = L.get(p.id) || [[], []]; p._types = TY.get(p.id) || {}; }
    for (const b of this.ents.values()) if (BUILDINGS[b.type] && BUILDINGS[b.type].workers) b.mw = mw.get(b.id) || 0;
    // B4: idle villagers help finish their own unfinished buildings within 12 tiles
    for (const p of this.players.values()) { const l = p._idle && p._idle[0]; if (!l) continue;
      for (let i = 0; i < l.length; i += 3) { const u = this.ents.get(l[i]); if (!u || u.st !== ST.idle) continue; const n = this.nextUnfinished(u, 12); if (n) this.setBuild(u, n); } }
  }
  auraTick() { // wells: villagers work faster, fires go out; campfires: units heal slowly
    for (const id of this.auraB) {
      const b = this.ents.get(id); if (!b) { this.auraB.delete(id); continue; }
      const d = BUILDINGS[b.type], r = d.well ? RULES.wellRadius : d.healR || RULES.fireRadius, cx = b.x + b.size / 2, cy = b.y + b.size / 2;
      this.query(cx - r, cy - r, cx + r, cy + r, (e) => {
        if (!this.allies(b.owner, e.owner)) return;
        if (e.k === 'u') {
          if (Math.hypot(e.x - cx, e.y - cy) > r) return;
          if (d.well && e.type === 'villager') e.wellT = this.time + 1.6;
          if (d.heal) { const mx = UNITS[e.type].hp, amt = d.healAmt || RULES.fireHeal; if (e.healAt !== this.time) { e.healAt = this.time; e.healGot = 0; } const add = Math.max(0, amt - e.healGot); if (e.hp < mx && add) { e.hp = Math.min(mx, e.hp + add); e.healGot += add; } } // strongest heal only (no stacking)
        } else if (d.well && e.progress >= 1) { // put out the fire: burning buildings (below 60%) recover to 60%
          const mx = BUILDINGS[e.type].hp;
          if (e.hp < mx * 0.6 && Math.hypot(e.x + e.size / 2 - cx, e.y + e.size / 2 - cy) <= r + e.size / 2) e.hp = Math.min(mx * 0.6, e.hp + mx * 0.02);
        }
      });
    }
  }

  setWeather(k, min, forced = false) { // min 0 = until the admin changes it (until: 0)
    if (!(k in WEATHER)) return false;
    const [a, b] = RULES.weatherMin, auto = this.settings && this.settings.autoWeather;
    const mins = min === undefined ? (auto ? a + Math.random() * (b - a) : 0) : min;
    this.wx = { k, until: mins > 0 ? Date.now() + mins * 60e3 : 0, ang: Math.random() * Math.PI * 2, forced };
    this.weatherNews = k;
    return true;
  }
  weatherTick(now) {
    const auto = this.settings && this.settings.autoWeather;
    if (this.wx.until && now >= this.wx.until && !auto) this.setWeather('clear', 0); // timed weather is over: clear sky until the admin says otherwise
    else if (auto && (!this.wx.until || now >= this.wx.until) && !(this.wx.forced && !this.wx.until)) { // automatic mode: the sky changes, never the same twice in a row
      const ks = Object.keys(WEATHER).filter(k => k !== this.wx.k), tot = ks.reduce((n, k) => n + WEATHER[k], 0);
      let r = Math.random() * tot, k = ks[0];
      for (const q of ks) { r -= WEATHER[q]; if (r <= 0) { k = q; break; } }
      this.setWeather(k);
    }
    if (this.wx.k === 'wind') this.wx.ang += (Math.random() - 0.5) * 0.04;
    if (this.wx.k !== 'wind') return;
    // wind fans fires: burning buildings burn faster and can light their neighbours
    for (const b of this.ents.values()) {
      if (b.k !== 'b' || b.progress < 1) continue;
      const d = BUILDINGS[b.type]; if (d.wall || d.tile || d.deco) continue;
      if (b.hp >= d.hp * 0.6) continue;
      const o = this.players.get(b.owner); if (!o || o.sys || this.isProt(o.id)) continue;
      b.hp -= d.hp * 0.002;
      if (b.hp <= 0) { this.removeEnt(b, 0); continue; }
      if (Math.random() < 0.03) {
        const cx = b.x + b.size / 2, cy = b.y + b.size / 2, dx = Math.cos(this.wx.ang) * 2, dy = Math.sin(this.wx.ang) * 2; // downwind
        let hit = null;
        this.query(cx + dx - 2, cy + dy - 2, cx + dx + 2, cy + dy + 2, (e) => { if (!hit && e.k === 'b' && e.id !== b.id && e.owner === b.owner && e.type !== 'tc' && e.progress >= 1) { const ed = BUILDINGS[e.type]; if (!ed.wall && !ed.deco && e.hp >= ed.hp * 0.6) hit = e; } });
        if (hit) { hit.hp = BUILDINGS[hit.type].hp * 0.58; this.events.push({ e: 'fire', x: hit.x + hit.size / 2, y: hit.y + hit.size / 2 }); }
      }
    }
  }

  everySecond() {
    const now = Date.now();
    for (const p of this.players.values()) {
      if (p.sys || p.defeated) continue;
      if (p.mods.tithe && p.tcCount) p.res.g += 0.5 * p.mods.tithe * p.tcCount;
      if (p.tcCount === 0 && p.nb + p.pop > 0) {
        if (!p.decayAt) { p.decayAt = now + RULES.decayMin * 60e3; p.notify = { e: 'decay' }; }
        else if (now >= p.decayAt) { this.wipeOut(p); p.notify = { e: 'fallen' }; continue; }
        for (const id of this.bset(p)) { const b = this.ents.get(id); if (b) b.hp -= BUILDINGS[b.type].hp / (RULES.decayMin * 60) * 0.9; }
        for (const id of [...this.bset(p)]) { const b = this.ents.get(id); if (b && b.hp <= 0) this.removeEnt(b); }
      }
    }
    this.auraTick();
    this.capitalTick(now);
    this.fireTick();
    this.surviveTick(now); this.lighthouseTick(); this.heroTick(now);
    for (const p of this.players.values()) if (!p.sys && p.res && !p.res.__g) Game.guardRes(p);
    this.ranchTick(); this.campTick(now);
    this.weatherTick(now);
    this.idleTick();
    if (this.time - (this.wildT || -99) > 5) { this.wildT = this.time; this.updateWild(); }
    for (const r of ['f', 'w', 's']) this.market[r] += (MARKET.base[r] - this.market[r]) * 0.002;
    const cut = now - 2 * 3600e3;
    for (const o of this.offers) if (o.at < cut) { const q = this.players.get(o.from); if (q) q.res[o.gr] += o.gn; }
    this.offers = this.offers.filter(o => o.at >= cut);
  }

  // keep the land populated with animals and bandit camps, far from towns
  // ---------- 2.1 ფერმა: taming (#26) ----------
  ranchTaken(r) { let n = r.pen || 0; for (const e of this.ents.values()) if (e.k === 'u' && e.task && e.task.rid === r.id && e.task.led) n++; return n; } // pen + animals on their way in
  nearestRanch(p, x, y, self) { let best = null, bd = 1e9; for (const id of this.bset(p)) { const b = this.ents.get(id); if (b && b.type === 'ranch' && b.progress >= 1 && this.ranchTaken(b) - (self && self.rid === b.id ? 1 : 0) < BUILDINGS.ranch.pens) { const d = Math.hypot(b.x - x, b.y - y); if (d < bd) { bd = d; best = b; } } } return best; }
  tameStep(u, task, dt) { // walk to the animal, then lead it home to the farm
    const a = this.ents.get(task.tame), p = this.players.get(u.owner);
    if (!a || a.owner !== NATURE) { u.st = ST.idle; u.task = null; return; }
    if (!task.led) {
      if (Math.hypot(a.x - u.x, a.y - u.y) <= RULES.tameR) { task.led = true; a.ledBy = u.id; a.st = ST.idle; a.path = null; u.path = null; }
      else { if (!u.path && !u.inQ) { const ax = Math.floor(a.x), ay = Math.floor(a.y); this.reqPathRect(u, ax, ay, ax, ay, 1); } else if (u.path) this.follow(u, dt); u.repath = (u.repath || 0) + dt; if (u.repath > 2) { u.repath = 0; u.path = null; } return; }
    }
    const r = (task.rid && this.ents.get(task.rid) && this.ranchTaken(this.ents.get(task.rid)) <= BUILDINGS.ranch.pens) ? this.ents.get(task.rid) : this.nearestRanch(p, u.x, u.y, task);
    if (!r) { a.ledBy = 0; u.st = ST.idle; u.task = null; p.notify = { e: 'needRanch' }; return; }
    if (task.rid !== r.id) { task.rid = r.id; u.path = null; } // this animal holds a place in that pen
    const cx = r.x + r.size / 2, cy = r.y + r.size / 2;
    const rd = Math.hypot(Math.max(r.x - u.x, 0, u.x - (r.x + r.size)), Math.max(r.y - u.y, 0, u.y - (r.y + r.size)));
    if (rd < 1.3) { // 2.3 (A1): at the fence on any side, corners included (the old centre-distance check missed corners and stuck)
      if ((r.pen || 0) >= BUILDINGS.ranch.pens) { a.ledBy = 0; u.st = ST.idle; u.task = null; p.notify = { e: 'ranchFull' }; return; }
      r.pen = (r.pen || 0) + 1; this.removeEnt(a, 0, true); u.st = ST.idle; u.task = null; u.scan = 0;
      this.events.push({ e: 'tamed', x: cx, y: cy, o: u.owner }); return;
    }
    if (!u.path && !u.inQ) this.reqPathRect(u, r.x, r.y, r.x + r.size - 1, r.y + r.size - 1, 1);
    else if (u.path) this.follow(u, dt);
    const dx = u.x - a.x, dy = u.y - a.y, d = Math.hypot(dx, dy); // the animal walks behind
    if (d > 0.9) { const k = Math.min(1, (d - 0.8) / d); a.x += dx * k; a.y += dy * k; a.face = dx > 0 ? 1 : -1; a.moving = true; this.rebucket(a); }
  }
  ranchTick() { // every second: each animal in a ფერმა gives food
    for (const e of this.ents.values()) if (e.k === 'b' && e.type === 'ranch' && e.pen && e.progress >= 1) {
      e.rt = (e.rt || 0) + 1; if (e.rt >= RULES.ranchEvery) { e.rt = 0; const p = this.players.get(e.owner); if (p && !p.sys) p.res.f += e.pen; }
    }
  }
  // ---------- 2.1 bandit camps (#19): six camps per server; break the tent for an Upgrade box ----------
  campTick(now) {
    if (!this.worldId) return; // public servers only
    this.camps = this.camps || [];
    this.camps = this.camps.filter(c => c.id ? this.ents.has(c.id) : true);
    this.camps = this.camps.filter(c => c.id || now < c.at); // a waiting slot whose 20 minutes are up is freed
    for (let k = this.camps.length; k < RULES.camps.n; k++) if (!this.makeCamp()) break; // fill free slots (each live camp or waiting slot counts)
  }
  makeCamp() {
    const bp = this.players.get(BANDITS);
    for (let tries = 0; tries < 30; tries++) {
      const spot = this.wildSpot(); if (!spot) continue;
      const [x, y] = spot; let ok = true;
      for (let yy = y - 4; yy <= y + 5 && ok; yy++) for (let xx = x - 4; xx <= x + 5 && ok; xx++) { if (xx < 1 || yy < 1 || xx >= W - 1 || yy >= H - 1) { ok = false; break; } const i = yy * W + xx, t = this.tiles[i]; if (!(t === T.GRASS || t === T.HILL || t === T.SAND || t === T.FOREST) || this.occ[i]) ok = false; }
      if (!ok) continue;
      for (let yy = y - 3; yy <= y + 4; yy++) for (let xx = x - 3; xx <= x + 4; xx++) { const i = yy * W + xx; if (this.tiles[i] === T.FOREST) { this.tiles[i] = T.GRASS; this.res[i] = 0; this.tileChanges.push([i, T.GRASS]); } }
      const tent = this.createBuilding(bp, 'bcamp', x, y, true); tent.camp = 1;
      const R = RULES.camps.r;
      for (let k = -R; k <= R + 1; k++) for (const [px, py] of [[x + k, y - R], [x + k, y + R + 1], [x - R, y + k], [x + R + 1, y + k]]) {
        if (Math.abs(k - 0.5) < 1.2) continue; // an opening on each side
        if (!this.occ[py * W + px]) { const w = this.createBuilding(bp, 'palisade', px, py, true); w.campWall = tent.id; }
      }
      const [g0, g1] = RULES.camps.guards, n = g0 + Math.floor(Math.random() * (g1 - g0 + 1));
      for (let k = 0; k < n; k++) { const u = this.spawnUnitNear(tent, k % 4 === 3 ? 'archer' : 'bandit'); if (u) { u.hx = x + 1; u.hy = y + 1; u.campG = tent.id; } }
      this.camps.push({ id: tent.id, x, y });
      return tent;
    }
    return null;
  }
  updateWild() {
    const count = {};
    for (const e of this.ents.values()) if (e.k === 'u' && e.owner < 0) count[e.type] = (count[e.type] || 0) + 1;
    for (const [type, target] of Object.entries(WILD_TARGET)) {
      const missing = target - (count[type] || 0);
      for (let k = 0; k < Math.min(missing, type === 'bandit' ? 4 : 3); k++) {
        const spot = this.wildSpot(); if (!spot) break;
        const owner = this.players.get(type === 'bandit' ? BANDITS : NATURE);
        const group = type === 'bandit' ? 4 : type === 'wolf' ? 3 : type === 'deer' ? 3 : 1;
        for (let g = 0; g < group; g++) {
          const u = this.createUnit(owner, type, spot[0] + 0.5 + (g % 2) * 0.6, spot[1] + 0.5 + (g >> 1) * 0.6);
          u.hx = spot[0]; u.hy = spot[1];
        }
        if (type === 'bandit' || type === 'wolf' || type === 'deer') k += group - 1;
      }
    }
  }
  wildSpot() {
    for (let tries = 0; tries < 40; tries++) {
      const x = 3 + Math.floor(Math.random() * (W - 6)), y = 3 + Math.floor(Math.random() * (H - 6));
      if (!this.walk(y * W + x)) continue;
      let near = false;
      this.query(x - 14, y - 14, x + 14, y + 14, (e) => { if (e.owner > 0) near = true; });
      if (!near) return [x, y];
    }
    return null;
  }

  updateBuilding(b, dt) {
    const d = BUILDINGS[b.type];
    if (d.dug && b.progress < 1) { b.progress = Math.min(1, b.progress + dt / BAL.tunnel.digSec); if (b.progress >= 1) this.onBuilt(b); return; } // 2.5: the tunnel exit digs itself out
    if (b.progress < 1) return;
    if (b.type === 'tunnel') this.tunnelTick(b, dt);
    if (b.q.length) {
      const p = this.players.get(b.owner);
      if (!b.q[0].tech && p.pop >= p.popCap) { b.housed = true; }
      else {
        b.housed = false;
        b.q[0].t -= dt * (b.q[0].tech ? 1 : this.puMul(p, 'train'));
        if (b.q[0].t <= 0 && b.q[0].tech) {
          const it = b.q.shift();
          p.researching = (p.researching || []).filter(t => t !== it.tech);
          if (!p.tech.includes(it.tech)) p.tech.push(it.tech);
          if (it.tech === 'mapshare' && p.team) this.shareExplored(this.teams.get(p.team));
          if (it.tech === 'fort2') this.recalcPop(p);
          if (it.tech === 'fort3' && p.explored) { p.explored.fill(1); p.exDirty = true; } // რუკის გახსნა
          p.mods = this.modsOf(p);
          p.notifyTech = it.tech;
        } else if (b.q[0].t <= 0) {
          const it = b.q.shift();
          const u = this.spawnUnitNear(b, it.type);
          if (u) p.notifyTrained = it.type;
          if (u && MILITARY.has(it.type) && !UNITS[it.type].naval) this.addXP(p, BAL.xp.unit, 'unit'); // 2.3 (D10)
        }
      }
    } else {
      b.housed = false;
      if (b.rep) { const p = this.players.get(b.owner); if (p && p.pop < p.popCap && this.canAfford(p, UNITS[b.rep].cost)) this.cmdTrain(p, b.id, b.rep, 1); } // 2.5.1: through the normal checks (limits, level, hero rest)
    }
    if (b.upgT > 0) { b.upgT -= dt; if (b.upgT <= 0) { b.upgT = 0; if (b.type === 'post') b.stone = true; else b.rock = true; const op = this.players.get(b.owner); if (op) op.notifyTech = b.type === 'post' ? 'stone' : 'rock'; } }
    if (b.progress >= 1) this.defenceTick(b, d, dt);
    if (b.rock) {
      b.rcd = (b.rcd || 0) - dt;
      if (b.rcd <= 0) {
        const cx = b.x + 0.5, cy = b.y + 0.5, t = this.findEnemy(cx, cy, 2.6, b.owner, true);
        if (t) { b.rcd = 4; this.rocks.push({ x: t.x, y: t.y, t: 1.1, owner: b.owner }); this.events.push({ e: 'rock', x: cx, y: cy, x2: t.x, y2: t.y }); }
        else b.rcd = 0.5;
      }
    }
    if (d.atk) {
      b.cd -= dt;
      if (b.cd <= 0) {
        const cx = b.x + b.size / 2, cy = b.y + b.size / 2;
        const bm = this.players.get(b.owner).mods;
        const t = this.findEnemy(cx, cy, (d.range + bm.range) * (this.wx.k === 'rain' ? RULES.rainRange : 1), b.owner, true);
        if (t) {
          b.cd = d.cd;
          this.events.push({ e: 'arrow', x: cx, y: cy, x2: t.x, y2: t.y, f: bm.towerAtk > 1 ? 1 : 0 });
          this.damage(null, t, d.atk * bm.towerAtk * (t.k === 'b' && bm.burn && BUILDINGS[t.type].wood && !t.stone ? RULES.burnMul : 1), b.owner);
        } else b.cd = 0.5;
      }
    }
  }

  updateUnit(u, dt) {
    const def = UNITS[u.type];
    if (def.fly) { this.dragonStep(u, dt); return; }
    if (def.trade && u.trade) { this.caravanStep(u, dt); return; } // 2.4 ქარავანი // 2.3: the dragon flies straight over everything
    u.cd = Math.max(0, u.cd - dt);
    u.moving = false;
    const p = this.players.get(u.owner);
    switch (u.st) {
      case ST.idle: {
        if (def.wild) { this.wildIdle(u, dt, def); break; }
        if (u.auto) { u.scan -= dt; if (u.scan <= 0) { u.scan = 1.5; this.autoJob(u); } break; }
        if (MILITARY.has(u.type)) {
          u.scan -= dt;
          if (u.scan <= 0) {
            u.scan = 0.6;
            if (u.stance !== 2) {
              const hold = u.stance === 1, r = hold ? (def.range > 2 ? def.range + p.mods.range * (def.cls === 'arch' ? 1 : 0) + (u.type === 'archer' ? p.mods.bowRange : 0) : 1.3) : def.sight + (u.type === 'archer' ? p.mods.bowRange : 0);
              const t = this.findEnemy(u.x, u.y, r, u.owner);
              if (t && !(def.onlyBuildings && t.k !== 'b') && !(t.k === 'u' && UNITS[t.type].naval && !def.naval && this.distTo(u, t) > (def.range > 2 ? def.range : 1.3))) this.autoEngage(u, t);
            }
          }
        } else if (u.type === 'nun') {
          u.scan -= dt;
          if (u.scan <= 0) { u.scan = 0.8; const t = this.findHurt(u); if (t) this.setHeal(u, t); }
        }
        break;
      }
      case ST.move: {
        if (u.amove && (u.ascan = (u.ascan || 0) - dt) <= 0) { // attack-move: engage enemies on the way, then carry on
          u.ascan = 0.5;
          const t = this.findEnemy(u.x, u.y, def.range > 2 ? def.range + 1 : def.sight, u.owner);
          if (t && !(t.k === 'u' && UNITS[t.type].wild)) { const a = u.amove; this.setAttack(u, t); u.amove = a; break; }
        }
        if (this.follow(u, dt)) {
          if (u.amove) u.amove = null;
          u.st = ST.idle; u.path = null; if (u.auto) u.scan = 0.2;
          if (u.unloadAt) { const [ax, ay] = u.unloadAt; u.unloadAt = null; if (!this.unload(u, ax, ay)) this.unload(u); }
        }
        break;
      }
      case ST.board: { // walk to the transport and climb in
        const b = this.ents.get(u.target);
        if (!b || b.owner !== u.owner) { u.st = ST.idle; break; }
        if (b.k === 'b') { // 2.5 გვირაბი
          if (!this.tunnelReady(b)) { u.st = ST.idle; break; }
          const bd = Math.hypot(Math.max(b.x - u.x, 0, u.x - (b.x + b.size)), Math.max(b.y - u.y, 0, u.y - (b.y + b.size)));
          if (bd < 1.2) { this.enterTunnel(b, u); break; }
          u.repath -= dt;
          if ((!u.path && !u.inQ) || u.repath <= 0) { u.repath = 2; this.reqPathRect(u, b.x, b.y, b.x + b.size - 1, b.y + b.size - 1, 1); }
          else if (u.path && this.follow(u, dt) && bd >= 1.2) { u.boardFail = (u.boardFail || 0) + 1; u.path = null; if (u.boardFail > 3) { u.boardFail = 0; u.st = ST.idle; } }
          break;
        }
        if (Math.hypot(b.x - u.x, b.y - u.y) < 1.9) { if (!this.loadUnit(b, u)) { u.st = ST.idle; p.notify = { e: 'boatFull', x: b.x, y: b.y }; } break; }
        u.repath -= dt;
        if ((!u.path && !u.inQ) || u.repath <= 0) { u.repath = 1.5; this.reqPathRect(u, Math.floor(b.x), Math.floor(b.y), Math.floor(b.x), Math.floor(b.y), 1); }
        else if (u.path && this.follow(u, dt) && Math.hypot(b.x - u.x, b.y - u.y) >= 1.9) { // at the shore but the boat lies a bit out: a gangplank reaches 4 tiles
          if (Math.hypot(b.x - u.x, b.y - u.y) < 4) { if (!this.loadUnit(b, u)) { u.st = ST.idle; p.notify = { e: 'boatFull', x: b.x, y: b.y }; } break; }
          u.path = null; u.boardFail = (u.boardFail || 0) + 1; if (u.boardFail > 3) { u.boardFail = 0; u.st = ST.idle; } }
        break;
      }
      case ST.gather: {
        const task = u.task;
        if (!task) { u.st = ST.idle; break; }
        if (task.tame) { this.tameStep(u, task, dt); break; }
        if (task.mine) { // miners work at the mine: 1 gold + 2 stone each per 10 s, straight into the stores
          const mb = this.ents.get(task.mine);
          if (!mb || mb.progress < 1 || mb.owner !== u.owner) { u.st = ST.idle; u.task = null; break; }
          const md = Math.hypot(Math.max(mb.x - u.x, 0, u.x - (mb.x + mb.size)), Math.max(mb.y - u.y, 0, u.y - (mb.y + mb.size)));
          if (md > 0.75) { if (!u.path) { if (!u.inQ) this.reqPathRect(u, mb.x, mb.y, mb.x + mb.size - 1, mb.y + mb.size - 1, 1); break; } this.follow(u, dt); break; }
          const fest = this.evOn('festival') ? 2 : 1;
          u.working = true; u.mt = (u.mt || 0) + dt * (2 - p.mods.mine) * fest * this.gatherMul(p);
          if (u.mt >= RULES.mineEvery) {
            u.mt = 0;
            if (mb.type === 'farm') p.res.f += Math.round(RULES.farmWork / p.mods.farm); // a farm worker: food straight into the stores
            else if (mb.type === 'marani') { // a wine-cellar worker: food becomes gold (more with vines nearby)
              const w = RULES.wine, [wf, wg] = w.perWorker;
              if (p.res.f >= wf) { if (mb.vt === undefined || this.time - (mb.vtT || 0) > 30) { mb.vtT = this.time; let v = false; this.query(mb.x - w.r, mb.y - w.r, mb.x + w.r, mb.y + w.r, (e) => { if (!v && e.k === 'b' && e.owner === mb.owner && (e.type === 'd_vine' || e.type === 'd_vineyard')) v = true; }); mb.vt = v; }
                p.res.f -= wf; p.res.g += Math.round(wg * (mb.vt ? w.vines : 1)); }
            } else { p.res.g += 1; p.res.s += 2; }
            if (fest > 1) this.evScore(p, 3);
          }
          u.face = mb.x + 1 > u.x ? 1 : -1;
          break;
        }
        if (u.carry && u.carry !== task.r) { u.carry = null; u.carryN = 0; }
        if (u.carryN >= RULES.carryMax + p.mods.carry) { u.st = ST.ret; u.path = null; u.dropId = 0; break; }
        let rect;
        if (task.farm) {
          const f = this.ents.get(task.farm);
          if (!f || f.progress < 1) { u.st = ST.idle; break; }
          rect = [f.x, f.y, f.x + f.size - 1, f.y + f.size - 1];
        } else {
          const i = task.ty * W + task.tx;
          if (RES_OF[this.tiles[i]] !== task.r || (this.tiles[i] === T.FISH) !== !!def.fisher) {
            const n = this.nearestRes(u.x, u.y, 12, task.r, u.bad, !!def.fisher);
            if (!n) { if (u.carryN > 0) { u.st = ST.ret; u.path = null; u.dropId = 0; } else { u.st = ST.idle; u.scan = 0.3; if (!u.auto) u.auto = task.r === 'f' ? null : task.r; } break; }
            task.tx = n[0]; task.ty = n[1];
            this.reqPathRect(u, n[0], n[1], n[0], n[1], 1);
            break;
          }
          rect = [task.tx, task.ty, task.tx, task.ty];
        }
        const rdist = () => Math.hypot(Math.max(rect[0] - u.x, 0, u.x - (rect[2] + 1)), Math.max(rect[1] - u.y, 0, u.y - (rect[3] + 1)));
        if (rdist() > 0.75) {
          if (!u.path) { if (!u.inQ) this.reqPathRect(u, rect[0], rect[1], rect[2], rect[3], 1); break; }
          if (this.follow(u, dt) && rdist() > 0.75) {
            u.path = null; u.failN = (u.failN || 0) + 1;
            if (u.failN > 2) { // can't reach this spot: remember it and pick another one of the same kind
              u.failN = 0;
              if (!task.farm) {
                (u.bad = u.bad || new Set()).add(task.ty * W + task.tx);
                if (u.bad.size > 40) u.bad = new Set([task.ty * W + task.tx]);
                const n = this.nearestRes(u.x, u.y, 12, task.r, u.bad, !!def.fisher);
                if (n) { task.tx = n[0]; task.ty = n[1]; this.reqPathRect(u, n[0], n[1], n[0], n[1], 1); }
                else { u.st = ST.idle; u.scan = 0.5; }
              } else { u.st = ST.idle; u.scan = 0.5; }
            }
          }
          break;
        }
        u.failN = 0;
        u.gt += dt;
        let gt = (u.wellT > this.time ? 1 / (1 + RULES.wellBonus) : 1) / this.gatherMul(p) * (task.farm ? RULES.farmGatherTime * p.mods.farm : RULES.gatherTime[task.r] * (task.r === 'w' ? p.mods.wood : (task.r === 'g' || task.r === 's') ? p.mods.mine : 1));
        if (task.farm && this.wx.k === 'rain') gt /= 1 + RULES.rainFarm;
        if (task.farm) { if (u.blessT === undefined || this.time - u.blessT > 2) { u.blessT = this.time; u.blessed = this.priestNear(u); } if (u.blessed) gt /= p.mods.auraBoost; if (this.evOn('festival')) gt /= 2; }
        u.working = true;
        if (u.gt >= gt) {
          u.gt = 0;
          if (!task.farm) {
            const i = task.ty * W + task.tx;
            this.res[i]--;
            if (this.res[i] <= 0) {
              const old = this.tiles[i];
              this.tiles[i] = old === T.FISH ? ([i - 1, i + 1, i - W, i + W].some(j => this.tiles[j] === T.SEA) ? T.SEA : T.WATER) : (old === T.FOREST || old === T.BERRY) ? T.GRASS : (old === T.GOLD || old === T.STONE) ? T.HILL : T.GRASS;
              this.tileChanges.push([i, this.tiles[i]]);
            }
          }
          u.carry = task.r; u.carryN++;
          if (task.farm && this.evOn('festival')) this.evScore(p, 1);
        }
        break;
      }
      case ST.ret: {
        let d = u.dropId && this.ents.get(u.dropId);
        if (!d || d.owner !== u.owner) { d = this.nearestDrop(u); u.dropId = d ? d.id : 0; u.path = null; }
        if (!d) { u.st = ST.idle; break; }
        if (this.distTo(u, d) <= 0.8) {
          p.res[u.carry] += u.carryN; u.carryN = 0; u.carry = null; u.path = null; u.dropId = 0;
          u.retFail = 0;
          if (u.task) { u.st = ST.gather; const t = u.task; if (t.farm) { const f = this.ents.get(t.farm); if (f) this.reqPathRect(u, f.x, f.y, f.x + f.size - 1, f.y + f.size - 1, 1); } else this.reqPathRect(u, t.tx, t.ty, t.tx, t.ty, 1); }
          else u.st = ST.idle;
          break;
        }
        if (!u.path && !u.inQ) this.reqPathRect(u, d.x, d.y, d.x + d.size - 1, d.y + d.size - 1, 1);
        else if (u.path && this.follow(u, dt) && this.distTo(u, d) > 0.8) {
          u.path = null; u.retFail = (u.retFail || 0) + 1;
          if (u.retFail > 2) { u.retFail = 0; const other = this.nearestDrop(u, d.id); u.dropId = other ? other.id : 0; if (!other) { u.st = ST.idle; u.scan = 2; } }
        }
        break;
      }
      case ST.build: {
        const b = this.ents.get(u.target);
        const bd = b && BUILDINGS[b.type];
        if (!b || b.owner !== u.owner || (b.progress >= 1 && b.hp >= bd.hp)) {
          const q = this.nextQueued(u);
          const next = q || (b && (bd.farm || bd.mine) && b.progress >= 1 ? null : this.nextUnfinished(u));
          if (next) this.setBuild(u, next);
          else if (b && bd.workers && b.progress >= 1 && this.setMine(u, b, true)) { /* builders become the first workers */ }
          else if (u.prevTask) { const t = u.prevTask; u.prevTask = null; u.st = ST.gather; u.task = t; if (t.farm) { const f = this.ents.get(t.farm); if (f) this.reqPathRect(u, f.x, f.y, f.x + f.size - 1, f.y + f.size - 1, 1); else u.st = ST.idle; } else this.reqPathRect(u, t.tx, t.ty, t.tx, t.ty, 1); }
          else if (u.auto) { u.st = ST.idle; u.scan = 0; }
          else if (b && bd.drop) { const n = this.nearestRes(u.x, u.y, 10, 'w'); if (n) this.setGather(u, n[0], n[1]); else u.st = ST.idle; }
          else u.st = ST.idle;
          break;
        }
        if (this.distTo(u, b) > 0.8) {
          if (!u.path && !u.inQ) this.reqPathRect(u, b.x, b.y, b.x + b.size - 1, b.y + b.size - 1, 1);
          else if (u.path && this.follow(u, dt) && this.distTo(u, b) > 0.8) {
            if (!u.path.length) { u.bfail = (u.bfail || 0) + 1; if (u.bfail > 4) { const n = this.nextQueued(u); if (n) this.setBuild(u, n); else u.st = ST.idle; break; } } // blocked in: move on
            u.path = null;
          }
          break;
        }
        u.working = true;
        if (b.progress < 1) {
          b.progress = Math.min(1, b.progress + dt * p.mods.build * this.puMul(p, 'build') / bd.time);
          b.hp = Math.min(bd.hp, b.hp + bd.hp * dt / bd.time);
          if (b.progress >= 1) { this.onBuilt(b); p.notifyBuilt = b.type; }
        } else { // repair
          b.hp = Math.min(bd.hp, b.hp + bd.hp * dt / (bd.time * 2));
        }
        break;
      }
      case ST.attack: {
        const t = this.ents.get(u.target);
        if (!t || !this.hostile(u.owner, t.owner)) {
          if (u.amove) { const a = u.amove; this.setMove(u, a[0], a[1]); u.amove = a; break; }
          if (u.autoAtk && Math.hypot(u.x - u.ax, u.y - u.ay) > 1.5) { u.autoAtk = false; this.setMove(u, u.ax, u.ay); break; } // fight over: back to post
          u.st = ST.idle; u.path = null; u.scan = u.auto ? 0.2 : 0; break;
        }
        if (def.wild && Math.hypot(u.x - u.hx, u.y - u.hy) > 16) { this.setMove(u, u.hx + 0.5, u.hy + 0.5); break; } // don't chase forever
        const d = this.distTo(u, t);
        let rng = def.range + (def.cls === 'arch' ? p.mods.range : 0) + (u.type === 'archer' ? p.mods.bowRange : 0);
        if (def.range > 2 && this.wx.k === 'rain') rng = Math.max(3, rng * RULES.rainRange);
        if (d <= rng + (t.k === 'b' ? 0.3 : 0.2)) {
          u.path = null; u.working = true;
          if (u.cd <= 0) {
            u.cd = def.cd;
            const a = (def.atk + (MILITARY.has(u.type) && u.type !== 'ram' ? p.mods.atk : 0)) * (MILITARY.has(u.type) ? this.puMul(p, 'combat') : 1);
            let dmg = t.k === 'b' ? a * (def.wallBvs && BUILDINGS[t.type].wall ? def.wallBvs : (def.bvs ?? 0.5)) : a; // 2.3: units without a building value (wolves, bears...) no longer deal NaN damage
            if (t.k === 'b' && def.cls === 'arch' && p.mods.burn && BUILDINGS[t.type].wood && !t.stone) dmg *= RULES.burnMul; // fire arrows vs wood
            if (def.rock) { // catapult: a stone that lands on an area (can't hit what is too close)
              if (d < def.minRange) { u.cd = 0.5; break; }
              const tx = t.k === 'b' ? t.x + t.size / 2 : t.x, ty = t.k === 'b' ? t.y + t.size / 2 : t.y;
              this.rocks.push({ x: tx, y: ty, t: 1.4, owner: u.owner, dmg: a, r: def.splash, bid: t.k === 'b' ? t.id : 0, bdmg: a * def.bvs });
              this.events.push({ e: 'rock', x: u.x, y: u.y, x2: tx, y2: ty, big: 1 });
              break;
            }
            if (def.range > 2) {
              const miss = this.wx.k === 'wind' && t.k === 'u' && Math.random() < RULES.windMiss; // the wind carries some arrows past
              this.events.push({ e: u.type === 'slinger' ? 'stone' : 'arrow', x: u.x, y: u.y, x2: t.k === 'b' ? t.x + t.size / 2 : t.x, y2: t.k === 'b' ? t.y + t.size / 2 : t.y, ...(miss ? { m: 1 } : {}), ...(p.mods.burn && def.cls === 'arch' ? { f: 1 } : {}) });
              if (miss) break;
            } else if (u.type === 'ram') this.events.push({ e: 'ram', x: t.k === 'b' ? t.x + t.size / 2 : t.x, y: t.k === 'b' ? t.y + t.size / 2 : t.y });
            else this.events.push({ e: 'hit', x: u.x, y: u.y });
            this.damage(u, t, dmg, u.owner);
          }
          break;
        }
        // stance limits for fights the unit started on its own
        if (u.autoAtk) {
          if (u.stance === 1) { u.st = ST.idle; u.path = null; u.scan = 0.3; break; } // hold ground: never step out
          if (Math.hypot(u.x - u.ax, u.y - u.ay) > 8) { this.setMove(u, u.ax, u.ay); u.autoAtk = false; break; } // chased 8 tiles: go back
        }
        if (t.k === 'u' && !!UNITS[t.type].naval !== !!def.naval && !def.naval && d > rng + 1) { u.st = ST.idle; u.path = null; break; } // can't follow a boat onto the water
        // chase too far → give up (unless explicitly ordered on a building)
        if (t.k === 'u' && d > 25) { u.st = ST.idle; break; }
        if (u.type === 'villager' && t.k === 'u' && d > 14) { u.st = ST.idle; u.scan = 0.2; break; }
        u.repath -= dt;
        if ((!u.path && !u.inQ) || u.repath <= 0) {
          u.repath = 1.2;
          const r = Math.max(1, Math.ceil(rng) - 1);
          if (t.k === 'u') this.reqPathRect(u, Math.floor(t.x), Math.floor(t.y), Math.floor(t.x), Math.floor(t.y), r);
          else this.reqPathRect(u, t.x, t.y, t.x + t.size - 1, t.y + t.size - 1, r);
        } else if (u.path) this.follow(u, dt);
        break;
      }
      case ST.heal: {
        const t = this.ents.get(u.target);
        const maxHp = t && (t.k === 'u' ? UNITS[t.type].hp : BUILDINGS[t.type].hp);
        if (!t || t.owner !== u.owner || t.hp >= maxHp || (t.k === 'b' && t.progress < 1)) {
          u.st = ST.idle; u.path = null; u.scan = 0.3; break;
        }
        const d = this.distTo(u, t);
        if (d <= def.range) {
          u.path = null; u.working = true;
          const add = Math.min(maxHp - t.hp, (t.k === 'u' ? def.heal : def.healB) * p.mods.heal * dt);
          if (t.k === 'b') { // 2.2: repairing a building costs resources (RULES.repairCost of its price for a full repair)
            const c = BUILDINGS[t.type].cost || {}, need = {}; let can = true;
            for (const k in c) { need[k] = c[k] * RULES.repairCost * add / maxHp; if (p.res[k] < need[k]) can = false; }
            if (!can) { if (!u.noResAt || this.time - u.noResAt > 30) { u.noResAt = this.time; p.notify = { e: 'repairNoRes', b: t.type }; } u.st = ST.idle; u.working = false; u.scan = 5; break; }
            for (const k in need) p.res[k] -= need[k];
          }
          t.hp += add;
          u.cd -= 0; if (u.cd <= 0) { u.cd = 1; this.events.push({ e: 'heal', x: t.k === 'u' ? t.x : t.x + t.size / 2, y: t.k === 'u' ? t.y : t.y + t.size / 2 }); }
          break;
        }
        if (d > 20) { u.st = ST.idle; break; }
        u.repath -= dt;
        if ((!u.path && !u.inQ) || u.repath <= 0) {
          u.repath = 1.2;
          if (t.k === 'u') this.reqPathRect(u, Math.floor(t.x), Math.floor(t.y), Math.floor(t.x), Math.floor(t.y), 2);
          else this.reqPathRect(u, t.x, t.y, t.x + t.size - 1, t.y + t.size - 1, 2);
        } else if (u.path) this.follow(u, dt);
        break;
      }
    }
    if (u.st !== ST.gather && u.st !== ST.build && u.st !== ST.attack && u.st !== ST.heal) u.working = false;
    if (p.mods.regen && MILITARY.has(u.type) && u.hp < def.hp) u.hp = Math.min(def.hp, u.hp + dt * p.mods.regen);
  }

  wildIdle(u, dt, def) {
    if (u.ledBy && this.ents.has(u.ledBy)) return; // being led to a ფერმა
    u.scan -= dt;
    if (def.hunts && u.scan <= 0) {
      u.scan = 1;
      const t = this.findEnemy(u.x, u.y, def.sight, u.owner, u.type !== 'bandit');
      if (t && t.owner > 0) { this.setAttack(u, t); return; }
    }
    u.wander -= dt;
    if (u.wander <= 0) {
      u.wander = 8 + Math.random() * 14;
      for (let k = 0; k < 6; k++) {
        const x = Math.floor(u.hx + (Math.random() - 0.5) * 12), y = Math.floor(u.hy + (Math.random() - 0.5) * 12);
        if (x > 0 && y > 0 && x < W && y < H && this.walk(y * W + x)) { this.setMove(u, x + 0.5, y + 0.5); break; }
      }
    }
  }

  fireTick() { // 2.2: a burning building collapses after RULES.burnMin minutes (counted while its owner plays); a well nearby or a nun saves it
    const lim = RULES.burnMin * 60, warned = new Map();
    for (const b of this.ents.values()) {
      if (b.k !== 'b') continue;
      const d = BUILDINGS[b.type];
      if (b.progress < 1 || d.wall || d.tile || d.deco || b.cap || b.owner <= 0 || b.hp >= d.hp * 0.6) { if (b.burnT) delete b.burnT; continue; }
      const o = this.players.get(b.owner); if (!o || o.sys || !o.online) continue;
      if (!b.burnT) { b.burnT = 0; warned.set(o, (warned.get(o) || 0) + 1); o._fireAt = o._fireAt || [b.x + b.size / 2, b.y + b.size / 2, b.type]; }
      b.burnT++;
      if (b.burnT >= lim) { o.notify = { e: 'burnDown', b: b.type, x: b.x + b.size / 2, y: b.y + b.size / 2 }; this.removeEnt(b, 0); }
    }
    for (const [o, n] of warned) { const [x, y, t] = o._fireAt; o.notify = { e: 'burning', b: t, n, x, y, min: RULES.burnMin }; o._fireAt = null; }
  }
  findHurt(u) {
    const r = UNITS[u.type].sight;
    let best = null, bd = 1e9;
    this.query(u.x - r, u.y - r, u.x + r, u.y + r, (e) => {
      if (e.owner !== u.owner || e.id === u.id) return;
      const max = e.k === 'u' ? UNITS[e.type].hp : BUILDINGS[e.type].hp;
      if (e.hp >= max || (e.k === 'b' && e.progress < 1)) return;
      const d0 = this.distTo(u, e); if (d0 >= r) return;
      const d = d0 + (e.k === 'b' ? (e.hp < BUILDINGS[e.type].hp * 0.6 ? 8 : 16) : 0); // people first, then burning buildings, then other damage
      if (d < bd) { bd = d; best = e; }
    });
    return best;
  }

  priestNear(u) {
    const r = this.players.get(u.owner).mods.aura;
    let found = false;
    this.query(u.x - r, u.y - r, u.x + r, u.y + r, (e) => {
      if (!found && e.k === 'u' && e.type === 'priest' && e.owner === u.owner && Math.hypot(e.x - u.x, e.y - u.y) <= r) found = true;
    });
    return found;
  }

  nextUnfinished(u, r = 12) {
    let best = null, bd = r;
    this.query(u.x - r, u.y - r, u.x + r, u.y + r, (e) => {
      if (e.k !== 'b' || e.owner !== u.owner || e.progress >= 1) return;
      const d = this.distTo(u, e);
      if (d < bd) { bd = d; best = e; }
    });
    return best;
  }

  // light push-apart so stacked units spread out
  separate() {
    for (const bucket of this.buckets) {
      if (bucket.size < 2) continue;
      const us = [];
      for (const id of bucket) { const e = this.ents.get(id); if (e && e.k === 'u') us.push(e); }
      if (us.length < 2 || us.length > 80) continue;
      for (let i = 0; i < us.length; i++) for (let j = i + 1; j < us.length; j++) {
        const a = us[i], b = us[j];
        const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
        if (d2 > 0.16 || d2 === 0) continue;
        const d = Math.sqrt(d2), push = (0.4 - d) * 0.25;
        const nx = dx / d * push, ny = dy / d * push;
        if (!!UNITS[a.type].naval !== !!UNITS[b.type].naval) continue; // boats and walkers don't push each other
        const wk = UNITS[a.type].naval ? this.sail : this.walk;
        if (!a.moving && wk(Math.floor(a.y - ny) * W + Math.floor(a.x - nx))) { a.x -= nx; a.y -= ny; }
        if (!b.moving && wk(Math.floor(b.y + ny) * W + Math.floor(b.x + nx))) { b.x += nx; b.y += ny; }
      }
    }
  }

  // every 30s: whoever has most buildings near a historic city controls it
  updateCities() {
    CITIES.forEach((c, ci) => {
      const cnt = new Map();
      const r = RULES.cityRadius;
      this.query(c.x - r, c.y - r, c.x + r, c.y + r, (e) => {
        if (e.k === 'b' && e.progress >= 1 && Math.hypot(e.x - c.x, e.y - c.y) <= r) cnt.set(e.owner, (cnt.get(e.owner) || 0) + 1);
      });
      let best = 0, bn = 0;
      for (const [o, n] of cnt) if (n > bn) { bn = n; best = o; }
      this.cityOwner[ci] = best;
      if (best > 0) this.players.get(best).res.g += 15;
    });
  }

  // ---------- encoding for clients ----------
  static packBits(a) { const b = Buffer.alloc(Math.ceil(a.length / 8)); for (let i = 0; i < a.length; i++) if (a[i]) b[i >> 3] |= 1 << (i & 7); return b.toString('base64'); }
  static unpackBits(s, n) { const b = Buffer.from(s, 'base64'), a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = (b[i >> 3] >> (i & 7)) & 1; return a; }
  encodeView(p, v) {
    const out = [];
    const [x0, y0, x1, y1] = v, M = 12; // own/allied units a bit outside the view are sent too: the browser needs their sight for the fog
    this.query(x0 - M, y0 - M, x1 + M, y1 + M, (e) => {
      if (e.k === 'u') {
        const m = this.allies(p.id, e.owner) ? M : 1;
        if (e.x < x0 - m || e.x > x1 + m || e.y < y0 - m || e.y > y1 + m) return;
        if (!this.seesUnit(p, e)) return;
        out.push([e.id, UNIT_TYPES.indexOf(e.type), e.owner, Math.round(e.x * 20), Math.round(e.y * 20),
          Math.round(e.hp / UNITS[e.type].hp * 100), e.st, (e.moving ? 1 : 0) | (e.working ? 2 : 0) | ((e.carryN > 0 ? 'fwgs'.indexOf(e.carry) + 1 : 0) << 2) | (this.taskCode(e) << 5) | ((e.stance || 0) << 9) | ((e.cargo ? e.cargo.length : 0) << 11)]);
      } else {
        if (e.x + e.size < x0 - 1 || e.x > x1 + 1 || e.y + e.size < y0 - 1 || e.y > y1 + 1) return;
        if (!e.cap && !this.seesBuilding(p, e)) return; // Tbilisi's walls and palace are a landmark everyone sees
        const rec = [e.id, 50 + BLD_TYPES.indexOf(e.type), e.owner, e.x, e.y,
          Math.round(e.hp / BUILDINGS[e.type].hp * 100), e.rock || e.stone || (e.progress >= 1 && (e.type === 'wall' || e.type === 'gate') && this.players.get(e.owner).mods.spikes) ? 101 : BUILDINGS[e.type].workers && e.progress >= 1 ? 110 + (e.mw || 0) : e.type === 'ranch' && e.progress >= 1 ? 110 + (e.pen || 0) : e.type === 'lighthouse' && e.progress >= 1 ? 110 + (e.lit ? 1 : 0) : e.type === 'dragonnest' && e.progress >= 1 ? 110 + (e.fly ? 1 : 0) : e.type === 'tunnel' && e.progress >= 1 ? 110 + (this.ents.get(e.to) ? 1 : 0) + (this.tunnelReady(e) ? 2 : 0) + 4 * Math.min(30, e.trav ? e.trav.length : 0) : Math.round(e.progress * 100)];
        if (e.owner === p.id) rec.push(e.q.map(q => q.tech ? 100 + TECH_LIST.indexOf(q.tech) : UNIT_TYPES.indexOf(q.type)),
          e.q.length ? Math.round((1 - e.q[0].t / (e.q[0].tech ? TECHS[e.q[0].tech].time : UNITS[e.q[0].type].time)) * 100) : 0, e.housed ? 1 : 0, e.upgT > 0 ? Math.round((1 - e.upgT / RULES.rockTime) * 100) : 0);
        if ((e.type === 'sign' || e.type === 'banner') && e.label) { while (rec.length < 12) rec.push(rec.length === 7 ? [] : rec.length === 11 ? '' : 0); rec[11] = e.label; } // label always in slot 11 (2.3: also banners)
        if (e.owner === p.id && e.rep) { while (rec.length < 12) rec.push(rec.length === 11 ? '' : 0); rec.push(UNIT_TYPES.indexOf(e.rep)); }
        if (e.owner === p.id && e.burnT) { while (rec.length < 13) rec.push(rec.length === 11 ? '' : rec.length === 12 ? null : rec.length === 7 ? [] : 0); rec.push(Math.max(1, Math.ceil((RULES.burnMin * 60 - e.burnT) / 60))); } // 2.2: minutes until it collapses
        out.push(rec);
      }
    });
    return out;
  }

  taskCode(u) {
    if (!u.working) return 0;
    if (u.st === ST.gather && u.task) return u.task.mine ? 3 : u.task.farm ? 1 : 'fwgs'.indexOf(u.task.r) + 1;
    if (u.st === ST.build) return 5;
    if (u.st === ST.heal) return 6;
    if (u.st === ST.attack) return 7;
    if (u.auto) return 8;
    return 0;
  }

  minimap(p) {
    const b = [], u = [], sg = [];
    for (const e of this.ents.values()) {
      if (e.k === 'b') {
        const d = BUILDINGS[e.type];
        if (d.sign && e.progress >= 1 && this.allies(p.id, e.owner)) sg.push(e.x, e.y, e.label || '');
        if (!d.wall && !d.tile && this.seesBuilding(p, e)) b.push(e.x, e.y, e.owner);
      }
      else if (e.owner === p.id) u.push(Math.round(e.x), Math.round(e.y));
    }
    return { b, u, s: sg };
  }

  // ---------- persistence ----------
  moatList() { const o = []; if (this.moatOwner) for (let i = 0; i < this.moatOwner.length; i++) if (this.moatOwner[i]) o.push([i, this.moatOwner[i]]); return o; }
  serialize() {
    return {
      v: 2, mapV: MAP_VERSION, wx: this.wx, sugg: this.sugg || [], suggId: this.suggId || 0, seed: this.seed, nextId: this.nextId, nextPid: this.nextPid, wipeAt: this.wipeAt,
      cap: this.capital, teams: [...this.teams.values()], nextTeam: this.nextTeam, market: this.market, offers: this.offers, nextOffer: this.nextOffer,
      tiles: Buffer.from(this.tiles).toString('base64'), moat: this.moatList(),
      res: Buffer.from(new Uint8Array(this.res.buffer)).toString('base64'),
      players: [...this.players.values()].filter(p => !p.sys).map(({ notify, notifyBuilt, notifyTrained, notifyTech, notifyHunt, online, mods, explored, _rv, _idle, ...p }) => ({ ...p, exB: explored ? Game.packBits(explored) : null })),
      ents: [...this.ents.values()].map(({ bk, inQ, path, pi, bad, ...e }) => e),
    };
  }

  load(s) {
    if ((s.mapV || 1) !== MAP_VERSION) { // new map: keep accounts, cosmetics and titles; reset the world
      this.newWorld(Math.floor(Math.random() * 1e9));
      this.nextId = s.nextId; this.nextPid = s.nextPid; this.wipeAt = s.wipeAt; this.sugg = s.sugg || []; this.suggId = s.suggId || 0;
      for (const p of s.players) { delete p.exB; p.online = false; p.tech = []; p.cards = []; p.mods = this.modsOf(p); p.team = 0; p.tcKills = p.tcKills || 0; Game.notifyQueue(p); this.players.set(p.id, p); this.tokens.set(p.token, p.id); }
      this.wipe();
      this.mapReset = true;
      return;
    }
    this.seed = s.seed; this.nextId = s.nextId; this.nextPid = s.nextPid; this.wipeAt = s.wipeAt;
    if (s.wx && s.wx.k) this.wx = s.wx;
    this.sugg = s.sugg || []; this.suggId = s.suggId || 0;
    this.tiles = new Uint8Array(Buffer.from(s.tiles, 'base64'));
    const rb = Buffer.from(s.res, 'base64');
    this.res = new Uint16Array(rb.buffer.slice(rb.byteOffset, rb.byteOffset + rb.length));
    this.occ = new Int32Array(W * H);
    this.buckets = Array.from({ length: BW * BH }, () => new Set());
    this.ents.clear(); this.players.clear(); this.tokens.clear();
    this.rnd = mulberry32(this.seed ^ 0x5eed);
    this.gateOwner = new Int32Array(W * H); this.walkCache = new Map(); this.auraB = new Set();
    this.moatOwner = new Int32Array(W * H); for (const [i, o] of s.moat || []) this.moatOwner[i] = o;
    this.teams = new Map((s.teams || []).map(t => [t.id, t])); this.nextTeam = s.nextTeam || 1;
    this.market = s.market || { ...MARKET.base }; this.offers = s.offers || []; this.nextOffer = s.nextOffer || 1;
    this.addSystemPlayers(); this.capital = s.cap || null;
    for (const p of s.players) {
      p.online = false; p.tech = p.tech || []; p.cards = p.cards || []; p.mods = this.modsOf(p);
      if (p.exB) { p.explored = Game.unpackBits(p.exB, W * H); } delete p.exB;
      p.team = p.team && this.teams.has(p.team) ? p.team : 0; p.tcKills = p.tcKills || 0;
      Game.notifyQueue(p); this.players.set(p.id, p); this.tokens.set(p.token, p.id);
    }
    for (const e of s.ents) {
      if (!Number.isFinite(e.hp)) e.hp = ((e.k === 'b' ? (BUILDINGS[e.type] || {}).hp : (UNITS[e.type] || {}).hp) || 100) * 0.5; // 2.3: repair health broken by the old NaN-damage bug
      if (e.owner === BOSS) continue; // boss armies don't survive a restart
      if (e.k === 'b') for (let y = e.y; y < e.y + e.size; y++) for (let x = e.x; x < e.x + e.size; x++) { this.occ[y * W + x] = e.id; if (BUILDINGS[e.type].gate) this.gateOwner[y * W + x] = e.owner; }
      e.path = null; e.inQ = false;
      if (e.k === 'u' && e.goal) { this.addEnt(e); this.reqPathRect(e, ...e.goal); continue; }
      this.addEnt(e);
      if (e.k === 'b') { this.bset(this.players.get(e.owner)).add(e.id); const d = BUILDINGS[e.type]; if ((d.heal || d.well) && e.progress >= 1) this.auraB.add(e.id); }
    }
    for (const p of this.players.values()) if (!p.sys) { this.countTC(p); this.fixPending(p); }
    this.addSystemPlayers(); // older saves stored the system players' Georgian names: reset to neutral ids
  }

  // weekly wipe: keep accounts, reset world
  wipe() {
    this.event = null;
    const top = [...this.players.values()].filter(p => !p.sys && !p.admin && p.res && p.res.g > 0).sort((a, b) => b.res.g - a.res.g).slice(0, 10);
    top.forEach((p, i) => { this.addCoins(p, WIPE_COINS[i] || 0, 'wipe'); if (this.loot) this.giveBox(p, this.loot.sourceType('top10'), 'top10'); }); // weekly top 10 get coins and a box
    const ranking = top.map((p, i) => ({ place: i + 1, name: p.name, glory: Math.floor(p.res.g), kills: p.tcKills || 0, color: p.color, coins: WIPE_COINS[i] || 0 }));
    this.newWorld(Math.floor(Math.random() * 1e9));
    this.pathQueue = [];
    this.offers = []; this.market = { ...MARKET.base };
    for (const p of this.players.values()) {
      if (p.sys) { p.pop = 0; this.bset(p).clear(); continue; }
      Object.assign(p, { xp: 0, lvl: 0, lhSec: 0, dragonUses: 0, atkRec: null, surviveAt: 0, tcPair: {}, res: { ...RULES.startRes }, pop: 0, popCap: 0, nb: 0, kills: 0, glory: 0, defeated: true, home: null, tech: [], researching: [], cards: [], cardOffers: [], mods: techMods([]), tcKills: 0, tcCount: 0, decayAt: 0, freeBuilds: 0, boxPending: null, pu: {}, puStore: null, raid: null, festUntil: 0, fairUntil: 0, instant: 0, explored: null, nd: 0, truceUntil: 0, reveals: [], lastFight: 0 }); this.bset(p).clear();
    }
    return ranking;
  }
}

export { ST };
