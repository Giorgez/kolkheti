// Sound for კოლხეთი.
// Effects are synthesized (with a little randomness so they never repeat exactly), placed left/right
// by where they happen on screen, and thinned out in crowds so a big battle doesn't turn into noise.
// Your own recordings always win: drop files into client/audio/voice, client/audio/music or
// client/audio/sfx (names in the README there). Missing files fall back to the generated sound.
// Files smaller than 4 KB are treated as placeholders and ignored.
import { KA } from './ka.js';
import { section as section16 } from './music16.js';

let ctx = null, master = null, comp = null, sfxBus = null, ambBus = null, voiceBus = null;
export const audio = { muted: false, voiceOn: true };
const bufCache = new Map();
let kaVoice = null;
const lastPlay = new Map();
export const files = { voice: {}, music: {}, sfx: {} }; // slot -> [{ u: url, v: volume }] in playing order

function indexFiles(ix, kind) { // server: { slot: [[url, volume]] } (older servers: ['chop.mp3', 'chop_2.wav'])
  const out = {};
  if (Array.isArray(ix)) {
    for (const f of ix) { const m = /^(.+?)(?:_(\d+))?\.(mp3|wav|ogg|m4a)$/i.exec(f); if (m) (out[m[1]] = out[m[1]] || []).push({ u: `audio/${kind}/${f}`, v: 1 }); }
  } else for (const [slot, l] of Object.entries(ix || {})) out[slot] = l.map(([u, v]) => ({ u, v: v == null ? 1 : v }));
  return out;
}
let noUser = false; // preview of the generated sound in Admin → ხმები

export function initAudio() {
  if (ctx) return;
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  comp = ctx.createDynamicsCompressor(); // glue: loud moments get squeezed instead of clipping
  comp.threshold.value = -20; comp.knee.value = 12; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.25;
  master = ctx.createGain(); master.gain.value = audio.muted ? 0 : 0.42;
  master.connect(comp); comp.connect(ctx.destination);
  sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(master);
  ambBus = ctx.createGain(); ambBus.gain.value = 0.8; ambBus.connect(master);
  voiceBus = ctx.createGain(); voiceBus.gain.value = 1.1; voiceBus.connect(master);
  fetch('audio/index.json').then(r => r.ok ? r.json() : {}).then(ix => {
    for (const k of ['voice', 'music', 'sfx']) files[k] = indexFiles(ix[k], k);
    if (onFiles) onFiles();
  }).catch(() => { });
  const pick = () => { kaVoice = speechSynthesis.getVoices().find(v => /^ka/i.test(v.lang)) || null; };
  if (window.speechSynthesis) { pick(); speechSynthesis.onvoiceschanged = pick; }
}
let onFiles = null;

function throttle(key, ms) {
  const now = performance.now();
  if (now - (lastPlay.get(key) || 0) < ms) return false;
  lastPlay.set(key, now); return true;
}
// crowd control: at most `max` copies of a sound in `win` ms; the more there are, the quieter each one
const recent = new Map();
function crowd(key, max, win = 300) {
  const now = performance.now(), l = (recent.get(key) || []).filter(t => now - t < win);
  if (l.length >= max) { recent.set(key, l); return 0; }
  l.push(now); recent.set(key, l);
  return 1 / Math.sqrt(l.length);
}
const rnd = (a, b) => a + Math.random() * (b - a);

