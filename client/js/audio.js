// Sound: synthesized effects + Georgian voice lines.
// Voice priority: 1) recorded files listed in /sounds/voice/manifest.json
//                 2) browser Georgian speech voice (e.g. Edge "Giorgi"/"Eka")
//                 3) silent
import { KA } from './ka.js';

let ctx = null, master = null;
export const audio = { muted: false, voiceOn: true };
let manifest = {};
const bufCache = new Map();
let kaVoice = null;
const lastPlay = new Map();

export function initAudio() {
  if (ctx) return;
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.gain.value = audio.muted ? 0 : 0.35; master.connect(ctx.destination);
  fetch('sounds/voice/manifest.json').then(r => r.ok ? r.json() : {}).then(m => { manifest = m || {}; }).catch(() => { });
  const pick = () => { kaVoice = speechSynthesis.getVoices().find(v => /^ka/i.test(v.lang)) || null; };
  if (window.speechSynthesis) { pick(); speechSynthesis.onvoiceschanged = pick; }
}

function throttle(key, ms) {
  const now = performance.now();
  if (now - (lastPlay.get(key) || 0) < ms) return false;
  lastPlay.set(key, now); return true;
}

function tone(freq, dur, type = 'sine', vol = 0.3, slide = 0) {
  const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur);
}
function noise(dur, vol = 0.3, freq = 1000, q = 1) {
  const t = ctx.currentTime, len = Math.floor(ctx.sampleRate * dur);
  const b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const s = ctx.createBufferSource(); s.buffer = b;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.value = vol;
  s.connect(f); f.connect(g); g.connect(master); s.start(t);
}

export function sfx(name) {
  if (!ctx || audio.muted) return;
  switch (name) {
    case 'click': tone(880, 0.05, 'square', 0.08); break;
    case 'ack': tone(520, 0.07, 'triangle', 0.15); setTimeout(() => tone(700, 0.08, 'triangle', 0.12), 60); break;
    case 'hit': if (throttle('hit', 90)) { noise(0.08, 0.25, 3000, 3); tone(1400, 0.06, 'square', 0.04, -600); } break;
    case 'arrow': if (throttle('arrow', 70)) noise(0.12, 0.12, 5000, 2); break;
    case 'death': if (throttle('death', 120)) { tone(180, 0.25, 'sawtooth', 0.08, -120); noise(0.15, 0.15, 400); } break;
    case 'collapse': noise(0.9, 0.4, 250, 0.7); tone(70, 0.8, 'sine', 0.3, -30); break;
    case 'built': [523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 0.25, 'triangle', 0.15), i * 110)); break;
    case 'trained': tone(392, 0.15, 'sawtooth', 0.08); setTimeout(() => tone(523, 0.3, 'sawtooth', 0.08), 140); break;
    case 'alarm': for (let i = 0; i < 4; i++) setTimeout(() => { tone(110, 0.2, 'sine', 0.4, -40); noise(0.1, 0.2, 150); }, i * 220); break;
    case 'error': tone(200, 0.15, 'square', 0.08); break;
    case 'chat': tone(1200, 0.06, 'sine', 0.08); break;
    // building / economy
    case 'place': noise(0.18, 0.35, 180, 0.8); tone(90, 0.15, 'sine', 0.25, -30); break;
    case 'chop': if (throttle('chop', 620)) { knock(520 + Math.random() * 80, 0.12); } break;
    case 'mine': if (throttle('mine', 760)) { tone(2200 + Math.random() * 400, 0.09, 'square', 0.035, -900); noise(0.05, 0.12, 4000, 4); } break;
    case 'farm': if (throttle('farm', 1300)) noise(0.35, 0.07, 2400, 0.6); break;
    case 'hammer': if (throttle('hammer', 480)) { knock(330, 0.1); setTimeout(() => tone(1500, 0.04, 'square', 0.03), 10); } break;
    case 'anvil': [0, 160].forEach(d => setTimeout(() => { tone(1760, 0.5, 'sine', 0.12); tone(2640, 0.35, 'sine', 0.06); tone(4410, 0.2, 'sine', 0.03); }, d)); break;
    // combat
    case 'clash': if (throttle('clash', 260)) { tone(2600 + Math.random() * 900, 0.12, 'square', 0.04, -1200); noise(0.06, 0.2, 5000, 5); } break;
    case 'horse': if (throttle('horse', 1500)) neigh(); break;
    // church
    case 'bell': bell(392, 0); bell(392, 1.1); break;
    case 'heal': if (throttle('heal', 700)) [1320, 1760, 2093].forEach((f, i) => setTimeout(() => tone(f, 0.3, 'sine', 0.05), i * 70)); break;
    case 'research': [392, 494, 587, 784].forEach((f, i) => setTimeout(() => { tone(f, 0.35, 'triangle', 0.12); tone(f / 2, 0.35, 'sine', 0.06); }, i * 120)); break;
    case 'horn': if (throttle('horn', 4000)) { // war horn: two low brassy blasts
      [0, 0.9].forEach((d, i) => setTimeout(() => { if (!ctx) return; const t = ctx.currentTime, o = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        o.type = 'sawtooth'; o2.type = 'sawtooth'; o.frequency.setValueAtTime(i ? 110 : 98, t); o.frequency.linearRampToValueAtTime(i ? 116 : 104, t + 0.25); o2.frequency.value = (i ? 110 : 98) * 1.5;
        f.type = 'lowpass'; f.frequency.setValueAtTime(300, t); f.frequency.linearRampToValueAtTime(1100, t + 0.3); f.frequency.linearRampToValueAtTime(500, t + 1.2);
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.22, t + 0.15); g.gain.setValueAtTime(0.22, t + 0.9); g.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
        o.connect(f); o2.connect(f); f.connect(g); g.connect(master); o.start(t); o2.start(t); o.stop(t + 1.5); o2.stop(t + 1.5); }, d * 1000)); } break;
    case 'surrender': [392, 349, 311, 262].forEach((f, i) => setTimeout(() => tone(f, 0.55, 'sawtooth', 0.07, -8), i * 380)); break;
  }
}

