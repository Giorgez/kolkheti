// Coin shop (Admin → მაღაზია): the built-in catalogue below, plus the admin's changes and own items in DATA_DIR/shop.json.
//   shop.json = { items: { id: { ...overrides or a whole own item } }, removed: [ids of the admin's own items that were deleted] }
// Item fields: k (kind), coins (price), on, sale { pct, until }, stock (null = unlimited),
//   limit (per player, null = unlimited), name/desc (only for the admin's own items; built-ins use the text keys shop.items.<id>)
import fs from 'fs';
import path from 'path';

// kinds and what buying one does (see Game.applyShopItem)
export const KINDS = {
  skin: { perm: true }, banner: { perm: true }, color: { perm: true }, frame: { perm: true }, pass: {},
  deco: {},                 // a free placement of decoration `d` (no market needed)
  fx: { perm: true },       // a permanent visual effect `fx`, switched on/off by the player
  fireworks: {},            // `n` shows over the own town hall
  ev_own: {},               // an event in the own town: ev = festival | fair | raid (str 1–3)
  ev_server: {},            // an event for everyone online: ev = feast | show (server-wide cooldown)
  rename: {}, townname: {}, namecol: { perm: true }, mmflag: { perm: true }, stickers: { perm: true }, annmsg: {}, decoslots: {},
};
export const FX = ['glow', 'smoke', 'petals', 'snow', 'dance', 'gold'];
export const PREMIUM_DECOS = ['d_rustaveli', 'd_fleece', 'd_wolf', 'd_fountain', 'd_church', 'd_vineyard', 'd_supra', 'd_svan', 'd_garland', 'd_garden', 'd_ship', 'd_stable', 'd_belltower', 'd_pomegranate', 'd_arch'];
export const NAME_COLORS = ['#e8c43a', '#e05a4a', '#4aa0e8', '#5ac86a', '#c070e0', '#f0f0f0', '#f09030', '#40d0c8'];
export const STICKERS = ['🍇', '🍷', '⚔️', '🛡️', '🏰', '👑', '🐺', '🐎', '🔥', '🎉', '😂', '🙏'];

const DEFAULTS = {
  skin_svan: { k: 'skin', coins: 60 }, skin_royal: { k: 'skin', coins: 100 }, skin_colchis: { k: 'skin', coins: 60 },
  ban_lion: { k: 'banner', coins: 30 }, ban_eagle: { k: 'banner', coins: 30 }, ban_borjgali: { k: 'banner', coins: 40 }, ban_vine: { k: 'banner', coins: 20 },
  col_gold: { k: 'color', coins: 50, c: '#d4af37' }, col_silver: { k: 'color', coins: 40, c: '#c4ccd4' }, col_black: { k: 'color', coins: 50, c: '#26222a' },
  fr_wood: { k: 'frame', coins: 20 }, fr_gold: { k: 'frame', coins: 40 }, fr_royal: { k: 'frame', coins: 60 },
  pass: { k: 'pass', coins: 50, days: 7 },
  // decorations (coins only)
  ...Object.fromEntries(PREMIUM_DECOS.map((d, i) => [d, { k: 'deco', d, coins: [40, 40, 30, 35, 50, 30, 30, 45, 15, 20, 35, 35, 40, 20, 30][i] }])),
  // effects
  fx_glow: { k: 'fx', fx: 'glow', coins: 40 }, fx_smoke: { k: 'fx', fx: 'smoke', coins: 30 }, fx_petals: { k: 'fx', fx: 'petals', coins: 40 },
  fx_snow: { k: 'fx', fx: 'snow', coins: 40 }, fx_dance: { k: 'fx', fx: 'dance', coins: 30 }, fx_gold: { k: 'fx', fx: 'gold', coins: 35 },
  fireworks: { k: 'fireworks', n: 3, coins: 10 },
  // events
  ev_festival: { k: 'ev_own', ev: 'festival', min: 15, pct: 10, coins: 25 },
  ev_fair: { k: 'ev_own', ev: 'fair', min: 15, pct: 20, coins: 20 },
  ev_raid1: { k: 'ev_own', ev: 'raid', str: 1, coins: 10 }, ev_raid2: { k: 'ev_own', ev: 'raid', str: 2, coins: 15 }, ev_raid3: { k: 'ev_own', ev: 'raid', str: 3, coins: 20 },
  ev_feast: { k: 'ev_server', ev: 'feast', min: 10, pct: 5, coins: 40 },
  ev_show: { k: 'ev_server', ev: 'show', coins: 30 },
  // profile
  rename: { k: 'rename', coins: 50 }, townname: { k: 'townname', coins: 20 }, namecol: { k: 'namecol', coins: 30 },
  mmflag: { k: 'mmflag', coins: 30 }, stickers: { k: 'stickers', coins: 25 }, annmsg: { k: 'annmsg', coins: 20 },
  decoslots: { k: 'decoslots', n: 5, coins: 50, limit: 1 },
};
export const CATEGORY = { skin: 'look', banner: 'look', color: 'look', frame: 'look', pass: 'pass', deco: 'deco', fx: 'fx', fireworks: 'fx', ev_own: 'events', ev_server: 'events', rename: 'profile', townname: 'profile', namecol: 'profile', mmflag: 'profile', stickers: 'profile', annmsg: 'profile', decoslots: 'profile' };