// one output per sound: gain + stereo pan, into the effects bus
function out(vol = 1, pan = 0, bus = sfxBus) {
  const g = ctx.createGain(); g.gain.value = vol;
  if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); p.connect(bus); }
  else g.connect(bus);
  return g;
}
function tone(freq, dur, type = 'sine', vol = 0.3, slide = 0, o = null, delay = 0) {
  const t = ctx.currentTime + delay, osc = ctx.createOscillator(), g = ctx.createGain();
  osc.type = type; osc.frequency.setValueAtTime(freq, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  osc.connect(g); g.connect(o || out()); osc.start(t); osc.stop(t + dur + 0.02);
}
let noiseBuf = null;
function noiseSrc() {
  if (!noiseBuf) { noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loopStart = 0; s.loop = true; return s;
}
// filtered noise burst: type lowpass/highpass/bandpass, optional frequency sweep to f2
function noise(dur, vol = 0.3, freq = 1000, q = 1, o = null, { type = 'bandpass', f2 = 0, attack = 0.003, delay = 0 } = {}) {
  const t = ctx.currentTime + delay, s = noiseSrc(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  f.type = type; f.frequency.setValueAtTime(freq, t); if (f2) f.frequency.exponentialRampToValueAtTime(f2, t + dur); f.Q.value = q;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  s.connect(f); f.connect(g); g.connect(o || out()); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
}
// metal: a few inharmonic partials ringing out (swords, picks, anvils)
function metal(f, dur, vol, o, partials = [1, 2.76, 5.4, 8.93]) {
  partials.forEach((m, i) => tone(f * m * rnd(0.99, 1.01), dur / (1 + i * 0.6), 'sine', vol / (1 + i * 0.9), 0, o));
}
// resonant body: a short noise hit through a narrow band (wood, earth, flesh)
function knock(freq, dur, vol, o, q = 6, delay = 0) { noise(dur, vol, freq, q, o, { type: 'bandpass', delay }); tone(freq * 0.5, dur * 0.8, 'sine', vol * 0.6, -freq * 0.25, o, delay); }

// play one of the user's files if any exist for this sound; returns true if it did
function playUser(kind, name, vol = 1, pan = 0, bus) {
  const l = files[kind][name]; if (noUser || !l || !l.length) return false;
  const f = l[Math.floor(Math.random() * l.length)];
  playFile(f.u, out(vol * f.v, pan, bus), kind === 'sfx' ? rnd(0.96, 1.04) : 1);
  return true;
}
async function playFile(url, dest, rate = 1) {
  try {
    let b = bufCache.get(url);
    if (!b) { const r = await fetch(url); b = await ctx.decodeAudioData(await r.arrayBuffer()); bufCache.set(url, b); }
    const s = ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = rate; s.connect(dest); s.start();
    return s;
  } catch { return null; }
}

// sfx(name, {pan, vol}) — pan -1..1 and vol 0..1 come from where it happened on screen
const LIMIT = { hit: [4, 250], clash: [3, 300], arrow: [4, 250], death: [3, 400], chop: [2, 500], mine: [2, 500], farm: [2, 900], hammer: [2, 400], thud: [3, 300], twang: [3, 250], gallop: [1, 600], crackle: [2, 300], collapse: [2, 900], splash: [2, 400] };
export function sfx(name, opt = {}) {
  if (!ctx || audio.muted) return;
  const lim = LIMIT[name];
  let k = 1; if (lim) { k = crowd(name, lim[0], lim[1]); if (!k) return; }
  const vol = (opt.vol == null ? 1 : opt.vol) * k, pan = opt.pan || 0;
  if (vol < 0.03) return;
  if (playUser('sfx', name, vol, pan)) return;
  const o = out(vol, pan);
  switch (name) {
    // ---- interface
    case 'click': tone(rnd(1500, 1700), 0.035, 'triangle', 0.07, -400, o); noise(0.02, 0.05, 3000, 1, o); break;
    case 'ack': tone(560, 0.06, 'triangle', 0.1, 0, o); tone(760, 0.08, 'triangle', 0.08, 0, o, 0.055); break;
    case 'error': tone(220, 0.12, 'square', 0.05, -40, o); tone(180, 0.16, 'square', 0.05, -30, o, 0.09); break;
    case 'chat': tone(1320, 0.05, 'sine', 0.06, 0, o); tone(1760, 0.07, 'sine', 0.05, 0, o, 0.05); break;
    case 'coins': [0, 0.06, 0.13, 0.17, 0.24].forEach(d => setTimeout(() => ctx && metal(rnd(2600, 3800), 0.16, 0.05, out(vol, pan), [1, 2.4, 3.9]), d * 1000)); break;
    case 'chest': knock(160, 0.18, 0.4, o); noise(0.5, 0.06, 2400, 0.7, o, { f2: 5000, delay: 0.12 }); [0, 0.1, 0.2].forEach((d, i) => tone([784, 988, 1319][i], 0.5, 'sine', 0.07, 0, o, 0.15 + d)); break;
    // ---- economy (one swing = one sound, varied every time)
    case 'chop': { const f = rnd(240, 340); knock(f, 0.11, 0.5, o, 8); noise(0.03, 0.18, 2600, 1.5, o); if (Math.random() < 0.15) noise(0.5, 0.05, 1800, 0.6, o, { delay: 0.12, f2: 600 }); break; } // axe bites, sometimes a creak
    case 'mine': { const f = rnd(2300, 3200); noise(0.02, 0.3, 5000, 1, o, { type: 'highpass' }); metal(f, 0.12, 0.05, o, [1, 1.83, 2.9]); knock(rnd(140, 200), 0.08, 0.25, o); if (Math.random() < 0.3) noise(0.25, 0.06, 900, 0.8, o, { delay: 0.05 }); break; } // pick on stone + pebbles
    case 'farm': noise(rnd(0.22, 0.32), 0.12, rnd(1600, 2000), 1.2, o, { f2: rnd(3800, 5200), attack: 0.06 }); noise(0.18, 0.05, 900, 0.7, o, { delay: 0.1 }); break; // scythe swish + rustle
    case 'berry': noise(0.25, 0.07, 1400, 0.6, o, { attack: 0.03 }); tone(rnd(500, 700), 0.05, 'sine', 0.04, 0, o, 0.1); break;
    case 'hammer': { const f = rnd(380, 520); knock(f, 0.09, 0.45, o, 10); noise(0.015, 0.15, 4000, 1, o, { type: 'highpass' }); break; }
    case 'anvil': [0, 0.16].forEach(d => setTimeout(() => ctx && metal(1760 * rnd(0.98, 1.02), 0.7, 0.12, out(vol, pan)), d * 1000)); break;
    case 'place': knock(110, 0.2, 0.5, o, 3); noise(0.25, 0.1, 600, 0.6, o, { delay: 0.03 }); break;
    case 'built': [523, 659, 784].forEach((f, i) => { tone(f, 0.5, 'triangle', 0.09, 0, o, i * 0.11); tone(f * 2, 0.3, 'sine', 0.03, 0, o, i * 0.11); }); break;
    case 'trained': knock(140, 0.12, 0.35, o, 4); tone(392, 0.16, 'sawtooth', 0.04, 0, o, 0.08); tone(523, 0.32, 'sawtooth', 0.04, 0, o, 0.2); break;
    case 'research': [392, 494, 587, 784].forEach((f, i) => { tone(f, 0.4, 'triangle', 0.09, 0, o, i * 0.12); tone(f / 2, 0.4, 'sine', 0.04, 0, o, i * 0.12); }); break;
    // ---- combat
    case 'clash': { const f = rnd(900, 1500); noise(0.025, 0.25, 6000, 1, o, { type: 'highpass' }); metal(f, rnd(0.18, 0.3), 0.07, o); break; } // blade on blade
    case 'hit': { knock(rnd(140, 220), 0.08, 0.4, o, 2.5); noise(0.05, 0.12, 2200, 1, o); break; } // blow lands
    case 'thud': knock(rnd(90, 130), 0.18, 0.45, o, 3); noise(0.3, 0.08, 500, 0.7, o, { delay: 0.04 }); break; // blow on a building
    case 'twang': tone(rnd(170, 210), 0.12, 'triangle', 0.08, -30, o); noise(0.02, 0.08, 3000, 3, o); break; // bowstring
    case 'arrow': noise(0.2, 0.07, 3200, 2, o, { f2: 1100, attack: 0.04 }); break; // whoosh
    case 'death': { const f = rnd(140, 200); const g = out(vol * 0.9, pan); const t = ctx.currentTime, s = ctx.createOscillator(), bp = ctx.createBiquadFilter(), gg = ctx.createGain();
      s.type = 'sawtooth'; s.frequency.setValueAtTime(f, t); s.frequency.exponentialRampToValueAtTime(f * 0.55, t + 0.35); bp.type = 'bandpass'; bp.frequency.value = rnd(550, 800); bp.Q.value = 4;
      gg.gain.setValueAtTime(0.0001, t); gg.gain.linearRampToValueAtTime(0.09, t + 0.03); gg.gain.exponentialRampToValueAtTime(0.001, t + 0.38); s.connect(bp); bp.connect(gg); gg.connect(g); s.start(t); s.stop(t + 0.4);
      knock(90, 0.2, 0.25, o, 2); break; } // grunt + fall
    case 'collapse': noise(1.3, 0.45, 200, 0.6, o, { type: 'lowpass', attack: 0.02 }); tone(55, 1.1, 'sine', 0.3, -20, o); for (let i = 0; i < 7; i++) { const d = rnd(0.1, 1.1); knock(rnd(150, 500), 0.08, 0.2, o, 5, d); noise(0.04, 0.12, rnd(1500, 4000), 2, o, { delay: d }); } break;
    case 'gallop': [0, 0.09, 0.18].forEach(d => knock(rnd(150, 210), 0.06, 0.18, o, 5, d)); break;
    case 'crackle': for (let i = 0; i < 4; i++) noise(0.015, 0.12, rnd(2500, 6000), 2, o, { delay: rnd(0, 0.3) }); noise(0.4, 0.04, 400, 0.5, o); break;
    case 'splash': noise(0.35, 0.12, 1200, 0.8, o, { f2: 400, attack: 0.01 }); break;
    case 'alarm': for (let i = 0; i < 3; i++) { tone(440, 0.22, 'triangle', 0.12, -20, o, i * 0.32); tone(330, 0.22, 'triangle', 0.1, -10, o, i * 0.32 + 0.16); } break; // church-bell style alarm
    case 'horse': if (throttle('horse', 1500)) neigh(o); break;
    case 'bell': bell(392, 0, o); bell(392, 1.1, o); break;
    case 'heal': if (throttle('heal', 700)) [1320, 1760, 2093].forEach((f, i) => tone(f, 0.35, 'sine', 0.04, 0, o, i * 0.07)); break;
    case 'surrender': [392, 349, 311, 262].forEach((f, i) => tone(f, 0.6, 'sawtooth', 0.05, -8, o, i * 0.38)); break;
    case 'victory': [523, 659, 784, 1047].forEach((f, i) => { tone(f, 0.6, 'triangle', 0.1, 0, o, i * 0.14); tone(f / 2, 0.6, 'sine', 0.05, 0, o, i * 0.14); }); break;
    case 'horn': if (throttle('horn', 4000)) [0, 0.9].forEach((d, i) => { const t = ctx.currentTime + d, s1 = ctx.createOscillator(), s2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      s1.type = 'sawtooth'; s2.type = 'sawtooth'; s1.frequency.setValueAtTime(i ? 110 : 98, t); s1.frequency.linearRampToValueAtTime(i ? 116 : 104, t + 0.25); s2.frequency.value = (i ? 110 : 98) * 1.5;
      f.type = 'lowpass'; f.frequency.setValueAtTime(300, t); f.frequency.linearRampToValueAtTime(1100, t + 0.3); f.frequency.linearRampToValueAtTime(500, t + 1.2);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.22, t + 0.15); g.gain.setValueAtTime(0.22, t + 0.9); g.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
      s1.connect(f); s2.connect(f); f.connect(g); g.connect(o); s1.start(t); s2.start(t); s1.stop(t + 1.5); s2.stop(t + 1.5); }); break;
  }
}

function bell(freq, delay, o) {
  const t0 = ctx.currentTime + delay;
  [[1, 0.2], [2.0, 0.1], [2.4, 0.08], [3.0, 0.06], [4.2, 0.04], [5.4, 0.03]].forEach(([m, v]) => {
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.frequency.value = freq * m; g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(v, t0 + 0.005); g.gain.exponentialRampToValueAtTime(0.0005, t0 + 2.6 / m + 0.4);
    osc.connect(g); g.connect(o); osc.start(t0); osc.stop(t0 + 3);
  });
}
function neigh(o) {
  const t = ctx.currentTime, osc = ctx.createOscillator(), lfo = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
  osc.type = 'sawtooth'; osc.frequency.setValueAtTime(rnd(650, 760), t); osc.frequency.linearRampToValueAtTime(rnd(1000, 1200), t + 0.15); osc.frequency.exponentialRampToValueAtTime(350, t + 0.8);
  lfo.frequency.value = rnd(18, 26); lg.gain.value = 90; lfo.connect(lg); lg.connect(osc.frequency);
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1200; f.Q.value = 1.5;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.1, t + 0.05); g.gain.exponentialRampToValueAtTime(0.001, t + 0.85);
  osc.connect(f); f.connect(g); g.connect(o); osc.start(t); lfo.start(t); osc.stop(t + 0.9); lfo.stop(t + 0.9);
}

// battle roar: one steady layer that grows with the number of fighters on screen (instead of 50 separate clangs)
let roar = null;
export function battleLayer(n) {
  if (!ctx || audio.muted) return;
  const want = Math.min(0.22, n * 0.012);
  if (!roar) { if (want < 0.01) return; const s = noiseSrc(), f = ctx.createBiquadFilter(), f2 = ctx.createBiquadFilter(), g = ctx.createGain(); f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 0.5; f2.type = 'lowpass'; f2.frequency.value = 1800; g.gain.value = 0; s.connect(f); f.connect(f2); f2.connect(g); g.connect(ambBus); s.start(); roar = g; }
  roar.gain.setTargetAtTime(want, ctx.currentTime, 0.8);
}

// ambience: sea waves when coast is on screen, birds over forests, a river's murmur
let nextBird = 0, nextWave = 0, river = null;
export function ambient(sea, forest, water = 0) {
  if (!ctx || audio.muted) return;
  const now = ctx.currentTime;
  if (sea > 0.05 && now > nextWave) {
    nextWave = now + 5 + Math.random() * 3;
    const len = 3.5, b = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) { const x = i / d.length; d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * x) ** 2; }
    const s = ctx.createBufferSource(); s.buffer = b;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700;
    const g = ctx.createGain(); g.gain.value = 0.25 * Math.min(1, sea * 2);
    s.connect(f); f.connect(g); g.connect(ambBus); s.start();
  }
  if (forest > 0.08 && now > nextBird) {
    nextBird = now + 3 + Math.random() * 7;
    const base = 2600 + Math.random() * 1600, n = 2 + (Math.random() * 4 | 0), o = out(0.8, rnd(-0.7, 0.7), ambBus);
    for (let k = 0; k < n; k++) tone(base * (1 + (k % 2) * 0.12), 0.07, 'sine', 0.03, k % 2 ? -500 : 600, o, k * 0.11);
  }
  if (!river && water > 0.05) { const s = noiseSrc(), f = ctx.createBiquadFilter(), g = ctx.createGain(); f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 0.4; g.gain.value = 0; s.connect(f); f.connect(g); g.connect(ambBus); s.start(); river = g; }
  if (river) river.gain.setTargetAtTime(Math.min(0.06, water * 0.25), now, 1.5);
}

