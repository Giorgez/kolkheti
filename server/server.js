// კოლხეთი — game server. Serves the browser client and runs the always-online world.
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import { Game, ACCOUNT_FIELDS } from './game.js';
import { TECH_LIST, UNITS, COLORS } from './defs.js';
import { W, H, CITIES, REGIONS } from './map.js';
import { Texts } from './texts.js';
import { Sounds, MAX_BYTES } from './sounds.js';
import { Shop } from './shop.js';
import { Loot } from './loot.js';
import { Matches } from './matches.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = +process.env.PORT || 8080;
const ADMIN_KEY = process.env.ADMIN_KEY || '';
const MAX_PLAYERS = +process.env.MAX_PLAYERS || 150;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const CLIENT = path.join(__dirname, '..', 'client');
const VERSION = '2.6.2';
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

import { RULES, BAL, xpForLevel, levelOf } from './defs.js';
if (process.env.DEV_RICH) RULES.startRes = { f: 9999, w: 9999, g: 9999, s: 9999 }; // testing only
// admin settings (survive updates): server/data/settings.json, previous version kept as settings.bak.json
const SETTINGS_FILE = path.join(DATA, 'settings.json');
const SETTINGS_DEFAULT = { autoWeather: false, donateUrl: 'https://www.kisa.ge/donate/ezpz', serverEvMin: 60, adClient: '', adTest: true, adBoxDay: 3, adRespDay: 3 };
let SETTINGS = { ...SETTINGS_DEFAULT };
try { SETTINGS = { ...SETTINGS_DEFAULT, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) }; } catch { }
function saveSettings() {
  try { if (fs.existsSync(SETTINGS_FILE)) fs.copyFileSync(SETTINGS_FILE, path.join(DATA, 'settings.bak.json')); fs.writeFileSync(SETTINGS_FILE, JSON.stringify(SETTINGS, null, 1)); } catch (e) { console.error('settings not saved', e); }
}
// Google sign-in (the client id is public; it must list https://12.gez.ge as an allowed origin)
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '120927467478-c9u1oo7nvp8no1ol4hfmogpmn7imemte.apps.googleusercontent.com';
const GOOGLE_TEST = process.env.GOOGLE_TEST === '1';       // tests only: accepts "test|sub|email" instead of a real Google token
const ALLOW_PASSWORD = process.env.ALLOW_PASSWORD === '1'; // tests only: the old name + password login
async function verifyGoogle(cred) {
  cred = String(cred || '');
  if (GOOGLE_TEST && cred.startsWith('test|')) { const [, sub, email] = cred.split('|'); return sub ? { sub, email: (email || '').toLowerCase() } : null; }
  if (cred.length < 20 || cred.length > 4096) return null;
  try {
    const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(cred), { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const t = await r.json();
    if (t.aud !== GOOGLE_CLIENT_ID || !['accounts.google.com', 'https://accounts.google.com'].includes(t.iss) || +t.exp * 1000 < Date.now() || !t.sub) return null;
    return { sub: String(t.sub), email: t.email_verified === 'true' || t.email_verified === true ? String(t.email || '').toLowerCase() : '' };
  } catch (e) { console.error('google check', e.message); return null; }
}
// 2.0 „12 სამეფო“: a fresh start once — the old world and accounts are kept aside as *-v1.json, never loaded again
if (!SETTINGS.v2) {
  for (const f of [WORLD_FILE, HOF_FILE]) try { if (fs.existsSync(f)) fs.renameSync(f, f.replace(/\.json$/, '-v1.json')); } catch (e) { console.error(e); }
  SETTINGS.v2 = true; saveSettings();
}
// 2.1: two servers (GEO 1, GEO 2) in one process; accounts (coins, cosmetics, boxes, titles, name) are shared
let game = null; // the world being handled right now — always set with use(W) first
const WORLDS = (process.env.WORLDS || 'geo1,geo2').split(',').map((id, i) => ({ id, name: 'GEO ' + (i + 1), file: path.join(DATA, `world-${id}.json`), hof: path.join(DATA, `halloffame-${id}.json`), game: new Game() }));
const WMAP = new Map(WORLDS.map(w => [w.id, w]));
const use = (W) => { game = W.game; return W; };
const MAX_PER_WORLD = +process.env.MAX_PER_WORLD || 20;
for (const W of WORLDS) W.game.settings = SETTINGS;
use(WORLDS[0]);
const TEXTS = await new Texts(DATA).load(); // the admin's own texts (Admin → თარგმანი)
const SOUNDS = new Sounds(DATA, CLIENT); // the admin's own recordings (Admin → ხმები)
const SHOP = new Shop(DATA); for (const W of WORLDS) W.game.shop = SHOP;   // coin shop (Admin → მაღაზია)
const LOOT = new Loot(DATA); for (const W of WORLDS) W.game.loot = LOOT;   // loot boxes (Admin → ყუთები)
const MATCHES = new Matches({ max: +process.env.MAX_MATCHES || 20 }); // custom games (მატჩები)
// the old single-world save becomes GEO 1
try { if (!fs.existsSync(WORLDS[0].file) && fs.existsSync(WORLD_FILE)) fs.renameSync(WORLD_FILE, WORLDS[0].file); if (!fs.existsSync(WORLDS[0].hof) && fs.existsSync(HOF_FILE)) fs.renameSync(HOF_FILE, WORLDS[0].hof); } catch (e) { console.error(e); }
const ACC_FILE = path.join(DATA, 'accounts.json');
const ACC = new Map(); let nextAcc = 1;
try { const a = JSON.parse(fs.readFileSync(ACC_FILE, 'utf8')); nextAcc = a.next || 1; for (const x of a.list) ACC.set(x.id, x); } catch { }
const migrateShards = (x) => { if (!x || !('shards' in x)) return; const n = Math.max(0, x.shards | 0); if (n) { x.coins = (x.coins || 0) + n * BAL.shardToCoins; console.log(`[2.3] ${x.name}: ${n} shards → ${n * BAL.shardToCoins} coins`); } delete x.shards; }; // ნამსხვრევი removed: owners get coins
for (const x of ACC.values()) migrateShards(x);
for (const W of WORLDS) {
  use(W);
  if (fs.existsSync(W.file)) {
    try { game.load(JSON.parse(fs.readFileSync(W.file, 'utf8'))); console.log(W.name, 'loaded:', game.players.size, 'players,', game.ents.size, 'entities'); }
    catch (e) { console.error('could not load', W.name, e); }
  }
  { const r = wipeRule(W); if (!r) game.wipeAt = 0; else if (!game.wipeAt || game.wipeAt < Date.now()) game.wipeAt = nextWipe(); } // 2.3: GEO 2 never resets
  if (!game.capital) game.setupCapital(); // Tbilisi, the NPC capital
  game.worldId = W.id;
  for (const q of game.players.values()) if ('shards' in q) delete q.shards;
}
for (const W of WORLDS.slice(1)) for (const k of ['sugg', 'suggId', 'annQueue']) // one ideas box and one announcement queue for all servers
  Object.defineProperty(W.game, k, { get: () => WORLDS[0].game[k], set: (v) => { WORLDS[0].game[k] = v; }, configurable: true });
for (const W of WORLDS) for (const p of [...W.game.players.values()]) { // link each town to its account (an older save makes the accounts)
  if (p.sys) continue;
  let a = ACC.get(p.id); if (!a) { a = { id: p.id }; ACC.set(p.id, a); }
  Game.linkAccount(p, a); nextAcc = Math.max(nextAcc, p.id + 1);
}
const TOKENS = new Map(); for (const a of ACC.values()) if (a.token) TOKENS.set(a.token, a);
function newAccount(name) {
  const id = nextAcc++, a = { id, name, token: crypto.randomBytes(18).toString('base64url'), color: COLORS[(id - 1) % COLORS.length] };
  ACC.set(id, a); TOKENS.set(a.token, a); return a;
}
const accByName = (n) => { n = String(n || '').toLowerCase(); for (const a of ACC.values()) if ((a.name || '').toLowerCase() === n) return a; return null; };
for (const W of WORLDS) W.game.nameTaken = (n) => !!accByName(n); // shop rename: names are unique across servers
use(WORLDS[0]);
// admin account: name + password hash live in server/admin.json, which is never published
let ADMIN = null; // looked for next to the server, then in the data folder (which updates never touch)
for (const f of [path.join(__dirname, 'admin.json'), path.join(DATA, 'admin.json')]) { try { ADMIN = JSON.parse(fs.readFileSync(f, 'utf8')); break; } catch { } }
if (ADMIN) { try { fs.writeFileSync(path.join(DATA, 'admin.json'), JSON.stringify(ADMIN)); } catch { } } // keep a copy that survives updates
const isAdminName = (n) => !!ADMIN && !!ADMIN.name && String(n || '').trim().toLowerCase() === ADMIN.name.toLowerCase();
const isAdminEmail = (e) => !!ADMIN && !!ADMIN.email && !!e && e === String(ADMIN.email).toLowerCase();
function ensureAdmin() { // the old password admin (local tests); with Google the admin is whoever signs in with ADMIN.email
  if (!ADMIN || !ADMIN.name || !ADMIN.pass || !ALLOW_PASSWORD) return;
  const a = accByName(ADMIN.name) || newAccount(ADMIN.name);
  a.pass = ADMIN.pass; a.admin = true;
}
ensureAdmin();
const reserved = (n) => /ადმინ|admin/i.test(n); // text-ok: blocks look-alike admin names

function save() {
  if (LOOT._dirty) { LOOT._dirty = false; LOOT.saveLog(); }
  for (const W of WORLDS) { const tmp = W.file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(W.game.serialize())); fs.renameSync(tmp, W.file); }
  const tmp = ACC_FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify({ next: nextAcc, list: [...ACC.values()] })); fs.renameSync(tmp, ACC_FILE);
}

