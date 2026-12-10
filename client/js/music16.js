// 2.3 — 16-bit (SNES-style) background music, generated in the browser: no audio files to download.
// SNES flavour comes from wavetable instruments with short ADSR envelopes, a warm low-pass, and the console's
// typical echo (a feedback delay) plus a small hall. The tunes are composed per track (fixed seed): a motif
// in a Georgian mode over a chord loop with a drone, repeated as A A' B A'' sections, so each track keeps its own melody.
let bus = null; // { in, ctx }
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const MODES = { dorian: [0, 2, 3, 5, 7, 9, 10], aeolian: [0, 2, 3, 5, 7, 8, 10], mixolydian: [0, 2, 4, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10] };
// key = MIDI root; beat = seconds per beat; bar = beats per bar; prog = scale degrees, one per bar
const TRACKS = {
  kolkheti: { key: 62, mode: 'dorian', beat: 0.42, bar: 6, prog: [0, 6, 3, 0, 0, 6, 4, 0], bprog: [3, 2, 6, 4], lead: 'flute', pad: 'strings', harp: 'arp6', drums: 'light', seed: 11 },   // Colchis valley, 6/8 dance
  svaneti: { key: 57, mode: 'aeolian', beat: 0.7, bar: 3, prog: [0, 0, 6, 0, 5, 6, 0, 0], bprog: [2, 3, 6, 6], lead: 'oboe', pad: 'choir', harp: 'slow', drums: 'none', seed: 23 },        // Svan towers, slow 3/4
  alazani: { key: 55, mode: 'mixolydian', beat: 0.5, bar: 4, prog: [0, 6, 3, 0, 0, 6, 4, 0], bprog: [3, 3, 6, 4], lead: 'flute', pad: 'strings', harp: 'arp4', drums: 'light', seed: 37 }, // Alazani, wine and fields
  guria: { key: 64, mode: 'dorian', beat: 0.36, bar: 4, prog: [0, 3, 6, 0, 0, 3, 4, 0], bprog: [5, 3, 6, 4], lead: 'oboe', pad: 'strings', harp: 'arp4', drums: 'light', seed: 41 },       // lively Gurian
  khorumi: { key: 50, mode: 'phrygian', beat: 0.27, bar: 6, prog: [0, 0, 1, 0, 0, 0, 6, 0], bprog: [1, 1, 6, 6], lead: 'brass', pad: 'strings', harp: 'ostinato', drums: 'war', seed: 53 }, // battle: war dance
  veshapi: { key: 48, mode: 'phrygian', beat: 0.33, bar: 4, prog: [0, 1, 0, 6, 0, 1, 5, 6], bprog: [3, 1, 3, 1], lead: 'brass', pad: 'choir', harp: 'ostinato', drums: 'boss', seed: 67 }, // boss: the dragon
};
const PEACE = ['kolkheti', 'alazani', 'svaneti', 'guria'];
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function ensureBus(ctx, master) {
  if (bus && bus.ctx === ctx && bus.master === master) return bus;
  const input = ctx.createGain(), dry = ctx.createGain(), lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 7200; // the SNES DSP is soft at the top
  input.connect(lp); lp.connect(dry); dry.connect(master);
  const d = ctx.createDelay(1), fb = ctx.createGain(), dl = ctx.createBiquadFilter(), wet = ctx.createGain(); // echo
  d.delayTime.value = 0.24; fb.gain.value = 0.34; dl.type = 'lowpass'; dl.frequency.value = 2400; wet.gain.value = 0.32;
  lp.connect(d); d.connect(dl); dl.connect(fb); fb.connect(d); dl.connect(wet); wet.connect(master);
  const cv = ctx.createConvolver(), len = Math.floor(ctx.sampleRate * 1.4), ir = ctx.createBuffer(2, len, ctx.sampleRate); // small hall
  for (let c = 0; c < 2; c++) { const x = ir.getChannelData(c); for (let i = 0; i < len; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
  cv.buffer = ir; const rv = ctx.createGain(); rv.gain.value = 0.22; lp.connect(cv); cv.connect(rv); rv.connect(master);
  const wave = (h) => ctx.createPeriodicWave(new Float32Array(h.length + 1), new Float32Array([0, ...h]));
  bus = { ctx, master, in: input, W: { flute: wave([1, 0.32, 0.12, 0.05, 0.02]), oboe: wave([0.6, 1, 0.55, 0.35, 0.2, 0.1, 0.05]), brass: wave([1, 0.85, 0.7, 0.55, 0.42, 0.3, 0.2, 0.12, 0.06]), harp: wave([1, 0.5, 0.33, 0.12, 0.08, 0.04]), bass: wave([1, 0.55, 0.22, 0.1]), str: wave([1, 0.5, 0.33, 0.25, 0.2, 0.16, 0.14, 0.12, 0.1, 0.08]) } };
  noiseBuf(ctx);
  return bus;
}
let NB = null; function noiseBuf(ctx) { if (NB && NB.sampleRate === ctx.sampleRate) return NB; NB = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = NB.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return NB; }

// one note: wavetable osc → filter → ADSR gain → out
function note(out, wv, f, t, dur, vol, o = {}) {
  const ctx = bus.ctx, osc = ctx.createOscillator(), g = ctx.createGain(), fl = ctx.createBiquadFilter();
  osc.setPeriodicWave(wv); osc.frequency.value = f; if (o.detune) osc.detune.value = o.detune;
  fl.type = 'lowpass'; fl.frequency.value = o.cut || 3200; fl.Q.value = o.q || 0.7;
  const a = o.a ?? 0.01, dcy = o.d ?? 0.12, sus = o.s ?? 0.7, rel = o.r ?? 0.15;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + a); g.gain.linearRampToValueAtTime(vol * sus, t + a + dcy);
  g.gain.setValueAtTime(vol * sus, t + Math.max(a + dcy, dur)); g.gain.linearRampToValueAtTime(0.0001, t + Math.max(a + dcy, dur) + rel);
  if (o.vib) { const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = 5.4; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(f * o.vib, t + Math.min(0.35, dur)); l.connect(lg); lg.connect(osc.frequency); l.start(t); l.stop(t + dur + rel + 0.05); }
  if (o.pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = o.pan; osc.connect(fl); fl.connect(g); g.connect(p); p.connect(out); } else { osc.connect(fl); fl.connect(g); g.connect(out); }
  osc.start(t); osc.stop(t + Math.max(a + dcy, dur) + rel + 0.05);
}
function hit(out, kind, t, vol) { // drums: sine thump + filtered noise
  const ctx = bus.ctx;
  if (kind === 'kick' || kind === 'tom' || kind === 'timp') {
    const o = ctx.createOscillator(), g = ctx.createGain(), f0 = kind === 'kick' ? 110 : kind === 'tom' ? 170 : 90, f1 = kind === 'kick' ? 45 : kind === 'tom' ? 95 : 72;
    o.type = 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + (kind === 'timp' ? 0.5 : 0.15));
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0005, t + (kind === 'timp' ? 0.9 : 0.3)); o.connect(g); g.connect(out); o.start(t); o.stop(t + 1);
  }
  if (kind !== 'kick' && kind !== 'timp') {
    const n = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter(); n.buffer = NB;
    f.type = kind === 'hat' ? 'highpass' : 'bandpass'; f.frequency.value = kind === 'hat' ? 7000 : kind === 'snare' ? 1800 : 900; f.Q.value = kind === 'hat' ? 0.7 : 1.1;
    const len = kind === 'hat' ? 0.05 : kind === 'snare' ? 0.16 : 0.09;
    g.gain.setValueAtTime(vol * (kind === 'hat' ? 0.35 : 0.6), t); g.gain.exponentialRampToValueAtTime(0.0005, t + len);
    n.connect(f); f.connect(g); g.connect(out); n.start(t, Math.random() * 0.5); n.stop(t + len + 0.02);
  }
}