// weather loops: rain hiss with drips, wind gusts (also soft under snow). Cross-faded when the sky changes.
const wxLoops = {};
function loopNoise(kind) {
  const len = 4, b = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate), d = b.getChannelData(0);
  let br = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === 'rain') d[i] = w * 0.55 + (Math.random() < 0.0009 ? (Math.random() * 2 - 1) * 2.5 : 0); // hiss + drips
    else { br = (br + 0.02 * w) / 1.02; d[i] = br * 6; } // brown noise for wind
  }
  const src = ctx.createBufferSource(); src.buffer = b; src.loop = true;
  const f = ctx.createBiquadFilter();
  if (kind === 'rain') { f.type = 'bandpass'; f.frequency.value = 2600; f.Q.value = 0.35; }
  else { f.type = 'lowpass'; f.frequency.value = 500; f.Q.value = 2; }
  const g = ctx.createGain(); g.gain.value = 0;
  src.connect(f); f.connect(g); g.connect(ambBus); src.start();
  if (kind === 'wind') { // slow gusts: wobble the filter and the level
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.13; lg.gain.value = 260; lfo.connect(lg); lg.connect(f.frequency); lfo.start();
  }
  return { g };
}
export function weatherSound(k) {
  if (!ctx) return;
  const want = { rain: k === 'rain' ? 0.32 : 0, wind: k === 'wind' ? 0.5 : k === 'snow' ? 0.16 : 0 };
  for (const kind of ['rain', 'wind']) {
    if (!wxLoops[kind]) { if (!want[kind]) continue; wxLoops[kind] = loopNoise(kind); }
    wxLoops[kind].g.gain.setTargetAtTime(want[kind], ctx.currentTime, 2.5);
  }
}
export function thunder() {
  if (!ctx || audio.muted) return;
  if (playUser('sfx', 'thunder', 1, 0)) return;
  setTimeout(() => { noise(2.4, 0.5, 90, 0.6); noise(1.2, 0.25, 220, 0.8); tone(45, 1.8, 'sine', 0.25, -15); }, 400 + Math.random() * 900);
}