// 2.3 (B7): GEO 1 resets every BAL.wipe.geo1.everyDays days, GEO 2 never. Before a reset the world and the
// accounts are copied to DATA/backups, and every reset is written to DATA/wipes.log.
function wipeRule(W) { return BAL.wipe[W.id] || null; }
function backupWorld(W, why) {
  const dir = path.join(DATA, 'backups'); fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  try { fs.writeFileSync(path.join(dir, `world-${W.id}-${stamp}.json`), JSON.stringify(W.game.serialize())); } catch (e) { console.error('backup failed', e); }
  try { fs.writeFileSync(path.join(dir, `accounts-${stamp}.json`), JSON.stringify({ next: nextAcc, list: [...ACC.values()] })); } catch { }
  for (const pre of [`world-${W.id}-`, 'accounts-']) { // keep only the newest few
    const l = fs.readdirSync(dir).filter(f => f.startsWith(pre)).sort();
    for (const f of l.slice(0, Math.max(0, l.length - BAL.wipe.backupsKept))) try { fs.unlinkSync(path.join(dir, f)); } catch { }
  }
  wipeLog(`${W.name}: backup before ${why}`);
}
function wipeLog(line) { const l = `${new Date().toISOString()} ${line}`; console.log('[wipe]', l); try { fs.appendFileSync(path.join(DATA, 'wipes.log'), l + '\n'); } catch { } }
function doWipe(W = WORLDS[0], why = 'scheduled reset') {
  backupWorld(W, why);
  use(W);
  const ranking = game.wipe();
  game.setWeather('clear', 0); game.weatherNews = null;
  let hof = [];
  try { hof = JSON.parse(fs.readFileSync(W.hof, 'utf8')); } catch { }
  hof.unshift({ endedAt: Date.now(), ranking });
  fs.writeFileSync(W.hof, JSON.stringify(hof.slice(0, 52), null, 1));
  const r = wipeRule(W); game.wipeAt = r ? nextWipe() + (r.everyDays - 7) * 86400e3 : 0; // 14 days: the Monday after next
  game.setupCapital();
  ranking.slice(0, 3).forEach((x, i) => { const w = game.findByName(x.name); if (w) game.giveTitle(w, 's' + (i + 1)); });
  wipeLog(`${W.name}: RESET (${why}). Winner: ${ranking[0]?.name || '-'}. Next: ${game.wipeAt ? new Date(game.wipeAt).toISOString() : 'never'}`);
  ensureAdmin();
  for (const c of clients) if (c.W === W && !c.match) { send(c.ws, { t: 'wipe' }); leaveWorld(c); sendMenu(c); } // players of that server go back to the menu
  use(WORLDS[0]);
  save();
}
function weeklyTitles() { // every Monday: Tbilisi holders and the custom-game champion get their titles (no reset needed)
  for (const W of WORLDS) { use(W); const h = game.capital && game.players.get(game.capital.holder); if (h && !h.sys) game.giveTitle(h, 'tbilisi'); }
  use(WORLDS[0]);
  const all = [...ACC.values()].filter(q => q.cgWeek > 0), best = Math.max(0, ...all.map(q => q.cgWeek));
  for (const q of all) { if (q.cgWeek === best) { q.titles = (q.titles || []).filter(x => x.until > Date.now() && x.t !== 'cg_champ'); q.titles.push({ t: 'cg_champ', until: nextWipe() }); } q.cgWeek = 0; }
  SETTINGS.weekAt = nextWipe(); saveSettings(); wipeLog('weekly titles given');
}

// ---------- HTTP (static client) ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let p = decodeURIComponent(url.pathname);
  if (p.startsWith('/api/')) return void httpApi(p, url, req, res).catch(e => { console.error(e); res.writeHead(500); res.end(); });
  if (p === '/texts.json') return sendText(req, res, 'application/json', JSON.stringify(TEXTS.liveKa()), 'no-cache');
  if (p === '/status') return json(res, { players: ACC.size, online: [...clients].filter(c => c.acc).length, worlds: worldList(), entities: WORLDS.reduce((n, W) => n + W.game.ents.size, 0), wipeAt: WORLDS[0].game.wipeAt, version: VERSION, gid: GOOGLE_CLIENT_ID, ad: SETTINGS.adClient ? { c: SETTINGS.adClient, t: SETTINGS.adTest ? 1 : 0 } : null, node: process.version, wss: wssPort, matches: MATCHES.running(), admin: !!ADMIN, mem: Math.round(process.memoryUsage().rss / 1048576), tickMs: Math.round(tickAvg * 10) / 10, tickMaxMs: Math.round(tickMax) });
  if (p === '/map.json') {
    use(WORLDS[0]);
    if (!mapCache || mapCache.seed !== game.seed) mapCache = { seed: game.seed, body: JSON.stringify({ W, H, map: Buffer.from(game.tiles).toString('base64'), cities: CITIES, regions: REGIONS }) };
    return sendText(req, res, 'application/json', mapCache.body, 'max-age=60');
  }
  if (p === '/audio/index.json') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' }); return res.end(JSON.stringify(SOUNDS.index())); } // own recordings, slot → [[url, volume]]
  if (p === '/admin/sound' && req.method === 'POST') return void soundUpload(url, req, res);
  { const am = /^\/audio\/(voice|music|sfx)\/([\w.-]+)$/.exec(p); if (am) { // own folder (DATA_DIR/audio) first, then client/audio
    const f = SOUNDS.resolve(am[1], am[2]); if (!f) { res.writeHead(404); return res.end(); }
    const st = fs.statSync(f), ext = path.extname(f).toLowerCase();
    res.writeHead(200, { 'Content-Type': { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4' }[ext] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'max-age=86400' });
    return void fs.createReadStream(f).pipe(res);
  } }
  if (p === '/halloffame.json') { let h = '[]'; try { h = fs.readFileSync((WMAP.get(url.searchParams.get('w')) || WORLDS[0]).hof, 'utf8'); } catch { } res.writeHead(200, { 'Content-Type': MIME['.json'] }); return res.end(h); }
  if (p === '/admin/wipe') {
    if (!ADMIN_KEY || url.searchParams.get('key') !== ADMIN_KEY) { res.writeHead(403); return res.end('no'); }
    doWipe(); return json(res, { ok: true });
  }
  let file;
  if (p === '/defs.js') file = path.join(__dirname, 'defs.js');
  else if (p === '/balance.js') file = path.join(__dirname, 'balance.js');
  else { if (p === '/') p = '/index.html'; if (p === '/privacy') p = '/privacy.html'; file = path.join(CLIENT, path.normalize(p).replace(/^(\.\.[\/\\])+/, '')); }
  if (!file.startsWith(CLIENT) && !file.endsWith('defs.js') && !file.endsWith('balance.js')) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    const ext = path.extname(file);
    if (/\.(mp3|wav|ogg|m4a|png|jpg|jpeg|ico|woff2?)$/.test(ext)) { res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'max-age=3600' }); return res.end(data); }
    sendText(req, res, MIME[ext] || 'application/octet-stream', data, 'no-cache');
  });
});

