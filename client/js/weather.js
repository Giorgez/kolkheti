// Weather on screen: rain, snow and wind particles, drawn over the world in screen space.
// Each kind fades in and out over a few seconds so the sky never "snaps".
import { iso } from './render.js';

const KINDS = ['rain', 'snow', 'wind'];

export class Weather {
  constructor() {
    this.k = 'clear'; this.ang = 0;
    this.lvl = { rain: 0, snow: 0, wind: 0 }; // 0..1 fade per kind
    this.drops = []; this.flakes = []; this.leaves = []; this.splash = [];
    this.flash = 0; this.nextFlash = 0;
    this.last = 0; this.cam = null;
  }
  set(k, ang) { this.k = k; if (typeof ang === 'number') this.ang = ang; }

  // wind direction on screen (unit vector), from the world angle
  windDir() {
    const [ax, ay] = iso(Math.cos(this.ang), Math.sin(this.ang)), [bx, by] = iso(0, 0);
    const dx = ax - bx, dy = ay - by, n = Math.hypot(dx, dy) || 1;
    return [dx / n, dy / n];
  }

  // g: context in CSS pixels (dpr already applied); cam: {x, y, z}; quality 0..1
  draw(g, w, h, now, cam, quality = 1) {
    const dt = Math.min(0.1, (now - (this.last || now)) / 1000); this.last = now;
    for (const k of KINDS) this.lvl[k] += ((this.k === k ? 1 : 0) - this.lvl[k]) * Math.min(1, dt * 0.35);
    // particles follow the ground when the camera pans
    let px = 0, py = 0;
    if (this.cam) { px = (this.cam.x - cam.x) * cam.z; py = (this.cam.y - cam.y) * cam.z; }
    this.cam = { x: cam.x, y: cam.y };
    if (Math.abs(px) > w || Math.abs(py) > h) { px = 0; py = 0; }
    const area = w * h / (1400 * 800), q = Math.max(0.35, quality);
    const [wx, wy] = this.windDir();
    const L = this.lvl;

    // --- tint
    if (L.rain > 0.01) { g.fillStyle = `rgba(28,40,62,${0.2 * L.rain})`; g.fillRect(0, 0, w, h); }
    if (L.snow > 0.01) { g.fillStyle = `rgba(232,240,255,${0.24 * L.snow})`; g.fillRect(0, 0, w, h); }
    if (L.wind > 0.01) { g.fillStyle = `rgba(200,180,140,${0.06 * L.wind})`; g.fillRect(0, 0, w, h); }

    // --- rain: slanted streaks + small splashes on the ground
    const nDrops = Math.round(420 * area * q * L.rain);
    while (this.drops.length < nDrops) this.drops.push({ x: Math.random() * w, y: Math.random() * h, v: 0.8 + Math.random() * 0.5, l: 10 + Math.random() * 12 });
    if (this.drops.length > nDrops) this.drops.length = nDrops;
    if (this.drops.length) {
      const sx = 0.22 + wx * 0.25, fall = 900 * dt;
      g.strokeStyle = `rgba(190,210,235,${0.45 * L.rain})`; g.lineWidth = 1; g.beginPath();
      for (const d of this.drops) {
        d.x += px + sx * fall * d.v; d.y += py + fall * d.v;
        if (d.y > h || d.x > w + 20 || d.x < -20) {
          if (Math.random() < 0.25 && this.splash.length < 80) this.splash.push({ x: d.x, y: Math.min(h - 2, d.y), t: now });
          d.x = Math.random() * (w + 200) - 100; d.y = -20 - Math.random() * 60;
        }
        g.moveTo(d.x, d.y); g.lineTo(d.x - sx * d.l, d.y - d.l);
      }
      g.stroke();
    }
    if (this.splash.length) {
      g.strokeStyle = `rgba(210,225,245,${0.5 * L.rain})`; g.lineWidth = 1;
      this.splash = this.splash.filter(s => now - s.t < 350);
      for (const s of this.splash) { s.x += px; s.y += py; const p = (now - s.t) / 350; g.beginPath(); g.ellipse(s.x, s.y, 2 + p * 6, 1 + p * 2.5, 0, 0, 7); g.stroke(); }
    }
    // lightning flash in heavy rain
    if (L.rain > 0.8 && now > this.nextFlash) { if (this.nextFlash) this.flash = 1; this.nextFlash = now + 25000 + Math.random() * 40000; if (this.flash && this.onThunder) this.onThunder(); }
    if (this.flash > 0.01) { g.fillStyle = `rgba(235,240,255,${0.35 * this.flash})`; g.fillRect(0, 0, w, h); this.flash *= Math.pow(0.02, dt); }

    // --- snow: soft flakes that drift with the wind and wobble
    const nFlakes = Math.round(260 * area * q * L.snow);
    while (this.flakes.length < nFlakes) this.flakes.push({ x: Math.random() * w, y: Math.random() * h, r: 1 + Math.random() * 2.2, s: Math.random() * 6.28, v: 0.6 + Math.random() * 0.6 });
    if (this.flakes.length > nFlakes) this.flakes.length = nFlakes;
    if (this.flakes.length) {
      g.fillStyle = `rgba(255,255,255,${0.85 * L.snow})`;
      const t = now / 1000;
      for (const f of this.flakes) {
        f.x += px + (Math.sin(t * 1.3 + f.s) * 18 + wx * 30) * dt; f.y += py + 55 * f.v * dt;
        if (f.y > h + 5) { f.y = -5; f.x = Math.random() * w; } if (f.x > w + 5) f.x = -5; else if (f.x < -5) f.x = w + 5;
        g.beginPath(); g.arc(f.x, f.y, f.r, 0, 7); g.fill();
      }
    }

    // --- wind: dust streaks and tumbling leaves along the wind
    const nLeaves = Math.round(90 * area * q * L.wind);
    while (this.leaves.length < nLeaves) this.leaves.push({ x: Math.random() * w, y: Math.random() * h, s: Math.random() * 6.28, v: 0.6 + Math.random() * 0.8, leaf: Math.random() < 0.35 });
    if (this.leaves.length > nLeaves) this.leaves.length = nLeaves;
    if (this.leaves.length) {
      const t = now / 1000, sp = 260 * dt;
      for (const l of this.leaves) {
        l.x += px + wx * sp * l.v; l.y += py + wy * sp * l.v + Math.sin(t * 3 + l.s) * 20 * dt;
        if (l.x < -40 || l.x > w + 40 || l.y < -40 || l.y > h + 40) { // re-enter from the upwind side
          if (Math.abs(wx) > Math.abs(wy)) { l.x = wx > 0 ? -30 : w + 30; l.y = Math.random() * h; } else { l.y = wy > 0 ? -30 : h + 30; l.x = Math.random() * w; }
        }
        if (l.leaf) {
          g.save(); g.translate(l.x, l.y); g.rotate(t * 4 + l.s); g.fillStyle = `rgba(${150 + (l.s * 20 | 0)},${110 + (l.s * 9 | 0)},40,${0.85 * L.wind})`;
          g.beginPath(); g.ellipse(0, 0, 3.5, 1.6, 0, 0, 7); g.fill(); g.restore();
        } else {
          g.strokeStyle = `rgba(235,225,200,${0.22 * L.wind})`; g.lineWidth = 1.2; g.beginPath(); g.moveTo(l.x, l.y); g.lineTo(l.x - wx * 40 * l.v, l.y - wy * 40 * l.v); g.stroke();
        }
      }
    }
  }
}