// voice lines: your recordings (audio/voice/<key>.mp3, <key>_2.mp3 ...) first, else the browser's Georgian voice
export function voice(key) {
  if (!ctx || audio.muted || !audio.voiceOn) return;
  if (!throttle('voice', 900)) return;
  if (playUser('voice', key, 1, 0, voiceBus)) return;
  const lines = KA.voice[key];
  if (kaVoice && lines && window.speechSynthesis) {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(lines[Math.floor(Math.random() * lines.length)]);
    u.voice = kaVoice; u.lang = kaVoice.lang; u.rate = 1.1; u.volume = 0.8;
    speechSynthesis.speak(u);
  }
}

// ---------------- background music ----------------
// Procedural music in the spirit of Georgian three-part polyphony: a sustained bass drone,
// a middle melody and a top voice moving in parallel fourths/fifths, with panduri plucks.
let musicGain = null, musicTimer = null, nextAt = 0, mOut = null, mood = 'peace', moodSet = 'peace';
const live = []; // gains of scheduled phrases, so a mood change can fade them mOut
export const music = { on: false };
// regional styles. scale = semitone steps, beat in seconds, meter = beats per bar
const STYLES = {
  megrelian: { root: 146.83, scale: [0, 2, 3, 5, 7, 9, 10], beat: [0.62, 0.72], meter: 6, bars: 6, walk: [-2, -1, -1, 0, 1, 1, 2], top: 2, inst: ['panduri', 'choir'], drone: 'move' },
  gurian: { root: 164.81, scale: [0, 2, 4, 5, 7, 9, 10], beat: [0.42, 0.5], meter: 4, bars: 8, walk: [-3, -1, 0, 1, 2, 3, -2], top: 4, inst: ['chonguri', 'choir', 'yodel'], drone: 'walk' },
  svan: { root: 110, scale: [0, 2, 3, 5, 7, 8, 10], beat: [0.95, 1.1], meter: 3, bars: 6, walk: [-1, -1, 0, 1, 1], top: 1, inst: ['choir', 'clash'], drone: 'pedal' },
  kakhetian: { root: 130.81, scale: [0, 2, 3, 5, 7, 9, 10], beat: [0.85, 1.0], meter: 4, bars: 6, walk: [-1, 0, 1, 1, -1, 2], top: 3, inst: ['salamuri', 'choir', 'panduri'], drone: 'pedal' },
  battle: { root: 146.83, scale: [0, 1, 3, 5, 7, 8, 10], beat: [0.34, 0.38], meter: 6, bars: 8, walk: [-2, -1, 0, 1, 2, 1], top: 3, inst: ['doli', 'choir', 'chonguri'], drone: 'move' },
};
const ORDER = ['megrelian', 'gurian', 'kakhetian', 'svan'];
let styleIx = 0;
const fqOf = (st) => (deg, oct = 0) => { const sc = st.scale, n = sc.length, o = Math.floor(deg / n); return st.root * Math.pow(2, o + oct + sc[((deg % n) + n) % n] / 12); };