// 2.6: gzip + ETag for text files (the client scripts were sent raw: ~600 KB per first visit). Compressed copies are cached per content hash.
const GZ = new Map();
function sendText(req, res, type, data, cache) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const tag = '"' + crypto.createHash('md5').update(buf).digest('hex').slice(0, 16) + '"';
  const h = { 'Content-Type': type, 'Cache-Control': cache, ETag: tag, Vary: 'Accept-Encoding' };
  if (req.headers['if-none-match'] === tag) { res.writeHead(304, h); return res.end(); }
  if (buf.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    let z = GZ.get(tag); if (!z) { z = zlib.gzipSync(buf, { level: 9 }); if (GZ.size > 200) GZ.clear(); GZ.set(tag, z); }
    res.writeHead(200, { ...h, 'Content-Encoding': 'gzip', 'Content-Length': z.length }); return res.end(z);
  }
  res.writeHead(200, { ...h, 'Content-Length': buf.length }); res.end(buf);
}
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
function newClient(ws, ip) { const c = { ip, ws, p: null, acc: null, W: null, view: [0, 0, 40, 40], msgs: 0, plAt: -1e9, mmAt: -1e9 }; clients.add(c); return c; }
function dropClient(c) {
  if (!clients.delete(c)) return;
  if (c.p && ![...clients].some(o => o.p === c.p)) c.p.online = false;
  if (c.acc && c.acc.cid === c) c.acc.cid = null;
  if (c.mp && ![...clients].some(o => o.mp === c.mp)) c.mp.online = false; // stays in the match; can come back
  if (c.acc && !c.match) { const r = MATCHES.roomOf(c.acc); if (r && r.state === 'lobby' && ![...clients].some(o => o.acc === c.acc)) { MATCHES.leave(c.acc); pushRoom(r); } } // a closed tab leaves the lobby
}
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
    let acc = m.token ? TOKENS.get(String(m.token)) || null : null;
    if (!acc && m.g) { // Google sign-in; a new Google account picks its in-game name first
      if (peek(fails, c.ip, 60e3) >= 20) return send(c.ws, { t: 'err', e: 'tooMany' });
      const gi = await verifyGoogle(m.g);
      if (!gi) { bump(fails, c.ip, 60e3); return send(c.ws, { t: 'err', e: 'gBad' }); }
      for (const a of ACC.values()) if (a.gsub === gi.sub) { acc = a; break; }
      if (!acc) {
        if (m.name === undefined) return send(c.ws, { t: 'needName' });
        const name = cleanName(m.name);
        if (name.length < 2) return send(c.ws, { t: 'err', e: 'badName' });
        if (reserved(name) && !isAdminEmail(gi.email)) return send(c.ws, { t: 'err', e: 'badName' });
        if (accByName(name)) return send(c.ws, { t: 'err', e: 'nameTaken' });
        if (ACC.size >= MAX_PLAYERS * 20) return send(c.ws, { t: 'err', e: 'full' });
        if (bump(signups, c.ip, 3600e3) > SIGNUPS_PER_HOUR) return send(c.ws, { t: 'err', e: 'tooMany' });
        acc = newAccount(name); acc.gsub = gi.sub;
        save();
      }
      acc.admin = isAdminEmail(gi.email); // the email itself is not stored
    }
    if (!acc && ALLOW_PASSWORD && m.name) { // name + password login (tests and bots only)
      const name = cleanName(m.name), pass = String(m.pass || '');
      if (name.length < 2) return send(c.ws, { t: 'err', e: 'badName' });
      if (pass.length < 4 || pass.length > 64) return send(c.ws, { t: 'err', e: 'shortPass' });
      if (isAdminName(name)) ensureAdmin();
      acc = accByName(name);
      if (acc) { if (acc.pass && !(await checkPass(pass, acc.pass))) { bump(fails, c.ip, 60e3); return send(c.ws, { t: 'err', e: 'badPass' }); } if (!acc.pass) acc.pass = await hashPass(pass); }
      else {
        if (reserved(name)) return send(c.ws, { t: 'err', e: 'badName' });
        if (bump(signups, c.ip, 3600e3) > SIGNUPS_PER_HOUR) return send(c.ws, { t: 'err', e: 'tooMany' });
        const ph = await hashPass(pass); if (accByName(name)) return send(c.ws, { t: 'err', e: 'badPass' });
        acc = newAccount(name); acc.pass = ph;
      }
    }
    if (!acc) return send(c.ws, { t: 'err', e: 'gNeed' });
    if (acc.banned) return send(c.ws, { t: 'err', e: 'banned' });
    for (const o of clients) if (o !== c && o.acc === acc) o.ws.close(4001, 'replaced');
    c.acc = acc; c.p = null; c.W = null;
    const room = MATCHES.roomOf(acc);
    if (room && room.state === 'run') return attachMatch(c, acc, room); // back into the running match after a disconnect
    if (m.w && WMAP.has(String(m.w))) return enterWorld(c, WMAP.get(String(m.w)), String(m.region || ''));
    return sendMenu(c);
  }
  if (!c.acc) return;
  if (m.t === 'enter') { const W = WMAP.get(String(m.w || '')); if (W && !c.match) enterWorld(c, W, String(m.region || '')); return; }
  if (m.t === 'toMenu') { if (!c.match) { leaveWorld(c); sendMenu(c); } return; }
  if (!c.W && !c.match) { // on the menu screen
    if (m.t[0] === 'm' && m.t.length > 1 && m.t[1] === m.t[1].toUpperCase()) return matchCmd(c, c.acc, m);
    if (m.t === 'menu') return sendMenu(c);
    return;
  }
  use(c.W || WORLDS[0]);
  const p = c.p || (c.match ? c.acc : null);
  if (!p) return;
  const G = worldOf(c), gp = c.match && c.mp ? c.mp : p; // gameplay goes to the world the client is in
  if (c.match && ['trade', 'offer', 'acceptOffer', 'cancelOffer', 'invite', 'teamAccept', 'teamLeave', 'respawn', 'buy', 'fireworks', 'boxOpen', 'boxPick'].includes(m.t)) return reply(c, { err: 'mNotHere' });
  if (m.t[0] === 'm' && m.t.length > 1 && m.t[1] === m.t[1].toUpperCase() && m.t !== 'me' && m.t !== 'mkt' && m.t !== 'minefill') return matchCmd(c, c.acc, m);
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
    case 'rc': reply(c, G.cmdRightClick(gp, m.ids, +m.x, +m.y, m.target | 0, m.f | 0)); break;
    case 'rock': reply(c, G.cmdRockUpgrade(gp, m.id | 0)); break;
    case 'bell': reply(c, G.cmdBell(gp, m.id | 0)); break;
    case 'truce': reply(c, G.cmdTruce(gp, m.id | 0)); break;
    case 'equip': reply(c, game.cmdEquip(p, String(m.kind || ''), m.item ? String(m.item) : null)); sendMe(c, p); break;
    case 'shopReq': reply(c, game.cmdShopReq(p, String(m.item || ''))); sendMe(c, p); break;
    case 'buy': reply(c, game.cmdBuy(p, String(m.item || ''), String(m.arg || '').slice(0, 200), !!m.shards)); sendMe(c, p); break;
    case 'ad': reply(c, game.cmdAd(p)); break;
    case 'adReward': { // the player watched a rewarded ad (Google's adBreak reported it)
      if (!SETTINGS.adClient) { reply(c, { err: 'adsOff' }); break; }
      const day = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10); // Tbilisi day
      if (!p.adDay || p.adDay.d !== day) p.adDay = { d: day, box: 0, resp: 0 };
      if (m.k === 'box') {
        if (p.adDay.box >= (SETTINGS.adBoxDay | 0)) { reply(c, { err: 'adLimit' }); break; }
        p.adDay.box++; game.giveBox(p, LOOT.sourceType('ad'), 'ad'); reply(c, { ack: 'adBox' });
      } else if (m.k === 'resp') {
        if (!p.defeated || p.adBonus) break;
        if (p.adDay.resp >= (SETTINGS.adRespDay | 0)) { reply(c, { err: 'adLimit' }); break; }
        p.adDay.resp++; p.adBonus = 1; reply(c, { ack: 'adResp' });
      }
      sendMe(c, p); break;
    }
    case 'sugg': reply(c, game.cmdSuggest(p, String(m.kind || ''), m.text)); send(c.ws, { t: 'suggList', ...game.suggFor(p) }); break;
    case 'suggList': send(c.ws, { t: 'suggList', ...game.suggFor(p) }); break;
    case 'like': game.cmdLike(p, m.id | 0); send(c.ws, { t: 'suggList', ...game.suggFor(p) }); break;
    case 'suggHide': game.cmdSuggHide(p, m.id | 0); send(c.ws, { t: 'suggList', ...game.suggFor(p) }); break;
    case 'me': sendMe(c, p); break;
    case 'adm': if (p.admin) adminCmd(c, p, m); break;
    case 'build': reply(c, G.cmdBuild(gp, m.ids, String(m.type), +m.x, +m.y, !!m.q)); break;
    case 'train': reply(c, G.cmdTrain(gp, m.id | 0, String(m.type), m.n | 0 || 1)); break;
    case 'unload': reply(c, G.cmdUnload(gp, Array.isArray(m.ids) ? m.ids.slice(0, 200) : [])); break;
    case 'minefill': reply(c, G.cmdMineFill(gp, m.id | 0)); break;
    case 'amove': reply(c, G.cmdAttackMove(gp, Array.isArray(m.ids) ? m.ids.slice(0, 200) : [], +m.x, +m.y)); break;
    case 'repeat': reply(c, G.cmdRepeat(gp, m.id | 0, m.type ? String(m.type) : null)); break;
    case 'line': reply(c, G.cmdBuildLine(gp, m.ids, String(m.type), m.tiles, !!m.q)); break;
    case 'research': reply(c, G.cmdResearch(gp, m.id | 0, String(m.tech))); break;
    case 'surrender': if (!gp.defeated) G.cmdSurrender(gp); break;
    case 'auto': reply(c, G.cmdAuto(gp, m.ids, String(m.r))); break;
    case 'card': reply(c, G.cmdPickCard(gp, m.i | 0)); break;
    case 'stance': reply(c, G.cmdStance(gp, m.ids, m.s)); break;
    case 'insp': { const r = G.inspect(m.id | 0); if (r) send(c.ws, { t: 'insp', ...r }); break; }
    case 'tile': { const x = m.x | 0, y = m.y | 0; if (x >= 0 && y >= 0 && x < W && y < H) send(c.ws, { t: 'tile', x, y, tt: G.tiles[y * W + x], n: G.res[y * W + x], own: G.moatOwner[y * W + x] === gp.id ? 1 : 0 }); break; }
    case 'delTile': reply(c, G.cmdDelTile(gp, m.x, m.y)); break;
    case 'light': reply(c, G.cmdLight(gp, m.id, m.on)); break;
    case 'dragon': reply(c, G.cmdDragon(gp, m.id, m.a)); break;
    case 'dragonLine': reply(c, G.cmdDragonLine(gp, m.id, m.x1, m.y1, m.x2, m.y2)); break;
    case 'tunnelExit': reply(c, G.cmdTunnelExit(gp, m.id, m.x, m.y)); break; // 2.5 გვირაბი
    case 'banner': reply(c, G.cmdBanner(gp, m.id, m.text)); break; // #12: how much is left here
    case 'invite': reply(c, game.cmdInvite(p, m.name)); break;
    case 'moveDeco': reply(c, game.cmdMoveDeco(p, m.id, m.x, m.y)); break;
    case 'giftDeco': { const r = game.cmdGiftDeco(p, m.to, m.d); reply(c, r); if (r && r.ack) sendMe(c, p); break; }
    case 'teamAccept': reply(c, game.cmdTeamAccept(p)); break;
    case 'teamLeave': game.leaveTeam(p); reply(c, { ack: 'team' }); break;
    case 'trade': { const r = game.cmdMarket(p, m); reply(c, r); send(c.ws, { t: 'mkt', ...game.marketView(p) }); break; }
    case 'offer': { const r = game.cmdOffer(p, m); reply(c, r); send(c.ws, { t: 'mkt', ...game.marketView(p) }); break; }
    case 'acceptOffer': { const r = game.cmdAcceptOffer(p, m.id | 0); reply(c, r); send(c.ws, { t: 'mkt', ...game.marketView(p) }); break; }
    case 'cancelOffer': { const r = game.cmdCancelOffer(p, m.id | 0); reply(c, r); send(c.ws, { t: 'mkt', ...game.marketView(p) }); break; }
    case 'mkt': send(c.ws, { t: 'mkt', ...game.marketView(p) }); break;
    case 'boxOpen': { const r = game.cmdBoxOpen(p, m.i == null ? -1 : m.i | 0); if (r.err) reply(c, r); else if (r.boxResult) send(c.ws, { t: 'boxResult', ...r.boxResult }); else send(c.ws, { t: 'box', ...r }); sendMe(c, p); break; }
    case 'boxPick': { const r = game.cmdBoxPick(p, m.i | 0); if (r) send(c.ws, { t: 'boxResult', ...r.boxResult }); sendMe(c, p); break; }
    case 'fireworks': reply(c, game.cmdFireworks(p)); sendMe(c, p); break;
    case 'instant': reply(c, G.cmdInstant(gp, m.id | 0)); break;
    case 'cancel': G.cmdCancel(gp, m.id | 0); break;
    case 'rally': G.cmdSetRally(gp, m.id | 0, +m.x, +m.y); break;
    case 'sign': G.cmdSign(gp, m.id | 0, m.text); break;
    case 'stop': G.cmdStop(gp, m.ids); break;
    case 'del': G.cmdDelete(gp, m.id | 0); break;
    case 'respawn': if (p.defeated) { if (game.spawnPlayer(p, String(m.region || ''))) send(c.ws, { t: 'home', home: p.home }); } break;
    case 'chat': {
      const text = String(m.text || '').slice(0, 140).trim();
      if (!text || Date.now() - (c.lastChat || 0) < 1000) break;
      c.lastChat = Date.now();
      const ch = m.ch === 'team' || m.ch === 'pm' ? m.ch : 'all';
      const msg = { t: 'chat', from: p.name, color: c.match ? gp.color : p.color, text, pid: c.match ? gp.id : p.id, ch, nc: p.nameCol || undefined };
      const sameWorld = (o) => (o.match || null) === (c.match || null) && (c.match || o.W === c.W);
      { const sm = /^:s(\d{1,2}):$/.exec(text); if (sm) { if (!(p.owned || []).includes('stickers')) { send(c.ws, { t: 'r', err: 'notOwned' }); break; } msg.sticker = +sm[1]; } }
      if (ch === 'team') { // only your team (allied players)
        if (!gp.team) { send(c.ws, { t: 'r', err: 'noTeam' }); break; }
        for (const o of clients) if (o.p && sameWorld(o) && (c.match ? o.mp && o.mp.team === gp.team : o.p.team === p.team)) send(o.ws, msg);
      } else if (ch === 'pm') { // private: to one player by name
        const name = String(m.to || '').trim().toLowerCase();
        const to = accByName(name) || [...game.players.values()].find(q => !q.sys && q.name.toLowerCase() === name); // any server
        if (!to) { send(c.ws, { t: 'r', err: 'noSuchPlayer' }); break; }
        if (to.id === p.id) break;
        let sent = false;
        for (const o of clients) if (o.acc && o.acc.id === to.id) { send(o.ws, { ...msg, to: to.name }); sent = true; }
        if (!sent) { send(c.ws, { t: 'r', err: 'notOnline' }); break; }
        send(c.ws, { ...msg, to: to.name });
      } else for (const o of clients) if (sameWorld(o)) send(o.ws, msg);
      break;
    }
  }
}
// the world a client sees: the public world, or the match it is playing in
function worldOf(c) { return c.match && c.match.state !== 'lobby' ? c.match.game : game; }
function worldList() { return WORLDS.map(W => ({ id: W.id, name: W.name, max: MAX_PER_WORLD, wipeAt: W.game.wipeAt || 0, wipeDays: wipeRule(W) ? wipeRule(W).everyDays : 0, n: [...W.game.players.values()].filter(q => !q.sys && !q.defeated).length, on: [...clients].filter(o => o.W === W).length })); }
function sendMenu(c) { // the screen after login: GEO 1 / GEO 2 / matches
  const a = c.acc; c.p = null; c.W = null; c.match = null; c.mp = null;
  const room = MATCHES.roomOf(a);
  send(c.ws, { t: 'menu', name: a.name, token: a.token, you: a.id, adm: a.admin ? 1 : 0, coins: a.coins || 0, worlds: worldList().map(w => ({ ...w, mine: !!(WMAP.get(w.id).game.players.get(a.id) && !WMAP.get(w.id).game.players.get(a.id).defeated) })), room: room ? MATCHES.view(room) : null, tr: TEXTS.liveKa(), donateUrl: SETTINGS.donateUrl });
}
function leaveWorld(c) {
  if (c.p && ![...clients].some(o => o !== c && o.p === c.p)) c.p.online = false;
  c.p = null; c.W = null;
}
function enterWorld(c, W, region) { // play on one server: this account's town there
  const a = c.acc; use(W);
  const has = W.game.players.get(a.id), towns = [...W.game.players.values()].filter(q => !q.sys && !q.defeated).length;
  if ((!has || has.defeated) && towns >= MAX_PER_WORLD && !a.admin) { if (!c.W && !c.match) sendMenu(c); return send(c.ws, { t: 'err', e: 'wFull' }); }
  if (c.W && c.W !== W) leaveWorld(c);
  const p = W.game.playerFor(a);
  if (p.defeated && !W.game.spawnPlayer(p, region)) return send(c.ws, { t: 'err', e: 'full' });
  c.W = W; c.p = p; p.online = true; W.game.dailyLogin(p); a.lastW = W.id;
  sendInit(c, p); sendMe(c, p);
}
function sendInit(c, p) { // (re)enter the public world
  c.match = null; c.mp = null; c.plAt = c.mmAt = -1e9; c.evBuf = c.tcBuf = null;
  send(c.ws, {
      t: 'init', you: p.id, token: p.token, name: p.name, W, H,
      map: Buffer.from(game.tiles).toString('base64'), cities: CITIES, regions: REGIONS, wipeAt: game.wipeAt, home: p.home,
      alog: (p.alog || []).slice(0, 30), srv: c.W ? c.W.id : '', srvName: c.W ? c.W.name : '', players: playerList(), ex: p.explored ? Game.packBits(p.explored) : '', all: p.seeAll ? 1 : 0, adm: p.admin ? 1 : 0, evt: game.event ? [game.event.k, Math.round((game.event.until - Date.now()) / 1000)] : null,
      cap: capView(), wx: [game.wx.k, game.wx.ang], donateUrl: SETTINGS.donateUrl, tr: TEXTS.liveKa(), inv: game.boss ? { spots: (game.boss.homes || [game.boss.home]).map(h => [h[0], h[1]]), region: game.boss.region } : null,
  });
  game.updateVision(new Set([...clients].filter(o => o.p && !o.match && o.W === c.W).map(o => o.p.id)));
}
function attachMatch(c, p, r) { // play in a match: its own world, own player
  const g = r.game, mp = g.players.get(r.byAcc.get(p.id)); if (!mp) return sendInit(c, p);
  c.match = r; c.mp = mp; c.plAt = c.mmAt = -1e9; c.evBuf = c.tcBuf = null; mp.online = true;
  send(c.ws, {
    t: 'init', you: mp.id, token: p.token, name: p.name, W, H, map: Buffer.from(g.tiles).toString('base64'), cities: CITIES, regions: REGIONS, wipeAt: 0, home: mp.home,
    players: playerList(g), ex: '', all: 0, adm: p.admin ? 1 : 0, evt: null, wx: ['clear', 0], donateUrl: SETTINGS.donateUrl, tr: TEXTS.liveKa(), inv: null,
    match: { id: r.id, mode: r.set.mode, set: r.set, bounds: r.bounds || null, ...MATCHES.status(r, mp) },
  });
}
// ---------- custom games: lobby commands ----------
function roomClients(r) { const ids = new Set(r.players.map(x => x.acc.id)); return [...clients].filter(o => o.acc && ids.has(o.acc.id)); }
function pushRoom(r) { const v = MATCHES.view(r); for (const o of roomClients(r)) send(o.ws, { t: 'room', room: v }); }
function matchCmd(c, p, m) {
  let r;
  switch (m.t) {
    case 'mList': send(c.ws, { t: 'rooms', list: MATCHES.list(), mine: (MATCHES.roomOf(p) || {}).id || 0 }); return;
    case 'mCreate': r = MATCHES.create(p, m.s || {}); break;
    case 'mJoin': r = MATCHES.join(p, m.code, m.pass); break;
    case 'mMe': r = MATCHES.me(p, m.f || {}); break;
    case 'mSet': r = MATCHES.hostSet(p, m.s || {}); break;
    case 'mKick': r = MATCHES.kick(p, m.pid | 0); if (r.kicked) for (const o of clients) if (o.acc === r.kicked) send(o.ws, { t: 'room', room: null, kicked: 1 }); break;
    case 'mLeave': { const was = MATCHES.roomOf(p); if (was && was.state === 'run') { const mp = was.game.players.get(was.byAcc.get(p.id)); if (mp && !mp.defeated) was.game.cmdSurrender(mp); } MATCHES.leave(p); send(c.ws, { t: 'room', room: null }); if (was && was.state === 'lobby') pushRoom(was); if (c.match) { c.match = null; c.mp = null; sendMenu(c); } return; }
    case 'mStart': r = MATCHES.start(p); if (r.room) { for (const o of roomClients(r.room)) { leaveWorld(o); attachMatch(o, o.acc, r.room); } return; } break;
    case 'mBack': if (c.match) { c.match = null; c.mp = null; sendMenu(c); } return; // after the results: back to the menu
    case 'mRoom': { const rr = MATCHES.roomOf(p); send(c.ws, { t: 'room', room: rr ? MATCHES.view(rr) : null }); return; }
    default: return;
  }
  if (r.err) return send(c.ws, { t: 'r', err: r.err });
  pushRoom(r.room);
}
function adLeft(p) { const day = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10), d = p.adDay && p.adDay.d === day ? p.adDay : { box: 0, resp: 0 }; return SETTINGS.adClient ? [Math.max(0, (SETTINGS.adBoxDay | 0) - d.box), Math.max(0, (SETTINGS.adRespDay | 0) - d.resp), p.adBonus ? 1 : 0] : null; }
function reply(c, r) { if (r) send(c.ws, { t: 'r', ...r }); }

