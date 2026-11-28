// კოლხეთი — full Georgia map generator (v1.1: an island in the sea, 70% of the v1.0 land area).
// Geography (border, coast, mountains, rivers, lakes, cities) is fixed and based on real
// coordinates; forests and resources are re-rolled every weekly wipe.

// S: tiles per degree compared with v1.0 (√0.7 ≈ 0.837 → 70% of the land area). Distances in tiles below are multiplied by S.
const S = 0.837;
const LON0 = 39.7, LON1 = 46.9, LAT0 = 40.9, LAT1 = 43.72; // a band of open sea all around the border
export const W = Math.round((LON1 - LON0) * 127.5 * S), H = Math.round((LAT1 - LAT0) * 166 * S);
export const MAP_VERSION = 3; // a save from another map version is reset on load (accounts are kept)

export const T = {
  SEA: 0, WATER: 1, GRASS: 2, FOREST: 3, MOUNTAIN: 4, HILL: 5,
  SWAMP: 6, SAND: 7, FORD: 8, GOLD: 9, STONE: 10, BERRY: 11, ROAD: 12, BRIDGE: 13, FISH: 14,
};
// which tiles units can walk on
export const PASSABLE = new Uint8Array(16);
for (const t of [T.GRASS, T.HILL, T.SWAMP, T.SAND, T.FORD, T.ROAD, T.BRIDGE]) PASSABLE[t] = 1;
export const SPEED = new Float32Array(16).fill(1);
// where boats can sail
export const NAV = new Uint8Array(16);
for (const t of [T.SEA, T.WATER, T.FISH, T.FORD]) NAV[t] = 1; // boats also pass the marshy fords
SPEED[T.SEA] = 1; SPEED[T.WATER] = 0.85; SPEED[T.FISH] = 1;
SPEED[T.SWAMP] = 0.6; SPEED[T.HILL] = 0.8; SPEED[T.FORD] = 0.7; SPEED[T.ROAD] = 1.35; SPEED[T.BRIDGE] = 1.25;
export const RES_OF = { [T.FOREST]: 'w', [T.GOLD]: 'g', [T.STONE]: 's', [T.BERRY]: 'f', [T.FISH]: 'f' };
const RES_AMOUNT = { [T.FOREST]: 100, [T.GOLD]: 600, [T.STONE]: 500, [T.BERRY]: 150, [T.FISH]: 250 };

export function toTile(lat, lon) {
  return [(lon - LON0) / (LON1 - LON0) * W, (LAT1 - lat) / (LAT1 - LAT0) * H];
}