function choir(f, t, dur, vol, bright = 1) {
  const o = ctx.createOscillator(), lfo = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
  o.type = 'sawtooth'; o.frequency.value = f;
  lfo.frequency.value = 4.6 + Math.random(); lg.gain.value = f * 0.006; lfo.connect(lg); lg.connect(o.frequency);
  const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 700 * bright; f1.Q.value = 5;
  const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 1150 * bright; f2.Q.value = 6;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + Math.min(0.3, dur * 0.3));
  g.gain.setValueAtTime(vol, t + dur * 0.8); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.25);
  o.connect(f1); o.connect(f2); f1.connect(lp); f2.connect(lp); lp.connect(g); g.connect(mOut);
  o.start(t); lfo.start(t); o.stop(t + dur + 0.3); lfo.stop(t + dur + 0.3);
}
function pluck(f, t, vol, decay = 0.9, bright = 3200) { // panduri / chonguri string
  const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
  o.type = 'triangle'; o.frequency.value = f; o2.type = 'sawtooth'; o2.frequency.value = f * 1.003;
  const g2 = ctx.createGain(); g2.gain.value = 0.25;
  lp.type = 'lowpass'; lp.frequency.setValueAtTime(bright, t); lp.frequency.exponentialRampToValueAtTime(500, t + decay * 0.6);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0005, t + decay);
  o.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(g); g.connect(mOut);
  o.start(t); o2.start(t); o.stop(t + decay + 0.05); o2.stop(t + decay + 0.05);
}
function salamuri(f, t, dur, vol) { // shepherd's flute: soft tone + breath + late vibrato
  const o = ctx.createOscillator(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
  o.type = 'sine'; o.frequency.value = f * 2; lfo.frequency.value = 5.2; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(f * 0.012, t + dur * 0.6);
  lfo.connect(lg); lg.connect(o.frequency);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.08); g.gain.setValueAtTime(vol * 0.9, t + dur * 0.85); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.1);
  o.connect(g); g.connect(mOut); o.start(t); lfo.start(t); o.stop(t + dur + 0.15); lfo.stop(t + dur + 0.15);
  const n = ctx.createBufferSource(), b = ctx.createBuffer(1, ctx.sampleRate * 0.25, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 4; bp.Q.value = 2; const ng = ctx.createGain(); ng.gain.value = vol * 0.35;
  n.buffer = b; n.connect(bp); bp.connect(ng); ng.connect(mOut); n.start(t);
}
function doli(t, vol, low = true) { // drum: pitch-dropping skin + slap
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(low ? 120 : 210, t); o.frequency.exponentialRampToValueAtTime(low ? 48 : 90, t + 0.18);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0005, t + (low ? 0.35 : 0.15));
  o.connect(g); g.connect(mOut); o.start(t); o.stop(t + 0.4);
  const n = ctx.createBufferSource(), b = ctx.createBuffer(1, ctx.sampleRate * 0.06, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = low ? 900 : 1800; const ng = ctx.createGain(); ng.gain.value = vol * (low ? 0.3 : 0.55);
  n.buffer = b; n.connect(hp); hp.connect(ng); ng.connect(mOut); n.start(t);
}

