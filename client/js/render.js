// Isometric renderer: terrain chunks, resources, buildings, units, effects.
// All art is drawn in code — swap in real sprite sheets later without touching game logic.
export const HW = 32, HH = 16;                // half tile width / height in world px
export const T = { SEA: 0, WATER: 1, GRASS: 2, FOREST: 3, MOUNTAIN: 4, HILL: 5, SWAMP: 6, SAND: 7, FORD: 8, GOLD: 9, STONE: 10, BERRY: 11, ROAD: 12, BRIDGE: 13, FISH: 14, MOAT: 15 };
export const WALLS = new Set(['fence', 'wall', 'gate', 'palisade', 'bastion']);
const HUGE = new Set(['devi', 'veshapi', 'b_lord', 'transport', 'warboat', 'fireboat', 'dragon']);
const BIG = new Set(['amirani', 'caravan', 'catapult', 'horseman', 'aznauri', 'ram', 'bear', 'boar', 'deer', 'wolf', 'goldram', 'scout', 'b_cav', 'b_lord', 'b_arch', 'devi', 'veshapi']);

// ---- view rotation (0..3 quarter turns) ----
export const VIEW = { r: 0, W: 320, H: 280 };
export function rot(x, y) {
  switch (VIEW.r) { case 1: return [VIEW.H - y, x]; case 2: return [VIEW.W - x, VIEW.H - y]; case 3: return [y, VIEW.W - x]; default: return [x, y]; }
}
export function unrot(a, b) {
  switch (VIEW.r) { case 1: return [b, VIEW.H - a]; case 2: return [VIEW.W - a, VIEW.H - b]; case 3: return [VIEW.W - b, a]; default: return [a, b]; }
}
export const iso = (x, y) => { const [a, b] = rot(x, y); return [(a - b) * HW, (a + b) * HH]; };
export const depthOf = (x, y) => { const [a, b] = rot(x, y); return a + b; };

const CH = 16;
const BASE = {
  [T.SEA]: [38, 88, 138], [T.WATER]: [58, 124, 178], [T.GRASS]: [112, 156, 62], [T.FOREST]: [78, 116, 44],
  [T.MOUNTAIN]: [128, 118, 104], [T.HILL]: [140, 150, 84], [T.SWAMP]: [88, 106, 68], [T.SAND]: [221, 202, 146],
  [T.FORD]: [84, 108, 82], [T.GOLD]: [126, 148, 70], [T.STONE]: [126, 144, 76], [T.BERRY]: [108, 152, 60],
  [T.ROAD]: [176, 152, 110], [T.BRIDGE]: [58, 124, 178], [T.MOAT]: [74, 98, 104],
};
// which terrain paints over its neighbour at shared edges (soft transitions)
const PRI = { [T.SEA]: 0, [T.WATER]: 1, [T.FORD]: 2, [T.SAND]: 3, [T.SWAMP]: 4, [T.GRASS]: 5, [T.BERRY]: 5, [T.GOLD]: 5, [T.STONE]: 5, [T.FOREST]: 5.5, [T.HILL]: 6, [T.MOUNTAIN]: 7, [T.ROAD]: 4.6, [T.BRIDGE]: 1, [T.MOAT]: 4.4 };
export const MINI = {
  [T.SEA]: [30, 70, 130], [T.WATER]: [60, 120, 190], [T.GRASS]: [110, 160, 70], [T.FOREST]: [40, 95, 40],
  [T.MOUNTAIN]: [130, 120, 108], [T.HILL]: [140, 150, 80], [T.SWAMP]: [90, 110, 70], [T.SAND]: [220, 200, 140],
  [T.FORD]: [96, 120, 86], [T.GOLD]: [230, 200, 40], [T.STONE]: [170, 170, 170], [T.BERRY]: [200, 60, 90],
  [T.ROAD]: [196, 170, 120], [T.BRIDGE]: [150, 104, 60], [T.FISH]: [80, 150, 200], [T.MOAT]: [70, 96, 110],
};