function garView(p, G = game) { const o = {}; for (const id of G.bset(p)) { const e = G.ents.get(id); if (e && e.gar && e.gar.length) o[id] = e.gar.length; } return o; }
// active power-ups and own events for the top bar: [kind, seconds left, percent]
function puView(p, G = game) {
  const now = Date.now(), out = [];
  for (const [k, a] of Object.entries(p.pu || {})) if (a.until > now) out.push([k, Math.round((a.until - now) / 1000), a.pct]);
  if ((p.festUntil || 0) > now) out.push(['fest', Math.round((p.festUntil - now) / 1000), p.festPct]);
  if ((p.fairUntil || 0) > now) out.push(['fair', Math.round((p.fairUntil - now) / 1000), p.fairPct]);
  if (G.feast && G.feast.until > now) out.push(['feast', Math.round((G.feast.until - now) / 1000), G.feast.pct]);
  if (p.shieldWait) out.push(['shieldWait', 0, p.shieldWait]);
  if (p.raid) out.push(['raid', Math.round((p.raid.until - now) / 1000), p.raid.ids.filter(id => G.ents.has(id)).length]);
  return out;
}
function sendMe(c, p) {
  send(c.ws, { t: 'me', owned: p.owned || [], look: p.look || {}, vip: Math.max(0, (p.vipUntil || 0) - Date.now()), req: p.shopReq ? p.shopReq.item : null, coins: p.coins || 0, ads: RULES.adsOn, adLeft: adLeft(p), donateUrl: SETTINGS.donateUrl,
    cat: SHOP.pub(), bought: p.bought || {}, nameCol: p.nameCol || null, fw: p.fireworks || 0, decoExtra: p.decoExtra || 0, townName: p.townName || '',
    boxes: (p.boxes || []).map(b => [b.t, b.src, b.at]), daily: game.dailyLeft(p), pending: p.boxPending ? p.boxPending.list.length : 0, pendingT: p.boxPending ? p.boxPending.t : '', loot: LOOT.pub(), streak: p.streak || 0, pity: (p.pity || {}).n || 0, pityN: LOOT.settings.pityN,
    serverEvLeft: Math.max(0, (game.serverEvAt || 0) + SETTINGS.serverEvMin * 60e3 - Date.now()) });
}
// Admin → ხმები upload: POST /admin/sound?kind=sfx&slot=chop&name=file.mp3, body = the file, header x-token = the admin's session
function soundUpload(url, req, res) {
  const done = (code, o) => { if (!res.headersSent) { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); } };
  const tok = String(req.headers['x-token'] || ''), p = TOKENS.get(tok) || null;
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
function adminLog(c, line) { const l = `${new Date().toISOString()} ${c.acc ? c.acc.name : '?'}: ${line}`; console.log('[admin]', l); try { fs.appendFileSync(path.join(DATA, 'adminlog.log'), l + '\n'); } catch { } }
function adminCmd(c, p, m) {
  const who = m.pid ? game.players.get(m.pid | 0) : null;
  const ok = (msg) => send(c.ws, { t: 'r', ack: 'adm', msg2: msg });
  switch (m.a) {
    case 'ann': { const text = String(m.text || '').slice(0, 200).trim(); if (text) for (const o of clients) send(o.ws, { t: 'ann', text }); break; }
    case 'kick': if (who && !who.admin) { for (const o of clients) if (o.acc && o.acc.id === who.id) o.ws.close(4003, 'kicked'); ok('kick'); } break;
    case 'ban': if (who && !who.admin) { who.banned = true; for (const o of clients) if (o.acc && o.acc.id === who.id) o.ws.close(4003, 'banned'); ok('ban'); } break;
    case 'unban': if (who) { who.banned = false; ok('unban'); } break;
    case 'xp': if (who) { // 2.3 (D12): view / set / add / remove XP or set the level; every change is logged
      const before = [who.xp || 0, who.lvl || 0];
      if (m.op === 'lvl') who.xp = xpForLevel(Math.max(0, Math.min(BAL.xp.maxLevel, m.v | 0)));
      else if (m.op === 'set') who.xp = Math.max(0, Math.min(1e9, Math.floor(+m.v || 0)));
      else if (m.op === 'add') who.xp = Math.max(0, Math.min(1e9, (who.xp || 0) + Math.floor(+m.v || 0)));
      who.lvl = levelOf(who.xp || 0);
      adminLog(c, `${c.W ? c.W.name : ''} XP ${who.name}: ${before[0]} (L${before[1]}) → ${who.xp} (L${who.lvl}) [${m.op} ${m.v}]`); ok('xp'); send(c.ws, { t: 'admXp', id: who.id, xp: who.xp, lvl: who.lvl });
    } break;
    case 'rwReset': if (who) { // reset reward usages: lighthouse free hour and free dragon flights, dragon rest
      const before = `lighthouse ${Math.floor((who.lhSec || 0) / 60)} min, dragon ${who.dragonUses || 0} flights`;
      who.lhSec = 0; who.dragonUses = 0; for (const id of game.bset(who)) { const b = game.ents.get(id); if (b && b.type === 'dragonnest') b.cdUntil = 0; }
      adminLog(c, `${c.W ? c.W.name : ''} rewards reset ${who.name} (was ${before})`); ok('rwReset');
    } break;
    case 'admLog': { let l = ''; try { l = fs.readFileSync(path.join(DATA, 'adminlog.log'), 'utf8'); } catch { } send(c.ws, { t: 'admLog', text: l.split('\n').slice(-60).join('\n') }); break; }
    case 'players': send(c.ws, { t: 'admPlayers', list: [...game.players.values()].filter(q => !q.sys).map(q => ({ id: q.id, name: q.name, xp: Math.floor(q.xp || 0), lvl: q.lvl || 0, lh: Math.floor((q.lhSec || 0) / 60), du: q.dragonUses || 0, on: q.online ? 1 : 0, ban: q.banned ? 1 : 0, g: Math.floor(q.res.g), f: Math.floor(q.res.f), w: Math.floor(q.res.w), s: Math.floor(q.res.s), coins: q.coins || 0, towns: q.tcCount || 0, home: q.home, team: q.team || 0, admin: q.admin ? 1 : 0, prot: Math.round(game.protLeft(q) / 60000) })),
      stat: { worlds: worldList(), here: c.W ? c.W.name : '', online: [...clients].filter(o => o.acc).length, players: game.players.size, ents: game.ents.size, tickMs: Math.round(tickAvg * 10) / 10, tickMaxMs: Math.round(tickMax), mem: Math.round(process.memoryUsage().rss / 1048576), version: VERSION, wx: game.wx.k, wxLeft: game.wx.until ? Math.max(0, Math.round((game.wx.until - Date.now()) / 60000)) : -1, autoWeather: SETTINGS.autoWeather, donateUrl: SETTINGS.donateUrl, trNew: TEXTS.newCount(), event: game.event ? game.event.k : null, wipeAt: game.wipeAt, ideasNew: (game.sugg || []).filter(x => x.st === 'new').length } }); break;
    case 'coins': if (who) { game.addCoins(who, Math.max(-10000, Math.min(10000, m.n | 0)), 'admin'); ok('coins'); } break;
    case 'suggSet': { const r = game.suggSet(m.id | 0, String(m.st || '')); if (r && r.err) send(c.ws, { t: 'r', err: r.err }); else { ok('sugg'); send(c.ws, { t: 'suggAll', list: (game.sugg || []).map(x => ({ ...x, likes: x.likes.length })) }); } break; }
    case 'suggAll': send(c.ws, { t: 'suggAll', list: (game.sugg || []).map(x => ({ ...x, likes: x.likes.length })) }); break;
    case 'suggDel': { const ids = (Array.isArray(m.ids) ? m.ids : [m.id]).map(x => x | 0); const n = game.suggDel(ids); adminLog(c, `ideas: deleted ${n}`); send(c.ws, { t: 'suggAll', list: (game.sugg || []).map(x => ({ ...x, likes: x.likes.length })) }); break; }
    case 'give': if (who) { for (const k of ['f', 'w', 'g', 's']) who.res[k] = Math.max(0, who.res[k] + Math.max(-1e6, Math.min(1e6, +(m.res || {})[k] || 0))); ok('give'); } break;
    case 'see': p.seeAll = !p.seeAll; send(c.ws, { t: 'seeAll', v: p.seeAll ? 1 : 0 }); break;
    case 'save': save(); ok('save'); break;
    case 'restart': ok('restart'); setTimeout(shutdown, 500); break;
    case 'wipe': { const W = c.W || WORLDS[0]; doWipe(W, 'admin ' + (c.acc && c.acc.name)); ok('wipe'); break; } // resets the server the admin is on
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
    case 'mAdm': send(c.ws, { t: 'mAdm', list: MATCHES.list() }); break;
    case 'mClose': { const r = MATCHES.close(m.id | 0); if (r) { for (const o of [...clients].filter(o => o.match === r)) { send(o.ws, { t: 'mEnd', res: r.results }); } ok('saved'); } send(c.ws, { t: 'mAdm', list: MATCHES.list() }); break; }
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
    case 'adSet': {
      const ac = String(m.client || '').trim();
      if (ac && !/^ca-pub-\d{10,20}$/.test(ac)) { send(c.ws, { t: 'r', err: 'badAdId' }); break; }
      SETTINGS.adClient = ac; SETTINGS.adTest = !!m.test; SETTINGS.adBoxDay = Math.max(0, Math.min(10, m.box | 0)); SETTINGS.adRespDay = Math.max(0, Math.min(10, m.resp | 0));
      saveSettings(); ok('saved'); send(c.ws, { t: 'adCfg', c: SETTINGS.adClient, test: SETTINGS.adTest, box: SETTINGS.adBoxDay, resp: SETTINGS.adRespDay }); break;
    }
    case 'adGet': send(c.ws, { t: 'adCfg', c: SETTINGS.adClient, test: SETTINGS.adTest, box: SETTINGS.adBoxDay, resp: SETTINGS.adRespDay }); break;
    case 'donateUrl': { const u = String(m.url || '').trim(); if (/^https:\/\/[^\s<>"']{4,300}$/.test(u)) { SETTINGS.donateUrl = u; saveSettings(); ok('saved'); } else send(c.ws, { t: 'r', err: 'badUrl' }); break; }
    case 'bolt': { // ⚡ lightning destroys one building
      const b = game.ents.get(m.id | 0);
      if (b && b.k === 'b') { game.events.push({ e: 'bolt', x: b.x + b.size / 2, y: b.y + b.size / 2 }); game.removeEnt(b, 0); }
      break;
    }
  }
}
function playerList(G = game) {
  const cities = new Map();
  G.cityOwner.forEach(o => { if (o) cities.set(o, (cities.get(o) || 0) + 1); });
  // leaderboard: glory = gold held, cities = town halls, wins = enemy town halls destroyed
  return [...G.players.values()].sort((a, b) => b.res.g - a.res.g).slice(0, 100)
    .map(p => [p.id, p.name, p.color, Math.floor(p.res.g), p.online ? 1 : 0, p.tcCount || 0, p.tcKills || 0, p.team || 0, cities.get(p.id) || 0, p.sys ? 1 : 0, Math.round(G.protLeft(p) / 1000), p.admin ? 1 : 0, G.titleOf(p), G.lookOf(p)]);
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
    for (const W of WORLDS) {
      use(W);
      game.tick(TICK);
      if (tickN % 5 === 0) game.updateVision(new Set([...clients].filter(c => c.p && c.W === W && !c.match).map(c => c.p.id)));
      if (tickN % 300 === 0) game.updateCities();
      broadcast(W);
    }
    matchTick();
    const ms = performance.now() - t0;
    tickAvg += (ms - tickAvg) * 0.02; tickMax = Math.max(tickMax * 0.999, ms);
    if (ms > 80) { slowTicks++; if (Date.now() - lastSlowLog > 60000) { lastSlowLog = Date.now(); console.warn(`slow ticks in last minute: ${slowTicks}, last ${ms.toFixed(0)} ms, entities ${game.ents.size}`); slowTicks = 0; } }
    for (const W of WORLDS) if (W.game.wipeAt && Date.now() >= W.game.wipeAt) doWipe(W);
    if (Date.now() >= (SETTINGS.weekAt || (SETTINGS.weekAt = nextWipe()))) weeklyTitles();
  }
}, 25);
setInterval(() => { for (const c of clients) c.msgs = 0; }, 1000);
setInterval(save, 60e3);
// protect the whole server: if memory runs away, save and restart cleanly instead of dragging the VPS down
const MEM_LIMIT = (+process.env.MEM_LIMIT_MB || 1400) * 1048576;
setInterval(() => { const m = process.memoryUsage().rss; if (m > MEM_LIMIT) { console.error('memory limit reached', Math.round(m / 1048576), 'MB, restarting'); shutdown(); } }, 10000);
process.on('uncaughtException', (e) => { console.error('uncaught', e && e.stack || e); });
process.on('unhandledRejection', (e) => { console.error('unhandled', e); });

function capView() { const c = game.capital; return c ? [c.x, c.y, c.holder] : null; }
function snapshot(c, G, p, wp, ev, tc, cache, wxNews) { // one client's view of its world (wp = its player there; p = the account)
  const sendPl = tickN - (c.plAt || 0) >= 50, sendMM = tickN - (c.mmAt || 0) >= 30;
  if (sendPl && !cache.pl) cache.pl = playerList(G);
  const [x0, y0, x1, y1] = c.view;
  const msg = {
    t: 's', ts: tickN, e: G.encodeView(wp, c.view),
    r: [Math.floor(wp.res.f), Math.floor(wp.res.w), Math.floor(wp.res.g), Math.floor(wp.res.s)],
    pop: [wp.pop, wp.popCap], prot: Math.max(0, wp.protUntil - Date.now()), dead: wp.defeated || (c.match && wp.out) ? 1 : 0, gl: Math.floor(wp.res.g),
    dc: wp.decayAt ? Math.max(0, wp.decayAt - Date.now()) : 0, fb: wp.freeBuilds || 0, tm: wp.team || 0, cards: wp.cards || [],
    pu: puView(wp, G), inst: wp.instant || 0, fw: p.fireworks || 0, bx: (p.boxes || []).length, al: wp.alarm ? Math.max(0, Math.round((wp.alarm.until - Date.now()) / 1000)) : 0, gr: wp.alarm ? garView(wp, G) : undefined,
    tk: [...wp.tech, ...(wp.researching || []).map(t => '~' + t)].map(t => t[0] === '~' ? -1 - TECH_LIST.indexOf(t.slice(1)) : TECH_LIST.indexOf(t)),
  };
  const allEv = c.evBuf ? c.evBuf.concat(ev) : ev; c.evBuf = null;
  const myEv = allEv.filter(e => e.x >= x0 - 2 && e.x <= x1 + 2 && e.y >= y0 - 2 && e.y <= y1 + 2 && G.seesTile(wp, e.x, e.y));
  if (myEv.length) msg.ev = myEv;
  const allTc = c.tcBuf ? c.tcBuf.concat(tc) : tc; c.tcBuf = null;
  if (allTc.length) msg.tc = allTc;
  if (p.notify) { msg.n = p.notify; p.notify = null; } else if (wp !== p && wp.notify) { msg.n = wp.notify; wp.notify = null; }
  if (wp.notifyBuilt) { msg.nb = wp.notifyBuilt; wp.notifyBuilt = null; }
  if (wp.notifyTrained) { msg.nt = wp.notifyTrained; wp.notifyTrained = null; }
  if (wp.notifyTech) { msg.nr = wp.notifyTech; wp.notifyTech = null; }
  if (wp.notifyHunt) { msg.nh = wp.notifyHunt; wp.notifyHunt = null; }
  if (wp.cardOffers && wp.cardOffers.length) msg.co3 = wp.cardOffers[0];
  if (p.invite && Date.now() - p.invite.at < 10 * 60e3) msg.inv = p.invite.from;
  if (sendPl) { msg.pl = cache.pl; msg.co = G.cityOwner; c.plAt = tickN; }
  if (sendMM) { msg.mm = G.minimap(wp); c.mmAt = tickN; }
  if (wp._rv && (wp._rv.length || c.rvSent)) { msg.rv = wp._rv; c.rvSent = wp._rv.length > 0; }
  if (tickN % 10 === 0 || G.weatherNews) msg.wx = [G.wx.k, Math.round(G.wx.ang * 100) / 100];
  if (tickN % 10 === 0 && wp._idle) msg.idl = wp._idle;
  if (tickN % 10 === 0 && wp._types) msg.uty = wp._types;
  if (tickN % 10 === 0) msg.hh = [...game.players.values()].filter(o => game.lends(o.id, wp)).map(o => o.id); // 2.4 ხელი-ხელს ბანს: whose villagers/boats I may command
  if (tickN % 10 === 0 && game.worldId) { // 2.3: XP, level and level-reward state
    let nest = null; for (const id of game.bset(wp)) { const b = game.ents.get(id); if (b && b.type === 'dragonnest') { nest = b; break; } }
    msg.rw = [Math.floor(wp.xp || 0), wp.lvl || 0, Math.floor(wp.lhSec || 0), wp.dragonUses || 0, nest ? Math.max(0, Math.ceil(((nest.cdUntil || 0) - Date.now()) / 1000)) : 0, nest && nest.fly ? 1 : 0];
  }
  if (wp.exDirty) { msg.ex = Game.packBits(wp.explored); wp.exDirty = false; } // 2.2: a teammate's explored map was merged in
  if (tickN % 10 === 0) msg.cn = [p.coins || 0, p.decoTokens || {}];
  if (G.boss && tickN % 10 === 0) { const b = G.boss, l = G.ents.get(b.lord); msg.bs = [b.k, b.ids.size, l ? Math.round(l.hp / UNITS[l.type].hp * 100) : 0, (G.players.get(b.target) || {}).name || '', b.str, b.retreat ? 1 : 0]; }
  if (G.event && tickN % 10 === 0) { const ev = G.event; msg.evt = [ev.k, Math.max(0, Math.round((ev.until - Date.now()) / 1000)), ev.scores[wp.id] || 0, Object.entries(ev.scores).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, v]) => [(G.players.get(+id) || {}).name || '?', v])]; }
  if (wxNews && G === game) msg.wxn = wxNews;
  if (G === game && tickN % 10 === 0) msg.cap = capView();
  if (c.match && tickN % 10 === 0) msg.mt = MATCHES.status(c.match, wp);
  send(c.ws, msg);
}
function matchTick() { // every running match: its own tick, fog, rules and snapshots
  for (const r of MATCHES.rooms.values()) {
    if (r.state !== 'run') continue;
    const g = r.game, cl = [...clients].filter(o => o.match === r);
    try {
      g.tick(TICK);
      if (tickN % 5 === 0) g.updateVision(new Set(cl.map(o => o.mp.id)));
      if (tickN % 10 === 0) MATCHES.secondTick(r);
    } catch (e) { console.error('match', r.id, e); MATCHES.end(r, [], 'error'); }
    if (r.state === 'over') { for (const o of cl) send(o.ws, { t: 'mEnd', res: r.results }); continue; }
    const ev = g.events; g.events = []; const tc = g.tileChanges; g.tileChanges = [];
    const cache = {};
    for (const o of cl) {
      if (tickN % (o.http ? HTTP_EVERY : SEND_EVERY) !== 0) { if (ev.length) o.evBuf = (o.evBuf || []).concat(ev); if (tc.length) o.tcBuf = (o.tcBuf || []).concat(tc); continue; }
      snapshot(o, g, o.acc, o.mp, ev, tc, cache, null);
    }
    if (g.eventNews) { const n = g.eventNews; g.eventNews = null; for (const o of cl) send(o.ws, { t: 'event', ...n }); }
    if (g.bossNews) { const n = g.bossNews; g.bossNews = null; for (const o of cl) send(o.ws, { t: 'boss', ...n }); }
  }
  if (tickN % 600 === 0) MATCHES.sweep();
}
function broadcast(W) {
  const wxNews = game.weatherNews;
  if (game.eventNews) { const n = game.eventNews; game.eventNews = null; for (const o of clients) if (o.p && !o.match && o.W === W) send(o.ws, { t: 'event', ...n }); }
  if (game.suggAnn) { const a = game.suggAnn; game.suggAnn = null; for (const o of clients) if (o.p && !o.match && o.W === W) send(o.ws, { t: 'suggAnn', ...a }); }
  if (game.shopNews) { const n = game.shopNews; game.shopNews = null; for (const o of clients) if (o.p && !o.match && o.W === W) send(o.ws, { t: 'shopNews', ...n }); }
  if (game.annNews) { game.annNews = false; for (const o of clients) if (o.acc && o.acc.admin) send(o.ws, { t: 'annNew', n: (game.annQueue || []).length }); }
  if (game.suggNews) { game.suggNews = false; for (const o of clients) if (o.acc && o.acc.admin) send(o.ws, { t: 'suggNew', n: (game.sugg || []).filter(x => x.st === 'new').length }); }
  if (game.bossNews) { const n = game.bossNews; game.bossNews = null; for (const o of clients) if (o.p && !o.match && o.W === W) send(o.ws, { t: 'boss', ...n }); }
  const ev = game.events; game.events = [];
  const tc = game.tileChanges; game.tileChanges = [];
  if (game.capNews) { const n = game.capNews; game.capNews = null; for (const o of clients) if (o.p && !o.match && o.W === W) send(o.ws, { t: 'capital', ...n }); }
  const cache = {};
  for (const c of clients) {
    const p = c.p;
    if (!p || c.match || c.W !== W) continue; // players in a match get their match's snapshots
    if (tickN % (c.http ? HTTP_EVERY : SEND_EVERY) !== 0) { if (ev.length) c.evBuf = (c.evBuf || []).concat(ev); if (tc.length) c.tcBuf = (c.tcBuf || []).concat(tc); continue; }
    snapshot(c, game, p, p, ev, tc, cache, wxNews);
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

server.listen(PORT, process.env.HOST || undefined, () => console.log(`Kolkheti running on http://localhost:${PORT}  (${WORLDS.length} servers, next wipe ${new Date(WORLDS[0].game.wipeAt).toISOString()})`));