// 2.3: the music is the 16-bit engine in music16.js (the old procedural phrase below is kept only as a fallback)
const M16 = { peaceIx: Math.floor(Math.random() * 4), part: -1, track: '', started: false };
function phrase(t0) {
  const pg = ctx.createGain(); pg.gain.value = 1; pg.connect(musicGain); mOut = pg; live.push({ g: pg, end: 0 });
  try { const len = section16(ctx, musicGain, pg, t0, mood, M16); live[live.length - 1].end = t0 + len + 3; return len; }
  catch (e) { console.warn('music16', e); live.pop(); return phraseOld(t0); }
}
// one phrase: melody (top voice), middle voice in 4ths/5ths with tense 2nds, bass (bani) drone, plus instruments
function phraseOld(t0) {
  const name = mood === 'battle' || mood === 'boss' ? 'battle' : ORDER[styleIx], st = STYLES[name], fq = fqOf(st);
  if (mood === 'peace' && Math.random() < 0.34) styleIx = (styleIx + 1) % ORDER.length; // rotate regions every few phrases
  const pg = ctx.createGain(); pg.gain.value = 1; pg.connect(musicGain); mOut = pg; live.push({ g: pg, end: 0 });
  const beat = st.beat[0] + Math.random() * (st.beat[1] - st.beat[0]), beats = st.bars * st.meter;
  const mel = []; let d = st.top, b = 0;
  while (b < beats - st.meter) {
    const len = name === 'gurian' || name === 'battle' ? (Math.random() < 0.25 ? 2 : 1) : (Math.random() < 0.4 ? 2 : 1);
    mel.push([b, len, d]); b += len;
    d += st.walk[Math.random() * st.walk.length | 0]; d = Math.max(-1, Math.min(8, d));
    if (b > beats - st.meter * 2 && d > 3) d--;
  }
  mel.push([beats - st.meter, st.meter, 0]);
  const has = (k) => st.inst.includes(k);
  // voices
  for (const [s, len, deg] of mel) {
    const t = t0 + s * beat, dur = len * beat;
    if (has('salamuri') && Math.random() < 0.7) salamuri(fq(deg, 1), t, dur, 0.045);
    choir(fq(deg), t, dur, name === 'svan' ? 0.04 : 0.05, name === 'svan' ? 0.85 : 1);
    const clash = has('clash') && Math.random() < 0.35;
    const up = s === beats - st.meter ? 4 : clash ? 1 : (Math.random() < 0.15 ? 1 : (deg % 2 ? 3 : 4));
    choir(fq(deg + up), t, dur, 0.032);
    if (has('yodel') && len === 1 && Math.random() < 0.35) { choir(fq(deg + 7), t, dur * 0.5, 0.028, 1.3); choir(fq(deg + 5), t + dur * 0.5, dur * 0.5, 0.028, 1.3); } // krimanchuli-like leaps
  }
  // bass
  const half = Math.floor(beats / 2);
  const drone = st.drone === 'pedal' ? [[0, beats, 0]] : st.drone === 'walk' ? mel.filter((m, i) => i % 3 === 0).map(([s2, , dg]) => [s2, 3, Math.min(0, dg - 4)]) : [[0, half, 0], [half, Math.floor(beats / 4), -1], [half + Math.floor(beats / 4), beats - half - Math.floor(beats / 4), 0]];
  for (const [s2, len, deg] of drone) choir(fq(deg, -1), t0 + s2 * beat, len * beat, 0.045, 0.8);
  // strings
  if (has('panduri') || has('chonguri')) {
    const ch = has('chonguri');
    for (let k = 0; k < beats; k++) {
      const t = t0 + k * beat, root = drone.length > 1 && st.drone === 'move' && k >= half && k < half + beats / 4 ? -1 : 0;
      pluck(fq(root, 0), t, 0.055, ch ? 0.7 : 0.9);
      if (k % st.meter !== 0) pluck(fq(root + (k % 2 ? 4 : 2), 1), t + beat * 0.5, 0.032, 0.6);
      if (ch && k % 2 === 0) pluck(fq(7, 1), t + beat * 0.25, 0.02, 0.4, 4500); // chonguri's high drone string
    }
  }
  // drums: battle = Khorumi-style war dance, peace styles get a light pulse sometimes
  if (has('doli') || (name === 'gurian' && Math.random() < 0.6) || (name === 'megrelian' && Math.random() < 0.4)) {
    const loud = name === 'battle' ? 0.32 : 0.14;
    for (let k = 0; k < beats; k++) { const t = t0 + k * beat, pos = k % st.meter; if (pos === 0) doli(t, loud, true); else if (pos === 3 && st.meter === 6) doli(t, loud * 0.8, true); else if (name === 'battle' || pos % 2) doli(t, loud * 0.45, false); }
  }
  const len = beats * beat + beat * (name === 'battle' ? 0.5 : 2 + Math.random() * 3);
  live[live.length - 1].end = t0 + len + 1;
  return len;
}