export function hash(x, y) { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
const rgb = (c, k = 1) => `rgb(${Math.min(255, c[0] * k) | 0},${Math.min(255, c[1] * k) | 0},${Math.min(255, c[2] * k) | 0})`;
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export class Renderer {
  constructor(canvas) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.chunks = new Map(); this.deepC = new Map();
    this.sprites = new Map();
    this.spriteCache = new Map();
    this.time = 0; this.hi = true; this.far = false; this.mid = false;
  }
  setMap(tiles, W, H) { this.tiles = tiles; this.W = W; this.H = H; VIEW.W = W; VIEW.H = H; this.chunks.clear(); this.deepC.clear(); }
  clearChunks() { this.chunks.clear(); this.spriteCache.clear(); }
  tile(x, y) { if (x < 0 || y < 0 || x >= this.W || y >= this.H) return T.SEA; const t = this.tiles[y * this.W + x]; return t === T.FISH ? T.SEA : t; } // fish shoals look like sea, plus a detail
  invalidate(i) {
    const x = i % this.W, y = (i / this.W) | 0;
    // neighbours' transitions change too
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = (((y + dy) / CH) | 0) * 1000 + (((x + dx) / CH) | 0); this.chunks.delete(k); this.chunks.delete(k + 500000); }
  }
  chunkBox(cx, cy) {
    const x0 = cx * CH, y0 = cy * CH;
    const pts = [iso(x0, y0), iso(x0 + CH, y0), iso(x0, y0 + CH), iso(x0 + CH, y0 + CH)];
    const minX = Math.min(...pts.map(p => p[0])), minY = Math.min(...pts.map(p => p[1]));
    return { ox: minX, oy: minY - 44 };
  }

  // ---------- terrain ----------
  chunk(cx, cy, far = false) {
    const key = cy * 1000 + cx + (far ? 500000 : 0);
    let c = this.chunks.get(key);
    if (c) { c.used = this.time; return c; }
    const { ox, oy } = this.chunkBox(cx, cy);
    // open sea far from land looks the same everywhere: one shared picture for all of it (most of the island map)
    const deep = this.isDeep(cx, cy), shared = deep ? this.chunks.get(far ? -2 : -1) : null;
    if (shared) return { cv: shared.cv, ox, oy, w: shared.w, h: shared.h };
    if (this.buildUntil && this.built > 0 && performance.now() > this.buildUntil) return null; // spread work over frames (time budget)
    this.built = (this.built || 0) + 1;
    const x0 = cx * CH, y0 = cy * CH;
    const cv = document.createElement('canvas'), k = far ? 0.5 : 1; // zoomed out: half-resolution chunks (4x fewer pixels to blit)
    cv.width = CH * 2 * HW * k; cv.height = (CH * 2 * HH + 44) * k;
    const g = cv.getContext('2d');
    g.scale(k, k); g.translate(-ox, -oy);
    const list = [];
    for (let y = y0; y < Math.min(this.H, y0 + CH); y++) for (let x = x0; x < Math.min(this.W, x0 + CH); x++) list.push([x, y, depthOf(x, y)]);
    list.sort((a, b) => a[2] - b[2]);
    for (const [x, y] of list) this.drawTile(g, x, y);
    for (const [x, y] of list) this.drawEdges(g, x, y);
    for (const [x, y] of list) this.drawDetail(g, x, y);
    for (const [x, y] of list) if (this.tile(x, y) === T.MOUNTAIN) this.drawMountain(g, x, y);
    if (far) for (const [x, y] of list) { const keep = this.far; this.far = true; const o = this.resObject(x, y); this.far = keep; if (o) g.drawImage(o.s.cv, o.x - o.s.ax, o.y - o.s.ay); } // zoomed out: trees baked in
    c = { cv, ox, oy, used: this.time, w: CH * 2 * HW, h: CH * 2 * HH + 44 };
    if (deep) { this.chunks.set(far ? -2 : -1, { cv, w: c.w, h: c.h, used: Infinity }); return c; }
    this.chunks.set(key, c);
    if (this.chunks.size > (this.maxChunks || 140)) { // evict least recently used
      const arr = [...this.chunks.entries()].sort((a, b) => a[1].used - b[1].used);
      for (let i = 0; i < arr.length / 4; i++) this.chunks.delete(arr[i][0]);
    }
    return c;
  }

  isDeep(cx, cy) { // the chunk and 4 tiles around it are all sea
    const k = cy * 1000 + cx;
    let v = this.deepC.get(k);
    if (v === undefined) {
      v = true;
      for (let y = cy * CH - 4; y < cy * CH + CH + 4 && v; y++) for (let x = cx * CH - 4; x < cx * CH + CH + 4; x++) if (this.tile(x, y) !== T.SEA) { v = false; break; }
      this.deepC.set(k, v);
    }
    return v;
  }
  seaDepth(x, y) { // 0 = next to land, 1 = deep
    for (let r = 1; r <= 3; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const t = this.tile(x + dx, y + dy);
      if (t !== T.SEA && t !== T.WATER) return (r - 1) / 3;
    }
    return 1;
  }

  tileColor(t, x, y) {
    let c = BASE[t];
    if (t === T.SEA) c = mix([72, 146, 168], [30, 74, 124], this.seaDepth(x, y));
    const n = hash(x, y), m = hash(x >> 2, y >> 2);
    const k = 0.9 + n * 0.1 + m * 0.08;
    return [c[0] * k, c[1] * k, c[2] * k];
  }

  diamond(g, x, y, grow = 0.6) {
    const [cx, cy] = iso(x + 0.5, y + 0.5);
    g.beginPath(); g.moveTo(cx, cy - HH - grow); g.lineTo(cx + HW + grow, cy); g.lineTo(cx, cy + HH + grow); g.lineTo(cx - HW - grow, cy); g.closePath();
    return [cx, cy];
  }

  drawTile(g, x, y) {
    const t = this.tile(x, y);
    g.fillStyle = rgb(this.tileColor(t, x, y));
    this.diamond(g, x, y); g.fill();
  }

  // soft blending: higher-priority neighbours bleed over the shared edge
  drawEdges(g, x, y) {
    const t = this.tile(x, y), p = PRI[t];
    const [cx, cy] = iso(x + 0.5, y + 0.5);
    for (const [dx, dy, a, b] of [[1, 0, [x + 1, y], [x + 1, y + 1]], [-1, 0, [x, y], [x, y + 1]], [0, 1, [x, y + 1], [x + 1, y + 1]], [0, -1, [x, y], [x + 1, y]]]) {
      const n = this.tile(x + dx, y + dy);
      if (PRI[n] <= p || n === T.MOUNTAIN) continue;
      const e1 = iso(...a), e2 = iso(...b);
      const k = (n === T.SAND || t === T.SEA || t === T.WATER) ? 0.5 : 0.4;
      const i1 = [e1[0] + (cx - e1[0]) * k, e1[1] + (cy - e1[1]) * k], i2 = [e2[0] + (cx - e2[0]) * k, e2[1] + (cy - e2[1]) * k];
      const mx = (e1[0] + e2[0]) / 2, my = (e1[1] + e2[1]) / 2;
      const col = this.tileColor(n, x + dx, y + dy);
      const gr = g.createLinearGradient(mx, my, mx + (cx - mx) * k, my + (cy - my) * k);
      gr.addColorStop(0, rgba(col, 0.95)); gr.addColorStop(1, rgba(col, 0));
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(...e1); g.lineTo(...e2); g.lineTo(...i2); g.lineTo(...i1); g.closePath(); g.fill();
      if ((t === T.SEA || t === T.WATER) && n !== T.FORD) { // foam line on shores
        g.strokeStyle = 'rgba(245,245,230,0.45)'; g.lineWidth = 1.4;
        g.beginPath(); g.moveTo(e1[0] + (cx - e1[0]) * 0.22, e1[1] + (cy - e1[1]) * 0.22); g.lineTo(e2[0] + (cx - e2[0]) * 0.22, e2[1] + (cy - e2[1]) * 0.22); g.stroke();
      }
    }
  }

  drawMoatAnim(g, x, y) { // 2.3: moving light on moat water (drawn every frame over the cached ground)
    const [cx, cy] = iso(x + 0.5, y + 0.5), t = this.time, ph = hash(x, y) * 6.28;
    g.strokeStyle = 'rgba(210,235,245,0.5)'; g.lineWidth = 1;
    for (let k = 0; k < 2; k++) { const o = Math.sin(t * 1.6 + ph + k * 2.1) * 6, a = 0.25 + 0.25 * Math.sin(t * 2.3 + ph + k); g.globalAlpha = a; g.beginPath(); g.moveTo(cx - 9 + o, cy - 2 + k * 5); g.quadraticCurveTo(cx - 3 + o, cy - 4 + k * 5, cx + 3 + o, cy - 2 + k * 5); g.stroke(); }
    g.globalAlpha = 1;
  }
  drawDetail(g, x, y) {
    const t = this.tile(x, y);
    const [sx, sy0] = iso(x + 0.5, y + 0.5), sy = sy0 - HH; // sy = top corner
    const r = hash(x + 7, y + 3);
    if (t === T.MOAT) { // თხრილი (2.3): a water channel that joins its moat neighbours, with earth banks where it meets land
      const isM = (xx, yy) => { const q = this.tile(xx, yy); return q === T.MOAT || q === T.WATER || q === T.SEA || q === T.FISH || q === T.FORD; }; // 2.4: a moat flows into rivers and the sea
      const P = (fx, fy) => iso(x + fx, y + fy); // tile-local point
      const N = isM(x, y - 1), E = isM(x + 1, y), S_ = isM(x, y + 1), Wm = isM(x - 1, y);
      const ins = 0.2; // water inset from the edges that touch land
      const x0 = Wm ? 0 : ins, x1 = E ? 1 : 1 - ins, y0 = N ? 0 : ins, y1 = S_ ? 1 : 1 - ins;
      // bank (muddy slope) under the whole tile
      g.fillStyle = '#6b5233'; g.beginPath(); [P(0, 0), P(1, 0), P(1, 1), P(0, 1)].forEach((p, k) => k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); g.fill();
      g.fillStyle = '#5a4329'; g.beginPath(); [P(0.08, 0.08), P(0.92, 0.08), P(0.92, 0.92), P(0.08, 0.92)].forEach((p, k) => k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); g.fill();
      // water body, joined to neighbouring moat tiles
      const wq = [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)];
      const gr = g.createLinearGradient(wq[0][0], wq[0][1] - 4, wq[2][0], wq[2][1] + 4); gr.addColorStop(0, '#2f6f8c'); gr.addColorStop(1, '#1f4e66');
      g.fillStyle = gr; g.beginPath(); wq.forEach((p, k) => k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); g.fill();
      // light rim where water meets the bank
      g.strokeStyle = 'rgba(190,220,230,0.35)'; g.lineWidth = 1;
      const rim = (a, b) => { g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); };
      if (!N) rim(wq[0], wq[1]); if (!E) rim(wq[1], wq[2]); if (!S_) rim(wq[2], wq[3]); if (!Wm) rim(wq[3], wq[0]);
      // sharpened stakes on land-facing banks
      g.strokeStyle = '#4a2e16'; g.lineWidth = 1.5;
      const stakes = (ax, ay, bx, by) => { for (let k = 0.2; k < 0.95; k += 0.3) { const [px, py] = P(ax + (bx - ax) * k, ay + (by - ay) * k); g.beginPath(); g.moveTo(px, py + 2); g.lineTo(px + 2, py - 6); g.stroke(); } };
      if (!N) stakes(0.05, 0.05, 0.95, 0.05); if (!Wm) stakes(0.05, 0.05, 0.05, 0.95);
      return;
    }
    if (this.tiles[y * this.W + x] === T.FISH) { // a shoal: dark fish shapes under rippling rings
      g.strokeStyle = 'rgba(220,240,255,0.45)'; g.lineWidth = 1.1;
      for (const [ox, oy, rr] of [[-8, -2, 7], [9, 3, 5], [-1, 6, 4]]) { g.beginPath(); g.ellipse(sx + ox * (0.8 + r * 0.4), sy0 + oy, rr, rr * 0.45, 0, 0, 7); g.stroke(); }
      g.fillStyle = 'rgba(20,40,60,0.55)';
      for (let k = 0; k < 5; k++) { const fx = sx + (hash(x * 3 + k, y) - 0.5) * 34, fy = sy0 + (hash(x, y * 3 + k) - 0.5) * 14; g.beginPath(); g.ellipse(fx, fy, 4, 1.6, 0.3, 0, 7); g.fill(); g.beginPath(); g.moveTo(fx - 4, fy); g.lineTo(fx - 7, fy - 2); g.lineTo(fx - 7, fy + 2); g.fill(); }
      g.fillStyle = 'rgba(200,230,255,0.7)'; g.beginPath(); g.ellipse(sx + 6, sy0 - 3, 2.2, 1, -0.5, 0, 7); g.fill(); // a fin breaking the water
      return;
    }
    if (t === T.SEA || t === T.WATER) {
      if (r > 0.55) {
        g.strokeStyle = 'rgba(255,255,255,0.14)'; g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(sx - 12 + r * 8, sy + HH); g.quadraticCurveTo(sx - 4 + r * 8, sy + HH - 3, sx + 4 + r * 8, sy + HH); g.stroke();
      }
    } else if (t === T.FORD) { // marshy shallows: muddy pools, reeds and lily pads (boats pass, walkers wade)
      g.fillStyle = 'rgba(52,82,86,0.75)'; g.beginPath(); g.ellipse(sx - 4 + r * 8, sy + HH + 1, 13, 5, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(150,190,200,0.3)'; g.beginPath(); g.ellipse(sx - 7 + r * 8, sy + HH, 5, 1.6, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(90,140,60,0.9)'; for (const [ox, oy] of [[-12, 4], [8, -2]]) { g.beginPath(); g.ellipse(sx + ox, sy + HH + oy, 2.6, 1.3, 0, 0.4, 6.0); g.fill(); }
      g.strokeStyle = 'rgba(90,110,40,0.95)'; g.lineWidth = 1;
      for (let k = 0; k < 6; k++) { const bx = sx + (k < 3 ? -18 : 10) + (k % 3) * 3; g.beginPath(); g.moveTo(bx, sy + HH + 6); g.lineTo(bx + (k % 2) - 0.5, sy + HH - 4 - hash(x + k, y) * 5); g.stroke(); }
      g.fillStyle = 'rgba(110,70,40,0.9)'; g.fillRect(sx - 18, sy + HH - 6 - r * 3, 1.6, 3); // a cattail
    } else if (t === T.SWAMP) {
      g.fillStyle = 'rgba(46,76,72,0.65)'; g.beginPath(); g.ellipse(sx - 6 + r * 12, sy + HH, 9, 3.5, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(160,200,200,0.25)'; g.beginPath(); g.ellipse(sx - 8 + r * 12, sy + HH - 1, 4, 1.4, 0, 0, 7); g.fill();
      g.strokeStyle = 'rgba(80,110,40,0.95)'; g.lineWidth = 1;
      for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(sx + 6 + k * 3, sy + HH + 5); g.lineTo(sx + 5 + k * 3 + (k % 2), sy + HH - 4 - r * 4); g.stroke(); }
    } else if (t === T.GRASS || t === T.BERRY || t === T.GOLD || t === T.STONE || t === T.FOREST || t === T.HILL) {
      const n = 3 + (r * 4 | 0);
      for (let k = 0; k < n; k++) {
        const px = sx - 14 + hash(x * 3 + k, y) * 28, py = sy + 9 + hash(x, y * 3 + k) * 14;
        g.strokeStyle = k % 2 ? 'rgba(60,96,30,0.45)' : 'rgba(170,200,100,0.35)'; g.lineWidth = 1;
        g.beginPath(); g.moveTo(px, py); g.lineTo(px - 1.5, py - 3.5); g.moveTo(px + 1, py); g.lineTo(px + 2.5, py - 3); g.stroke();
      }
      if (t === T.GRASS && r < 0.07) { g.fillStyle = ['#f0e070', '#e86a6a', '#f6f6f6', '#b07ae0'][(r * 60 | 0) % 4]; for (let k = 0; k < 3; k++) g.fillRect(sx - 6 + k * 4, sy + HH + (k % 2) * 3, 2, 2); }
      if (t === T.HILL) {
        g.fillStyle = 'rgba(255,255,220,0.13)'; g.beginPath(); g.ellipse(sx - 4, sy + HH - 2, 16, 6, 0, Math.PI, 0); g.fill();
        g.fillStyle = 'rgba(0,0,0,0.08)'; g.beginPath(); g.ellipse(sx + 4, sy + HH + 3, 16, 6, 0, 0, Math.PI); g.fill();
      }
    } else if (t === T.ROAD) { // packed earth with cobbles and wheel ruts
      this.roadDetail(g, x, y);
    } else if (t === T.BRIDGE) {
      const wet = (tt) => tt === T.SEA || tt === T.WATER || tt === T.FORD || tt === T.BRIDGE;
      const alongX = !wet(this.tile(x - 1, y)) || !wet(this.tile(x + 1, y)) || this.tile(x - 1, y) === T.BRIDGE || this.tile(x + 1, y) === T.BRIDGE;
      this.bridgeDeck(g, x, y, alongX);
    } else if (t === T.SAND) {
      g.fillStyle = 'rgba(160,140,90,0.35)'; for (let k = 0; k < 3; k++) g.fillRect(sx - 10 + hash(x + k, y) * 20, sy + 10 + hash(x, y + k) * 12, 2, 1);
    }
  }

  roadDetail(g, x, y) {
    const [, sy0] = iso(x + 0.5, y + 0.5); void sy0;
    for (let k = 0; k < 7; k++) {
      const [px, py] = iso(x + 0.15 + hash(x * 5 + k, y) * 0.7, y + 0.15 + hash(x, y * 5 + k) * 0.7);
      g.fillStyle = k % 2 ? 'rgba(120,104,80,0.75)' : 'rgba(205,190,160,0.8)'; g.beginPath(); g.ellipse(px, py, 3.4, 1.8, 0, 0, 7); g.fill();
    }
    g.strokeStyle = 'rgba(110,86,56,0.35)'; g.lineWidth = 1.6;
    for (const o of [0.36, 0.64]) { const a = iso(x + o, y), b = iso(x + o, y + 1), c = iso(x, y + o), d = iso(x + 1, y + o); g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.moveTo(...c); g.lineTo(...d); g.stroke(); }
  }
  bridgeDeck(g, x, y, alongX) {
    const P = (a, b) => alongX ? iso(x + a, y + b) : iso(x + b, y + a); // a: along the bridge, b: across
    g.fillStyle = 'rgba(20,40,60,0.35)'; // shadow on the water
    { const q = [P(0, 0.12), P(1, 0.12), P(1, 0.98), P(0, 0.98)]; g.beginPath(); g.moveTo(...q[0]); for (const v of q) g.lineTo(...v); g.closePath(); g.fill(); }
    for (let k = 0; k < 7; k++) { // planks
      const a0 = k / 7, a1 = (k + 0.86) / 7, q = [P(a0, 0.1), P(a1, 0.1), P(a1, 0.9), P(a0, 0.9)];
      g.fillStyle = ['#9a6a3c', '#a87648', '#8f6034'][(k + x + y) % 3]; g.beginPath(); g.moveTo(...q[0]); for (const v of q) g.lineTo(...v); g.closePath(); g.fill();
    }
    g.strokeStyle = '#5a3a1e'; g.lineWidth = 2;
    for (const b of [0.1, 0.9]) { // rails on posts
      const a = P(0, b), c = P(1, b); g.beginPath(); g.moveTo(a[0], a[1] - 7); g.lineTo(c[0], c[1] - 7); g.stroke();
      for (const t of [0.05, 0.95]) { const q = P(t, b); g.beginPath(); g.moveTo(q[0], q[1]); g.lineTo(q[0], q[1] - 8); g.stroke(); }
    }
  }

  drawMountain(g, x, y) {
    const [cx, cy] = iso(x + 0.5, y + 0.5);
    const r = hash(x * 3, y * 5), r2 = hash(y * 7, x * 2);
    const peaks = r2 > 0.5 ? 2 : 1;
    for (let k = 0; k < peaks; k++) {
      const h = (peaks === 2 && k === 0 ? 14 : 20) + r * 22;
      const bx = cx + (peaks === 2 ? (k ? 8 : -10) : 0), by = cy + (peaks === 2 ? (k ? 4 : -2) : 0);
      const w = peaks === 2 ? 22 : HW;
      const px = bx + (r - 0.5) * 8, py = by - h;
      g.fillStyle = rgb([134, 124, 110], 0.92 + r * 0.12);
      g.beginPath(); g.moveTo(bx - w, by); g.lineTo(px, py); g.lineTo(bx + w, by); g.lineTo(bx, by + HH * (w / HW)); g.closePath(); g.fill();
      g.fillStyle = 'rgba(30,20,10,0.22)';
      g.beginPath(); g.moveTo(px, py); g.lineTo(bx + w, by); g.lineTo(bx, by + HH * (w / HW)); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 1; g.beginPath(); g.moveTo(px, py); g.lineTo(bx - w * 0.5, by - h * 0.2); g.stroke();
      if (h > 28) { // snow cap
        g.fillStyle = '#f4f6fa';
        g.beginPath(); g.moveTo(px, py); g.lineTo(px - 8, py + 10); g.lineTo(px - 3, py + 8); g.lineTo(px + 1, py + 12); g.lineTo(px + 5, py + 8); g.lineTo(px + 8, py + 10); g.closePath(); g.fill();
        g.fillStyle = 'rgba(160,180,210,0.5)'; g.beginPath(); g.moveTo(px, py); g.lineTo(px + 8, py + 10); g.lineTo(px + 5, py + 8); g.closePath(); g.fill();
      }
    }
  }

  // ---------- cached sprites ----------
  sprite(key, w, h, ax, ay, draw) {
    let s = this.sprites.get(key);
    if (!s) {
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const g = cv.getContext('2d'); g.translate(ax, ay); draw(g);
      s = { cv, ax, ay }; this.sprites.set(key, s);
    }
    return s;
  }
  tree(variant, conifer, fr = 0) {
    return this.sprite('tree' + variant + conifer + fr, 56, 72, 28, 64, g => {
      const sk = Math.sin(fr / 4 * Math.PI * 2) * 0.04;
      g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(4, 0, 15, 5.5, 0, 0, 7); g.fill();
      g.fillStyle = '#4e331c'; g.fillRect(-2.5, -16, 5, 16); g.fillStyle = '#6e4a2a'; g.fillRect(-2.5, -16, 2, 16);
      g.transform(1, 0, sk, 1, 0, 0);
      if (conifer) {
        const c = [[30, 74, 42], [40, 92, 50], [56, 112, 62]];
        for (let k = 0; k < 4; k++) {
          const top = -58 + k * 11, bot = -24 + k * 7, w = 9 + k * 3;
          g.fillStyle = rgb(c[0], 0.95 + variant * 0.04);
          g.beginPath(); g.moveTo(0, top); g.lineTo(-w, bot); g.lineTo(w, bot); g.closePath(); g.fill();
          g.fillStyle = rgb(c[2], 0.95 + variant * 0.04);
          g.beginPath(); g.moveTo(0, top); g.lineTo(-w, bot); g.lineTo(-w * 0.2, bot - 2); g.closePath(); g.fill();
        }
        g.strokeStyle = 'rgba(20,40,20,0.5)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, -58); g.lineTo(15, -3 - 18); g.stroke();
      } else {
        const blobs = [[0, -32, 15], [-10, -25, 10], [10, -25, 10], [-5, -42, 10], [6, -40, 10], [0, -22, 9]];
        g.fillStyle = 'rgba(25,50,15,0.55)'; blobs.forEach(([bx, by, br]) => { g.beginPath(); g.arc(bx + variant + 1.5, by + 1.5, br + 1, 0, 7); g.fill(); });
        const pal = [[50, 100, 34], [66, 122, 42], [84, 142, 50], [104, 160, 58]];
        blobs.forEach(([bx, by, br], k) => { g.fillStyle = rgb(pal[k % 3], 0.92 + variant * 0.05); g.beginPath(); g.arc(bx + variant, by, br, 0, 7); g.fill(); });
        blobs.forEach(([bx, by, br]) => { g.fillStyle = rgba(pal[3], 0.55); g.beginPath(); g.arc(bx + variant - br * 0.35, by - br * 0.35, br * 0.45, 0, 7); g.fill(); });
        if (variant === 2) { g.fillStyle = '#c84a3a'; [[-6, -30], [5, -36], [8, -24], [-9, -22]].forEach(([fx, fy]) => g.fillRect(fx, fy, 2, 2)); } // fruit tree
      }
    });
  }
  rock(kind) {
    return this.sprite('rock' + kind, 56, 40, 28, 30, g => {
      const c = kind === 'g' ? ['#8a7a50', '#e8c43a', '#fff0a0'] : ['#7d7d7d', '#a9a9a9', '#d4d4d4'];
      g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(0, 0, 20, 7, 0, 0, 7); g.fill();
      [[-9, -4, 9], [6, -5, 10], [-1, -11, 9], [10, -1, 6]].forEach(([x, y, r]) => {
        g.fillStyle = c[0]; g.beginPath(); g.moveTo(x - r, y + 3); g.lineTo(x - r * 0.6, y - r); g.lineTo(x + r * 0.5, y - r * 1.1); g.lineTo(x + r, y + 3); g.closePath(); g.fill();
        g.fillStyle = c[1]; g.beginPath(); g.moveTo(x - r * 0.6, y - r); g.lineTo(x + r * 0.5, y - r * 1.1); g.lineTo(x + r * 0.3, y - 1); g.lineTo(x - r * 0.4, y); g.closePath(); g.fill();
        if (kind === 'g') { g.fillStyle = c[2]; g.fillRect(x - 1, y - r * 0.7, 2, 2); }
      });
    });
  }
  bush() {
    return this.sprite('bush', 40, 32, 20, 26, g => {
      g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(0, 0, 13, 5, 0, 0, 7); g.fill();
      g.fillStyle = '#3f7a2a'; g.beginPath(); g.arc(-5, -7, 8, 0, 7); g.arc(5, -7, 8, 0, 7); g.arc(0, -12, 8, 0, 7); g.fill();
      g.fillStyle = '#c8284a';
      [[-7, -8], [-2, -13], [4, -9], [7, -5], [0, -5], [-4, -16], [5, -15]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 1.8, 0, 7); g.fill(); });
    });
  }

  // object for a resource tile → {s, x, y, depth}
  resObject(x, y) {
    const t = this.tile(x, y);
    const [sx, sy] = iso(x + 0.5, y + 0.5);
    if (t === T.FOREST) {
      const hl = this.tile(x, y + 1) === T.MOUNTAIN || hash(x, y * 2) > 0.8;
      return { s: this.tree((hash(x, y) * 3) | 0, hl ? 1 : 0, this.hi && !this.far ? (this.time * 0.9 + hash(x, y) * 4 | 0) % 4 : 0), x: sx + (hash(y, x) - 0.5) * 10, y: sy + 6 };
    }
    if (t === T.GOLD) return { s: this.rock('g'), x: sx, y: sy + 4 };
    if (t === T.STONE) return { s: this.rock('s'), x: sx, y: sy + 4 };
    if (t === T.BERRY) return { s: this.bush(), x: sx, y: sy + 4 };
    return null;
  }

  // ---------- buildings ----------
  drawBuilding(g, b, color, sel) {
    const s = b.size, x = b.x, y = b.y;
    const P = (a, c) => iso(a, c);
    const done = b.progress >= 100;
    if (sel) {
      const [t, r, bt, l] = [P(x, y), P(x + s, y), P(x + s, y + s), P(x, y + s)];
      g.strokeStyle = '#fff'; g.lineWidth = 2; g.setLineDash([6, 4]);
      g.beginPath(); g.moveTo(...t); g.lineTo(...r); g.lineTo(...bt); g.lineTo(...l); g.closePath(); g.stroke(); g.setLineDash([]);
    }
    if (b.type === '_sel') return;
    if (b.type === 'moat' && !done) { const [cx, cy] = iso(x + 0.5, y + 0.5), p = b.progress / 100; g.fillStyle = `rgba(90,60,34,${0.35 + p * 0.5})`; g.beginPath(); g.ellipse(cx, cy, 6 + p * 18, 3 + p * 8, 0, 0, 7); g.fill(); g.strokeStyle = '#6a4424'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx + 10, cy - 2); g.lineTo(cx + 16, cy - 12); g.stroke(); return; } // a ditch being dug, a spade
    if (b.type === 'road' || b.type === 'bridge') { // foundations (finished ones turn into ground tiles); done = icon
      const [t, r, bt, l] = this.corners(x, y, 1, 0.04);
      if (done) {
        g.fillStyle = b.type === 'road' ? rgb(BASE[T.ROAD]) : rgb(BASE[T.WATER]); g.beginPath(); g.moveTo(...t); g.lineTo(...r); g.lineTo(...bt); g.lineTo(...l); g.closePath(); g.fill();
        if (b.type === 'road') this.roadDetail(g, x, y); else this.bridgeDeck(g, x, y, true);
        return;
      }
      g.strokeStyle = 'rgba(255,240,200,0.7)'; g.lineWidth = 1.2; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(...t); g.lineTo(...r); g.lineTo(...bt); g.lineTo(...l); g.closePath(); g.stroke(); g.setLineDash([]);
      const [cx, cy] = iso(x + 0.5, y + 0.5), p = b.progress / 100;
      if (b.type === 'road') { g.fillStyle = '#9a9080'; for (let k = 0; k < 3 + p * 6; k++) { g.beginPath(); g.ellipse(cx - 10 + hash(k, 3) * 20, cy - 4 + hash(3, k) * 8, 3, 1.8, 0, 0, 7); g.fill(); } }
      else { g.strokeStyle = '#6a4424'; g.lineWidth = 2.5; for (const [ox, oy] of [[-10, 0], [10, 0], [0, -5], [0, 5]]) { g.beginPath(); g.moveTo(cx + ox, cy + oy); g.lineTo(cx + ox, cy + oy - 6 - p * 6); g.stroke(); } }
      return;
    }
    if (b.type === 'tunnelout' && !done) { // 2.5: the exit is being dug: a growing dirt heap with shovels
      const [cx, cy] = P(x + s / 2, y + s / 2), p = b.progress / 100;
      g.fillStyle = '#4a3420'; g.beginPath(); g.ellipse(cx, cy + 2, 12 + p * 16, 6 + p * 8, 0, 0, 7); g.fill();
      g.fillStyle = '#7a5a36'; g.beginPath(); g.moveTo(cx + 6, cy + 4); g.quadraticCurveTo(cx + 18, cy - 6 - p * 14, cx + 30, cy + 4); g.closePath(); g.fill();
      g.strokeStyle = '#5a3a1e'; g.lineWidth = 2; for (const [ox, a] of [[-14, -0.4], [-4, 0.3]]) { g.beginPath(); g.moveTo(cx + ox, cy - 2); g.lineTo(cx + ox + Math.sin(a) * 14, cy - 2 - Math.cos(a) * 14); g.stroke(); }
      g.strokeStyle = 'rgba(255,240,200,0.6)'; g.lineWidth = 1.2; g.setLineDash([4, 3]); { const [t, r, bt, l] = this.corners(x, y, s, 0.04); g.beginPath(); g.moveTo(...t); g.lineTo(...r); g.lineTo(...bt); g.lineTo(...l); g.closePath(); g.stroke(); } g.setLineDash([]);
      return;
    }
    if (!done) { if (WALLS.has(b.type)) this.drawWall(g, b, color, true); else this.drawScaffold(g, b, color); return; }
    if (WALLS.has(b.type)) { this.drawWall(g, b, color, false); return; }
    switch (b.type) {
      case 'church': { // Georgian cross-dome church
        this.box(g, x, y, s, 0.3, 30, '#e8dcbf', '#e0d3b4', '#c2b492');
        const [, , , ll] = this.corners(x, y, s, 0.3);
        g.strokeStyle = 'rgba(150,120,80,0.55)'; g.lineWidth = 1.2; { const [, r, b, l] = this.corners(x, y, s, 0.3); g.beginPath(); g.moveTo(l[0], l[1] - 24); g.lineTo(b[0], b[1] - 24); g.lineTo(r[0], r[1] - 24); g.stroke(); }
        for (const side of ['L', 'R']) for (const f of [0.25, 0.75]) this.win(g, x, y, s, 0.3, side, f, 10, 3, 8, false);
        this.door(g, x, y, s, 0.3, 'R', 0.5, 7, 12);
        this.pyramid(g, x, y, s, 0.22, 30, 6, '#8d9480', '#6f7564');
        const [cx, cy] = P(x + s / 2, y + s / 2);
        this.drum(g, cx, cy - 52, 13, 24, '#ece0c4', '#c8ba98');
        this.cone(g, cx, cy - 76, 13, 24, '#6c7a6a', '#56634f');
        g.fillStyle = '#f0cc50'; g.fillRect(cx - 1, cy - 112, 2, 13); g.fillRect(cx - 4.5, cy - 108, 9, 2);
        // cypress by the church
        const [kx, ky] = this.facePt(x, y, s, 0.05, 'L', 0.12);
        g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(kx + 2, ky, 6, 2.5, 0, 0, 7); g.fill();
        g.fillStyle = '#2f5a2a'; g.beginPath(); g.ellipse(kx, ky - 16, 5, 17, 0, 0, 7); g.fill(); g.fillStyle = '#3f7236'; g.beginPath(); g.ellipse(kx - 1.5, ky - 18, 2.2, 13, 0, 0, 7); g.fill();
        void ll;
        break;
      }
      case 'port': { // პორტი: stone quay, timber warehouse, crane, and a jetty out over the water
        const ws = b.wside || 0; // which side the water is on: 0 +x, 1 -x, 2 +y, 3 -y
        const J = (a, c) => ws === 0 ? P(x + s + a - 0.4, y + c) : ws === 1 ? P(x - a + 0.4, y + c) : ws === 2 ? P(x + c, y + s + a - 0.4) : P(x + c, y - a + 0.4); // a: out over the water, c: across
        // jetty (planks on posts)
        g.fillStyle = 'rgba(10,30,50,0.35)'; { const q = [J(0, 1.05), J(1.9, 1.05), J(1.9, 2.0), J(0, 2.0)]; g.beginPath(); g.moveTo(q[0][0], q[0][1] + 4); for (const v of q) g.lineTo(v[0], v[1] + 4); g.fill(); }
        for (let k = 0; k < 9; k++) { const a0 = k * 0.21, a1 = a0 + 0.18, q = [J(a0, 1.1), J(a1, 1.1), J(a1, 1.95), J(a0, 1.95)]; g.fillStyle = ['#9a6a3c', '#a87648', '#8f6034'][k % 3]; g.beginPath(); g.moveTo(...q[0]); for (const v of q) g.lineTo(...v); g.fill(); }
        g.strokeStyle = '#4a2e16'; g.lineWidth = 2.2; for (const a of [0.5, 1.2, 1.85]) for (const c of [1.1, 1.95]) { const [px, py] = J(a, c); g.beginPath(); g.moveTo(px, py); g.lineTo(px, py + 7); g.stroke(); }
        { const [bx, by] = J(1.45, 2.35); // a little boat tied up
          g.fillStyle = '#6a4424'; g.beginPath(); g.ellipse(bx, by, 11, 4, 0, 0, Math.PI); g.fill(); g.fillStyle = '#8a5a30'; g.beginPath(); g.ellipse(bx, by - 1, 11, 3.2, 0, 0, 7); g.fill(); g.fillStyle = '#5a3a1e'; g.beginPath(); g.ellipse(bx, by - 1, 8, 2, 0, 0, 7); g.fill(); }
        // quay and warehouse
        this.box(g, x, y, s, 0.08, 6, '#b8ad96', '#a39882', '#8a806c');
        this.box(g, x + 0.2, y + 0.2, 1.7, 0.08, 26, '#a87a4a', '#946a3e', '#7a5530', 'plank');
        this.pyramid(g, x + 0.2, y + 0.2, 1.7, 0.0, 26, 14, color, shade(color, 0.7));
        // crates, barrels, nets
        const [cx, cy] = P(x + 2.2, y + 2.2);
        g.fillStyle = '#8a5a2a'; g.fillRect(cx - 12, cy - 9, 9, 8); g.fillStyle = '#a87040'; g.fillRect(cx - 12, cy - 11, 9, 2.5);
        g.fillStyle = '#7a4a22'; g.beginPath(); g.ellipse(cx + 4, cy - 4, 4, 5, 0, 0, 7); g.fill(); g.strokeStyle = '#3a2a1a'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(cx, cy - 5); g.lineTo(cx + 8, cy - 5); g.stroke();
        g.strokeStyle = 'rgba(220,210,180,0.7)'; g.lineWidth = 0.7; for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(cx + 10 + k * 2, cy - 14); g.lineTo(cx + 12 + k * 2, cy - 2); g.stroke(); }
        // crane over the jetty
        const [kx, ky] = P(x + 2.4, y + 0.6), [hx, hy] = J(0.7, 1.5);
        g.strokeStyle = '#5a3a1e'; g.lineWidth = 3; g.beginPath(); g.moveTo(kx, ky); g.lineTo(kx, ky - 44); g.lineTo(hx, hy - 40); g.stroke();
        g.strokeStyle = '#2a1e12'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(hx, hy - 40); g.lineTo(hx, hy - 16); g.stroke();
        g.fillStyle = '#8a5a2a'; g.fillRect(hx - 4, hy - 16, 8, 6);
        this.flag(g, ...this.corners(x, y, s, 0.2)[0], 30, color);
        break;
      }
      case 'market': { // ბაზარი: open stalls with striped awnings around a well
        this.box(g, x, y, s, 0.35, 10, '#c8b48a', '#b8a47a', '#988458');
        const [cx, cy] = P(x + s / 2, y + s / 2);
        const stall = (px, py, col) => {
          g.fillStyle = '#7a5230'; g.fillRect(px - 9, py - 18, 2, 14); g.fillRect(px + 7, py - 18, 2, 14);
          for (let k = 0; k < 4; k++) { g.fillStyle = k % 2 ? '#f2ead8' : col; g.beginPath(); g.moveTo(px - 11 + k * 5.5, py - 18); g.lineTo(px - 5.5 + k * 5.5, py - 18); g.lineTo(px - 4.5 + k * 5.5, py - 23); g.lineTo(px - 10 + k * 5.5, py - 23); g.fill(); }
          g.fillStyle = ['#c84a3a', '#e8c43a', '#6a9a3a'][Math.abs(px | 0) % 3]; g.fillRect(px - 6, py - 9, 12, 4);
        };
        const [l, b2, r] = [this.corners(x, y, s, 0.5)[3], this.corners(x, y, s, 0.5)[2], this.corners(x, y, s, 0.5)[1]];
        stall((l[0] + cx) / 2, (l[1] + cy) / 2 - 4, color); stall((r[0] + cx) / 2, (r[1] + cy) / 2 - 4, '#c84a3a'); stall((b2[0] + cx) / 2, (b2[1] + cy) / 2, '#3a7ac8');
        g.fillStyle = '#8a8a8a'; g.beginPath(); g.ellipse(cx, cy - 10, 7, 3.5, 0, 0, 7); g.fill(); g.fillStyle = '#3a6a9a'; g.beginPath(); g.ellipse(cx, cy - 10.5, 5, 2.2, 0, 0, 7); g.fill();
        this.flag(g, ...this.corners(x, y, s, 0.3)[0], 34, color);
        break;
      }
      case 'fortress': { // ციხე-სიმაგრე (2.1 redesign): curtain wall, round corner towers with red cones, a real keep in the middle
        const cs = this.corners(x, y, s, 0.12);
        const tower = (tx, ty, h) => { // round tower: shaded drum, crenel ring, red cone, arrow slit
          const r = 9;
          const gr = g.createLinearGradient(tx - r, 0, tx + r, 0); gr.addColorStop(0, '#cbbf9f'); gr.addColorStop(0.55, '#b3a585'); gr.addColorStop(1, '#8c7f62');
          g.fillStyle = gr; g.fillRect(tx - r, ty - h, r * 2, h); g.beginPath(); g.ellipse(tx, ty, r, r * 0.5, 0, 0, Math.PI); g.fill();
          g.fillStyle = '#d6cbab'; g.beginPath(); g.ellipse(tx, ty - h, r + 1.5, (r + 1.5) * 0.5, 0, 0, 7); g.fill();
          g.fillStyle = '#9d916f'; for (let k = -2; k <= 2; k++) g.fillRect(tx + k * 4 - 1.5, ty - h - 5 + Math.abs(k) * 0.8, 3, 5);
          g.fillStyle = '#9a2a20'; g.beginPath(); g.moveTo(tx - r - 2, ty - h - 3); g.lineTo(tx, ty - h - 24); g.lineTo(tx + r + 2, ty - h - 3); g.closePath(); g.fill();
          g.fillStyle = '#c0392b'; g.beginPath(); g.moveTo(tx - r - 2, ty - h - 3); g.lineTo(tx, ty - h - 24); g.lineTo(tx, ty - h - 3); g.closePath(); g.fill();
          g.fillStyle = '#2a2420'; g.fillRect(tx - 1.2, ty - h * 0.6, 2.4, 7);
        };
        tower(cs[0][0], cs[0][1], 46); // back tower first
        this.box(g, x, y, s, 0.12, 26, '#c9bd9c', '#b8ab8a', '#968a6c');
        this.crenels(g, x, y, s, 0.12, 26, '#ab9f7f');
        // the keep: a square tower with a hipped roof and the owner's banner
        this.box(g, x + 1.15, y + 1.15, 1.7, 0, 58, '#d2c6a4', '#c0b391', '#9c9072');
        this.crenels(g, x + 1.15, y + 1.15, 1.7, 0, 58, '#b5a986');
        this.pyramid(g, x + 1.15, y + 1.15, 1.7, 0, 58, 20, '#8a2e24', '#6e231b');
        const [kx, ky] = P(x + 2, y + 2);
        g.fillStyle = '#2a2420'; g.fillRect(kx - 9, ky - 44, 3, 7); g.fillRect(kx + 6, ky - 44, 3, 7);
        this.flag(g, kx, ky - 86, 20, color);
        tower(cs[1][0], cs[1][1], 46); tower(cs[3][0], cs[3][1], 46);
        // gate: arch with a portcullis on the front face
        const [gx, gy] = this.facePt(x, y, s, 0.12, 'L', 0.5);
        g.fillStyle = '#2a1e14'; g.beginPath(); g.moveTo(gx - 8, gy); g.lineTo(gx - 8, gy - 13); g.quadraticCurveTo(gx, gy - 22, gx + 8, gy - 13); g.lineTo(gx + 8, gy); g.fill();
        g.strokeStyle = '#6a6a70'; g.lineWidth = 1; for (let k = -6; k <= 6; k += 3) { g.beginPath(); g.moveTo(gx + k, gy - 1); g.lineTo(gx + k, gy - 15 + Math.abs(k) * 0.5); g.stroke(); }
        tower(cs[2][0], cs[2][1], 46); // front tower last
        break;
      }
      case 'lighthouse': { // 2.3 შუქურა: rocky base, tall red-and-white tower, gallery and lantern room (the beam is drawn per frame)
        const [cx, cy] = P(x + s / 2, y + s / 2);
        g.fillStyle = '#7c7468'; g.beginPath(); g.ellipse(cx, cy, 46, 22, 0, 0, 7); g.fill(); // rocks
        g.fillStyle = '#958c7e'; for (const [ox, oy, r] of [[-30, 2, 12], [26, 4, 11], [-8, 12, 13], [14, -10, 10], [-22, -8, 9]]) { g.beginPath(); g.ellipse(cx + ox, cy + oy, r, r * 0.55, 0, 0, 7); g.fill(); }
        g.fillStyle = '#b8ad98'; g.beginPath(); g.ellipse(cx, cy - 2, 26, 12, 0, 0, 7); g.fill(); // stone footing
        const H = 112, r0 = 15, r1 = 10;
        for (let k = 0; k < 6; k++) { // stripes, wider at the bottom
          const a = k / 6, b2 = (k + 1) / 6, ya = cy - 4 - H * a, yb = cy - 4 - H * b2, ra = r0 + (r1 - r0) * a, rb = r0 + (r1 - r0) * b2;
          const gr = g.createLinearGradient(cx - ra, 0, cx + ra, 0); const c1 = k % 2 ? '#f2efe6' : '#c0392b', c2 = k % 2 ? '#b9b3a4' : '#7e2219';
          gr.addColorStop(0, c1); gr.addColorStop(0.6, c1); gr.addColorStop(1, c2); g.fillStyle = gr;
          g.beginPath(); g.moveTo(cx - ra, ya); g.lineTo(cx - rb, yb); g.lineTo(cx + rb, yb); g.lineTo(cx + ra, ya); g.closePath(); g.fill();
        }
        g.fillStyle = '#2a2420'; g.fillRect(cx - 3, cy - 18, 6, 12); g.fillRect(cx - 2, cy - 60, 4, 7); // door, window
        const ty = cy - 4 - H;
        g.fillStyle = '#3a3a40'; g.beginPath(); g.ellipse(cx, ty, 16, 6, 0, 0, 7); g.fill(); // gallery
        g.strokeStyle = '#2a2a30'; g.lineWidth = 1; for (let k = -14; k <= 14; k += 4) { g.beginPath(); g.moveTo(cx + k, ty - 1); g.lineTo(cx + k, ty - 7); g.stroke(); }
        g.fillStyle = 'rgba(255,236,170,0.85)'; g.fillRect(cx - 7, ty - 22, 14, 16); // lantern glass
        g.strokeStyle = '#2a2a30'; g.lineWidth = 1.4; g.strokeRect(cx - 7, ty - 22, 14, 16); g.beginPath(); g.moveTo(cx, ty - 22); g.lineTo(cx, ty - 6); g.stroke();
        g.fillStyle = '#9a2a20'; g.beginPath(); g.moveTo(cx - 10, ty - 22); g.lineTo(cx, ty - 34); g.lineTo(cx + 10, ty - 22); g.closePath(); g.fill(); // roof
        g.fillStyle = '#d8b850'; g.beginPath(); g.arc(cx, ty - 35, 2, 0, 7); g.fill();
        if (this._anch) this._anch.push({ k: 'beam', x: cx, y: ty - 14 });
        break;
      }
      case 'royalstable': { // 2.6 სამეფო თავლა: whitewashed stone hall with golden trim, a blue-green roof, arched stalls with horses, a cupola with a weathervane and a banner
        this.box(g, x + 0.1, y + 0.4, 2.8, 0, 24, '#ece2c8', '#d8ccae', '#b9aa88');
        this.pyramid(g, x + 0.1, y + 0.4, 2.8, 0, 24, 18, '#2f6f78', '#22535a');
        const [rx, ry] = P(x + 1.5, y + 1.8);
        g.strokeStyle = '#e8b83c'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(rx - 24, ry - 48); g.lineTo(rx + 24, ry - 48); g.stroke(); // golden ridge
        g.fillStyle = '#d8ccae'; g.fillRect(rx - 5, ry - 62, 10, 15); g.fillStyle = '#2f6f78'; g.beginPath(); g.moveTo(rx - 7, ry - 62); g.lineTo(rx, ry - 74); g.lineTo(rx + 7, ry - 62); g.closePath(); g.fill(); // cupola
        g.strokeStyle = '#e8b83c'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(rx, ry - 74); g.lineTo(rx, ry - 82); g.moveTo(rx - 4, ry - 80); g.lineTo(rx + 4, ry - 80); g.stroke(); // weathervane
        for (let k = 0; k < 3; k++) { const [hx, hy] = this.facePt(x + 0.1, y + 0.4, 2.8, 0, 'L', 0.2 + k * 0.3);
          g.fillStyle = '#3a2416'; g.beginPath(); g.moveTo(hx - 5, hy - 4); g.lineTo(hx - 5, hy - 15); g.arc(hx, hy - 15, 5, Math.PI, 0); g.lineTo(hx + 5, hy - 4); g.closePath(); g.fill(); // arched stall
          g.strokeStyle = '#e8b83c'; g.lineWidth = 1; g.beginPath(); g.arc(hx, hy - 15, 6, Math.PI, 0); g.stroke();
          g.fillStyle = ['#6a4a2e', '#f2ece0', '#2a1a12'][k]; g.beginPath(); g.ellipse(hx, hy - 13, 3.2, 4.4, 0.25, 0, 7); g.fill(); g.fillRect(hx + 1, hy - 18, 2.4, 4); } // horse heads
        const [fx, fy] = P(x + 2.9, y + 0.5); this.flag(g, fx, fy, 38, color);
        const [hx2, hy2] = P(x + 0.4, y + 3.1); g.fillStyle = '#d8b050'; g.beginPath(); g.ellipse(hx2, hy2 - 3, 6, 3, 0, 0, 7); g.fill(); g.fillStyle = '#b8903a'; g.beginPath(); g.ellipse(hx2 + 6, hy2 - 6, 5, 2.6, 0, 0, 7); g.fill(); // hay bales
        break;
      }
      case 'tunnel': case 'tunnelout': { // 2.5 გვირაბი: a grassy mound with a stone arch, timber props and a torch (the exit: a timber-framed shaft)
        const [cx, cy] = P(x + s / 2, y + s / 2), out = b.type === 'tunnelout';
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(cx, cy + 3, 34, 16, 0, 0, 7); g.fill();
        g.fillStyle = '#6a5a3a'; g.beginPath(); g.ellipse(cx, cy, 31, 15, 0, 0, 7); g.fill(); // dirt
        if (!out) { // mound
          g.fillStyle = '#5f7a3a'; g.beginPath(); g.moveTo(cx - 30, cy + 2); g.quadraticCurveTo(cx - 20, cy - 34, cx + 4, cy - 30); g.quadraticCurveTo(cx + 28, cy - 26, cx + 30, cy + 2); g.closePath(); g.fill();
          g.fillStyle = '#7a9a4a'; g.beginPath(); g.moveTo(cx - 24, cy - 6); g.quadraticCurveTo(cx - 16, cy - 30, cx + 2, cy - 27); g.quadraticCurveTo(cx - 10, cy - 20, cx - 24, cy - 6); g.fill();
          g.fillStyle = '#9a9080'; g.beginPath(); g.moveTo(cx - 15, cy + 6); g.lineTo(cx - 15, cy - 10); g.arc(cx, cy - 10, 15, Math.PI, 0); g.lineTo(cx + 15, cy + 6); g.closePath(); g.fill(); // stone arch
          g.strokeStyle = '#6e665a'; g.lineWidth = 1; for (let k = 0; k < 7; k++) { const a = Math.PI + k / 6 * Math.PI; g.beginPath(); g.moveTo(cx + Math.cos(a) * 9, cy - 10 + Math.sin(a) * 9); g.lineTo(cx + Math.cos(a) * 15, cy - 10 + Math.sin(a) * 15); g.stroke(); }
          g.fillStyle = '#14100a'; g.beginPath(); g.moveTo(cx - 9, cy + 6); g.lineTo(cx - 9, cy - 10); g.arc(cx, cy - 10, 9, Math.PI, 0); g.lineTo(cx + 9, cy + 6); g.closePath(); g.fill(); // the dark mouth
          g.fillStyle = '#3a2a1a'; g.fillRect(cx - 1, cy - 30, 2, 8); g.fillStyle = color; g.fillRect(cx + 1, cy - 30, 9, 6); // small owner pennant
        } else { // shaft with a timber frame and a ladder
          g.fillStyle = '#14100a'; g.beginPath(); g.ellipse(cx, cy, 16, 8, 0, 0, 7); g.fill();
          g.strokeStyle = '#7a5230'; g.lineWidth = 3; g.beginPath(); g.ellipse(cx, cy, 18, 9, 0, 0, 7); g.stroke();
          g.strokeStyle = '#8a6238'; g.lineWidth = 2.5; for (const ox of [-14, 14]) { g.beginPath(); g.moveTo(cx + ox, cy); g.lineTo(cx + ox * 0.6, cy - 26); g.stroke(); }
          g.beginPath(); g.moveTo(cx - 10, cy - 24); g.lineTo(cx + 10, cy - 24); g.stroke(); // windlass beam
          g.strokeStyle = '#c8a46a'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(cx, cy - 24); g.lineTo(cx, cy - 4); g.stroke();
          g.fillStyle = '#7a5a36'; g.beginPath(); g.moveTo(cx + 14, cy + 8); g.quadraticCurveTo(cx + 24, cy - 4, cx + 32, cy + 6); g.closePath(); g.fill(); // spoil heap
          g.fillStyle = color; g.fillRect(cx - 9, cy - 30, 7, 5);
        }
        const [tx, ty] = P(x + s - 0.25, y + 0.4); g.fillStyle = '#5a3a1e'; g.fillRect(tx - 1, ty - 18, 2, 18); g.fillStyle = '#ffb030'; g.beginPath(); g.ellipse(tx, ty - 21, 3, 4.5, 0, 0, 7); g.fill(); g.fillStyle = '#fff0a0'; g.beginPath(); g.ellipse(tx, ty - 20, 1.4, 2.2, 0, 0, 7); g.fill(); // torch
        break;
      }
      case 'royalflag': { // 2.5 სამეფო დროშა: a stone plinth, a tall gilded pole and a big white flag with the five red crosses
        const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(cx, cy + 2, 13, 6, 0, 0, 7); g.fill();
        g.fillStyle = '#a49a88'; g.beginPath(); g.moveTo(cx - 11, cy); g.lineTo(cx, cy - 5); g.lineTo(cx + 11, cy); g.lineTo(cx + 11, cy - 6); g.lineTo(cx, cy - 11); g.lineTo(cx - 11, cy - 6); g.closePath(); g.fill();
        g.fillStyle = '#c4baa6'; g.beginPath(); g.moveTo(cx - 11, cy - 6); g.lineTo(cx, cy - 11); g.lineTo(cx + 11, cy - 6); g.lineTo(cx, cy - 1); g.closePath(); g.fill();
        g.fillStyle = '#c8a040'; g.fillRect(cx - 1.5, cy - 74, 3, 66); g.beginPath(); g.arc(cx, cy - 76, 3, 0, 7); g.fill(); // gilded pole
        const fx = cx + 1.5, fy = cy - 72, fw = 30, fh = 20;
        g.fillStyle = '#f4f0e8'; g.fillRect(fx, fy, fw, fh);
        g.fillStyle = '#c8202a'; g.fillRect(fx + fw / 2 - 2, fy, 4, fh); g.fillRect(fx, fy + fh / 2 - 2, fw, 4);
        for (const [qx, qy] of [[fw / 4, fh / 4], [fw * 3 / 4, fh / 4], [fw / 4, fh * 3 / 4], [fw * 3 / 4, fh * 3 / 4]]) { g.fillRect(fx + qx - 0.8, fy + qy - 3, 1.6, 6); g.fillRect(fx + qx - 3, fy + qy - 0.8, 6, 1.6); }
        g.strokeStyle = color; g.lineWidth = 2; g.strokeRect(fx, fy, fw, fh); // owner's colour border
        break;
      }
      case 'dragonnest': { // 2.6 დრაკონის ბუდე: a volcanic lair - cracked scorched ground with glowing lava veins, jagged black rocks, a huge egg, bones, a gold hoard and rising embers (the dragon itself is drawn per frame)
        const [cx, cy] = P(x + s / 2, y + s / 2), tm = this.time, gl = 0.6 + 0.4 * Math.sin(tm * 2.4 + b.id);
        g.fillStyle = '#2a211b'; g.beginPath(); g.ellipse(cx, cy, 54, 26, 0, 0, 7); g.fill();
        g.fillStyle = '#4a3a2e'; g.beginPath(); g.ellipse(cx, cy, 42, 19, 0, 0, 7); g.fill();
        g.strokeStyle = `rgba(255,${110 + gl * 60 | 0},30,${0.55 + gl * 0.4})`; g.lineWidth = 2; g.lineJoin = 'round'; // lava cracks
        for (const pts of [[-34, 2, -20, 6, -10, 2, 0, 8], [8, -10, 18, -4, 26, -8, 36, 0], [-8, -12, -2, -6, -12, -2], [4, 12, 14, 8, 24, 12]]) { g.beginPath(); g.moveTo(cx + pts[0], cy + pts[1]); for (let k = 2; k < pts.length; k += 2) g.lineTo(cx + pts[k], cy + pts[k + 1]); g.stroke(); }
        for (let k = 0; k < 13; k++) { const a = k / 13 * 6.283 + 0.2, rx = cx + Math.cos(a) * 46, ry = cy + Math.sin(a) * 22, hh = 10 + (k % 3) * 5; g.fillStyle = k % 2 ? '#2e2a28' : '#443e3a'; g.beginPath(); g.moveTo(rx - 7, ry + 3); g.lineTo(rx - 2, ry - hh); g.lineTo(rx + 7, ry + 3); g.closePath(); g.fill(); g.fillStyle = 'rgba(255,120,40,0.35)'; g.beginPath(); g.moveTo(rx - 2, ry - hh); g.lineTo(rx + 7, ry + 3); g.lineTo(rx + 2, ry + 3); g.closePath(); g.fill(); }
        g.fillStyle = '#e8c43a'; for (const [ox, oy] of [[18, 6], [24, 4], [14, 10], [21, 10], [27, 8], [20, 7]]) { g.beginPath(); g.ellipse(cx + ox, cy + oy, 3.4, 1.8, 0, 0, 7); g.fill(); } g.fillStyle = '#fff1a0'; g.fillRect(cx + 19, cy + 3, 2, 1.5); // gold hoard
        g.fillStyle = '#3a6a3a'; g.beginPath(); g.ellipse(cx - 14, cy - 2, 9, 12, 0, 0, 7); g.fill(); g.fillStyle = '#5a9a4a'; g.beginPath(); g.ellipse(cx - 16, cy - 5, 4, 6, -0.3, 0, 7); g.fill(); // egg
        g.strokeStyle = '#1e3a1e'; g.lineWidth = 1; g.beginPath(); g.ellipse(cx - 14, cy - 2, 9, 12, 0, 0, 7); g.stroke();
        g.strokeStyle = '#e8e0c8'; g.lineWidth = 1.6; for (const [ox, oy, a] of [[-30, 8, 0.4], [-4, 14, -0.5], [8, 13, 0.2]]) { g.beginPath(); g.moveTo(cx + ox - Math.cos(a) * 5, cy + oy - Math.sin(a) * 2); g.lineTo(cx + ox + Math.cos(a) * 5, cy + oy + Math.sin(a) * 2); g.stroke(); } // bones
        for (let k = 0; k < 4; k++) { const ph = (tm * 0.5 + k * 0.27 + b.id * 0.13) % 1; g.fillStyle = `rgba(255,${150 + k * 20},50,${1 - ph})`; g.fillRect(cx - 24 + k * 14 + Math.sin(ph * 6 + k) * 3, cy - 6 - ph * 34, 1.8, 1.8); } // embers
        g.fillStyle = color; g.fillRect(cx - 44, cy - 22, 6, 4);
        if (this._anch) this._anch.push({ k: 'nest', x: cx, y: cy, color });
        break;
      }
      case 'banner': { // 2.3 ბანერი: a tall pole with a long hanging banner in the owner's colour and a small board
        const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(cx, cy, 10, 4, 0, 0, 7); g.fill();
        g.fillStyle = '#7a5230'; g.fillRect(cx - 1.5, cy - 58, 3, 58); g.fillRect(cx - 12, cy - 56, 24, 2.5); // pole and crossbar
        g.fillStyle = color; g.beginPath(); g.moveTo(cx - 10, cy - 54); g.lineTo(cx + 10, cy - 54); g.lineTo(cx + 10, cy - 24); g.lineTo(cx, cy - 30); g.lineTo(cx - 10, cy - 24); g.closePath(); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(cx - 10, cy - 54, 3, 28);
        g.strokeStyle = '#e8c46a'; g.lineWidth = 1.2; g.strokeRect(cx - 7, cy - 50, 14, 14); g.fillStyle = '#e8c46a'; g.font = 'bold 10px serif'; g.textAlign = 'center'; g.fillText('✦', cx, cy - 39); g.textAlign = 'left';
        g.fillStyle = '#c8a46a'; g.fillRect(cx - 9, cy - 16, 18, 9); g.strokeStyle = '#5a3a1e'; g.lineWidth = 1; g.strokeRect(cx - 9, cy - 16, 18, 9); // board
        g.strokeStyle = '#5a3a1e'; for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(cx - 6, cy - 13.5 + k * 2.2); g.lineTo(cx + 6 - k * 2, cy - 13.5 + k * 2.2); g.stroke(); }
        break;
      }
      case 'ranch': { // ფერმა: wooden pen with a barn and (when tamed) animals
        const cs = this.corners(x, y, s, 0.1);
        this.box(g, x + 0.2, y + 0.2, 1.05, 0, 20, '#9a6a3a', '#8a5a2e', '#6e4622', 'wood'); // small barn in the back corner
        this.pyramid(g, x + 0.2, y + 0.2, 1.05, 0, 20, 12, '#a3261b', '#7a1e16');
        { const [dx, dy] = this.facePt(x + 0.2, y + 0.2, 1.05, 0, 'R', 0.5); g.fillStyle = '#3a2416'; g.fillRect(dx - 4, dy - 11, 8, 11); g.strokeStyle = '#e8dcc0'; g.lineWidth = 1; g.beginPath(); g.moveTo(dx - 4, dy - 11); g.lineTo(dx + 4, dy); g.moveTo(dx + 4, dy - 11); g.lineTo(dx - 4, dy); g.strokeRect(dx - 4, dy - 11, 8, 11); g.stroke(); } // barn door with a white X
        { const [fx0, fy0] = P(x + 0.6, y + 1.9), [fx1, fy1] = P(x + 1.0, y + 1.7); g.fillStyle = '#6a4a2a'; g.beginPath(); g.moveTo(fx0 - 8, fy0); g.lineTo(fx1 + 8, fy1); g.lineTo(fx1 + 8, fy1 - 4); g.lineTo(fx0 - 8, fy0 - 4); g.closePath(); g.fill(); g.fillStyle = '#4a86b8'; g.beginPath(); g.moveTo(fx0 - 6, fy0 - 3); g.lineTo(fx1 + 6, fy1 - 3); g.lineTo(fx1 + 6, fy1 - 4); g.lineTo(fx0 - 6, fy0 - 4); g.closePath(); g.fill(); } // water trough
        { const [rx0, ry0] = P(x + 1.0, y + 0.5); g.fillStyle = '#d8b850'; g.beginPath(); g.ellipse(rx0, ry0 - 4, 6, 5, 0, 0, 7); g.fill(); g.strokeStyle = '#a88a30'; g.lineWidth = 1; g.beginPath(); g.ellipse(rx0, ry0 - 4, 3.4, 2.8, 0, 0, 7); g.stroke(); } // round hay bale
        g.fillStyle = 'rgba(214,190,110,0.55)'; for (let k = 0; k < 5; k++) { const [hx, hy] = P(x + 1.5 + hash(k, b.id) * 1.2, y + 1.5 + hash(b.id, k) * 1.2); g.beginPath(); g.ellipse(hx, hy, 4, 2, 0, 0, 7); g.fill(); } // hay
        g.strokeStyle = '#7a5230'; g.lineWidth = 2;
        for (let k = 0; k < 4; k++) { const a = cs[k], b2 = cs[(k + 1) % 4]; for (const hh of [5, 10]) { g.beginPath(); g.moveTo(a[0], a[1] - hh); g.lineTo(b2[0], b2[1] - hh); g.stroke(); } g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(a[0], a[1] - 12); g.stroke(); }
        const n = Math.min(8, b.mw || 0);
        for (let k = 0; k < n; k++) { const [ax, ay] = P(x + 1.35 + (k % 3) * 0.5, y + 1.3 + Math.floor(k / 3) * 0.55); g.fillStyle = k % 2 ? '#8a6a48' : '#c89a5a'; g.beginPath(); g.ellipse(ax, ay - 4, 5, 3, 0, 0, 7); g.fill(); g.fillStyle = '#3a2a1a'; g.fillRect(ax + 3, ay - 6, 3, 3); }
        break;
      }
      case 'bcamp': { // ყაჩაღების ბანაკი: patched tents, a campfire and a skull banner
        const [cx, cy] = P(x + s / 2, y + s / 2);
        const tent = (tx, ty, c1, c2) => { g.save(); g.translate(tx, ty); g.scale(1.5, 1.5); g.translate(-tx, -ty); g.fillStyle = c1; g.beginPath(); g.moveTo(tx - 16, ty); g.lineTo(tx, ty - 24); g.lineTo(tx + 4, ty + 3); g.closePath(); g.fill(); g.fillStyle = c2; g.beginPath(); g.moveTo(tx, ty - 24); g.lineTo(tx + 16, ty - 2); g.lineTo(tx + 4, ty + 3); g.closePath(); g.fill(); g.fillStyle = '#2a1e14'; g.beginPath(); g.moveTo(tx - 3, ty + 1); g.lineTo(tx + 1, ty - 10); g.lineTo(tx + 4, ty + 2); g.fill(); g.restore(); };
        tent(cx - 16, cy - 8, '#6a5a44', '#53463a'); tent(cx + 18, cy + 2, '#7a3a2a', '#5e2c20');
        g.fillStyle = '#5a3e22'; for (const [ox, oy] of [[-30, 12], [26, 16], [-6, 20]]) { g.beginPath(); g.ellipse(cx + ox, cy + oy, 7, 3, 0, 0, 7); g.fill(); } // crates / sacks
        g.fillStyle = '#3a2a1a'; g.fillRect(cx - 2, cy + 8, 4, 3); const fl = 0.6 + 0.4 * Math.sin(this.time * 9 + b.id);
        g.fillStyle = `rgba(255,140,30,${fl})`; g.beginPath(); g.moveTo(cx - 4, cy + 9); g.quadraticCurveTo(cx, cy - 4 - fl * 3, cx + 4, cy + 9); g.fill();
        g.strokeStyle = '#3a2a1a'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx - 34, cy + 4); g.lineTo(cx - 34, cy - 48); g.stroke();
        g.fillStyle = '#1a1a1a'; g.fillRect(cx - 34, cy - 48, 20, 13); g.fillStyle = '#e8e0c8'; g.beginPath(); g.arc(cx - 24, cy - 42, 3.4, 0, 7); g.fill();
        break;
      }
      case 'palace': { // სასახლე: royal palace — walled court, great hall, tall keep with conical roofs and golden domes
        this.box(g, x, y, s, 0.15, 18, '#d6cba8', '#cabd9a', '#a89c7a');
        this.crenels(g, x, y, s, 0.15, 18, '#c2b693');
        const cs = this.corners(x, y, s, 0.1);
        for (const [tx, ty] of cs) { // corner towers with red conical roofs
          g.fillStyle = '#d0c4a2'; g.fillRect(tx - 7, ty - 40, 14, 40); g.fillStyle = '#b4a886'; g.fillRect(tx, ty - 40, 7, 40);
          g.fillStyle = '#a8322a'; g.beginPath(); g.moveTo(tx - 9, ty - 40); g.lineTo(tx, ty - 58); g.lineTo(tx + 9, ty - 40); g.closePath(); g.fill();
          g.fillStyle = '#7f241e'; g.beginPath(); g.moveTo(tx, ty - 58); g.lineTo(tx + 9, ty - 40); g.lineTo(tx, ty - 40); g.closePath(); g.fill();
        }
        this.box(g, x + 0.9, y + 0.9, s - 1.8, 0, 46, '#e8dcbc', '#ddd0ae', '#bdb08c'); // great hall
        this.pyramid(g, x + 0.9, y + 0.9, s - 1.8, -0.05, 46, 12, '#a8322a', '#7f241e');
        const [cx, cy] = P(x + s / 2, y + s / 2);
        g.fillStyle = '#eadfc0'; g.fillRect(cx - 9, cy - 108, 18, 40); g.fillStyle = '#c8bb96'; g.fillRect(cx, cy - 108, 9, 40); // keep
        g.fillStyle = '#3a3128'; g.fillRect(cx - 3, cy - 98, 3, 7); g.fillRect(cx + 3, cy - 98, 3, 7);
        g.fillStyle = '#e8b830'; g.beginPath(); g.arc(cx, cy - 108, 9, Math.PI, 0); g.fill(); // golden dome
        g.fillStyle = '#fff2a8'; g.beginPath(); g.arc(cx - 3, cy - 112, 3, 0, 7); g.fill();
        g.fillStyle = '#f0cc50'; g.fillRect(cx - 1, cy - 128, 2, 12); g.fillRect(cx - 4, cy - 124, 8, 2);
        for (const f of [0.25, 0.75]) { const [wx, wy] = this.facePt(x + 0.9, y + 0.9, s - 1.8, 0, 'L', f); g.fillStyle = '#3a3128'; g.fillRect(wx - 2, wy - 30, 4, 10); g.beginPath(); g.arc(wx, wy - 30, 2, Math.PI, 0); g.fill(); }
        for (const f of [0.25, 0.75]) { const [wx, wy] = this.facePt(x + 0.9, y + 0.9, s - 1.8, 0, 'R', f); g.fillStyle = '#3a3128'; g.fillRect(wx - 2, wy - 30, 4, 10); g.beginPath(); g.arc(wx, wy - 30, 2, Math.PI, 0); g.fill(); }
        this.flag(g, cs[3][0], cs[3][1] - 58, 16, color); this.flag(g, cs[1][0], cs[1][1] - 58, 16, color);
        break;
      }
      case 'smithy': {
        this.box(g, x, y, s, 0.25, 20, '#8e8170', '#8a7c68', '#6e6252');
        this.win(g, x, y, s, 0.25, 'L', 0.5, 8, 4, 6, true);
        const [dx, dy] = this.facePt(x, y, s, 0.25, 'R', 0.5);
        g.fillStyle = '#1e1410'; g.beginPath(); g.moveTo(dx - 7, dy); g.lineTo(dx - 7, dy - 11); g.quadraticCurveTo(dx, dy - 17, dx + 7, dy - 11); g.lineTo(dx + 7, dy); g.fill();
        this.glow(dx, dy - 6);
        this.trim(g, x, y, s, 0.25, 20, color);
        this.pyramid(g, x, y, s, 0.18, 20, 10, '#5e4a3a', '#46362a');
        const [hx, hy] = P(x + 0.55, y + 0.55); this.chimney(g, hx, hy - 30, 18);
        const [ax, ay] = this.facePt(x, y, s, 0.04, 'L', 0.3); // anvil
        g.fillStyle = '#3a3a40'; g.fillRect(ax - 4, ay - 5, 8, 3); g.fillRect(ax - 1.5, ay - 3, 3, 3); g.fillStyle = '#5a5a62'; g.fillRect(ax - 4, ay - 5, 8, 1);
        this.barrel(g, ...this.facePt(x, y, s, 0.04, 'R', 0.88));
        break;
      }
      case 'tc': {
        this.box(g, x, y, s, 0.2, 32, '#dccfb0', '#d2c5a6', '#b2a585');
        for (const f of [0.22, 0.78]) { this.win(g, x, y, s, 0.2, 'L', f, 14, 4, 8); this.win(g, x, y, s, 0.2, 'R', f, 14, 4, 8); }
        this.door(g, x, y, s, 0.2, 'R', 0.5, 9, 15);
        this.trim(g, x, y, s, 0.2, 32, color);
        this.pyramid(g, x, y, s, 0.12, 32, 14, '#ae4a32', '#7f3021');
        const [cx, cy] = P(x + s / 2, y + s / 2);
        this.drum(g, cx, cy - 48, 11, 16, '#ded2b6', '#b9ab8c');
        this.cone(g, cx, cy - 64, 11, 18, '#6b6a73', '#4f4e57');
        g.fillStyle = '#e8d070'; g.fillRect(cx - 0.75, cy - 90, 1.5, 9); g.fillRect(cx - 3, cy - 87, 6, 1.5);
        this.flag(g, ...this.corners(x, y, s, 0.35)[3], 52, color);
        this.barrel(g, ...this.facePt(x, y, s, 0.05, 'L', 0.35)); this.crate(g, ...this.facePt(x, y, s, 0.05, 'L', 0.55));
        this.sacks(g, ...this.facePt(x, y, s, 0.05, 'R', 0.82));
        break;
      }
      case 'house': {
        this.box(g, x, y, s, 0.3, 22, '#d8c8a4', '#cdb98f', '#a8916a');
        this.win(g, x, y, s, 0.3, 'L', 0.5, 9, 4, 7);
        this.door(g, x, y, s, 0.3, 'R', 0.3, 6, 10);
        this.win(g, x, y, s, 0.3, 'R', 0.72, 13, 3.5, 6);
        this.balcony(g, x, y, s, 0.3, 'R', 15, 3);
        this.trim(g, x, y, s, 0.3, 22, color);
        this.pyramid(g, x, y, s, 0.2, 22, 14, '#a8503a', '#7a3424');
        const [hx, hy] = P(x + 0.75, y + 0.75); this.chimney(g, hx + 4, hy - 30, 14);
        this.barrel(g, ...this.facePt(x, y, s, 0.05, 'L', 0.25));
        this.qvevri(g, ...this.facePt(x, y, s, 0.05, 'R', 0.9));
        break;
      }
      case 'camp': { // lumber camp: open plank shed with log piles
        this.box(g, x, y, s, 0.4, 14, '#a8824e', '#9c7646', '#7e5c34', 'plank');
        this.pyramid(g, x, y, s, 0.32, 14, 9, color, shade(color, 0.7));
        this.logs(g, ...this.facePt(x, y, s, 0.05, 'R', 0.5));
        this.logs(g, ...this.facePt(x, y, s, 0.05, 'L', 0.35));
        const [sx2, sy2] = this.facePt(x, y, s, 0.06, 'L', 0.8); // stump with axe
        g.fillStyle = '#6a4424'; g.fillRect(sx2 - 3.5, sy2 - 4, 7, 4); g.fillStyle = '#c8a070'; g.beginPath(); g.ellipse(sx2, sy2 - 4, 3.5, 1.5, 0, 0, 7); g.fill();
        g.strokeStyle = '#7a5230'; g.lineWidth = 1.3; g.beginPath(); g.moveTo(sx2, sy2 - 5); g.lineTo(sx2 + 4, sy2 - 12); g.stroke(); g.fillStyle = '#aaa'; g.fillRect(sx2 - 1.5, sy2 - 7, 3, 3);
        break;
      }
      case 'farm': {
        const pts = [P(x + 0.08, y + 0.08), P(x + s - 0.08, y + 0.08), P(x + s - 0.08, y + s - 0.08), P(x + 0.08, y + s - 0.08)];
        g.fillStyle = '#7e5c32'; g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); g.fill();
        for (let k = 0; k < 8; k++) { // furrows with golden wheat rows
          const u = x + 0.2 + k * (s - 0.4) / 7, a = P(u, y + 0.18), c = P(u, y + s - 0.18);
          g.strokeStyle = '#5e4224'; g.lineWidth = 3; g.beginPath(); g.moveTo(a[0], a[1] + 1); g.lineTo(c[0], c[1] + 1); g.stroke();
          g.strokeStyle = k % 2 ? '#d8b84a' : '#c9a83c'; g.lineWidth = 2.2; g.setLineDash([3, 2]); g.beginPath(); g.moveTo(...a); g.lineTo(...c); g.stroke(); g.setLineDash([]);
        }
        const [t, r, bt, l] = this.corners(x, y, s, 0.04); // wattle fence on the two front edges
        g.strokeStyle = '#6a4a28'; g.lineWidth = 1.2; g.beginPath();
        for (const [p1, p2] of [[l, bt], [bt, r]]) { g.moveTo(p1[0], p1[1] - 5); g.lineTo(p2[0], p2[1] - 5); for (let k = 0; k <= 5; k++) { const px = p1[0] + (p2[0] - p1[0]) * k / 5, py = p1[1] + (p2[1] - p1[1]) * k / 5; g.moveTo(px, py); g.lineTo(px, py - 7); } }
        g.stroke();
        // vine trellis and qvevri at the back corner
        g.strokeStyle = '#5a3a1e'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(t[0] - 8, t[1] + 6); g.lineTo(t[0] - 8, t[1] - 10); g.moveTo(t[0] + 8, t[1] + 6); g.lineTo(t[0] + 8, t[1] - 10); g.moveTo(t[0] - 9, t[1] - 9); g.lineTo(t[0] + 9, t[1] - 9); g.stroke();
        for (const [vx, vy] of [[-6, -10], [-1, -11], [4, -10], [7, -8]]) { g.fillStyle = '#4f7a35'; g.beginPath(); g.arc(t[0] + vx, t[1] + vy, 3, 0, 7); g.fill(); }
        g.fillStyle = '#5b2a6e'; for (const [vx, vy] of [[-3, -7], [3, -7]]) { g.beginPath(); g.arc(t[0] + vx, t[1] + vy, 1.5, 0, 7); g.fill(); }
        this.qvevri(g, l[0] + 10, l[1] - 2);
        this.flag(g, r[0] - 6, r[1] - 2, 16, color);
        break;
      }
      case 'barracks': {
        this.box(g, x, y, s, 0.2, 26, '#b4a890', '#aa9e86', '#8a7e67');
        this.crenels(g, x, y, s, 0.2, 26, '#a09479');
        for (const f of [0.2, 0.45, 0.8]) this.win(g, x, y, s, 0.2, 'L', f, 13, 2, 7, false);
        this.door(g, x, y, s, 0.2, 'R', 0.45, 9, 14);
        this.trim(g, x, y, s, 0.2, 26, color);
        this.flag(g, ...P(x + s / 2, y + s / 2), 50, color);
        const [rx2, ry2] = this.facePt(x, y, s, 0.05, 'L', 0.6); // spear rack
        g.strokeStyle = '#6a4a28'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(rx2 - 7, ry2 - 6); g.lineTo(rx2 + 7, ry2 - 6); g.stroke();
        g.strokeStyle = '#7a5230'; g.lineWidth = 1; g.beginPath(); for (let k = -6; k <= 6; k += 3) { g.moveTo(rx2 + k, ry2); g.lineTo(rx2 + k + 1, ry2 - 18); } g.stroke();
        g.fillStyle = '#ccc'; for (let k = -6; k <= 6; k += 3) g.fillRect(rx2 + k + 0.4, ry2 - 21, 1.4, 3);
        const [dx2, dy2] = this.facePt(x, y, s, 0.05, 'R', 0.85); // training dummy
        g.strokeStyle = '#6a4a28'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(dx2, dy2); g.lineTo(dx2, dy2 - 16); g.moveTo(dx2 - 5, dy2 - 11); g.lineTo(dx2 + 5, dy2 - 11); g.stroke();
        g.fillStyle = '#d8c090'; g.beginPath(); g.ellipse(dx2, dy2 - 10, 3, 4, 0, 0, 7); g.fill(); g.beginPath(); g.arc(dx2, dy2 - 17, 2.5, 0, 7); g.fill();
        break;
      }
      case 'stable': {
        this.box(g, x, y, s, 0.2, 20, '#a67c4c', '#a07848', '#7c5a34', 'plank');
        const [dx2, dy2] = this.facePt(x, y, s, 0.2, 'R', 0.5);
        g.fillStyle = '#2a1e14'; g.fillRect(dx2 - 7, dy2 - 15, 14, 15); g.fillStyle = '#6a4424'; g.fillRect(dx2 - 7, dy2 - 8, 14, 8); g.strokeStyle = '#3a2414'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(dx2 - 7, dy2 - 8); g.lineTo(dx2 + 7, dy2); g.moveTo(dx2 + 7, dy2 - 8); g.lineTo(dx2 - 7, dy2); g.stroke();
        this.win(g, x, y, s, 0.2, 'L', 0.5, 10, 6, 4, false);
        this.trim(g, x, y, s, 0.2, 20, color);
        this.pyramid(g, x, y, s, 0.1, 20, 18, '#ccae5c', '#a88c40');
        this.hay(g, ...this.facePt(x, y, s, 0.05, 'L', 0.25)); this.hay(g, ...this.facePt(x, y, s, 0.05, 'L', 0.75));
        const [tx2, ty2] = this.facePt(x, y, s, 0.05, 'R', 0.85); // water trough
        g.fillStyle = '#6a4424'; g.fillRect(tx2 - 7, ty2 - 4, 14, 4); g.fillStyle = '#5a8aaa'; g.fillRect(tx2 - 6, ty2 - 4, 12, 1.5);
        break;
      }
      case 'table': { // მოლაპარაკების მაგიდა: wooden table under a white awning, two benches, peace banner
        const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(cx + 3, cy + 2, 26, 11, 0, 0, 7); g.fill();
        for (const [ox, oy] of [[-16, -4], [16, -4], [-16, 10], [16, 10]]) { g.strokeStyle = '#6a4424'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx + ox, cy + oy); g.lineTo(cx + ox * 0.95, cy + oy - 30); g.stroke(); }
        g.fillStyle = '#7a4e28'; g.fillRect(cx - 14, cy - 9, 3, 9); g.fillRect(cx + 11, cy - 9, 3, 9);
        g.fillStyle = '#a07040'; g.beginPath(); g.moveTo(cx - 16, cy - 10); g.lineTo(cx, cy - 16); g.lineTo(cx + 16, cy - 10); g.lineTo(cx, cy - 4); g.closePath(); g.fill();
        g.fillStyle = '#f2eee2'; g.beginPath(); g.moveTo(cx - 12, cy - 11); g.lineTo(cx, cy - 15.5); g.lineTo(cx + 12, cy - 11); g.lineTo(cx, cy - 6.5); g.closePath(); g.fill(); // tablecloth
        g.fillStyle = '#b5652e'; g.fillRect(cx - 2, cy - 15, 4, 5); g.fillStyle = '#d8c090'; g.fillRect(cx + 4, cy - 12, 2, 3); // jug + cup
        g.fillStyle = '#6a4424'; g.fillRect(cx - 20, cy - 5, 9, 2.5); g.fillRect(cx + 11, cy - 5, 9, 2.5); // benches
        g.fillStyle = '#f4f1e8'; g.beginPath(); g.moveTo(cx - 20, cy - 32); g.lineTo(cx, cy - 42); g.lineTo(cx + 20, cy - 32); g.lineTo(cx, cy - 22); g.closePath(); g.fill();
        g.fillStyle = 'rgba(0,0,0,0.12)'; g.beginPath(); g.moveTo(cx, cy - 42); g.lineTo(cx + 20, cy - 32); g.lineTo(cx, cy - 22); g.closePath(); g.fill();
        g.strokeStyle = color; g.lineWidth = 2; g.beginPath(); g.moveTo(cx - 20, cy - 32); g.lineTo(cx, cy - 22); g.lineTo(cx + 20, cy - 32); g.stroke();
        g.strokeStyle = '#3a2a1a'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(cx, cy - 42); g.lineTo(cx, cy - 58); g.stroke();
        g.fillStyle = '#fff'; g.beginPath(); g.moveTo(cx, cy - 58); g.lineTo(cx + 13, cy - 55); g.lineTo(cx, cy - 51); g.closePath(); g.fill(); g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 0.6; g.stroke();
        break;
      }
      case 'mine': { // მაღარო: rocky mound with a timbered entrance, rails and an ore cart
        const [t2, r2, b2, l2] = this.corners(x, y, s, 0.08), [cx, cy] = P(x + s / 2, y + s / 2);
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.moveTo(l2[0] + 6, l2[1] + 3); g.lineTo(b2[0] + 6, b2[1] + 3); g.lineTo(r2[0] + 6, r2[1] + 3); g.lineTo(...r2); g.lineTo(...b2); g.lineTo(...l2); g.fill();
        g.fillStyle = '#8d8478'; g.beginPath(); g.moveTo(...l2); g.lineTo(...b2); g.lineTo(...r2); g.lineTo(t2[0], t2[1] - 4); g.quadraticCurveTo(cx + 10, cy - 52, cx - 6, cy - 50); g.quadraticCurveTo(l2[0] + 6, l2[1] - 30, ...l2); g.fill();
        g.fillStyle = '#a49a8c'; g.beginPath(); g.moveTo(...l2); g.quadraticCurveTo(l2[0] + 6, l2[1] - 30, cx - 6, cy - 50); g.lineTo(cx - 4, cy - 30); g.lineTo(...b2); g.closePath(); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.15)'; for (const [ox, oy] of [[-14, -30], [8, -38], [-4, -20], [18, -22], [-22, -12]]) { g.beginPath(); g.ellipse(cx + ox, cy + oy, 4, 2.2, 0, 0, 7); g.fill(); }
        const [ex, ey] = this.facePt(x, y, s, 0.08, 'R', 0.45); // entrance
        g.fillStyle = '#1a1410'; g.beginPath(); g.moveTo(ex - 9, ey); g.lineTo(ex - 9, ey - 15); g.quadraticCurveTo(ex, ey - 22, ex + 9, ey - 15); g.lineTo(ex + 9, ey); g.fill();
        g.strokeStyle = '#7a5230'; g.lineWidth = 2.6; g.beginPath(); g.moveTo(ex - 9, ey); g.lineTo(ex - 9, ey - 17); g.lineTo(ex + 9, ey - 17); g.lineTo(ex + 9, ey); g.stroke();
        g.strokeStyle = '#5a5a5a'; g.lineWidth = 1; g.beginPath(); g.moveTo(ex - 4, ey); g.lineTo(ex + 6, ey + 12); g.moveTo(ex + 3, ey); g.lineTo(ex + 13, ey + 12); g.stroke(); // rails
        // ore heaps beside the entrance (gold and stone)
        for (const [ox, oy, c1, c2] of [[16, 4, '#e8c43a', '#b8902a'], [-16, 8, '#b4b0a8', '#8a867e']]) { g.fillStyle = c2; g.beginPath(); g.ellipse(ex + ox, ey + oy, 7, 3.5, 0, Math.PI, 0); g.fill(); g.fillStyle = c1; for (let k = 0; k < 5; k++) { g.beginPath(); g.arc(ex + ox - 4 + k * 2, ey + oy - 2 - (k % 2) * 2, 1.6, 0, 7); g.fill(); } }
        g.fillStyle = '#5a3a1e'; g.fillRect(ex - 13, ey - 20, 2, 20); // lantern post
        if (this._anch) this._anch.push({ k: 'mine', x: ex, y: ey }); else { const [kx, ky] = [ex + 10, ey + 10]; g.fillStyle = '#5a4030'; g.fillRect(kx - 6, ky - 7, 12, 6); }
        g.strokeStyle = '#e8c43a'; g.lineWidth = 1.6; for (const [ax, ay, bx, by] of [[-16, -22, -8, -30], [6, -34, 14, -28], [-2, -14, 6, -18]]) { g.beginPath(); g.moveTo(cx + ax, cy + ay); g.lineTo(cx + bx, cy + by); g.stroke(); } // gold veins in the rock
        g.fillStyle = 'rgba(255,190,80,0.35)'; g.beginPath(); g.arc(ex - 12, ey - 20, 5, 0, 7); g.fill(); g.fillStyle = '#ffd070'; g.beginPath(); g.arc(ex - 12, ey - 20, 2, 0, 7); g.fill(); // lantern glow
        this.flag(g, cx - 6, cy - 48, 16, color);
        break;
      }
      case 'd_flag': { // national flag on a tall pole (five crosses)
        const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = '#9a9080'; g.fillRect(cx - 5, cy - 3, 10, 4); g.strokeStyle = '#4a3a2a'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - 62); g.stroke();
        if (this._anch) this._anch.push({ k: 'geoflag', x: cx, y: cy - 62 }); else this.geoFlag(g, cx, cy - 62, 0);
        break;
      }
      case 'd_roses': case 'd_poppies': case 'd_tulips': { // flower beds
        const [cx, cy] = P(x + 0.5, y + 0.5);
        const pal = b.type === 'd_roses' ? ['#c8203a', '#e04a5a', '#f08090', '#b01828'] : b.type === 'd_poppies' ? ['#e83a1a', '#f05a2a', '#d02a12'] : ['#f0c020', '#e04a8a', '#f08a20', '#a050d0', '#ffffff'];
        g.fillStyle = '#5a3e26'; g.beginPath(); g.ellipse(cx, cy, 20, 9, 0, 0, 7); g.fill(); // soil
        g.fillStyle = '#3e6a2a'; g.beginPath(); g.ellipse(cx, cy - 2, 18, 8, 0, 0, 7); g.fill();
        for (let k = 0; k < 16; k++) {
          const a = hash(k, 3) * 6.28, r = Math.sqrt(hash(3, k)) * 15, fx = cx + Math.cos(a) * r, fy = cy - 2 + Math.sin(a) * r * 0.45;
          g.strokeStyle = '#2e5a1e'; g.lineWidth = 1; g.beginPath(); g.moveTo(fx, fy + 2); g.lineTo(fx, fy - 5); g.stroke();
          g.fillStyle = '#4e8a32'; g.beginPath(); g.ellipse(fx + 2, fy - 1, 2, 1, 0.5, 0, 7); g.fill();
          const c = pal[k % pal.length]; g.fillStyle = c;
          if (b.type === 'd_tulips') { g.beginPath(); g.moveTo(fx - 2, fy - 5); g.lineTo(fx - 2, fy - 9); g.lineTo(fx, fy - 7.5); g.lineTo(fx + 2, fy - 9); g.lineTo(fx + 2, fy - 5); g.closePath(); g.fill(); }
          else if (b.type === 'd_poppies') { g.beginPath(); g.arc(fx, fy - 6, 2.6, 0, 7); g.fill(); g.fillStyle = '#1a1a1a'; g.beginPath(); g.arc(fx, fy - 6, 0.9, 0, 7); g.fill(); }
          else { g.beginPath(); g.arc(fx, fy - 6, 2.3, 0, 7); g.fill(); g.strokeStyle = shade(c, 0.7); g.lineWidth = 0.6; g.beginPath(); g.arc(fx, fy - 6, 1.2, 0, 5); g.stroke(); }
        }
        break;
      }
      case 'd_flowerpot': { // a painted qvevri overflowing with flowers
        const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(cx + 2, cy + 1, 11, 4, 0, 0, 7); g.fill();
        g.fillStyle = '#b8683a'; g.beginPath(); g.moveTo(cx - 7, cy - 18); g.quadraticCurveTo(cx - 13, cy - 8, cx - 4, cy); g.lineTo(cx + 4, cy); g.quadraticCurveTo(cx + 13, cy - 8, cx + 7, cy - 18); g.closePath(); g.fill();
        g.fillStyle = '#9a5228'; g.beginPath(); g.moveTo(cx + 2, cy - 18); g.quadraticCurveTo(cx + 13, cy - 8, cx + 4, cy); g.lineTo(cx + 1, cy); g.closePath(); g.fill();
        g.strokeStyle = '#f2e0b0'; g.lineWidth = 1; g.beginPath(); g.moveTo(cx - 8, cy - 10); g.quadraticCurveTo(cx, cy - 7, cx + 8, cy - 10); g.stroke(); // painted band
        g.fillStyle = '#3e6a2a'; g.beginPath(); g.ellipse(cx, cy - 19, 10, 5, 0, 0, 7); g.fill();
        for (let k = 0; k < 10; k++) { const a = k / 10 * 6.28, fx = cx + Math.cos(a) * 7, fy = cy - 22 + Math.sin(a) * 3.5 - hash(k, 9) * 4; g.fillStyle = ['#e04a8a', '#f0c020', '#ffffff', '#c8203a', '#a050d0'][k % 5]; g.beginPath(); g.arc(fx, fy, 2.4, 0, 7); g.fill(); }
        g.strokeStyle = '#4e8a32'; g.lineWidth = 1.2; for (const s2 of [-1, 1]) { g.beginPath(); g.moveTo(cx + s2 * 8, cy - 19); g.quadraticCurveTo(cx + s2 * 15, cy - 16, cx + s2 * 13, cy - 9); g.stroke(); } // trailing vines
        break;
      }
      case 'd_skulls': { const [cx, cy] = P(x + 0.5, y + 0.5);
        g.strokeStyle = '#5a3a1e'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx - 8, cy); g.lineTo(cx - 8, cy - 26); g.moveTo(cx + 8, cy); g.lineTo(cx + 8, cy - 22); g.stroke();
        for (const [ox, oy] of [[-8, -28], [8, -24], [0, -2]]) { g.fillStyle = '#ece4d0'; g.beginPath(); g.arc(cx + ox, cy + oy, 4.5, 0, 7); g.fill(); g.fillRect(cx + ox - 3, cy + oy + 2, 6, 3); g.fillStyle = '#2a2018'; g.fillRect(cx + ox - 2.6, cy + oy - 1, 1.8, 1.8); g.fillRect(cx + ox + 0.8, cy + oy - 1, 1.8, 1.8); }
        break; }
      case 'd_bonfire': { const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = '#7a7268'; for (let k = 0; k < 8; k++) { const a = k / 8 * 6.28; g.beginPath(); g.ellipse(cx + Math.cos(a) * 11, cy + Math.sin(a) * 5, 3.5, 2.2, 0, 0, 7); g.fill(); }
        g.strokeStyle = '#5a3a1e'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(cx - 8, cy + 1); g.lineTo(cx + 4, cy - 8); g.moveTo(cx + 8, cy + 1); g.lineTo(cx - 4, cy - 8); g.stroke();
        this.flame(g, cx, cy - 2, 1.3); break; }
      case 'd_torch': { const [cx, cy] = P(x + 0.5, y + 0.5);
        g.strokeStyle = '#5a3a1e'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - 26); g.stroke(); g.fillStyle = '#3a2a1a'; g.fillRect(cx - 3, cy - 30, 6, 5);
        this.flame(g, cx, cy - 30, 0.7); break; }
      case 'd_lantern': { const [cx, cy] = P(x + 0.5, y + 0.5);
        g.strokeStyle = '#3a3a40'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - 30); g.lineTo(cx + 9, cy - 30); g.stroke();
        g.fillStyle = '#2a2a2e'; g.fillRect(cx + 5, cy - 29, 8, 2); g.fillStyle = '#ffd070'; g.fillRect(cx + 6, cy - 27, 6, 8); g.strokeStyle = '#2a2a2e'; g.lineWidth = 1; g.strokeRect(cx + 6, cy - 27, 6, 8);
        if (this._anch) this._anch.push({ k: 'glow', x: cx + 9, y: cy - 23 }); break; }
      case 'd_qvevri': { const [cx, cy] = P(x + 0.5, y + 0.5); this.qvevri(g, cx - 7, cy - 2); this.qvevri(g, cx + 7, cy - 2); this.qvevri(g, cx, cy + 4); break; }
      case 'd_vine': { const [cx, cy] = P(x + 0.5, y + 0.5);
        g.strokeStyle = '#5a3a1e'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(cx - 14, cy + 2); g.lineTo(cx - 14, cy - 22); g.quadraticCurveTo(cx, cy - 36, cx + 14, cy - 22); g.lineTo(cx + 14, cy + 2); g.stroke();
        for (let k = 0; k < 11; k++) { const u = k / 10, px = cx - 14 + 28 * u, py = cy - 22 - Math.sin(u * Math.PI) * 11 + (k % 2) * 3; g.fillStyle = k % 2 ? '#4f7a35' : '#3f6a2a'; g.beginPath(); g.arc(px, py, 4, 0, 7); g.fill(); }
        g.fillStyle = '#5b2a6e'; for (const ox of [-8, 2, 9]) { for (let j = 0; j < 4; j++) { g.beginPath(); g.arc(cx + ox + (j % 2) * 2, cy - 22 + j * 2.4, 1.6, 0, 7); g.fill(); } }
        break; }
      case 'd_cart': { const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = '#7a4e28'; g.beginPath(); g.moveTo(cx - 14, cy - 12); g.lineTo(cx + 10, cy - 18); g.lineTo(cx + 12, cy - 10); g.lineTo(cx - 12, cy - 4); g.closePath(); g.fill();
        g.fillStyle = '#c8a050'; g.beginPath(); g.ellipse(cx - 1, cy - 16, 10, 4, -0.25, 0, 7); g.fill(); // hay load
        g.strokeStyle = '#4a2c14'; g.lineWidth = 2; for (const [wx, wy] of [[-9, -4], [7, -8]]) { g.beginPath(); g.arc(cx + wx, cy + wy, 5, 0, 7); g.stroke(); g.beginPath(); g.moveTo(cx + wx - 5, cy + wy); g.lineTo(cx + wx + 5, cy + wy); g.moveTo(cx + wx, cy + wy - 5); g.lineTo(cx + wx, cy + wy + 5); g.stroke(); }
        g.strokeStyle = '#6a4424'; g.beginPath(); g.moveTo(cx + 11, cy - 12); g.lineTo(cx + 24, cy - 6); g.stroke(); break; }
      case 'd_hay': { const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(cx + 2, cy + 1, 14, 5, 0, 0, 7); g.fill();
        g.fillStyle = '#d8b450'; g.beginPath(); g.moveTo(cx - 13, cy); g.quadraticCurveTo(cx - 12, cy - 26, cx, cy - 34); g.quadraticCurveTo(cx + 12, cy - 26, cx + 13, cy); g.closePath(); g.fill();
        g.fillStyle = '#b8922e'; g.beginPath(); g.moveTo(cx, cy - 34); g.quadraticCurveTo(cx + 12, cy - 26, cx + 13, cy); g.lineTo(cx + 3, cy); g.closePath(); g.fill();
        g.strokeStyle = '#6a4a28'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(cx, cy - 34); g.lineTo(cx, cy - 40); g.stroke(); break; }
      case 'd_cross': { const [cx, cy] = P(x + 0.5, y + 0.5); // stone cross on a stepped base
        g.fillStyle = '#a89c84'; g.fillRect(cx - 9, cy - 5, 18, 5); g.fillStyle = '#bdb199'; g.fillRect(cx - 6, cy - 9, 12, 4);
        g.fillStyle = '#d2c8b0'; g.fillRect(cx - 3, cy - 40, 6, 31); g.fillRect(cx - 10, cy - 32, 20, 6);
        g.fillStyle = 'rgba(0,0,0,0.15)'; g.fillRect(cx, cy - 40, 3, 31); g.fillRect(cx, cy - 32, 10, 6);
        g.strokeStyle = 'rgba(90,70,50,0.6)'; g.lineWidth = 0.8; g.strokeRect(cx - 1.5, cy - 31, 3, 4); break; }
      case 'd_tree': { const [cx, cy] = P(x + 0.5, y + 0.5); // wishing tree with ribbons
        g.fillStyle = '#5a3a1e'; g.fillRect(cx - 2.5, cy - 18, 5, 18);
        g.fillStyle = '#3f7236'; g.beginPath(); g.arc(cx, cy - 28, 14, 0, 7); g.fill(); g.fillStyle = '#4f8a3f'; g.beginPath(); g.arc(cx - 4, cy - 31, 8, 0, 7); g.fill();
        for (const [ox, oy, c] of [[-10, -22, '#e03a3a'], [8, -20, '#f0f0f0'], [-2, -16, '#3a7fe0'], [11, -28, '#e8c43a'], [-12, -30, '#f0f0f0']]) { g.strokeStyle = c; g.lineWidth = 1.6; g.beginPath(); g.moveTo(cx + ox, cy + oy); g.lineTo(cx + ox + 1, cy + oy + 7); g.stroke(); }
        break; }
      // ---- coin-shop decorations (1.3)
      case 'd_rustaveli': case 'd_fleece': case 'd_wolf': { // statues on stone plinths
        const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(cx + 3, cy + 1, 16, 6, 0, 0, 7); g.fill();
        g.fillStyle = '#cfc4ac'; g.fillRect(cx - 12, cy - 14, 24, 14); g.fillStyle = '#b3a88e'; g.fillRect(cx, cy - 14, 12, 14); g.fillStyle = '#ddd3bc'; g.fillRect(cx - 13, cy - 16, 26, 3);
        const top = cy - 16;
        if (b.type === 'd_rustaveli') { // poet in a long robe, holding a book
          const br = '#5f6e5a', br2 = '#7d8c74';
          g.fillStyle = br; g.beginPath(); g.moveTo(cx - 7, top); g.lineTo(cx - 4, top - 28); g.lineTo(cx + 4, top - 28); g.lineTo(cx + 7, top); g.closePath(); g.fill();
          g.fillStyle = br2; g.fillRect(cx - 4, top - 28, 3, 28);
          g.fillStyle = br; g.beginPath(); g.arc(cx, top - 32, 3.8, 0, 7); g.fill(); g.fillStyle = br2; g.beginPath(); g.arc(cx, top - 34, 3.6, Math.PI, 0); g.fill(); // cap
          g.fillStyle = '#8a7a50'; g.fillRect(cx + 2, top - 22, 8, 6); g.strokeStyle = '#4a4030'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(cx + 6, top - 22); g.lineTo(cx + 6, top - 16); g.stroke(); // open book
        } else if (b.type === 'd_fleece') { // golden ram
          const gd = '#e8c043', gd2 = '#c09020';
          g.fillStyle = gd; g.beginPath(); g.ellipse(cx, top - 10, 12, 7, 0, 0, 7); g.fill();
          for (let k = 0; k < 7; k++) { g.fillStyle = k % 2 ? gd2 : '#f8dc70'; g.beginPath(); g.arc(cx - 9 + k * 3, top - 13 + (k % 2) * 3, 2.6, 0, 7); g.fill(); } // curls
          g.fillStyle = gd; g.beginPath(); g.ellipse(cx + 12, top - 15, 4.5, 3.5, -0.4, 0, 7); g.fill();
          g.strokeStyle = gd2; g.lineWidth = 2; g.beginPath(); g.arc(cx + 11, top - 17, 3.4, Math.PI * 0.8, Math.PI * 2.4); g.stroke(); // horn
          g.strokeStyle = gd2; g.lineWidth = 2; for (const ox of [-7, -3, 4, 8]) { g.beginPath(); g.moveTo(cx + ox, top - 5); g.lineTo(cx + ox, top); g.stroke(); }
          if (this._anch) this._anch.push({ k: 'sparkle', x: cx, y: top - 14 });
        } else { // Colchian wolf, howling
          const w = '#6a6a72', w2 = '#8a8a92';
          g.fillStyle = w; g.beginPath(); g.ellipse(cx - 2, top - 8, 10, 5, 0, 0, 7); g.fill();
          g.beginPath(); g.moveTo(cx + 5, top - 10); g.lineTo(cx + 9, top - 24); g.lineTo(cx + 14, top - 26); g.lineTo(cx + 12, top - 20); g.lineTo(cx + 10, top - 9); g.closePath(); g.fill(); // neck + raised head
          g.fillStyle = w2; g.beginPath(); g.moveTo(cx + 9, top - 25); g.lineTo(cx + 10, top - 30); g.lineTo(cx + 12, top - 26); g.closePath(); g.fill(); // ear
          g.strokeStyle = w; g.lineWidth = 2.4; for (const ox of [-9, -4, 3, 7]) { g.beginPath(); g.moveTo(cx + ox, top - 5); g.lineTo(cx + ox, top); g.stroke(); }
          g.beginPath(); g.moveTo(cx - 11, top - 9); g.quadraticCurveTo(cx - 18, top - 6, cx - 16, top - 1); g.stroke(); // tail
        }
        break;
      }
      case 'd_fountain': { const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = '#a89c84'; g.beginPath(); g.ellipse(cx, cy - 2, 20, 9, 0, 0, 7); g.fill(); g.fillStyle = '#4a8ac0'; g.beginPath(); g.ellipse(cx, cy - 4, 16, 6.5, 0, 0, 7); g.fill();
        g.fillStyle = '#c8bca4'; g.fillRect(cx - 2.5, cy - 22, 5, 18); g.beginPath(); g.ellipse(cx, cy - 22, 8, 3, 0, 0, 7); g.fill();
        if (this._anch) this._anch.push({ k: 'water', x: cx, y: cy - 24 });
        break; }
      case 'd_church': { const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(cx + 3, cy + 1, 17, 6, 0, 0, 7); g.fill();
        g.fillStyle = '#d8cdb0'; g.fillRect(cx - 13, cy - 20, 26, 20); g.fillStyle = '#c2b694'; g.fillRect(cx, cy - 20, 13, 20);
        g.fillStyle = '#a0522d'; g.beginPath(); g.moveTo(cx - 15, cy - 20); g.lineTo(cx, cy - 30); g.lineTo(cx + 15, cy - 20); g.closePath(); g.fill();
        g.fillStyle = '#d8cdb0'; g.fillRect(cx - 5, cy - 40, 10, 12); g.fillStyle = '#8a4a2a'; g.beginPath(); g.moveTo(cx - 6, cy - 40); g.lineTo(cx, cy - 50); g.lineTo(cx + 6, cy - 40); g.closePath(); g.fill(); // drum + cone
        g.strokeStyle = '#e8c043'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(cx, cy - 50); g.lineTo(cx, cy - 57); g.moveTo(cx - 2.5, cy - 54.5); g.lineTo(cx + 2.5, cy - 54.5); g.stroke();
        g.fillStyle = '#4a3020'; g.beginPath(); g.moveTo(cx - 3, cy); g.lineTo(cx - 3, cy - 8); g.arc(cx, cy - 8, 3, Math.PI, 0); g.lineTo(cx + 3, cy); g.fill();
        g.fillStyle = '#2a2a3a'; g.fillRect(cx - 1, cy - 37, 2, 5); break; }
      case 'd_vineyard': { const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = '#6a4a2a'; g.beginPath(); g.ellipse(cx, cy, 22, 9, 0, 0, 7); g.fill();
        for (let r = -1; r <= 1; r++) { const oy = r * 6, ox = r * -10;
          g.strokeStyle = '#5a3a1e'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(cx + ox - 14, cy + oy - 14); g.lineTo(cx + ox + 14, cy + oy - 6); g.stroke();
          for (let k = 0; k < 5; k++) { const px = cx + ox - 12 + k * 6, py = cy + oy - 13 + k * 1.6; g.fillStyle = k % 2 ? '#4f7a35' : '#3f6a2a'; g.beginPath(); g.arc(px, py, 3.4, 0, 7); g.fill(); g.fillStyle = '#5b2a6e'; g.beginPath(); g.arc(px + 1, py + 3, 1.5, 0, 7); g.arc(px + 2.4, py + 4.4, 1.3, 0, 7); g.fill(); } }
        break; }
      case 'd_supra': { const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(cx + 2, cy + 1, 20, 7, 0, 0, 7); g.fill();
        g.fillStyle = '#6a4424'; for (const ox of [-14, 14]) g.fillRect(cx + ox - 1.5, cy - 12, 3, 12);
        g.fillStyle = '#f2ecd8'; g.beginPath(); g.moveTo(cx - 20, cy - 14); g.lineTo(cx + 6, cy - 22); g.lineTo(cx + 20, cy - 14); g.lineTo(cx - 6, cy - 6); g.closePath(); g.fill(); // white tablecloth
        g.fillStyle = '#c8a050'; g.beginPath(); g.ellipse(cx - 8, cy - 13, 4, 2, 0, 0, 7); g.fill(); // bread
        g.fillStyle = '#6a1a2a'; g.fillRect(cx - 1, cy - 22, 3, 8); g.fillRect(cx + 7, cy - 19, 3, 7); // wine jugs
        g.fillStyle = '#b8683a'; g.beginPath(); g.ellipse(cx + 12, cy - 15, 3, 3.6, 0, 0, 7); g.fill(); // qvevri jug
        g.fillStyle = '#e04a3a'; g.beginPath(); g.arc(cx - 2, cy - 11, 1.6, 0, 7); g.arc(cx + 4, cy - 12, 1.6, 0, 7); g.fill(); // pomegranates
        g.fillStyle = '#6a4424'; g.fillRect(cx - 24, cy - 8, 12, 3); g.fillRect(cx + 12, cy - 18, 12, 3); break; }
      case 'd_svan': { const [cx, cy] = P(x + 0.5, y + 0.5); // Svan tower: tall, square, small windows, timber top
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(cx + 4, cy + 1, 14, 5, 0, 0, 7); g.fill();
        g.fillStyle = '#b8ad96'; g.beginPath(); g.moveTo(cx - 9, cy); g.lineTo(cx - 7, cy - 62); g.lineTo(cx + 7, cy - 62); g.lineTo(cx + 9, cy); g.closePath(); g.fill();
        g.fillStyle = '#9a8f78'; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - 62); g.lineTo(cx + 7, cy - 62); g.lineTo(cx + 9, cy); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(80,70,55,0.35)'; g.lineWidth = 0.7; for (let k = 1; k < 10; k++) { g.beginPath(); g.moveTo(cx - 9 + k * 0.2, cy - k * 6); g.lineTo(cx + 9 - k * 0.2, cy - k * 6); g.stroke(); }
        g.fillStyle = '#5a4a3a'; g.fillRect(cx - 10, cy - 66, 20, 5); g.beginPath(); g.moveTo(cx - 10, cy - 66); g.lineTo(cx, cy - 74); g.lineTo(cx + 10, cy - 66); g.closePath(); g.fill();
        g.fillStyle = '#2a2018'; for (const yy of [20, 36, 52]) g.fillRect(cx - 2, cy - yy, 2.4, 4); g.fillRect(cx + 3, cy - 58, 2, 3); break; }
      case 'd_garland': { const [cx, cy] = P(x + 0.5, y + 0.5);
        g.strokeStyle = '#5a3a1e'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx - 16, cy + 2); g.lineTo(cx - 16, cy - 30); g.moveTo(cx + 16, cy - 6); g.lineTo(cx + 16, cy - 38); g.stroke();
        g.strokeStyle = '#3a3a3a'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(cx - 16, cy - 30); g.quadraticCurveTo(cx, cy - 22, cx + 16, cy - 38); g.stroke();
        for (let k = 1; k <= 5; k++) { const u = k / 6, px = cx - 16 + 32 * u, py = (1 - u) * (1 - u) * (cy - 30) + 2 * u * (1 - u) * (cy - 22) + u * u * (cy - 38) + 4;
          g.fillStyle = ['#ff5050', '#ffd040', '#50c0ff', '#60e080', '#ff80d0'][k - 1]; g.fillRect(px - 2.5, py - 3, 5, 6); if (this._anch) this._anch.push({ k: 'bulb', x: px, y: py, c: k }); }
        break; }
      case 'd_garden': { const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = '#8a7a5a'; g.beginPath(); g.ellipse(cx, cy, 22, 10, 0, 0, 7); g.fill(); g.fillStyle = '#3e6a2a'; g.beginPath(); g.ellipse(cx, cy - 1, 19, 8, 0, 0, 7); g.fill();
        const pal = ['#c8203a', '#f0c020', '#ffffff', '#a050d0', '#f08a20', '#3a7fe0'];
        for (let k = 0; k < 26; k++) { const a = hash(k, 7) * 6.28, r = Math.sqrt(hash(7, k)) * 16, fx = cx + Math.cos(a) * r, fy = cy - 1 + Math.sin(a) * r * 0.45; g.strokeStyle = '#2e5a1e'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(fx, fy); g.lineTo(fx, fy - 4); g.stroke(); g.fillStyle = pal[k % pal.length]; g.beginPath(); g.arc(fx, fy - 5, 1.8, 0, 7); g.fill(); }
        g.fillStyle = '#d8cdb0'; g.fillRect(cx - 2, cy - 14, 4, 10); g.beginPath(); g.arc(cx, cy - 15, 3, 0, 7); g.fill(); // small urn
        break; }
      case 'd_ship': { const [cx, cy] = P(x + 0.5, y + 0.5); // Argo-like ship model on a stand
        g.fillStyle = '#6a4424'; g.fillRect(cx - 10, cy - 6, 3, 6); g.fillRect(cx + 7, cy - 6, 3, 6); g.fillRect(cx - 12, cy - 8, 24, 3);
        g.fillStyle = '#8a5a30'; g.beginPath(); g.moveTo(cx - 20, cy - 14); g.quadraticCurveTo(cx, cy - 4, cx + 20, cy - 14); g.lineTo(cx + 24, cy - 20); g.lineTo(cx + 16, cy - 16); g.lineTo(cx - 16, cy - 16); g.lineTo(cx - 22, cy - 22); g.closePath(); g.fill();
        g.fillStyle = '#e8c043'; for (let k = 0; k < 6; k++) g.fillRect(cx - 13 + k * 5, cy - 15, 2, 2);
        g.strokeStyle = '#4a2c14'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(cx, cy - 16); g.lineTo(cx, cy - 42); g.stroke();
        g.fillStyle = '#f0e0c0'; g.beginPath(); g.moveTo(cx - 11, cy - 40); g.lineTo(cx + 11, cy - 40); g.lineTo(cx + 9, cy - 22); g.lineTo(cx - 9, cy - 22); g.closePath(); g.fill();
        g.fillStyle = '#c8203a'; g.fillRect(cx - 10, cy - 33, 20, 3); break; }
      case 'd_stable': { const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(cx + 3, cy + 1, 19, 6, 0, 0, 7); g.fill();
        g.fillStyle = '#8a5a30'; g.fillRect(cx - 16, cy - 18, 32, 18); g.fillStyle = '#7a4e28'; g.fillRect(cx, cy - 18, 16, 18);
        g.fillStyle = '#5a3a1e'; g.beginPath(); g.moveTo(cx - 19, cy - 18); g.lineTo(cx, cy - 30); g.lineTo(cx + 19, cy - 18); g.closePath(); g.fill();
        g.fillStyle = '#2a1a10'; g.fillRect(cx - 10, cy - 13, 9, 13);
        g.fillStyle = '#6a3a1a'; g.beginPath(); g.ellipse(cx - 5, cy - 11, 3, 4, 0, 0, 7); g.fill(); g.fillStyle = '#4a2a10'; g.fillRect(cx - 6, cy - 16, 2, 4); // horse head in the door
        g.fillStyle = '#d8b450'; g.fillRect(cx + 4, cy - 8, 9, 8); break; }
      case 'd_belltower': { const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(cx + 3, cy + 1, 12, 5, 0, 0, 7); g.fill();
        g.fillStyle = '#d0c4a8'; g.fillRect(cx - 7, cy - 30, 14, 30); g.fillStyle = '#b8ac90'; g.fillRect(cx, cy - 30, 7, 30);
        g.fillStyle = '#2a2018'; g.fillRect(cx - 5, cy - 44, 10, 14); g.fillStyle = '#d0c4a8'; g.fillRect(cx - 7, cy - 46, 14, 3); g.fillRect(cx - 7, cy - 31, 14, 2); g.fillRect(cx - 1, cy - 44, 2, 14);
        g.fillStyle = '#c8a040'; g.beginPath(); g.moveTo(cx - 3, cy - 34); g.quadraticCurveTo(cx, cy - 44, cx + 3, cy - 34); g.closePath(); g.fill(); // bell
        g.fillStyle = '#8a4a2a'; g.beginPath(); g.moveTo(cx - 8, cy - 46); g.lineTo(cx, cy - 56); g.lineTo(cx + 8, cy - 46); g.closePath(); g.fill();
        g.strokeStyle = '#e8c043'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(cx, cy - 56); g.lineTo(cx, cy - 62); g.moveTo(cx - 2, cy - 60); g.lineTo(cx + 2, cy - 60); g.stroke(); break; }
      case 'd_pomegranate': { const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(cx + 3, cy + 1, 13, 5, 0, 0, 7); g.fill();
        g.strokeStyle = '#5a3a1e'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx - 1, cy - 14); g.stroke();
        g.fillStyle = '#3a6a2a'; g.beginPath(); g.arc(cx, cy - 24, 13, 0, 7); g.fill(); g.fillStyle = '#4f8a3a'; g.beginPath(); g.arc(cx - 4, cy - 27, 7, 0, 7); g.arc(cx + 6, cy - 21, 6, 0, 7); g.fill();
        g.fillStyle = '#c8202a'; for (const [ox, oy] of [[-7, -20], [5, -28], [8, -18], [-2, -31], [-9, -27], [1, -17]]) { g.beginPath(); g.arc(cx + ox, cy + oy, 2.6, 0, 7); g.fill(); g.fillStyle = '#8a1018'; g.fillRect(cx + ox - 0.6, cy + oy - 3.2, 1.2, 1.2); g.fillStyle = '#c8202a'; }
        break; }
      case 'd_arch': { const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(cx + 3, cy + 1, 18, 6, 0, 0, 7); g.fill();
        g.fillStyle = '#c8bca4'; g.fillRect(cx - 16, cy - 30, 7, 30); g.fillRect(cx + 9, cy - 30, 7, 30);
        g.beginPath(); g.moveTo(cx - 16, cy - 30); g.arc(cx, cy - 30, 16, Math.PI, 0); g.lineTo(cx + 9, cy - 30); g.arc(cx, cy - 30, 9, 0, Math.PI, true); g.closePath(); g.fill();
        g.fillStyle = '#a89c84'; g.fillRect(cx + 9, cy - 30, 7, 30); g.fillStyle = '#d8ccb4'; g.fillRect(cx - 18, cy - 48, 36, 4);
        g.strokeStyle = 'rgba(90,70,50,0.5)'; g.lineWidth = 0.8; for (let k = 0; k < 7; k++) { const a = Math.PI + k * Math.PI / 6; g.beginPath(); g.moveTo(cx + Math.cos(a) * 9, cy - 30 + Math.sin(a) * 9); g.lineTo(cx + Math.cos(a) * 16, cy - 30 + Math.sin(a) * 16); g.stroke(); }
        g.fillStyle = '#c8203a'; g.fillRect(cx - 2, cy - 46, 4, 2); break; }
      case 'd_horse': case 'd_david': case 'd_tamar': { // bronze statues on stone plinths
        const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(cx + 3, cy + 1, 16, 6, 0, 0, 7); g.fill();
        g.fillStyle = '#cfc4ac'; g.fillRect(cx - 12, cy - 16, 24, 16); g.fillStyle = '#b3a88e'; g.fillRect(cx, cy - 16, 12, 16); g.fillStyle = '#ddd3bc'; g.fillRect(cx - 13, cy - 18, 26, 3);
        const br = '#5f6e5a', br2 = '#7d8c74', top = cy - 18;
        if (b.type === 'd_horse') {
          g.fillStyle = br; g.beginPath(); g.ellipse(cx, top - 12, 11, 5, 0, 0, 7); g.fill(); g.beginPath(); g.moveTo(cx + 7, top - 15); g.lineTo(cx + 13, top - 26); g.lineTo(cx + 17, top - 24); g.lineTo(cx + 12, top - 12); g.closePath(); g.fill();
          g.strokeStyle = br; g.lineWidth = 2.4; g.beginPath(); g.moveTo(cx - 7, top - 9); g.lineTo(cx - 8, top); g.moveTo(cx + 6, top - 9); g.lineTo(cx + 10, top - 2); g.stroke();
          g.fillStyle = br2; g.fillRect(cx - 3, top - 28, 6, 12); g.beginPath(); g.arc(cx, top - 31, 3.2, 0, 7); g.fill(); g.strokeStyle = br2; g.lineWidth = 1.6; g.beginPath(); g.moveTo(cx + 3, top - 24); g.lineTo(cx + 12, top - 36); g.stroke();
        } else {
          const tamar = b.type === 'd_tamar';
          g.fillStyle = br; g.beginPath(); g.moveTo(cx - 6, top); g.lineTo(cx - 4, top - 26); g.lineTo(cx + 4, top - 26); g.lineTo(cx + 6, top); g.closePath(); g.fill(); // robe
          g.fillStyle = br2; g.fillRect(cx - 4, top - 26, 3, 26);
          g.fillStyle = br; g.beginPath(); g.arc(cx, top - 30, 3.6, 0, 7); g.fill();
          g.fillStyle = '#c9a84a'; g.beginPath(); g.moveTo(cx - 3.5, top - 33); g.lineTo(cx - 2.5, top - 37); g.lineTo(cx, top - 34.5); g.lineTo(cx + 2.5, top - 37); g.lineTo(cx + 3.5, top - 33); g.closePath(); g.fill(); // crown
          g.strokeStyle = br2; g.lineWidth = 1.8; g.beginPath();
          if (tamar) { g.moveTo(cx + 4, top - 22); g.lineTo(cx + 9, top - 18); g.moveTo(cx + 9, top - 30); g.lineTo(cx + 9, top - 12); } // sceptre
          else { g.moveTo(cx + 4, top - 22); g.lineTo(cx + 10, top - 26); g.moveTo(cx + 10, top - 36); g.lineTo(cx + 10, top - 14); g.moveTo(cx + 6, top - 31); g.lineTo(cx + 14, top - 31); } // sword held like a cross
          g.stroke();
        }
        break;
      }
      case 'post': { // საგუშაგო: wooden lookout on four legs (upgraded: a round stone tower)
        const [cx, cy] = P(x + 0.5, y + 0.5), H = 50;
        if (b.up) {
          g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(cx + 4, cy + 1, 15, 6, 0, 0, 7); g.fill();
          this.drum(g, cx, cy - 2, 12, 56, '#d0c4a8', '#a89c80');
          g.fillStyle = '#c4b899'; for (const o of [-12, -5, 2, 9]) g.fillRect(cx + o, cy - 64, 4, 6);
          g.fillStyle = '#2a2420'; g.fillRect(cx - 2, cy - 40, 2, 7); g.fillRect(cx + 5, cy - 22, 2, 6);
          g.fillStyle = '#6a4a2a'; g.beginPath(); g.moveTo(cx - 14, cy - 62); g.lineTo(cx, cy - 78); g.lineTo(cx + 14, cy - 62); g.closePath(); g.fill();
          this.flag(g, cx, cy - 77, 10, color);
          break;
        }
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(cx + 4, cy + 1, 15, 6, 0, 0, 7); g.fill();
        g.strokeStyle = '#5a3a1e'; g.lineWidth = 3;
        const legs = [[-12, -2], [12, -2], [-7, 4], [7, 4]];
        for (const [ox, oy] of legs) { g.beginPath(); g.moveTo(cx + ox, cy + oy); g.lineTo(cx + ox * 0.7, cy + oy * 0.7 - H); g.stroke(); }
        g.lineWidth = 1.5; g.strokeStyle = '#6e4a2a'; g.beginPath(); g.moveTo(cx - 12, cy - 2); g.lineTo(cx + 8, cy - H * 0.5); g.moveTo(cx + 12, cy - 2); g.lineTo(cx - 8, cy - H * 0.5); g.stroke();
        g.strokeStyle = '#8a6a40'; g.lineWidth = 1.2; for (let k = 0; k < 6; k++) { g.beginPath(); g.moveTo(cx - 4, cy + 4 - k * 8); g.lineTo(cx + 1, cy + 4 - k * 8); g.stroke(); } // ladder rungs
        g.fillStyle = '#8f6034'; g.beginPath(); g.moveTo(cx - 13, cy - H); g.lineTo(cx, cy - H - 6); g.lineTo(cx + 13, cy - H); g.lineTo(cx, cy - H + 6); g.closePath(); g.fill();
        g.fillStyle = '#a87648'; g.fillRect(cx - 13, cy - H - 8, 13, 8); g.fillStyle = '#8a5a30'; g.fillRect(cx, cy - H - 8, 13, 8);
        g.strokeStyle = '#5a3a1e'; g.lineWidth = 1.5; for (const ox of [-11, 11]) { g.beginPath(); g.moveTo(cx + ox, cy - H - 8); g.lineTo(cx + ox, cy - H - 20); g.stroke(); }
        g.fillStyle = '#6a4a2a'; g.beginPath(); g.moveTo(cx - 16, cy - H - 19); g.lineTo(cx, cy - H - 32); g.lineTo(cx + 16, cy - H - 19); g.closePath(); g.fill();
        g.fillStyle = '#54381e'; g.beginPath(); g.moveTo(cx, cy - H - 32); g.lineTo(cx + 16, cy - H - 19); g.lineTo(cx + 2, cy - H - 19); g.closePath(); g.fill();
        this.flag(g, cx, cy - H - 31, 10, color);
        break;
      }
      case 'well': { // ჭა: round stone well with a little roof and a bucket
        const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(cx + 3, cy + 2, 15, 6, 0, 0, 7); g.fill();
        this.drum(g, cx, cy, 12, 12, '#c9bea6', '#a89c84');
        g.fillStyle = '#b5aa92'; g.beginPath(); g.ellipse(cx, cy - 12, 12, 6, 0, 0, 7); g.fill();
        g.fillStyle = '#2a4a6a'; g.beginPath(); g.ellipse(cx, cy - 12, 8.5, 4, 0, 0, 7); g.fill();
        g.fillStyle = 'rgba(160,210,255,0.5)'; g.beginPath(); g.ellipse(cx - 2, cy - 13, 3.5, 1.4, 0, 0, 7); g.fill();
        g.strokeStyle = 'rgba(90,80,64,0.6)'; g.lineWidth = 1; for (const oy of [-4, -8]) { g.beginPath(); g.ellipse(cx, cy + oy, 12, 6, 0, 0.1, Math.PI - 0.1); g.stroke(); }
        g.strokeStyle = '#5a3a1e'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(cx - 11, cy - 12); g.lineTo(cx - 11, cy - 36); g.moveTo(cx + 11, cy - 12); g.lineTo(cx + 11, cy - 36); g.stroke();
        g.lineWidth = 2; g.beginPath(); g.moveTo(cx - 12, cy - 28); g.lineTo(cx + 12, cy - 28); g.stroke();
        g.strokeStyle = '#3a2a1a'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(cx + 2, cy - 28); g.lineTo(cx + 2, cy - 20); g.stroke();
        g.fillStyle = '#7a5030'; g.fillRect(cx - 0.5, cy - 20, 5, 4.5);
        g.fillStyle = '#9a4a2a'; g.beginPath(); g.moveTo(cx - 16, cy - 33); g.lineTo(cx, cy - 44); g.lineTo(cx + 16, cy - 33); g.lineTo(cx + 16, cy - 31); g.lineTo(cx - 16, cy - 31); g.closePath(); g.fill();
        g.fillStyle = '#7a3a20'; g.beginPath(); g.moveTo(cx, cy - 44); g.lineTo(cx + 16, cy - 33); g.lineTo(cx + 16, cy - 31); g.lineTo(cx, cy - 31); g.closePath(); g.fill();
        break;
      }
      case 'campfire': { // კოცონის ბანაკი: fire ring, log benches, a small hide tent
        const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = '#c8b48a'; g.beginPath(); g.moveTo(cx - 22, cy - 2); g.lineTo(cx - 12, cy - 22); g.lineTo(cx - 2, cy - 6); g.closePath(); g.fill(); // tent
        g.fillStyle = '#a8946a'; g.beginPath(); g.moveTo(cx - 12, cy - 22); g.lineTo(cx - 2, cy - 6); g.lineTo(cx - 8, cy - 4); g.closePath(); g.fill();
        g.fillStyle = '#4a3420'; g.beginPath(); g.moveTo(cx - 14, cy - 4); g.lineTo(cx - 12, cy - 14); g.lineTo(cx - 9, cy - 5); g.closePath(); g.fill();
        g.fillStyle = '#6e4a2a'; g.beginPath(); g.ellipse(cx + 14, cy - 1, 7, 2.4, -0.4, 0, 7); g.fill(); g.beginPath(); g.ellipse(cx + 4, cy + 8, 7, 2.4, 0.3, 0, 7); g.fill(); // log benches
        g.fillStyle = '#7a7268'; for (let k = 0; k < 7; k++) { const a = k / 7 * 6.28; g.beginPath(); g.ellipse(cx + 4 + Math.cos(a) * 7, cy - 1 + Math.sin(a) * 3.2, 2.6, 1.6, 0, 0, 7); g.fill(); }
        g.strokeStyle = '#5a3a1e'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx - 1, cy); g.lineTo(cx + 8, cy - 5); g.moveTo(cx + 9, cy); g.lineTo(cx, cy - 5); g.stroke();
        this.flame(g, cx + 4, cy - 2, 0.9);
        break;
      }
      case 'sign': { // ნიშანი: signpost with a rally banner in the owner's colour
        const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(cx + 2, cy + 1, 8, 3, 0, 0, 7); g.fill();
        g.fillStyle = '#9a9080'; g.beginPath(); g.ellipse(cx, cy, 5, 2.4, 0, 0, 7); g.fill();
        g.strokeStyle = '#5a3a1e'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - 34); g.stroke();
        g.fillStyle = '#b8884e'; g.beginPath(); g.moveTo(cx + 1, cy - 26); g.lineTo(cx + 16, cy - 26); g.lineTo(cx + 20, cy - 22); g.lineTo(cx + 16, cy - 18); g.lineTo(cx + 1, cy - 18); g.closePath(); g.fill();
        g.fillStyle = '#a07040'; g.beginPath(); g.moveTo(cx - 1, cy - 16); g.lineTo(cx - 14, cy - 16); g.lineTo(cx - 18, cy - 12); g.lineTo(cx - 14, cy - 8); g.lineTo(cx - 1, cy - 8); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(60,40,20,0.7)'; g.lineWidth = 1; g.beginPath(); g.moveTo(cx + 4, cy - 22); g.lineTo(cx + 14, cy - 22); g.moveTo(cx - 4, cy - 12); g.lineTo(cx - 12, cy - 12); g.stroke();
        this.flag(g, cx, cy - 34, 10, color);
        break;
      }
      case 'catplat': { // ქვამსროლი: stone platform with a big wooden throwing arm
        this.box(g, x, y, s, 0.08, 14, '#c8bca0', '#b8ab8e', '#998e74');
        const [cx, cy] = P(x + 1, y + 1), top = cy - 14;
        g.strokeStyle = '#5a3a1e'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx - 12, top + 4); g.lineTo(cx - 4, top - 18); g.lineTo(cx + 4, top + 4); g.moveTo(cx + 2, top + 6); g.lineTo(cx + 10, top - 16); g.lineTo(cx + 18, top + 6); g.stroke();
        g.strokeStyle = '#7a5230'; g.lineWidth = 3.4; g.beginPath(); g.moveTo(cx - 18, top - 2); g.lineTo(cx + 20, top - 34); g.stroke(); // the arm
        g.fillStyle = '#4a4a4a'; g.fillRect(cx - 22, top - 6, 9, 9); // counterweight
        g.strokeStyle = '#3a2a1a'; g.lineWidth = 1; g.beginPath(); g.moveTo(cx + 20, top - 34); g.lineTo(cx + 22, top - 24); g.stroke();
        g.fillStyle = '#8a8276'; g.beginPath(); g.arc(cx + 22, top - 22, 3.6, 0, 7); g.fill();
        g.fillStyle = '#9a9286'; for (const [ox, oy] of [[12, 2], [16, 4], [14, -1]]) { g.beginPath(); g.arc(cx + ox, top + oy + 8, 2.6, 0, 7); g.fill(); } // stone pile
        this.flag(g, cx - 18, top - 4, 10, color);
        break;
      }
      case 'bell': { // განგაშის ზარი: a wooden frame with a bronze bell
        const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(cx + 3, cy + 1, 13, 5, 0, 0, 7); g.fill();
        g.strokeStyle = '#5a3a1e'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx - 11, cy); g.lineTo(cx - 9, cy - 34); g.moveTo(cx + 11, cy); g.lineTo(cx + 9, cy - 34); g.stroke();
        g.fillStyle = '#6a4424'; g.fillRect(cx - 13, cy - 37, 26, 4);
        g.fillStyle = '#8a4a2a'; g.beginPath(); g.moveTo(cx - 15, cy - 37); g.lineTo(cx, cy - 46); g.lineTo(cx + 15, cy - 37); g.closePath(); g.fill();
        if (this._anch) this._anch.push({ k: 'bell', x: cx, y: cy - 33 }); else { g.fillStyle = '#c8a040'; g.beginPath(); g.moveTo(cx - 6, cy - 20); g.quadraticCurveTo(cx, cy - 36, cx + 6, cy - 20); g.closePath(); g.fill(); }
        break;
      }
      case 'infirmary': { // ლაზარეთი: white house with a red cross, a bench and herbs
        this.box(g, x, y, s, 0.2, 22, '#efe8d8', '#e2dac6', '#c4bba6');
        this.win(g, x, y, s, 0.2, 'L', 0.5, 8, 3, 6, false); this.door(g, x, y, s, 0.2, 'R', 0.5, 7, 11);
        this.pyramid(g, x, y, s, 0.14, 22, 16, '#9a5a3a', '#7a4428');
        const [cx, cy] = P(x + s / 2, y + s / 2);
        g.fillStyle = '#ffffff'; g.fillRect(cx - 7, cy - 52, 14, 14); g.fillStyle = '#d02a2a'; g.fillRect(cx - 2, cy - 50, 4, 10); g.fillRect(cx - 5, cy - 47, 10, 4);
        const [kx, ky] = this.facePt(x, y, s, 0.05, 'L', 0.2); g.fillStyle = '#4f8a3a'; for (let k = 0; k < 5; k++) { g.beginPath(); g.arc(kx + k * 3, ky - 3 - (k % 2) * 2, 2.4, 0, 7); g.fill(); }
        break;
      }
      case 'marani': { // მარანი: low stone cellar, qvevri necks in the floor, a vine over the door
        this.box(g, x, y, s, 0.15, 16, '#c8bca0', '#b8ab8e', '#998e74');
        this.pyramid(g, x, y, s, 0.1, 16, 12, '#8a5a34', '#6a4426');
        this.door(g, x, y, s, 0.15, 'R', 0.5, 8, 11);
        const [cx, cy] = P(x + s / 2, y + s / 2);
        for (const [ox, oy] of [[-22, 8], [-14, 14], [14, 14]]) { g.fillStyle = '#9a5a30'; g.beginPath(); g.ellipse(cx + ox, cy + oy, 4, 2, 0, 0, 7); g.fill(); g.fillStyle = '#3a2010'; g.beginPath(); g.ellipse(cx + ox, cy + oy, 2.4, 1.1, 0, 0, 7); g.fill(); }
        const [vx, vy] = this.facePt(x, y, s, 0.15, 'R', 0.5); g.strokeStyle = '#4f7a35'; g.lineWidth = 2; g.beginPath(); g.moveTo(vx - 8, vy - 12); g.quadraticCurveTo(vx, vy - 20, vx + 8, vy - 12); g.stroke();
        g.fillStyle = '#5b2a6e'; for (const ox of [-5, 0, 5]) { g.beginPath(); g.arc(vx + ox, vy - 13, 1.6, 0, 7); g.fill(); }
        break;
      }
      case 'tower': { // Svan tower
        this.box(g, x, y, s, 0.12, 70, '#cdc2aa', '#c3b89f', '#9d927a');
        const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = '#2e2a26';
        g.fillRect(cx - 12, cy - 54, 2.5, 6); g.fillRect(cx + 8, cy - 54, 2.5, 6); g.fillRect(cx - 10, cy - 32, 2.5, 6); g.fillRect(cx + 6, cy - 22, 2.5, 6);
        { const [, r, b, l] = this.corners(x, y, s, 0.12); g.strokeStyle = 'rgba(60,50,40,0.6)'; g.lineWidth = 2; g.beginPath(); g.moveTo(l[0], l[1] - 62); g.lineTo(b[0], b[1] - 62); g.lineTo(r[0], r[1] - 62); g.stroke(); }
        const [ax2, ay2] = this.pyramid(g, x, y, s, 0.06, 70, 10, '#707a80', '#565f64');
        if (b.up) {
          g.strokeStyle = '#5a3a1e'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(ax2 - 9, ay2 + 14); g.lineTo(ax2, ay2 + 2); g.lineTo(ax2 + 9, ay2 + 14); g.stroke();
          g.strokeStyle = '#7a5230'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(ax2 - 12, ay2 + 6); g.lineTo(ax2 + 16, ay2 - 10); g.stroke();
          g.fillStyle = '#4a4a4a'; g.fillRect(ax2 - 15, ay2 + 3, 6, 6);
          g.fillStyle = '#8a8276'; g.beginPath(); g.arc(ax2 + 17, ay2 - 12, 4, 0, 7); g.fill(); g.fillStyle = '#a89e90'; g.beginPath(); g.arc(ax2 + 16, ay2 - 13.5, 1.6, 0, 7); g.fill();
        } else this.flag(g, cx, cy - 80, 14, color);
        break;
      }
    }
  }
  // ---- Georgian-style fences, walls and gates (links: neighbor offsets) ----
  drawWall(g, b, color, building) {
    const [cx, cy] = iso(b.x + 0.5, b.y + 0.5);
    const links = b.links || [];
    if (building) g.globalAlpha = 0.45 + 0.5 * b.progress / 100;
    if (b.type === 'fence') {
      for (const [dx, dy] of links) this.wattle(g, cx, cy, ...iso(b.x + 0.5 + dx * 0.5, b.y + 0.5 + dy * 0.5));
      g.strokeStyle = '#5a3a1e'; g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(cx, cy + 1); g.lineTo(cx, cy - 17); g.stroke();
      if (!links.length) for (const o of [-6, 6]) { g.beginPath(); g.moveTo(cx + o, cy + 1); g.lineTo(cx + o, cy - 14); g.stroke(); }
      g.fillStyle = color; g.fillRect(cx - 1.5, cy - 19, 3, 3);
    } else if (b.type === 'wall') {
      for (const [dx, dy] of links) this.stoneSeg(g, cx, cy, ...iso(b.x + 0.5 + dx * 0.5, b.y + 0.5 + dy * 0.5));
      this.box(g, b.x, b.y, 1, 0.28, 26, '#d2c6a8', '#c4b799', '#a3977c');
      g.fillStyle = '#c9bc9e'; const [tx, ty] = iso(b.x + 0.5, b.y + 0.5);
      g.fillRect(tx - 6, ty - 31, 4, 5); g.fillRect(tx + 2, ty - 31, 4, 5);
      g.fillStyle = color; g.fillRect(tx - 2, ty - 12, 4, 4);
    } else if (b.type === 'palisade') { // pointed logs, lashed together
      const log = (px, py, h) => { g.fillStyle = '#7a5230'; g.fillRect(px - 2, py - h, 4, h); g.fillStyle = '#9a7048'; g.fillRect(px - 2, py - h, 1.5, h); g.fillStyle = '#c8a070'; g.beginPath(); g.moveTo(px - 2, py - h); g.lineTo(px, py - h - 4); g.lineTo(px + 2, py - h); g.closePath(); g.fill(); };
      for (const [dx, dy] of links) { const [ex, ey] = iso(b.x + 0.5 + dx * 0.5, b.y + 0.5 + dy * 0.5); for (let k = 1; k <= 3; k++) { const u = k / 4; log(cx + (ex - cx) * u, cy + (ey - cy) * u + 2, 18 + (k % 2) * 3); } }
      log(cx - 3, cy + 2, 20); log(cx + 3, cy + 2, 22); log(cx, cy + 4, 19);
      g.strokeStyle = '#4a3020'; g.lineWidth = 1; g.beginPath(); g.moveTo(cx - 6, cy - 10); g.lineTo(cx + 6, cy - 10); g.stroke();
    } else if (b.type === 'bastion') { // a squat stone corner tower that shoots
      for (const [dx, dy] of links) this.stoneSeg(g, cx, cy, ...iso(b.x + 0.5 + dx * 0.5, b.y + 0.5 + dy * 0.5));
      this.box(g, b.x, b.y, 1, 0.02, 36, '#cfc3a4', '#bfb293', '#9e9276');
      const [tx, ty] = iso(b.x + 0.5, b.y + 0.5);
      g.fillStyle = '#c9bc9e'; for (const o of [-13, -6, 1, 8]) g.fillRect(tx + o, ty - 44, 5, 6); // battlements
      g.fillStyle = '#2a2420'; g.fillRect(tx - 8, ty - 26, 2, 7); g.fillRect(tx + 6, ty - 24, 2, 7); // arrow slits
      this.flag(g, tx, ty - 44, 12, color);
    } else { // gate — stone arch with wooden doors
      for (const [dx, dy] of links) this.stoneSeg(g, cx, cy, ...iso(b.x + 0.5 + dx * 0.5, b.y + 0.5 + dy * 0.5));
      this.box(g, b.x, b.y, 1, 0.08, 34, '#d8ccae', '#c8bb9e', '#a89c80');
      const [, r, bt, l] = this.corners(b.x, b.y, 1, 0.08);
      for (const [p1, p2] of [[l, bt], [bt, r]]) {
        const mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2;
        g.fillStyle = '#2a1e14'; g.beginPath(); g.moveTo(mx - 9, my + 1); g.lineTo(mx - 9, my - 14); g.quadraticCurveTo(mx, my - 26, mx + 9, my - 14); g.lineTo(mx + 9, my + 1); g.closePath(); g.fill();
        g.fillStyle = '#7a4e28'; g.fillRect(mx - 7, my - 13, 6.5, 13); g.fillRect(mx + 0.5, my - 13, 6.5, 13);
        g.fillStyle = '#c8a050'; g.fillRect(mx - 2, my - 7, 1.5, 1.5); g.fillRect(mx + 1, my - 7, 1.5, 1.5);
      }
      const [tx, ty] = iso(b.x + 0.5, b.y + 0.5);
      g.fillStyle = '#c4b799'; for (const o of [-10, -3, 4]) g.fillRect(tx + o, ty - 40, 5, 6);
      this.flag(g, tx, ty - 40, 14, color);
    }
    if (b.up && !building && b.type !== 'fence') { // ეკლები
      const [tx, ty] = iso(b.x + 0.5, b.y + 0.5);
      const stake = (x, y, lean) => { g.strokeStyle = '#3a3a40'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + lean, y - 8); g.stroke(); g.fillStyle = '#c8ccd2'; g.beginPath(); g.moveTo(x + lean - 1.2, y - 6.5); g.lineTo(x + lean * 1.3, y - 11); g.lineTo(x + lean + 1.2, y - 6.5); g.closePath(); g.fill(); };
      for (const [dx, dy] of links) { const [ex, ey] = iso(b.x + 0.5 + dx * 0.5, b.y + 0.5 + dy * 0.5); for (let k = 1; k <= 3; k++) { const u = k / 4; stake(tx + (ex - tx) * u, ty + (ey - ty) * u + 2, (k % 2 ? -1 : 1) * 3); } }
      for (const o of [-7, 0, 7]) stake(tx + o, ty + 4, o * 0.5);
    }
    g.globalAlpha = 1;
  }
  wattle(g, x1, y1, x2, y2) { // woven hazel fence panel — წნული ღობე
    g.fillStyle = '#7a5530';
    g.beginPath(); g.moveTo(x1, y1 - 2); g.lineTo(x2, y2 - 2); g.lineTo(x2, y2 - 14); g.lineTo(x1, y1 - 14); g.closePath(); g.fill();
    for (let k = 0; k < 4; k++) {
      g.strokeStyle = k % 2 ? '#a07a48' : '#5e3f20'; g.lineWidth = 2;
      g.beginPath();
      for (let t = 0; t <= 1.001; t += 0.25) {
        const px = x1 + (x2 - x1) * t, py = y1 + (y2 - y1) * t - 4 - k * 3 + Math.sin(t * 12 + k * 3) * 0.9;
        t ? g.lineTo(px, py) : g.moveTo(px, py);
      }
      g.stroke();
    }
    g.strokeStyle = '#4a2f18'; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo((x1 + x2) / 2, (y1 + y2) / 2); g.lineTo((x1 + x2) / 2, (y1 + y2) / 2 - 16); g.stroke();
  }
  stoneSeg(g, x1, y1, x2, y2) {
    const h = 20;
    g.fillStyle = '#b4a78b';
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.lineTo(x2, y2 - h); g.lineTo(x1, y1 - h); g.closePath(); g.fill();
    g.fillStyle = '#d4c8aa';
    g.beginPath(); g.moveTo(x1, y1 - h); g.lineTo(x2, y2 - h); g.lineTo(x2, y2 - h - 4); g.lineTo(x1, y1 - h - 4); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(80,70,55,0.35)'; g.lineWidth = 0.8;
    for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(x1, y1 - k * 5); g.lineTo(x2, y2 - k * 5); g.stroke(); }
  }

  corners(x, y, s, inset) { // returns [top, right, bottom, left] on screen, whatever the rotation
    const p = [iso(x + inset, y + inset), iso(x + s - inset, y + inset), iso(x + s - inset, y + s - inset), iso(x + inset, y + s - inset)];
    const top = p.reduce((a, b) => b[1] < a[1] ? b : a), bot = p.reduce((a, b) => b[1] > a[1] ? b : a);
    const lft = p.reduce((a, b) => b[0] < a[0] ? b : a), rgt = p.reduce((a, b) => b[0] > a[0] ? b : a);
    return [top, rgt, bot, lft];
  }
  // a point on the visible left (l->b) or right (b->r) face, f = 0..1 along it
  facePt(x, y, s, inset, side, f) {
    const [, r, b, l] = this.corners(x, y, s, inset);
    const [a, c] = side === 'L' ? [l, b] : [b, r];
    return [a[0] + (c[0] - a[0]) * f, a[1] + (c[1] - a[1]) * f];
  }
  box(g, x, y, s, inset, h, top, left, right, tex = 'stone') {
    const [t, r, b, l] = this.corners(x, y, s, inset);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.moveTo(r[0] + 8, r[1] + 4); g.lineTo(b[0] + 8, b[1] + 4); g.lineTo(l[0] + 8, l[1] + 4); g.lineTo(...l); g.lineTo(...b); g.lineTo(...r); g.fill();
    g.fillStyle = left; g.beginPath(); g.moveTo(...l); g.lineTo(...b); g.lineTo(b[0], b[1] - h); g.lineTo(l[0], l[1] - h); g.closePath(); g.fill();
    g.fillStyle = right; g.beginPath(); g.moveTo(...b); g.lineTo(...r); g.lineTo(r[0], r[1] - h); g.lineTo(b[0], b[1] - h); g.closePath(); g.fill();
    if (tex) { this.tex(g, l, b, h, tex, x * 7 + y); this.tex(g, b, r, h, tex, x * 3 + y * 5 + 1); }
    g.fillStyle = top; g.beginPath(); g.moveTo(t[0], t[1] - h); g.lineTo(r[0], r[1] - h); g.lineTo(b[0], b[1] - h); g.lineTo(l[0], l[1] - h); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 1; g.beginPath(); g.moveTo(b[0], b[1]); g.lineTo(b[0], b[1] - h); g.stroke();
    g.strokeStyle = 'rgba(255,250,235,0.35)'; g.beginPath(); g.moveTo(l[0], l[1] - h); g.lineTo(b[0], b[1] - h); g.lineTo(r[0], r[1] - h); g.stroke();
  }
  // texture one visible wall face from a (left foot) to c (right foot), h high
  tex(g, a, c, h, kind, seed) {
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]); if (len < 2 || h < 3) return;
    const ux = (c[0] - a[0]) / len, uy = (c[1] - a[1]) / len;
    g.save(); g.beginPath(); g.moveTo(...a); g.lineTo(...c); g.lineTo(c[0], c[1] - h); g.lineTo(a[0], a[1] - h); g.closePath(); g.clip();
    if (kind === 'stone') {
      g.strokeStyle = 'rgba(55,45,35,0.3)'; g.lineWidth = 0.8;
      for (let k = 1, row = 0; k * 5 < h; k++, row++) {
        const yy = -k * 5; g.beginPath(); g.moveTo(a[0], a[1] + yy); g.lineTo(c[0], c[1] + yy);
        for (let d = (row % 2) * 4 + 2; d < len; d += 8) { const px = a[0] + ux * d, py = a[1] + uy * d + yy; g.moveTo(px, py); g.lineTo(px, py + 5); }
        g.stroke();
      }
      g.fillStyle = 'rgba(255,255,255,0.13)';
      for (let k = 0, n = len * h / 70; k < n; k++) { const d = hash(k + seed, seed * 3 + 1) * len, hh = hash(seed + 2, k * 7) * h; g.fillRect(a[0] + ux * d, a[1] + uy * d - hh, 3, 1.2); }
    } else if (kind === 'plank') {
      g.strokeStyle = 'rgba(40,24,10,0.38)'; g.lineWidth = 0.9; g.beginPath();
      for (let d = 3; d < len; d += 4.5) { const px = a[0] + ux * d, py = a[1] + uy * d; g.moveTo(px, py); g.lineTo(px, py - h); }
      g.stroke();
      g.fillStyle = 'rgba(30,18,8,0.45)';
      for (let k = 0, n = len / 9; k < n; k++) { const d = hash(k, seed) * len, hh = 3 + hash(seed, k) * (h - 6); g.fillRect(a[0] + ux * d, a[1] + uy * d - hh, 1.2, 1.2); }
    } else if (kind === 'plaster') {
      g.fillStyle = 'rgba(90,70,50,0.12)';
      for (let k = 0, n = len * h / 50; k < n; k++) { const d = hash(k + seed, 5) * len, hh = hash(9, k + seed) * h; g.fillRect(a[0] + ux * d, a[1] + uy * d - hh, 2, 2); }
    }
    g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.moveTo(...a); g.lineTo(...c); g.lineTo(c[0], c[1] - 4); g.lineTo(a[0], a[1] - 4); g.closePath(); g.fill(); // ground contact shade
    g.restore();
  }
  pyramid(g, x, y, s, inset, h, rh, c1, c2, tiles = true) {
    const [t, r, b, l] = this.corners(x, y, s, inset);
    const [cx, cy] = iso(x + s / 2, y + s / 2);
    const ax = cx, ay = cy - h - rh - (s * 5);
    const f = (p, q, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(p[0], p[1] - h); g.lineTo(q[0], q[1] - h); g.lineTo(ax, ay); g.closePath(); g.fill(); };
    f(t, l, c1); f(t, r, c2); f(l, b, c1); f(b, r, c2);
    if (tiles) { // tile courses on the two front faces + eave shadow + ridge light
      g.lineWidth = 0.9;
      for (const [p, q] of [[l, b], [b, r]]) {
        g.strokeStyle = 'rgba(30,10,5,0.32)'; g.beginPath();
        for (let k = 1; k < 7; k++) { const u = k / 7; g.moveTo(p[0] + (ax - p[0]) * u, p[1] - h + (ay - p[1] + h) * u); g.lineTo(q[0] + (ax - q[0]) * u, q[1] - h + (ay - q[1] + h) * u); }
        g.stroke();
        g.strokeStyle = 'rgba(30,10,5,0.18)'; g.beginPath();
        const n = Math.max(3, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 7));
        for (let k = 1; k < n; k++) { const u = k / n, bx = p[0] + (q[0] - p[0]) * u, by = p[1] - h + (q[1] - p[1]) * u; g.moveTo(bx, by); g.lineTo(bx + (ax - bx) * 0.9, by + (ay - by) * 0.9); }
        g.stroke();
      }
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(l[0], l[1] - h + 1); g.lineTo(b[0], b[1] - h + 1); g.lineTo(r[0], r[1] - h + 1); g.stroke();
      g.strokeStyle = 'rgba(255,235,200,0.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(b[0], b[1] - h); g.lineTo(ax, ay); g.stroke();
    }
    return [ax, ay];
  }
  drum(g, cx, cy, r, h, c1, c2) {
    g.fillStyle = c2; g.fillRect(cx - r, cy - h, r * 2, h);
    g.fillStyle = c1; g.fillRect(cx - r, cy - h, r, h);
    g.beginPath(); g.ellipse(cx, cy, r, r / 2, 0, 0, Math.PI); g.fillStyle = c2; g.fill();
    g.fillStyle = '#3a3530'; for (let k = -1; k <= 1; k++) g.fillRect(cx + k * 6 - 1, cy - h + 4, 2, 6);
  }
  cone(g, cx, cy, r, h, c1, c2) {
    g.fillStyle = c2; g.beginPath(); g.moveTo(cx - r, cy); g.lineTo(cx, cy - h); g.lineTo(cx + r, cy); g.ellipse(cx, cy, r, r / 2, 0, 0, Math.PI); g.fill();
    g.fillStyle = c1; g.beginPath(); g.moveTo(cx - r, cy); g.lineTo(cx, cy - h); g.lineTo(cx, cy + r / 2); g.closePath(); g.fill();
  }
  crenels(g, x, y, s, inset, h, col) {
    g.fillStyle = col;
    for (let k = 0; k <= 4; k++) {
      for (const [a, c] of [[x + inset + k * (s - 2 * inset) / 4, y + s - inset], [x + s - inset, y + inset + k * (s - 2 * inset) / 4]]) {
        const [px, py] = iso(a, c); g.fillRect(px - 3, py - h - 6, 6, 6);
      }
    }
  }
  trim(g, x, y, s, inset, h, color) { // team-coloured band under the eaves
    const [, r, b, l] = this.corners(x, y, s, inset);
    g.fillStyle = color; g.beginPath(); g.moveTo(l[0], l[1] - h + 2); g.lineTo(b[0], b[1] - h + 2); g.lineTo(r[0], r[1] - h + 2); g.lineTo(r[0], r[1] - h + 6); g.lineTo(b[0], b[1] - h + 6); g.lineTo(l[0], l[1] - h + 6); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.moveTo(b[0], b[1] - h + 2); g.lineTo(r[0], r[1] - h + 2); g.lineTo(r[0], r[1] - h + 6); g.lineTo(b[0], b[1] - h + 6); g.closePath(); g.fill();
  }
  stripe(g, x, y, s, inset, w, color) {
    const [, r, b, l] = this.corners(x, y, s, inset);
    g.fillStyle = color;
    g.beginPath(); g.moveTo(l[0], l[1] - 2); g.lineTo(b[0], b[1] - 2); g.lineTo(r[0], r[1] - 2); g.lineTo(r[0], r[1] - 2 - w); g.lineTo(b[0], b[1] - 2 - w); g.lineTo(l[0], l[1] - 2 - w); g.closePath(); g.fill();
  }
  flag(g, x, y, h, color) {
    g.strokeStyle = '#3a2a1a'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - h); g.stroke();
    g.fillStyle = '#d8b850'; g.beginPath(); g.arc(x, y - h - 1, 1.6, 0, 7); g.fill();
    if (this._anch) this._anch.push({ k: 'flag', x, y: y - h, color }); else this.cloth(g, x, y - h, color, 0);
  }
  cloth(g, x, y, color, t, banner) { // team banner, waving
    const w1 = Math.sin(t * 4 + x * 0.1) * 1.6, w2 = Math.sin(t * 4 + 1.3 + x * 0.1) * 2.2;
    g.fillStyle = color; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 7, y + w1, x + 15, y + 2 + w2); g.lineTo(x + 15, y + 10 + w2); g.quadraticCurveTo(x + 7, y + 8 + w1, x, y + 9); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.moveTo(x + 7, y + 0.5 + w1); g.quadraticCurveTo(x + 11, y + 1 + w2, x + 15, y + 2 + w2); g.lineTo(x + 15, y + 10 + w2); g.quadraticCurveTo(x + 11, y + 9 + w2, x + 7, y + 8.5 + w1); g.closePath(); g.fill();
    this.emblem(g, x + 7, y + 5 + w1, banner);
  }
  emblem(g, x, y, banner) { // banner designs from the shop
    const gold = '#f0d060', w = 'rgba(255,240,200,0.92)';
    if (banner === 'ban_lion') { g.fillStyle = gold; g.beginPath(); g.ellipse(x, y + 0.5, 3, 1.6, 0, 0, 7); g.fill(); g.beginPath(); g.arc(x + 2.6, y - 1, 1.6, 0, 7); g.fill(); g.fillRect(x - 2.6, y + 1, 0.8, 2); g.fillRect(x + 1.6, y + 1, 0.8, 2); g.fillRect(x - 3.6, y - 1.6, 0.8, 2); }
    else if (banner === 'ban_eagle') { g.fillStyle = gold; g.beginPath(); g.moveTo(x - 4, y - 2); g.lineTo(x, y + 1); g.lineTo(x + 4, y - 2); g.lineTo(x + 1.2, y + 3); g.lineTo(x - 1.2, y + 3); g.closePath(); g.fill(); g.beginPath(); g.arc(x - 1, y - 1.6, 0.9, 0, 7); g.arc(x + 1, y - 1.6, 0.9, 0, 7); g.fill(); }
    else if (banner === 'ban_borjgali') { g.strokeStyle = gold; g.lineWidth = 0.9; g.beginPath(); for (let k = 0; k < 7; k++) { const a = k / 7 * 6.28; g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * 2.6 - Math.sin(a) * 1.6, y + Math.sin(a) * 2.6 + Math.cos(a) * 1.6, x + Math.cos(a + 0.6) * 3.4, y + Math.sin(a + 0.6) * 3.4); } g.stroke(); }
    else if (banner === 'ban_vine') { g.fillStyle = '#7a3a8a'; for (const [ox, oy] of [[0, 0], [-1.2, -1.2], [1.2, -1.2], [-0.6, 1.2], [0.6, 1.2], [0, 2.3]]) { g.beginPath(); g.arc(x + ox, y + oy - 0.5, 0.85, 0, 7); g.fill(); } g.fillStyle = '#6fc04a'; g.beginPath(); g.ellipse(x + 2, y - 2.4, 1.6, 0.9, -0.5, 0, 7); g.fill(); }
    else if (banner === 'ban_pass') { g.fillStyle = gold; g.beginPath(); for (let k = 0; k < 10; k++) { const r = k % 2 ? 1.4 : 3.2, a = -1.57 + k * 0.628; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.closePath(); g.fill(); }
    else { g.fillStyle = w; g.fillRect(x - 1, y - 1.5, 1.2, 3); g.fillRect(x - 2, y - 0.5, 3.2, 1.1); }
  }
  smoke(x, y) { if (this._anch) this._anch.push({ k: 'smoke', x, y }); }
  flame(g, x, y, sz) { if (this._anch) this._anch.push({ k: 'flame', x, y, sz }); else this.fire(g, x, y, sz, 0); }
  fire(g, x, y, sz, t) {
    for (const [col, w, hgt, ph] of [['#d8401a', 6, 15, 0], ['#ff9a2a', 4.5, 12, 1.7], ['#ffe070', 2.5, 7, 3.1]]) {
      const fl = Math.sin(t * 13 + ph + x) * 2 * sz;
      g.fillStyle = col; g.beginPath(); g.moveTo(x - w * sz, y); g.quadraticCurveTo(x - w * 0.6 * sz, y - hgt * 0.6 * sz, x + fl, y - hgt * sz); g.quadraticCurveTo(x + w * 0.6 * sz, y - hgt * 0.6 * sz, x + w * sz, y); g.closePath(); g.fill();
    }
  }
  geoFlag(g, x, y, t) { // საქართველოს დროშა: St George's cross + four Bolnisi crosses, waving
    const W2 = 26, H2 = 17, wv = (u) => Math.sin(t * 3.5 + u * 5) * 1.8 * u;
    const P2 = (u, v) => [x + u * W2, y + v * H2 + wv(u)];
    const quad = (u0, v0, u1, v1, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(...P2(u0, v0)); g.lineTo(...P2(u1, v0)); g.lineTo(...P2(u1, v1)); g.lineTo(...P2(u0, v1)); g.closePath(); g.fill(); };
    quad(0, 0, 1, 1, '#ffffff'); quad(0, 0.4, 1, 0.6, '#d2232a'); quad(0.43, 0, 0.57, 1, '#d2232a');
    for (const [u, v] of [[0.215, 0.2], [0.785, 0.2], [0.215, 0.8], [0.785, 0.8]]) { quad(u - 0.025, v - 0.11, u + 0.025, v + 0.11, '#d2232a'); quad(u - 0.06, v - 0.035, u + 0.06, v + 0.035, '#d2232a'); }
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(...P2(0, 0)); g.lineTo(...P2(1, 0)); g.lineTo(...P2(1, 1)); g.lineTo(...P2(0, 1)); g.stroke();
  }
  pigeon(g, x, y, dir, t) { // white dove, wings flapping
    const f = Math.sin(t) * 6;
    g.save(); g.translate(x, y); g.scale(dir, 1);
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.beginPath(); g.ellipse(0, 70, 8, 3, 0, 0, 7); g.fill();
    g.fillStyle = '#ffffff'; g.strokeStyle = 'rgba(60,70,90,0.6)'; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(-2, 0); g.quadraticCurveTo(-8, -6 - f, -14, -3 - f * 1.6); g.quadraticCurveTo(-7, 1, -2, 2); g.closePath(); g.fill(); g.stroke();
    g.beginPath(); g.ellipse(0, 1, 8, 3.5, -0.1, 0, 7); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(-7, 1); g.lineTo(-12, -1); g.lineTo(-12, 4); g.closePath(); g.fill(); g.stroke(); // tail
    g.beginPath(); g.arc(7, -1, 2.6, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#e8a040'; g.beginPath(); g.moveTo(9.4, -1.2); g.lineTo(12, -0.4); g.lineTo(9.4, 0.4); g.fill();
    g.fillStyle = '#222'; g.fillRect(7.4, -1.9, 0.9, 0.9);
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(1, 0); g.quadraticCurveTo(-3, -7 + f, -9, -6 + f * 1.4); g.quadraticCurveTo(-3, -1, 1, 2); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = '#5a8a3a'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(10, 0); g.quadraticCurveTo(13, 3, 15, 2); g.stroke(); // olive twig
    g.restore();
  }
  glow(x, y) { if (this._anch) this._anch.push({ k: 'glow', x, y }); }
  // a window on a visible face: side L/R, f along face, at height hb, size w x wh
  win(g, x, y, s, inset, side, f, hb, w = 4, wh = 7, lit = true) {
    const [wx, wy] = this.facePt(x, y, s, inset, side, f);
    g.fillStyle = '#4a3220'; g.fillRect(wx - w / 2 - 1, wy - hb - wh - 1, w + 2, wh + 2); g.beginPath(); g.arc(wx, wy - hb - wh, w / 2 + 1, Math.PI, 0); g.fill();
    g.fillStyle = lit ? '#e8c070' : '#2a221c'; g.fillRect(wx - w / 2, wy - hb - wh, w, wh); g.beginPath(); g.arc(wx, wy - hb - wh, w / 2, Math.PI, 0); g.fill();
    g.fillStyle = 'rgba(80,50,20,0.7)'; g.fillRect(wx - 0.4, wy - hb - wh - 1, 0.8, wh + 1);
  }
  door(g, x, y, s, inset, side, f, w = 7, h = 12) {
    const [dx, dy] = this.facePt(x, y, s, inset, side, f);
    g.fillStyle = '#5a4a38'; g.beginPath(); g.moveTo(dx - w / 2 - 1.5, dy); g.lineTo(dx - w / 2 - 1.5, dy - h); g.quadraticCurveTo(dx, dy - h - w * 0.9, dx + w / 2 + 1.5, dy - h); g.lineTo(dx + w / 2 + 1.5, dy); g.fill();
    g.fillStyle = '#6a4424'; g.beginPath(); g.moveTo(dx - w / 2, dy); g.lineTo(dx - w / 2, dy - h); g.quadraticCurveTo(dx, dy - h - w * 0.7, dx + w / 2, dy - h); g.lineTo(dx + w / 2, dy); g.fill();
    g.strokeStyle = 'rgba(30,18,8,0.55)'; g.lineWidth = 0.7; g.beginPath(); for (let k = -w / 2 + 2; k < w / 2; k += 2) { g.moveTo(dx + k, dy); g.lineTo(dx + k, dy - h - 1); } g.stroke();
    g.fillStyle = '#c8a050'; g.fillRect(dx + w / 2 - 2, dy - h / 2, 1.2, 1.2);
  }
  // props
  barrel(g, x, y) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(x + 1, y, 5, 2, 0, 0, 7); g.fill(); g.fillStyle = '#7a4e28'; g.fillRect(x - 4, y - 9, 8, 9); g.fillStyle = '#93623a'; g.fillRect(x - 4, y - 9, 4, 9); g.fillStyle = '#9a7a5a'; g.beginPath(); g.ellipse(x, y - 9, 4, 1.6, 0, 0, 7); g.fill(); g.fillStyle = '#3a3a3a'; g.fillRect(x - 4, y - 7, 8, 0.9); g.fillRect(x - 4, y - 2.5, 8, 0.9); }
  crate(g, x, y) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x - 3, y - 1, 10, 2); g.fillStyle = '#a07a44'; g.fillRect(x - 4, y - 8, 8, 8); g.fillStyle = '#86642f'; g.fillRect(x, y - 8, 4, 8); g.strokeStyle = 'rgba(50,30,10,0.6)'; g.lineWidth = 0.8; g.strokeRect(x - 4, y - 8, 8, 8); g.beginPath(); g.moveTo(x - 4, y - 8); g.lineTo(x + 4, y); g.stroke(); }
  logs(g, x, y) { for (let k = 0; k < 3; k++) for (let j = 0; j < 3 - k; j++) { const lx = x - 6 + j * 5 + k * 2.5, ly = y - 2 - k * 4; g.fillStyle = '#6a4424'; g.fillRect(lx - 4, ly - 1.8, 4, 3.6); g.fillStyle = '#c8a070'; g.beginPath(); g.arc(lx, ly, 2, 0, 7); g.fill(); g.fillStyle = '#9a7040'; g.beginPath(); g.arc(lx, ly, 0.8, 0, 7); g.fill(); } }
  hay(g, x, y) { g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(x + 1, y, 8, 3, 0, 0, 7); g.fill(); g.fillStyle = '#d8b450'; g.beginPath(); g.ellipse(x, y - 4, 7, 5, 0, 0, 7); g.fill(); g.fillStyle = '#b8922e'; g.beginPath(); g.ellipse(x + 2, y - 3, 5, 4, 0, -0.5, 2); g.fill(); g.strokeStyle = 'rgba(120,90,20,0.6)'; g.lineWidth = 0.6; g.beginPath(); for (let k = -5; k <= 5; k += 2.5) { g.moveTo(x + k, y - 1); g.lineTo(x + k * 0.6, y - 8); } g.stroke(); }
  qvevri(g, x, y) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(x + 1, y, 5, 2, 0, 0, 7); g.fill(); g.fillStyle = '#b5652e'; g.beginPath(); g.ellipse(x, y - 6, 4.5, 6, 0, 0, 7); g.fill(); g.fillStyle = '#c98048'; g.beginPath(); g.ellipse(x - 1.5, y - 7, 1.6, 3.5, 0, 0, 7); g.fill(); g.fillStyle = '#6e3a18'; g.beginPath(); g.ellipse(x, y - 11.5, 2, 0.9, 0, 0, 7); g.fill(); }
  sacks(g, x, y) { for (const [dx, dy] of [[-3, 0], [3, 0], [0, -4]]) { g.fillStyle = '#c8b48a'; g.beginPath(); g.ellipse(x + dx, y + dy - 3, 3.5, 3, 0, 0, 7); g.fill(); g.fillStyle = '#a8946a'; g.beginPath(); g.ellipse(x + dx + 1, y + dy - 2.5, 2, 2, 0, 0, 3); g.fill(); } }
  balcony(g, x, y, s, inset, side, hb, depth = 3) { // carved wooden Georgian balcony along a face
    const [, r, b, l] = this.corners(x, y, s, inset); const [a, c] = side === 'L' ? [l, b] : [b, r];
    const a2 = [a[0] + (c[0] - a[0]) * 0.12, a[1] + (c[1] - a[1]) * 0.12], c2 = [a[0] + (c[0] - a[0]) * 0.88, a[1] + (c[1] - a[1]) * 0.88];
    g.fillStyle = '#6a4224'; g.beginPath(); g.moveTo(a2[0], a2[1] - hb); g.lineTo(c2[0], c2[1] - hb); g.lineTo(c2[0], c2[1] - hb + depth); g.lineTo(a2[0], a2[1] - hb + depth); g.closePath(); g.fill();
    g.strokeStyle = '#8a5a30'; g.lineWidth = 1.1; g.beginPath(); g.moveTo(a2[0], a2[1] - hb - 7); g.lineTo(c2[0], c2[1] - hb - 7);
    for (let k = 0; k <= 8; k++) { const u = k / 8, px = a2[0] + (c2[0] - a2[0]) * u, py = a2[1] + (c2[1] - a2[1]) * u; g.moveTo(px, py - hb); g.lineTo(px, py - hb - 7); }
    g.stroke(); g.strokeStyle = '#4a2c14'; g.lineWidth = 0.7; g.beginPath();
    for (let k = 0; k < 8; k++) { const u = (k + 0.5) / 8, px = a2[0] + (c2[0] - a2[0]) * u, py = a2[1] + (c2[1] - a2[1]) * u; g.moveTo(px - 1.5, py - hb - 2); g.lineTo(px, py - hb - 5); g.lineTo(px + 1.5, py - hb - 2); }
    g.stroke();
  }
  chimney(g, px, py, h = 12) { g.fillStyle = '#8a7e70'; g.fillRect(px - 3, py - h, 6, h); g.fillStyle = '#6e6458'; g.fillRect(px, py - h, 3, h); g.fillStyle = '#5a5048'; g.fillRect(px - 3.5, py - h - 1.5, 7, 2); this.smoke(px, py - h - 2); }
  drawScaffold(g, b, color) {
    const s = b.size, p = b.progress / 100;
    const [t, r, bt, l] = this.corners(b.x, b.y, s, 0.1);
    g.fillStyle = 'rgba(120,90,50,0.55)'; g.beginPath(); g.moveTo(...t); g.lineTo(...r); g.lineTo(...bt); g.lineTo(...l); g.closePath(); g.fill();
    const h = (b.type === 'tower' ? 66 : 24) * p;
    if (b.type !== 'farm' && h > 2) this.box(g, b.x, b.y, s, 0.3, h, '#c9b896', '#b5a07a', '#97825e', 'plank');
    g.strokeStyle = '#7a5a30'; g.lineWidth = 1.5;
    for (const c of [l, bt, r]) { g.beginPath(); g.moveTo(c[0], c[1]); g.lineTo(c[0], c[1] - 26); g.stroke(); }
    g.beginPath(); g.moveTo(l[0], l[1] - 14); g.lineTo(bt[0], bt[1] - 14); g.lineTo(r[0], r[1] - 14); g.stroke();
    this.flag(g, ...this.corners(b.x, b.y, s, 0.15)[3], 18, color);
  }

  // ---------- units ----------
  drawUnit(g, u, color, sel) {
    const [sx, sy] = iso(u.rx, u.ry);
    const t = u.animT !== undefined ? u.animT : this.time + (u.id % 10) * 0.37;
    const walk = u.moving ? Math.sin(t * 12) : 0;
    const work = u.working ? Math.sin(t * 8) : 0;
    const f = u.face || 1;
    g.save(); g.translate(sx, sy);
    const big = BIG.has(u.type);
    if (sel) { g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.ellipse(0, 0, big ? 14 : 9, big ? 6 : 4.5, 0, 0, 7); g.stroke(); }
    g.fillStyle = 'rgba(0,0,0,0.28)'; g.beginPath(); g.ellipse(0, 0, big ? 12 : 7, big ? 4.5 : 3, 0, 0, 7); g.fill();
    g.scale(f, 1);
    if (this.drawExtra(g, u, color, t, walk, work)) { g.restore(); return; }
    if (u.type === 'scout') {
      this.horse(g, t, u.moving, '#b08a5a', shade(color, 0.85));
      g.fillStyle = shade(color, 0.8); g.beginPath(); g.moveTo(-4, -15); g.lineTo(-2.5, -27); g.lineTo(4, -27); g.lineTo(4.5, -16); g.closePath(); g.fill();
      g.fillStyle = shade(color, 0.55); g.beginPath(); g.moveTo(-2.5, -27); g.quadraticCurveTo(-9, -20 + Math.sin(t * 9) * (u.moving ? 1.5 : 0), -8, -13); g.lineTo(-3.5, -16); g.closePath(); g.fill(); // cloak
      g.strokeStyle = '#34303a'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(1, -16); g.lineTo(3, -10); g.stroke();
      g.fillStyle = '#e2b68c'; g.beginPath(); g.arc(1, -30, 3.2, 0, 7); g.fill(); g.fillStyle = '#20160e'; g.fillRect(2.4, -30.8, 0.9, 0.9);
      g.fillStyle = '#5a3a22'; g.beginPath(); g.ellipse(1, -32.5, 3.6, 1.8, 0, Math.PI, 0); g.fill(); // hood
      g.strokeStyle = '#d8c08a'; g.lineWidth = 2; g.beginPath(); g.moveTo(4, -22); g.quadraticCurveTo(9, -24, 10, -29); g.stroke(); g.fillStyle = '#d8c08a'; g.beginPath(); g.arc(10, -29.5, 1.6, 0, 7); g.fill(); // horn
      g.restore(); return;
    }
    if (u.type === 'horseman') {
      this.horse(g, t, u.moving, '#7a4e2c', color);
      // rider in chokha with gazyri, helmet and sabre
      g.fillStyle = color; g.beginPath(); g.moveTo(-3, -16); g.lineTo(-2.5, -28); g.lineTo(4.5, -28); g.lineTo(5, -16); g.closePath(); g.fill();
      g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(1.5, -28, 3, 12);
      g.fillStyle = 'rgba(235,225,200,0.85)'; for (let k = 0; k < 3; k++) g.fillRect(-1.6 + k * 0.9, -27, 0.55, 3);
      g.fillStyle = '#3a2414'; g.fillRect(-3, -20, 8, 1.4);
      g.strokeStyle = '#34303a'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(1, -16); g.lineTo(3, -10); g.stroke();
      g.fillStyle = '#e2b68c'; g.beginPath(); g.arc(1, -31, 3.2, 0, 7); g.fill(); g.fillStyle = '#20160e'; g.fillRect(2.4, -31.8, 0.9, 0.9); g.fillStyle = '#3a2414'; g.fillRect(1.6, -29.8, 2.4, 0.8);
      g.fillStyle = '#8a8a92'; g.beginPath(); g.arc(1, -32, 3.5, Math.PI, 0); g.fill(); g.fillRect(0.5, -37, 1, 3);
      g.strokeStyle = '#e8e8ec'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(5, -24); g.quadraticCurveTo(12, -30 + work * 3, 18, -36 + work * 3); g.stroke();
      g.restore(); return;
    }
    if (u.type === 'nun' || u.type === 'priest') {
      const pr = u.type === 'priest';
      const sway = u.moving ? Math.sin(t * 10) * 1.2 : 0;
      g.fillStyle = '#1c1a1e';
      g.beginPath(); g.moveTo(-5.5 - sway, 0); g.lineTo(-3.5, -18); g.lineTo(3.5, -18); g.lineTo(5.5 + sway, 0); g.closePath(); g.fill();
      g.fillStyle = shade(color, 0.9); g.fillRect(-4.5, -3, 9, 1.5); // player-colored sash
      g.fillStyle = '#e8c4a0'; g.beginPath(); g.arc(0, -21.5, 3.1, 0, 7); g.fill();
      if (pr) {
        g.fillStyle = '#d8d8d8'; g.beginPath(); g.moveTo(-2.6, -21); g.lineTo(0, -15.5); g.lineTo(2.6, -21); g.closePath(); g.fill(); // beard
        g.fillStyle = '#141216'; g.fillRect(-3.4, -28.5, 6.8, 5); // kamilavka
        g.fillStyle = '#f0cc50'; g.fillRect(-0.6, -15, 1.2, 5); g.fillRect(-2, -13.5, 4, 1.2); // cross
        g.strokeStyle = '#6b4a2a'; g.lineWidth = 1.3; g.beginPath(); g.moveTo(6, 0); g.lineTo(6, -26); g.stroke();
        g.fillStyle = 'rgba(255,220,120,0.22)'; g.beginPath(); g.arc(0, -22, 6.5 + Math.sin(t * 3), 0, 7); g.fill();
      } else {
        g.fillStyle = '#1c1a1e'; g.beginPath(); g.arc(0, -22, 4.2, Math.PI * 0.85, Math.PI * 2.15); g.lineTo(4.4, -16); g.lineTo(-4.4, -16); g.fill();
        g.fillStyle = '#f2f2f2'; g.fillRect(-2.8, -24.5, 5.6, 1.1);
        if (u.working) { // hands raised in prayer, healing
          g.strokeStyle = '#1c1a1e'; g.lineWidth = 1.8; const r = Math.sin(t * 4) * 1.5;
          g.beginPath(); g.moveTo(-3, -15); g.lineTo(-6, -24 - r); g.moveTo(3, -15); g.lineTo(6, -24 + r); g.stroke();
          g.fillStyle = 'rgba(140,255,160,0.35)'; g.beginPath(); g.arc(0, -26, 5 + r, 0, 7); g.fill();
        }
      }
      g.restore(); return;
    }
    const vill = u.type === 'villager';
    this.body(g, vill ? shade(color, 0.75) : color, walk, { gazyri: !vill, trim: vill ? null : shade(color, 0.55), apron: vill });
    if (vill) { g.fillStyle = '#3d2b1f'; g.beginPath(); g.ellipse(0, -24, 3.9, 2.4, 0, 0, 7); g.fill(); g.fillStyle = shade(color, 0.9); g.fillRect(-3.6, -24, 7.2, 1); } // ქუდი (papakha) with team band
    else if (u.type === 'swordsman') { g.fillStyle = '#8a8a92'; g.beginPath(); g.arc(0, -22.5, 3.7, Math.PI, 0); g.fill(); g.fillStyle = '#b0b0b8'; g.beginPath(); g.arc(-1, -23.5, 1.6, Math.PI, 0); g.fill(); g.fillStyle = '#8a8a92'; g.fillRect(-0.5, -27.5, 1, 3.5); g.fillRect(0.2, -23, 0.8, 3.5); }
    else { g.fillStyle = shade(color, 0.6); g.beginPath(); g.arc(0, -22, 3.8, Math.PI * 0.9, Math.PI * 2.1); g.fill(); }
    // equipment
    if (u.type === 'swordsman') {
      const a = -0.6 + work * 0.9;
      g.strokeStyle = '#e8e8ec'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(4, -14); g.lineTo(4 + Math.cos(a) * 11, -14 + Math.sin(a) * 11); g.stroke();
      g.strokeStyle = '#8a6a30'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(4 + Math.cos(a + 1.57) * 2, -14 + Math.sin(a + 1.57) * 2); g.lineTo(4 - Math.cos(a + 1.57) * 2, -14 - Math.sin(a + 1.57) * 2); g.stroke();
      this.shield(g, -5, -13, color);
    } else if (u.type === 'archer') {
      g.fillStyle = '#7a5a3a'; g.fillRect(-5.5, -19, 2.2, 8); g.fillStyle = '#ddd'; g.fillRect(-5.2, -21, 0.6, 2); g.fillRect(-4.2, -21.5, 0.6, 2.5); // quiver
      g.strokeStyle = '#5a3a1a'; g.lineWidth = 1.6; g.beginPath(); g.arc(4, -15, 7, -1.2, 1.2); g.stroke();
      g.strokeStyle = '#eee'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(4 + Math.cos(-1.2) * 7, -15 + Math.sin(-1.2) * 7); g.lineTo(4 - (u.working ? 2 + work : 0), -15); g.lineTo(4 + Math.cos(1.2) * 7, -15 + Math.sin(1.2) * 7); g.stroke();
    } else if (vill) {
      if (u.carry) {
        g.fillStyle = { f: '#c03a3a', w: '#8a5a2a', g: '#f0c830', s: '#a0a0a0' }[u.carry];
        g.beginPath(); g.ellipse(-4.5, -15, 3.5, 4, 0, 0, 7); g.fill(); g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 0.7; g.stroke();
      }
      if (u.working) this.tool(g, u.task, -1.2 + work * 0.9);
    }
    g.restore();
  }

  // detailed person: trousers + boots, chokha with shading/outline, belt, gazyri, head with eye and moustache
  body(g, tunic, walk, o = {}) {
    const l1 = -2 - walk * 2.5, l2 = 2 + walk * 2.5;
    g.lineCap = 'round'; g.strokeStyle = '#34303a'; g.lineWidth = 2.3; g.beginPath(); g.moveTo(-2, -8); g.lineTo(l1, -2); g.moveTo(2, -8); g.lineTo(l2, -2); g.stroke();
    g.strokeStyle = '#21170f'; g.lineWidth = 2.6; g.beginPath(); g.moveTo(l1, -2.2); g.lineTo(l1 + 1, 0); g.moveTo(l2, -2.2); g.lineTo(l2 + 1, 0); g.stroke(); g.lineCap = 'butt';
    g.fillStyle = tunic; g.beginPath(); g.moveTo(-5, -6.5); g.lineTo(-4, -18); g.lineTo(4, -18); g.lineTo(5, -6.5); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.moveTo(0.6, -18); g.lineTo(4, -18); g.lineTo(5, -6.5); g.lineTo(0.6, -6.5); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.12)'; g.beginPath(); g.moveTo(-4, -18); g.lineTo(-2.6, -18); g.lineTo(-3.4, -6.5); g.lineTo(-5, -6.5); g.closePath(); g.fill();
    if (o.apron) { g.fillStyle = 'rgba(230,215,180,0.75)'; g.fillRect(-2.5, -11, 5, 4.5); }
    if (o.gazyri) { g.fillStyle = 'rgba(235,225,200,0.85)'; for (let k = 0; k < 3; k++) { g.fillRect(-3.3 + k * 0.9, -17, 0.55, 3); g.fillRect(1.2 + k * 0.9, -17, 0.55, 3); } }
    if (o.trim) { g.fillStyle = o.trim; g.fillRect(-4, -18.5, 8, 1.6); }
    g.fillStyle = '#3a2414'; g.fillRect(-4.8, -11.2, 9.6, 1.7); g.fillStyle = '#d8b450'; g.fillRect(-0.7, -11.2, 1.4, 1.7);
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 0.7; g.beginPath(); g.moveTo(-5, -6.5); g.lineTo(-4, -18); g.lineTo(4, -18); g.lineTo(5, -6.5); g.closePath(); g.stroke();
    g.fillStyle = '#e2b68c'; g.beginPath(); g.arc(0, -21.5, 3.3, 0, 7); g.fill();
    g.fillStyle = 'rgba(120,60,30,0.18)'; g.beginPath(); g.arc(0, -21.5, 3.3, -1.2, 1.6); g.fill();
    g.fillStyle = '#20160e'; g.fillRect(1.3, -22.4, 0.9, 0.9);
    if (!o.noBeard) { g.fillStyle = '#3a2414'; g.fillRect(0.5, -20.3, 2.6, 0.8); }
  }
  horse(g, t, moving, coat, blanket) {
    const leg = (x, ph, c) => { g.strokeStyle = c; g.lineWidth = 2.3; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, -9); g.lineTo(x + Math.sin(t * 12 + ph) * (moving ? 2.6 : 0), -0.5); g.stroke(); g.lineCap = 'butt'; };
    leg(-6, 2, shade2(coat, 0.7)); leg(6, 3, shade2(coat, 0.7)); leg(-8, 0, coat); leg(4, 1, coat);
    g.fillStyle = coat; g.beginPath(); g.ellipse(0, -12, 11, 5.2, 0, 0, 7); g.fill();
    g.beginPath(); g.moveTo(7, -15); g.lineTo(13, -24); g.lineTo(18, -22); g.lineTo(17, -19); g.lineTo(12, -11); g.closePath(); g.fill(); // neck + head
    g.fillStyle = 'rgba(255,255,255,0.14)'; g.beginPath(); g.ellipse(-1, -14, 8, 2.2, 0, 0, 7); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(0, -9.5, 10, 2.4, 0, 0, Math.PI); g.fill();
    g.fillStyle = '#1e140c'; g.beginPath(); g.moveTo(8, -16); g.lineTo(13, -25); g.lineTo(11, -18); g.closePath(); g.fill(); // mane
    g.strokeStyle = '#1e140c'; g.lineWidth = 2; g.beginPath(); g.moveTo(-10, -13); g.quadraticCurveTo(-14 - (moving ? Math.sin(t * 12) : 0), -10, -13, -5); g.stroke(); // tail
    g.fillStyle = '#20160e'; g.fillRect(15.5, -22, 1, 1);
    if (blanket) { g.fillStyle = blanket; g.beginPath(); g.moveTo(-6, -16); g.lineTo(5, -16); g.lineTo(5.5, -10); g.lineTo(-6.5, -10); g.closePath(); g.fill(); g.fillStyle = '#d8b450'; g.fillRect(-6.5, -10.8, 12, 0.9); g.fillStyle = '#4a2c14'; g.fillRect(-3, -18, 6, 2.4); }
  }
  shield(g, x, y, color) {
    g.fillStyle = color; g.beginPath(); g.moveTo(x - 3.4, y - 5); g.lineTo(x + 3.4, y - 5); g.lineTo(x + 3.2, y + 1); g.quadraticCurveTo(x, y + 5, x - 3.2, y + 1); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x + 3.4, y - 5); g.lineTo(x + 3.2, y + 1); g.quadraticCurveTo(x + 1.5, y + 3.8, x, y + 4); g.closePath(); g.fill();
    g.strokeStyle = '#2a2a2a'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(x - 3.4, y - 5); g.lineTo(x + 3.4, y - 5); g.lineTo(x + 3.2, y + 1); g.quadraticCurveTo(x, y + 5, x - 3.2, y + 1); g.closePath(); g.stroke();
    g.fillStyle = '#f4efe2'; g.fillRect(x - 0.5, y - 4, 1, 6.5); g.fillRect(x - 2.4, y - 1.6, 4.8, 1);
  }
  tool(g, task, a) { // villager tools by job: 1 hoe, 2 axe, 3/4 pickaxe, 5 hammer
    const L = task === 5 ? 7 : 10, ex = 3 + Math.cos(a) * L, ey = -14 + Math.sin(a) * L;
    g.strokeStyle = '#6b4a2a'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(3, -14); g.lineTo(ex, ey); g.stroke();
    const nx = Math.cos(a + 1.57), ny = Math.sin(a + 1.57);
    g.fillStyle = '#b4b4b8'; g.strokeStyle = '#b4b4b8'; g.lineWidth = 1.6;
    if (task === 2) { g.beginPath(); g.moveTo(ex, ey); g.lineTo(ex + nx * 3.5 - Math.cos(a) * 1.5, ey + ny * 3.5 - Math.sin(a) * 1.5); g.lineTo(ex + nx * 3.5 + Math.cos(a) * 1.5, ey + ny * 3.5 + Math.sin(a) * 1.5); g.closePath(); g.fill(); }
    else if (task === 3 || task === 4) { g.beginPath(); g.moveTo(ex - nx * 4 - Math.cos(a) * 1.5, ey - ny * 4 - Math.sin(a) * 1.5); g.quadraticCurveTo(ex + Math.cos(a) * 1.2, ey + Math.sin(a) * 1.2, ex + nx * 4 - Math.cos(a) * 1.5, ey + ny * 4 - Math.sin(a) * 1.5); g.stroke(); }
    else if (task === 5) { g.fillStyle = '#7a7a80'; g.fillRect(ex - 2, ey - 2, 4, 4); }
    else { g.beginPath(); g.moveTo(ex, ey); g.lineTo(ex + nx * 3, ey + ny * 3 + 1); g.stroke(); }
  }

  // v0.5 units: Georgian army, wild animals and bandits. Returns true if it drew the unit.
  drawExtra(g, u, color, t, walk, work) {
    const leg = (x, ph = 0) => { g.beginPath(); g.moveTo(x, -9); g.lineTo(x + Math.sin(t * 12 + ph) * (u.moving ? 2.5 : 0), 0); g.stroke(); };
    const person = (tunic, hat, o) => { this.body(g, tunic, walk, o || { gazyri: true }); if (hat) hat(); };
    switch (u.type) {
      case 'spearman': {
        person(color, () => { g.fillStyle = '#7a7a82'; g.beginPath(); g.arc(0, -22.5, 3.6, Math.PI, 0); g.fill(); });
        g.fillStyle = '#5a3a1a'; g.fillRect(-5.5, -17, 3, 8); // small wicker shield
        const a = -1.25 + work * 0.35;
        g.strokeStyle = '#7a5230'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(3 - Math.cos(a) * 6, -12 - Math.sin(a) * 6); g.lineTo(3 + Math.cos(a) * 18, -12 + Math.sin(a) * 18); g.stroke();
        g.fillStyle = '#ddd'; g.beginPath(); const tx = 3 + Math.cos(a) * 18, ty = -12 + Math.sin(a) * 18; g.moveTo(tx, ty); g.lineTo(tx - 2, ty + 4); g.lineTo(tx + 2, ty + 3); g.fill();
        return true;
      }
      case 'slinger': {
        person(shade(color, 0.8), () => { g.fillStyle = '#d8c8a0'; g.fillRect(-3.8, -25, 7.6, 2.2); });
        const r = u.working ? t * 20 : 0;
        g.strokeStyle = '#6b4a2a'; g.lineWidth = 1; g.beginPath(); g.moveTo(3, -16); g.lineTo(3 + Math.cos(r) * 7, -22 + Math.sin(r) * 4); g.stroke();
        g.fillStyle = '#888'; g.beginPath(); g.arc(3 + Math.cos(r) * 7, -22 + Math.sin(r) * 4, 1.4, 0, 7); g.fill();
        return true;
      }
      case 'khevsur': { // Khevsur warrior: chainmail with crosses, round shield, sword
        person('#9aa0a6', () => { g.fillStyle = '#6a6e74'; g.beginPath(); g.arc(0, -22.5, 3.8, Math.PI, 0); g.fill(); g.fillStyle = '#8a8e94'; g.fillRect(-3.8, -22.5, 7.6, 3); });
        g.fillStyle = '#c03030'; g.fillRect(-0.6, -17, 1.2, 6); g.fillRect(-2.2, -15, 4.4, 1.2); // embroidered cross
        g.fillStyle = color; g.strokeStyle = '#2a2a2a'; g.lineWidth = 1; g.beginPath(); g.arc(-5.5, -13, 4.6, 0, 7); g.fill(); g.stroke();
        g.fillStyle = '#d0b060'; g.beginPath(); g.arc(-5.5, -13, 1.4, 0, 7); g.fill();
        const a = -0.7 + work * 0.9; g.strokeStyle = '#e8e8e8'; g.lineWidth = 1.7; g.beginPath(); g.moveTo(4, -14); g.lineTo(4 + Math.cos(a) * 12, -14 + Math.sin(a) * 12); g.stroke();
        return true;
      }
      // ---- boss armies: headgear and weapons by the boss of the day (this.bossK) ----
      case 'b_cav': case 'b_lord': case 'b_arch': case 'b_inf': {
        const K = this.bossK || 'shah', lord = u.type === 'b_lord', mounted = u.type !== 'b_inf' && !(u.type === 'b_arch' && K !== 'mongol');
        if (lord) { g.save(); g.scale(1.3, 1.3); }
        if (mounted) this.horse(g, t, u.moving, lord ? '#e8e0d0' : K === 'mongol' ? '#8a6a44' : '#4a2e1a', lord ? '#c9a030' : color);
        const y0 = mounted ? -13 : 0;
        g.save(); g.translate(mounted ? -1 : 0, y0);
        const robe = K === 'mongol' ? '#6a5a40' : K === 'jalal' ? '#e8e2d0' : shade(color, 1.05);
        this.body(g, robe, mounted ? 0 : walk, { noBeard: false });
        // headgear
        if (K === 'shah') { // qizilbash: red cap rising from a white turban
          g.fillStyle = '#f2ede2'; g.beginPath(); g.ellipse(0, -24, 4.6, 2.2, 0, 0, 7); g.fill();
          g.fillStyle = '#c22a22'; g.fillRect(-1.3, -32, 2.6, 8); g.beginPath(); g.arc(0, -32, 1.3, 0, 7); g.fill();
        } else if (K === 'jalal') { // green-and-white turban
          g.fillStyle = '#f2ede2'; g.beginPath(); g.ellipse(0, -24.5, 4.4, 3, 0, 0, 7); g.fill();
          g.fillStyle = '#2f7a3a'; g.beginPath(); g.ellipse(0, -26, 2.6, 1.8, 0, 0, 7); g.fill();
        } else { // mongol: fur-rimmed pointed hat
          g.fillStyle = '#6a4a2a'; g.fillRect(-4.2, -25, 8.4, 2.4);
          g.fillStyle = '#3a4a7a'; g.beginPath(); g.moveTo(-3.4, -25); g.lineTo(0, -31); g.lineTo(3.4, -25); g.closePath(); g.fill();
        }
        if (lord) { g.fillStyle = '#e8c040'; g.beginPath(); g.moveTo(-1, -31); g.lineTo(0, -36); g.lineTo(1, -31); g.fill(); g.fillStyle = '#e04040'; g.beginPath(); g.arc(0, -36, 1.1, 0, 7); g.fill(); } // plume
        // weapons
        if (u.type === 'b_arch') {
          if (K === 'shah') { g.strokeStyle = '#3a2a1a'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(-2, -15); g.lineTo(14, -19 - work * 2); g.stroke(); if (u.working && Math.sin(t * 6) > 0.85) { g.fillStyle = 'rgba(240,220,160,0.9)'; g.beginPath(); g.arc(15, -19, 2.4, 0, 7); g.fill(); } } // tufang (long musket)
          else { g.strokeStyle = '#5a3a1a'; g.lineWidth = 1.4; g.beginPath(); g.arc(5, -15, 6.5, -1.3, 1.3); g.stroke(); g.strokeStyle = 'rgba(240,240,240,0.8)'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(5 + Math.cos(-1.3) * 6.5, -15 + Math.sin(-1.3) * 6.5); g.lineTo(5 - work * 3, -15); g.lineTo(5 + Math.cos(1.3) * 6.5, -15 + Math.sin(1.3) * 6.5); g.stroke(); }
        } else { // curved sabre (shamshir) / mongol lance
          if (K === 'mongol' && !lord) { g.strokeStyle = '#7a5230'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-4, -18); g.lineTo(18, -24 + work * 3); g.stroke(); g.fillStyle = '#ddd'; g.beginPath(); g.moveTo(18, -24 + work * 3); g.lineTo(15, -22 + work * 3); g.lineTo(15.5, -25.5 + work * 3); g.fill(); }
          else { const a = -1.1 + work * 1.0; g.strokeStyle = '#e8e8ec'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(4, -14); g.quadraticCurveTo(4 + Math.cos(a - 0.3) * 7, -14 + Math.sin(a - 0.3) * 7, 4 + Math.cos(a) * 12, -14 + Math.sin(a) * 12); g.stroke(); }
          if (u.type === 'b_inf') { g.fillStyle = shade(color, 0.85); g.strokeStyle = '#c9a030'; g.lineWidth = 1; g.beginPath(); g.arc(-5.5, -13, 4.4, 0, 7); g.fill(); g.stroke(); }
        }
        g.restore();
        if (lord) { // standard-bearer pole with a banner in the boss colour
          g.strokeStyle = '#3a2a1a'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(-6, -18); g.lineTo(-6, -52); g.stroke();
          const fl = Math.sin(t * 5) * 1.5; g.fillStyle = color; g.beginPath(); g.moveTo(-6, -52); g.lineTo(-20, -50 + fl); g.lineTo(-18, -44 + fl); g.lineTo(-6, -42); g.closePath(); g.fill();
          g.fillStyle = '#e8c040'; g.beginPath(); g.arc(-12, -47 + fl / 2, 1.8, 0, 7); g.fill();
          g.restore();
        }
        return true;
      }
      case 'fishboat': case 'transport': case 'warboat': case 'fireboat': {
        const L = u.type === 'fishboat' ? 15 : u.type === 'transport' ? 24 : 26, Hh = u.type === 'fishboat' ? 5 : 7;
        const bob = Math.sin(t * 2.2 + (u.id || 0)) * 1.2, roll = Math.sin(t * 1.7 + (u.id || 0)) * 0.04;
        g.translate(0, bob); g.rotate(roll);
        // wake and ripples
        g.strokeStyle = 'rgba(230,245,255,0.55)'; g.lineWidth = 1.2;
        if (u.moving) { const ph = (t * 3) % 1; for (const k of [0, 0.5]) { const q = (ph + k) % 1; g.beginPath(); g.moveTo(-L * 0.9 - q * 16, -2 - q * 5); g.lineTo(-L * 0.9, 0); g.lineTo(-L * 0.9 - q * 16, 2 + q * 5); g.stroke(); } }
        g.beginPath(); g.ellipse(0, 1, L + 3, Hh * 0.8, 0, 0, 7); g.stroke();
        // hull
        const hull = u.type === 'fireboat' ? '#4a3020' : u.type === 'warboat' ? '#5e3c22' : '#7a5030';
        g.fillStyle = shade(hull, 0.75); g.beginPath(); g.moveTo(-L, -4); g.quadraticCurveTo(-L * 0.6, Hh + 2, 0, Hh + 2); g.quadraticCurveTo(L * 0.7, Hh + 2, L + 4, -6); g.lineTo(-L, -4); g.fill();
        g.fillStyle = hull; g.beginPath(); g.ellipse(0, -4, L, Hh * 0.75, 0, 0, 7); g.fill();
        g.fillStyle = shade(hull, 1.25); g.beginPath(); g.ellipse(0, -4.5, L - 3, Hh * 0.5, 0, 0, 7); g.fill(); // deck
        g.strokeStyle = shade(hull, 0.6); g.lineWidth = 0.8; for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(k * L * 0.3, -4 - Hh * 0.45); g.lineTo(k * L * 0.3, -4 + Hh * 0.45); g.stroke(); }
        if (u.type === 'warboat') { // oars and painted shields
          const row = u.moving ? Math.sin(t * 6) * 3 : 0;
          g.strokeStyle = '#d8c090'; g.lineWidth = 1.2; for (let k = -3; k <= 3; k++) { g.beginPath(); g.moveTo(k * 5, -1); g.lineTo(k * 5 - 3 + row, 8); g.stroke(); }
          for (let k = -3; k <= 3; k++) { g.fillStyle = k % 2 ? color : '#e8dcbf'; g.beginPath(); g.arc(k * 5, -4, 2.2, 0, 7); g.fill(); }
        }
        if (u.type === 'fishboat') { // fisherman casting a net
          this.body(g, '#8a6a4a', 0, { noBeard: false }); // he stands in the middle
          if (u.working) { const k = (Math.sin(t * 2.5) + 1) / 2; g.strokeStyle = 'rgba(230,220,190,0.8)'; g.lineWidth = 0.7; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(5, -16); g.lineTo(12 + i * 2.5, 2 - k * 6 + i * 0.5); g.stroke(); } g.beginPath(); g.ellipse(18, 3 - k * 6, 8, 2.5, 0, 0, 7); g.stroke(); }
        }
        if (u.type === 'transport' && u.cargo) for (let k = 0; k < Math.min(u.cargo, 10); k++) { g.fillStyle = '#e0b090'; g.beginPath(); g.arc(-14 + (k % 5) * 6, -8 - Math.floor(k / 5) * 3, 2.2, 0, 7); g.fill(); g.fillStyle = color; g.fillRect(-15.5 + (k % 5) * 6, -6.5 - Math.floor(k / 5) * 3, 3, 2.5); } // heads of the riders
        // mast and sail in the owner's colour
        if (u.type !== 'fireboat' || true) {
          const mh = u.type === 'fishboat' ? 26 : 40, sw = u.type === 'fishboat' ? 9 : 15, fl = Math.sin(t * 3) * 1.2;
          g.strokeStyle = '#4a2e16'; g.lineWidth = 2; g.beginPath(); g.moveTo(2, -6); g.lineTo(2, -6 - mh); g.stroke();
          if (u.type === 'fishboat') { g.fillStyle = '#efe6cc'; g.beginPath(); g.moveTo(3, -8 - mh); g.lineTo(3, -10); g.lineTo(3 + sw + fl, -12); g.closePath(); g.fill(); g.fillStyle = color; g.fillRect(3, -12 - mh * 0.45, sw * 0.5, 3); }
          else { g.fillStyle = '#efe6cc'; g.beginPath(); g.moveTo(2 - sw, -8 - mh * 0.95); g.quadraticCurveTo(2 + fl * 2, -6 - mh * 0.7, 2 + sw, -8 - mh * 0.95); g.lineTo(2 + sw + fl, -12 - mh * 0.25); g.quadraticCurveTo(2 + fl * 3, -10 - mh * 0.1, 2 - sw + fl, -12 - mh * 0.25); g.closePath(); g.fill();
            g.fillStyle = color; g.fillRect(2 - sw * 0.85, -6 - mh * 0.66, sw * 1.7, 4);
            if (u.type === 'warboat') { g.strokeStyle = '#c22c22'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(2, -8 - mh * 0.9); g.lineTo(2, -14 - mh * 0.3); g.moveTo(2 - sw * 0.6, -11 - mh * 0.6); g.lineTo(2 + sw * 0.6, -11 - mh * 0.6); g.stroke(); } // St George's cross
            g.strokeStyle = '#4a2e16'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(2 - sw, -8 - mh * 0.95); g.lineTo(2 + sw, -8 - mh * 0.95); g.stroke(); }
          g.fillStyle = color; g.beginPath(); g.moveTo(2, -6 - mh); g.lineTo(10 + fl, -4 - mh); g.lineTo(2, -2 - mh); g.fill(); // pennant
        }
        if (u.type === 'fireboat') { // brazier at the bow
          g.fillStyle = '#3a3a3a'; g.fillRect(L - 7, -12, 6, 5);
          for (const [c, w, h] of [['rgba(255,120,30,0.9)', 5, 11], ['rgba(255,220,90,0.95)', 3, 7]]) { const f = Math.sin(t * 14) * 1.5; g.fillStyle = c; g.beginPath(); g.moveTo(L - 4 - w, -12); g.quadraticCurveTo(L - 4 + f, -12 - h * 1.6, L - 4 + w, -12); g.fill(); }
          if (u.working) { g.fillStyle = 'rgba(255,150,40,0.8)'; g.beginPath(); g.moveTo(L - 2, -10); g.lineTo(L + 20, -14 + Math.sin(t * 20) * 2); g.lineTo(L + 20, -4); g.closePath(); g.fill(); }
        }
        if (u.type === 'warboat' && u.working) { g.fillStyle = '#e0b090'; g.beginPath(); g.arc(-8, -12, 2.4, 0, 7); g.fill(); g.strokeStyle = '#5a3a1a'; g.lineWidth = 1.2; g.beginPath(); g.arc(-4, -12, 4, -1.2, 1.2); g.stroke(); } // archer drawing
        return true;
      }
      case 'kaji': { // ქაჯი: small dark imp with long ears and red eyes
        const hop = u.moving ? Math.abs(Math.sin(t * 14)) * 3 : 0;
        g.translate(0, -hop);
        g.strokeStyle = '#2a2030'; g.lineWidth = 2; leg(-2, 0); leg(2, 3);
        g.fillStyle = '#3a2e44'; g.beginPath(); g.ellipse(0, -13, 5, 6, 0, 0, 7); g.fill();
        g.beginPath(); g.arc(0, -21, 4, 0, 7); g.fill();
        g.beginPath(); g.moveTo(-3, -23); g.lineTo(-8, -29); g.lineTo(-1.5, -24.5); g.fill(); g.beginPath(); g.moveTo(3, -23); g.lineTo(8, -29); g.lineTo(1.5, -24.5); g.fill();
        g.fillStyle = '#ff3a2a'; g.fillRect(-2.2, -22, 1.4, 1.2); g.fillRect(0.8, -22, 1.4, 1.2);
        g.strokeStyle = '#3a2e44'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(-4, -10); g.quadraticCurveTo(-10, -8, -9, -3); g.stroke(); // tail
        const a = -0.6 + work * 1.2; g.strokeStyle = '#9a9aa0'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(4, -14); g.lineTo(4 + Math.cos(a) * 6, -14 + Math.sin(a) * 6); g.stroke();
        return true;
      }
      case 'devi': { // დევი: three-headed giant with a tree-trunk club
        g.save(); g.scale(2.1, 2.1);
        const sw = u.moving ? Math.sin(t * 7) : 0;
        g.strokeStyle = '#5a4a3a'; g.lineWidth = 4; g.lineCap = 'round';
        g.beginPath(); g.moveTo(-3, -12); g.lineTo(-4 - sw * 2, 0); g.moveTo(3, -12); g.lineTo(4 + sw * 2, 0); g.stroke(); g.lineCap = 'butt';
        g.fillStyle = '#6e5a46'; g.beginPath(); g.ellipse(0, -19, 8, 9, 0, 0, 7); g.fill(); // torso
        g.fillStyle = '#5a3a22'; g.fillRect(-8, -14, 16, 4); // hide belt
        g.fillStyle = 'rgba(0,0,0,0.18)'; g.beginPath(); g.ellipse(3, -18, 5, 8, 0, -1.5, 1.5); g.fill();
        for (const [hx, hy, r] of [[-5.5, -29, 3.4], [0, -31, 4], [5.5, -29, 3.4]]) { // three heads
          g.fillStyle = '#7a6650'; g.beginPath(); g.arc(hx, hy, r, 0, 7); g.fill();
          g.fillStyle = '#3a2a1a'; g.beginPath(); g.arc(hx, hy - r * 0.4, r * 0.9, Math.PI, 0); g.fill(); // shaggy hair
          g.fillStyle = '#ffd24a'; g.fillRect(hx - 1.6, hy - 0.5, 1.1, 1); g.fillRect(hx + 0.6, hy - 0.5, 1.1, 1);
          g.fillStyle = '#e8e0c8'; g.fillRect(hx - 1.2, hy + 1.6, 0.8, 1.2); g.fillRect(hx + 0.5, hy + 1.6, 0.8, 1.2); // tusks
        }
        const a = -1.9 + work * 1.6; // club
        g.strokeStyle = '#4a3018'; g.lineWidth = 3.4; g.beginPath(); g.moveTo(7, -20); g.lineTo(7 + Math.cos(a) * 17, -20 + Math.sin(a) * 17); g.stroke();
        g.fillStyle = '#5a3a1e'; g.beginPath(); g.arc(7 + Math.cos(a) * 17, -20 + Math.sin(a) * 17, 3.6, 0, 7); g.fill();
        g.restore();
        return true;
      }
      case 'dragon': { // 2.4: the player's dragon — a big winged drake high in the air, wings beating, fire when it breathes
        this.drawDragon(g, color, t, work);
        return true;
      }
      case 'amirani': { // 2.4 ამირანი: a giant hero — red cloak, golden helm, a great sword, a broken chain on his wrist
        const st = walk * 2.2, h = -2;
        g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(0, 0, 12, 4, 0, 0, 7); g.fill();
        g.fillStyle = '#3a2a1e'; g.fillRect(-5 + st, -14, 4, 14); g.fillRect(1 - st, -14, 4, 14); // legs
        g.fillStyle = '#9b1f1a'; g.beginPath(); g.moveTo(-9, -36 + h); g.lineTo(-11, -10); g.lineTo(-2, -12); g.closePath(); g.fill(); // cloak
        g.fillStyle = '#8a8f98'; g.fillRect(-7, -36 + h, 14, 22); g.fillStyle = '#b8bec8'; g.fillRect(-6, -34 + h, 4, 18); // mail
        g.fillStyle = color; g.fillRect(-7, -26 + h, 14, 3); // sash in the owner's colour
        g.fillStyle = '#e0b88a'; g.beginPath(); g.arc(0, -42 + h, 6, 0, 7); g.fill(); // face
        g.fillStyle = '#3a2416'; g.beginPath(); g.moveTo(-5, -38 + h); g.quadraticCurveTo(0, -30 + h, 5, -38 + h); g.fill(); // beard
        g.fillStyle = '#e0b040'; g.beginPath(); g.moveTo(-7, -44 + h); g.quadraticCurveTo(0, -56 + h, 7, -44 + h); g.closePath(); g.fill(); g.fillRect(-1, -58 + h, 2, 5); // golden helm
        const sw = work ? -0.9 + work * 0.9 : -0.3;
        g.save(); g.translate(7, -30 + h); g.rotate(sw); g.fillStyle = '#d8dce4'; g.fillRect(-1.5, -30, 3, 30); g.fillStyle = '#c8a040'; g.fillRect(-5, -2, 10, 3); g.restore(); // great sword
        g.strokeStyle = '#6a6a72'; g.lineWidth = 1.5; for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(-9 - k * 3, -22 + h + k * 2, 1.6, 0, 7); g.stroke(); } // broken chain
        return true;
      }
      case 'caravan': { // 2.4 ქარავანი: a covered wagon pulled by an ox
        const bob = walk * 0.8;
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(0, 0, 18, 5, 0, 0, 7); g.fill();
        g.fillStyle = '#6a4a2e'; g.fillRect(-14, -10, 20, 6); // wagon bed
        g.fillStyle = '#efe2c4'; g.beginPath(); g.moveTo(-15, -10); g.quadraticCurveTo(-4, -26, 7, -10); g.closePath(); g.fill(); // cloth cover
        g.strokeStyle = '#b8a888'; g.lineWidth = 1; for (const k of [-10, -4, 2]) { g.beginPath(); g.moveTo(k, -10); g.lineTo(k + 1, -20); g.stroke(); }
        g.fillStyle = color; g.fillRect(-8, -16, 8, 3);
        for (const wx of [-11, 3]) { g.fillStyle = '#3a2414'; g.beginPath(); g.arc(wx, -3, 3.6, 0, 7); g.fill(); g.fillStyle = '#8a6a44'; g.beginPath(); g.arc(wx, -3, 1.4, 0, 7); g.fill(); }
        g.fillStyle = '#8a6a4a'; g.beginPath(); g.ellipse(14, -8 + bob, 7, 4.5, 0, 0, 7); g.fill(); // ox
        g.fillStyle = '#6a4a32'; g.beginPath(); g.ellipse(20, -10 + bob, 3.5, 3, 0, 0, 7); g.fill(); g.strokeStyle = '#e8e0c8'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(19, -12 + bob); g.lineTo(17, -15 + bob); g.moveTo(21, -12 + bob); g.lineTo(23, -15 + bob); g.stroke();
        g.fillStyle = '#4a3020'; g.fillRect(9 + walk, -5, 2, 5); g.fillRect(17 - walk, -5, 2, 5);
        return true;
      }
      case 'veshapi': { // ვეშაპი: green dragon, wings beating, breathes fire when it attacks
        g.save(); g.scale(1.6, 1.6);
        const flap = Math.sin(t * 6), lift = -10 + Math.sin(t * 2) * 1.5;
        g.translate(0, lift);
        g.fillStyle = 'rgba(0,0,0,0.0)';
        g.fillStyle = '#3e6a3a'; g.beginPath(); g.moveTo(-2, -8); g.lineTo(-12, -22 - flap * 8); g.lineTo(-16, -10 - flap * 4); g.lineTo(-6, -4); g.closePath(); g.fill(); // far wing
        g.strokeStyle = '#3e6a3a'; g.lineWidth = 3; g.beginPath(); g.moveTo(-6, -4); g.quadraticCurveTo(-16, 0, -20, -6 + Math.sin(t * 4) * 2); g.stroke(); // tail
        g.fillStyle = '#4f8a46'; g.beginPath(); g.ellipse(0, -5, 9, 4.5, -0.15, 0, 7); g.fill(); // body
        g.fillStyle = '#c8d890'; g.beginPath(); g.ellipse(1, -3, 6, 1.8, -0.15, 0, Math.PI); g.fill(); // belly
        g.strokeStyle = '#4f8a46'; g.lineWidth = 3.2; g.beginPath(); g.moveTo(6, -7); g.quadraticCurveTo(11, -14, 14, -16); g.stroke(); // neck
        g.fillStyle = '#4f8a46'; g.beginPath(); g.ellipse(16, -17, 4, 2.6, 0.3, 0, 7); g.fill(); // head
        g.fillStyle = '#e8e0b0'; g.beginPath(); g.moveTo(14, -19); g.lineTo(12, -23); g.lineTo(15.5, -19.5); g.fill(); // horn
        g.fillStyle = '#ffd040'; g.fillRect(16.5, -18.4, 1.2, 1);
        g.fillStyle = '#5ea054'; g.beginPath(); g.moveTo(2, -8); g.lineTo(-6, -26 - flap * 9); g.lineTo(-10, -12 - flap * 4); g.lineTo(-1, -5); g.closePath(); g.fill(); // near wing
        if (u.working) { for (const [c, l, w] of [['rgba(255,120,30,0.85)', 14, 3.5], ['rgba(255,220,90,0.9)', 9, 2]]) { const f = Math.sin(t * 30) * 1.5; g.fillStyle = c; g.beginPath(); g.moveTo(19, -16); g.lineTo(19 + l, -14 - w + f); g.lineTo(19 + l, -14 + w + f); g.closePath(); g.fill(); } }
        g.restore();
        return true;
      }
      case 'aznauri': { // armoured noble cavalry with caparison
        this.horse(g, t, u.moving, '#5a3a22', null);
        g.fillStyle = color; g.beginPath(); g.moveTo(-11, -15); g.lineTo(11, -15); g.lineTo(12, -8); g.lineTo(-12, -8); g.closePath(); g.fill(); // caparison
        g.fillStyle = '#f0d070'; g.fillRect(-12, -9, 24, 1.3);
        g.fillStyle = '#a8aeb4'; g.fillRect(-2.5, -29, 7, 13);
        g.fillStyle = '#e0b48a'; g.beginPath(); g.arc(1, -32, 3.2, 0, 7); g.fill();
        g.fillStyle = '#8a9096'; g.beginPath(); g.moveTo(-2.5, -32); g.lineTo(1, -39); g.lineTo(4.5, -32); g.closePath(); g.fill(); // pointed helmet
        g.strokeStyle = '#7a5230'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(-4, -22); g.lineTo(24, -26 + work * 3); g.stroke(); // lance
        g.fillStyle = color; g.fillRect(16, -29 + work * 3, 6, 3);
        return true;
      }
      case 'catapult': { // კატაპულტა (2.1 redesign): heavy timber base, A-frame, counterweight arm with a sling, iron-rimmed wheels
        const sw = u.working ? Math.max(0, Math.sin(t * 2.2)) : 0;
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(0, -1, 17, 4, 0, 0, 7); g.fill();
        g.fillStyle = '#7a5230'; g.fillRect(-16, -11, 32, 6); g.fillStyle = '#5e3e22'; g.fillRect(-16, -6, 32, 2); // base beams
        g.fillStyle = '#4a3018'; for (const bx of [-12, -2, 8]) g.fillRect(bx, -11, 2, 6);
        g.strokeStyle = '#6a4424'; g.lineWidth = 2.6; g.beginPath(); g.moveTo(-8, -10); g.lineTo(-1, -27); g.lineTo(6, -10); g.stroke(); // A-frame
        g.strokeStyle = '#4a3018'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(-5, -17); g.lineTo(3, -17); g.stroke();
        const ang = -0.8 + sw * 1.5, ax = Math.cos(ang), ay = Math.sin(ang); // arm: long end with the sling, short end with the counterweight
        g.strokeStyle = '#8a6036'; g.lineWidth = 3; g.beginPath(); g.moveTo(-1 - ax * 18, -26 - ay * 18); g.lineTo(-1 + ax * 8, -26 + ay * 8); g.stroke();
        g.fillStyle = '#5a5a5e'; g.fillRect(-1 + ax * 8 - 4, -26 + ay * 8 - 2, 8, 7); g.fillStyle = '#3e3e42'; g.fillRect(-1 + ax * 8 - 4, -26 + ay * 8 + 3, 8, 2);
        const sx = -1 - ax * 18, sy = -26 - ay * 18; g.strokeStyle = '#3a2a1a'; g.lineWidth = 1; g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx - 2, sy + 6); g.stroke();
        if (!u.working || sw < 0.6) { g.fillStyle = '#7a7a7a'; g.beginPath(); g.arc(sx - 2, sy + 7, 2.6, 0, 7); g.fill(); }
        for (const wx of [-11, 11]) { g.fillStyle = '#2a1c10'; g.beginPath(); g.arc(wx, -3, 4.6, 0, 7); g.fill(); g.fillStyle = '#6a4a2a'; g.beginPath(); g.arc(wx, -3, 3.4, 0, 7); g.fill(); g.strokeStyle = '#2a1c10'; g.lineWidth = 0.8; for (let k = 0; k < 3; k++) { const a = k * 1.05 + (u.moving ? t * 6 : 0); g.beginPath(); g.moveTo(wx - Math.cos(a) * 3.4, -3 - Math.sin(a) * 3.4); g.lineTo(wx + Math.cos(a) * 3.4, -3 + Math.sin(a) * 3.4); g.stroke(); } }
        g.fillStyle = color; g.fillRect(-15, -13, 5, 3);
        return true;
      }
      case 'sapper': { // მესანგრე: leather apron, a big pickaxe, a satchel of tools
        const sw = u.working ? Math.sin(t * 9) : 0, w2 = walk * 2;
        g.strokeStyle = '#3a2a1e'; g.lineWidth = 2; g.beginPath(); g.moveTo(-1.5, -9); g.lineTo(-2 - w2, 0); g.moveTo(1.5, -9); g.lineTo(2 + w2, 0); g.stroke();
        g.fillStyle = '#7a5a38'; g.fillRect(-4, -20, 8, 12); g.fillStyle = color; g.fillRect(-4, -20, 8, 4);
        g.fillStyle = '#5a3a22'; g.fillRect(2, -14, 4, 5); // satchel
        g.fillStyle = '#e2b68c'; g.beginPath(); g.arc(0, -24, 3.2, 0, 7); g.fill();
        g.fillStyle = '#6a6a70'; g.beginPath(); g.arc(0, -25.5, 3.6, Math.PI, 0); g.fill(); // leather cap
        g.save(); g.translate(3, -18); g.rotate(-0.6 + sw * 0.9); g.strokeStyle = '#6a4424'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -13); g.stroke();
        g.strokeStyle = '#8a8a90'; g.lineWidth = 2; g.beginPath(); g.moveTo(-5, -12); g.quadraticCurveTo(0, -15, 5, -12); g.stroke(); g.restore();
        return true;
      }
      case 'ram': { // battering ram: roofed wooden frame on wheels
        g.fillStyle = '#6b4a2a'; g.fillRect(-13, -12, 26, 8);
        g.fillStyle = '#8a6a3a'; g.beginPath(); g.moveTo(-15, -12); g.lineTo(0, -24); g.lineTo(15, -12); g.closePath(); g.fill();
        g.strokeStyle = '#4a3020'; g.lineWidth = 1; for (let k = -10; k <= 10; k += 5) { g.beginPath(); g.moveTo(k, -12); g.lineTo(k * 0.4, -21); g.stroke(); }
        const push = u.working ? Math.max(0, Math.sin(t * 6)) * 4 : 0;
        g.fillStyle = '#5a3a1a'; g.fillRect(6 + push, -10, 12, 4); g.fillStyle = '#7a7a7a'; g.fillRect(17 + push, -11, 3, 6);
        g.fillStyle = '#3a2614'; for (const x of [-9, 9]) { g.beginPath(); g.arc(x, -3, 3.5, 0, 7); g.fill(); }
        g.fillStyle = color; g.fillRect(-3, -27, 6, 4);
        return true;
      }
      case 'goldram': { // ოქროს საწმისი: golden ram with curled horns, glittering
        const leg2 = (x, ph) => { g.strokeStyle = '#8a6a20'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, -6); g.lineTo(x + Math.sin(t * 12 + ph) * (u.moving ? 2.4 : 0), 0); g.stroke(); };
        leg2(-6, 0); leg2(-2, 2); leg2(4, 1); leg2(7, 3);
        g.fillStyle = '#e8b830'; for (const [ox, oy, r] of [[-6, -10, 4], [-2, -12, 4.5], [3, -11, 4.5], [6, -9, 3.5], [-3, -8, 4], [2, -8, 4]]) { g.beginPath(); g.arc(ox, oy, r, 0, 7); g.fill(); }
        g.fillStyle = '#ffe070'; for (const [ox, oy] of [[-4, -12], [1, -13], [5, -10]]) { g.beginPath(); g.arc(ox, oy, 1.6, 0, 7); g.fill(); }
        g.fillStyle = '#c89820'; g.beginPath(); g.ellipse(10, -12, 3.4, 2.6, 0.3, 0, 7); g.fill(); // head
        g.strokeStyle = '#a07818'; g.lineWidth = 1.6; g.beginPath(); g.arc(9, -15, 2.6, 2.6, 7.4); g.stroke(); // curled horn
        g.fillStyle = '#20160e'; g.fillRect(11, -13, 1, 1);
        if (Math.sin(t * 6) > 0.3) { g.fillStyle = '#fff8c0'; g.fillRect(-2 + Math.sin(t * 9) * 6, -17, 1.5, 1.5); g.fillRect(4 + Math.cos(t * 7) * 4, -15, 1.2, 1.2); }
        return true;
      }
      case 'deer': {
        g.strokeStyle = '#6a4a2a'; g.lineWidth = 1.6; leg(-6); leg(-3, 2); leg(5, 1); leg(8, 3);
        g.fillStyle = '#a87a4a'; g.beginPath(); g.ellipse(1, -12, 9, 4, 0, 0, 7); g.fill();
        g.beginPath(); g.moveTo(8, -13); g.lineTo(12, -21); g.lineTo(15, -20); g.lineTo(11, -12); g.fill();
        g.fillStyle = '#f2e8d8'; g.fillRect(-9, -14, 2, 3);
        g.strokeStyle = '#5a4030'; g.lineWidth = 1; g.beginPath(); g.moveTo(13, -21); g.lineTo(11, -27); g.lineTo(9, -29); g.moveTo(11, -26); g.lineTo(14, -29); g.moveTo(14, -21); g.lineTo(17, -26); g.stroke();
        return true;
      }
      case 'boar': {
        g.strokeStyle = '#2a1e16'; g.lineWidth = 2; leg(-5); leg(-1, 2); leg(4, 1); leg(7, 3);
        g.fillStyle = '#4a3a2e'; g.beginPath(); g.ellipse(1, -9, 10, 5.5, 0, 0, 7); g.fill();
        g.beginPath(); g.moveTo(8, -12); g.lineTo(15, -8); g.lineTo(9, -5); g.fill();
        g.fillStyle = '#f0ead8'; g.beginPath(); g.moveTo(13, -8); g.lineTo(15, -11); g.lineTo(14, -7); g.fill();
        g.strokeStyle = '#2a1e16'; g.lineWidth = 1; for (let k = -6; k <= 4; k += 2.5) { g.beginPath(); g.moveTo(k, -14); g.lineTo(k + 1, -16); g.stroke(); }
        return true;
      }
      case 'wolf': {
        g.strokeStyle = '#4a4a50'; g.lineWidth = 1.8; leg(-6); leg(-3, 2); leg(5, 1); leg(8, 3);
        g.fillStyle = '#7a7a82'; g.beginPath(); g.ellipse(1, -10, 9.5, 4, 0, 0, 7); g.fill();
        g.beginPath(); g.moveTo(8, -12); g.lineTo(15, -13); g.lineTo(16, -10); g.lineTo(9, -8); g.fill();
        g.beginPath(); g.moveTo(10, -13); g.lineTo(11, -17); g.lineTo(13, -13); g.fill();
        g.strokeStyle = '#7a7a82'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(-9, -11); g.quadraticCurveTo(-14, -9, -15, -4); g.stroke();
        g.fillStyle = '#ffd040'; g.fillRect(12, -12, 1.4, 1.2);
        return true;
      }
      case 'bear': {
        g.strokeStyle = '#2e1e14'; g.lineWidth = 3.2; leg(-7); leg(-3, 2); leg(5, 1); leg(9, 3);
        g.fillStyle = '#4a321e'; g.beginPath(); g.ellipse(1, -12, 12, 7, 0, 0, 7); g.fill();
        g.beginPath(); g.arc(12, -14, 5, 0, 7); g.fill();
        g.beginPath(); g.arc(10, -19, 1.8, 0, 7); g.arc(14, -19, 1.8, 0, 7); g.fill();
        g.fillStyle = '#7a5a3a'; g.beginPath(); g.ellipse(16, -13, 2.4, 1.8, 0, 0, 7); g.fill();
        return true;
      }
      case 'bandit': { // ყაჩაღი: dark cloak, face mask, axe
        person('#2e2a26', () => { g.fillStyle = '#1a1816'; g.beginPath(); g.arc(0, -22, 3.9, Math.PI * 0.9, Math.PI * 2.1); g.fill(); g.fillRect(-3.3, -21.5, 6.6, 2.4); });
        g.fillStyle = '#7a1a1a'; g.fillRect(-4.5, -11, 9, 1.5);
        const a = -1 + work * 1.1; g.strokeStyle = '#5a3a1a'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(3, -14); g.lineTo(3 + Math.cos(a) * 11, -14 + Math.sin(a) * 11); g.stroke();
        g.fillStyle = '#b8b8b8'; g.beginPath(); g.arc(3 + Math.cos(a) * 11, -14 + Math.sin(a) * 11, 2.6, 0, 7); g.fill();
        return true;
      }
    }
    return false;
  }

  // ---- sprite caching: units and buildings are drawn once per look and reused (big speed-up) ----
  unitSprite(u, color) {
    const moving = !!u.moving, working = !!u.working;
    const period = moving ? 0.5236 : working ? 0.785 : 1;
    const phase = ((this.time + (u.id % 10) * 0.37) % period) / period;
    const frame = (moving || working) ? Math.floor(phase * 8) : 0;
    const key = u.type + color + (u.face || 1) + (moving ? 'm' : '') + (working ? 'w' + (u.task || 0) : '') + frame + (u.carry || '') + (u.type[1] === '_' ? this.bossK : '') + (u.cargo ? 'c' + u.cargo : '');
    let s = this.spriteCache.get(key);
    if (!s) {
      const huge = HUGE.has(u.type), big = BIG.has(u.type), w = huge ? 130 : big ? 72 : 48, h = huge ? 140 : big ? 64 : 48, ax = w / 2, ay = h - (huge ? 20 : 10);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const g = cv.getContext('2d'); g.translate(ax, ay);
      const saved = VIEW.r; VIEW.r = 0;
      this.drawUnit(g, { type: u.type, rx: 0, ry: 0, id: 0, face: u.face || 1, moving, working, carry: u.carry, task: u.task, animT: frame * period / 8 }, color, false);
      VIEW.r = saved;
      s = { cv, ax, ay };
      if (this.spriteCache.size > 4000) this.spriteCache.clear();
      this.spriteCache.set(key, s);
    }
    return s;
  }
  drawUnitFast(g, u, color, sel) {
    const [sx, sy] = iso(u.rx, u.ry);
    if (sel) { const big = BIG.has(u.type); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.ellipse(sx, sy, big ? 14 : 9, big ? 6 : 4.5, 0, 0, 7); g.stroke(); }
    const s = this.unitSprite(u, color);
    g.drawImage(s.cv, sx - s.ax, sy - s.ay);
  }
  drawBuildingFast(g, b, color, sel, look) {
    const s = b.size, prog = b.progress >= 100 ? 100 : Math.floor(b.progress / 10) * 10, skin = look && look.skin || '', banner = look && look.banner || '';
    if (b.type === 'port' && b.wside === undefined && this.tiles) { // which side faces the water
      const wet = (xx, yy) => { const t = this.tiles[yy * this.W + xx]; return t === T.SEA || t === T.WATER || t === T.FISH; };
      const cnt = [0, 0, 0, 0];
      for (let k = 0; k < s; k++) { if (wet(b.x + s, b.y + k)) cnt[0]++; if (wet(b.x - 1, b.y + k)) cnt[1]++; if (wet(b.x + k, b.y + s)) cnt[2]++; if (wet(b.x + k, b.y - 1)) cnt[3]++; }
      b.wside = cnt.indexOf(Math.max(...cnt));
    }
    const key = b.type + color + skin + VIEW.r + '|' + prog + (b.up ? 'u' : '') + '|' + (b.links ? b.links.map(l => l.join('')).join(',') : '') + (b.wside || '') + (b.type === 'ranch' ? 'm' + Math.min(8, b.mw || 0) : '');
    let c = this.spriteCache.get(key);
    if (!c) {
      const big = b.type === 'port' ? 140 : 0, w = s * 64 + 80 + big * 2, h = s * 32 + 190 + big, [cx, cy] = iso(s / 2, s / 2);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const gg = cv.getContext('2d'); const ax = w / 2, ay = h - s * 16 - 24 - big / 2;
      gg.translate(ax - cx, ay - cy);
      this._anch = [];
      if (skin && SKIN_FILTER[skin]) gg.filter = SKIN_FILTER[skin];
      this.drawBuilding(gg, { ...b, x: 0, y: 0, progress: prog, up: b.up, wside: b.wside }, color, false);
      const anch = this._anch.map(a => ({ ...a, x: a.x - cx, y: a.y - cy })); this._anch = null;
      c = { cv, ax, ay, anch };
      if (this.spriteCache.size > 4000) this.spriteCache.clear();
      this.spriteCache.set(key, c);
    }
    const [bx, by] = iso(b.x + s / 2, b.y + s / 2);
    if (sel) this.drawBuilding(g, { ...b, type: '_sel' }, color, true);
    g.drawImage(c.cv, bx - c.ax, by - c.ay);
    this.buildingFx(g, b, c, bx, by, banner);
  }
  // per-frame life on top of the cached building: banners, smoke, forge glow, wheat, fire when damaged
  mineFx(g, ex, ey, n, t, hi) { // the living part of a mine: lantern, ore cart rolling in and out, dust, a worker count
    const on = n > 0;
    g.fillStyle = on ? `rgba(255,200,90,${0.75 + Math.sin(t * 7) * 0.15})` : 'rgba(120,110,90,0.6)'; g.beginPath(); g.arc(ex - 12, ey - 21, 2.4, 0, 7); g.fill(); // lantern
    if (on) { g.fillStyle = 'rgba(255,190,80,0.16)'; g.beginPath(); g.ellipse(ex - 6, ey - 8, 18, 10, 0, 0, 7); g.fill(); g.fillStyle = 'rgba(255,170,60,0.5)'; g.beginPath(); g.ellipse(ex, ey - 7, 6, 5, 0, 0, 7); g.fill(); } // glow in the tunnel
    // the cart: rolls out full, tips, rolls back in empty
    const cyc = on ? (t * 0.25 * (0.6 + n * 0.12)) % 1 : 0.0, k = on ? (cyc < 0.5 ? cyc * 2 : 2 - cyc * 2) : 1;
    const kx = ex - 1 + k * 11, ky = ey + 1 + k * 10, full = on && cyc < 0.5;
    g.fillStyle = '#5a4030'; g.fillRect(kx - 6, ky - 7, 12, 6); g.fillStyle = '#3a2a1e'; g.fillRect(kx - 6, ky - 7, 12, 1.5);
    g.fillStyle = '#3a3a3a'; const wr = on ? t * 9 : 0; for (const ox of [-3.5, 3.5]) { g.beginPath(); g.arc(kx + ox, ky, 1.9, 0, 7); g.fill(); g.strokeStyle = '#888'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(kx + ox, ky); g.lineTo(kx + ox + Math.cos(wr) * 1.8, ky + Math.sin(wr) * 1.8); g.stroke(); }
    if (full || !on) { g.fillStyle = '#e8c43a'; for (const [ox, oy] of [[-3, -8], [0, -9.5], [3, -8]]) { g.beginPath(); g.arc(kx + ox, ky + oy, 2, 0, 7); g.fill(); } g.fillStyle = '#a0a0a0'; g.beginPath(); g.arc(kx + 1.5, ky - 7, 1.6, 0, 7); g.fill(); }
    if (on && hi) for (let j = 0; j < 3; j++) { const ph = (t * 0.6 + j / 3) % 1; g.fillStyle = `rgba(170,150,120,${0.45 * (1 - ph)})`; g.beginPath(); g.arc(ex + Math.sin(j * 2 + t) * 3, ey - 10 - ph * 22, 2 + ph * 5, 0, 7); g.fill(); } // dust from the tunnel
    if (on && hi && Math.sin(t * 6) > 0.9) { g.fillStyle = '#ffe9a0'; g.fillRect(ex - 2 + Math.sin(t * 40) * 5, ey - 6, 1.5, 1.5); } // pick sparks
    // 2.1 (#21): no worker badge over the mine — the info panel shows it
  }
  lighthouseBeam(g, x, y, b) { // a turning cone of light along the ground to the map edge, pointing where the server lights the map
    const B = this.beam || { beamSpeed: 0.16, beamHalf: 0.09, beamLen: 230 }, a = (Date.now() / 1000 * B.beamSpeed) % (Math.PI * 2), half = B.beamHalf, L = B.beamLen, t = this.time;
    const cx = b.x + b.size / 2, cy = b.y + b.size / 2;
    g.save(); g.globalCompositeOperation = 'lighter';
    const tip = (ang) => iso(cx + Math.cos(ang) * L, cy + Math.sin(ang) * L);
    const p1 = tip(a - half), p2 = tip(a + half), far = Math.hypot(p1[0] - x, p1[1] - y), gr = g.createRadialGradient(x, y, 2, x, y, far);
    gr.addColorStop(0, 'rgba(255,240,170,0.6)'); gr.addColorStop(0.08, 'rgba(255,232,150,0.3)'); gr.addColorStop(0.5, 'rgba(255,230,150,0.12)'); gr.addColorStop(1, 'rgba(255,230,150,0.03)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(x, y); g.lineTo(p1[0], p1[1]); g.lineTo(p2[0], p2[1]); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,245,200,0.9)'; g.beginPath(); g.arc(x, y, 5 + Math.sin(t * 3) * 0.8, 0, 7); g.fill();
    g.restore();
  }
  drawDragon(g, color, t, fire) { // 2.4: drawn facing right, centred on its shadow; the body flies ~48 px up
    g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(0, 0, 30, 8, 0, 0, 7); g.fill();
    const bob = Math.sin(t * 3) * 3, flap = Math.sin(t * 7);
    g.save(); g.translate(0, -44 + bob); g.scale(1.15, 1.15);
    const dark = '#5a1410', body = '#a3241c', belly = '#e3b05a', horn = '#efe4c8';
    const wing = (side, k) => { // side: -1 back wing, +1 front wing — a broad bat wing that keeps its area while it beats
      const up = -30 - flap * 13 * k, ox = side < 0 ? 5 : 0; // wing tip height; the back wing sits a little behind
      const sh = [8 + ox, -6], wr = [-2 + ox, up * 0.62], tip = [-30 + ox, up], f1 = [-28 + ox, up * 0.42 + 2], f2 = [-20 + ox, up * 0.2 + 1], rear = [-12 + ox, -3];
      g.fillStyle = side < 0 ? '#6e1a14' : '#b02a20'; g.strokeStyle = dark; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(...sh); g.lineTo(...wr); g.lineTo(...tip);
      g.quadraticCurveTo(tip[0] + 6, (tip[1] + f1[1]) / 2 + 4, ...f1); g.quadraticCurveTo(f1[0] + 6, (f1[1] + f2[1]) / 2 + 3, ...f2); g.quadraticCurveTo(f2[0] + 5, (f2[1] + rear[1]) / 2 + 3, ...rear);
      g.closePath(); g.fill(); g.stroke();
      g.save(); g.clip(); g.fillStyle = color; g.globalAlpha = side < 0 ? 0.3 : 0.45; g.beginPath(); g.moveTo(...wr); g.lineTo(...tip); g.lineTo(...f1); g.lineTo(...f2); g.closePath(); g.fill(); g.restore(); // owner's colour on the outer membrane
      g.strokeStyle = dark; g.lineWidth = 2; g.beginPath(); g.moveTo(...sh); g.lineTo(...wr); g.lineTo(...tip); g.stroke(); // arm
      g.lineWidth = 1; g.beginPath(); g.moveTo(...wr); g.lineTo(...f1); g.moveTo(...wr); g.lineTo(...f2); g.stroke(); // fingers
      g.fillStyle = horn; g.beginPath(); g.moveTo(wr[0], wr[1]); g.lineTo(wr[0] + 2, wr[1] - 5); g.lineTo(wr[0] + 3, wr[1] + 1); g.fill(); // wrist claw
    };
    wing(-1, 0.8);
    g.strokeStyle = body; g.lineWidth = 6; g.lineCap = 'round'; g.beginPath(); g.moveTo(-14, 2); g.quadraticCurveTo(-30, 10 + Math.sin(t * 4) * 3, -42, 2); g.stroke(); // tail
    g.fillStyle = dark; g.beginPath(); g.moveTo(-42, 2); g.lineTo(-50, -3); g.lineTo(-47, 5); g.closePath(); g.fill(); // tail spade
    g.fillStyle = body; g.beginPath(); g.ellipse(-2, 0, 17, 9, -0.1, 0, 7); g.fill(); // body
    g.fillStyle = belly; g.beginPath(); g.ellipse(0, 4, 13, 4.5, -0.1, 0, Math.PI); g.fill();
    g.strokeStyle = '#c08a40'; g.lineWidth = 0.8; for (let k = -8; k <= 8; k += 4) { g.beginPath(); g.moveTo(k, 3); g.lineTo(k + 1, 8); g.stroke(); }
    g.fillStyle = dark; for (let k = -12; k <= 8; k += 5) { g.beginPath(); g.moveTo(k, -8); g.lineTo(k + 2, -13); g.lineTo(k + 4, -8); g.fill(); } // back spikes
    g.fillStyle = dark; g.fillRect(-8, 6, 3, 6); g.fillRect(4, 6, 3, 6); // tucked legs
    g.strokeStyle = body; g.lineWidth = 7; g.beginPath(); g.moveTo(10, -4); g.quadraticCurveTo(20, -14, 26, -14); g.stroke(); // neck
    g.save(); g.translate(29, -14); // head
    g.fillStyle = body; g.beginPath(); g.ellipse(0, 0, 8, 5, 0.1, 0, 7); g.fill();
    g.beginPath(); g.moveTo(4, -2); g.lineTo(13, 0); g.lineTo(4, 3); g.closePath(); g.fill(); // snout
    g.fillStyle = fire ? '#ffd040' : '#ffe080'; g.beginPath(); g.arc(1, -2, 1.6, 0, 7); g.fill(); // eye
    g.fillStyle = horn; g.beginPath(); g.moveTo(-3, -3); g.lineTo(-10, -11); g.lineTo(-1, -5); g.fill(); g.beginPath(); g.moveTo(0, -4); g.lineTo(-4, -13); g.lineTo(2, -5); g.fill();
    if (fire) { // breathing: a flame from the jaws down towards the ground
      g.globalCompositeOperation = 'lighter';
      for (let k = 0; k < 9; k++) { const q = k / 8, fx = 12 + q * 26, fy = 2 + q * 30 + Math.sin(t * 30 + k) * 2, r = 2 + q * 7; g.fillStyle = `rgba(255,${Math.round(220 - q * 140)},40,${0.75 - q * 0.45})`; g.beginPath(); g.arc(fx, fy, r, 0, 7); g.fill(); }
      g.globalCompositeOperation = 'source-over';
    }
    g.restore();
    wing(1, 1);
    g.restore();
  }
  sleepingDragon(g, x, y, color, t) { // the dragon curled up on its nest, breathing slowly, a wisp of smoke
    const br = Math.sin(t * 1.3);
    g.save(); g.translate(x - 4, y - 6);
    g.strokeStyle = '#3e6a3a'; g.lineWidth = 5; g.beginPath(); g.moveTo(-14, 4); g.quadraticCurveTo(-30, 10, -22, 16); g.stroke(); // tail around
    g.fillStyle = '#4f8a46'; g.beginPath(); g.ellipse(0, 0, 18, 9 + br * 0.8, 0, 0, 7); g.fill(); // body
    g.fillStyle = '#5ea054'; g.beginPath(); g.moveTo(-6, -4); g.quadraticCurveTo(-2, -18 - br, 12, -10); g.lineTo(4, -2); g.closePath(); g.fill(); // folded wing
    g.fillStyle = '#c8d890'; g.beginPath(); g.ellipse(2, 4, 11, 3, 0, 0, Math.PI); g.fill();
    g.fillStyle = '#4f8a46'; g.beginPath(); g.ellipse(19, 3, 7, 4.5, 0.2, 0, 7); g.fill(); // head resting
    g.fillStyle = '#e8e0b0'; g.beginPath(); g.moveTo(16, -1); g.lineTo(13, -7); g.lineTo(18, -1.5); g.fill(); // horn
    g.strokeStyle = '#1a2a18'; g.lineWidth = 1; g.beginPath(); g.moveTo(20, 1.5); g.lineTo(23, 1.8); g.stroke(); // closed eye
    g.fillStyle = color; g.fillRect(-6, -2, 10, 2.2); // owner's colour on its collar
    const ph = (t * 0.4) % 1; g.fillStyle = `rgba(160,160,160,${0.45 * (1 - ph)})`; g.beginPath(); g.arc(27 + ph * 6, 1 - ph * 18, 2 + ph * 4, 0, 7); g.fill(); // smoke from the nostrils
    g.restore();
  }
  buildingFx(g, b, c, bx, by, banner) {
    const t = this.time + (b.id % 7) * 0.9, hi = this.hi && !this.far;
    for (const a of c.anch) {
      const x = bx + a.x, y = by + a.y;
      if (a.k === 'flag') this.cloth(g, x, y, a.color, t, banner);
      else if (a.k === 'geoflag') this.geoFlag(g, x, y, t);
      else if (a.k === 'beam' && b.progress >= 100 && (b.mw || 0) > 0) this.lighthouseBeam(g, x, y, b); // the rotating light (2.4: reaches the map edge)
      else if (a.k === 'nest' && b.progress >= 100 && !(b.mw || 0)) this.sleepingDragon(g, x, y, a.color, this.time + (b.id % 5));
      else if (a.k === 'bell') { const sw = this.ringing && b.owner === this.ringing ? Math.sin(t * 9) * 0.5 : Math.sin(t) * 0.04; g.save(); g.translate(x, y); g.rotate(sw); g.fillStyle = '#c8a040'; g.beginPath(); g.moveTo(-6, 13); g.quadraticCurveTo(0, -3, 6, 13); g.closePath(); g.fill(); g.fillStyle = '#9a7a20'; g.fillRect(-6.5, 12, 13, 2); g.fillStyle = '#5a4a20'; g.beginPath(); g.arc(0, 15, 1.6, 0, 7); g.fill(); g.restore(); }
      else if (a.k === 'water') { for (let k = 0; k < 6; k++) { const ph = (t * 1.2 + k / 6) % 1, ang = k / 6 * 6.283; g.fillStyle = `rgba(170,215,255,${0.85 - ph * 0.6})`; g.beginPath(); g.arc(x + Math.cos(ang) * ph * 11, y - Math.sin(ph * Math.PI) * 9 + ph * 16 + Math.sin(ang) * ph * 3, 1.5, 0, 7); g.fill(); } }
      else if (a.k === 'sparkle') { if (Math.sin(t * 3 + a.x) > 0.6) { g.fillStyle = '#fff6c0'; const sx = x + Math.sin(t * 7) * 9, sy = y + Math.cos(t * 5) * 4; g.fillRect(sx - 2, sy - 0.5, 4, 1); g.fillRect(sx - 0.5, sy - 2, 1, 4); } }
      else if (a.k === 'bulb') { const f = 0.35 + 0.25 * Math.sin(t * 3 + a.c); g.fillStyle = ['', '#ff5050', '#ffd040', '#50c0ff', '#60e080', '#ff80d0'][a.c]; g.globalAlpha = f; g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); g.globalAlpha = 1; }
      else if (a.k === 'mine') this.mineFx(g, x, y, b.mw || 0, this.time + (b.id % 5) * 1.3, hi);
      else if (a.k === 'flame') { g.fillStyle = 'rgba(255,170,60,0.18)'; g.beginPath(); g.ellipse(x, y - 4, 22 * a.sz, 11 * a.sz, 0, 0, 7); g.fill(); this.fire(g, x, y, a.sz, t); }
      else if (a.k === 'smoke' && hi) {
        for (let k = 0; k < 3; k++) { const ph = (t * 0.35 + k / 3) % 1; g.fillStyle = `rgba(150,150,150,${0.4 * (1 - ph)})`; g.beginPath(); g.arc(x + ph * 9 + Math.sin(t + k) * 2, y - ph * 24, 2.5 + ph * 6, 0, 7); g.fill(); }
      } else if (a.k === 'glow') {
        const f = 0.6 + Math.sin(t * 9) * 0.2 + Math.sin(t * 23) * 0.1;
        g.fillStyle = `rgba(255,${120 + f * 60 | 0},30,${f})`; g.beginPath(); g.ellipse(x, y, 5, 3.5, 0, 0, 7); g.fill();
        if (hi && Math.sin(t * 5) > 0.7) { g.fillStyle = '#ffd060'; g.fillRect(x + Math.sin(t * 31) * 4, y - 4 - (t * 20 % 6), 1, 1); }
      }
    }
    if (b.progress < 100) return;
    if (hi && b.type === 'farm' && !this.mid) { // swaying wheat heads
      const s = b.size; g.strokeStyle = '#e8c860'; g.lineWidth = 1.3; g.beginPath();
      for (let k = 0; k < 8; k++) for (let j = 0; j < 6; j++) {
        const [px, py] = iso(b.x + 0.2 + k * (s - 0.4) / 7, b.y + 0.28 + j * (s - 0.56) / 5);
        const sw = Math.sin(t * 2 + k * 0.6 + j * 0.3) * 1.6; g.moveTo(px, py); g.lineTo(px + sw, py - 4.5);
      }
      g.stroke();
    }
    if (b.hp < 60 && !WALLS.has(b.type)) { // burning
      const s = b.size, n = s === 1 ? 1 : s >= 3 ? 3 : 2, big = b.hp < 30 ? 1.5 : 1;
      for (let k = 0; k < n; k++) {
        const fx = 0.3 + hash(b.id, k) * 0.4, fy = 0.3 + hash(k, b.id) * 0.4;
        const [px, py0] = iso(b.x + fx * s, b.y + fy * s), py = py0 - 12 - s * 6 - (b.type === 'tower' ? 40 : 0);
        if (hi) for (let j = 0; j < 3; j++) { const ph = (t * 0.5 + j / 3 + k * 0.2) % 1; g.fillStyle = `rgba(50,45,40,${0.45 * (1 - ph)})`; g.beginPath(); g.arc(px + ph * 8, py - 10 - ph * 34, 3 + ph * 8 * big, 0, 7); g.fill(); }
        for (const [col, w, hgt, ph] of [['#d8401a', 6, 14, 0], ['#ff9a2a', 4.5, 11, 1.7], ['#ffe070', 2.5, 7, 3.1]]) {
          const fl = Math.sin(t * 13 + ph + k) * 2 * big;
          g.fillStyle = col; g.beginPath(); g.moveTo(px - w * big, py); g.quadraticCurveTo(px - w * 0.6 * big, py - hgt * 0.6 * big, px + fl, py - hgt * big); g.quadraticCurveTo(px + w * 0.6 * big, py - hgt * 0.6 * big, px + w * big, py); g.closePath(); g.fill();
        }
      }
    }
  }

  hpBar(g, x, y, pct, w = 20) {
    g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x - w / 2 - 1, y - 1, w + 2, 4);
    g.fillStyle = pct > 50 ? '#3fcf4f' : pct > 25 ? '#e0c030' : '#e04030';
    g.fillRect(x - w / 2, y, w * pct / 100, 2);
  }
}

function shade2(c, k) { return c[0] === '#' ? shade(c, k) : c; }
export const SKIN_FILTER = { skin_svan: 'saturate(0.35) brightness(0.93) contrast(1.12)', skin_royal: 'brightness(1.1) saturate(1.4) sepia(0.12)', skin_colchis: 'sepia(0.55) saturate(1.35) hue-rotate(-12deg) brightness(0.96)' };
export function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${((n >> 16) & 255) * k | 0},${((n >> 8) & 255) * k | 0},${(n & 255) * k | 0})`;
}
