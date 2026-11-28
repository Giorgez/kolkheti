// v1.2: every visible text has a key (no hard-coded Georgian outside the text files), translations store, sound manager
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { Texts, buildIndex, placeholders, INDEX_FILE } from '../server/texts.js';
import { Sounds, sniff, SLOTS } from '../server/sounds.js';
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const GE = /[ა-ჿ]/;

// 1. no visible Georgian outside the text files: scan string literals (comments are fine; a line marked "text-ok" is allowed)
function stringsOf(src) {
  const out = []; let i = 0, line = 1;
  const nl = () => { if (src[i] === '\n') line++; };
  function code(stopAtBrace) { // scan code; returns at the matching } when inside ${ }
    let depth = 0;
    while (i < src.length) {
      const ch = src[i];
      if (ch === '\n') { line++; i++; continue; }
      if (ch === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (ch === '/' && src[i + 1] === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { nl(); i++; } i += 2; continue; }
      if (ch === "'" || ch === '"') { const l0 = line; let s = ''; i++; while (i < src.length && src[i] !== ch) { if (src[i] === '\\') { s += src[i + 1]; i += 2; continue; } s += src[i]; i++; } i++; out.push([l0, s]); continue; }
      if (ch === '`') { template(); continue; }
      if (ch === '/' && /(^|[=(,:!&|?{};\[+\-*%<>~^]|return|typeof)\s*$/.test(src.slice(Math.max(0, i - 12), i))) { // regex literal
        const l0 = line; let s = '', cls = false; i++;
        while (i < src.length && (cls || src[i] !== '/') && src[i] !== '\n') { if (src[i] === '\\') { s += src[i + 1]; i += 2; continue; } if (src[i] === '[') cls = true; else if (src[i] === ']') cls = false; s += src[i]; i++; }
        i++; out.push([l0, s]); continue;
      }
      if (ch === '{') depth++;
      if (ch === '}') { if (stopAtBrace && depth === 0) { i++; return; } depth--; }
      i++;
    }
  }
  function template() {
    const l0 = line; let s = ''; i++;
    while (i < src.length && src[i] !== '`') {
      if (src[i] === '\\') { s += src[i + 1]; i += 2; continue; }
      if (src[i] === '$' && src[i + 1] === '{') { i += 2; code(true); s += ' '; continue; }
      nl(); s += src[i]; i++;
    }
    i++; out.push([l0, s]);
  }
  code(false);
  return out;
}
const bad = [];
const jsFiles = [...fs.readdirSync(path.join(ROOT, 'client/js')).map(f => 'client/js/' + f), ...fs.readdirSync(path.join(ROOT, 'server')).map(f => 'server/' + f)]
  .filter(f => f.endsWith('.js') && f !== 'client/js/ka.js');
for (const f of jsFiles) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8'), lines = src.split('\n');
  for (const [ln, s] of stringsOf(src)) if (GE.test(s) && !/text-ok/.test(lines[ln - 1])) bad.push(`${f}:${ln} ${s.slice(0, 40)}`);
}
const html = fs.readFileSync(path.join(ROOT, 'client/index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
html.split('\n').forEach((l, i) => { if (GE.test(l)) bad.push(`client/index.html:${i + 1} ${l.trim().slice(0, 40)}`); });
ok(bad.length === 0, 'no hard-coded visible text outside the text files' + (bad.length ? '\n     ' + bad.slice(0, 15).join('\n     ') : ''));

// 2. the shipped index matches ka.js, and every page key exists
const fresh = await buildIndex();
const shipped = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
const same = JSON.stringify(Object.entries(fresh.keys)) === JSON.stringify(Object.entries(shipped.keys));
ok(same, `texts-index.json is up to date (${Object.keys(fresh.keys).length} texts) — run node tools/build-texts.mjs`);
const pageKeys = [...html.matchAll(/data-t[ptc]?="([^"]+)"/g)].map(m => m[1]);
const missing = pageKeys.filter(k => !fresh.keys[k]);
ok(pageKeys.length > 60 && !missing.length, `all ${pageKeys.length} page texts have keys` + (missing.length ? ': ' + missing.join(', ') : ''));
ok(fresh.keys['cityNames.Poti'].ka === 'ფოთი' && fresh.keys['cityNames.Poti'].en === 'Poti' && fresh.keys['regions.kakheti'].en === 'Kakheti', 'place names have Georgian and English defaults');

// 3. translations store: survives updates, flags new and changed texts
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k12-'));
let tx = await new Texts(dir).load();
ok(tx.newCount() === 0 && Object.keys(tx.own.base).length === Object.keys(fresh.keys).length, 'first start: every text known, nothing flagged');
ok(tx.set('ka', 'err.noPath', 'ვერ მივა!') === null && tx.liveKa()['err.noPath'] === 'ვერ მივა!', 'own text saved');
ok(tx.set('ka', 'ev.wave', 'ტალღა') === 'trPh' && tx.set('ka', 'ev.wave', 'ტალღა {n}!') === null, 'placeholders must stay ({n})');
ok(tx.set('ka', 'err.noPath', '<script>x</script>') === 'trHtml', 'markup is refused');
ok(tx.set('ka', 'nope.nope', 'x') === 'trKey', 'unknown keys are refused');
ok(tx.set('en', 'cityNames.Poti', 'Poti port') === null && !tx.liveKa()['cityNames.Poti'], 'English is stored but not sent to players');
tx.save();
// simulate an update: one new text, one default changed, one removed
const fake = JSON.parse(JSON.stringify(fresh));
fake.keys['zz.brandNew'] = { ka: 'ახალი ტექსტი', en: '', cat: 'zz' };
fake.keys['err.noPath'] = { ...fake.keys['err.noPath'], ka: 'სხვა თავდაპირველი' };
delete fake.keys['ev.wave'];
const tx2 = new Texts(dir); tx2.index = fake; await (async () => { const o = JSON.parse(fs.readFileSync(path.join(dir, 'translations.json'), 'utf8')); tx2.own = { ka: {}, en: {}, base: {}, flags: {}, ...o }; })();
// run the same comparison load() does
for (const [k, d] of Object.entries(tx2.index.keys)) { if (!(k in tx2.own.base)) { tx2.own.flags[k] = 'new'; tx2.own.base[k] = d.ka; } else if (tx2.own.base[k] !== d.ka) { tx2.own.flags[k] = 'changed'; tx2.own.base[k] = d.ka; } }
ok(tx2.own.flags['zz.brandNew'] === 'new' && tx2.newCount() === 1, 'a text added in an update is flagged "ახალი"');
ok(tx2.own.flags['err.noPath'] === 'changed' && tx2.own.ka['err.noPath'] === 'ვერ მივა!', 'a changed default is flagged "შეცვლილი" and the own text is kept');
const r = tx2.rows();
ok(r.removed.includes('ev.wave') && !r.rows.some(x => x[0] === 'ev.wave') && !tx2.liveKa()['ev.wave'], 'a removed text is hidden but kept');
tx2.seen('*'); ok(tx2.newCount() === 0, 'mark all seen');
ok(placeholders('a {n} b {name} {n}') === placeholders('{name} {n}') && placeholders('{n}') !== placeholders('{name}'), 'placeholder check');
ok(fs.existsSync(path.join(dir, 'translations.json')) && fs.existsSync(path.join(dir, 'translations.bak.json')), 'translations.json with a backup copy');

// 4. sound manager
const sd = fs.mkdtempSync(path.join(os.tmpdir(), 'k12s-')), cd = fs.mkdtempSync(path.join(os.tmpdir(), 'k12c-'));
fs.mkdirSync(path.join(cd, 'audio/sfx'), { recursive: true });
const mp3 = (n) => Buffer.concat([Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00', 'latin1'), Buffer.alloc(n, 1)]);
fs.writeFileSync(path.join(cd, 'audio/sfx/chop.mp3'), mp3(6000));      // an old recording
fs.writeFileSync(path.join(cd, 'audio/sfx/hit.wav'), Buffer.alloc(800)); // a silent placeholder (< 4 KB)
const S = new Sounds(sd, cd);
ok(sniff(mp3(10)) === 'mp3' && sniff(Buffer.from('RIFF\0\0\0\0WAVEfmt ', 'latin1')) === 'wav' && sniff(Buffer.from('OggS\0\0\0\0\0\0\0\0', 'latin1')) === 'ogg' && sniff(Buffer.from('<html><body>hi</body>')) === null, 'file type checked by content');
ok(S.index().sfx.chop && !S.index().sfx.hit, 'old recordings in client/audio still play; placeholders ignored');
ok(S.add('sfx', 'chop', Buffer.alloc(100)).err === 'sndSmall' && S.add('sfx', 'nope', mp3(5000)).err === 'sndSlot' && S.add('sfx', 'hit', Buffer.alloc(9000, 65)).err === 'sndType', 'too small / unknown slot / not audio refused');
ok(S.add('sfx', 'hit', mp3(2.1 * 1048576)).err === 'sndBig' && !S.add('music', 'peace', mp3(3 * 1048576)).err, 'size limits: sfx 2 MB, music 15 MB');
const a = S.add('music', 'peace', mp3(5000), 'my song.mp3');
ok(S.index().music.peace.length === 2 && S.resolve('music', a.ok), 'two peace tracks, served from DATA_DIR/audio');
const files = S.own('music', 'peace').map(x => x.f);
ok(S.order('music', 'peace', [...files].reverse()) && S.index().music.peace[0][0].endsWith(files[1]), 'music tracks reorder');
ok(S.vol('music', 'peace', files[0], 0.5) && S.index().music.peace.some(x => x[1] === 0.5), 'volume per file');
ok(S.importAll() === 1 && S.own('sfx', 'chop').length === 1 && fs.existsSync(path.join(sd, 'audio/sfx', S.own('sfx', 'chop')[0].f)), 'old recordings copied into the safe folder');
ok(S.reset('sfx', 'chop') && !S.index().sfx.chop, 'back to the generated sound (old file ignored)');
ok(!S.resolve('sfx', '../../etc/passwd') && !S.resolve('nope', 'a.mp3'), 'no path tricks');
ok(new Sounds(sd, cd).own('music', 'peace').length === 2, 'sounds.json survives a restart');
ok(Object.values(SLOTS).every(l => l.length) && SLOTS.sfx.includes('mine'), 'slot list');