// melody: a motif per track (rhythm + contour), placed on each bar's chord; B sections go higher
function motif(tr) {
  const r = rng(tr.seed), bar = tr.bar, rhythms = bar === 6 ? [[2, 1, 2, 1], [1, 1, 1, 2, 1], [3, 1, 2], [2, 1, 1, 1, 1]] : bar === 3 ? [[2, 1], [1, 1, 1], [3]] : [[1, 1, 2], [2, 1, 1], [1, 0.5, 0.5, 2], [1.5, 0.5, 1, 1]];
  const bars = [];
  for (let b = 0; b < 2; b++) { const rh = rhythms[Math.floor(r() * rhythms.length)]; bars.push(rh.map((d, i) => [d, i === 0 ? [0, 2, 4][Math.floor(r() * 3)] : Math.floor(r() * 5) - 2])); }
  return bars;
}
const deg = (sc, d) => { const n = sc.length, o = Math.floor(d / n); return sc[((d % n) + n) % n] + 12 * o; };

export function section(ctx, master, dest, t0, mood, st) {
  ensureBus(ctx, master);
  try { dest.disconnect(); } catch { } dest.connect(bus.in); // this phrase's fader → the echo/hall bus → music volume
  const name = mood === 'boss' ? 'veshapi' : mood === 'battle' ? 'khorumi' : PEACE[st.peaceIx % PEACE.length];
  const tr = TRACKS[name], sc = MODES[tr.mode], beat = tr.beat * (0.97 + Math.random() * 0.06), bar = tr.bar, out = dest;
  st.part = st.track === name ? (st.part + 1) : 0; st.track = name;
  const form = ['A', 'A2', 'B', 'A3'], part = form[st.part % form.length];
  if (st.part > 0 && st.part % form.length === 0 && mood === 'peace') { st.peaceIx++; st.part = 0; }
  const prog = part === 'B' ? [...tr.bprog, ...tr.bprog] : tr.prog, mot = motif(tr), r = rng(tr.seed * 7 + st.part);
  const intro = st.part === 0 && !st.started; st.started = true;
  const W = bus.W, key = tr.key;
  for (let b = 0; b < prog.length; b++) {
    const tb = t0 + b * bar * beat, cd = prog[b], root = key + deg(sc, cd);
    // drone: the Georgian bass that holds the tonic under everything
    if (b % 4 === 0) note(out, W.bass, mtof(key - 24), tb, bar * beat * 4 - 0.05, 0.07, { a: 0.2, d: 0.3, s: 0.8, r: 0.6, cut: 700 });
    // chord pad (root, 5th, 8ve — open, quartal-ish)
    const chord = [deg(sc, cd), deg(sc, cd + 2), deg(sc, cd + 4)].map(x => key - 12 + x);
    if (tr.pad === 'strings') for (const [i, m] of chord.entries()) note(out, W.str, mtof(m), tb, bar * beat - 0.04, 0.028, { a: 0.18, d: 0.2, s: 0.85, r: 0.35, cut: 1800, detune: (i - 1) * 6, pan: (i - 1) * 0.35 });
    else for (const [i, m] of chord.entries()) note(out, W.flute, mtof(m + 12), tb, bar * beat - 0.04, 0.03, { a: 0.3, d: 0.2, s: 0.9, r: 0.5, cut: 1500, vib: 0.006, pan: (i - 1) * 0.4 }); // choir 'ah'
    // bass line
    const bassPat = bar === 6 ? [0, 3] : bar === 3 ? [0] : [0, 2];
    for (const k of bassPat) note(out, W.bass, mtof(root - 24 + (k ? 7 : 0)), tb + k * beat, beat * (bar === 3 ? 2.5 : 1.6), 0.085, { a: 0.005, d: 0.15, s: 0.4, r: 0.1, cut: 900 });
    // harp / panduri
    const arp = [0, 2, 4, 7, 4, 2];
    if (tr.harp === 'arp6' || tr.harp === 'arp4') for (let k = 0; k < bar * (tr.harp === 'arp4' ? 2 : 1); k++) { const step = tr.harp === 'arp4' ? beat / 2 : beat; note(out, W.harp, mtof(key + deg(sc, cd + arp[k % arp.length])), tb + k * step, step * 1.8, 0.04, { a: 0.003, d: 0.25, s: 0.15, r: 0.3, cut: 4200, pan: 0.3 }); }
    else if (tr.harp === 'slow') note(out, W.harp, mtof(key + deg(sc, cd + 4)), tb + beat, beat * 2, 0.04, { a: 0.003, d: 0.5, s: 0.2, r: 0.6, cut: 3600, pan: -0.3 });
    else if (tr.harp === 'ostinato') for (let k = 0; k < bar * 2; k++) note(out, W.harp, mtof(root - 12 + (k % 2 ? 7 : 0) + (k % 4 === 3 ? 1 : 0)), tb + k * beat / 2, beat * 0.45, 0.05, { a: 0.002, d: 0.1, s: 0.2, r: 0.08, cut: 2600 });
    // melody: the track's motif, moved to this bar's chord; B goes up a fourth; the last bar lands on the tonic
    if (!intro) {
      const m = mot[b % 2]; let tt = tb, up = part === 'B' ? 3 : 0;
      for (const [i, [d, step]] of m.entries()) {
        let dg = (i === 0 ? cd + step : cd + 2 + step) + up; if (b === prog.length - 1 && i === m.length - 1) dg = 7;
        if (part === 'A2' && i === m.length - 1 && r() < 0.6) dg += 1; // a small answer
        const len = d * beat, lead = W[tr.lead] || W.flute;
        note(out, lead, mtof(key + deg(sc, dg)), tt, len * 0.92, tr.lead === 'brass' ? 0.06 : 0.065, { a: tr.lead === 'brass' ? 0.03 : 0.02, d: 0.1, s: 0.75, r: 0.12, cut: tr.lead === 'brass' ? 2600 : 3400, vib: len > beat ? 0.008 : 0, pan: -0.1 });
        if (tr.lead !== 'flute' || part === 'A3') note(out, W.flute, mtof(key + deg(sc, dg) - 5), tt, len * 0.9, 0.03, { a: 0.03, d: 0.1, s: 0.7, r: 0.12, cut: 2400, pan: 0.25 }); // second voice a fourth below
        tt += len;
      }
    }
    // drums
    for (let k = 0; k < bar; k++) {
      const t = tb + k * beat, strong = k === 0 || (bar === 6 && k === 3);
      if (tr.drums === 'light') { if (strong) hit(out, 'kick', t, 0.18); if (!strong && k % 2) hit(out, 'tom', t, 0.08); hit(out, 'hat', t + beat / 2, 0.08); }
      else if (tr.drums === 'war') { hit(out, strong ? 'kick' : 'tom', t, strong ? 0.32 : 0.16); if (k % 3 === 2) hit(out, 'snare', t, 0.2); hit(out, 'hat', t + beat / 2, 0.12); }
      else if (tr.drums === 'boss') { if (strong) hit(out, 'timp', t, 0.35); if (k === 2) hit(out, 'snare', t, 0.22); hit(out, 'hat', t + beat / 2, 0.1); if (b % 4 === 3 && k === bar - 1) for (let j = 0; j < 4; j++) hit(out, 'tom', t + j * beat / 4, 0.15); }
    }
  }
  return prog.length * bar * beat;
}
