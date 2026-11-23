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
let musicGain = null, musicTimer = null, nextAt = 0;
export const music = { on: false };
const ROOT = 146.83; // D3
const SCALE = [0, 2, 3, 5, 7, 9, 10]; // D dorian
const fq = (deg, oct = 0) => { const n = SCALE.length, o = Math.floor(deg / n); return ROOT * Math.pow(2, o + oct + SCALE[((deg % n) + n) % n] / 12); };

function choir(f, t, dur, vol) {
  const o = ctx.createOscillator(), lfo = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
  o.type = 'sawtooth'; o.frequency.value = f;
  lfo.frequency.value = 4.6 + Math.random(); lg.gain.value = f * 0.006; lfo.connect(lg); lg.connect(o.frequency);
  const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 720; f1.Q.value = 5;
  const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 1150; f2.Q.value = 6;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + Math.min(0.35, dur * 0.3));
  g.gain.setValueAtTime(vol, t + dur * 0.8); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.25);
  o.connect(f1); o.connect(f2); f1.connect(lp); f2.connect(lp); lp.connect(g); g.connect(musicGain);
  o.start(t); lfo.start(t); o.stop(t + dur + 0.3); lfo.stop(t + dur + 0.3);
}
function pluck(f, t, vol) {
  const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
  o.type = 'triangle'; o.frequency.value = f; o2.type = 'sine'; o2.frequency.value = f * 2;
  lp.type = 'lowpass'; lp.frequency.setValueAtTime(3200, t); lp.frequency.exponentialRampToValueAtTime(600, t + 0.6);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.9);
  o.connect(lp); o2.connect(lp); lp.connect(g); g.connect(musicGain);
  o.start(t); o2.start(t); o.stop(t + 1); o2.stop(t + 1);
}

function phrase(t0) {
  const beat = 0.82 + Math.random() * 0.12, bars = 8, beats = bars * 3; // 3/4, like many Georgian folk tunes
  // melody: random walk on the scale, resolving to the tonic
  const mel = [];
  let d = Math.random() < 0.5 ? 2 : 4, b = 0;
  while (b < beats - 3) {
    const len = Math.random() < 0.35 ? 2 : 1;
    mel.push([b, len, d]);
    b += len;
    d += [-2, -1, -1, 0, 1, 1, 2][Math.random() * 7 | 0];
    d = Math.max(-1, Math.min(7, d));
    if (b > beats - 7 && d > 3) d--;
  }
  mel.push([beats - 3, 3, 0]);
  const choirOn = Math.random() < 0.85;
  for (const [s, len, deg] of mel) {
    const t = t0 + s * beat, dur = len * beat;
    if (choirOn) {
      choir(fq(deg), t, dur, 0.05);
      const up = s === beats - 3 ? 4 : (Math.random() < 0.15 ? 1 : (deg % 2 ? 3 : 4)); // fourth/fifth, rare second
      choir(fq(deg + up), t, dur, 0.035);
    }
  }
  // bass drone, moving down a step in the middle like a "bani" voice
  const drone = Math.random() < 0.5 ? [[0, 12, 0], [12, 6, -1], [18, 6, 0]] : [[0, beats, 0]];
  for (const [s, len, deg] of drone) choir(fq(deg, -1), t0 + s * beat, len * beat, 0.045);
  // panduri: arpeggiated chord tones
  for (let k = 0; k < beats; k++) {
    const t = t0 + k * beat, root = (k >= 12 && k < 18 && drone.length > 1) ? -1 : 0;
    pluck(fq(root, 0), t, 0.06);
    if (k % 3 !== 0) pluck(fq(root + (k % 3 === 1 ? 4 : 2), 1), t + beat * 0.5, 0.035);
  }
  return beats * beat + beat * (2 + Math.random() * 3); // short pause before next phrase
}

export function setMusic(on) {
  music.on = on;
  if (!ctx) return;
  if (!musicGain) { musicGain = ctx.createGain(); musicGain.gain.value = 0.55; musicGain.connect(master); }
  if (on && !musicTimer) {
    nextAt = ctx.currentTime + 0.5;
    musicTimer = setInterval(() => {
      if (audio.muted || !music.on) return;
      if (ctx.currentTime > nextAt - 2) nextAt += phrase(Math.max(nextAt, ctx.currentTime + 0.1));
    }, 500);
    musicGain.gain.setTargetAtTime(0.55, ctx.currentTime, 0.5);
  } else if (!on && musicTimer) {
    clearInterval(musicTimer); musicTimer = null;
    musicGain.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
    setTimeout(() => { if (!music.on && musicGain) { musicGain.disconnect(); musicGain = null; } }, 1500);
  }
}
export function setMuted(m) { audio.muted = m; if (master) master.gain.setTargetAtTime(m ? 0 : 0.35, ctx.currentTime, 0.05); }