export const CITIES = [
  // west
  ['ფოთი', 'Poti', 42.146, 41.672], ['ბათუმი', 'Batumi', 41.645, 41.640], ['ქუთაისი', 'Kutaisi', 42.27, 42.70],
  ['ზუგდიდი', 'Zugdidi', 42.508, 41.871], ['სენაკი', 'Senaki', 42.27, 42.07], ['სამტრედია', 'Samtredia', 42.16, 42.34],
  ['ზესტაფონი', 'Zestaponi', 42.11, 43.04], ['ოზურგეთი', 'Ozurgeti', 41.92, 42.00], ['ქობულეთი', 'Kobuleti', 41.82, 41.80],
  ['მარტვილი', 'Martvili', 42.41, 42.38], ['ხობი', 'Khobi', 42.32, 41.90], ['ლანჩხუთი', 'Lanchkhuti', 42.09, 42.03],
  ['წყალტუბო', 'Tskaltubo', 42.33, 42.60], ['ჭიათურა', 'Chiatura', 42.29, 43.28], ['ტყიბული', 'Tkibuli', 42.35, 42.99],
  ['ამბროლაური', 'Ambrolauri', 42.52, 43.15], ['ონი', 'Oni', 42.58, 43.44], ['ვანი', 'Vani', 42.08, 42.52],
  ['გელათი', 'Gelati', 42.295, 42.77], ['ნოქალაქევი', 'Nokalakevi', 42.36, 42.20], ['ანაკლია', 'Anaklia', 42.39, 41.60],
  ['აბაშა', 'Abasha', 42.20, 42.20], ['ჯვარი', 'Jvari', 42.72, 42.05], ['ხულო', 'Khulo', 41.64, 42.31],
  ['ცაგერი', 'Tsageri', 42.65, 42.77], ['ჩოხატაური', 'Chokhatauri', 41.98, 42.32], ['ხონი', 'Khoni', 42.32, 42.42],
  ['საჩხერე', 'Sachkhere', 42.34, 43.41], ['ბაღდათი', 'Baghdati', 42.07, 42.82], ['მესტია', 'Mestia', 43.045, 42.73],
  ['ლენტეხი', 'Lentekhi', 42.79, 42.72],
  // Abkhazia
  ['სოხუმი', 'Sukhumi', 43.00, 41.02], ['გაგრა', 'Gagra', 43.33, 40.27], ['ბიჭვინთა', 'Pitsunda', 43.21, 40.42],
  ['ახალი ათონი', 'New Athos', 43.09, 40.81], ['ოჩამჩირე', 'Ochamchire', 42.71, 41.47], ['გალი', 'Gali', 42.63, 41.73],
  ['ტყვარჩელი', 'Tkvarcheli', 42.85, 41.68], ['ბედია', 'Bedia', 42.76, 41.58],
  // Samtskhe-Javakheti
  ['ახალციხე', 'Akhaltsikhe', 41.64, 42.98], ['ბორჯომი', 'Borjomi', 41.84, 43.39], ['ვარძია', 'Vardzia', 41.38, 43.28],
  ['ახალქალაქი', 'Akhalkalaki', 41.41, 43.48], ['ნინოწმინდა', 'Ninotsminda', 41.26, 43.59], ['ასპინძა', 'Aspindza', 41.57, 43.25],
  ['ადიგენი', 'Adigeni', 41.68, 42.70],
  // Kartli, Tbilisi
  ['თბილისი', 'Tbilisi', 41.715, 44.80], ['მცხეთა', 'Mtskheta', 41.845, 44.72], ['გორი', 'Gori', 41.98, 44.11],
  ['უფლისციხე', 'Uplistsikhe', 41.97, 44.21], ['ხაშური', 'Khashuri', 41.99, 43.60], ['ქარელი', 'Kareli', 42.02, 43.90],
  ['კასპი', 'Kaspi', 41.93, 44.42], ['ცხინვალი', 'Tskhinvali', 42.23, 43.97], ['რუსთავი', 'Rustavi', 41.55, 45.00],
  ['მარნეული', 'Marneuli', 41.48, 44.81], ['ბოლნისი', 'Bolnisi', 41.45, 44.54], ['დმანისი', 'Dmanisi', 41.33, 44.20],
  ['თეთრიწყარო', 'Tetritskaro', 41.54, 44.46], ['წალკა', 'Tsalka', 41.59, 44.09], ['გარდაბანი', 'Gardabani', 41.46, 45.09],
  // Mtskheta-Mtianeti
  ['ანანური', 'Ananuri', 42.16, 44.70], ['დუშეთი', 'Dusheti', 42.09, 44.70], ['ფასანაური', 'Pasanauri', 42.35, 44.69],
  ['სტეფანწმინდა', 'Stepantsminda', 42.66, 44.64], ['შატილი', 'Shatili', 42.66, 45.16],
  // Kakheti
  ['თელავი', 'Telavi', 41.92, 45.47], ['სიღნაღი', 'Signagi', 41.62, 45.92], ['გურჯაანი', 'Gurjaani', 41.74, 45.80],
  ['ყვარელი', 'Kvareli', 41.95, 45.81], ['ლაგოდეხი', 'Lagodekhi', 41.82, 46.27], ['საგარეჯო', 'Sagarejo', 41.73, 45.33],
  ['ახმეტა', 'Akhmeta', 42.03, 45.21], ['დედოფლისწყარო', 'Dedoplistskaro', 41.46, 46.10], ['დავითგარეჯა', 'David Gareja', 41.45, 45.38],
  ['ომალო', 'Omalo', 42.37, 45.63], ['ალავერდი', 'Alaverdi', 42.03, 45.38],
].map(([ka, en, lat, lon]) => {
  const [x, y] = toTile(lat, lon);
  return { ka, en, x: Math.round(x), y: Math.round(y) };
});

