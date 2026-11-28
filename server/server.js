// კოლხეთი — game server. Serves the browser client and runs the always-online world.
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import { Game } from './game.js';
import { TECH_LIST, UNITS } from './defs.js';
import { W, H, CITIES, REGIONS } from './map.js';
import { Texts } from './texts.js';
import { Sounds, MAX_BYTES } from './sounds.js';
import { Shop } from './shop.js';
import { Loot } from './loot.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = +process.env.PORT || 8080;
const ADMIN_KEY = process.env.ADMIN_KEY || '';
const MAX_PLAYERS = +process.env.MAX_PLAYERS || 150;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const CLIENT = path.join(__dirname, '..', 'client');
const VERSION = '1.4';
let wssPort = 0;
let mapCache = null;
const TICK = 0.1;            // simulation step (s)
const SEND_EVERY = 3;        // WebSocket snapshot every 3 ticks = 3.3/s (browser predicts in between)
const HTTP_EVERY = 5;        // polling snapshot every 5 ticks = 2/s
fs.mkdirSync(DATA, { recursive: true });
try { const lf = path.join(__dirname, 'game.log'); if (fs.statSync(lf).size > 5e6) fs.truncateSync(lf, 0); } catch { }
const WORLD_FILE = path.join(DATA, 'world.json');
const HOF_FILE = path.join(DATA, 'halloffame.json');

// next Monday 00:00 Georgia time (UTC+4) = Sunday 20:00 UTC
function nextWipe(from = Date.now()) {
  if (process.env.WIPE_MINUTES) return from + +process.env.WIPE_MINUTES * 60e3; // testing
  const d = new Date(from);
  d.setUTCHours(20, 0, 0, 0);
  let add = (7 - d.getUTCDay()) % 7;
  if (add === 0 && d.getTime() <= from) add = 7;
  return d.getTime() + add * 86400e3;
}

import { RULES } from './defs.js';
if (process.env.DEV_RICH) RULES.startRes = { f: 9999, w: 9999, g: 9999, s: 9999 }; // testing only
// admin settings (survive updates): server/data/settings.json, previous version kept as settings.bak.json
const SETTINGS_FILE = path.join(DATA, 'settings.json');
const SETTINGS_DEFAULT = { autoWeather: false, donateUrl: 'https://www.kisa.ge/donate/ezpz', serverEvMin: 60 };
let SETTINGS = { ...SETTINGS_DEFAULT };
try { SETTINGS = { ...SETTINGS_DEFAULT, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) }; } catch { }
function saveSettings() {
  try { if (fs.existsSync(SETTINGS_FILE)) fs.copyFileSync(SETTINGS_FILE, path.join(DATA, 'settings.bak.json')); fs.writeFileSync(SETTINGS_FILE, JSON.stringify(SETTINGS, null, 1)); } catch (e) { console.error('settings not saved', e); }
}
const game = new Game();
game.settings = SETTINGS;
const TEXTS = await new Texts(DATA).load(); // the admin's own texts (Admin → თარგმანი)
const SOUNDS = new Sounds(DATA, CLIENT); // the admin's own recordings (Admin → ხმები)
const SHOP = new Shop(DATA); game.shop = SHOP;   // coin shop (Admin → მაღაზია)
const LOOT = new Loot(DATA); game.loot = LOOT;   // loot boxes (Admin → ყუთები)
if (fs.existsSync(WORLD_FILE)) {
  try { game.load(JSON.parse(fs.readFileSync(WORLD_FILE, 'utf8'))); console.log('world loaded:', game.players.size, 'players,', game.ents.size, 'entities'); }
  catch (e) { console.error('could not load world, starting fresh', e); }
}
if (!game.wipeAt || game.wipeAt < Date.now()) game.wipeAt = nextWipe();
// admin account: name + password hash live in server/admin.json, which is never published
let ADMIN = null; // looked for next to the server, then in the data folder (which updates never touch)
for (const f of [path.join(__dirname, 'admin.json'), path.join(DATA, 'admin.json')]) { try { ADMIN = JSON.parse(fs.readFileSync(f, 'utf8')); break; } catch { } }
if (ADMIN) { try { fs.writeFileSync(path.join(DATA, 'admin.json'), JSON.stringify(ADMIN)); } catch { } } // keep a copy that survives updates
const isAdminName = (n) => !!ADMIN && String(n || '').trim().toLowerCase() === ADMIN.name.toLowerCase();
function ensureAdmin() {
  if (!ADMIN) return;
  let a = game.findByName(ADMIN.name);
  if (!a) { a = game.addPlayer(ADMIN.name, crypto.randomBytes(18).toString('base64url')); a.defeated = true; }
  a.pass = ADMIN.pass; a.admin = true;
}
ensureAdmin();
const reserved = (n) => /ადმინ|admin/i.test(n); // text-ok: blocks look-alike admin names

function save() {
  if (LOOT._dirty) { LOOT._dirty = false; LOOT.saveLog(); }
  const tmp = WORLD_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(game.serialize()));
  fs.renameSync(tmp, WORLD_FILE);
}

function doWipe() {
  const ranking = game.wipe();
  game.setWeather('clear', 0); game.weatherNews = null; // a new week starts under a clear sky
  ensureAdmin();
  let hof = [];
  try { hof = JSON.parse(fs.readFileSync(HOF_FILE, 'utf8')); } catch { }
  hof.unshift({ endedAt: Date.now(), ranking });
  fs.writeFileSync(HOF_FILE, JSON.stringify(hof.slice(0, 52), null, 1));
  game.wipeAt = nextWipe();
  ranking.slice(0, 3).forEach((r, i) => { const w = game.findByName(r.name); if (w) game.giveTitle(w, 's' + (i + 1)); });
  for (const c of clients) { send(c.ws, { t: 'wipe' }); c.ws.close(4000, 'wipe'); }
  save();
  console.log('WORLD WIPED. Winner:', ranking[0]?.name);
}

