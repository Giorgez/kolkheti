// Sound manager (Admin → ხმები): the admin's own recordings live in DATA_DIR/audio/<kind>/ and survive every update.
// Lookup for each sound slot: own files (DATA_DIR/audio, listed in sounds.json) → old files in client/audio → the game's generated sound.
import fs from 'fs';
import path from 'path';

export const SLOTS = {
  voice: ['select_villager', 'select_military', 'select_nun', 'select_priest', 'ack_move', 'ack_gather', 'ack_build', 'ack_attack', 'ack_heal', 'under_attack', 'built', 'trained', 'housed', 'research', 'surrender', 'boss'],
  music: ['peace', 'battle', 'boss'],
  sfx: ['click', 'ack', 'error', 'chat', 'coins', 'chest', 'chop', 'mine', 'farm', 'berry', 'hammer', 'anvil', 'place', 'built', 'trained', 'research', 'clash', 'hit', 'thud', 'twang', 'arrow', 'death', 'collapse', 'gallop', 'crackle', 'alarm', 'horse', 'bell', 'heal', 'surrender', 'victory', 'horn', 'thunder'],
};
export const MAX_BYTES = { music: 15 * 1048576, voice: 2 * 1048576, sfx: 2 * 1048576 };
export const MIN_BYTES = 4096;
const AUDIO_EXT = /\.(mp3|wav|ogg|m4a)$/i;

// what kind of audio file this really is (by its first bytes, not by its name)
export function sniff(b) {
  if (!b || b.length < 12) return null;
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WAVE') return 'wav';
  if (b.toString('latin1', 0, 4) === 'OggS') return 'ogg';
  if (b.toString('latin1', 0, 3) === 'ID3') return 'mp3';
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0) return 'mp3'; // MPEG audio frame
  return null;
}
const validKind = (k) => Object.hasOwn(SLOTS, k);
const validSlot = (k, s) => validKind(k) && SLOTS[k].includes(s);

