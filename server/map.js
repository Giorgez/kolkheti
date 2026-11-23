// კოლხეთი — West Georgia map generator.
// Geography (coast, rivers, mountains, cities) is fixed and based on real
// coordinates; forests and resources are re-rolled every weekly wipe.

export const W = 320, H = 280;
const LON0 = 41.45, LON1 = 43.75, LAT0 = 41.45, LAT1 = 42.95;

export const T = {
  SEA: 0, WATER: 1, GRASS: 2, FOREST: 3, MOUNTAIN: 4, HILL: 5,
  SWAMP: 6, SAND: 7, FORD: 8, GOLD: 9, STONE: 10, BERRY: 11,
};
// which tiles units can walk on
export const PASSABLE = new Uint8Array(16);
for (const t of [T.GRASS, T.HILL, T.SWAMP, T.SAND, T.FORD]) PASSABLE[t] = 1;
export const SPEED = new Float32Array(16).fill(1);
SPEED[T.SWAMP] = 0.6; SPEED[T.HILL] = 0.8; SPEED[T.FORD] = 0.7;
export const RES_OF = { [T.FOREST]: 'w', [T.GOLD]: 'g', [T.STONE]: 's', [T.BERRY]: 'f' };
const RES_AMOUNT = { [T.FOREST]: 100, [T.GOLD]: 600, [T.STONE]: 500, [T.BERRY]: 150 };

export function toTile(lat, lon) {
  return [(lon - LON0) / (LON1 - LON0) * W, (LAT1 - lat) / (LAT1 - LAT0) * H];
}

export const CITIES = [
  ['ფოთი', 'Poti', 42.146, 41.672], ['ბათუმი', 'Batumi', 41.645, 41.640],
  ['ქუთაისი', 'Kutaisi', 42.27, 42.70], ['ზუგდიდი', 'Zugdidi', 42.508, 41.871],
  ['სენაკი', 'Senaki', 42.27, 42.07], ['სამტრედია', 'Samtredia', 42.16, 42.34],
  ['ზესტაფონი', 'Zestaponi', 42.11, 43.04], ['ოზურგეთი', 'Ozurgeti', 41.92, 42.00],
  ['ქობულეთი', 'Kobuleti', 41.82, 41.80], ['მარტვილი', 'Martvili', 42.41, 42.38],
  ['ხობი', 'Khobi', 42.32, 41.90], ['ლანჩხუთი', 'Lanchkhuti', 42.09, 42.03],
  ['წყალტუბო', 'Tskaltubo', 42.33, 42.60], ['ჭიათურა', 'Chiatura', 42.29, 43.28],
  ['ტყიბული', 'Tkibuli', 42.35, 42.99], ['ამბროლაური', 'Ambrolauri', 42.52, 43.15],
  ['ონი', 'Oni', 42.58, 43.44], ['ვანი', 'Vani', 42.08, 42.52],
  ['გელათი', 'Gelati', 42.295, 42.77], ['ნოქალაქევი', 'Nokalakevi', 42.36, 42.20],
  ['ანაკლია', 'Anaklia', 42.39, 41.60], ['აბაშა', 'Abasha', 42.20, 42.20],
  ['ჯვარი', 'Jvari', 42.72, 42.05], ['ხულო', 'Khulo', 41.64, 42.31],
  ['ცაგერი', 'Tsageri', 42.65, 42.77], ['ჩოხატაური', 'Chokhatauri', 41.98, 42.32],
  ['ხონი', 'Khoni', 42.32, 42.42], ['საჩხერე', 'Sachkhere', 42.34, 43.41],
  ['ბაღდათი', 'Baghdati', 42.07, 42.82],
].map(([ka, en, lat, lon]) => {
  const [x, y] = toTile(lat, lon);
  return { ka, en, x: Math.round(x), y: Math.round(y) };
});

const COAST = [[42.95, 41.50], [42.60, 41.52], [42.39, 41.56], [42.25, 41.62], [42.15, 41.66],
  [42.00, 41.74], [41.85, 41.77], [41.72, 41.73], [41.64, 41.61], [41.55, 41.56], [41.45, 41.52]];