// ---------- HTTP (static client) ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let p = decodeURIComponent(url.pathname);
  if (p.startsWith('/api/')) return void httpApi(p, url, req, res).catch(e => { console.error(e); res.writeHead(500); res.end(); });
  if (p === '/texts.json') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' }); return res.end(JSON.stringify(TEXTS.liveKa())); }
  if (p === '/status') return json(res, { players: [...game.players.values()].filter(q => !q.sys).length, online: [...clients].filter(c => c.p).length, entities: game.ents.size, wipeAt: game.wipeAt, version: VERSION, node: process.version, wss: wssPort, admin: !!ADMIN, mem: Math.round(process.memoryUsage().rss / 1048576), tickMs: Math.round(tickAvg * 10) / 10, tickMaxMs: Math.round(tickMax) });
  if (p === '/map.json') {
    if (!mapCache || mapCache.seed !== game.seed) mapCache = { seed: game.seed, body: JSON.stringify({ W, H, map: Buffer.from(game.tiles).toString('base64'), cities: CITIES, regions: REGIONS }) };
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=60' }); return res.end(mapCache.body);
  }
  if (p === '/audio/index.json') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' }); return res.end(JSON.stringify(SOUNDS.index())); } // own recordings, slot → [[url, volume]]
  if (p === '/admin/sound' && req.method === 'POST') return void soundUpload(url, req, res);
  { const am = /^\/audio\/(voice|music|sfx)\/([\w.-]+)$/.exec(p); if (am) { // own folder (DATA_DIR/audio) first, then client/audio
    const f = SOUNDS.resolve(am[1], am[2]); if (!f) { res.writeHead(404); return res.end(); }
    const st = fs.statSync(f), ext = path.extname(f).toLowerCase();
    res.writeHead(200, { 'Content-Type': { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4' }[ext] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'max-age=86400' });
    return void fs.createReadStream(f).pipe(res);
  } }
  if (p === '/halloffame.json') { let h = '[]'; try { h = fs.readFileSync(HOF_FILE, 'utf8'); } catch { } res.writeHead(200, { 'Content-Type': MIME['.json'] }); return res.end(h); }
  if (p === '/admin/wipe') {
    if (!ADMIN_KEY || url.searchParams.get('key') !== ADMIN_KEY) { res.writeHead(403); return res.end('no'); }
    doWipe(); return json(res, { ok: true });
  }
  let file;
  if (p === '/defs.js') file = path.join(__dirname, 'defs.js');
  else { if (p === '/') p = '/index.html'; file = path.join(CLIENT, path.normalize(p).replace(/^(\.\.[\/\\])+/, '')); }
  if (!file.startsWith(CLIENT) && !file.endsWith('defs.js')) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    const ext = path.extname(file);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': /\.(mp3|wav|ogg|m4a)$/.test(ext) ? 'max-age=3600' : 'no-cache' });
    res.end(data);
  });
});
function json(res, o) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); }