// peace / battle: when it changes, fade the playing phrase and start the new mood within ~1.5 s
export function setMood(m) {
  moodSet = m;
  if (!ctx || !musicGain || m === mood) return;
  mood = m;
  if (userTrack(m)) return;
  const now = ctx.currentTime;
  for (const l of live) l.g.gain.setTargetAtTime(0, now, 0.5);
  nextAt = now + 1.4;
}

export function setMusic(on) {
  music.on = on;
  if (!ctx) return;
  if (!musicGain) { musicGain = ctx.createGain(); musicGain.gain.value = 0.55; musicGain.connect(master); }
  if (on && !musicTimer) {
    nextAt = ctx.currentTime + 0.5; mood = moodSet; styleIx = Math.random() * ORDER.length | 0;
    if (userTrack(mood)) { /* a recorded track is playing */ }
    musicTimer = setInterval(() => {
      if (audio.muted || !music.on) return;
      if (track) return; // recorded music is playing
      for (let i = live.length - 1; i >= 0; i--) if (live[i].end && live[i].end < ctx.currentTime) { live[i].g.disconnect(); live.splice(i, 1); }
      if (ctx.currentTime > nextAt - 2) nextAt += phrase(Math.max(nextAt, ctx.currentTime + 0.1));
    }, 400);
    musicGain.gain.setTargetAtTime(0.55, ctx.currentTime, 0.5);
  } else if (!on && musicTimer) {
    clearInterval(musicTimer); musicTimer = null; stopTrack();
    musicGain.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
    setTimeout(() => { if (!music.on && musicGain) { musicGain.disconnect(); musicGain = null; live.length = 0; } }, 1500);
  }
}
export function setMuted(m) { audio.muted = m; if (master) master.gain.setTargetAtTime(m ? 0 : 0.42, ctx.currentTime, 0.05); }