function knock(freq, dur) { tone(freq, dur, 'triangle', 0.18, -freq * 0.6); noise(0.05, 0.18, freq * 2, 2); }
function bell(freq, delay) {
  setTimeout(() => {
    if (!ctx) return;
    [[1, 0.2], [2.0, 0.1], [2.4, 0.08], [3.0, 0.06], [4.2, 0.04], [5.4, 0.03]].forEach(([m, v]) => {
      const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = freq * m; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0005, t + 2.6 / m + 0.4);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + 3);
    });
  }, delay * 1000);
}
function neigh() {
  const t = ctx.currentTime, o = ctx.createOscillator(), lfo = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
  o.type = 'sawtooth'; o.frequency.setValueAtTime(700, t); o.frequency.linearRampToValueAtTime(1100, t + 0.15); o.frequency.exponentialRampToValueAtTime(350, t + 0.8);
  lfo.frequency.value = 22; lg.gain.value = 90; lfo.connect(lg); lg.connect(o.frequency);
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1200; f.Q.value = 1.5;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.12, t + 0.05); g.gain.exponentialRampToValueAtTime(0.001, t + 0.85);
  o.connect(f); f.connect(g); g.connect(master); o.start(t); lfo.start(t); o.stop(t + 0.9); lfo.stop(t + 0.9);
}

// ambience: sea waves when coast is on screen, birds over forests
let nextBird = 0, nextWave = 0;
export function ambient(sea, forest) {
  if (!ctx || audio.muted) return;
  const now = ctx.currentTime;
  if (sea > 0.05 && now > nextWave) {
    nextWave = now + 5 + Math.random() * 3;
    const len = 3.5, b = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) { const x = i / d.length; d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * x) ** 2; }
    const s = ctx.createBufferSource(); s.buffer = b;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700;
    const g = ctx.createGain(); g.gain.value = 0.25 * Math.min(1, sea * 2);
    s.connect(f); f.connect(g); g.connect(master); s.start();
  }
  if (forest > 0.08 && now > nextBird) {
    nextBird = now + 3 + Math.random() * 7;
    const base = 2600 + Math.random() * 1600, n = 2 + (Math.random() * 4 | 0);
    for (let k = 0; k < n; k++) setTimeout(() => tone(base * (1 + (k % 2) * 0.12), 0.07, 'sine', 0.035, k % 2 ? -500 : 600), k * 110);
  }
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
  src.connect(f); f.connect(g); g.connect(master); src.start();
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
  setTimeout(() => { noise(2.4, 0.5, 90, 0.6); noise(1.2, 0.25, 220, 0.8); tone(45, 1.8, 'sine', 0.25, -15); }, 400 + Math.random() * 900);
}

// key: one of KA.voice keys
export function voice(key) {
  if (!ctx || audio.muted || !audio.voiceOn) return;
  if (!throttle('voice', 900)) return;
  const files = manifest[key];
  if (files && files.length) { playFile('sounds/voice/' + files[Math.floor(Math.random() * files.length)]); return; }
  const lines = KA.voice[key];
  if (kaVoice && lines && window.speechSynthesis) {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(lines[Math.floor(Math.random() * lines.length)]);
    u.voice = kaVoice; u.lang = kaVoice.lang; u.rate = 1.1; u.volume = 0.8;
    speechSynthesis.speak(u);
  }
}