// ---------- WebSocket ----------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
const clients = new Set();
const send = (ws, o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
// async scrypt: never blocks the game loop
const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(pw, salt, 32, (e, k) => e ? rej(e) : res(k)));
async function hashPass(pw) { const salt = crypto.randomBytes(16).toString('hex'); return salt + ':' + (await scrypt(pw, salt)).toString('hex'); }
async function checkPass(pw, stored) {
  const [salt, h] = stored.split(':');
  const a = await scrypt(pw, salt), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
// limits per IP (schools/youth hubs share one IP, so only failures & sign-ups count)
const fails = new Map(), signups = new Map();
function bump(map, ip, windowMs) {
  const now = Date.now(), a = map.get(ip) || [0, now];
  if (now - a[1] > windowMs) { a[0] = 0; a[1] = now; }
  a[0]++; map.set(ip, a); return a[0];
}
const peek = (map, ip, windowMs) => { const a = map.get(ip); return a && Date.now() - a[1] <= windowMs ? a[0] : 0; };
const SIGNUPS_PER_HOUR = +process.env.SIGNUPS_PER_HOUR || 60;
const cleanName = (s) => String(s || '').replace(/[<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);

const ipOf = (req) => (req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
function newClient(ws, ip) { const c = { ip, ws, p: null, view: [0, 0, 40, 40], msgs: 0, plAt: -1e9, mmAt: -1e9 }; clients.add(c); return c; }
function dropClient(c) { if (!clients.delete(c)) return; if (c.p && ![...clients].some(o => o.p === c.p)) c.p.online = false; }
function onMessage(c, m) {
  if (++c.msgs > 60) return; // flood guard (reset every second)
  handle(c, m).catch(e => console.error('handler error', e));
}
wss.on('connection', (ws, req) => {
  const c = newClient(ws, ipOf(req));
  ws.on('message', (raw) => { let m; try { m = JSON.parse(raw); } catch { return; } onMessage(c, m); });
  ws.on('close', () => dropClient(c));
});

// ---------- HTTP long-polling transport (for hosts whose proxy blocks WebSockets, e.g. Apache+Passenger) ----------
const sessions = new Map(); // sid -> { c, q, waiter, seen, closed }
function wake(sess) {
  if (!sess.waiter) return;
  const res = sess.waiter; sess.waiter = null; clearTimeout(sess.timer);
  const body = '{"c":' + (sess.closed || 0) + ',"m":[' + sess.q.join(',') + ']}';
  sess.q = [];
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(body);
}
function openSession(req) {
  const sid = crypto.randomBytes(16).toString('hex');
  const sess = { q: [], waiter: null, seen: Date.now(), closed: 0 };
  const fake = {
    readyState: 1,
    send(str) { if (sess.q.length > 80) sess.q.splice(0, 40); sess.q.push(str); if (sess.waiter && !sess.pending) { sess.pending = true; setTimeout(() => { sess.pending = false; wake(sess); }, 40); } },
    close(code) { fake.readyState = 3; sess.closed = code || 1000; dropClient(sess.c); wake(sess); setTimeout(() => sessions.delete(sid), 5000); },
  };
  sess.c = newClient(fake, ipOf(req)); sess.c.http = true;
  sessions.set(sid, sess);
  return sid;
}
function readBody(req, max = 32768) {
  return new Promise((resolve) => {
    let d = ''; req.on('data', (ch) => { d += ch; if (d.length > max) { req.destroy(); resolve(null); } }); req.on('end', () => resolve(d)); req.on('error', () => resolve(null));
  });
}
async function httpApi(p, url, req, res) {
  if (p === '/api/open') return json(res, { sid: openSession(req) });
  const sess = sessions.get(url.searchParams.get('sid') || '');
  if (!sess) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end('{"c":4002,"m":[]}'); }
  sess.seen = Date.now();
  if (p === '/api/send') {
    const body = await readBody(req); let arr; try { arr = JSON.parse(body); } catch { arr = null; }
    if (Array.isArray(arr)) for (const m of arr.slice(0, 40)) if (m && typeof m === 'object') onMessage(sess.c, m);
    return json(res, { ok: 1 });
  }
  if (p === '/api/poll') {
    if (sess.waiter) wake(sess);
    sess.waiter = res;
    if (sess.q.length || sess.closed) return wake(sess);
    sess.timer = setTimeout(() => wake(sess), 20000);
    req.on('close', () => { if (sess.waiter === res) { sess.waiter = null; clearTimeout(sess.timer); } });
    return;
  }
  res.writeHead(404); res.end();
}
setInterval(() => { // drop sessions whose browser went away
  const now = Date.now();
  for (const [sid, s] of sessions) if (!s.waiter && now - s.seen > 30000) { s.c.ws.close(1001); sessions.delete(sid); }
}, 10000);

async function handle(c, m) {
  if (m.t === 'join') {
    let p = m.token && game.tokens.has(String(m.token)) ? game.players.get(game.tokens.get(String(m.token))) : null;
    if (p && isAdminName(p.name) && !m.pass) p = null; // the admin always logs in with the password
    if (p && isAdminName(p.name) && m.pass && String(m.name || '').trim() && !isAdminName(m.name)) p = null;
    if (!p && isAdminName(m.name)) {
      if (peek(fails, c.ip, 60e3) >= 10) return send(c.ws, { t: 'err', e: 'tooMany' });
      if (!(await checkPass(String(m.pass || ''), ADMIN.pass))) { bump(fails, c.ip, 60e3); return send(c.ws, { t: 'err', e: 'badPass' }); }
      ensureAdmin(); p = game.findByName(ADMIN.name);
    }
    if (!p) {
      // name + password login; a new name creates an account
      if (peek(fails, c.ip, 60e3) >= 10) return send(c.ws, { t: 'err', e: 'tooMany' });
      const name = cleanName(m.name), pass = String(m.pass || '');
      if (name.length < 2) return send(c.ws, { t: 'err', e: 'badName' });
      if (pass.length < 4 || pass.length > 64) return send(c.ws, { t: 'err', e: 'shortPass' });
      p = game.findByName(name);
      if (p) {
        if (p.pass && !(await checkPass(pass, p.pass))) { bump(fails, c.ip, 60e3); return send(c.ws, { t: 'err', e: 'badPass' }); }
        if (!p.pass) p.pass = await hashPass(pass); // older account without password: claim it
      } else {
        if (reserved(name)) return send(c.ws, { t: 'err', e: 'badName' });
        if (game.players.size >= MAX_PLAYERS) return send(c.ws, { t: 'err', e: 'full' });
        if (bump(signups, c.ip, 3600e3) > SIGNUPS_PER_HOUR) return send(c.ws, { t: 'err', e: 'tooMany' });
        const ph = await hashPass(pass);
        if (game.findByName(name)) return send(c.ws, { t: 'err', e: 'badPass' });
        p = game.addPlayer(name, crypto.randomBytes(18).toString('base64url'));
        p.pass = ph;
        save();
      }
    }
    if (p.banned) return send(c.ws, { t: 'err', e: 'banned' });
    for (const o of clients) if (o !== c && o.p === p) o.ws.close(4001, 'replaced');
    c.p = p; p.online = true; game.dailyLogin(p);
    if (p.defeated && !game.spawnPlayer(p, String(m.region || ''))) return send(c.ws, { t: 'err', e: 'full' });
    send(c.ws, {
      t: 'init', you: p.id, token: p.token, name: p.name, W, H,
      map: Buffer.from(game.tiles).toString('base64'), cities: CITIES, regions: REGIONS, wipeAt: game.wipeAt, home: p.home,
      players: playerList(), ex: p.explored ? Game.packBits(p.explored) : '', all: p.seeAll ? 1 : 0, adm: p.admin ? 1 : 0, evt: game.event ? [game.event.k, Math.round((game.event.until - Date.now()) / 1000)] : null,
      wx: [game.wx.k, game.wx.ang], donateUrl: SETTINGS.donateUrl, tr: TEXTS.liveKa(), inv: game.boss ? { spots: (game.boss.homes || [game.boss.home]).map(h => [h[0], h[1]]), region: game.boss.region } : null,
    });
    c.plAt = c.mmAt = -1e9;
    sendMe(c, p);
    game.updateVision(new Set([...clients].filter(o => o.p).map(o => o.p.id)));
    return;
  }
  const p = c.p;
  if (!p) return;
  switch (m.t) {
    case 'view': {
      const v = (m.v || []).map(Number);
      if (v.length === 4 && v.every(Number.isFinite)) {
        c.view = [Math.max(0, v[0]), Math.max(0, v[1]), Math.min(W, v[2]), Math.min(H, v[3])];
        if (c.view[2] - c.view[0] > 140) c.view[2] = c.view[0] + 140;
        if (c.view[3] - c.view[1] > 140) c.view[3] = c.view[1] + 140;
      }
      break;
    }
    case 'rc': reply(c, game.cmdRightClick(p, m.ids, +m.x, +m.y, m.target | 0, m.f | 0)); break;
    case 'rock': reply(c, game.cmdRockUpgrade(p, m.id | 0)); break;
    case 'bell': reply(c, game.cmdBell(p, m.id | 0)); break;
    case 'truce': reply(c, game.cmdTruce(p, m.id | 0)); break;
    case 'equip': reply(c, game.cmdEquip(p, String(m.kind || ''), m.item ? String(m.item) : null)); sendMe(c, p); break;
    case 'shopReq': reply(c, game.cmdShopReq(p, String(m.item || ''))); sendMe(c, p); break;
    case 'buy': reply(c, game.cmdBuy(p, String(m.item || ''), String(m.arg || '').slice(0, 200), !!m.shards)); sendMe(c, p); break;
    case 'ad': reply(c, game.cmdAd(p)); break;
    case 'sugg': reply(c, game.cmdSuggest(p, String(m.kind || ''), m.text)); send(c.ws, { t: 'suggList', ...game.suggFor(p) }); break;
    case 'suggList': send(c.ws, { t: 'suggList', ...game.suggFor(p) }); break;
    case 'like': game.cmdLike(p, m.id | 0); send(c.ws, { t: 'suggList', ...game.suggFor(p) }); break;
    case 'me': sendMe(c, p); break;
    case 'adm': if (p.admin) adminCmd(c, p, m); break;
    case 'build': reply(c, game.cmdBuild(p, m.ids, String(m.type), +m.x, +m.y, !!m.q)); break;
    case 'train': reply(c, game.cmdTrain(p, m.id | 0, String(m.type), m.n | 0 || 1)); break;
    case 'unload': reply(c, game.cmdUnload(p, Array.isArray(m.ids) ? m.ids.slice(0, 200) : [])); break;
    case 'minefill': reply(c, game.cmdMineFill(p, m.id | 0)); break;
    case 'amove': reply(c, game.cmdAttackMove(p, Array.isArray(m.ids) ? m.ids.slice(0, 200) : [], +m.x, +m.y)); break;
    case 'repeat': reply(c, game.cmdRepeat(p, m.id | 0, m.type ? String(m.type) : null)); break;
    case 'line': reply(c, game.cmdBuildLine(p, m.ids, String(m.type), m.tiles, !!m.q)); break;
    case 'research': reply(c, game.cmdResearch(p, m.id | 0, String(m.tech))); break;
    case 'surrender': if (!p.defeated) game.cmdSurrender(p); break;
    case 'auto': reply(c, game.cmdAuto(p, m.ids, String(m.r))); break;
    case 'card': reply(c, game.cmdPickCard(p, m.i | 0)); break;
    case 'stance': reply(c, game.cmdStance(p, m.ids, m.s)); break;
    case 'insp': { const r = game.inspect(m.id | 0); if (r) send(c.ws, { t: 'insp', ...r }); break; }
    case 'invite': reply(c, game.cmdInvite(p, m.name)); break;
    case 'teamAccept': reply(c, game.cmdTeamAccept(p)); break;
    case 'teamLeave': game.leaveTeam(p); reply(c, { ack: 'team' }); break;
    case 'trade': { const r = game.cmdMarket(p, m); reply(c, r); send(c.ws, { t: 'mkt', ...game.marketView() }); break; }
    case 'offer': { const r = game.cmdOffer(p, m); reply(c, r); send(c.ws, { t: 'mkt', ...game.marketView() }); break; }
    case 'acceptOffer': { const r = game.cmdAcceptOffer(p, m.id | 0); reply(c, r); send(c.ws, { t: 'mkt', ...game.marketView() }); break; }
    case 'cancelOffer': { const r = game.cmdCancelOffer(p, m.id | 0); reply(c, r); send(c.ws, { t: 'mkt', ...game.marketView() }); break; }
    case 'mkt': send(c.ws, { t: 'mkt', ...game.marketView() }); break;
    case 'boxOpen': { const r = game.cmdBoxOpen(p, m.i == null ? -1 : m.i | 0); if (r.err) reply(c, r); else if (r.boxResult) send(c.ws, { t: 'boxResult', ...r.boxResult }); else send(c.ws, { t: 'box', ...r }); sendMe(c, p); break; }
    case 'boxPick': { const r = game.cmdBoxPick(p, m.i | 0); if (r) send(c.ws, { t: 'boxResult', ...r.boxResult }); sendMe(c, p); break; }
    case 'fireworks': reply(c, game.cmdFireworks(p)); sendMe(c, p); break;
    case 'instant': reply(c, game.cmdInstant(p, m.id | 0)); break;
    case 'cancel': game.cmdCancel(p, m.id | 0); break;
    case 'rally': game.cmdSetRally(p, m.id | 0, +m.x, +m.y); break;
    case 'sign': game.cmdSign(p, m.id | 0, m.text); break;
    case 'stop': game.cmdStop(p, m.ids); break;
    case 'del': game.cmdDelete(p, m.id | 0); break;
    case 'respawn': if (p.defeated) { if (game.spawnPlayer(p, String(m.region || ''))) send(c.ws, { t: 'home', home: p.home }); } break;
    case 'chat': {
      const text = String(m.text || '').slice(0, 140).trim();
      if (!text || Date.now() - (c.lastChat || 0) < 1000) break;
      c.lastChat = Date.now();
      const ch = m.ch === 'team' || m.ch === 'pm' ? m.ch : 'all';
      const msg = { t: 'chat', from: p.name, color: p.color, text, pid: p.id, ch, nc: p.nameCol || undefined };
      { const sm = /^:s(\d{1,2}):$/.exec(text); if (sm) { if (!(p.owned || []).includes('stickers')) { send(c.ws, { t: 'r', err: 'notOwned' }); break; } msg.sticker = +sm[1]; } }
      if (ch === 'team') { // only your team (allied players)
        if (!p.team) { send(c.ws, { t: 'r', err: 'noTeam' }); break; }
        for (const o of clients) if (o.p && o.p.team === p.team) send(o.ws, msg);
      } else if (ch === 'pm') { // private: to one player by name
        const name = String(m.to || '').trim().toLowerCase();
        const to = [...game.players.values()].find(q => !q.sys && q.name.toLowerCase() === name);
        if (!to) { send(c.ws, { t: 'r', err: 'noSuchPlayer' }); break; }
        if (to === p) break;
        let sent = false;
        for (const o of clients) if (o.p === to) { send(o.ws, { ...msg, to: to.name }); sent = true; }
        if (!sent) { send(c.ws, { t: 'r', err: 'notOnline' }); break; }
        send(c.ws, { ...msg, to: to.name });
      } else for (const o of clients) send(o.ws, msg);
      break;
    }
  }
}
function reply(c, r) { if (r) send(c.ws, { t: 'r', ...r }); }

function garView(p) { const o = {}; for (const id of game.bset(p)) { const e = game.ents.get(id); if (e && e.gar && e.gar.length) o[id] = e.gar.length; } return o; }
// active power-ups and own events for the top bar: [kind, seconds left, percent]
function puView(p) {
  const now = Date.now(), out = [];
  for (const [k, a] of Object.entries(p.pu || {})) if (a.until > now) out.push([k, Math.round((a.until - now) / 1000), a.pct]);
  if ((p.festUntil || 0) > now) out.push(['fest', Math.round((p.festUntil - now) / 1000), p.festPct]);
  if ((p.fairUntil || 0) > now) out.push(['fair', Math.round((p.fairUntil - now) / 1000), p.fairPct]);
  if (game.feast && game.feast.until > now) out.push(['feast', Math.round((game.feast.until - now) / 1000), game.feast.pct]);
  if (p.shieldWait) out.push(['shieldWait', 0, p.shieldWait]);
  if (p.raid) out.push(['raid', Math.round((p.raid.until - now) / 1000), p.raid.ids.filter(id => game.ents.has(id)).length]);
  return out;
}
function sendMe(c, p) {
  send(c.ws, { t: 'me', owned: p.owned || [], look: p.look || {}, vip: Math.max(0, (p.vipUntil || 0) - Date.now()), req: p.shopReq ? p.shopReq.item : null, coins: p.coins || 0, ads: RULES.adsOn, donateUrl: SETTINGS.donateUrl,
    cat: SHOP.pub(), shards: p.shards || 0, bought: p.bought || {}, nameCol: p.nameCol || null, fw: p.fireworks || 0, decoExtra: p.decoExtra || 0, townName: p.townName || '',
    boxes: (p.boxes || []).map(b => [b.t, b.src, b.at]), daily: game.dailyLeft(p), pending: p.boxPending ? p.boxPending.list.length : 0, pendingT: p.boxPending ? p.boxPending.t : '', loot: LOOT.pub(), streak: p.streak || 0, pity: (p.pity || {}).n || 0, pityN: LOOT.settings.pityN,
    serverEvLeft: Math.max(0, (game.serverEvAt || 0) + SETTINGS.serverEvMin * 60e3 - Date.now()) });
}
// Admin → ხმები upload: POST /admin/sound?kind=sfx&slot=chop&name=file.mp3, body = the file, header x-token = the admin's session
function soundUpload(url, req, res) {
  const done = (code, o) => { if (!res.headersSent) { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); } };
  const tok = String(req.headers['x-token'] || ''), pid = game.tokens.get(tok), p = pid ? game.players.get(pid) : null;
  if (!p || !p.admin) { req.resume(); return done(403, { err: 'noAdmin' }); }
  const kind = url.searchParams.get('kind'), slot = url.searchParams.get('slot'), max = MAX_BYTES[kind];
  if (!max) { req.resume(); return done(400, { err: 'sndSlot' }); }
  if (+req.headers['content-length'] > max) { req.resume(); return done(413, { err: 'sndBig' }); }
  const parts = []; let size = 0, over = false;
  req.on('data', d => { if (over) return; size += d.length; if (size > max) { over = true; parts.length = 0; return; } parts.push(d); });
  req.on('end', () => {
    if (over) return done(413, { err: 'sndBig' });
    try { const r = SOUNDS.add(kind, slot, Buffer.concat(parts), url.searchParams.get('name') || ''); done(r.err ? 400 : 200, r); }
    catch (e) { console.error('sound upload', e); done(500, { err: 'sndFail' }); }
  });
  req.on('error', () => done(400, { err: 'sndFail' }));
}
function adminCmd(c, p, m) {
  const who = m.pid ? game.players.get(m.pid | 0) : null;
  const ok = (msg) => send(c.ws, { t: 'r', ack: 'adm', msg2: msg });
  switch (m.a) {
    case 'ann': { const text = String(m.text || '').slice(0, 200).trim(); if (text) for (const o of clients) send(o.ws, { t: 'ann', text }); break; }
    case 'kick': if (who && !who.admin) { for (const o of clients) if (o.p === who) o.ws.close(4003, 'kicked'); ok('kick'); } break;
    case 'ban': if (who && !who.admin) { who.banned = true; for (const o of clients) if (o.p === who) o.ws.close(4003, 'banned'); ok('ban'); } break;
    case 'unban': if (who) { who.banned = false; ok('unban'); } break;
    case 'players': send(c.ws, { t: 'admPlayers', list: [...game.players.values()].filter(q => !q.sys).map(q => ({ id: q.id, name: q.name, on: q.online ? 1 : 0, ban: q.banned ? 1 : 0, g: Math.floor(q.res.g), f: Math.floor(q.res.f), w: Math.floor(q.res.w), s: Math.floor(q.res.s), coins: q.coins || 0, towns: q.tcCount || 0, home: q.home, team: q.team || 0, admin: q.admin ? 1 : 0, prot: Math.round(game.protLeft(q) / 60000) })),
      stat: { online: [...clients].filter(o => o.p).length, players: game.players.size, ents: game.ents.size, tickMs: Math.round(tickAvg * 10) / 10, tickMaxMs: Math.round(tickMax), mem: Math.round(process.memoryUsage().rss / 1048576), version: VERSION, wx: game.wx.k, wxLeft: game.wx.until ? Math.max(0, Math.round((game.wx.until - Date.now()) / 60000)) : -1, autoWeather: SETTINGS.autoWeather, donateUrl: SETTINGS.donateUrl, trNew: TEXTS.newCount(), event: game.event ? game.event.k : null, wipeAt: game.wipeAt, ideasNew: (game.sugg || []).filter(x => x.st === 'new').length } }); break;
    case 'coins': if (who) { game.addCoins(who, Math.max(-10000, Math.min(10000, m.n | 0)), 'admin'); ok('coins'); } break;
    case 'suggSet': { const r = game.suggSet(m.id | 0, String(m.st || '')); if (r && r.err) send(c.ws, { t: 'r', err: r.err }); else { ok('sugg'); send(c.ws, { t: 'suggAll', list: (game.sugg || []).map(x => ({ ...x, likes: x.likes.length })) }); } break; }
    case 'suggAll': send(c.ws, { t: 'suggAll', list: (game.sugg || []).map(x => ({ ...x, likes: x.likes.length })) }); break;
    case 'give': if (who) { for (const k of ['f', 'w', 'g', 's']) who.res[k] = Math.max(0, who.res[k] + Math.max(-1e6, Math.min(1e6, +(m.res || {})[k] || 0))); ok('give'); } break;
    case 'see': p.seeAll = !p.seeAll; send(c.ws, { t: 'seeAll', v: p.seeAll ? 1 : 0 }); break;
    case 'save': save(); ok('save'); break;
    case 'restart': ok('restart'); setTimeout(shutdown, 500); break;
    case 'wipe': doWipe(); ok('wipe'); break;
    case 'event': { const r = game.startEvent(String(m.k || ''), Math.max(5, Math.min(240, m.min | 0 || 60)), { target: m.target | 0, str: m.str | 0, gold: m.gold | 0, where: ['random', 'map', 'region', 'player'].includes(m.where) ? m.where : 'player', x: +m.x, y: +m.y, region: String(m.region || ''), groups: m.groups | 0 }); if (r && r.err) send(c.ws, { t: 'r', err: r.err }); else ok('event'); break; }
    case 'boss': { const r = game.bossCmd(String(m.b || ''), m); if (r && r.err) send(c.ws, { t: 'r', err: r.err }); else ok('boss'); break; }
    case 'eventEnd': game.endEvent(); ok('end'); break;
    case 'grant': if (who && game.grantItem(who, String(m.item || ''))) ok('grant'); break;
    case 'reqs': send(c.ws, { t: 'reqs', list: [...game.players.values()].filter(q => q.shopReq).map(q => [q.id, q.name, q.shopReq.item, q.shopReq.at]) }); break;
    case 'weather': if (game.setWeather(String(m.k), Math.max(0, Math.min(1440, +m.min || 0)), true)) ok('weather'); break;
    case 'autoWeather': SETTINGS.autoWeather = !!m.on; saveSettings(); if (!SETTINGS.autoWeather && game.wx.until && !game.wx.forced) game.setWeather('clear', 0); ok('weather'); break;
    // ---- Admin → მაღაზია (items) and ყუთები (loot boxes)
    case 'shopList': send(c.ws, { t: 'shopAdm', items: SHOP.all, ann: game.annQueue || [], serverEvMin: SETTINGS.serverEvMin }); break;
    case 'shopSet': case 'shopDel': {
      const r = m.a === 'shopSet' ? SHOP.upsert(m.id, m.f || {}) : SHOP.remove(String(m.id || ''));
      if (r.err) send(c.ws, { t: 'r', err: r.err }); else ok('saved');
      send(c.ws, { t: 'shopAdm', items: SHOP.all, ann: game.annQueue || [], serverEvMin: SETTINGS.serverEvMin }); break;
    }
    case 'serverEvMin': SETTINGS.serverEvMin = Math.max(0, Math.min(1440, m.min | 0)); saveSettings(); ok('saved'); break;
    case 'annOk': if (game.annDecide(m.id | 0, !!m.ok)) ok('saved'); send(c.ws, { t: 'shopAdm', items: SHOP.all, ann: game.annQueue || [], serverEvMin: SETTINGS.serverEvMin }); break;
    case 'lootList': send(c.ws, { t: 'lootAdm', types: LOOT.types, pu: LOOT.pu, settings: LOOT.settings, log: LOOT.log.slice(-200), shop: Object.keys(SHOP.all) }); break;
    case 'lootSet': case 'lootDel': case 'lootPu': case 'lootSettings': case 'lootCopy': {
      let r;
      if (m.a === 'lootSet') r = LOOT.setType(m.id, m.f || {});
      else if (m.a === 'lootDel') r = LOOT.removeType(String(m.id || ''));
      else if (m.a === 'lootPu') r = LOOT.setPu(String(m.k || ''), m.f || {});
      else if (m.a === 'lootSettings') r = LOOT.setSettings(m.f || {});
      else { const src = LOOT.types[String(m.from || '')]; r = src ? LOOT.setType(m.id, { ...JSON.parse(JSON.stringify(src)), name: String(m.name || m.id), on: true }) : { err: 'lootBad' }; }
      if (r.err) send(c.ws, { t: 'r', err: r.err, sum: r.sum }); else ok('saved');
      send(c.ws, { t: 'lootAdm', types: LOOT.types, pu: LOOT.pu, settings: LOOT.settings, log: LOOT.log.slice(-200), shop: Object.keys(SHOP.all) }); break;
    }
    case 'lootSim': { const r = LOOT.simulate(String(m.id || ''), Math.max(100, Math.min(100000, m.n | 0 || 1000))); if (r) send(c.ws, { t: 'lootSim', id: m.id, ...r }); break; }
    case 'lootGift': { // a box to the selected player, their team, everyone online, or everyone
      const type = String(m.type || ''); if (!LOOT.type(type)) { send(c.ws, { t: 'r', err: 'lootBad' }); break; }
      const all = [...game.players.values()].filter(q => !q.sys);
      const to = m.to === 'all' ? all : m.to === 'online' ? all.filter(q => q.online) : m.to === 'team' ? (who && who.team ? all.filter(q => q.team === who.team) : []) : who ? [who] : [];
      let n = 0; for (const q of to) if (game.giveBox(q, type, 'admin')) n++;
      send(c.ws, { t: 'r', ack: 'adm', msg2: 'gift', n }); break;
    }
    case 'sndList': send(c.ws, { t: 'sndList', list: SOUNDS.list() }); break;
    case 'sndDel': case 'sndOrder': case 'sndVol': case 'sndReset': case 'sndImport': {
      const k = String(m.kind || ''), sl = String(m.slot || '');
      const r = m.a === 'sndDel' ? SOUNDS.del(k, sl, String(m.f || '')) : m.a === 'sndOrder' ? SOUNDS.order(k, sl, m.files) : m.a === 'sndVol' ? SOUNDS.vol(k, sl, String(m.f || ''), m.vol) : m.a === 'sndReset' ? SOUNDS.reset(k, sl) : SOUNDS.importAll();
      send(c.ws, { t: 'sndList', list: SOUNDS.list(), done: m.a, n: typeof r === 'number' ? r : undefined, ok: r !== false });
      break;
    }
    case 'trList': send(c.ws, { t: 'trList', ...TEXTS.rows(), newN: TEXTS.newCount() }); break;
    case 'trSet': case 'trBatch': { // one text, or many (import): {lang, items: {key: text}}; '' = back to the default
      const lang = m.lang === 'en' ? 'en' : 'ka', items = m.a === 'trSet' ? { [String(m.key)]: m.val } : (m.items && typeof m.items === 'object' ? m.items : {});
      const errs = {}, live = {};
      for (const [k, v] of Object.entries(items).slice(0, 500)) {
        const e = TEXTS.set(lang, k, v == null ? '' : String(v));
        if (e) errs[k] = e; else { if (lang === 'ka') live[k] = TEXTS.own.ka[k] || null; if (m.seen !== false) TEXTS.seen(k); }
      }
      TEXTS.save();
      if (Object.keys(live).length) for (const o of clients) send(o.ws, { t: 'tr', set: live }); // everyone sees it at once
      send(c.ws, { t: 'r', ack: 'tr', n: Object.keys(items).length - Object.keys(errs).length, errs, newN: TEXTS.newCount() });
      break;
    }
    case 'trSeen': TEXTS.seen(m.key === '*' ? '*' : String(m.key)); TEXTS.save(); send(c.ws, { t: 'r', ack: 'tr', n: 0, errs: {}, newN: TEXTS.newCount() }); break;
    case 'donateUrl': { const u = String(m.url || '').trim(); if (/^https:\/\/[^\s<>"']{4,300}$/.test(u)) { SETTINGS.donateUrl = u; saveSettings(); ok('saved'); } else send(c.ws, { t: 'r', err: 'badUrl' }); break; }
    case 'bolt': { // ⚡ lightning destroys one building
      const b = game.ents.get(m.id | 0);
      if (b && b.k === 'b') { game.events.push({ e: 'bolt', x: b.x + b.size / 2, y: b.y + b.size / 2 }); game.removeEnt(b, 0); }
      break;
    }
  }
}
function playerList() {
  const cities = new Map();
  game.cityOwner.forEach(o => { if (o) cities.set(o, (cities.get(o) || 0) + 1); });
  // leaderboard: glory = gold held, cities = town halls, wins = enemy town halls destroyed
  return [...game.players.values()].sort((a, b) => b.res.g - a.res.g).slice(0, 100)
    .map(p => [p.id, p.name, p.color, Math.floor(p.res.g), p.online ? 1 : 0, p.tcCount || 0, p.tcKills || 0, p.team || 0, cities.get(p.id) || 0, p.sys ? 1 : 0, Math.round(game.protLeft(p) / 1000), p.admin ? 1 : 0, game.titleOf(p), game.lookOf(p)]);
}

// ---------- main loop ----------
let tickN = 0, slowTicks = 0, lastSlowLog = 0, tickAvg = 0, tickMax = 0;
let last = performance.now(), acc = 0;
setInterval(() => {
  const now = performance.now();
  acc += Math.min(1, (now - last) / 1000); last = now;
  while (acc >= TICK) {
    acc -= TICK; tickN++;
    const t0 = performance.now();
    game.tick(TICK);
    if (tickN % 5 === 0) game.updateVision(new Set([...clients].filter(c => c.p).map(c => c.p.id)));
    if (tickN % 300 === 0) game.updateCities();
    broadcast();
    const ms = performance.now() - t0;
    tickAvg += (ms - tickAvg) * 0.02; tickMax = Math.max(tickMax * 0.999, ms);
    if (ms > 80) { slowTicks++; if (Date.now() - lastSlowLog > 60000) { lastSlowLog = Date.now(); console.warn(`slow ticks in last minute: ${slowTicks}, last ${ms.toFixed(0)} ms, entities ${game.ents.size}`); slowTicks = 0; } }
    if (Date.now() >= game.wipeAt) doWipe();
  }
}, 25);
setInterval(() => { for (const c of clients) c.msgs = 0; }, 1000);
setInterval(save, 60e3);
// protect the whole server: if memory runs away, save and restart cleanly instead of dragging the VPS down
const MEM_LIMIT = (+process.env.MEM_LIMIT_MB || 700) * 1048576;
setInterval(() => { const m = process.memoryUsage().rss; if (m > MEM_LIMIT) { console.error('memory limit reached', Math.round(m / 1048576), 'MB, restarting'); shutdown(); } }, 10000);
process.on('uncaughtException', (e) => { console.error('uncaught', e && e.stack || e); });
process.on('unhandledRejection', (e) => { console.error('unhandled', e); });

function broadcast() {
  const wxNews = game.weatherNews;
  if (game.eventNews) { const n = game.eventNews; game.eventNews = null; for (const o of clients) if (o.p) send(o.ws, { t: 'event', ...n }); }
  if (game.suggAnn) { const a = game.suggAnn; game.suggAnn = null; for (const o of clients) if (o.p) send(o.ws, { t: 'suggAnn', ...a }); }
  if (game.shopNews) { const n = game.shopNews; game.shopNews = null; for (const o of clients) if (o.p) send(o.ws, { t: 'shopNews', ...n }); }
  if (game.annNews) { game.annNews = false; for (const o of clients) if (o.p && o.p.admin) send(o.ws, { t: 'annNew', n: (game.annQueue || []).length }); }
  if (game.suggNews) { game.suggNews = false; for (const o of clients) if (o.p && o.p.admin) send(o.ws, { t: 'suggNew', n: (game.sugg || []).filter(x => x.st === 'new').length }); }
  if (game.bossNews) { const n = game.bossNews; game.bossNews = null; for (const o of clients) if (o.p) send(o.ws, { t: 'boss', ...n }); }
  const ev = game.events; game.events = [];
  const tc = game.tileChanges; game.tileChanges = [];
  let pl = null;
  for (const c of clients) {
    const p = c.p;
    if (!p) continue;
    if (tickN % (c.http ? HTTP_EVERY : SEND_EVERY) !== 0) { if (ev.length) c.evBuf = (c.evBuf || []).concat(ev); if (tc.length) c.tcBuf = (c.tcBuf || []).concat(tc); continue; }
    const sendPl = tickN - (c.plAt || 0) >= 50, sendMM = tickN - (c.mmAt || 0) >= 30;
    if (sendPl && !pl) pl = playerList();
    const [x0, y0, x1, y1] = c.view;
    const msg = {
      t: 's', ts: tickN, e: game.encodeView(p, c.view),
      r: [Math.floor(p.res.f), Math.floor(p.res.w), Math.floor(p.res.g), Math.floor(p.res.s)],
      pop: [p.pop, p.popCap], prot: Math.max(0, p.protUntil - Date.now()), dead: p.defeated ? 1 : 0, gl: Math.floor(p.res.g),
      dc: p.decayAt ? Math.max(0, p.decayAt - Date.now()) : 0, fb: p.freeBuilds || 0, tm: p.team || 0, cards: p.cards || [],
      pu: puView(p), inst: p.instant || 0, fw: p.fireworks || 0, bx: (p.boxes || []).length, al: p.alarm ? Math.max(0, Math.round((p.alarm.until - Date.now()) / 1000)) : 0, gr: p.alarm ? garView(p) : undefined,
      tk: [...p.tech, ...(p.researching || []).map(t => '~' + t)].map(t => t[0] === '~' ? -1 - TECH_LIST.indexOf(t.slice(1)) : TECH_LIST.indexOf(t)),
    };
    const allEv = c.evBuf ? c.evBuf.concat(ev) : ev; c.evBuf = null;
    const myEv = allEv.filter(e => e.x >= x0 - 2 && e.x <= x1 + 2 && e.y >= y0 - 2 && e.y <= y1 + 2 && game.seesTile(p, e.x, e.y));
    if (myEv.length) msg.ev = myEv;
    const allTc = c.tcBuf ? c.tcBuf.concat(tc) : tc; c.tcBuf = null;
    if (allTc.length) msg.tc = allTc;
    if (p.notify) { msg.n = p.notify; p.notify = null; }
    if (p.notifyBuilt) { msg.nb = p.notifyBuilt; p.notifyBuilt = null; }
    if (p.notifyTrained) { msg.nt = p.notifyTrained; p.notifyTrained = null; }
    if (p.notifyTech) { msg.nr = p.notifyTech; p.notifyTech = null; }
    if (p.notifyHunt) { msg.nh = p.notifyHunt; p.notifyHunt = null; }
    if (p.cardOffers && p.cardOffers.length) msg.co3 = p.cardOffers[0];
    if (p.invite && Date.now() - p.invite.at < 10 * 60e3) msg.inv = p.invite.from;
    if (sendPl) { msg.pl = pl; msg.co = game.cityOwner; c.plAt = tickN; }
    if (sendMM) { msg.mm = game.minimap(p); c.mmAt = tickN; }
    if (p._rv && (p._rv.length || c.rvSent)) { msg.rv = p._rv; c.rvSent = p._rv.length > 0; }
    if (tickN % 10 === 0 || game.weatherNews) msg.wx = [game.wx.k, Math.round(game.wx.ang * 100) / 100];
    if (tickN % 10 === 0 && p._idle) msg.idl = p._idle;
    if (tickN % 10 === 0) msg.cn = [p.coins || 0, p.decoTokens || {}];
    if (game.boss && tickN % 10 === 0) { const b = game.boss, l = game.ents.get(b.lord); msg.bs = [b.k, b.ids.size, l ? Math.round(l.hp / UNITS[l.type].hp * 100) : 0, (game.players.get(b.target) || {}).name || '', b.str, b.retreat ? 1 : 0]; }
    if (game.event && tickN % 10 === 0) { const ev = game.event; msg.evt = [ev.k, Math.max(0, Math.round((ev.until - Date.now()) / 1000)), ev.scores[p.id] || 0, Object.entries(ev.scores).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, v]) => [(game.players.get(+id) || {}).name || '?', v])]; }
    if (wxNews) msg.wxn = wxNews;
    send(c.ws, msg);
  }
  if (wxNews) game.weatherNews = null;
}

function shutdown() { console.log('saving…'); try { save(); } catch (e) { console.error(e); } process.exit(0); }
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
// when running as the background game process (cPanel) or under pm2, restart automatically after an update:
// if any server file changes on disk, save the world and exit; app.js / pm2 starts the new version.
if (process.env.HOST || process.env.pm_id !== undefined) {
  const files = ['server.js', 'game.js', 'defs.js', 'map.js', 'pathfind.js'].map(f => path.join(__dirname, f));
  const stamp = () => files.map(f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } }).join(',');
  const start = stamp();
  setInterval(() => { if (stamp() !== start) { console.log('update detected, restarting'); shutdown(); } }, 15000);
}