// ---- recorded music: audio/music/<mood>.mp3, <mood>_2.mp3 ... (moods: peace, battle, boss, menu). Loops through the files of the mood.
let track = null, trackMood = ''; const trackIdx = {};
function stopTrack(fade = 1.2) { if (!track) return; const t = track; track = null; trackMood = ''; try { t.g.gain.setTargetAtTime(0, ctx.currentTime, fade / 3); t.s.stop(ctx.currentTime + fade + 0.1); } catch { } }
function userTrack(m) {
  const l = files.music[m];
  if (!l || !l.length || !musicGain) { if (track) { stopTrack(); for (const x of live) x.g.gain.setTargetAtTime(0, ctx.currentTime, 0.3); nextAt = ctx.currentTime + 1.4; } return false; }
  if (track && trackMood === m) return true;
  stopTrack();
  for (const x of live) x.g.gain.setTargetAtTime(0, ctx.currentTime, 0.5); // fade mOut the generated phrase
  trackMood = m;
  const f = l[(trackIdx[m] = ((trackIdx[m] ?? -1) + 1) % l.length)]; // the mood's tracks in the admin's order, round and round
  const url = f.u, g = ctx.createGain(); g.gain.value = 0; g.connect(musicGain);
  const me = { g, s: null }; track = me;
  playFile(url, g).then(s => {
    if (!s || track !== me) { if (s) s.stop(); return; }
    me.s = s; g.gain.setTargetAtTime(f.v, ctx.currentTime, 0.8);
    s.onended = () => { if (track === me) { track = null; trackMood = ''; if (music.on) userTrack(m); } }; // next file of the same mood
  });
  return true;
}
onFiles = () => { if (music.on && musicGain) userTrack(mood); };

// ---- Admin → ხმები: listen before choosing
let preview = null;
export function previewStop() { if (preview) { try { preview.stop(); } catch { } preview = null; } if (window.speechSynthesis) speechSynthesis.cancel(); }
export async function previewFile(url, vol = 1) {
  initAudio(); previewStop(); if (ctx.state === 'suspended') await ctx.resume();
  const g = ctx.createGain(); g.gain.value = vol; g.connect(comp);
  preview = await playFile(url, g);
}
export function previewGenerated(kind, slot) {
  initAudio(); previewStop(); noUser = true; lastPlay.delete('voice');
  try { if (kind === 'sfx') { const m = audio.muted; audio.muted = false; sfx(slot); audio.muted = m; } else if (kind === 'voice') { const m = audio.muted, v = audio.voiceOn; audio.muted = false; audio.voiceOn = true; voice(slot); audio.muted = m; audio.voiceOn = v; } }
  finally { noUser = false; }
}
