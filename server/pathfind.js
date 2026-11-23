// A* on the tile grid, 8 directions, no corner cutting.
// goal: rectangle [gx0..gx1]x[gy0..gy1]; reached when Chebyshev distance <= range.
import { W, H } from './map.js';

const N = W * H;
const gScore = new Float32Array(N);
const came = new Int32Array(N);
const stamp = new Uint32Array(N);
const closed = new Uint32Array(N);
let curStamp = 1;
const heapI = new Int32Array(N * 2);
const heapF = new Float32Array(N * 2);
let heapN = 0;

function push(i, f) {
  let k = heapN++;
  while (k > 0) {
    const p = (k - 1) >> 1;
    if (heapF[p] <= f) break;
    heapI[k] = heapI[p]; heapF[k] = heapF[p]; k = p;
  }
  heapI[k] = i; heapF[k] = f;
}
function pop() {
  const top = heapI[0];
  const li = heapI[--heapN], lf = heapF[heapN];
  let k = 0;
  for (;;) {
    let c = 2 * k + 1;
    if (c >= heapN) break;
    if (c + 1 < heapN && heapF[c + 1] < heapF[c]) c++;
    if (heapF[c] >= lf) break;
    heapI[k] = heapI[c]; heapF[k] = heapF[c]; k = c;
  }
  heapI[k] = li; heapF[k] = lf;
  return top;
}

const DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1];
const COST = [1, 1, 1, 1, 1.414, 1.414, 1.414, 1.414];

// walk(i) -> bool ; returns array of [x,y] tiles (excluding start) or null
export const stats = { expanded: 0 };
export function findPath(sx, sy, gx0, gy0, gx1, gy1, range, walk, maxExpand = 5000) {
  curStamp++;
  if (curStamp === 0xffffffff) { stamp.fill(0); closed.fill(0); curStamp = 1; }
  heapN = 0;
  const tcx = (gx0 + gx1) / 2, tcy = (gy0 + gy1) / 2;
  const dist = (x, y) => Math.max(Math.max(gx0 - x, 0, x - gx1), Math.max(gy0 - y, 0, y - gy1));
  const h = (x, y) => { const dx = Math.abs(x - tcx), dy = Math.abs(y - tcy); return Math.max(dx, dy) + 0.414 * Math.min(dx, dy); };
  const s = sy * W + sx;
  stamp[s] = curStamp; gScore[s] = 0; came[s] = -1;
  push(s, h(sx, sy));
  let best = s, bestH = h(sx, sy), expanded = 0, found = -1;
  while (heapN > 0) {
    const cur = pop();
    if (closed[cur] === curStamp) continue;
    closed[cur] = curStamp;
    const cx = cur % W, cy = (cur / W) | 0;
    if (dist(cx, cy) <= range) { found = cur; break; }
    const hh = h(cx, cy);
    if (hh < bestH) { bestH = hh; best = cur; }
    if (++expanded > maxExpand) break;
    for (let d = 0; d < 8; d++) {
      const nx = cx + DX[d], ny = cy + DY[d];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      if (!walk(ni)) continue;
      if (d >= 4 && (!walk(cy * W + nx) || !walk(ny * W + cx))) continue;
      const g = gScore[cur] + COST[d];
      if (stamp[ni] === curStamp && g >= gScore[ni]) continue;
      stamp[ni] = curStamp; gScore[ni] = g; came[ni] = cur;
      push(ni, g + h(nx, ny));
    }
  }
  stats.expanded = expanded;
  const end = found >= 0 ? found : best;
  if (end === s) return found >= 0 ? [] : null;
  const path = [];
  for (let c = end; c !== s && c !== -1; c = came[c]) path.push([c % W, (c / W) | 0]);
  path.reverse();
  return path;
}