const RIVERS = [
  [[42.62, 43.55], [42.58, 43.44], [42.52, 43.15], [42.45, 42.98], [42.36, 42.80], [42.27, 42.70],
    [42.20, 42.55], [42.16, 42.33], [42.18, 42.10], [42.14, 41.90], [42.15, 41.66]], // რიონი
  [[42.95, 42.30], [42.80, 42.15], [42.72, 42.05], [42.55, 41.98], [42.48, 41.90], [42.42, 41.70], [42.39, 41.56]], // ენგური
  [[42.78, 42.70], [42.65, 42.77], [42.52, 42.60], [42.38, 42.50], [42.22, 42.40], [42.17, 42.36]], // ცხენისწყალი
  [[42.35, 43.40], [42.29, 43.28], [42.15, 43.10], [42.11, 43.04], [42.13, 42.85], [42.19, 42.62]], // ყვირილა
  [[42.55, 42.40], [42.42, 42.25], [42.30, 42.20], [42.18, 42.12]], // ტეხური
  [[41.88, 42.45], [41.92, 42.20], [41.98, 41.95], [42.01, 41.75]], // სუფსა
  [[41.62, 42.35], [41.62, 42.05], [41.58, 41.80], [41.60, 41.60]], // აჭარისწყალი / ჭოროხი
  [[42.55, 42.05], [42.40, 41.95], [42.30, 41.85], [42.25, 41.64]], // ხობისწყალი
].map(r => r.map(([lat, lon]) => toTile(lat, lon)));

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export { mulberry32 };

function makeNoise(seed) {
  const r = mulberry32(seed);
  const p = new Float32Array(65536);
  for (let i = 0; i < p.length; i++) p[i] = r();
  const g = (a, b) => p[((a & 255) << 8) | (b & 255)];
  const s = t => t * t * (3 - 2 * t);
  const v = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), u = s(x - xi), w = s(y - yi);
    const a = g(xi, yi) + (g(xi + 1, yi) - g(xi, yi)) * u;
    const b = g(xi, yi + 1) + (g(xi + 1, yi + 1) - g(xi, yi + 1)) * u;
    return a + (b - a) * w;
  };
  return (x, y, oct = 4) => {
    let a = 0, amp = 1, f = 1, n = 0;
    for (let o = 0; o < oct; o++) { a += v(x * f, y * f) * amp; n += amp; amp *= 0.5; f *= 2; }
    return a / n;
  };
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  const x = ax + t * dx - px, y = ay + t * dy - py;
  return Math.sqrt(x * x + y * y);
}