export class Shop {
  constructor(dataDir) {
    this.file = dataDir ? path.join(dataDir, 'shop.json') : null; // no folder: in memory only (tests)
    this.data = { items: {}, removed: [] };
    try { this.data = { items: {}, removed: [], ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; } catch { }
    let ch = false; for (const it of Object.values(this.data.items || {})) if ('shards' in it) { delete it.shards; ch = true; } // 2.3: no shard prices any more
    this.rebuild();
    if (ch) try { this.save(); } catch { }
  }
  rebuild() {
    const all = {};
    for (const [id, d] of Object.entries(DEFAULTS)) all[id] = { on: true, stock: null, limit: null, ...d, ...(this.data.items[id] || {}), builtin: true };
    for (const [id, d] of Object.entries(this.data.items)) if (!DEFAULTS[id] && !this.data.removed.includes(id) && KINDS[d.k]) all[id] = { on: true, stock: null, limit: null, ...d, builtin: false };
    this.all = all;
    this._pub = null;
  }
  save() {
    if (!this.file) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file.replace(/\.json$/, '.bak.json'));
      fs.writeFileSync(this.file, JSON.stringify(this.data, null, 1));
    } catch (e) { console.error('shop not saved', e); }
  }
  get(id) { return Object.hasOwn(this.all, id) ? this.all[id] : null; }
  price(it) { const s = it.sale; return s && s.pct > 0 && (!s.until || s.until > Date.now()) ? Math.max(0, Math.round(it.coins * (100 - s.pct) / 100)) : it.coins; }
  // what players see (switched-off items hidden)
  pub() {
    if (this._pub && this._pubAt > Date.now() - 30e3) return this._pub;
    const o = {};
    for (const [id, it] of Object.entries(this.all)) if (it.on) o[id] = { k: it.k, coins: this.price(it), was: this.price(it) !== it.coins ? it.coins : undefined, saleUntil: it.sale && it.sale.until || undefined, stock: it.stock, limit: it.limit, d: it.d, fx: it.fx, c: it.c, n: it.n, ev: it.ev, str: it.str, min: it.min, pct: it.pct, name: it.builtin ? undefined : it.name, desc: it.builtin ? undefined : it.desc };
    this._pub = o; this._pubAt = Date.now(); return o;
  }
  // admin: change a built-in item or create / change an own item
  upsert(id, f) {
    id = String(id || '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 30);
    if (!id) return { err: 'shopBad' };
    const base = DEFAULTS[id], cur = this.data.items[id] || {};
    const k = base ? base.k : String(f.k || cur.k || '');
    if (!KINDS[k]) return { err: 'shopBad' };
    const num = (v, lo, hi) => v === '' || v == null ? null : Math.max(lo, Math.min(hi, Math.round(+v) || 0));
    const it = { ...cur };
    if (!base) it.k = k;
    if ('coins' in f) it.coins = num(f.coins, 0, 100000) ?? 0;
    if ('on' in f) it.on = !!f.on;
    if ('stock' in f) it.stock = num(f.stock, 0, 1e6);
    if ('limit' in f) it.limit = num(f.limit, 1, 1e6);
    if ('sale' in f) { const pct = num(f.sale && f.sale.pct, 0, 90) || 0; it.sale = pct ? { pct, until: +f.sale.until || 0 } : undefined; }
    if (!base) { // own item: name, description and the kind's settings
      if ('name' in f) it.name = String(f.name || '').slice(0, 60);
      if ('desc' in f) it.desc = String(f.desc || '').slice(0, 200);
      for (const key of ['d', 'fx', 'c', 'ev']) if (key in f) it[key] = String(f[key] || '').slice(0, 30);
      for (const key of ['n', 'str', 'min', 'pct', 'days']) if (key in f) it[key] = num(f[key], 0, 10000);
      if (!it.name) return { err: 'shopName' };
    }
    this.data.items[id] = it;
    this.data.removed = this.data.removed.filter(x => x !== id);
    this.rebuild(); this.save();
    return { ok: id };
  }
  remove(id) { // own items are deleted; built-ins can only be switched off
    if (DEFAULTS[id]) return this.upsert(id, { on: false });
    if (!this.data.items[id]) return { err: 'shopBad' };
    delete this.data.items[id]; this.data.removed.push(id); this.rebuild(); this.save(); return { ok: id };
  }
  // one sold: count down the stock
  sold(id) { const it = this.get(id); if (it && it.stock != null) { this.data.items[id] = { ...(this.data.items[id] || {}), stock: Math.max(0, it.stock - 1) }; this.rebuild(); this.save(); } }
}