// regions players can choose to start in (center lat/lon)
export const REGIONS = [
  ['samegrelo', 'სამეგრელო', 42.42, 42.05], ['guria', 'გურია', 41.95, 42.10], ['adjara', 'აჭარა', 41.66, 41.95],
  ['imereti', 'იმერეთი', 42.20, 42.85], ['racha', 'რაჭა-ლეჩხუმი', 42.58, 43.10], ['svaneti', 'სვანეთი', 42.98, 42.55],
  ['abkhazia', 'აფხაზეთი', 42.98, 41.15], ['samtskhe', 'სამცხე-ჯავახეთი', 41.55, 43.25], ['shida', 'შიდა ქართლი', 42.05, 43.95],
  ['kvemo', 'ქვემო ქართლი', 41.45, 44.55], ['mtianeti', 'მცხეთა-მთიანეთი', 42.25, 44.75], ['tbilisi', 'თბილისი', 41.72, 44.85],
  ['kakheti', 'კახეთი', 41.85, 45.65],
].map(([id, ka, lat, lon]) => { const [x, y] = toTile(lat, lon); return { id, ka, x: Math.round(x), y: Math.round(y) }; });

// simplified national border (lon, lat), clockwise from the Psou
const BORDER = [[40.00, 43.38], [40.55, 43.52], [41.05, 43.45], [41.60, 43.32], [42.10, 43.28], [42.60, 43.22], [43.00, 43.02], [43.50, 42.86],
  [43.85, 42.77], [44.25, 42.75], [44.65, 42.80], [45.10, 42.72], [45.40, 42.62], [45.80, 42.42], [46.10, 42.05], [46.45, 41.90],
  [46.55, 41.55], [46.70, 41.25], [46.45, 41.10], [46.20, 41.20], [45.70, 41.35], [45.30, 41.45], [45.00, 41.30], [44.80, 41.20],
  [44.25, 41.20], [43.80, 41.15], [43.45, 41.13], [43.15, 41.30], [42.85, 41.55], [42.50, 41.50], [42.00, 41.50], [41.55, 41.52],
  [41.62, 41.64], [41.77, 41.85], [41.66, 42.15], [41.56, 42.39], [41.35, 42.70], [41.00, 42.95], [40.55, 43.10], [40.25, 43.25]]
  .map(([lon, lat]) => toTile(lat, lon));
const NORTH = BORDER.slice(0, 16);   // Greater Caucasus side
const SOUTH = BORDER.slice(17, 31);  // Turkey / Armenia / Azerbaijan side
const COASTL = BORDER.slice(31).concat([BORDER[0]]);

