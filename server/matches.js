// Custom games (მატჩები): private 2–6 player matches. Each running match is its own Game world inside this server,
// with its own tick, fog and chat. Nothing is saved; a room is deleted after its results are seen.
import crypto from 'crypto';
import { Game } from './game.js';
import { COLORS, RULES, BUILDINGS } from './defs.js';
import { REGIONS, W, H, T } from './map.js';

export const MODES = ['conquest', 'hill', 'score', 'boss'];
export const PRESETS = {
  res: { low: { f: 100, w: 150, g: 50, s: 100 }, normal: { ...RULES.startRes }, high: { f: 600, w: 750, g: 300, s: 450 }, vhigh: { f: 2000, w: 2000, g: 2000, s: 2000 } },
  gather: [1, 2, 3], units: [50, 100, 200], blds: [50, 150, 300], time: [20, 30, 45],
};
const HILL_R = 6, HILL_NEED = 240; // king of the hill: hold it alone for 4 minutes in total
const clean = (s, n) => String(s || '').replace(/[<>&"'`\\|]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);

export class Matches {
  constructor({ max = 20, send }) { this.max = max; this.send = send; this.rooms = new Map(); this.nextId = 1; }
  running() { return [...this.rooms.values()].filter(r => r.state === 'run').length; }
  roomOf(acc) { const r = acc.matchId ? this.rooms.get(acc.matchId) : null; return r && r.players.some(x => x.acc === acc) ? r : null; } // (after a restart an old id must not point at someone else's room)
  // ---------- lobby ----------
  settings(s = {}, old = {}) {
    const pick = (v, list, d) => list.includes(v) ? v : d;
    return {
      name: clean(s.name ?? old.name, 30), mode: pick(s.mode ?? old.mode, MODES, 'conquest'),
      region: s.region === 'all' || REGIONS.some(r => r.id === s.region) ? s.region : old.region || 'imereti',
      res: pick(s.res ?? old.res, Object.keys(PRESETS.res), 'normal'), gather: pick(+(s.gather ?? old.gather), PRESETS.gather, 1),
      units: pick(+(s.units ?? old.units), PRESETS.units, 200), blds: pick(+(s.blds ?? old.blds), PRESETS.blds, 300),
      time: pick(+(s.time ?? old.time), PRESETS.time, 30), slots: Math.max(2, Math.min(6, +(s.slots ?? old.slots) || 4)),
      teams: !!(s.teams ?? old.teams), pass: clean(s.pass ?? old.pass, 20),
    };
  }
  list() { // what the room list shows (no passwords)
    return [...this.rooms.values()].filter(r => r.state !== 'over').map(r => ({ id: r.id, code: r.code, name: r.set.name || r.host.name, host: r.host.name, mode: r.set.mode, region: r.set.region, time: r.set.time, slots: r.set.slots, n: r.players.length, lock: !!r.set.pass, state: r.state, left: r.state === 'run' ? Math.max(0, Math.round((r.until - Date.now()) / 1000)) : 0 }));
  }
  view(r) { return { id: r.id, code: r.code, host: r.host.id, state: r.state, set: { ...r.set, pass: r.set.pass ? '•••' : '' }, players: r.players.map(x => ({ pid: x.acc.id, name: x.acc.name, color: x.color, team: x.team, ready: x.ready, wins: x.acc.cgWins || 0 })) }; }
  create(acc, s) {
    if (this.roomOf(acc)) return { err: 'mInRoom' };
    if ([...this.rooms.values()].filter(x => x.state !== 'over').length >= this.max * 2) return { err: 'mFull' };
    const id = this.nextId++, code = crypto.randomBytes(3).toString('hex').toUpperCase();
    const r = { id, code, host: acc, set: this.settings(s), players: [], state: 'lobby', created: Date.now() };
    this.rooms.set(id, r);
    this.addPlayer(r, acc);
    return { room: r };
  }
  addPlayer(r, acc) {
    const used = new Set(r.players.map(x => x.color));
    r.players.push({ acc, color: COLORS.find(c => !used.has(c)) || COLORS[0], team: r.set.teams ? 1 + (r.players.length % 2) : 0, ready: false });
    acc.matchId = r.id;
  }
  join(acc, codeOrId, pass) {
    if (this.roomOf(acc)) return { err: 'mInRoom' };
    const r = [...this.rooms.values()].find(x => x.code === String(codeOrId || '').toUpperCase() || x.id === +codeOrId);
    if (!r || r.state !== 'lobby') return { err: 'mNoRoom' };
    if (r.set.pass && r.set.pass !== String(pass || '')) return { err: 'mPass' };
    if (r.players.length >= r.set.slots) return { err: 'mRoomFull' };
    this.addPlayer(r, acc); return { room: r };
  }
  leave(acc) { // leaving the lobby (a running match: surrender first, see game)
    const r = this.roomOf(acc); acc.matchId = 0; if (!r) return null;
    if (r.state === 'lobby') {
      r.players = r.players.filter(x => x.acc !== acc);
      if (!r.players.length) this.rooms.delete(r.id);
      else if (r.host === acc) r.host = r.players[0].acc;
    }
    return r;
  }
  me(acc, f) { // own colour, team, ready
    const r = this.roomOf(acc); if (!r || r.state !== 'lobby') return { err: 'mNoRoom' };
    const x = r.players.find(y => y.acc === acc);
    if (f.color && COLORS.includes(f.color) && !r.players.some(y => y !== x && y.color === f.color)) x.color = f.color;
    if (f.team != null && r.set.teams) x.team = Math.max(1, Math.min(3, f.team | 0));
    if (f.ready != null) x.ready = !!f.ready;
    return { room: r };
  }
  hostSet(acc, s) {
    const r = this.roomOf(acc); if (!r || r.host !== acc || r.state !== 'lobby') return { err: 'mNotHost' };
    const was = r.set.teams; r.set = this.settings(s, r.set);
    if (r.set.slots < r.players.length) r.set.slots = r.players.length;
    if (was !== r.set.teams) r.players.forEach((x, i) => { x.team = r.set.teams ? 1 + (i % 2) : 0; });
    r.players.forEach(x => { if (x.acc !== acc) x.ready = false; });
    return { room: r };
  }
  kick(acc, pid) {
    const r = this.roomOf(acc); if (!r || r.host !== acc || r.state !== 'lobby') return { err: 'mNotHost' };
    const x = r.players.find(y => y.acc.id === pid && y.acc !== acc); if (!x) return { err: 'mNoRoom' };
    r.players = r.players.filter(y => y !== x); x.acc.matchId = 0; return { room: r, kicked: x.acc };
  }
  // ---------- start ----------
  start(acc) {
    const r = this.roomOf(acc); if (!r || r.host !== acc || r.state !== 'lobby') return { err: 'mNotHost' };
    if (this.running() >= this.max) return { err: 'mFull' };
    const boss = r.set.mode === 'boss';
    if (r.players.length < (boss ? 1 : 2)) return { err: 'mNeed2' };
    if (r.players.some(x => x.acc !== acc && !x.ready)) return { err: 'mNotReady' };
    if (!boss && r.set.teams && new Set(r.players.map(x => x.team)).size < 2) return { err: 'mOneTeam' };
    const g = new Game((Math.random() * 1e9) | 0);
    if (r.set.region !== 'all' && REGIONS.some(x => x.id === r.set.region)) { // #7: only the chosen region is played; everything else becomes mountains
      const rg = REGIONS.find(x => x.id === r.set.region), x0 = Math.max(1, rg.x - 50), y0 = Math.max(1, rg.y - 32), x1 = Math.min(W - 1, rg.x + 50), y1 = Math.min(H - 1, rg.y + 32);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < x0 || x >= x1 || y < y0 || y >= y1) { const k = y * W + x; g.tiles[k] = T.MOUNTAIN; g.res[k] = 0; }
      for (const e of [...g.ents.values()]) if (e.x < x0 || e.x >= x1 || e.y < y0 || e.y >= y1) g.removeEnt(e, 0, true);
      g.walkCache = new Map(); g.land = null; r.bounds = [x0, y0, x1, y1];
    }
    g.opts = { gather: r.set.gather, maxPop: r.set.units, maxBld: r.set.blds };
    g.settings = { autoWeather: false, serverEvMin: 1e9 };
    g.wipeAt = Date.now() + 365 * 864e5; g.match = r;
    const regions = r.set.region === 'all' ? REGIONS.map(x => x.id).sort(() => Math.random() - 0.5) : null;
    r.byAcc = new Map();
    r.players.forEach((x, i) => {
      const mp = g.addPlayer(x.acc.name, crypto.randomBytes(12).toString('hex'));
      mp.color = x.color; mp.acc = x.acc.id;
      g.spawnPlayer(mp, regions ? regions[i % regions.length] : r.set.region);
      mp.res = { ...PRESETS.res[r.set.res] }; mp.protUntil = 0; mp.builtN = 0; // the starting town hall does not count
      r.byAcc.set(x.acc.id, mp.id);
    });
    // teams: each team is one alliance; the boss mode is everyone together
    const teamOf = (x) => boss ? 1 : r.set.teams ? x.team : 0;
    for (const t of new Set(r.players.map(teamOf))) if (t) {
      const members = r.players.filter(x => teamOf(x) === t).map(x => r.byAcc.get(x.acc.id));
      const tm = { id: g.nextTeam++, members }; g.teams.set(tm.id, tm);
      for (const id of members) g.players.get(id).team = tm.id;
    }
    g.walkCache.clear();
    r.game = g; r.state = 'run'; r.started = Date.now(); r.until = Date.now() + r.set.time * 60e3; r.holds = {}; r.tickN = 0;
    if (r.set.mode === 'hill') r.hill = this.hillSpot(g, r);
    if (boss) { // a historical army comes for everyone; kill its commander or hold out
      const k = ['shah', 'jalal', 'mongol', 'devi'][Math.floor(Math.random() * 4)];
      const str = Math.min(5, 1 + r.players.length), groups = Math.min(3, r.players.length);
      let res = r.set.region !== 'all' ? g.startEvent(k, r.set.time, { where: 'region', region: r.set.region, str, groups, gold: 0 }) : { err: 1 };
      if (res && res.err) res = g.startEvent(k, r.set.time, { where: 'random', str, groups, gold: 0 });
      r.bossK = k;
    }
    return { room: r };
  }
  hillSpot(g, r) { // the hill: the chosen region's centre (or the middle of everyone's towns), on open ground
    const homes = r.players.map(x => g.players.get(r.byAcc.get(x.acc.id)).home).filter(Boolean);
    const R = REGIONS.find(x => x.id === r.set.region);
    let cx = R ? R.x : homes.reduce((a, h) => a + h[0], 0) / homes.length, cy = R ? R.y : homes.reduce((a, h) => a + h[1], 0) / homes.length;
    if (R && homes.length > 1) { cx = homes.reduce((a, h) => a + h[0], 0) / homes.length; cy = homes.reduce((a, h) => a + h[1], 0) / homes.length; }
    for (let rr = 0; rr < 30; rr++) for (let k = 0; k < 16; k++) { const x = Math.round(cx + Math.cos(k / 16 * 6.283) * rr), y = Math.round(cy + Math.sin(k / 16 * 6.283) * rr); if (x > 2 && y > 2 && x < W - 2 && y < H - 2 && g.walk(y * W + x)) return [x, y, HILL_R]; }
    return [Math.round(cx), Math.round(cy), HILL_R];
  }
  // ---------- running ----------
  sideOf(g, r, mp) { return mp.team ? 't' + mp.team : 'p' + mp.id; }
  alive(g, mp) { return !mp.defeated && (mp.tcCount || 0) > 0; }
  score(g, mp) { // kills, buildings standing, resources
    let b = 0; for (const id of g.bset(mp)) { const e = g.ents.get(id); if (e && e.progress >= 1 && !BUILDINGS[e.type].wall && !BUILDINGS[e.type].deco) b++; }
    return (mp.kills || 0) * 5 + b * 3 + Math.floor((mp.res.f + mp.res.w + mp.res.g + mp.res.s) / 100);
  }
  secondTick(r) {
    const g = r.game, mps = r.players.map(x => g.players.get(r.byAcc.get(x.acc.id)));
    const now = Date.now(), mode = r.set.mode;
    for (const mp of mps) if (!mp.out && g.time > 3 && !this.alive(g, mp)) mp.out = true; // no town hall left: out
    const sides = new Map(); for (const mp of mps) { const s = this.sideOf(g, r, mp); if (!sides.has(s)) sides.set(s, []); sides.get(s).push(mp); }
    const aliveSides = [...sides].filter(([, l]) => l.some(mp => !mp.out)).map(([s]) => s);
    if (mode === 'boss') {
      if (!aliveSides.length) return this.end(r, [], 'bossWon');
      if (r.bossK && !g.boss) return this.end(r, aliveSides, 'bossBeaten');
      if (now >= r.until) return this.end(r, aliveSides, 'survived');
      return;
    }
    if (aliveSides.length <= 1) return this.end(r, aliveSides, 'conquest');
    if (mode === 'hill' && r.hill) { // who stands on the hill alone?
      const [hx, hy, hr] = r.hill, here = new Set();
      g.query(hx - hr, hy - hr, hx + hr, hy + hr, (e) => { if (e.k === 'u' && e.owner > 0 && Math.hypot(e.x - hx, e.y - hy) <= hr) { const mp = g.players.get(e.owner); if (mp && !mp.sys) here.add(this.sideOf(g, r, mp)); } });
      if (here.size === 1) { const s = [...here][0]; r.holds[s] = (r.holds[s] || 0) + 1; r.holder = s; if (r.holds[s] >= HILL_NEED) return this.end(r, [s], 'hill'); } else r.holder = here.size ? 'contested' : '';
    }
    if (now >= r.until) { // time: the best side wins (hill: longest hold first)
      const val = (s) => mode === 'hill' ? (r.holds[s] || 0) * 1e6 + sides.get(s).reduce((a, mp) => a + this.score(g, mp), 0) : sides.get(s).reduce((a, mp) => a + this.score(g, mp), 0);
      const best = Math.max(...[...sides.keys()].map(val));
      return this.end(r, [...sides.keys()].filter(s => val(s) === best), 'time');
    }
  }
  end(r, winSides, why) {
    const g = r.game; r.state = 'over'; r.ended = Date.now(); r.why = why;
    const rows = r.players.map(x => { const mp = g.players.get(r.byAcc.get(x.acc.id)); const side = this.sideOf(g, r, mp), won = winSides.includes(side);
      if (won && (r.players.length >= 2 || r.set.mode === 'boss')) { x.acc.cgWins = (x.acc.cgWins || 0) + 1; x.acc.cgWeek = (x.acc.cgWeek || 0) + 1; }
      x.acc.matchId = 0;
      return { name: x.acc.name, color: x.color, team: mp.team ? x.team || 1 : 0, kills: mp.kills || 0, lost: mp.lost || 0, built: mp.builtN || 0, res: Math.floor(mp.res.f + mp.res.w + mp.res.g + mp.res.s), score: this.score(g, mp), won, wins: x.acc.cgWins || 0 }; });
    r.results = { why, mode: r.set.mode, rows, min: Math.round((r.ended - r.started) / 60000), boss: r.bossK || null, holds: r.holds };
    return r.results;
  }
  // the match bar: mode, time left, hill state, scores
  status(r, mp) {
    const g = r.game, mps = r.players.map(x => g.players.get(r.byAcc.get(x.acc.id)));
    return { mode: r.set.mode, left: Math.max(0, Math.round((r.until - Date.now()) / 1000)), hill: r.hill || null, holder: r.holder || '', holds: r.holds, need: HILL_NEED, me: this.sideOf(g, r, mp),
      sides: mps.map(p => [this.sideOf(g, r, p), p.name, p.color, this.score(g, p), p.out ? 1 : 0]), boss: r.bossK || null };
  }
  close(id) { const r = this.rooms.get(id); if (!r) return null; if (r.state === 'run') this.end(r, [], 'closed'); for (const x of r.players) x.acc.matchId = 0; this.rooms.delete(id); return r; }
  sweep() { // finished rooms disappear after 10 minutes, empty old lobbies after 2 hours
    const now = Date.now();
    for (const r of [...this.rooms.values()]) if ((r.state === 'over' && now - r.ended > 10 * 60e3) || (r.state === 'lobby' && now - r.created > 2 * 3600e3)) { for (const x of r.players) if (x.acc.matchId === r.id) x.acc.matchId = 0; this.rooms.delete(r.id); }
  }
}
