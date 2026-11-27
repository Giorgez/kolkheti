// Full map of Georgia (all of it playable since v1.0): real terrain, region names, players' towns.
import { MINI } from './render.js';

// simplified national border (lon, lat)
const BORDER = [[40.00, 43.38], [40.55, 43.52], [41.05, 43.42], [41.60, 43.23], [42.10, 43.20], [42.60, 43.15], [43.00, 42.95], [43.50, 42.78],
  [43.85, 42.70], [44.25, 42.70], [44.65, 42.75], [45.10, 42.60], [45.40, 42.55], [45.75, 42.30], [46.10, 42.00], [46.45, 41.90],
  [46.55, 41.55], [46.70, 41.25], [46.45, 41.10], [46.20, 41.20], [45.70, 41.35], [45.30, 41.45], [45.00, 41.30], [44.80, 41.20],
  [44.25, 41.20], [43.80, 41.15], [43.45, 41.13], [43.15, 41.30], [42.85, 41.55], [42.50, 41.50], [42.00, 41.50], [41.55, 41.52],
  [41.62, 41.64], [41.77, 41.85], [41.66, 42.15], [41.56, 42.39], [41.35, 42.70], [41.00, 42.95], [40.55, 43.10], [40.25, 43.25]];
// playable area bounds (must match server/map.js)
const PLAY = { lon0: 39.9, lon1: 46.8, lat0: 41.0, lat1: 43.65 };
const REGIONS = [
  ['აფხაზეთი', 40.85, 43.08], ['სვანეთი', 42.55, 43.02], ['შიდა ქართლი', 44.05, 42.12], ['მცხეთა-მთიანეთი', 44.75, 42.42],
  ['თბილისი', 44.80, 41.72], ['ქვემო ქართლი', 44.35, 41.40], ['სამცხე-ჯავახეთი', 43.40, 41.45], ['კახეთი', 45.75, 41.80],
];

export function drawGeorgia(cv, opts = {}) {
  const g = cv.getContext('2d');
  const w = cv.width, h = cv.height;
  const lon0 = 39.8, lon1 = 46.9, lat0 = 40.95, lat1 = 43.7, kx = Math.cos(42.2 * Math.PI / 180);
  const sc = Math.min(w / ((lon1 - lon0) * kx), h / (lat1 - lat0)) * 0.96;
  const offX = (w - (lon1 - lon0) * kx * sc) / 2, offY = (h - (lat1 - lat0) * sc) / 2;
  const P = (lon, lat) => [offX + (lon - lon0) * kx * sc, offY + (lat1 - lat) * sc];
  g.clearRect(0, 0, w, h);
  // sea
  g.fillStyle = opts.sea || '#1d3d5c'; g.fillRect(0, 0, P(41.7, 0)[0], h);
  const outline = () => { g.beginPath(); BORDER.forEach(([lo, la], i) => i ? g.lineTo(...P(lo, la)) : g.moveTo(...P(lo, la))); g.closePath(); };
  // locked land
  outline();
  g.fillStyle = '#5e5a50'; g.fill();
  g.save(); outline(); g.clip();
  g.strokeStyle = 'rgba(255,255,255,0.06)'; g.lineWidth = 2;
  for (let x = -h; x < w; x += 9) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + h, h); g.stroke(); }
  // playable region with real terrain
  const [px0, py0] = P(PLAY.lon0, PLAY.lat1), [px1, py1] = P(PLAY.lon1, PLAY.lat0);
  if (opts.tiles) {
    const { tiles, W, H } = opts;
    const im = document.createElement('canvas'); im.width = W; im.height = H;
    const ig = im.getContext('2d'), d = ig.createImageData(W, H);
    for (let i = 0; i < W * H; i++) { const c = MINI[tiles[i]]; d.data[i * 4] = c[0]; d.data[i * 4 + 1] = c[1]; d.data[i * 4 + 2] = c[2]; d.data[i * 4 + 3] = tiles[i] === 0 || tiles[i] === 14 ? 0 : 255; }
    ig.putImageData(d, 0, 0);
    g.imageSmoothingEnabled = true; g.drawImage(im, px0, py0, px1 - px0, py1 - py0);
  } else { g.fillStyle = '#6f9a3c'; g.fillRect(px0, py0, px1 - px0, py1 - py0); }
  g.restore();
  outline(); g.strokeStyle = '#f1e4c3'; g.lineWidth = 2; g.stroke();
  // buildings of players
  if (opts.blds && opts.colorOf) for (let i = 0; i < opts.blds.length; i += 3) {
    const [x, y] = [px0 + opts.blds[i] / opts.W * (px1 - px0), py0 + opts.blds[i + 1] / opts.H * (py1 - py0)];
    g.fillStyle = opts.colorOf(opts.blds[i + 2]); g.fillRect(x - 1.5, y - 1.5, 3, 3);
  }
  // labels
  const fs = Math.max(10, Math.min(15, w / 60));
  g.textAlign = 'center'; g.font = `700 ${fs + 3}px "Noto Serif Georgian", serif`;
  g.shadowColor = '#000'; g.shadowBlur = 4;
  g.font = `600 ${fs - 1}px "Noto Sans Georgian", sans-serif`;
  const regs = opts.regions || [];
  const toScr = (tx, ty) => [px0 + tx / (opts.W || 880) * (px1 - px0), py0 + ty / (opts.H || 440) * (py1 - py0)];
  for (const r of regs) {
    const [x, y] = toScr(r.x, r.y), on = opts.pick === r.id;
    if (on) { g.fillStyle = 'rgba(255,215,90,0.35)'; g.beginPath(); g.arc(x, y - fs * 0.3, fs * 2.6, 0, 7); g.fill(); }
    g.fillStyle = on ? '#ffe070' : '#f4ead0'; g.font = `${on ? 700 : 600} ${on ? fs + 1 : fs - 1}px "Noto Sans Georgian", sans-serif`; g.fillText(r.ka, x, y);
  }
  g.shadowBlur = 0;
  return {
    toPlay: (cx, cy) => (cx >= px0 && cx <= px1 && cy >= py0 && cy <= py1) ? [(cx - px0) / (px1 - px0), (cy - py0) / (py1 - py0)] : null,
    nearestRegion: (cx, cy) => { let best = null, bd = 1e9; for (const r of regs) { const [x, y] = toScr(r.x, r.y), d = Math.hypot(x - cx, y - cy); if (d < bd) { bd = d; best = r.id; } } return bd < Math.max(60, w / 10) ? best : null; },
  };
}
