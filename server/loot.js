// Loot boxes (Admin → ყუთები): box types with reward tables in %, power-ups, pity, duplicates, sources.
// Saved in DATA_DIR/lootboxes.json (the admin's changes over the defaults below); history in DATA_DIR/lootlog.json.
// Boxes are only ever earned — never sold for coins or money.
import fs from 'fs';
import path from 'path';

export const TIERS = ['c', 'r', 'e', 'l']; // ჩვეულებრივი, იშვიათი, ეპიკური, ლეგენდარული
export const LOOKS = ['wood', 'iron', 'silver', 'gold', 'royal'];
export const REWARD_KINDS = ['res', 'coins', 'shards', 'cosmetic', 'deco', 'card', 'box', 'pu', 'villagers', 'soldiers'];
export const PU_KINDS = ['gather', 'build', 'train', 'combat', 'instant', 'units', 'shield', 'scout'];
const COSMETIC_KINDS = ['skin', 'banner', 'color', 'frame', 'fx'];

const DEFAULT_PU = {
  gather: { pct: 25, min: 10, stack: false, cd: 0 },
  build: { pct: 20, min: 10, stack: false, cd: 0 },
  train: { pct: 25, min: 10, stack: false, cd: 0 },
  combat: { pct: 15, min: 5, stack: false, cd: 30 },
  instant: { n: 1 },                       // finish one own building at once (button on an unfinished building)
  units: { villagers: 3, soldiers: 0 },    // free units at the town hall
  shield: { min: 15, cd: 120 },            // never while fighting: waits until 5 min without a fight
  scout: { },                              // reveals the map around the own town (like the map-reveal reward)
};
const R = (k, w, tier, x = {}) => ({ k, w, tier, ...x });
const DEFAULT_TYPES = {
  daily: { look: 'wood', tier: 'c', on: true, n: 3, pick: true, rewards: [
    R('villagers', 18, 'c', { min: 5, max: 5 }), R('soldiers', 10, 'r', { min: 10, max: 10 }), R('pu', 10, 'c', { pu: 'instant' }),
    R('res', 18, 'c', { r: 'all', min: 150, max: 300 }), R('pu', 8, 'r', { pu: 'shield' }), R('pu', 8, 'c', { pu: 'scout' }),
    R('deco', 7, 'r', { d: '' }), R('coins', 5, 'r', { min: 1, max: 2 }), R('pu', 8, 'c', { pu: 'gather' }), R('pu', 4, 'r', { pu: 'build' }), R('card', 4, 'e', {}) ] },
  common: { look: 'wood', tier: 'c', on: true, n: 2, pick: false, rewards: [
    R('res', 40, 'c', { r: 'all', min: 100, max: 250 }), R('pu', 20, 'c', { pu: 'gather' }), R('pu', 10, 'c', { pu: 'train' }), R('villagers', 15, 'c', { min: 2, max: 4 }),
    R('coins', 8, 'r', { min: 1, max: 3 }), R('deco', 5, 'r', { d: '' }), R('cosmetic', 2, 'e', { item: '' }) ] },
  rare: { look: 'iron', tier: 'r', on: true, n: 3, pick: false, rewards: [
    R('res', 30, 'c', { r: 'all', min: 200, max: 400 }), R('pu', 15, 'r', { pu: 'build' }), R('pu', 12, 'r', { pu: 'combat' }), R('pu', 8, 'r', { pu: 'shield' }),
    R('coins', 12, 'r', { min: 2, max: 5 }), R('deco', 10, 'r', { d: '' }), R('card', 8, 'e', {}), R('cosmetic', 5, 'e', { item: '' }) ] },
  epic: { look: 'silver', tier: 'e', on: true, n: 3, pick: false, rewards: [
    R('res', 20, 'c', { r: 'all', min: 400, max: 700 }), R('pu', 15, 'r', { pu: 'combat' }), R('soldiers', 10, 'r', { min: 8, max: 12 }), R('coins', 20, 'e', { min: 5, max: 10 }),
    R('card', 15, 'e', {}), R('cosmetic', 15, 'e', { item: '' }), R('box', 5, 'l', { box: 'rare' }) ] },
  legendary: { look: 'gold', tier: 'l', on: true, n: 4, pick: false, rewards: [
    R('coins', 30, 'e', { min: 10, max: 25 }), R('cosmetic', 35, 'l', { item: '' }), R('deco', 20, 'e', { d: '' }), R('box', 15, 'l', { box: 'epic' }) ] },
  streak: { look: 'royal', tier: 'r', on: true, n: 3, pick: false, rewards: [
    R('coins', 40, 'r', { min: 3, max: 6 }), R('res', 30, 'c', { r: 'all', min: 300, max: 500 }), R('cosmetic', 10, 'e', { item: '' }), R('deco', 20, 'r', { d: '' }) ] },
  newyear: { look: 'royal', tier: 'e', on: true, n: 3, pick: false, dates: { from: '12-25', to: '01-07' }, rewards: [
    R('coins', 35, 'e', { min: 5, max: 12 }), R('cosmetic', 30, 'l', { item: '' }), R('deco', 35, 'e', { d: '' }) ] },
  giorgoba: { look: 'royal', tier: 'e', on: true, n: 3, pick: false, dates: { from: '11-20', to: '11-26' }, rewards: [
    R('coins', 35, 'e', { min: 5, max: 12 }), R('cosmetic', 30, 'l', { item: '' }), R('deco', 35, 'e', { d: '' }) ] },
};
const DEFAULT_SETTINGS = {
  inventory: 20, pityN: 10, pityTier: 'r', dupe: 'coins', dupeCoins: 5, dupeShards: 1, streakDays: 7, streakBox: 'streak',
  sources: { daily: 'daily', event: 'rare', boss: 'epic', top10: 'rare', sugg: 'common', pass: 'daily' },
};
const tierRank = (t) => Math.max(0, TIERS.indexOf(t));
const rint = (a, b) => { a = Math.round(+a || 0); b = Math.round(+b || a); if (b < a) [a, b] = [b, a]; return a + Math.floor(Math.random() * (b - a + 1)); };