export class Sounds {
  constructor(dataDir, clientDir) {
    this.dir = path.join(dataDir, 'audio');
    this.old = path.join(clientDir, 'audio');
    this.file = path.join(this.dir, 'sounds.json');
    this.m = { seq: 0, slots: {} }; // slots['sfx/chop'] = [{ f, vol, name, size, at }] in playing order; [] = generated sound
    try { this.m = { seq: 0, slots: {}, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; } catch { }
  }
  save() {
    fs.mkdirSync(this.dir, { recursive: true });
    if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file.replace(/\.json$/, '.bak.json'));
    fs.writeFileSync(this.file, JSON.stringify(this.m, null, 1));
  }
  // old recordings in client/audio/<kind> (placeholders under 4 KB don't count)
  legacy(kind) {
    const out = {};
    try {
      for (const f of fs.readdirSync(path.join(this.old, kind))) {
        if (!AUDIO_EXT.test(f)) continue;
        const st = fs.statSync(path.join(this.old, kind, f)); if (st.size < MIN_BYTES) continue;
        const m = /^(.+?)(?:_(\d+))?\.[a-z0-9]+$/i.exec(f); if (!m) continue;
        (out[m[1]] = out[m[1]] || []).push({ f, size: st.size, at: st.mtimeMs });
      }
    } catch { }
    return out;
  }
  // what players load: { kind: { slot: [[url, vol]] } }
  index() {
    const out = {};
    for (const kind of Object.keys(SLOTS)) {
      out[kind] = {}; const old = this.legacy(kind);
      for (const slot of new Set([...SLOTS[kind], ...Object.keys(old)])) {
        const own = this.m.slots[kind + '/' + slot];
        if (own) { if (own.length) out[kind][slot] = own.map(x => [`audio/${kind}/${x.f}`, x.vol]); }
        else if (old[slot]) out[kind][slot] = old[slot].sort((a, b) => a.f.localeCompare(b.f, 'en', { numeric: true })).map(x => [`audio/${kind}/${x.f}`, 1]);
      }
    }
    return out;
  }
  // for the admin table
  list() {
    const out = [];
    for (const kind of Object.keys(SLOTS)) {
      const old = this.legacy(kind);
      for (const slot of SLOTS[kind]) {
        const own = this.m.slots[kind + '/' + slot];
        out.push({ kind, slot, mode: own ? (own.length ? 'own' : 'gen') : old[slot] ? 'old' : 'gen', own: own || [], old: old[slot] || [] });
      }
    }
    return out;
  }
  // a file to serve for /audio/<kind>/<file>: own folder first, then the old client folder
  resolve(kind, f) {
    if (!validKind(kind) || !/^[\w.-]+$/.test(f) || !AUDIO_EXT.test(f)) return null;
    for (const d of [this.dir, this.old]) { const p = path.join(d, kind, f); if (fs.existsSync(p)) return p; }
    return null;
  }
  add(kind, slot, buf, name = '') {
    if (!validSlot(kind, slot)) return { err: 'sndSlot' };
    if (buf.length < MIN_BYTES) return { err: 'sndSmall' };
    if (buf.length > MAX_BYTES[kind]) return { err: 'sndBig' };
    const ext = sniff(buf); if (!ext) return { err: 'sndType' };
    const key = kind + '/' + slot;
    const list = this.m.slots[key] || (this.m.slots[key] = this.importSlot(kind, slot));
    const f = `${slot}_${++this.m.seq}.${ext}`; // a new name every time, so no browser plays an old cached copy
    fs.mkdirSync(path.join(this.dir, kind), { recursive: true });
    fs.writeFileSync(path.join(this.dir, kind, f), buf);
    list.push({ f, vol: 1, name: String(name).slice(0, 80), size: buf.length, at: Date.now() });
    this.save();
    return { ok: f };
  }
  own(kind, slot) { return validSlot(kind, slot) ? this.m.slots[kind + '/' + slot] : null; }
  del(kind, slot, f) {
    const l = this.own(kind, slot); if (!l) return false;
    const i = l.findIndex(x => x.f === f); if (i < 0) return false;
    l.splice(i, 1); try { fs.unlinkSync(path.join(this.dir, kind, f)); } catch { }
    this.save(); return true;
  }
  order(kind, slot, files) {
    const l = this.own(kind, slot); if (!l || !Array.isArray(files)) return false;
    const by = new Map(l.map(x => [x.f, x])), next = files.map(f => by.get(f)).filter(Boolean);
    if (next.length !== l.length) return false;
    l.splice(0, l.length, ...next); this.save(); return true;
  }
  vol(kind, slot, f, v) {
    const x = (this.own(kind, slot) || []).find(y => y.f === f); if (!x) return false;
    x.vol = Math.round(Math.max(0, Math.min(2, +v || 0)) * 100) / 100; this.save(); return true;
  }
  // back to the game's own sound (own files removed; old client/audio files ignored from now on)
  reset(kind, slot) {
    if (!validSlot(kind, slot)) return false;
    for (const x of this.m.slots[kind + '/' + slot] || []) { try { fs.unlinkSync(path.join(this.dir, kind, x.f)); } catch { } }
    this.m.slots[kind + '/' + slot] = []; this.save(); return true;
  }
  // copy the old recordings of one slot into the own folder (returns the new list)
  importSlot(kind, slot) {
    const list = [];
    for (const o of (this.legacy(kind)[slot] || []).sort((a, b) => a.f.localeCompare(b.f, 'en', { numeric: true }))) {
      const buf = fs.readFileSync(path.join(this.old, kind, o.f)), ext = sniff(buf); if (!ext) continue;
      const f = `${slot}_${++this.m.seq}.${ext}`;
      fs.mkdirSync(path.join(this.dir, kind), { recursive: true });
      fs.writeFileSync(path.join(this.dir, kind, f), buf);
      list.push({ f, vol: 1, name: o.f, size: buf.length, at: Date.now() });
    }
    return list;
  }
  // "move old recordings": every slot that still uses client/audio gets its own copies
  importAll() {
    let n = 0;
    for (const kind of Object.keys(SLOTS)) for (const slot of SLOTS[kind]) {
      if (this.m.slots[kind + '/' + slot]) continue;
      const l = this.importSlot(kind, slot); if (l.length) { this.m.slots[kind + '/' + slot] = l; n += l.length; }
    }
    this.save(); return n;
  }
}
