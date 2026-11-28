// Game texts: defaults come from client/js/ka.js (one key per visible text); the admin's own texts
// (Admin → თარგმანი) are kept in DATA_DIR/translations.json, which updates never touch.
//   translations.json = { ka: {key: text}, en: {key: text}, base: {key: default at last start}, flags: {key: 'new'|'changed'} }
// texts-index.json (written by `node tools/build-texts.mjs`, shipped with every update) lists all keys with their defaults.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
export const INDEX_FILE = path.join(__dirname, 'texts-index.json');
const PH = /\{[A-Za-z0-9_]+\}/g;

export function flatten(o, pre = '', out = {}) {
  for (const k of Object.keys(o)) {
    const v = o[k], key = pre ? pre + '.' + k : k;
    if (typeof v === 'string') out[key] = v;
    else if (v && typeof v === 'object') flatten(v, key, out);
  }
  return out;
}
// English defaults we already have: place names
const REGION_EN = { samegrelo: 'Samegrelo', guria: 'Guria', adjara: 'Adjara', imereti: 'Imereti', racha: 'Racha-Lechkhumi', svaneti: 'Svaneti', abkhazia: 'Abkhazia', samtskhe: 'Samtskhe-Javakheti', shida: 'Shida Kartli', kvemo: 'Kvemo Kartli', mtianeti: 'Mtskheta-Mtianeti', tbilisi: 'Tbilisi', kakheti: 'Kakheti' };
function enDefault(key) {
  const [cat, k] = key.split('.');
  if (cat === 'cityNames') return k;
  if (cat === 'regions') return REGION_EN[k] || '';
  if (cat === 'sys') return { nature: 'Nature', bandits: 'Bandits', enemy: 'Enemy' }[k] || '';
  if (key === 'title') return 'Kolkheti';
  return '';
}
// build the index straight from ka.js (used by the build step and when texts-index.json is missing)
export async function buildIndex() {
  const src = fs.readFileSync(path.join(ROOT, 'client/js/ka.js'), 'utf8');
  const { KA } = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  const keys = {};
  for (const [k, ka] of Object.entries(flatten(KA))) keys[k] = { ka, en: enDefault(k), cat: k.split('.')[0] };
  return { built: new Date().toISOString(), keys };
}
export const placeholders = (s) => [...new Set(String(s).match(PH) || [])].sort().join(' ');

export class Texts {
  constructor(dataDir) {
    this.file = path.join(dataDir, 'translations.json');
    this.index = { keys: {} };
    this.own = { ka: {}, en: {}, base: {}, flags: {} };
  }
  async load() {
    try { this.index = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8')); } catch { this.index = await buildIndex(); }
    try { this.own = { ka: {}, en: {}, base: {}, flags: {}, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; } catch { }
    // compare with the defaults of the last start: new texts → "ახალი", changed defaults → "შეცვლილი" (own text kept)
    const first = !Object.keys(this.own.base).length;
    let changed = first;
    for (const [k, d] of Object.entries(this.index.keys)) {
      if (!(k in this.own.base)) { if (!first) this.own.flags[k] = 'new'; this.own.base[k] = d.ka; changed = true; }
      else if (this.own.base[k] !== d.ka) { this.own.flags[k] = 'changed'; this.own.base[k] = d.ka; changed = true; }
    }
    if (changed) this.save();
    return this;
  }
  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file.replace(/\.json$/, '.bak.json'));
      fs.writeFileSync(this.file, JSON.stringify(this.own));
    } catch (e) { console.error('translations not saved', e); }
  }
  // the admin's Georgian texts for keys that still exist — what every player gets
  liveKa() { const o = {}; for (const [k, v] of Object.entries(this.own.ka)) if (this.index.keys[k]) o[k] = v; return o; }
  newCount() { return Object.entries(this.own.flags).filter(([k, f]) => f === 'new' && this.index.keys[k]).length; }
  rows() {
    const rows = [];
    for (const [k, d] of Object.entries(this.index.keys)) rows.push([k, d.cat, d.ka, d.en, this.own.ka[k] || '', this.own.en[k] || '', this.own.flags[k] || '']);
    // removed from the game: hidden in the table but the admin's text is kept
    const removed = Object.keys({ ...this.own.ka, ...this.own.en }).filter(k => !this.index.keys[k]);
    return { rows, removed };
  }
  check(lang, key, val) {
    const d = this.index.keys[key];
    if (!d) return 'trKey';
    if (lang !== 'ka' && lang !== 'en') return 'trKey';
    if (val === '' || val == null) return null; // reset
    if (typeof val !== 'string' || val.length > 3000) return 'trLong';
    if (/[<>]/.test(val) && !/[<>]/.test(d.ka)) return 'trHtml'; // no markup: texts reach every player's screen
    if (placeholders(val) !== placeholders(d.ka)) return 'trPh';
    return null;
  }
  // set one text; returns error key or null. val '' / null = back to the default
  set(lang, key, val) {
    const err = this.check(lang, key, val); if (err) return err;
    const v = typeof val === 'string' ? val.trim() : '';
    if (!v || (lang === 'ka' && v === this.index.keys[key].ka)) delete this.own[lang][key]; else this.own[lang][key] = v;
    return null;
  }
  seen(key) { if (key === '*') this.own.flags = {}; else delete this.own.flags[key]; }
}