async function playFile(url) {
  try {
    let b = bufCache.get(url);
    if (!b) { const r = await fetch(url); b = await ctx.decodeAudioData(await r.arrayBuffer()); bufCache.set(url, b); }
    const s = ctx.createBufferSource(); s.buffer = b; s.connect(master); s.start();
  } catch { }
}

// ---------------- background music ----------------
// Procedural music in the spirit of Georgian three-part polyphony: a sustained bass drone,
// a middle melody and a top voice moving in parallel fourths/fifths, with panduri plucks.
let musicGain = null, musicTimer = null, nextAt = 0, out = null, mood = 'peace', moodSet = 'peace';
const live = []; // gains of scheduled phrases, so a mood change can fade them out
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
  o.connect(f1); o.connect(f2); f1.connect(lp); f2.connect(lp); lp.connect(g); g.connect(out);
  o.start(t); lfo.start(t); o.stop(t + dur + 0.3); lfo.stop(t + dur + 0.3);
}
function pluck(f, t, vol, decay = 0.9, bright = 3200) { // panduri / chonguri string
  const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
  o.type = 'triangle'; o.frequency.value = f; o2.type = 'sawtooth'; o2.frequency.value = f * 1.003;
  const g2 = ctx.createGain(); g2.gain.value = 0.25;
  lp.type = 'lowpass'; lp.frequency.setValueAtTime(bright, t); lp.frequency.exponentialRampToValueAtTime(500, t + decay * 0.6);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0005, t + decay);
  o.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(g); g.connect(out);
  o.start(t); o2.start(t); o.stop(t + decay + 0.05); o2.stop(t + decay + 0.05);
}
function salamuri(f, t, dur, vol) { // shepherd's flute: soft tone + breath + late vibrato
  const o = ctx.createOscillator(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
  o.type = 'sine'; o.frequency.value = f * 2; lfo.frequency.value = 5.2; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(f * 0.012, t + dur * 0.6);
  lfo.connect(lg); lg.connect(o.frequency);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.08); g.gain.setValueAtTime(vol * 0.9, t + dur * 0.85); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.1);
  o.connect(g); g.connect(out); o.start(t); lfo.start(t); o.stop(t + dur + 0.15); lfo.stop(t + dur + 0.15);
  const n = ctx.createBufferSource(), b = ctx.createBuffer(1, ctx.sampleRate * 0.25, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 4; bp.Q.value = 2; const ng = ctx.createGain(); ng.gain.value = vol * 0.35;
  n.buffer = b; n.connect(bp); bp.connect(ng); ng.connect(out); n.start(t);
}
function doli(t, vol, low = true) { // drum: pitch-dropping skin + slap
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(low ? 120 : 210, t); o.frequency.exponentialRampToValueAtTime(low ? 48 : 90, t + 0.18);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0005, t + (low ? 0.35 : 0.15));
  o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.4);
  const n = ctx.createBufferSource(), b = ctx.createBuffer(1, ctx.sampleRate * 0.06, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = low ? 900 : 1800; const ng = ctx.createGain(); ng.gain.value = vol * (low ? 0.3 : 0.55);
  n.buffer = b; n.connect(hp); hp.connect(ng); ng.connect(out); n.start(t);
}

// one phrase: melody (top voice), middle voice in 4ths/5ths with tense 2nds, bass (bani) drone, plus instruments
function phrase(t0) {
  const name = mood === 'battle' ? 'battle' : ORDER[styleIx], st = STYLES[name], fq = fqOf(st);
  if (mood !== 'battle' && Math.random() < 0.34) styleIx = (styleIx + 1) % ORDER.length; // rotate regions every few phrases
  const pg = ctx.createGain(); pg.gain.value = 1; pg.connect(musicGain); out = pg; live.push({ g: pg, end: 0 });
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
    musicTimer = setInterval(() => {
      if (audio.muted || !music.on) return;
      for (let i = live.length - 1; i >= 0; i--) if (live[i].end && live[i].end < ctx.currentTime) { live[i].g.disconnect(); live.splice(i, 1); }
      if (ctx.currentTime > nextAt - 2) nextAt += phrase(Math.max(nextAt, ctx.currentTime + 0.1));
    }, 400);
    musicGain.gain.setTargetAtTime(0.55, ctx.currentTime, 0.5);
  } else if (!on && musicTimer) {
    clearInterval(musicTimer); musicTimer = null;
    musicGain.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
    setTimeout(() => { if (!music.on && musicGain) { musicGain.disconnect(); musicGain = null; live.length = 0; } }, 1500);
  }
}
export function setMuted(m) { audio.muted = m; if (master) master.gain.setTargetAtTime(m ? 0 : 0.35, ctx.currentTime, 0.05); }
