// Isometric renderer: terrain chunks, resources, buildings, units, effects.
// All art is drawn in code — swap in real sprite sheets later without touching game logic.
export const HW = 32, HH = 16;                // half tile width / height in world px
export const T = { SEA: 0, WATER: 1, GRASS: 2, FOREST: 3, MOUNTAIN: 4, HILL: 5, SWAMP: 6, SAND: 7, FORD: 8, GOLD: 9, STONE: 10, BERRY: 11 };
export const WALLS = new Set(['fence', 'wall', 'gate']);
const BIG = new Set(['horseman', 'aznauri', 'ram', 'bear', 'boar', 'deer', 'wolf']);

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
  [T.FORD]: [120, 158, 178], [T.GOLD]: [126, 148, 70], [T.STONE]: [126, 144, 76], [T.BERRY]: [108, 152, 60],
};
// which terrain paints over its neighbour at shared edges (soft transitions)
const PRI = { [T.SEA]: 0, [T.WATER]: 1, [T.FORD]: 2, [T.SAND]: 3, [T.SWAMP]: 4, [T.GRASS]: 5, [T.BERRY]: 5, [T.GOLD]: 5, [T.STONE]: 5, [T.FOREST]: 5.5, [T.HILL]: 6, [T.MOUNTAIN]: 7 };
export const MINI = {
  [T.SEA]: [30, 70, 130], [T.WATER]: [60, 120, 190], [T.GRASS]: [110, 160, 70], [T.FOREST]: [40, 95, 40],
  [T.MOUNTAIN]: [130, 120, 108], [T.HILL]: [140, 150, 80], [T.SWAMP]: [90, 110, 70], [T.SAND]: [220, 200, 140],
  [T.FORD]: [150, 170, 200], [T.GOLD]: [230, 200, 40], [T.STONE]: [170, 170, 170], [T.BERRY]: [200, 60, 90],
};