// ---------- optional direct WSS port ----------
// On cPanel, Apache can't pass WebSockets and every polling player holds an Apache worker.
// If WSS_PORT is set (default 8443 when running on cPanel) and the port is open in the firewall,
// browsers connect straight to this process with the domain's own AutoSSL certificate.
async function startWss() {
  const port = +process.env.WSS_PORT || (process.env.HOST ? 8443 : 0);
  if (!port) return;
  const home = process.env.HOME || path.join(__dirname, '..', '..');
  const pick = () => {
    const certDir = path.join(home, 'ssl', 'certs'), keyDir = path.join(home, 'ssl', 'keys');
    let certs = [], keys = [];
    try { certs = fs.readdirSync(certDir).filter(f => f.endsWith('.crt')).map(f => path.join(certDir, f)); keys = fs.readdirSync(keyDir).filter(f => f.endsWith('.key')).map(f => path.join(keyDir, f)); } catch { return null; }
    let best = null;
    for (const cf of certs) {
      try {
        const pem = fs.readFileSync(cf, 'utf8'), x = new crypto.X509Certificate(pem);
        if (new Date(x.validTo) < new Date()) continue;
        for (const kf of keys) {
          const kp = fs.readFileSync(kf, 'utf8');
          if (x.checkPrivateKey(crypto.createPrivateKey(kp)) && (!best || new Date(x.validTo) > best.until)) best = { cert: pem, key: kp, until: new Date(x.validTo) };
        }
      } catch { }
    }
    return best;
  };
  const tls = pick();
  if (!tls) { console.log('WSS: no certificate found, using normal connection only'); return; }
  const https = await import('https');
  const s2 = https.createServer({ cert: tls.cert, key: tls.key }, (req, res) => { res.writeHead(200, { 'Access-Control-Allow-Origin': '*' }); res.end('ok'); });
  const w2 = new WebSocketServer({ server: s2, path: '/ws', maxPayload: 16 * 1024 });
  w2.on('connection', (ws, req) => wss.emit('connection', ws, req));
  s2.on('error', (e) => console.log('WSS port unavailable:', e.code));
  s2.listen(port, () => { wssPort = port; console.log('WSS listening on', port); });
  setInterval(() => { const t = pick(); if (t) s2.setSecureContext({ cert: t.cert, key: t.key }); }, 12 * 3600e3);
}
startWss().catch(e => console.log('WSS error', e.message));

server.listen(PORT, process.env.HOST || undefined, () => console.log(`Kolkheti running on http://localhost:${PORT}  (next wipe ${new Date(game.wipeAt).toISOString()})`));