const RIVERS = [
  [[42.62, 43.55], [42.58, 43.44], [42.52, 43.15], [42.45, 42.98], [42.36, 42.80], [42.27, 42.70],
    [42.20, 42.55], [42.16, 42.33], [42.18, 42.10], [42.14, 41.90], [42.15, 41.66]], // რიონი
  [[43.05, 42.85], [42.95, 42.30], [42.80, 42.15], [42.72, 42.05], [42.55, 41.98], [42.48, 41.90], [42.42, 41.70], [42.39, 41.56]], // ენგური
  [[42.85, 42.75], [42.65, 42.77], [42.52, 42.60], [42.38, 42.50], [42.22, 42.40], [42.17, 42.36]], // ცხენისწყალი
  [[42.35, 43.40], [42.29, 43.28], [42.15, 43.10], [42.11, 43.04], [42.13, 42.85], [42.19, 42.62]], // ყვირილა
  [[42.55, 42.40], [42.42, 42.25], [42.30, 42.20], [42.18, 42.12]], // ტეხური
  [[41.88, 42.45], [41.92, 42.20], [41.98, 41.95], [42.01, 41.75]], // სუფსა
  [[41.62, 42.35], [41.62, 42.05], [41.58, 41.80], [41.56, 41.60]], // აჭარისწყალი / ჭოროხი
  [[42.55, 42.05], [42.40, 41.95], [42.30, 41.85], [42.25, 41.64]], // ხობისწყალი
  [[41.18, 42.80], [41.40, 42.95], [41.38, 43.28], [41.57, 43.25], [41.64, 42.98], [41.75, 43.15], [41.84, 43.39], [41.99, 43.62],
    [41.98, 44.11], [41.93, 44.42], [41.84, 44.72], [41.715, 44.80], [41.55, 45.00], [41.40, 45.25], [41.28, 45.45]], // მტკვარი
  [[42.45, 44.75], [42.35, 44.69], [42.16, 44.70], [42.03, 44.68], [41.85, 44.72]], // არაგვი
  [[42.32, 45.05], [42.20, 45.25], [42.03, 45.38], [41.92, 45.50], [41.85, 45.75], [41.75, 46.05], [41.55, 46.40], [41.25, 46.62]], // ალაზანი
  [[42.25, 44.95], [41.98, 45.10], [41.73, 45.30], [41.50, 45.70], [41.30, 46.20]], // იორი
  [[42.45, 44.00], [42.23, 43.97], [41.98, 44.10]], // დიდი ლიახვი
  [[41.50, 43.95], [41.45, 44.30], [41.38, 44.60], [41.33, 45.00]], // ხრამი
  [[43.10, 41.95], [42.95, 41.50], [42.83, 41.15]], // კოდორი
  [[43.32, 40.80], [43.22, 40.45], [43.20, 40.30]], // ბზიფი
].map(r => r.map(([lat, lon]) => toTile(lat, lon)));
const LAKES = [[42.115, 41.74, 6.5, 5], [41.45, 43.80, 6, 4], [41.65, 43.63, 4, 3], [41.44, 45.17, 4, 3], [42.03, 44.68, 4, 3], [41.77, 44.82, 3, 2], [43.47, 40.53, 3, 2]]
  .map(([lat, lon, rx, ry]) => { const [x, y] = toTile(lat, lon); return [x, y, Math.max(2.5, rx * S), Math.max(2, ry * S)]; });
// high mountain valleys that keep the northern towns reachable (Kazbegi road, Khevsureti, Abano pass to Tusheti, upper Svaneti, Racha)
const VALLEYS = [
  [[42.35, 44.69], [42.47, 44.48], [42.55, 44.52], [42.66, 44.64]],
  [[42.35, 44.75], [42.45, 44.95], [42.55, 45.05], [42.66, 45.16]],
  [[42.03, 45.21], [42.20, 45.35], [42.30, 45.45], [42.37, 45.63]],
  [[42.79, 42.72], [42.95, 42.60], [43.045, 42.73]],
  [[42.52, 43.15], [42.58, 43.44], [42.62, 43.55]],
].map(r => r.map(([lat, lon]) => toTile(lat, lon)));
const LIKHI = [[42.35, 43.55], [42.10, 43.52], [41.90, 43.45]].map(([lat, lon]) => toTile(lat, lon)); // splits east and west; Rikoti pass in the middle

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