export function hash(x, y) { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
const rgb = (c, k = 1) => `rgb(${Math.min(255, c[0] * k) | 0},${Math.min(255, c[1] * k) | 0},${Math.min(255, c[2] * k) | 0})`;
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export class Renderer {
  constructor(canvas) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.chunks = new Map();
    this.sprites = new Map();
    this.spriteCache = new Map();
    this.time = 0;
  }
  setMap(tiles, W, H) { this.tiles = tiles; this.W = W; this.H = H; VIEW.W = W; VIEW.H = H; this.chunks.clear(); }
  clearChunks() { this.chunks.clear(); this.spriteCache.clear(); }
  tile(x, y) { return (x < 0 || y < 0 || x >= this.W || y >= this.H) ? T.SEA : this.tiles[y * this.W + x]; }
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
    if (this.buildBudget !== undefined && this.buildBudget-- <= 0) return null; // spread work over frames
    const x0 = cx * CH, y0 = cy * CH;
    const { ox, oy } = this.chunkBox(cx, cy);
    const cv = document.createElement('canvas');
    cv.width = CH * 2 * HW; cv.height = CH * 2 * HH + 44;
    const g = cv.getContext('2d');
    g.translate(-ox, -oy);
    const list = [];
    for (let y = y0; y < Math.min(this.H, y0 + CH); y++) for (let x = x0; x < Math.min(this.W, x0 + CH); x++) list.push([x, y, depthOf(x, y)]);
    list.sort((a, b) => a[2] - b[2]);
    for (const [x, y] of list) this.drawTile(g, x, y);
    for (const [x, y] of list) this.drawEdges(g, x, y);
    for (const [x, y] of list) this.drawDetail(g, x, y);
    for (const [x, y] of list) if (this.tile(x, y) === T.MOUNTAIN) this.drawMountain(g, x, y);
    if (far) for (const [x, y] of list) { const o = this.resObject(x, y); if (o) g.drawImage(o.s.cv, o.x - o.s.ax, o.y - o.s.ay); } // zoomed out: trees baked in
    c = { cv, ox, oy, used: this.time };
    this.chunks.set(key, c);
    if (this.chunks.size > (this.maxChunks || 140)) { // evict least recently used
      const arr = [...this.chunks.entries()].sort((a, b) => a[1].used - b[1].used);
      for (let i = 0; i < arr.length / 4; i++) this.chunks.delete(arr[i][0]);
    }
    return c;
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

  drawDetail(g, x, y) {
    const t = this.tile(x, y);
    const [sx, sy0] = iso(x + 0.5, y + 0.5), sy = sy0 - HH; // sy = top corner
    const r = hash(x + 7, y + 3);
    if (t === T.SEA || t === T.WATER) {
      if (r > 0.55) {
        g.strokeStyle = 'rgba(255,255,255,0.14)'; g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(sx - 12 + r * 8, sy + HH); g.quadraticCurveTo(sx - 4 + r * 8, sy + HH - 3, sx + 4 + r * 8, sy + HH); g.stroke();
      }
    } else if (t === T.FORD) {
      g.fillStyle = 'rgba(205,195,170,0.85)';
      for (let k = 0; k < 5; k++) { g.beginPath(); g.ellipse(sx - 16 + k * 8, sy + HH + (k % 2) * 4 - 2, 3.5, 2, 0, 0, 7); g.fill(); }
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
    } else if (t === T.SAND) {
      g.fillStyle = 'rgba(160,140,90,0.35)'; for (let k = 0; k < 3; k++) g.fillRect(sx - 10 + hash(x + k, y) * 20, sy + 10 + hash(x, y + k) * 12, 2, 1);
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
  tree(variant, conifer) {
    return this.sprite('tree' + variant + conifer, 56, 72, 28, 64, g => {
      g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(4, 0, 15, 5.5, 0, 0, 7); g.fill();
      g.fillStyle = '#4e331c'; g.fillRect(-2.5, -16, 5, 16); g.fillStyle = '#6e4a2a'; g.fillRect(-2.5, -16, 2, 16);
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
      return { s: this.tree((hash(x, y) * 3) | 0, hl ? 1 : 0), x: sx + (hash(y, x) - 0.5) * 10, y: sy + 6 };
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
    if (!done) { if (WALLS.has(b.type)) this.drawWall(g, b, color, true); else this.drawScaffold(g, b, color); return; }
    if (WALLS.has(b.type)) { this.drawWall(g, b, color, false); return; }
    switch (b.type) {
      case 'church': { // Georgian cross-dome church
        this.box(g, x, y, s, 0.3, 30, '#e4d8ba', '#c3b593', '#d5c8a5');
        this.pyramid(g, x, y, s, 0.22, 30, 6, '#8d8f80', '#6f7164');
        const [cx, cy] = P(x + s / 2, y + s / 2);
        // arched windows on the two visible faces
        g.fillStyle = '#3a3128';
        for (const side of ['L', 'R']) for (const f of [0.3, 0.7]) { const [wx, wy] = this.facePt(x, y, s, 0.3, side, f); g.fillRect(wx - 2, wy - 22, 4, 9); g.beginPath(); g.arc(wx, wy - 22, 2, Math.PI, 0); g.fill(); }
        this.drum(g, cx, cy - 52, 13, 24, '#e8dcc0', '#c8ba98');
        this.cone(g, cx, cy - 76, 13, 24, '#6c7a6a', '#56634f');
        g.fillStyle = '#f0cc50'; g.fillRect(cx - 1, cy - 112, 2, 13); g.fillRect(cx - 4.5, cy - 108, 9, 2);
        g.fillStyle = 'rgba(255,230,140,0.25)'; g.beginPath(); g.arc(cx, cy - 106, 7 + Math.sin(this.time * 2) * 1.5, 0, 7); g.fill();
        this.flag(g, ...this.corners(x, y, s, 0.3)[3], 30, color);
        break;
      }
      case 'market': { // ბაზარი: open stalls with striped awnings around a well
        this.box(g, x, y, s, 0.35, 10, '#c8b48a', '#a8946a', '#b8a47a');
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
      case 'fortress': { // ციხე-სიმაგრე: stone keep with four corner towers
        this.box(g, x, y, s, 0.35, 30, '#bdb193', '#968a6e', '#aa9e82');
        this.crenels(g, x, y, s, 0.35, 30, '#a69a7e');
        const cs = this.corners(x, y, s, 0.2);
        for (const [tx, ty] of [cs[0], cs[3], cs[1], cs[2]]) {
          g.fillStyle = '#a89c80'; g.fillRect(tx - 9, ty - 52, 18, 52);
          g.fillStyle = '#8a7e64'; g.fillRect(tx, ty - 52, 9, 52);
          g.fillStyle = '#6e6458'; g.beginPath(); g.moveTo(tx - 11, ty - 52); g.lineTo(tx, ty - 70); g.lineTo(tx + 11, ty - 52); g.closePath(); g.fill();
          g.fillStyle = '#2a2420'; g.fillRect(tx - 2, ty - 40, 3, 6);
        }
        const [cx, cy] = P(x + s / 2, y + s / 2);
        g.fillStyle = '#b8ac90'; g.fillRect(cx - 14, cy - 76, 28, 46); g.fillStyle = '#9a8e72'; g.fillRect(cx, cy - 76, 14, 46);
        this.pyramid(g, x + 1.2, y + 1.2, 1.6, 0, 76, 14, '#7a6a5a', '#5e5044');
        this.flag(g, cx, cy - 100, 22, color);
        const [gx, gy] = this.facePt(x, y, s, 0.35, 'L', 0.5);
        g.fillStyle = '#2a1e14'; g.beginPath(); g.moveTo(gx - 7, gy); g.lineTo(gx - 7, gy - 12); g.quadraticCurveTo(gx, gy - 20, gx + 7, gy - 12); g.lineTo(gx + 7, gy); g.fill();
        break;
      }
      case 'palace': { // სასახლე: royal palace — walled court, great hall, tall keep with conical roofs and golden domes
        this.box(g, x, y, s, 0.15, 18, '#d6cba8', '#b0a482', '#c4b896');
        this.crenels(g, x, y, s, 0.15, 18, '#c2b693');
        const cs = this.corners(x, y, s, 0.1);
        for (const [tx, ty] of cs) { // corner towers with red conical roofs
          g.fillStyle = '#d0c4a2'; g.fillRect(tx - 7, ty - 40, 14, 40); g.fillStyle = '#b4a886'; g.fillRect(tx, ty - 40, 7, 40);
          g.fillStyle = '#a8322a'; g.beginPath(); g.moveTo(tx - 9, ty - 40); g.lineTo(tx, ty - 58); g.lineTo(tx + 9, ty - 40); g.closePath(); g.fill();
          g.fillStyle = '#7f241e'; g.beginPath(); g.moveTo(tx, ty - 58); g.lineTo(tx + 9, ty - 40); g.lineTo(tx, ty - 40); g.closePath(); g.fill();
        }
        this.box(g, x + 0.9, y + 0.9, s - 1.8, 0, 46, '#e8dcbc', '#c6b994', '#d8cba8'); // great hall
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
        this.box(g, x, y, s, 0.25, 18, '#8a7c68', '#6e6252', '#7c705e');
        this.pyramid(g, x, y, s, 0.18, 18, 10, '#5a4636', '#463628');
        const [hx, hy] = P(x + 0.6, y + 0.6);
        g.fillStyle = '#5c5048'; g.fillRect(hx - 4, hy - 46, 8, 22);
        for (let k = 0; k < 3; k++) { const ph = (this.time * 0.6 + k / 3) % 1; g.fillStyle = `rgba(120,120,120,${0.45 * (1 - ph)})`; g.beginPath(); g.arc(hx + ph * 10, hy - 50 - ph * 26, 4 + ph * 7, 0, 7); g.fill(); }
        const [dx, dy] = this.facePt(x, y, s, 0.25, 'R', 0.5);
        g.fillStyle = `rgba(255,${130 + Math.sin(this.time * 9) * 40 | 0},40,0.9)`; g.fillRect(dx - 5, dy - 13, 7, 8);
        this.stripe(g, x, y, s, 0.25, 4, color);
        break;
      }
      case 'tc': {
        this.box(g, x, y, s, 0.2, 30, '#d2c6aa', '#b5a888', '#c8bb9c');
        this.pyramid(g, x, y, s, 0.2, 30, 16, '#a2412c', '#7f2f1f');
        // Georgian church drum + cone dome
        const [cx, cy] = P(x + s / 2, y + s / 2);
        this.drum(g, cx, cy - 46, 11, 16, '#d8ccb0', '#b9ab8c');
        this.cone(g, cx, cy - 62, 11, 18, '#6b6a73', '#4f4e57');
        g.fillStyle = '#e8d070'; g.fillRect(cx - 0.75, cy - 88, 1.5, 9); g.fillRect(cx - 3, cy - 85, 6, 1.5);
        this.flag(g, ...this.corners(x, y, s, 0.35)[3], 52, color);
        break;
      }
      case 'house': {
        this.box(g, x, y, s, 0.3, 18, '#b48a56', '#93703f', '#a37c4a');
        this.pyramid(g, x, y, s, 0.22, 18, 16, '#8a4f30', '#6a3a22');
        this.stripe(g, x, y, s, 0.3, 4, color);
        break;
      }
      case 'camp': {
        this.box(g, x, y, s, 0.4, 13, '#a07a4a', '#86643a', '#94703f');
        this.pyramid(g, x, y, s, 0.32, 13, 9, color, shade(color, 0.7));
        const [lx, ly] = this.corners(x, y, s, 0.1)[1];
        g.fillStyle = '#6b4a2a'; for (let k = 0; k < 3; k++) { g.beginPath(); g.ellipse(lx - 4 + k * 4, ly - k * 2, 4, 2.5, 0, 0, 7); g.fill(); }
        break;
      }
      case 'farm': {
        const pts = [P(x + 0.1, y + 0.1), P(x + s - 0.1, y + 0.1), P(x + s - 0.1, y + s - 0.1), P(x + 0.1, y + s - 0.1)];
        g.fillStyle = '#8a6a3a'; g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); g.fill();
        g.strokeStyle = '#c8b040'; g.lineWidth = 2;
        for (let k = 1; k < 7; k++) { const a = P(x + 0.1 + k * (s - 0.2) / 7, y + 0.15), c = P(x + 0.1 + k * (s - 0.2) / 7, y + s - 0.15); g.beginPath(); g.moveTo(...a); g.lineTo(...c); g.stroke(); }
        this.flag(g, ...this.corners(x, y, s, 0.15)[3], 16, color);
        break;
      }
      case 'barracks': {
        this.box(g, x, y, s, 0.2, 24, '#ada18a', '#90846d', '#a0947c');
        this.crenels(g, x, y, s, 0.2, 24, '#9a8e77');
        this.flag(g, ...P(x + s / 2, y + s / 2), 50, color);
        this.stripe(g, x, y, s, 0.2, 5, color);
        break;
      }
      case 'stable': {
        this.box(g, x, y, s, 0.2, 18, '#9c7448', '#7f5c36', '#8d6940');
        this.pyramid(g, x, y, s, 0.12, 18, 18, '#b89a50', '#967c3c');
        this.stripe(g, x, y, s, 0.2, 4, color);
        break;
      }
      case 'tower': { // Svan tower
        this.box(g, x, y, s, 0.12, 66, '#c9bea6', '#a39880', '#b8ad94');
        const [cx, cy] = P(x + 0.5, y + 0.5);
        g.fillStyle = '#3a3530';
        g.fillRect(cx - 12, cy - 52, 3, 5); g.fillRect(cx + 8, cy - 52, 3, 5); g.fillRect(cx - 10, cy - 30, 3, 5);
        this.pyramid(g, x, y, s, 0.08, 66, 10, '#6e6458', '#544b41');
        this.flag(g, cx, cy - 76, 14, color);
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
      this.box(g, b.x, b.y, 1, 0.28, 26, '#d2c6a8', '#ab9f84', '#bfb296');
      g.fillStyle = '#c9bc9e'; const [tx, ty] = iso(b.x + 0.5, b.y + 0.5);
      g.fillRect(tx - 6, ty - 31, 4, 5); g.fillRect(tx + 2, ty - 31, 4, 5);
      g.fillStyle = color; g.fillRect(tx - 2, ty - 12, 4, 4);
    } else { // gate — stone arch with wooden doors
      for (const [dx, dy] of links) this.stoneSeg(g, cx, cy, ...iso(b.x + 0.5 + dx * 0.5, b.y + 0.5 + dy * 0.5));
      this.box(g, b.x, b.y, 1, 0.08, 34, '#d8ccae', '#b0a488', '#c4b79a');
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
  box(g, x, y, s, inset, h, top, left, right) {
    const [t, r, b, l] = this.corners(x, y, s, inset);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.moveTo(r[0] + 6, r[1] + 3); g.lineTo(b[0] + 6, b[1] + 3); g.lineTo(l[0] + 6, l[1] + 3); g.lineTo(...l); g.lineTo(...b); g.lineTo(...r); g.fill();
    g.fillStyle = left; g.beginPath(); g.moveTo(...l); g.lineTo(...b); g.lineTo(b[0], b[1] - h); g.lineTo(l[0], l[1] - h); g.closePath(); g.fill();
    g.fillStyle = right; g.beginPath(); g.moveTo(...b); g.lineTo(...r); g.lineTo(r[0], r[1] - h); g.lineTo(b[0], b[1] - h); g.closePath(); g.fill();
    g.fillStyle = top; g.beginPath(); g.moveTo(t[0], t[1] - h); g.lineTo(r[0], r[1] - h); g.lineTo(b[0], b[1] - h); g.lineTo(l[0], l[1] - h); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1; g.beginPath(); g.moveTo(b[0], b[1]); g.lineTo(b[0], b[1] - h); g.stroke();
  }
  pyramid(g, x, y, s, inset, h, rh, c1, c2) {
    const [t, r, b, l] = this.corners(x, y, s, inset);
    const [cx, cy] = iso(x + s / 2, y + s / 2);
    const ax = cx, ay = cy - h - rh - (s * 5);
    const f = (p, q, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(p[0], p[1] - h); g.lineTo(q[0], q[1] - h); g.lineTo(ax, ay); g.closePath(); g.fill(); };
    f(t, l, c1); f(t, r, c2); f(l, b, c1); f(b, r, c2);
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
  stripe(g, x, y, s, inset, w, color) {
    const [, r, b, l] = this.corners(x, y, s, inset);
    g.fillStyle = color;
    g.beginPath(); g.moveTo(l[0], l[1] - 2); g.lineTo(b[0], b[1] - 2); g.lineTo(r[0], r[1] - 2); g.lineTo(r[0], r[1] - 2 - w); g.lineTo(b[0], b[1] - 2 - w); g.lineTo(l[0], l[1] - 2 - w); g.closePath(); g.fill();
  }
  flag(g, x, y, h, color) {
    g.strokeStyle = '#4a3a2a'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - h); g.stroke();
    const wv = Math.sin(this.time * 4 + x) * 2;
    g.fillStyle = color; g.beginPath(); g.moveTo(x, y - h); g.lineTo(x + 13, y - h + 3 + wv); g.lineTo(x, y - h + 8); g.closePath(); g.fill();
  }
  drawScaffold(g, b, color) {
    const s = b.size, p = b.progress / 100;
    const [t, r, bt, l] = this.corners(b.x, b.y, s, 0.1);
    g.fillStyle = 'rgba(120,90,50,0.55)'; g.beginPath(); g.moveTo(...t); g.lineTo(...r); g.lineTo(...bt); g.lineTo(...l); g.closePath(); g.fill();
    const h = (b.type === 'tower' ? 66 : 24) * p;
    if (b.type !== 'farm' && h > 2) this.box(g, b.x, b.y, s, 0.3, h, '#c9b896', '#a38f6a', '#b5a07a');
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
    if (u.type === 'horseman') {
      // horse
      g.strokeStyle = '#4a3020'; g.lineWidth = 2.2;
      for (const [lx, ph] of [[-7, 0], [-3, 2], [5, 1], [9, 3]]) { g.beginPath(); g.moveTo(lx, -9); g.lineTo(lx + Math.sin(t * 12 + ph) * (u.moving ? 2.5 : 0), 0); g.stroke(); }
      g.fillStyle = '#7a4e2c'; g.beginPath(); g.ellipse(1, -12, 11, 5, 0, 0, 7); g.fill();
      g.beginPath(); g.moveTo(9, -14); g.lineTo(15, -22); g.lineTo(18, -20); g.lineTo(13, -11); g.closePath(); g.fill();
      g.fillStyle = '#2a1a10'; g.fillRect(-11, -14, 2, 7);
      g.fillStyle = color; g.fillRect(-4, -17, 9, 3);
      // rider
      g.fillStyle = shade(color, 0.85); g.fillRect(-2, -27, 6, 11);
      g.fillStyle = '#e0b48a'; g.beginPath(); g.arc(1, -30, 3.2, 0, 7); g.fill();
      g.fillStyle = '#888'; g.beginPath(); g.arc(1, -31, 3.4, Math.PI, 0); g.fill();
      g.strokeStyle = '#ccc'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(5, -24); g.lineTo(18, -36 + work * 3); g.stroke();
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
    // legs
    g.strokeStyle = '#3a2a1e'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(-2, -8); g.lineTo(-2 - walk * 2.5, 0); g.moveTo(2, -8); g.lineTo(2 + walk * 2.5, 0); g.stroke();
    // body
    const vill = u.type === 'villager';
    g.fillStyle = vill ? shade(color, 0.75) : color;
    g.beginPath(); g.moveTo(-4.5, -8); g.lineTo(-3.5, -18); g.lineTo(3.5, -18); g.lineTo(4.5, -8); g.closePath(); g.fill();
    if (!vill) { g.fillStyle = '#5a5a60'; g.fillRect(-3.5, -18, 7, 3); }
    // head
    g.fillStyle = '#e0b48a'; g.beginPath(); g.arc(0, -21.5, 3.3, 0, 7); g.fill();
    if (vill) { g.fillStyle = '#3d2b1f'; g.beginPath(); g.ellipse(0, -24, 3.8, 2.4, 0, 0, 7); g.fill(); } // ქუდი (papakha)
    else if (u.type === 'swordsman') { g.fillStyle = '#8a8a90'; g.beginPath(); g.arc(0, -22.5, 3.6, Math.PI, 0); g.fill(); g.fillRect(-0.5, -27, 1, 3); }
    else { g.fillStyle = shade(color, 0.6); g.beginPath(); g.arc(0, -22, 3.8, Math.PI * 0.9, Math.PI * 2.1); g.fill(); }
    // equipment
    if (u.type === 'swordsman') {
      g.fillStyle = color; g.strokeStyle = '#3a3a3a'; g.lineWidth = 1;
      g.beginPath(); g.ellipse(-5, -13, 3.2, 5, 0, 0, 7); g.fill(); g.stroke();
      g.fillStyle = '#fff'; g.fillRect(-5.5, -16, 1, 6); g.fillRect(-7, -13.5, 4, 1); // cross on shield
      g.strokeStyle = '#ddd'; g.lineWidth = 1.5; const a = -0.6 + work * 0.9;
      g.beginPath(); g.moveTo(4, -14); g.lineTo(4 + Math.cos(a) * 11, -14 + Math.sin(a) * 11); g.stroke();
    } else if (u.type === 'archer') {
      g.strokeStyle = '#6b4a2a'; g.lineWidth = 1.5; g.beginPath(); g.arc(4, -15, 7, -1.2, 1.2); g.stroke();
      g.strokeStyle = '#ddd'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(4 + Math.cos(-1.2) * 7, -15 + Math.sin(-1.2) * 7); g.lineTo(4 - (u.working ? 2 + work : 0), -15); g.lineTo(4 + Math.cos(1.2) * 7, -15 + Math.sin(1.2) * 7); g.stroke();
      g.fillStyle = '#7a5a3a'; g.fillRect(-5, -19, 2, 8);
    } else if (vill) {
      if (u.carry) {
        g.fillStyle = { f: '#c03a3a', w: '#8a5a2a', g: '#f0c830', s: '#a0a0a0' }[u.carry];
        g.beginPath(); g.ellipse(-4.5, -15, 3.5, 4, 0, 0, 7); g.fill();
      }
      if (u.working) {
        g.strokeStyle = '#6b4a2a'; g.lineWidth = 1.4; const a = -1.2 + work * 0.9;
        g.beginPath(); g.moveTo(3, -14); g.lineTo(3 + Math.cos(a) * 9, -14 + Math.sin(a) * 9); g.stroke();
        g.fillStyle = '#aaa'; g.fillRect(3 + Math.cos(a) * 9 - 1.5, -14 + Math.sin(a) * 9 - 1.5, 3, 3);
      }
    }
    g.restore();
  }

  // v0.5 units: Georgian army, wild animals and bandits. Returns true if it drew the unit.
  drawExtra(g, u, color, t, walk, work) {
    const leg = (x, ph = 0) => { g.beginPath(); g.moveTo(x, -9); g.lineTo(x + Math.sin(t * 12 + ph) * (u.moving ? 2.5 : 0), 0); g.stroke(); };
    const person = (tunic, hat) => { // generic standing soldier body
      g.strokeStyle = '#3a2a1e'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(-2, -8); g.lineTo(-2 - walk * 2.5, 0); g.moveTo(2, -8); g.lineTo(2 + walk * 2.5, 0); g.stroke();
      g.fillStyle = tunic; g.beginPath(); g.moveTo(-4.5, -8); g.lineTo(-3.5, -18); g.lineTo(3.5, -18); g.lineTo(4.5, -8); g.closePath(); g.fill();
      g.fillStyle = '#e0b48a'; g.beginPath(); g.arc(0, -21.5, 3.3, 0, 7); g.fill();
      if (hat) hat();
    };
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
      case 'aznauri': { // armoured noble cavalry with caparison
        g.strokeStyle = '#3a2418'; g.lineWidth = 2.4; leg(-7); leg(-3, 2); leg(5, 1); leg(9, 3);
        g.fillStyle = '#5a3a22'; g.beginPath(); g.ellipse(1, -12, 12, 5.5, 0, 0, 7); g.fill();
        g.beginPath(); g.moveTo(9, -14); g.lineTo(15, -23); g.lineTo(19, -21); g.lineTo(13, -11); g.closePath(); g.fill();
        g.fillStyle = color; g.beginPath(); g.moveTo(-11, -15); g.lineTo(11, -15); g.lineTo(12, -8); g.lineTo(-12, -8); g.closePath(); g.fill(); // caparison
        g.fillStyle = '#f0d070'; g.fillRect(-12, -9, 24, 1.3);
        g.fillStyle = '#a8aeb4'; g.fillRect(-2.5, -29, 7, 13);
        g.fillStyle = '#e0b48a'; g.beginPath(); g.arc(1, -32, 3.2, 0, 7); g.fill();
        g.fillStyle = '#8a9096'; g.beginPath(); g.moveTo(-2.5, -32); g.lineTo(1, -39); g.lineTo(4.5, -32); g.closePath(); g.fill(); // pointed helmet
        g.strokeStyle = '#7a5230'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(-4, -22); g.lineTo(24, -26 + work * 3); g.stroke(); // lance
        g.fillStyle = color; g.fillRect(16, -29 + work * 3, 6, 3);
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
    const key = u.type + color + (u.face || 1) + (moving ? 'm' : '') + (working ? 'w' : '') + frame + (u.carry || '');
    let s = this.spriteCache.get(key);
    if (!s) {
      const big = BIG.has(u.type), w = big ? 72 : 48, h = big ? 64 : 48, ax = w / 2, ay = h - 10;
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const g = cv.getContext('2d'); g.translate(ax, ay);
      const saved = VIEW.r; VIEW.r = 0;
      this.drawUnit(g, { type: u.type, rx: 0, ry: 0, id: 0, face: u.face || 1, moving, working, carry: u.carry, animT: frame * period / 8 }, color, false);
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
  drawBuildingFast(g, b, color, sel) {
    const s = b.size, prog = b.progress >= 100 ? 100 : Math.floor(b.progress / 10) * 10;
    const key = b.type + color + VIEW.r + '|' + prog + '|' + (b.links ? b.links.map(l => l.join('')).join(',') : '');
    let c = this.spriteCache.get(key);
    if (!c) {
      const w = s * 64 + 80, h = s * 32 + 190, [cx, cy] = iso(s / 2, s / 2);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const gg = cv.getContext('2d'); const ax = w / 2, ay = h - s * 16 - 24;
      gg.translate(ax - cx, ay - cy);
      this.drawBuilding(gg, { ...b, x: 0, y: 0, progress: prog }, color, false);
      c = { cv, ax, ay };
      if (this.spriteCache.size > 4000) this.spriteCache.clear();
      this.spriteCache.set(key, c);
    }
    const [bx, by] = iso(b.x + s / 2, b.y + s / 2);
    if (sel) this.drawBuilding(g, { ...b, type: '_sel' }, color, true);
    g.drawImage(c.cv, bx - c.ax, by - c.ay);
  }

  hpBar(g, x, y, pct, w = 20) {
    g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x - w / 2 - 1, y - 1, w + 2, 4);
    g.fillStyle = pct > 50 ? '#3fcf4f' : pct > 25 ? '#e0c030' : '#e04030';
    g.fillRect(x - w / 2, y, w * pct / 100, 2);
  }
}

export function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${((n >> 16) & 255) * k | 0},${((n >> 8) & 255) * k | 0},${(n & 255) * k | 0})`;
}