export function generateMap(weekSeed) {
  const geo = makeNoise(777);
  const wk = makeNoise(weekSeed);
  const rnd = mulberry32(weekSeed * 7 + 3);
  const tiles = new Uint8Array(W * H);
  const res = new Uint16Array(W * H);

  // coast x per row
  const coastX = new Float32Array(H);
  for (let y = 0; y < H; y++) {
    const lat = LAT1 - y / H * (LAT1 - LAT0);
    let lon = COAST[COAST.length - 1][1];
    for (let i = 0; i < COAST.length - 1; i++) {
      const [la, lo] = COAST[i], [lb, lob] = COAST[i + 1];
      if (lat <= la && lat >= lb) { lon = lo + (lob - lo) * (la - lat) / (la - lb); break; }
    }
    coastX[y] = (lon - LON0) / (LON1 - LON0) * W;
  }
  const [lakeX, lakeY] = toTile(42.115, 41.74);

  // river distance field (with slight meander)
  const riverD = new Float32Array(W * H).fill(99);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const mx = x + (geo(x * 0.08, y * 0.08, 2) - 0.5) * 3, my = y + (geo(x * 0.08 + 50, y * 0.08, 2) - 0.5) * 3;
    let d = 99;
    for (const r of RIVERS) for (let i = 0; i < r.length - 1; i++) {
      const sd = segDist(mx, my, r[i][0], r[i][1], r[i + 1][0], r[i + 1][1]);
      if (sd < d) d = sd;
    }
    riverD[y * W + x] = d;
  }

  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const lat = LAT1 - y / H * (LAT1 - LAT0), lon = LON0 + x / W * (LON1 - LON0);
    const cx = coastX[y] + (geo(x * 0.1, y * 0.1, 3) - 0.5) * 3;
    if (x < cx) { tiles[i] = T.SEA; continue; }
    const lk = ((x - lakeX) / 6.5) ** 2 + ((y - lakeY) / 5) ** 2;
    if (lk < 1 + (geo(x * 0.3, y * 0.3) - 0.5) * 0.4) { tiles[i] = T.WATER; continue; }

    const eN = (lat - (lon > 42.8 ? 42.60 : 42.72)) / 0.15;
    let eE = (lon - 43.52) / 0.12;
    if (lat > 41.96 && lat < 42.07) eE -= 1.5; // რიკოთის უღელტეხილი
    const eS = (41.80 - lat) / 0.18 * (lon > 41.95 ? 1 : 0.3);
    let elev = Math.max(eN, eE, eS) + (geo(x * 0.07, y * 0.07, 4) - 0.5) * 0.9;
    const rd = riverD[i];
    if (rd < 7) elev -= (7 - rd) * 0.22; // river valleys cut through mountains

    if (rd < 1.0) { tiles[i] = T.WATER; continue; }
    if (x < cx + 2.2) { tiles[i] = T.SAND; continue; }
    if (elev > 1.0) { tiles[i] = T.MOUNTAIN; continue; }
    const f = wk(x * 0.09, y * 0.09, 4);
    if (elev > 0.45) {
      tiles[i] = f > 0.47 ? T.FOREST : T.HILL;
    } else {
      const lowland = x < cx + 30 && lat > 41.95 && lat < 42.45;
      const sw = geo(x * 0.12 + 99, y * 0.12, 3);
      if (lowland && sw > 0.5 && f < 0.6) tiles[i] = T.SWAMP;
      else tiles[i] = f > 0.6 ? T.FOREST : T.GRASS;
    }
  }

  // fords across rivers: at cities near rivers and every ~22 tiles along each river
  const fords = [];
  for (const r of RIVERS) {
    let acc = 10;
    for (let i = 0; i < r.length - 1; i++) {
      const [ax, ay] = r[i], [bx, by] = r[i + 1];
      const len = Math.hypot(bx - ax, by - ay);
      for (let t = 0; t < len; t += 1) {
        acc += 1;
        if (acc >= 22) { acc = 0; fords.push([ax + (bx - ax) * t / len, ay + (by - ay) * t / len]); }
      }
    }
  }
  for (const c of CITIES) fords.push([c.x, c.y]);
  for (const [fx, fy] of fords) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = Math.round(fx + dx), y = Math.round(fy + dy);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      if (dx * dx + dy * dy > 6.5) continue;
      const i = y * W + x;
      if (tiles[i] === T.WATER && riverD[i] < 1.2) tiles[i] = T.FORD;
    }
  }

  // clear city areas (historic sites stay open ground)
  for (const c of CITIES) {
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const x = c.x + dx, y = c.y + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const i = y * W + x;
      if (tiles[i] === T.FOREST || tiles[i] === T.SWAMP || tiles[i] === T.MOUNTAIN) tiles[i] = T.GRASS;
    }
  }

  // resource clusters
  const cluster = (type, n, size, preferHill) => {
    for (let k = 0; k < n; k++) {
      for (let tries = 0; tries < 30; tries++) {
        const x = 2 + Math.floor(rnd() * (W - 4)), y = 2 + Math.floor(rnd() * (H - 4));
        const t0 = tiles[y * W + x];
        if (t0 !== T.GRASS && t0 !== T.HILL) continue;
        if (preferHill && t0 !== T.HILL && rnd() < 0.5) continue;
        placeCluster(tiles, x, y, type, size, rnd);
        break;
      }
    }
  };
  cluster(T.GOLD, 70, 6, true);
  cluster(T.STONE, 70, 6, true);
  cluster(T.BERRY, 160, 6, false);
  // historic bonuses: Vani (gold of Colchis), Chiatura (manganese → gold), Tkibuli (stone)
  for (const [name, type] of [['Vani', T.GOLD], ['Chiatura', T.GOLD], ['Tkibuli', T.STONE], ['Gelati', T.STONE]]) {
    const c = CITIES.find(c => c.en === name);
    placeCluster(tiles, c.x + 4, c.y + 3, type, 10, rnd);
  }

  for (let i = 0; i < W * H; i++) if (RES_AMOUNT[tiles[i]]) res[i] = RES_AMOUNT[tiles[i]];
  return { tiles, res };
}

export function placeCluster(tiles, x, y, type, size, rnd) {
  let cx = x, cy = y;
  for (let s = 0; s < size; s++) {
    if (cx >= 1 && cy >= 1 && cx < W - 1 && cy < H - 1) {
      const t = tiles[cy * W + cx];
      if (t === T.GRASS || t === T.HILL || t === T.SAND) tiles[cy * W + cx] = type;
    }
    cx += Math.floor(rnd() * 3) - 1; cy += Math.floor(rnd() * 3) - 1;
  }
}
export { RES_AMOUNT };