function inside(poly, x, y) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
// distance field from polylines, only filled within `reach` tiles (fast: per-segment bounding boxes)
function distField(lines, reach, wobble) {
  const d = new Float32Array(W * H).fill(999);
  for (const r of lines) for (let i = 0; i < r.length - 1; i++) {
    const [ax, ay] = r[i], [bx, by] = r[i + 1];
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - reach)), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx) + reach));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - reach)), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by) + reach));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const k = y * W + x, mx = wobble ? x + wobble[k * 2] : x, my = wobble ? y + wobble[k * 2 + 1] : y;
      const sd = segDist(mx, my, ax, ay, bx, by);
      if (sd < d[k]) d[k] = sd;
    }
  }
  return d;
}

export function generateMap(weekSeed) {
  const geo = makeNoise(777);
  const wk = makeNoise(weekSeed);
  const rnd = mulberry32(weekSeed * 7 + 3);
  const tiles = new Uint8Array(W * H);
  const res = new Uint16Array(W * H);

  // which tiles are Georgia, which are sea
  const land = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inside(BORDER, x + 0.5, y + 0.5)) land[y * W + x] = 1;
  const wob = new Float32Array(W * H * 2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = (y * W + x) * 2; wob[k] = (geo(x * 0.08 / S, y * 0.08 / S, 2) - 0.5) * 3 * S; wob[k + 1] = (geo(x * 0.08 / S + 50, y * 0.08 / S, 2) - 0.5) * 3 * S; }
  const riverD = distField(RIVERS, 8, wob);
  const northD = distField([NORTH], 80 * S, null), southD = distField([SOUTH], 50 * S, null), coastD = distField([COASTL], 70 * S, null), likhiD = distField([LIKHI], 10 * S, null);
  const valleyD = distField(VALLEYS, 8, wob);
  const [, rikotiY] = toTile(42.02, 43.5);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const lat = LAT1 - y / H * (LAT1 - LAT0), lon = LON0 + x / W * (LON1 - LON0);
    if (!land[i]) { tiles[i] = T.SEA; continue; } // Georgia is an island: sea all around
    let lake = false;
    for (const [lx, ly, rx, ry] of LAKES) if (((x - lx) / rx) ** 2 + ((y - ly) / ry) ** 2 < 1 + (geo(x * 0.3 / S, y * 0.3 / S) - 0.5) * 0.4) { lake = true; break; }
    if (lake) { tiles[i] = T.WATER; continue; }

    // elevation: Greater Caucasus in the north, Lesser Caucasus / Javakheti in the south, Likhi ridge in the middle
    const nd = northD[i], sd = southD[i];
    const eN = (44 * S - nd) / (20 * S); // the Greater Caucasus wall: ~24 tiles of peaks, then foothills
    const southK = lon < 41.9 ? 0.6 : lon < 43.0 ? 1.15 : lon < 44.3 ? 0.95 : 0.25; // Ajara/Meskheti high, Javakheti plateau, Kvemo Kartli/Kakheti low
    const eS = (40 * S - sd) / (22 * S) * southK;
    const eL = Math.abs(y - rikotiY) < 5 * S ? 0 : (6 * S - likhiD[i]) / (4 * S);
    let elev = Math.max(eN, eS, eL) + (geo(x * 0.07 / S, y * 0.07 / S, 4) - 0.5) * 0.9;
    const rd = riverD[i];
    if (rd < 7 * S) elev -= (7 * S - rd) * 0.22 / S; // river valleys cut through mountains
    if (valleyD[i] < 7 * S) elev -= (7 * S - valleyD[i]) * 0.26 / S;
    if (rd < 1.0) { tiles[i] = T.WATER; continue; }
    if (coastD[i] < 2.2 && lon < 42.0) { tiles[i] = T.SAND; continue; }
    if (elev > 1.0) { tiles[i] = T.MOUNTAIN; continue; }
    const f = wk(x * 0.09 / S, y * 0.09 / S, 4);
    const steppe = lon > 44.9 && lat < 41.62; // Gareji / Shiraki semi-desert
    if (elev > 0.45) {
      const plateau = lon > 43.2 && lon < 44.3 && lat < 41.7; // Javakheti: open highland
      tiles[i] = !plateau && f > 0.47 ? T.FOREST : T.HILL;
    } else if (steppe) {
      tiles[i] = geo(x * 0.1 / S + 7, y * 0.1 / S, 3) > 0.62 ? T.SAND : f > 0.78 ? T.FOREST : T.GRASS;
    } else {
      const lowland = coastD[i] < (55 + (geo(x * 0.05 / S + 3, y * 0.05 / S, 2) - 0.5) * 30) * S && lat > 41.95 && lat < 42.55; // Kolkheti lowland
      const sw = geo(x * 0.12 / S + 99, y * 0.12 / S, 3);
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
        if (acc >= 20) { acc = 0; fords.push([ax + (bx - ax) * t / len, ay + (by - ay) * t / len]); }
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
  cluster(T.GOLD, 220, 6, true);
  cluster(T.STONE, 220, 6, true);
  cluster(T.BERRY, 480, 6, false);
  // historic bonuses: Vani (gold of Colchis), Chiatura (manganese → gold), Tkibuli (stone)
  for (const [name, type] of [['Vani', T.GOLD], ['Chiatura', T.GOLD], ['Tkibuli', T.STONE], ['Gelati', T.STONE], ['Dmanisi', T.GOLD], ['Uplistsikhe', T.STONE], ['Mestia', T.STONE], ['Vardzia', T.STONE]]) {
    const c = CITIES.find(c => c.en === name);
    placeCluster(tiles, c.x + 4, c.y + 3, type, 10, rnd);
  }

  // fish: shoals in the sea a few tiles off the coast, and a few in lakes
  const nearLand = (x, y, r) => { for (let k = 0; k < 16; k++) { const a = k / 16 * 6.283, xx = Math.round(x + Math.cos(a) * r), yy = Math.round(y + Math.sin(a) * r); if (xx >= 0 && yy >= 0 && xx < W && yy < H && tiles[yy * W + xx] !== T.SEA) return true; } return false; };
  let shoals = 0;
  for (let tries = 0; tries < 20000 && shoals < 170; tries++) {
    const x = 3 + Math.floor(rnd() * (W - 6)), y = 3 + Math.floor(rnd() * (H - 6));
    if (tiles[y * W + x] !== T.SEA || nearLand(x, y, 2) || !nearLand(x, y, 9)) continue;
    let cx = x, cy = y;
    for (let k = 0; k < 4; k++) { if (tiles[cy * W + cx] === T.SEA && !nearLand(cx, cy, 1.5)) tiles[cy * W + cx] = T.FISH; cx += Math.floor(rnd() * 3) - 1; cy += Math.floor(rnd() * 3) - 1; }
    shoals++;
  }
  for (const [lx, ly] of LAKES) { const x = Math.round(lx), y = Math.round(ly); if (tiles[y * W + x] === T.WATER) tiles[y * W + x] = T.FISH; }
  for (let i = 0; i < W * H; i++) if (RES_AMOUNT[tiles[i]]) res[i] = RES_AMOUNT[tiles[i]];
  return { tiles, res };
}

export function placeCluster(tiles, x, y, type, size, rnd) {
  let cx = x, cy = y;
  for (let s = 0; s < size; s++) {
    if (cx >= 1 && cy >= 1 && cx < W - 1 && cy < H - 1) {
      const t = tiles[cy * W + cx];
      if (t === T.GRASS || t === T.HILL || (t === T.SAND && type !== T.FOREST)) tiles[cy * W + cx] = type;
    }
    cx += Math.floor(rnd() * 3) - 1; cy += Math.floor(rnd() * 3) - 1;
  }
}
export { RES_AMOUNT };