export class Loot {
  constructor(dataDir) {
    this.file = dataDir ? path.join(dataDir, 'lootboxes.json') : null; // no folder: in memory only (tests)
    this.logFile = dataDir ? path.join(dataDir, 'lootlog.json') : null;
    this.data = { types: {}, removed: [], pu: {}, settings: {} };
    try { this.data = { types: {}, removed: [], pu: {}, settings: {}, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; } catch { }
    this.log = []; try { this.log = JSON.parse(fs.readFileSync(this.logFile, 'utf8')); } catch { }
    this.rebuild();
  }
  rebuild() {
    const types = {};
    for (const [id, t] of Object.entries(DEFAULT_TYPES)) types[id] = { ...t, ...(this.data.types[id] || {}), builtin: true };
    for (const [id, t] of Object.entries(this.data.types)) if (!DEFAULT_TYPES[id] && !this.data.removed.includes(id)) types[id] = { look: 'wood', tier: 'c', on: true, n: 1, pick: false, rewards: [], ...t, builtin: false };
    this.types = types;
    this.pu = {}; for (const k of PU_KINDS) this.pu[k] = { ...DEFAULT_PU[k], ...(this.data.pu[k] || {}) };
    this.settings = { ...DEFAULT_SETTINGS, ...this.data.settings, sources: { ...DEFAULT_SETTINGS.sources, ...(this.data.settings.sources || {}) } };
  }
  save() {
    if (!this.file) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file.replace(/\.json$/, '.bak.json'));
      fs.writeFileSync(this.file, JSON.stringify(this.data, null, 1));
    } catch (e) { console.error('loot not saved', e); }
  }
  saveLog() { if (!this.logFile) return; try { fs.writeFileSync(this.logFile, JSON.stringify(this.log.slice(-3000))); } catch { } }
  addLog(e) { this.log.push([Date.now(), ...e]); if (this.log.length > 3500) this.log = this.log.slice(-3000); this._dirty = true; }
  type(id) { return Object.hasOwn(this.types, id) && this.types[id].on ? this.types[id] : null; }
  // which box type a source gives (daily, event, boss, top10, sugg, pass)
  sourceType(src) { const id = this.settings.sources[src]; return this.type(id) ? id : this.type('common') ? 'common' : null; }
  // dated boxes active today (once per player per period)
  datedNow(now = new Date()) {
    const md = (now.getMonth() + 1).toString().padStart(2, '0') + '-' + now.getDate().toString().padStart(2, '0');
    return Object.entries(this.types).filter(([, t]) => t.on && t.dates && t.dates.from && t.dates.to &&
      (t.dates.from <= t.dates.to ? md >= t.dates.from && md <= t.dates.to : md >= t.dates.from || md <= t.dates.to)).map(([id]) => id);
  }
  // pick reward entries for one box; pity: after pityN boxes without a reward of pityTier or better, the next box guarantees one
  pickEntries(t, pity) {
    const list = (t.rewards || []).filter(r => r.w > 0);
    if (!list.length) return [];
    const need = tierRank(this.settings.pityTier), forced = pity && this.settings.pityN > 0 && pity.n >= this.settings.pityN - 1;
    const out = [];
    for (let i = 0; i < Math.max(1, t.n | 0); i++) {
      let pool = list;
      if (forced && i === 0) { const hi = list.filter(r => tierRank(r.tier) >= need); if (hi.length) pool = hi; }
      const tot = pool.reduce((a, r) => a + r.w, 0); let x = Math.random() * tot, pick = pool[pool.length - 1];
      for (const r of pool) { if (x < r.w) { pick = r; break; } x -= r.w; }
      out.push(pick);
    }
    if (pity) { if (out.some(r => tierRank(r.tier) >= need)) pity.n = 0; else pity.n++; }
    return out;
  }
  // turn reward entries into concrete rewards (amounts rolled, random items chosen)
  resolve(entry, shopItems, decos) {
    const r = { k: entry.k, tier: entry.tier || 'c' };
    if (entry.k === 'res') { r.r = entry.r || 'all'; r.n = rint(entry.min, entry.max); }
    else if (['coins', 'shards', 'villagers', 'soldiers'].includes(entry.k)) r.n = Math.max(1, rint(entry.min || 1, entry.max || entry.min || 1));
    else if (entry.k === 'cosmetic') { const pool = entry.item ? [entry.item] : Object.entries(shopItems).filter(([, it]) => COSMETIC_KINDS.includes(it.k) && it.on !== false).map(([id]) => id); r.item = pool[Math.floor(Math.random() * pool.length)] || ''; }
    else if (entry.k === 'deco') r.d = entry.d || decos[Math.floor(Math.random() * decos.length)];
    else if (entry.k === 'box') r.box = entry.box || 'common';
    else if (entry.k === 'pu') r.pu = PU_KINDS.includes(entry.pu) ? entry.pu : 'gather';
    return r;
  }
  // test the odds: open a box type many times (no pity) and count how often each reward line came out
  simulate(id, n = 1000) {
    const t = this.types[id]; if (!t) return null;
    const counts = (t.rewards || []).map(() => 0); let draws = 0;
    for (let i = 0; i < n; i++) for (const e of this.pickEntries(t, null)) { counts[t.rewards.indexOf(e)]++; draws++; }
    return { n, draws, counts, pct: counts.map(c => draws ? Math.round(c / draws * 1000) / 10 : 0) };
  }
  // admin edits
  setType(id, f) {
    id = String(id || '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 30); if (!id) return { err: 'lootBad' };
    const cur = this.data.types[id] || (DEFAULT_TYPES[id] ? {} : null) || {};
    const t = { ...cur };
    if ('name' in f) t.name = String(f.name || '').slice(0, 60);
    if ('desc' in f) t.desc = String(f.desc || '').slice(0, 200);
    if ('look' in f && LOOKS.includes(f.look)) t.look = f.look;
    if ('tier' in f && TIERS.includes(f.tier)) t.tier = f.tier;
    if ('on' in f) t.on = !!f.on;
    if ('n' in f) t.n = Math.max(1, Math.min(6, f.n | 0));
    if ('pick' in f) t.pick = !!f.pick;
    if ('dates' in f) t.dates = f.dates && /^\d\d-\d\d$/.test(f.dates.from) && /^\d\d-\d\d$/.test(f.dates.to) ? { from: f.dates.from, to: f.dates.to } : undefined;
    if ('rewards' in f) {
      if (!Array.isArray(f.rewards)) return { err: 'lootBad' };
      t.rewards = f.rewards.slice(0, 40).filter(r => r && REWARD_KINDS.includes(r.k)).map(r => {
        const o = { k: r.k, w: Math.max(0, Math.min(100, Math.round((+r.w || 0) * 100) / 100)), tier: TIERS.includes(r.tier) ? r.tier : 'c' };
        for (const key of ['min', 'max']) if (r[key] != null && r[key] !== '') o[key] = Math.max(0, Math.min(100000, Math.round(+r[key] || 0)));
        for (const key of ['r', 'item', 'd', 'box', 'pu']) if (r[key] != null) o[key] = String(r[key]).slice(0, 30);
        return o;
      });
      const sum = t.rewards.reduce((a, r) => a + r.w, 0);
      if (t.rewards.length && Math.abs(sum - 100) > 0.5) return { err: 'lootSum', sum: Math.round(sum * 10) / 10 };
    }
    if (!DEFAULT_TYPES[id] && !t.name) return { err: 'lootName' };
    this.data.types[id] = t; this.data.removed = this.data.removed.filter(x => x !== id);
    this.rebuild(); this.save(); return { ok: id };
  }
  removeType(id) {
    if (DEFAULT_TYPES[id]) return this.setType(id, { on: false });
    if (!this.data.types[id]) return { err: 'lootBad' };
    delete this.data.types[id]; this.data.removed.push(id); this.rebuild(); this.save(); return { ok: id };
  }
  setPu(k, f) {
    if (!PU_KINDS.includes(k)) return { err: 'lootBad' };
    const o = { ...(this.data.pu[k] || {}) };
    for (const key of ['pct', 'min', 'cd', 'n', 'villagers', 'soldiers']) if (key in f) o[key] = Math.max(0, Math.min(key === 'pct' ? 200 : 1000, Math.round(+f[key] || 0)));
    if ('stack' in f) o.stack = !!f.stack;
    this.data.pu[k] = o; this.rebuild(); this.save(); return { ok: k };
  }
  setSettings(f) {
    const s = { ...this.data.settings };
    for (const key of ['inventory', 'pityN', 'dupeCoins', 'dupeShards', 'streakDays']) if (key in f) s[key] = Math.max(0, Math.min(1000, f[key] | 0));
    if ('pityTier' in f && TIERS.includes(f.pityTier)) s.pityTier = f.pityTier;
    if ('dupe' in f && ['coins', 'shards'].includes(f.dupe)) s.dupe = f.dupe;
    if ('streakBox' in f) s.streakBox = String(f.streakBox).slice(0, 30);
    if (f.sources && typeof f.sources === 'object') { s.sources = { ...(s.sources || {}) }; for (const k of Object.keys(DEFAULT_SETTINGS.sources)) if (k in f.sources) s.sources[k] = String(f.sources[k]).slice(0, 30); }
    this.data.settings = s; this.rebuild(); this.save(); return { ok: 1 };
  }
  // what players may see: names, looks, tiers and the odds (ⓘ)
  pub() {
    const o = {};
    for (const [id, t] of Object.entries(this.types)) if (t.on) o[id] = { look: t.look, tier: t.tier, n: t.n, pick: !!t.pick, name: t.builtin ? undefined : t.name, desc: t.builtin ? undefined : t.desc, odds: (t.rewards || []).map(r => [r.k, r.w, r.tier, r.r || r.item || r.d || r.box || r.pu || '', r.min, r.max]) };
    return o;
  }
}
