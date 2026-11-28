// კოლხეთი — browser client: networking, input, UI, render loop.
import { UNITS, BUILDINGS, UNIT_TYPES, BLD_TYPES, BUILD_MENU, MARKET_BUILDS, FLOWERS, RULES, TECHS, TECH_LIST, CARDS, MILITARY_TYPES, DECOS, SHOP, EVENTS, COIN_PACKS } from '/defs.js';
import { KA } from './ka.js';
import { applyTexts, applyDom, t } from './i18n.js';
import { Renderer, iso, HW, HH, T, MINI, WALLS, VIEW, unrot, depthOf, hash, SKIN_FILTER } from './render.js';
import { initAudio, sfx, voice, audio, ambient, setMusic, setMuted, music, setMood, weatherSound, thunder, battleLayer, previewFile, previewGenerated } from './audio.js';
import { Weather } from './weather.js';
import { icon as art, ico, TIER } from './icons.js';
import { drawGeorgia } from './georgia.js';
import { menuArt } from './menuart.js';

const $ = (id) => document.getElementById(id);
// touch devices: phones & tablets
const TOUCH = matchMedia('(pointer: coarse)').matches || ('ontouchstart' in window && navigator.maxTouchPoints > 0);
if (TOUCH) document.body.classList.add('touch');
const MIN_Z = TOUCH ? 0.5 : 0.35;
const cv = $('game');
const MILITARY_SET = new Set(MILITARY_TYPES);
const R = new Renderer(cv);
// graphics quality: weak phones start on Low (no smoke, swaying trees or wheat); the player can switch
{ const weak = TOUCH && ((navigator.deviceMemory || 4) <= 3 || (navigator.hardwareConcurrency || 4) <= 4);
  R.hi = (localStorage.getItem('kolkheti_gfx') || (weak ? 'lo' : 'hi')) === 'hi'; }
R.maxChunks = TOUCH ? 70 : 140;
const PASS = new Set([T.GRASS, T.HILL, T.SWAMP, T.SAND, T.FORD]);
const RES_TILES = { [T.FOREST]: 'w', [T.GOLD]: 'g', [T.STONE]: 's', [T.BERRY]: 'f' };

const S = {
  ws: null, me: 0, joined: false, token: localStorage.getItem('kolkheti_token') || '', name: localStorage.getItem('kolkheti_name') || '',
  W: 0, H: 0, tiles: null, cities: [], cityOwner: [], home: null, wipeAt: 0,
  ents: new Map(), players: new Map(), res: [0, 0, 0, 0], pop: [0, 0], prot: 0, dead: 0, glory: 0,
  sel: new Set(), build: null, cam: { x: 0, y: 0, z: 1 }, mm: { b: [], u: [] },
  fx: [], pings: [], lastHousedToast: 0, lastSnap: 0, view: '', tech: new Set(), researching: new Set(), lineStart: null,
  layers: JSON.parse(localStorage.getItem('kolkheti_layers') || '{"trees":true,"res":true,"blds":true,"units":true}'),
};

// ---------------- networking ----------------
// WebSocket first; if the host's proxy blocks WebSockets, fall back to HTTP long-polling.
let useHttp = false;
function onOpen() {
  $('login-status').textContent = '';
  if (S.joined) S.ws.send(JSON.stringify({ t: 'join', token: S.token }));
  else $('play').disabled = false;
  $('continue').disabled = false;
}
function onClosed(code) {
  if (code === 4001) { toast(KA.otherWindow, 'warn'); return; }
  if (S.joined && code !== 4000) toast(KA.disconnected, 'warn');
  setTimeout(connect, code === 4000 ? 1500 : 2500);
}
// connection tiers: 0 = direct secure port (bypasses Apache), 1 = same-origin WebSocket, 2 = HTTP long-polling
let tier = -1;
async function connect() {
  if (tier < 0) {
    tier = 1;
    try { const st = await (await fetch('/status', { cache: 'no-store' })).json(); if (st.wss && location.protocol === 'https:') { S.wssPort = st.wss; tier = 0; } } catch { }
  }
  if (useHttp || tier >= 2) return connectHttp();
  let opened = false;
  const url = tier === 0 ? `wss://${location.hostname}:${S.wssPort}/ws` : (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
  const ws = new WebSocket(url);
  S.ws = ws;
  const fail = () => { tier++; connect(); };
  const guard = setTimeout(() => { if (!opened) { ws.onclose = null; try { ws.close(); } catch { } fail(); } }, 5000);
  ws.onopen = () => { opened = true; clearTimeout(guard); onOpen(); };
  ws.onmessage = (ev) => onMsg(JSON.parse(ev.data));
  ws.onclose = (ev) => { clearTimeout(guard); if (!opened) { fail(); return; } onClosed(ev.code); };
}
async function connectHttp() {
  const conn = { readyState: 0, out: [], timer: null };
  S.ws = conn;
  let sid;
  try { sid = (await (await fetch('/api/open', { method: 'POST' })).json()).sid; } catch { setTimeout(connect, 2500); return; }
  conn.readyState = 1;
  const end = (code) => { if (conn.readyState === 3) return; conn.readyState = 3; onClosed(code); };
  // one request in flight at a time keeps commands in order
  const flush = async () => {
    if (conn.busy || !conn.out.length || conn.readyState !== 1) return;
    conn.busy = true;
    const batch = conn.out.splice(0);
    try { const r = await fetch('/api/send?sid=' + sid, { method: 'POST', body: '[' + batch.join(',') + ']' }); if (r.status === 404) end(4002); } catch { conn.out.unshift(...batch); await new Promise(r => setTimeout(r, 500)); }
    conn.busy = false;
    if (conn.out.length) flush();
  };
  conn.send = (str) => { conn.out.push(str); if (!conn.timer) conn.timer = setTimeout(() => { conn.timer = null; flush(); }, 15); };
  onOpen();
  let errs = 0;
  while (conn.readyState === 1) {
    try {
      const r = await fetch('/api/poll?sid=' + sid, { cache: 'no-store' });
      const d = await r.json();
      errs = 0;
      for (const m of d.m) onMsg(m);
      if (d.c) { end(d.c); return; }
    } catch (e) { console.warn('poll error', e); if (++errs > 4) { end(1006); return; } await new Promise(r => setTimeout(r, 800)); }
  }
}
const send = (o) => { if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(o)); };

function onMsg(m) {
  switch (m.t) {
    case 'err':
      if (S.joined) { S.joined = false; $('hud').classList.add('hidden'); $('login').classList.remove('hidden'); showForm(); }
      $('login-status').textContent = KA.err[m.e] || m.e; $('play').disabled = false; break;
    case 'init': onInit(m); break;
    case 's': onSnap(m); break;
    case 'r':
      if (m.err) { toast(KA.err[m.err] || m.err, 'warn'); sfx('error'); }
      if (m.msg) { toast(KA.err[m.msg] || m.msg, 'warn'); sfx('error'); }
      if (m.ack === 'adm') { toast(KA.adm.done); break; }
      if (m.ack === 'tr') { onTrAck(m); break; }
      if (m.ack === 'truce') { sfx('bell'); toast(KA.truceOn); }
      if (m.ack) {
        sfx(m.ack === 'build' ? 'place' : m.ack === 'research' ? 'click' : m.ack === 'trade' || m.ack === 'offer' ? 'coins' : 'ack');
        if (m.ack !== 'train' && m.ack !== 'research') voice('ack_' + m.ack);
        if (selectedOwn().some(e => e.type === 'horseman')) sfx('horse');
      }
      break;
    case 'chat': addChat(m.from, m.color, m.text, m.pid, m.ch, m.to); break;
    case 'me': S.shop = m; S.coins = m.coins || 0; if (m.donateUrl) S.donateUrl = m.donateUrl; $('r-coin').textContent = S.coins; renderShop(); break;
    case 'suggList': S.sugg = m; renderIdeas(); break;
    case 'suggAnn': showAnn(KA.sugg.ann.replace('{n}', m.name).replace('{t}', m.text)); logEvent(KA.sugg.ann.replace('{n}', m.name).replace('{t}', m.text)); break;
    case 'suggNew': toast(`💡 ${KA.adm.suggNew} (${m.n})`); break;
    case 'suggAll': S.suggAll = m.list; if (typeof renderAdminSugg === 'function') renderAdminSugg(); break;
    case 'admPlayers': onAdmPlayers(m); break;
    case 'event': onEventNews(m); break;
    case 'tr': applyTexts(m.set); refreshTexts(); if (S.adm && S.adm.tr) admTrMerge(m.set); break;
    case 'trList': onTrList(m); break;
    case 'sndList': onSndList(m); break;
    case 'boss': onBossNews(m); break;
    case 'reqs': renderReqs(m.list); break;
    case 'insp': S.insp = m; updatePanel(true); break;
    case 'ann': showAnn(m.text); break;
    case 'seeAll': S.seeAll = !!m.v; updateFog(); toast(S.seeAll ? KA.adm.seeOn : KA.adm.seeOff); break;
    case 'mkt': S.mkt = m; renderMarket(); break;
    case 'box': S.boxLeft = m.left; renderBoxes(); break;
    case 'boxResult': showBoxResult(m); break;
    case 'wipe': toast(KA.wiped, 'big'); S.ents.clear(); S.sel.clear(); break;
    case 'home': S.home = m.home; centerOn(m.home[0], m.home[1]); break;
  }
}

function showTip(el) {
  const t = $('tip'); t.innerHTML = el.dataset.tip; t.classList.remove('hidden');
  const r = el.getBoundingClientRect(), w = t.offsetWidth, h = t.offsetHeight;
  t.style.left = Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2)) + 'px';
  t.style.top = Math.max(6, r.top - h - 8) + 'px';
}
function hideTip() { const t = $('tip'); if (t) t.classList.add('hidden'); }
// B5: the one ბაზარი page — yard things, flowers, decorations, gift-box decorations (same page for villagers and the market)
function marketPage(btn, act) {
  const pick = (t) => () => { S.build = t; S.lineStart = null; S.touchGhost = null; if (isLine(t)) toast(KA.lineHint); else if (TOUCH) toast(KA.tapPlace); updatePanel(true); };
  const group = (name) => { const d = document.createElement('div'); d.className = 'grp'; d.textContent = name; act.appendChild(d); };
  const tokens = Object.entries(S.tokens || {});
  if (tokens.length) { group(KA.mgroup.gifts); for (const [t, n] of tokens) { const b = btn(`${KA.blds[t]} ×${n}`, icon(t), KA.coin.free, pick(t), KA.coin.tokens); b.classList.add('gift'); if (S.build === t) b.classList.add('active'); } }
  group(KA.mgroup.yard); for (const t of MARKET_BUILDS) { const b = btn(KA.blds[t], icon(t), costStr(BUILDINGS[t].cost), pick(t), KA.desc[t], KA.needsMarket); if (S.build === t) b.classList.add('active'); }
  group(KA.mgroup.flowers); for (const t of FLOWERS) { const b = btn(KA.blds[t], icon(t), costStr(BUILDINGS[t].cost), pick(t), KA.decoHint); if (S.build === t) b.classList.add('active'); }
  group(KA.mgroup.decos); for (const t of DECOS) if (!FLOWERS.includes(t)) { const b = btn(KA.blds[t], icon(t), costStr(BUILDINGS[t].cost), pick(t), KA.decoHint); if (S.build === t) b.classList.add('active'); }
}
function updateIdleBar() {
  const v = (S.idle[0] || []).length / 3, m = (S.idle[1] || []).length / 3;
  $('idle-v').classList.toggle('hidden', !v); $('idle-m').classList.toggle('hidden', !m);
  $('idle-v').innerHTML = `<img src="${icon('villager')}"><b>${v}</b>`; $('idle-m').innerHTML = `<img src="${icon('swordsman')}"><b>${m}</b>`;
}
function renderIdeas() {
  if ($('ideas').classList.contains('hidden') || !S.sugg) return;
  const row = (x) => `<div class="sg-row ${x.st}"><div class="sg-top"><b>${esc(x.name)}</b> <span class="sg-st ${x.st}">${x.kind === 'bug' ? '🐞 ' : ''}${KA.sugg.st[x.st]}</span>${x.kind === 'idea' && (x.st === 'planned' || x.st === 'done') ? `<button class="sg-like ${x.liked ? 'on' : ''}" data-like="${x.id}">👍 ${x.likes}</button>` : ''}</div><div class="sg-text">${esc(x.text)}</div></div>`;
  $('ideas-body').innerHTML = `<h3>${KA.sugg.board}</h3>${S.sugg.pub.length ? S.sugg.pub.map(row).join('') : `<p class="muted">${KA.sugg.empty}</p>`}` + (S.sugg.mine.length ? `<h3>${KA.sugg.mine}</h3>${S.sugg.mine.map(row).join('')}` : '');
  $('ideas-body').querySelectorAll('[data-like]').forEach(b => b.onclick = () => { sfx('click'); send({ t: 'like', id: +b.dataset.like }); });
}
function tileState(id, on, txt) { const b = $(id); if (!b) return; b.classList.toggle('off', !on); const st = b.querySelector('.mstate'); if (st) st.textContent = txt || (on ? KA.menu.on : KA.menu.off); }
function renderLog() {
  if ($('logdlg').classList.contains('hidden')) return;
  const now = Date.now();
  $('log-list').innerHTML = S.log.length ? S.log.map((l, i) => { const a = Math.round((now - l.at) / 1000); const ago = a < 60 ? a + KA.secs : Math.floor(a / 60) + KA.mins; return `<div class="logrow ${l.kind}"><span class="ago">${ago} ${KA.log.ago}</span><span class="txt">${esc(l.text)}</span>${l.x != null ? `<button data-log="${i}">${KA.log.go}</button>` : ''}</div>`; }).join('') : `<p class="muted">${KA.log.empty}</p>`;
  $('log-list').querySelectorAll('[data-log]').forEach(b => b.onclick = () => { const l = S.log[+b.dataset.log]; closeOverlays(); centerOn(l.x, l.y); });
}
// event log: last 20 things that happened (attacks are clickable and jump the camera there)
S.log = [];
function nearestCityName(x, y) { let best = '', bd = 1e9; for (const c of S.cities || []) { const d = Math.hypot(c.x - x, c.y - y); if (d < bd) { bd = d; best = c.name; } } return best; }
function logEvent(text, x, y, kind = '') {
  S.log.unshift({ at: Date.now(), text, x, y, kind });
  if (S.log.length > 20) S.log.length = 20;
  if (typeof renderLog === 'function') renderLog();
}
const WX = new Weather();
WX.onThunder = () => thunder();
function setWeather(k, ang, news) {
  const changed = WX.k !== k; WX.set(k, ang);
  if (!changed && !news && $('wx-name').textContent) return; // (first call: fill the pill even for the default clear sky)
  $('wx-ico').innerHTML = ico('wx_' + k); $('wx-name').textContent = KA.wx.name[k];
  $('wx-pill').title = `${KA.wx.name[k]}: ${KA.wx.fx[k]}`;
  weatherSound(k);
  if (news) { toast(`${KA.wx.news[k]} — ${KA.wx.fx[k]}`); if (typeof logEvent === 'function') logEvent(KA.wx.news[k]); }
}
function refreshTexts() { // the admin changed a text: show it everywhere without a reload
  staticTexts(); nameGeo(S.cities, S.regions); chatTabs();
  if (WX.k) { $('wx-name').textContent = KA.wx.name[WX.k]; $('wx-pill').title = `${KA.wx.name[WX.k]}: ${KA.wx.fx[WX.k]}`; }
  if (S.joined) { updatePanel(true); updateEventHud(); }
}
function onInit(m) {
  if (m.tr) { applyTexts(m.tr); staticTexts(); }
  if (m.wx) setWeather(m.wx[0], m.wx[1]);
  if (m.donateUrl) S.donateUrl = m.donateUrl;
  S.invSpots = m.inv ? m.inv.spots : null; S.invRegion = m.inv ? m.inv.region : null;
  S.me = m.you; S.token = m.token; S.name = m.name; S.joined = true;
  localStorage.setItem('kolkheti_token', m.token); localStorage.setItem('kolkheti_name', m.name);
  S.W = m.W; S.H = m.H; S.cities = m.cities; S.regions = m.regions || []; nameGeo(S.cities, S.regions); S.wipeAt = m.wipeAt; S.home = m.home;
  S.tiles = Uint8Array.from(atob(m.map), c => c.charCodeAt(0));
  R.setMap(S.tiles, S.W, S.H);
  S.seeAll = !!m.all; S.admin = !!m.adm; S.evt = m.evt ? [m.evt[0], m.evt[1], 0, []] : null; S.evtAt = performance.now(); setTimeout(updateEventHud, 100); $('btn-admin').classList.toggle('hidden', !S.admin); S.vis = new Uint8Array(S.W * S.H); S.explored = new Uint8Array(S.W * S.H);
  if (m.ex) { const b = Uint8Array.from(atob(m.ex), c => c.charCodeAt(0)); for (let i = 0; i < S.explored.length; i++) S.explored[i] = (b[i >> 3] >> (i & 7)) & 1; }
  fogCv = document.createElement('canvas'); fogCv.width = S.W; fogCv.height = S.H; fogImg = fogCv.getContext('2d').createImageData(S.W, S.H); S.rv = [];
  if (localStorage.getItem('kolkheti_music') !== '0') setMusic(true);
  updateAudioBtns();
  buildMinimapBase();
  setPlayers(m.players);
  S.ents.clear(); S.sel.clear();
  $('login').classList.add('hidden');
  $('hud').classList.remove('hidden');
  if (S.home) centerOn(S.home[0], S.home[1]);
  updatePanel();
}

function setPlayers(list) {
  S.players.clear();
  const t0 = performance.now(); for (const [id, name, color, glory, online, cities, kills, team, hist, sys, prot, adm, title, lk] of list) { const [skin, banner, frame] = String(lk || '||').split('|'); S.players.set(id, { id, name: sys ? (KA.sys[name] || name) : name, color, glory, online, cities, kills, team, hist, sys, protEnd: prot ? t0 + prot * 1000 : 0, adm, title, look: { skin, banner, frame } }); }
}
const colorOf = (o) => (S.players.get(o) || {}).color || '#888';
const nameHtml = (p) => `<span class="nm ${p.look && p.look.frame ? p.look.frame : ''}">${esc(p.name)}</span>${p.title ? ` <em class="ttl">${KA.titles[p.title] || ''}</em>` : ''}`;

function onSnap(m) {
  const now = performance.now();
  S.lastSnap = now;
  // smoothed server clock: maps server tick -> local time, ignoring late (jittery) packets
  const off = now - m.ts * 100;
  S.clk = S.clk == null || Math.abs(off - S.clk) > 3000 ? off : off < S.clk ? S.clk + (off - S.clk) * 0.5 : S.clk + (off - S.clk) * 0.05;
  const tSrv = m.ts * 100 + S.clk;
  S.res = m.r; S.pop = m.pop; S.prot = m.prot; S.glory = m.gl;
  S.decay = m.dc || 0; S.freeBuilds = m.fb || 0; S.team = m.tm || 0; S.cards = m.cards || [];
  if (m.co3 && !S.cardShown) showCards(m.co3);
  if (m.inv && S.lastInvite !== m.inv) { S.lastInvite = m.inv; toast(`${KA.invited} ${m.inv}`, 'big'); sfx('bell'); $('btn-team').classList.add('hot'); }
  if (m.nh) toast(KA.hunted.replace('{n}', m.nh));
  if (m.tk) { S.tech = new Set(m.tk.filter(i => i >= 0).map(i => TECH_LIST[i])); S.researching = new Set(m.tk.filter(i => i < 0).map(i => TECH_LIST[-1 - i])); }
  if (m.dead !== S.dead) { S.dead = m.dead; $('defeat').classList.toggle('hidden', !S.dead); }
  if (m.pl) setPlayers(m.pl);
  if (m.co) S.cityOwner = m.co;
  if (m.mm) S.mm = m.mm;
  if (m.tc) for (const [i, t] of m.tc) { S.tiles[i] = t; R.invalidate(i); setMiniPixel(i); }
  const seen = new Set();
  for (const r of m.e) {
    const id = r[0]; seen.add(id);
    let e = S.ents.get(id);
    if (r[1] < 50) {
      const x = r[3] / 20, y = r[4] / 20;
      const mv = !!(r[7] & 1);
      if (!e) { e = { id, k: 'u', rx: x, ry: y, vx: 0, vy: 0, ts: m.ts, tA: tSrv, face: 1 }; S.ents.set(id, e); }
      else {
        // dead reckoning: velocity from server time between the last two positions (immune to network jitter)
        const dts = (m.ts - e.ts) * 0.1;
        if (mv && dts > 0) {
          let vx = (x - e.x) / dts, vy = (y - e.y) / dts; const sp = Math.hypot(vx, vy);
          if (sp > 5) { vx = vy = 0; } // teleport / respawn: no velocity
          e.vx = vx; e.vy = vy;
        } else if (!mv) { e.vx = e.vy = 0; }
        if (Math.hypot(x - e.rx, y - e.ry) > 4) { e.rx = x; e.ry = y; } // far off: snap
        e.ts = m.ts; e.tA = tSrv;
        const sdx = iso(e.vx, e.vy)[0] - iso(0, 0)[0];
        if (Math.abs(sdx) > 0.01) e.face = sdx > 0 ? 1 : -1;
      }
      Object.assign(e, { type: UNIT_TYPES[r[1]], owner: r[2], x, y, hp: r[5], st: r[6], moving: !!(r[7] & 1), working: !!(r[7] & 2), carry: ((r[7] >> 2) & 7) ? 'fwgs'[((r[7] >> 2) & 7) - 1] : null, task: (r[7] >> 5) & 15, stance: (r[7] >> 9) & 3, cargo: (r[7] >> 11) & 15, t: now });
    } else {
      if (!e) { e = { id, k: 'b' }; S.ents.set(id, e); }
      const type = BLD_TYPES[r[1] - 50];
      const wasDone = e.progress >= 100;
      Object.assign(e, { type, owner: r[2], x: r[3], y: r[4], size: BUILDINGS[type].size, hp: r[5], progress: Math.min(100, r[6]), up: r[6] === 101, mw: r[6] >= 110 ? r[6] - 110 : 0, q: r[7] || [], qp: r[8] || 0, housed: r[9] || 0, upg: r[10] || 0, label: r[11] || '', rep: r[12] != null ? UNIT_TYPES[r[12]] : null });
      if (e.owner === S.me && e.housed && now - S.lastHousedToast > 20000) { S.lastHousedToast = now; toast(KA.housed, 'warn'); voice('housed'); }
      void wasDone;
    }
  }
  for (const id of [...S.ents.keys()]) if (!seen.has(id)) { S.ents.delete(id); S.sel.delete(id); }
  if (m.ev) for (const ev of m.ev) onEvent(ev);
  if (m.rv) S.rv = m.rv;
  if (m.evt) { S.evt = m.evt; S.evtAt = performance.now(); updateEventHud(); }
  if (m.bs) S.bs = m.bs; else if (m.evt && !EVENTS[m.evt[0]].boss) S.bs = null;
  R.bossK = (S.bs && S.bs[0]) || (S.evt && S.evt[0]) || R.bossK;
  if (m.wx) setWeather(m.wx[0], m.wx[1], !!m.wxn);
  if (m.nb) { if (!WALLS.has(m.nb) && !BUILDINGS[m.nb].tile) { sfx(m.nb === 'church' ? 'bell' : 'built'); voice('built'); toast(`${KA.blds[m.nb]} ${KA.built}`); logEvent(`${KA.blds[m.nb]} ${KA.built}`); } else sfx('place'); }
  if (m.nt) { sfx(m.nt === 'nun' || m.nt === 'priest' ? 'bell' : m.nt === 'horseman' ? 'horse' : 'trained'); logEvent(`${KA.units[m.nt]} — ${KA.log.trained}`); }
  if (m.nr) { sfx('research'); voice('research'); const t = m.nr === 'rock' ? KA.rockReady : `${KA.researchDone} ${KA.techs[m.nr][0]}`; toast(t); logEvent(t); }
  if (m.idl) S.idle = m.idl;
  if (m.cn) { S.coins = m.cn[0]; S.tokens = m.cn[1] || {}; $('r-coin').textContent = S.coins; if (S.shop) S.shop.coins = S.coins; }
  if (S.pendSel && now < S.pendSel.until) { for (const id of S.pendSel.ids) if (S.ents.has(id)) S.sel.add(id); updatePanel(true); } else S.pendSel = null;
  if (S.groups) for (const ids of Object.values(S.groups)) for (const id of ids) { const e = S.ents.get(id); if (e) S.gpos[id] = [e.x, e.y]; }
  if (m.n) {
    const n = m.n;
    if (n.e === 'decay') { sfx('alarm'); toast(KA.decayWarn, 'warn'); }
    else if (n.e === 'decayStop') { sfx('built'); toast(KA.decayStop, 'big'); }
    else if (n.e === 'fallen') { toast(KA.fallen, 'warn'); }
    else if (n.e === 'teamInvite') { /* shown via m.inv */ }
    else if (n.e === 'teamJoin') { toast(`${KA.teamJoined} ${n.name}`); sfx('bell'); }
    else if (n.e === 'offerTaken') { toast(`${KA.marketTitle}: ${n.by} ✓`); sfx('research'); }
  }
  if (m.n && m.n.e === 'granted') { sfx('research'); toast(KA.shop.granted.replace('{item}', KA.shop.items[m.n.item] || m.n.item)); send({ t: 'me' }); }
  if (m.n && m.n.e === 'truceBroken') { sfx('alarm'); toast(KA.truceBroken, 'warn'); }
  if (m.n && m.n.e === 'mineFull') toast(KA.mineFull, 'warn');
  if (m.n && m.n.e === 'boatFull') toast(KA.boatFull, 'warn');
  if (m.n && m.n.e === 'coins') { sfx('coins'); toast(KA.coin.got.replace('{n}', m.n.n) + (KA.coin.why[m.n.why] ? ' — ' + KA.coin.why[m.n.why] : ''), 'big'); send({ t: 'me' }); }
  if (m.n && m.n.e === 'suggOk') { sfx('victory'); toast(KA.sugg.ok, 'big'); $('btn-gift').classList.add('hot'); }
  if (m.n && m.n.e === 'bugOk') { sfx('victory'); toast(KA.sugg.bugOk, 'big'); $('btn-gift').classList.add('hot'); }
  if (m.n && m.n.e === 'reveal') { sfx('research'); toast(KA.revealed.replace('{name}', m.n.name)); S.pings.push({ x: m.n.x, y: m.n.y, t: now }); }
  if (m.n && m.n.e === 'underAttack') S.fightAt = now;
  if (m.n && m.n.e === 'underAttack') {
    const n = m.n, { x, y } = n; S.lastAttack = [x, y];
    const who = n.boss ? (KA.ev.name[n.boss] || KA.log.whoBoss[n.boss] || KA.log.enemy) : n.name ? n.name + (n.team && n.team.length ? ` (${KA.log.team}: ${n.team.join(', ')})` : '') : KA.log.enemy;
    const what = KA.blds[n.hit] || KA.units[n.hit] || '';
    const where = nearestCityName(x, y);
    const text = KA.log.attackBy.replace('{who}', who).replace('{what}', what).replace('{where}', where);
    if (now - (S.alarmAt || 0) > 15000) { S.alarmAt = now; sfx('alarm'); voice('under_attack'); }
    toast(text + ' — ' + KA.log.go + ' ▸', 'warn', () => centerOn(x, y)); S.pings.push({ x, y, t: now });
    // the same attacker again within 3 minutes: one line "X — n თავდასხმა"
    const last = S.log.find(l => l.kind === 'attack' && l.by === n.by && Date.now() - l.at < 180000);
    if (last) { last.n = (last.n || 1) + 1; last.at = Date.now(); last.x = x; last.y = y; last.text = KA.log.attackMany.replace('{who}', who).replace('{n}', last.n).replace('{where}', where); S.log.splice(S.log.indexOf(last), 1); S.log.unshift(last); renderLog(); }
    else { logEvent(text, x, y, 'attack'); S.log[0].by = n.by; }
  }
  updateTop();
  updatePanel();
}

// a sound placed where it happened: left/right by screen position, quieter further from the middle, silent far off screen
function sfxAt(name, tx, ty) {
  const [wx, wy] = iso(tx, ty), sx = (wx - S.cam.x) * S.cam.z, sy = (wy - S.cam.y) * S.cam.z;
  const hw = innerWidth / 2, hh = innerHeight / 2, d = Math.hypot(sx / hw, sy / hh);
  if (d > 1.6) return;
  sfx(name, { pan: Math.max(-1, Math.min(1, sx / hw)) * 0.8, vol: Math.max(0, Math.min(1, 1.25 - d * 0.7)) * (S.cam.z < 0.6 ? 0.6 : 1) });
}
function onEvent(ev) {
  const now = performance.now();
  if (ev.e === 'arrow' || ev.e === 'stone' || ev.e === 'hit' || ev.e === 'rock' || ev.e === 'ram') S.fightAt = now;
  if (ev.e === 'horn') sfx('horn');
  if (ev.e === 'mined') { S.fx.push({ k: 'puff', x: ev.x + 0.6, y: ev.y + 0.4, t: now, d: 700 }); if (ev.o === S.me) S.fx.push({ k: 'pop', x: ev.x, y: ev.y, t: now, d: 1400, text: KA.minedPop }); sfxAt('mine', ev.x, ev.y); }
  if (ev.e === 'fire') S.fx.push({ k: 'dust', x: ev.x, y: ev.y, t: now, d: 900 });
  if (ev.e === 'arrow' || ev.e === 'stone') {
    const wx = WX.k === 'wind' ? [Math.cos(WX.ang), Math.sin(WX.ang)] : null, miss = ev.m && wx ? 1.4 : 0;
    S.fx.push({ k: ev.e, fire: ev.f, x: ev.x, y: ev.y, x2: ev.x2 + (wx ? wx[0] * miss : 0), y2: ev.y2 + (wx ? wx[1] * miss : 0), wind: wx, t: now, d: 300 });
    if (ev.e === 'arrow') { sfxAt('twang', ev.x, ev.y); setTimeout(() => sfxAt('arrow', (ev.x + ev.x2) / 2, (ev.y + ev.y2) / 2), 80); } else sfxAt('twang', ev.x, ev.y);
  }
  else if (ev.e === 'bolt') { S.fx.push({ k: 'bolt', x: ev.x, y: ev.y, t: now, d: 700 }); S.flashAt = now; sfx('alarm'); }
  else if (ev.e === 'truce') { sfx('bell'); }
  else if (ev.e === 'rock') { S.fx.push({ k: 'rock', x: ev.x, y: ev.y, x2: ev.x2, y2: ev.y2, t: now, d: 1100 }); sfxAt('twang', ev.x, ev.y); }
  else if (ev.e === 'rockHit') { S.fx.push({ k: 'dust', x: ev.x, y: ev.y, t: now, d: 700 }); sfxAt('thud', ev.x, ev.y); }
  else if (ev.e === 'ram') { S.fx.push({ k: 'dust', x: ev.x, y: ev.y, t: now, d: 500 }); sfxAt('thud', ev.x, ev.y); }
  else if (ev.e === 'hit') { S.fx.push({ k: 'spark', x: ev.x, y: ev.y, t: now, d: 200 }); sfxAt(Math.random() < 0.45 ? 'clash' : 'hit', ev.x, ev.y); }
  else if (ev.e === 'ud') { S.fx.push({ k: 'puff', x: ev.x, y: ev.y, t: now, d: 600 }); if (!/^(deer|boar|wolf|bear|goldram)$/.test(ev.t || '')) sfxAt('death', ev.x, ev.y); else sfxAt('hit', ev.x, ev.y); }
  else if (ev.e === 'bd') { S.fx.push({ k: 'dust', x: ev.x, y: ev.y, t: now, d: 1200 }); sfxAt('collapse', ev.x, ev.y); }
  else if (ev.e === 'heal') { S.fx.push({ k: 'heal', x: ev.x, y: ev.y, t: now, d: 900 }); sfxAt('heal', ev.x, ev.y); }
}

// ---------------- camera & coordinates ----------------
const dpr = () => Math.min(window.devicePixelRatio || 1, TOUCH ? 1.5 : 2);
function resize() { cv.width = innerWidth * dpr(); cv.height = innerHeight * dpr(); }
addEventListener('resize', resize); resize();
function screenToWorld(px, py) { return [(px - innerWidth / 2) / S.cam.z + S.cam.x, (py - innerHeight / 2) / S.cam.z + S.cam.y]; }
function worldToTile(wx, wy) { return unrot((wx / HW + wy / HH) / 2, (wy / HH - wx / HW) / 2); }
function screenToTile(px, py) { return worldToTile(...screenToWorld(px, py)); }
function rotateView(dir) {
  const [cx, cy] = screenToTile(innerWidth / 2, innerHeight / 2);
  VIEW.r = (VIEW.r + dir + 4) % 4;
  R.clearChunks();
  centerOn(cx, cy); clampCam();
  S.view = ''; sfx('click');
}
function centerOn(tx, ty) { const [wx, wy] = iso(tx, ty); S.cam.x = wx; S.cam.y = wy; }
function clampCam() {
  const c = [iso(0, 0), iso(S.W, 0), iso(0, S.H), iso(S.W, S.H)];
  const minx = Math.min(...c.map(p => p[0])), maxx = Math.max(...c.map(p => p[0])), miny = Math.min(...c.map(p => p[1])), maxy = Math.max(...c.map(p => p[1]));
  S.cam.x = Math.max(minx, Math.min(maxx, S.cam.x)); S.cam.y = Math.max(miny, Math.min(maxy, S.cam.y));
}
function viewTiles(pad = 2) {
  const cs = [[0, 0], [innerWidth, 0], [0, innerHeight], [innerWidth, innerHeight]].map(([x, y]) => screenToTile(x, y));
  return [Math.min(...cs.map(c => c[0])) - pad, Math.min(...cs.map(c => c[1])) - pad, Math.max(...cs.map(c => c[0])) + pad, Math.max(...cs.map(c => c[1])) + pad + 3];
}

// ---------------- input ----------------
const keys = new Set();
let mouse = { x: innerWidth / 2, y: innerHeight / 2, over: false }, drag = null, mdrag = null, lastClick = { t: 0, id: 0 };

cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('mousemove', e => { mouse = { x: e.clientX, y: e.clientY, over: true }; if (mdrag) { S.cam.x = mdrag.cx - (e.clientX - mdrag.x) / S.cam.z; S.cam.y = mdrag.cy - (e.clientY - mdrag.y) / S.cam.z; clampCam(); } if (drag) { drag.x1 = e.clientX; drag.y1 = e.clientY; } });
cv.addEventListener('mouseleave', () => { mouse.over = false; });
cv.addEventListener('mousedown', e => {
  initAudio();
  if (!S.joined) return;
  if (e.button === 1) { mdrag = { x: e.clientX, y: e.clientY, cx: S.cam.x, cy: S.cam.y }; e.preventDefault(); return; }
  if (e.button === 2) { onRightClick(e.clientX, e.clientY); return; }
  if (e.button === 0) {
    if (S.admPick) { const [tx, ty] = screenToTile(e.clientX, e.clientY); S.admPick = false; S.admSpot = [Math.floor(tx), Math.floor(ty)]; toast(KA.adm.invPicked.replace('{x}', S.admSpot[0]).replace('{y}', S.admSpot[1])); S.pings.push({ x: tx, y: ty, t: performance.now() }); openDlg('admin'); return; }
    if (S.build) {
      if (isLine(S.build) && !S.lineStart) { const [tx, ty] = screenToTile(e.clientX, e.clientY); S.lineStart = [Math.floor(tx), Math.floor(ty)]; S.lineDrag = true; sfx('click'); return; }
      placeBuilding(e.shiftKey); return;
    }
    drag = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY };
  }
});
addEventListener('mouseup', e => {
  if (e.button === 1) mdrag = null;
  if (e.button === 0 && S.lineDrag) {
    S.lineDrag = false;
    const [tx, ty] = screenToTile(e.clientX, e.clientY);
    if (S.lineStart && (Math.floor(tx) !== S.lineStart[0] || Math.floor(ty) !== S.lineStart[1])) placeBuilding(e.shiftKey);
    return; // same tile: wait for a second click
  }
  if (e.button !== 0 || !drag) return;
  const d = drag; drag = null;
  if (Math.abs(d.x1 - d.x0) < 5 && Math.abs(d.y1 - d.y0) < 5) clickSelect(d.x0, d.y0, e.shiftKey);
  else boxSelect(d, e.shiftKey);
});
cv.addEventListener('wheel', e => {
  e.preventDefault();
  const before = screenToWorld(e.clientX, e.clientY);
  S.cam.z = Math.max(MIN_Z, Math.min(2, S.cam.z * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
  const after = screenToWorld(e.clientX, e.clientY);
  S.cam.x += before[0] - after[0]; S.cam.y += before[1] - after[1];
}, { passive: false });

function isTyping() { const a = document.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable); }
addEventListener('keydown', e => {
  if (document.activeElement === $('chat-input')) {
    if (e.key === 'Enter') { const v = $('chat-input').value.trim(); if (v) sendChat(v); $('chat-input').value = ''; $('chat-input').blur(); document.body.classList.remove('chat-open'); }
    if (e.key === 'Tab') { e.preventDefault(); setChatCh(S.chatCh === 'all' ? 'team' : S.chatCh === 'team' ? 'pm' : 'all'); }
    if (e.key === 'Escape') $('chat-input').blur();
    return;
  }
  if (isTyping()) { if (e.key === 'Escape') { document.activeElement.blur(); closeOverlays(); } return; } // typing in a text box: no game hotkeys
  if (!S.joined) return;
  keys.add(e.code);
  if (e.key === 'Enter') { $('chat-input').focus(); e.preventDefault(); }
  else if (e.key === 'Escape') { if (S.build) { S.build = null; S.lineStart = null; } else S.sel.clear(); closeOverlays(); updatePanel(true); }
  else if (e.code === 'KeyH') { if (S.home) centerOn(S.home[0], S.home[1]); }
  else if (e.code === 'Period') idleJump(0);
  else if (e.code === 'Comma') idleJump(1);
  else if (e.code === 'Space') { if (S.lastAttack) centerOn(S.lastAttack[0], S.lastAttack[1]); e.preventDefault(); }
  else if (e.code === 'KeyL') { openDlg('logdlg'); renderLog(); }
  else if (e.key === 'F1' || e.key === '?') { openDlg('keysdlg'); e.preventDefault(); }
  else if (/^Digit[1-9]$/.test(e.code) && (e.ctrlKey || e.altKey || e.metaKey)) { setGroup(+e.code[5]); e.preventDefault(); }
  else if (/^Digit[1-9]$/.test(e.code) && S.groups[+e.code[5]] && S.groups[+e.code[5]].length) recallGroup(+e.code[5]);
  else if (e.code === 'KeyR') rotateView(e.shiftKey ? -1 : 1);
  else if (e.code === 'KeyM') openGeorgia();
  else if (e.key === 'Delete') { for (const id of S.sel) send({ t: 'del', id }); }
  else if (/^[1-9]$/.test(e.key)) { const b = $('actions').querySelectorAll('button[data-hot]')[+e.key - 1]; if (b) b.click(); }
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

function pickEntity(px, py) {
  const [wx, wy] = screenToWorld(px, py);
  let best = null, bd = 1e9;
  for (const e of S.ents.values()) {
    if (e.k !== 'u') continue;
    const [ux, uy] = iso(e.rx, e.ry);
    const r = (e.type === 'horseman' ? 16 : 12) * (TOUCH ? 1.7 : 1);
    const d = Math.hypot(ux - wx, uy - 12 - wy);
    if (d < r && d < bd) { bd = d; best = e; }
  }
  if (best) return best;
  for (const off of [0, 16, 32, 48]) {
    const [tx, ty] = worldToTile(wx, wy + off);
    for (const e of S.ents.values()) {
      if (e.k === 'b' && tx >= e.x && tx < e.x + e.size && ty >= e.y && ty < e.y + e.size) {
        if (off > 0 && !(e.type === 'tower' || e.type === 'tc' || off <= 16)) continue;
        return e;
      }
    }
  }
  return null;
}

function clickSelect(px, py, add) {
  const e = pickEntity(px, py);
  const now = performance.now();
  if (!add) S.sel.clear();
  if (e) {
    if (e.k === 'u' && mine(e) && lastClick.id === e.id && now - lastClick.t < 350) {
      for (const o of S.ents.values()) if (o.k === 'u' && o.owner === e.owner && o.type === e.type) S.sel.add(o.id);
    } else S.sel.add(e.id);
    lastClick = { t: now, id: e.id };
    sfx('click');
    if (mine(e) && e.k === 'u') {
      voice(e.type === 'villager' ? 'select_villager' : e.type === 'nun' ? 'select_nun' : e.type === 'priest' ? 'select_priest' : 'select_military');
      if (e.type === 'horseman') sfx('horse');
    }
    if (e.owner === S.me && e.k === 'b') sfx(e.type === 'church' ? 'bell' : e.type === 'smithy' ? 'anvil' : 'click');
  }
  updatePanel(true);
}
function boxSelect(d, add) {
  const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
  if (!add) S.sel.clear();
  let mil = false;
  const picked = [];
  for (const e of S.ents.values()) {
    if (e.k !== 'u' || !mine(e)) continue;
    const [wx, wy] = iso(e.rx, e.ry);
    const sx = (wx - S.cam.x) * S.cam.z + innerWidth / 2, sy = (wy - 10 - S.cam.y) * S.cam.z + innerHeight / 2;
    if (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) { picked.push(e); if (e.type !== 'villager') mil = true; }
  }
  for (const e of picked) if (!mil || e.type !== 'villager') S.sel.add(e.id); // soldiers first, like AoE
  if (picked.length) { sfx('click'); voice(mil ? 'select_military' : 'select_villager'); }
  updatePanel(true);
}

const BOSS_ID = -3;
const BIG_UNITS = new Set(['horseman', 'aznauri', 'scout', 'b_cav', 'b_arch']);
const mine = (e) => e.owner === S.me || (S.bossCtl && e.owner === BOSS_ID && e.k === 'u');
function selectedOwn() { return [...S.sel].map(id => S.ents.get(id)).filter(e => e && mine(e)); }

function onRightClick(px, py) {
  if (S.build) { S.build = null; S.lineStart = null; updatePanel(true); return; }
  const own = selectedOwn();
  if (!own.length) return;
  const [tx, ty] = screenToTile(px, py);
  const units = own.filter(e => e.k === 'u');
  if (!units.length) {
    const b = own.find(e => e.k === 'b' && BUILDINGS[e.type].trains);
    if (b) { send({ t: 'rally', id: b.id, x: tx, y: ty }); S.fx.push({ k: 'flag', x: tx, y: ty, t: performance.now(), d: 900 }); sfx('click'); }
    return;
  }
  const target = pickEntity(px, py);
  send({ t: 'rc', ids: units.map(u => u.id), x: tx, y: ty, target: target && target.k ? target.id : 0, f: units.length > 1 ? S.form || 0 : 0 });
  const enemy = target && target.owner !== S.me;
  S.fx.push({ k: 'marker', x: tx, y: ty, t: performance.now(), d: 500, c: enemy ? '#ff4040' : '#7fff7f' });
}

const isLine = (t) => t === 'fence' || t === 'wall' || !!(BUILDINGS[t] && BUILDINGS[t].line);
function lineTiles(a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], out = [];
  const adx = Math.abs(dx), ady = Math.abs(dy), sx = Math.sign(dx), sy = Math.sign(dy);
  if (adx > 2 * ady) for (let i = 0; i <= adx; i++) out.push([a[0] + i * sx, a[1]]);
  else if (ady > 2 * adx) for (let i = 0; i <= ady; i++) out.push([a[0], a[1] + i * sy]);
  else for (let i = 0; i <= Math.min(adx, ady); i++) out.push([a[0] + i * sx, a[1] + i * sy]);
  return out.slice(0, S.build === 'bridge' ? RULES.maxBridge : RULES.maxWallLine);
}
function placeBuilding(keep) {
  const vills = selectedOwn().filter(e => e.k === 'u' && e.type === 'villager');
  if (isLine(S.build)) {
    const [tx, ty] = screenToTile(mouse.x, mouse.y), here = [Math.floor(tx), Math.floor(ty)];
    if (!S.lineStart) { S.lineStart = here; sfx('click'); return; }
    send({ t: 'line', ids: vills.map(v => v.id), type: S.build, tiles: lineTiles(S.lineStart, here), q: keep ? 1 : 0 });
    S.lineStart = keep ? here : null;
    if (!keep) S.build = null;
    updatePanel(true);
    return;
  }
  const g = ghost();
  if (!g) return;
  send({ t: 'build', ids: vills.map(v => v.id), type: S.build, x: g.x, y: g.y, q: keep ? 1 : 0 });
  if (!keep) S.build = null;
  updatePanel(true);
}
function tileFree(xx, yy) {
  if (xx < 0 || yy < 0 || xx >= S.W || yy >= S.H) return false;
  const t = S.tiles[yy * S.W + xx];
  if (S.build === 'bridge') { if (!(t === T.WATER || t === T.FORD)) return false; }
  else if (S.build === 'road') { if (!(t === T.GRASS || t === T.HILL || t === T.SAND || t === T.SWAMP)) return false; }
  else if (!(t === T.GRASS || t === T.HILL || t === T.SAND || t === T.SWAMP || t === T.ROAD)) return false;
  for (const e of S.ents.values()) if (e.k === 'b' && xx >= e.x && xx < e.x + e.size && yy >= e.y && yy < e.y + e.size) {
    if (S.build === 'gate' && e.owner === S.me && (e.type === 'fence' || e.type === 'wall')) continue; // gate replaces a wall piece
    return false;
  }
  return true;
}
function ghost() {
  if (!S.build || !(mouse.over || S.touchGhost)) return null;
  const s = BUILDINGS[S.build].size;
  const [tx, ty] = (TOUCH && S.touchGhost) ? S.touchGhost : screenToTile(mouse.x, mouse.y);
  if (isLine(S.build)) {
    const here = [Math.floor(tx), Math.floor(ty)];
    const tiles = S.lineStart ? lineTiles(S.lineStart, here) : [here];
    return { line: tiles.map(([x, y]) => ({ x, y, ok: tileFree(x, y) })), s: 1 };
  }
  const x = Math.floor(tx - s / 2 + 0.5), y = Math.floor(ty - s / 2 + 0.5);
  let ok = true;
  for (let yy = y; yy < y + s; yy++) for (let xx = x; xx < x + s; xx++) if (!tileFree(xx, yy)) ok = false;
  if (ok && BUILDINGS[S.build].shore) { // port: needs sea or a lake right next to it
    let n = 0;
    for (let yy = y - 1; yy <= y + s; yy++) for (let xx = x - 1; xx <= x + s; xx++) { if (xx >= x && xx < x + s && yy >= y && yy < y + s) continue; const t = S.tiles[yy * S.W + xx]; if (t === T.SEA || t === T.FISH || t === T.WATER) n++; }
    ok = n >= 2;
  }
  if (ok && BUILDINGS[S.build].mine) { ok = false; for (let yy = y - 1; yy <= y + s && !ok; yy++) for (let xx = x - 1; xx <= x + s; xx++) { const t = S.tiles[yy * S.W + xx]; if (t === T.MOUNTAIN || t === T.STONE || t === T.GOLD) { ok = true; break; } } }
  return { x, y, s, ok };
}

S.groups = {}; S.gpos = {}; S.idle = [[], []];
function idleJump(kind) { // kind 0 = villagers, 1 = soldiers (lists come from the server: id, x, y ...)
  const l = S.idle[kind] || []; if (!l.length) { toast(kind ? KA.idleM : KA.idleV); return; }
  const n = l.length / 3, i = (idleJump['i' + kind] = ((idleJump['i' + kind] || 0) + 1)) % n;
  const id = l[i * 3], x = l[i * 3 + 1], y = l[i * 3 + 2];
  S.sel.clear(); if (S.ents.has(id)) S.sel.add(id); else S.pendSel = { ids: [id], until: performance.now() + 2500 };
  centerOn(x, y); updatePanel(true); sfx('click');
}
function idleVillager() { idleJump(0); }
function setGroup(n) {
  const ids = selectedOwn().map(e => e.id); if (!ids.length) return;
  S.groups[n] = ids; for (const id of ids) { const e = S.ents.get(id); if (e) S.gpos[id] = [e.x, e.y]; }
  toast(KA.groupSet.replace('{n}', n)); sfx('ack');
}
function recallGroup(n) {
  const ids = S.groups[n] || []; const now = performance.now();
  const here = ids.filter(id => S.ents.has(id));
  const again = recallGroup.last === n && now - (recallGroup.at || 0) < 400; recallGroup.last = n; recallGroup.at = now;
  S.sel.clear(); for (const id of here) S.sel.add(id);
  if (again || !here.length) { // centre on the group (last known positions)
    const pts = ids.map(id => { const e = S.ents.get(id); return e ? [e.rx, e.ry] : S.gpos[id]; }).filter(Boolean);
    if (pts.length) centerOn(pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length);
    S.pendSel = { ids, until: now + 2500 };
  }
  updatePanel(true); sfx('click');
}

// ---------------- touch controls ----------------
// tap = select / command, drag = pan, pinch = zoom, long-press + drag = box select, double-tap = select all of type
let tch = null, lastTap = { t: 0, id: 0 };
cv.addEventListener('touchstart', e => {
  e.preventDefault(); initAudio();
  if (!S.joined) return;
  if (e.touches.length >= 2) {
    if (tch && tch.timer) clearTimeout(tch.timer);
    const [a, b] = [e.touches[0], e.touches[1]];
    const mx = (a.clientX + b.clientX) / 2, my = (a.clientY + b.clientY) / 2;
    tch = { mode: 'pinch', d0: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z0: S.cam.z, w: screenToWorld(mx, my) };
    drag = null;
    return;
  }
  const t = e.touches[0];
  S.camV = null;
  tch = { mode: S.boxMode && !S.build ? 'box' : 'pending', x0: t.clientX, y0: t.clientY, cx: S.cam.x, cy: S.cam.y, hist: [[t.clientX, t.clientY, performance.now()]] };
  if (tch.mode === 'box') { drag = { x0: tch.x0, y0: tch.y0, x1: tch.x0, y1: tch.y0 }; return; }
  tch.timer = setTimeout(() => {
    if (!tch || tch.mode !== 'pending' || S.build) return;
    const e2 = pickEntity(tch.x0, tch.y0);
    if (e2 && e2.k === 'u' && e2.owner === S.me) { // long-press a unit: everyone of that kind on screen
      S.sel.clear(); for (const o of onScreen()) if (o.k === 'u' && o.owner === S.me && o.type === e2.type) S.sel.add(o.id);
      updatePanel(true); sfx('ack'); navigator.vibrate && navigator.vibrate(25); tch.mode = 'done'; return;
    }
    tch.mode = 'box'; drag = { x0: tch.x0, y0: tch.y0, x1: tch.x0, y1: tch.y0 }; navigator.vibrate && navigator.vibrate(25);
  }, 450);
}, { passive: false });
cv.addEventListener('touchmove', e => {
  e.preventDefault();
  if (!tch) return;
  if (tch.mode === 'pinch' && e.touches.length >= 2) {
    const [a, b] = [e.touches[0], e.touches[1]];
    const mx = (a.clientX + b.clientX) / 2, my = (a.clientY + b.clientY) / 2;
    S.cam.z = Math.max(MIN_Z, Math.min(2, tch.z0 * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / tch.d0));
    S.cam.x = tch.w[0] - (mx - innerWidth / 2) / S.cam.z; S.cam.y = tch.w[1] - (my - innerHeight / 2) / S.cam.z;
    clampCam(); return;
  }
  const t = e.touches[0];
  if (tch.mode === 'pending' && Math.hypot(t.clientX - tch.x0, t.clientY - tch.y0) > 12) { clearTimeout(tch.timer); tch.mode = 'pan'; }
  if (tch.mode === 'pan') { S.cam.x = tch.cx - (t.clientX - tch.x0) / S.cam.z; S.cam.y = tch.cy - (t.clientY - tch.y0) / S.cam.z; clampCam(); tch.hist.push([t.clientX, t.clientY, performance.now()]); if (tch.hist.length > 6) tch.hist.shift(); }
  else if (tch.mode === 'box' && drag) { drag.x1 = t.clientX; drag.y1 = t.clientY; }
}, { passive: false });
cv.addEventListener('touchend', e => {
  e.preventDefault();
  if (!tch) return;
  if (e.touches.length > 0) { if (tch.mode === 'pinch') tch.mode = 'done'; return; }
  clearTimeout(tch.timer);
  if (tch.mode === 'pending') onTap(tch.x0, tch.y0);
  else if (tch.mode === 'box' && drag) { const d = drag; drag = null; if (Math.abs(d.x1 - d.x0) > 10 || Math.abs(d.y1 - d.y0) > 10) { boxSelect(d, false); if (S.boxMode) { S.boxMode = false; tbarUpdate(); } } }
  else if (tch.mode === 'pan' && tch.hist.length > 1) { // flick: the map keeps gliding and slows down
    const a = tch.hist[0], b = tch.hist[tch.hist.length - 1], dtm = b[2] - a[2];
    if (dtm > 0 && performance.now() - b[2] < 80) S.camV = [-(b[0] - a[0]) / dtm * 1000 / S.cam.z, -(b[1] - a[1]) / dtm * 1000 / S.cam.z];
  }
  tch = null;
}, { passive: false });
cv.addEventListener('touchcancel', () => { if (tch) clearTimeout(tch.timer); tch = null; drag = null; });

function onTap(px, py) {
  mouse = { x: px, y: py, over: false };
  if (S.build) {
    const [tx, ty] = screenToTile(px, py);
    if (isLine(S.build)) { mouse.over = true; S.touchGhost = null; placeBuilding(false); if (S.lineStart) S.touchGhost = [tx, ty]; else S.touchGhost = null; return; }
    const s = BUILDINGS[S.build].size, g = ghost();
    // first tap shows where it goes, tapping on it again confirms
    if (g && S.touchGhost && tx >= g.x - 0.5 && tx < g.x + s + 0.5 && ty >= g.y - 0.5 && ty < g.y + s + 0.5) { placeBuilding(false); S.touchGhost = null; }
    else { S.touchGhost = [tx, ty]; sfx('click'); if (!S.tappedOnce) { S.tappedOnce = true; toast(KA.tapAgain); } }
    return;
  }
  const e = pickEntity(px, py);
  const own = selectedOwn(), units = own.filter(u => u.k === 'u');
  const now = performance.now();
  if (S.amove && units.length) { // attack-move: go there and fight whatever is on the way
    const [x, y] = screenToTile(px, py); send({ t: 'amove', ids: units.map(u => u.id), x, y }); S.fx.push({ k: 'marker', x, y, t: now, d: 600, c: '#ff5040' }); sfx('ack'); voice('attack');
    S.amove = false; tbarUpdate(); return;
  }
  if (e && e.owner === S.me) {
    const vills = units.some(u => u.type === 'villager'), nuns = units.some(u => u.type === 'nun');
    const hurt = e.hp < 100;
    const cmd = units.length && !S.sel.has(e.id) && (
      (e.k === 'b' && vills && (e.progress < 100 || hurt || BUILDINGS[e.type].farm || (BUILDINGS[e.type].drop && units.some(u => u.carry)))) ||
      (nuns && hurt));
    if (cmd) { onRightClick(px, py); return; }
    if (e.k === 'u' && lastTap.id === e.id && now - lastTap.t < 400) {
      for (const o of S.ents.values()) if (o.k === 'u' && o.owner === S.me && o.type === e.type) S.sel.add(o.id);
    } else { S.sel.clear(); S.sel.add(e.id); }
    lastTap = { t: now, id: e.id };
    sfx('click');
    if (e.k === 'u') voice(e.type === 'villager' ? 'select_villager' : e.type === 'nun' ? 'select_nun' : e.type === 'priest' ? 'select_priest' : 'select_military');
    updatePanel(true); return;
  }
  if (units.length) { onRightClick(px, py); return; }
  S.sel.clear();
  if (e) { S.sel.add(e.id); sfx('click'); }
  updatePanel(true);
}

// ---------------- touch command bar + panel drawer ----------------
function onScreen() { const [w0x, w0y] = screenToWorld(0, 0), [w1x, w1y] = screenToWorld(innerWidth, innerHeight); return [...S.ents.values()].filter(e => { const [x, y] = iso(e.k === 'u' ? e.rx : e.x + e.size / 2, e.k === 'u' ? e.ry : e.y + e.size / 2); return x >= w0x && x <= w1x && y >= w0y && y <= w1y; }); }
function tbarUpdate() {
  const units = selectedOwn().filter(u => u.k === 'u');
  $('tb-box').classList.toggle('on', !!S.boxMode); $('tb-amove').classList.toggle('on', !!S.amove);
  for (const id of ['tb-amove', 'tb-stop', 'tb-clear']) $(id).classList.toggle('hidden', !units.length && !(id === 'tb-clear' && S.sel.size));
}
const tbBtn = (id, emoji, label, fn) => { $(id).innerHTML = `<span class="em">${emoji}</span><span class="tl">${label}</span>`; $(id).onclick = (e) => { e.preventDefault(); initAudio(); sfx('click'); fn(); tbarUpdate(); }; };
tbBtn('tb-army', '⚔', KA.tbar.army, () => { // all soldiers on screen; tap again: every soldier you can see
  const mil = (e) => e.k === 'u' && e.owner === S.me && e.type !== 'villager' && UNITS[e.type] && UNITS[e.type].atk > 0;
  const scr = onScreen().filter(mil), all = [...S.ents.values()].filter(mil);
  const again = scr.length && scr.every(e => S.sel.has(e.id)) && S.sel.size === scr.length;
  S.sel.clear(); for (const e of (again ? all : scr)) S.sel.add(e.id);
  if (!S.sel.size) toast(KA.tbar.noArmy); updatePanel(true);
});
tbBtn('tb-idle', '💤', KA.tbar.idle, () => idleJump(0));
tbBtn('tb-box', '⬚', KA.tbar.box, () => { S.boxMode = !S.boxMode; S.amove = false; if (S.boxMode) toast(KA.tbar.boxHint); });
tbBtn('tb-amove', '➹', KA.tbar.amove, () => { S.amove = !S.amove; S.boxMode = false; if (S.amove) toast(KA.tbar.amoveHint); });
tbBtn('tb-stop', '✋', KA.tbar.stop, () => { const u = selectedOwn().filter(e => e.k === 'u'); if (u.length) send({ t: 'stop', ids: u.map(e => e.id) }); });
tbBtn('tb-home', '🏠', KA.tbar.home, () => { if (S.home) centerOn(S.home[0] + 1.5, S.home[1] + 1.5); });
tbBtn('tb-map', '🗺', KA.tbar.map, () => document.body.classList.toggle('bigmap'));
tbBtn('tb-rot', '⟳', KA.tbar.rot, () => $('btn-rotate').click());
tbBtn('tb-clear', '✕', KA.tbar.clear, () => { S.sel.clear(); S.amove = false; updatePanel(true); });
setInterval(() => { if (TOUCH && S.joined) tbarUpdate(); }, 400);
// B8: the phone panel has three states — closed, normal, big. Tap the handle to go round; swipe up/down to step.
const PANEL_STATES = ['closed', 'normal', 'big'];
function panelState() { const b = document.body.classList; return b.contains('panel-hidden') ? 'closed' : b.contains('drawer-open') ? 'big' : 'normal'; }
function setPanelState(st) {
  const b = document.body.classList; b.toggle('panel-hidden', st === 'closed'); b.toggle('drawer-open', st === 'big');
  $('drawer-handle').dataset.st = st; $('drawer-handle').title = KA.panelStates[st];
  if (st !== 'closed' && S.joined) updatePanel(true);
}
let handleSwipe = 0;
$('drawer-handle').addEventListener('click', (e) => { e.preventDefault(); if (Date.now() - handleSwipe < 400) return; const st = panelState(); setPanelState(st === 'normal' ? 'big' : st === 'big' ? 'closed' : 'normal'); sfx('click'); });
{ let y0 = 0; $('drawer-handle').addEventListener('touchstart', e => { y0 = e.touches[0].clientY; }, { passive: true });
  $('drawer-handle').addEventListener('touchend', e => {
    const dy = e.changedTouches[0].clientY - y0, i = PANEL_STATES.indexOf(panelState());
    if (Math.abs(dy) > 25) { handleSwipe = Date.now(); setPanelState(PANEL_STATES[Math.max(0, Math.min(2, i + (dy < 0 ? 1 : -1)))]); sfx('click'); }
  }, { passive: true }); }
document.body.classList.remove('panel-hidden', 'drawer-open'); $('drawer-handle').dataset.st = 'normal';

// fullscreen + landscape (phones)
$('btn-full').onclick = async () => {
  try {
    if (!document.fullscreenElement) { await document.documentElement.requestFullscreen(); await screen.orientation.lock('landscape').catch(() => { }); }
    else await document.exitFullscreen();
  } catch { }
};
$('btn-chat').onclick = () => { document.body.classList.toggle('chat-open'); if (document.body.classList.contains('chat-open')) $('chat-input').focus(); };
$('rotate-ok').onclick = () => { $('rotate').classList.add('dismissed'); };

// ---------------- UI ----------------
function toast(text, kind = '', onClick = null) {
  const d = document.createElement('div'); d.className = 'toast ' + kind + (onClick ? ' click' : ''); d.textContent = text;
  if (onClick) d.onclick = () => { onClick(); d.remove(); };
  $('toasts').appendChild(d);
  setTimeout(() => d.classList.add('out'), 2600); setTimeout(() => d.remove(), 3200);
  while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
}
// chat with three channels: all / team / private (/w name text)
S.chatCh = 'all'; S.chatUnread = { team: 0, pm: 0 }; S.pmWith = '';
function addChat(from, color, text, pid, ch = 'all', to = '') {
  const d = document.createElement('div'); d.dataset.ch = ch; d.className = 'cm-' + ch;
  if (ch !== 'all') { const tag = document.createElement('span'); tag.className = 'ctag'; tag.textContent = ch === 'team' ? KA.chat.teamTag : (pid === S.me ? `→ ${to}` : KA.chat.pmTag); d.appendChild(tag); }
  const n = document.createElement('b'); n.style.color = color; const pp = pid && S.players.get(pid);
  if (pp) { n.innerHTML = nameHtml(pp) + ': '; } else n.textContent = from + ': ';
  d.appendChild(n); d.appendChild(document.createTextNode(text));
  if (ch === 'pm' && pid !== S.me) { S.pmWith = from; n.style.cursor = 'pointer'; }
  n.onclick = () => { if (pid && pid !== S.me) { setChatCh('pm'); S.pmWith = from; $('chat-input').value = ''; $('chat-input').placeholder = KA.chat.to.replace('{n}', from); $('chat-input').focus(); } };
  d.style.display = S.chatCh === 'all' || S.chatCh === ch ? '' : 'none';
  $('chat-log').appendChild(d);
  while ($('chat-log').children.length > 60) $('chat-log').firstChild.remove();
  $('chat-log').scrollTop = 1e6;
  if (ch !== 'all' && S.chatCh !== ch && pid !== S.me) { S.chatUnread[ch]++; chatTabs(); }
  sfx('chat');
}
function chatTabs() {
  document.querySelectorAll('.chat-tabs [data-ch]').forEach(b => { const ch = b.dataset.ch, n = S.chatUnread[ch] || 0; b.classList.toggle('on', ch === S.chatCh); b.innerHTML = KA.chat.tabs[ch] + (n ? ` <i>${n}</i>` : ''); });
}
function setChatCh(ch) {
  S.chatCh = ch; S.chatUnread[ch] = 0; chatTabs();
  for (const d of $('chat-log').children) d.style.display = ch === 'all' || d.dataset.ch === ch ? '' : 'none';
  $('chat-input').placeholder = ch === 'team' ? KA.chat.teamPh : ch === 'pm' ? (S.pmWith ? KA.chat.to.replace('{n}', S.pmWith) : KA.chat.pmPh) : KA.chatPh;
  $('chat-log').scrollTop = 1e6;
}
function sendChat(v) {
  const w = /^\/(w|მ)\s+(\S+)\s+(.+)$/.exec(v); // "/w name text" works from any tab; text-ok: Georgian command alias
  if (w) { S.pmWith = w[2]; send({ t: 'chat', ch: 'pm', to: w[2], text: w[3] }); return; }
  if (S.chatCh === 'pm') { if (!S.pmWith) { toast(KA.chat.pmPh, 'warn'); return; } send({ t: 'chat', ch: 'pm', to: S.pmWith, text: v }); return; }
  send({ t: 'chat', ch: S.chatCh, text: v });
}
document.querySelectorAll('.chat-tabs [data-ch]').forEach(b => b.onclick = (e) => { e.preventDefault(); setChatCh(b.dataset.ch); $('chat-input').focus(); });
const fmtTime = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return d ? `${d}${KA.days} ${h}${KA.hours}` : h ? `${h}${KA.hours} ${m}${KA.mins}` : `${m}:${String(s % 60).padStart(2, '0')}`;
};
const costStr = (c) => Object.entries(c).map(([k, v]) => `<span class="${S.res['fwgs'.indexOf(k)] < v ? 'short' : ''}">${ico(k)}${v}</span>`).join(' ');

function updateTop() {
  'fwgs'.split('').forEach((k, i) => { $('r-' + k).textContent = S.res[i]; });
  $('r-pop').textContent = `${S.pop[0]}/${S.pop[1]}`;
  $('r-pop').parentElement.classList.toggle('short', S.pop[0] >= S.pop[1]);
  $('r-glory').textContent = S.glory;
  $('prot').classList.toggle('hidden', !S.prot);
  if (S.prot) $('prot-t').textContent = fmtTime(S.prot);
  $('freeb').classList.toggle('hidden', !S.freeBuilds); if (S.freeBuilds) $('freeb').innerHTML = `${ico('gift')} ${KA.freeBuild} ×${S.freeBuilds}`;
  $('decay').classList.toggle('hidden', !S.decay); if (S.decay) $('decay').textContent = `${KA.decayWarn} ${fmtTime(S.decay)}`;
  $('wipe-t').textContent = fmtTime(S.wipeAt - Date.now());
}

let panelKey = '';
const srcName = (k) => k[0] === 't' ? (KA.techs[k.slice(2)] || [k])[0] : (KA.cards[k.slice(2)] || [k])[0];
function statsHtml(st) {
  const fmt = (v) => Math.round(v * 10) / 10;
  const row = (key, a, unit = '', pct = false) => {
    if (!a) return '';
    const [base, bonus, src] = a, b = bonus ? `<i class="${bonus > 0 ? 'up' : 'dn'}">(${bonus > 0 ? '+' : ''}${fmt(bonus)}${pct ? '%' : ''})</i>` : '';
    return `<div class="st" data-src='${JSON.stringify(src || [])}' data-n="${KA.st[key]}" title="${KA.st.srcTitle}"><span>${KA.st[key]}</span><b>${fmt(base)}${unit} ${b}</b></div>`;
  };
  let h = '<div class="stats">';
  if (st.atk && st.atk[0]) h += row('atk', st.atk);
  if (st.k === 'u') h += row('arm', st.arm);
  h += row('rng', st.rng);
  if (st.spd) h += row('spd', st.spd, '', true);
  if (st.sight) h += `<div class="st"><span>${KA.st.sight}</span><b>${st.sight}</b></div>`;
  if (st.heal) h += row('heal', [st.heal[0], 0, st.heal[2]], '/' + KA.st.perSec);
  if (st.dmg && st.dmg[0]) h += `<div class="st" data-src='${JSON.stringify(st.dmg[1])}' data-n="${KA.st.dmg}"><span>${KA.st.dmg}</span><b><i class="up">${st.dmg[0]}%</i></b></div>`;
  if (st.vs) for (const [c, n] of Object.entries(st.vs)) h += `<div class="st vs"><span>+${n} ${KA.cls[c]} ${KA.st.vs}</span></div>`;
  if (st.bvs && st.bvs !== 1 && st.atk && st.atk[0]) h += `<div class="st vs"><span>${KA.st.bvs} ×${st.bvs}</span></div>`;
  return h + '</div>';
}
function updatePanel(force) {
  const sel = [...S.sel].map(id => S.ents.get(id)).filter(Boolean);
  const key = sel.map(e => `${e.id}:${e.hp}:${e.st}:${e.carry}:${e.progress}:${(e.q || []).join('.')}:${e.qp}:${e.housed}:${e.stance}:${e.up}:${e.upg}`).join('|') + ':' + (S.form || 0) + S.res.join(',') + S.build;
  if (!force && key === panelKey) return;
  panelKey = key;
  const info = $('info'), act = $('actions');
  info.innerHTML = ''; act.innerHTML = '';
  if (!sel.length) { info.innerHTML = `<div class="hint">${TOUCH ? KA.touchTips : KA.tips}</div>`; return; }
  if (TOUCH) setTimeout(() => { const x = document.createElement('button'); x.className = 'desel'; x.textContent = '✕'; x.onclick = () => { S.sel.clear(); S.build = null; S.touchGhost = null; updatePanel(true); }; info.prepend(x); });
  if (sel.length === 1) {
    const e = sel[0], p = S.players.get(e.owner) || { name: '?', color: '#888' };
    const name = e.k === 'u' ? KA.units[e.type] : KA.blds[e.type];
    const maxHp = e.k === 'u' ? UNITS[e.type].hp : BUILDINGS[e.type].hp;
    let h = `<div class="sel-head"><img src="${icon(e.type)}"><div><div class="sel-name">${name}</div>
      <div class="sel-owner"><i style="background:${p.color}"></i>${esc(p.name)}</div>
      <div class="bar"><b style="width:${e.hp}%"></b></div><small>${KA.hp}: ${Math.round(maxHp * e.hp / 100)}/${maxHp}</small></div></div>`;
    if (S.insp && S.insp.id === e.id) h += statsHtml(S.insp);
    if (e.k === 'b' && e.upg) h += `<div class="queue"><img class="qtech" src="${art('rock')}"><div class="bar small"><b style="width:${e.upg}%"></b></div></div>`;
    if (e.k === 'u') {
      h += `<div class="sel-state">${e.task === 8 && e.st === 0 ? KA.autoOn : (KA.states[e.st] || '')}${e.carry ? ` · ${KA.carrying} ${ico(e.carry)}` : ''}</div>`;
      h += `<div class="sel-desc">${KA.desc[e.type]}</div>`;
    } else {
      if (e.progress < 100) h += `<div class="sel-state">${KA.underConstruction}: ${e.progress}%</div>`;
      else h += `<div class="sel-desc">${KA.desc[e.type]}</div>`;
      if (e.owner === S.me && e.q.length) {
        h += `<div class="queue">${e.q.map((q, i) => (q >= 100 ? `<img class="qtech" src="${art(TECH_LIST[q - 100])}" title="${KA.cancel}" data-cancel="1">` : `<img src="${icon(UNIT_TYPES[q])}" title="${KA.cancel}" data-cancel="1">`) + (i === 0 ? `<div class="bar small"><b style="width:${e.qp}%"></b></div>` : '')).join('')}</div>`;
        if (e.housed) h += `<div class="warn">${KA.housed}</div>`;
      }
    }
    info.innerHTML = h;
    info.querySelectorAll('[data-src]').forEach(el => el.onclick = () => { const l = JSON.parse(el.dataset.src); toast(`${el.dataset.n}: ${l.length ? l.map(srcName).join(', ') : KA.st.noSrc}`); });
    info.querySelectorAll('[data-cancel]').forEach(el => el.onclick = () => send({ t: 'cancel', id: e.id }));
  } else {
    const counts = {};
    sel.forEach(e => { counts[e.type] = (counts[e.type] || 0) + 1; });
    info.innerHTML = `<div class="multi">${Object.entries(counts).map(([t, n]) => `<div><img src="${icon(t)}"><b>${n}</b></div>`).join('')}</div>`;
  }
  const own = sel.filter(e => mine(e));
  if (S.admin && sel.length === 1 && sel[0].k === 'b' && sel[0].owner !== S.me) { // ⚡ admin lightning on someone else's building
    const b = document.createElement('button'); b.className = 'danger'; b.innerHTML = `<img src="${art('bolt')}"><span class="lbl">${KA.adm.bolt}</span>`;
    b.onclick = () => { if (confirm(KA.adm.boltSure)) { send({ t: 'adm', a: 'bolt', id: sel[0].id }); sfx('click'); } };
    act.appendChild(b);
  }
  if (!own.length) return;
  const vs = own.filter(e => e.k === 'u' && e.type === 'villager');
  if (vs.length) {
    const box = document.createElement('div'); box.className = 'autobox'; box.title = KA.autoTitle;
    box.innerHTML = `<b>${KA.auto}</b><div class="autobtns">${'fwgs'.split('').map(r => `<button data-r="${r}"><img src="${art(r)}">${KA.autoNames[r]}</button>`).join('')}</div>`;
    box.querySelectorAll('button').forEach(b => b.onclick = () => { initAudio(); sfx('click'); send({ t: 'auto', ids: vs.map(v => v.id), r: b.dataset.r }); });
    info.appendChild(box);
  }
  const sold = own.filter(e => e.k === 'u' && MILITARY_SET.has(e.type));
  if (sold.length) {
    const cur = sold.every(e => e.stance === sold[0].stance) ? sold[0].stance : -1;
    const box = document.createElement('div'); box.className = 'stancebox';
    box.innerHTML = KA.stances.map(([nm, tt], i) => `<button data-s="${i}" title="${tt}" class="${cur === i ? 'on' : ''}">${nm}</button>`).join('');
    box.querySelectorAll('button').forEach(b => b.onclick = () => { initAudio(); sfx('click'); const s2 = +b.dataset.s; sold.forEach(e => e.stance = s2); send({ t: 'stance', ids: sold.map(e => e.id), s: s2 }); updatePanel(true); });
    info.appendChild(box);
  }
  if (sold.length > 1) {
    const box = document.createElement('div'); box.className = 'formbox';
    box.innerHTML = `<b>${KA.formTitle}</b><div>` + KA.forms.map(([nm, ic, tt], i) => `<button data-f="${i + 1}" title="${tt}" class="${S.form === i + 1 ? 'on' : ''}"><img src="${art(ic)}">${nm}</button>`).join('') + '</div>';
    box.querySelectorAll('button').forEach(b => b.onclick = () => {
      initAudio(); sfx('click'); const f = +b.dataset.f; S.form = S.form === f ? 0 : f;
      if (S.form) { let cx = 0, cy = 0; for (const e of sold) { cx += e.x; cy += e.y; } send({ t: 'rc', ids: sold.map(e => e.id), x: cx / sold.length, y: cy / sold.length, f: S.form }); }
      updatePanel(true);
    });
    info.appendChild(box);
  }
  let hot = 1;
  const btn = (label, img, cost, fn, title = '', extra = '') => {
    const b = document.createElement('button'); if (hot <= 9) b.dataset.hot = hot;
    b.innerHTML = `${img ? `<img src="${img}">` : ''}<span class="lbl">${label}</span>${cost ? `<span class="cost">${cost}</span>` : ''}${hot <= 9 ? `<kbd>${hot}</kbd>` : ''}`;
    // rich tooltip: name, cost, what it does, hotkey
    b.dataset.tip = `<b>${label}</b>${cost ? `<div class="tcost">${cost}</div>` : ''}${title ? `<div>${title}</div>` : ''}${extra ? `<div class="muted">${extra}</div>` : ''}${hot <= 9 ? `<div class="muted">${KA.hotkeyWord}: <kbd>${hot}</kbd></div>` : ''}`; hot++;
    b.onclick = (ev) => { initAudio(); sfx('click'); hideTip(); fn(ev); }; act.appendChild(b);
    if (title) b.oncontextmenu = (ev) => { ev.preventDefault(); toast(`${label.replace(/<[^>]+>/g, '')}: ${title}`); };
    if (!TOUCH) { b.onmouseenter = () => showTip(b); b.onmouseleave = hideTip; }
    return b;
  };
  const vills = own.filter(e => e.k === 'u' && e.type === 'villager');
  if (vills.length) {
    const page = S.bpage === 'market' ? [] : BUILD_MENU;
    if (S.bpage === 'market') { const bk = btn(`◂ ${KA.back}`, null, '', () => { S.bpage = null; S.build = null; updatePanel(true); }); bk.classList.add('pagebtn'); marketPage(btn, act); }
    for (const t of page) {
      const b = btn(KA.blds[t], icon(t), costStr(BUILDINGS[t].cost), () => { S.build = t; S.lineStart = null; S.touchGhost = null; if (isLine(t)) toast(KA.lineHint); else if (TOUCH) toast(KA.tapPlace); updatePanel(true); }, KA.desc[t], BUILDINGS[t].needs === 'market' ? KA.needsMarket : '');
      if (S.build === t) b.classList.add('active');
    }
    if (S.bpage !== 'market') { const mb = btn(`${KA.blds.market} ▸`, icon('market'), '', () => { S.bpage = 'market'; S.build = null; updatePanel(true); }, KA.marketPage); mb.classList.add('pagebtn'); if (Object.keys(S.tokens || {}).length) mb.classList.add('hot'); }
  }
  const trs = own.filter(e => e.k === 'u' && e.type === 'transport');
  if (trs.length) {
    const n = trs.reduce((a, e) => a + (e.cargo || 0), 0);
    btn(`${KA.unload} (${n}/${UNITS.transport.cap * trs.length})`, icon('transport'), '', () => send({ t: 'unload', ids: trs.map(e => e.id) }), KA.unloadHelp);
  }
  if (own.length === 1 && own[0].type === 'mine' && own[0].progress >= 100) { // mine: who's working, output, fill it up
    const mb = own[0], n = mb.mw || 0, W5 = BUILDINGS.mine.workers;
    const info = document.createElement('div'); info.className = 'mineinfo';
    info.innerHTML = `<b>⛏ ${n}/${W5}</b> ${KA.mineWorkers}<span>${KA.mineRate.replace('{g}', (n * 6).toFixed(0)).replace('{s}', (n * 12).toFixed(0))}</span>`;
    act.appendChild(info);
    if (n < W5) btn(KA.mineFill, icon('villager'), '', () => send({ t: 'minefill', id: mb.id }), KA.mineFillHelp);
  }
  if (own.length === 1 && own[0].k === 'b' && own[0].type === 'sign' && own[0].progress >= 100) {
    const sg = own[0];
    btn(KA.signName, icon('sign'), '', () => { const v = prompt(KA.signAsk, sg.label || ''); if (v !== null) send({ t: 'sign', id: sg.id, text: v.slice(0, RULES.signLen) }); });
  }
  if (own.length === 1 && own[0].k === 'b' && own[0].progress >= 100 && BUILDINGS[own[0].type].trains) {
    const bb = own[0];
    for (const t of BUILDINGS[bb.type].trains) {
      const b = btn(KA.units[t], icon(t), costStr(UNITS[t].cost), (ev) => { S.lastTrain = t; send({ t: 'train', id: bb.id, type: t, n: ev && ev.shiftKey ? 5 : 1 }); }, KA.desc[t], KA.batchHint);
      if (bb.rep === t) b.classList.add('repeat');
    }
    const rt = bb.rep || (BUILDINGS[bb.type].trains.includes(S.lastTrain) ? S.lastTrain : BUILDINGS[bb.type].trains[0]);
    const rb = btn(`↻ ${KA.repeat}`, icon(rt), '', () => { send({ t: 'repeat', id: bb.id, type: bb.rep ? null : rt }); toast(bb.rep ? KA.repeatOff : KA.repeatOn.replace('{u}', KA.units[rt])); }, KA.repeatHelp);
    rb.classList.toggle('on', !!bb.rep);
  }
  if (own.length === 1 && own[0].k === 'b' && own[0].progress >= 100 && BUILDINGS[own[0].type].researches) {
    for (const t of BUILDINGS[own[0].type].researches) {
      if (S.tech.has(t) || S.researching.has(t)) continue;
      if (TECHS[t].req && !S.tech.has(TECHS[t].req)) continue;
      const [nm, ds] = KA.techs[t];
      const b = btn(nm, art(t), costStr(TECHS[t].cost), () => send({ t: 'research', id: own[0].id, tech: t }), ds);
      b.classList.add('tech'); if (TIER[t]) b.insertAdjacentHTML('beforeend', `<span class="tier">${TIER[t]}</span>`);
    }
  }
  if (own.length === 1 && own[0].type === 'market' && own[0].progress >= 100) {
    btn(KA.marketTitle, art('market'), '', () => openMarket());
    marketPage(btn, act);
  }
  if (own.length === 1 && own[0].k === 'b' && BUILDINGS[own[0].type].truce && own[0].progress >= 100) { const b = btn(KA.truceBtn, art('truce'), costStr({ g: RULES.truceGold }), () => send({ t: 'truce', id: own[0].id }), KA.truceDesc); b.classList.add('tech'); }
  if (own.length === 1 && own[0].type === 'tower' && own[0].progress >= 100 && !own[0].up && !own[0].upg) { const b = btn(KA.techs.rock[0], art('rock'), costStr(RULES.rockCost), () => send({ t: 'rock', id: own[0].id }), KA.techs.rock[1]); b.classList.add('tech'); }
  if (own.some(e => e.k === 'u')) btn(KA.stop, null, '', () => send({ t: 'stop', ids: own.map(e => e.id) }));
  const del = btn(KA.del, null, '', () => { for (const e of own) send({ t: 'del', id: e.id }); }); del.classList.add('danger'); delete del.dataset.hot; (del.querySelector('kbd') || del.appendChild(document.createElement('kbd'))).textContent = 'Del'; hot--;
}
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// icons rendered from the same drawing code as the game
const iconCache = new Map();
function icon(type) {
  if (iconCache.has(type)) return iconCache.get(type);
  const c = document.createElement('canvas'); c.width = c.height = 96;
  const g = c.getContext('2d');
  const savedR = VIEW.r; VIEW.r = 0;
  const color = S.players.get(S.me)?.color || '#d33c3c';
  if (BUILDINGS[type]) {
    const s = BUILDINGS[type].size;
    const tall = { tc: 92, house: 40, camp: 30, farm: 16, barracks: 56, stable: 46, tower: 88, fence: 26, wall: 40, gate: 50, road: 4, bridge: 10, post: 70, well: 30, campfire: 22, sign: 40, smithy: 56, church: 118, market: 40, fortress: 110, palace: 140 }[type] || 80;
    const sc = Math.min(84 / (s * 32 + tall), 88 / (s * 64));
    const [bx, by] = iso(s, s);
    g.translate(48, 92); g.scale(sc, sc); g.translate(-bx, -by);
    R.drawBuilding(g, { type, x: 0, y: 0, size: s, progress: 100, links: [[1, -1], [-1, 1]] }, color, false);
  } else {
    g.translate(48, 84); g.scale(3, 3);
    R.drawUnit(g, { type, rx: 0, ry: 0, id: 1, face: 1 }, color, false);
  }
  VIEW.r = savedR;
  const url = c.toDataURL(); iconCache.set(type, url); return url;
}

// leaderboard / help / login
function closeOverlays() { for (const id of ['board', 'help', 'surrender', 'georgia', 'market', 'teamdlg', 'boxdlg', 'donate', 'admin', 'shop', 'menu', 'logdlg', 'keysdlg', 'ideas']) $(id).classList.add('hidden'); hideTip(); }
$('btn-board').onclick = () => {
  const rows = [...S.players.values()].sort((a, b) => b.glory - a.glory);
  const myTeam = S.team;
  $('board-body').innerHTML = rows.filter(p => !p.sys && !p.adm).map((p, i) => `<tr class="${p.id === S.me ? 'me' : ''}"><td>${i + 1}</td><td><i style="background:${p.color}"></i>${nameHtml(p)} ${p.online ? '<span class="on">●</span>' : ''}${p.team ? ` <small title="${KA.teamTitle}">[${myTeam && p.team === myTeam ? '★' : '#' + p.team}]</small>` : ''}</td><td>${ico('g')} ${p.glory}</td><td>${p.cities}</td><td>${p.kills}</td></tr>`).join('') + (S.cards.length ? `<tr><td colspan="5" class="mycards"><b>${KA.myCards}:</b> ${S.cards.map(c => KA.cards[c][0]).join(', ')}</td></tr>` : '');
  $('board').classList.toggle('hidden');
};
$('btn-help').onclick = () => $('help').classList.toggle('hidden');
function updateAudioBtns() {
  tileState('btn-sound', !audio.muted); tileState('btn-music', music.on);
}
$('btn-sound').onclick = () => { initAudio(); setMuted(!audio.muted); localStorage.setItem('kolkheti_muted', audio.muted ? '1' : '0'); updateAudioBtns(); };
$('btn-music').onclick = () => { initAudio(); setMusic(!music.on); localStorage.setItem('kolkheti_music', music.on ? '1' : '0'); updateAudioBtns(); };
$('btn-rotate').onclick = () => rotateView(1);
function updateGfxBtn() { const b = $('btn-gfx'); tileState('btn-gfx', R.hi, R.hi ? 'HD' : 'SD'); b.title = R.hi ? KA.gfxHi : KA.gfxLo; }
// ---------------- shop ----------------
$('btn-shop').onclick = () => { openDlg('shop'); send({ t: 'me' }); renderShop(); };
function renderShop(buying) {
  if ($('shop').classList.contains('hidden') || !S.shop) return;
  const me = S.shop, look = me.look || {}, vip = me.vip > 0;
  const cats = [['skin', KA.shop.cat.skin], ['banner', KA.shop.cat.banner], ['color', KA.shop.cat.color], ['frame', KA.shop.cat.frame], ['pass', KA.shop.cat.pass]];
  let h = `<div class="coinbar"><img src="${coinArt()}"><b>${me.coins || 0}</b> ${KA.coin.name}<span class="sp"></span><button id="coin-buy">${KA.coin.get}</button><button id="coin-donate" class="secondary">❤ ${KA.coin.donate}</button><button id="coin-ad" class="secondary" ${me.ads ? '' : 'disabled'}>${me.ads ? KA.coin.ad : KA.coin.adSoon}</button></div><p class="muted">${KA.shop.intro}</p>`;
  if (vip) h += `<p class="vip">${KA.shop.passLeft} ${fmtTime(me.vip)}</p>`;
  for (const [k, label] of cats) {
    const items = Object.entries(SHOP).filter(([, d]) => d.k === k).map(([id]) => id);
    if (k === 'banner' && vip) items.push('ban_pass'); if (k === 'frame' && vip) items.push('fr_pass');
    h += `<h3>${label}</h3><div class="shop-grid">` + items.map(id => {
      const own = id === 'ban_pass' || id === 'fr_pass' ? vip : (me.owned || []).includes(id), on = look[k] === id, d = SHOP[id];
      const poor = d && (me.coins || 0) < d.coins;
      const act = id === 'pass' ? `<button data-buy="${id}" ${poor ? 'class="poor"' : ''}>${vip ? KA.shop.extend : KA.shop.buy}</button>` : own ? `<button data-eq="${k}" data-item="${on ? '' : id}" class="${on ? 'on' : ''}">${on ? KA.shop.off : KA.shop.use}</button>` : `<button data-buy="${id}" ${poor ? 'class="poor"' : ''}>${KA.shop.buy}</button>`;
      return `<div class="shop-item ${on ? 'equipped' : ''}"><img src="${shopArt(id)}"><b>${KA.shop.items[id]}</b><span class="price">${d ? `<img src="${coinArt()}">${d.coins}` : KA.shop.passOnly}</span>${act}</div>`;
    }).join('') + '</div>';
  }
  if (buying === 'packs') { // coin packs: pay by bank transfer, the admin confirms
    h = `<h3>${KA.coin.packs}</h3><p class="muted">${KA.coin.rate}</p><div class="shop-grid">` + Object.entries(COIN_PACKS).map(([id, p]) => `<div class="shop-item"><img src="${coinArt(3)}"><b>${p.coins} ${KA.coin.name}</b><span>${p.gel} ₾</span><button data-pack="${id}">${KA.shop.buy}</button></div>`).join('') + `</div><div class="adm-row"><button id="shop-back" class="secondary">${KA.shop.back}</button></div>`;
  } else if (buying && COIN_PACKS[buying]) {
    const d = COIN_PACKS[buying], code = `KOLKHETI ${S.name} ${buying}`;
    h = `<div class="pay"><h3>${d.coins} ${KA.coin.name} — ${d.gel} ₾</h3><p>${KA.shop.payHow} <b>${d.gel} ₾</b></p><div class="acc"><a class="btn-link primary" href="${esc(S.donateUrl || '#')}" target="_blank" rel="noopener">${KA.shop.payGo}</a></div><p>${KA.shop.payNote}</p><div class="acc"><code>${esc(code)}</code> <button id="shop-copy" class="secondary small-btn">${KA.shop.copy}</button></div><p>${KA.shop.payStep3}</p><p class="muted">${KA.shop.payWait}</p><div class="adm-row"><button id="shop-paid">${KA.shop.paid}</button><button id="shop-back" class="secondary">${KA.shop.back}</button></div></div>` + (me.req ? `<p class="muted">${KA.shop.pending}: ${KA.shop.items[me.req]}</p>` : '');
  } else if (me.req) h = `<p class="vip">${KA.shop.pending}: ${COIN_PACKS[me.req] ? COIN_PACKS[me.req].coins + ' ' + KA.coin.name : KA.shop.items[me.req] || me.req}</p>` + h;
  $('shop-body').innerHTML = h;
  $('shop-body').querySelectorAll('[data-eq]').forEach(b => b.onclick = () => { sfx('click'); send({ t: 'equip', kind: b.dataset.eq, item: b.dataset.item || null }); });
  $('shop-body').querySelectorAll('[data-buy]').forEach(b => b.onclick = () => { const id = b.dataset.buy; if ((me.coins || 0) < SHOP[id].coins) { toast(KA.coin.need.replace('{n}', SHOP[id].coins - (me.coins || 0)), 'warn'); renderShop('packs'); return; } if (confirm(KA.coin.sure.replace('{i}', KA.shop.items[id]).replace('{n}', SHOP[id].coins))) { send({ t: 'buy', item: id }); sfx('coins'); } });
  $('shop-body').querySelectorAll('[data-pack]').forEach(b => b.onclick = () => { sfx('click'); renderShop(b.dataset.pack); });
  if ($('coin-buy')) $('coin-buy').onclick = () => renderShop('packs');
  if ($('coin-donate')) $('coin-donate').onclick = () => $('btn-donate').click();
  if ($('coin-ad')) $('coin-ad').onclick = () => send({ t: 'ad' });
  if (buying === 'packs') { $('shop-back').onclick = () => renderShop(); return; }
  if (buying) {
    $('shop-copy').onclick = () => { navigator.clipboard && navigator.clipboard.writeText(`KOLKHETI ${S.name} ${buying}`); toast(KA.shop.copied); };
    $('shop-paid').onclick = () => { send({ t: 'shopReq', item: buying }); S.shop.req = buying; toast(KA.shop.reqSent); renderShop(); };
    $('shop-back').onclick = () => renderShop();
  }
}
function coinArt(n = 1) { // a gold coin with a cross (or a little stack)
  const key = 'coin' + n; if (shopArtCache.has(key)) return shopArtCache.get(key);
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  for (let k = n - 1; k >= 0; k--) {
    const ox = 32 + (k - (n - 1) / 2) * 10, oy = 34 + k * 3;
    g.fillStyle = '#a8781a'; g.beginPath(); g.ellipse(ox, oy + 3, 20, 20, 0, 0, 7); g.fill();
    const gr = g.createRadialGradient(ox - 6, oy - 7, 3, ox, oy, 22); gr.addColorStop(0, '#fff2a8'); gr.addColorStop(0.5, '#f0c43a'); gr.addColorStop(1, '#c08a1a');
    g.fillStyle = gr; g.beginPath(); g.ellipse(ox, oy, 20, 20, 0, 0, 7); g.fill();
    g.strokeStyle = '#9a6a10'; g.lineWidth = 2; g.beginPath(); g.ellipse(ox, oy, 15, 15, 0, 0, 7); g.stroke();
    g.strokeStyle = '#8a5a08'; g.lineWidth = 3.4; g.beginPath(); g.moveTo(ox, oy - 9); g.lineTo(ox, oy + 9); g.moveTo(ox - 7, oy - 2); g.lineTo(ox + 7, oy - 2); g.stroke();
  }
  const u = c.toDataURL(); shopArtCache.set(key, u); return u;
}
const shopArtCache = new Map();
function shopArt(id) { // small previews drawn with the game's own renderer
  if (shopArtCache.has(id)) return shopArtCache.get(id);
  const c = document.createElement('canvas'); c.width = c.height = 72; const g = c.getContext('2d'), d = SHOP[id] || {}, k = d.k || (id.startsWith('ban') ? 'banner' : 'frame');
  const col = S.players.get(S.me)?.color || '#d33c3c';
  if (k === 'skin') { g.translate(36, 66); g.scale(0.5, 0.5); g.translate(-iso(2, 2)[0], -iso(2, 2)[1]); g.filter = SKIN_FILTER[id]; const sv = VIEW.r; VIEW.r = 0; R.drawBuilding(g, { type: 'house', x: 0, y: 0, size: 2, progress: 100 }, col, false); VIEW.r = sv; }
  else if (k === 'banner') { g.scale(3, 3); g.strokeStyle = '#3a2a1a'; g.lineWidth = 1; g.beginPath(); g.moveTo(5, 22); g.lineTo(5, 3); g.stroke(); R.cloth(g, 5, 4, col, 0.6, id); }
  else if (k === 'color') { g.fillStyle = d.c; g.beginPath(); g.arc(36, 36, 24, 0, 7); g.fill(); g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 3; g.stroke(); }
  else if (k === 'frame') { g.fillStyle = '#2a2018'; g.fillRect(6, 24, 60, 24); const fc = { fr_wood: '#8a5a30', fr_gold: '#e8c060', fr_royal: '#9a4ad8', fr_pass: '#7ab8ff' }[id]; g.strokeStyle = fc; g.lineWidth = 4; g.strokeRect(6, 24, 60, 24); g.fillStyle = fc; g.fillRect(30, 18, 12, 6); }
  else if (k === 'pass') { g.fillStyle = '#e8c060'; g.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 12 : 28, a = -1.57 + i * 0.628; g.lineTo(36 + Math.cos(a) * r, 38 + Math.sin(a) * r); } g.closePath(); g.fill(); g.strokeStyle = '#7a5a10'; g.lineWidth = 2; g.stroke(); }
  const u = c.toDataURL(); shopArtCache.set(id, u); return u;
}
// ---------------- events ----------------
// city and region names come from the text files (editable in Admin → თარგმანი)
function nameGeo(cities, regions) { for (const c of cities || []) c.name = (KA.cityNames && KA.cityNames[c.en]) || c.en; for (const r of regions || []) r.name = KA.regions[r.id] || r.id; }
function onEventNews(m) {
  if (m.e === 'start') {
    const where = m.where != null && S.cities[m.where] ? S.cities[m.where].name : '';
    showAnn(KA.ev.start[m.k] + (m.k === 'fleece' && where ? ' ' + KA.ev.near.replace('{c}', where) : '') + (m.target ? ' ' + KA.ev.aimed.replace('{n}', m.target) + (where ? ' ' + KA.ev.near.replace('{c}', where) : '') : (m.region && KA.regions[m.region] ? ' ' + KA.ev.inRegion.replace('{r}', KA.regionsIn[m.region] || KA.regions[m.region]) : '')));
    S.invRegion = m.region || null;
    if (m.spots) { S.invSpots = m.spots; for (const [x, y] of m.spots) S.pings.push({ x, y, t: performance.now() }); }
    if (EVENTS[m.k].boss) { sfx('horn'); setTimeout(() => voice('boss'), 1600); if (where) { const c = S.cities[m.where]; S.pings.push({ x: c.x, y: c.y, t: performance.now() }); } }
    logEvent(KA.ev.name[m.k]);
    if (m.k === 'fleece' && where) { const c = S.cities[m.where]; S.pings.push({ x: c.x, y: c.y, t: performance.now() }); }
    S.evt = [m.k, Math.round((m.until - Date.now()) / 1000), 0, []]; S.evtAt = performance.now(); updateEventHud();
  } else {
    if (!m.lost && m.winners && m.winners.includes(S.name)) sfx('victory');
    showAnn(m.lost ? KA.ev.bossLost : KA.ev.end[m.k] + ' ' + (m.winners && m.winners.length ? KA.ev.winners + ' ' + m.winners.join(', ') : KA.ev.noWinner));
    S.evt = null; S.bs = null; S.invSpots = null; updateEventHud(); logEvent(KA.ev.end[m.k]);
  }
}
function onBossNews(m) {
  if (m.e === 'wave') { if (m.n > 1) { showAnn(KA.ev.wave.replace('{n}', m.n)); sfx('horn'); } }
  else if (m.e === 'retarget') { toast(KA.ev.retarget.replace('{n}', m.name), 'warn'); logEvent(KA.ev.retarget.replace('{n}', m.name)); }
  else if (m.e === 'retreat') { showAnn(KA.ev.retreat); }
}
function updateEventHud() {
  const d = $('event-hud'); if (!S.evt) { d.classList.add('hidden'); return; }
  const [k, left, mine, top] = S.evt, l = Math.max(0, left - Math.floor((performance.now() - S.evtAt) / 1000));
  d.classList.remove('hidden');
  const bs = S.bs && S.bs[0] === k ? S.bs : null;
  const boss = bs ? `<div>${bs[3] ? `${KA.ev.target}: <b>${esc(bs[3])}</b> · ` : (S.invRegion && KA.regions[S.invRegion] ? `📍 <b>${KA.regions[S.invRegion]}</b> · ` : '')}${KA.ev.army}: <b>${bs[1]}</b></div><div class="bossbar"><span>${KA.ev.lord}</span><i><b style="width:${bs[2]}%"></b></i></div>` : '';
  d.innerHTML = `<b>${KA.ev.name[k]}</b> <span>${Math.floor(l / 60)}:${String(l % 60).padStart(2, '0')}</span><div class="muted">${KA.ev.goal[k]}</div>${boss}<div>${KA.ev.mine}: <b>${mine}</b></div>` + (top && top.length ? `<ol>${top.map(([n, v]) => `<li>${esc(n)} — ${v}</li>`).join('')}</ol>` : '');
}
setInterval(() => { if (S.evt) updateEventHud(); }, 1000);
function renderReqs(list) {
  const name = (item) => COIN_PACKS[item] ? `${COIN_PACKS[item].coins} ${KA.coin.name} (${COIN_PACKS[item].gel} ₾)` : (KA.shop.items[item] || item);
  $('adm-reqs').innerHTML = list.length ? list.map(([id, nm, item, at]) => `<div class="adm-row"><span style="flex:1">${esc(nm)} — ${name(item)} <span class="muted">${new Date(at).toLocaleString('ka-GE')}</span><br><code>KOLKHETI ${esc(nm)} ${item}</code></span><button data-grant="${id}" data-item="${item}">${KA.adm.approve}</button></div>`).join('') : `<p class="muted">${KA.adm.noReqs}</p>`;
  $('adm-reqs').querySelectorAll('[data-grant]').forEach(b => b.onclick = () => { if (!confirm(KA.adm.paidSure)) return; send({ t: 'adm', a: 'grant', pid: +b.dataset.grant, item: b.dataset.item }); setTimeout(() => send({ t: 'adm', a: 'reqs' }), 400); });
}
// ---------- admin panel: tabs, player table, ideas, server status ----------
S.adm = { tab: 'players', sel: 0, list: [] };
$('btn-admin').onclick = () => { openDlg('admin'); renderAdmin(); };
function renderAdmin() {
  send({ t: 'adm', a: 'players' }); send({ t: 'adm', a: 'reqs' }); send({ t: 'adm', a: 'suggAll' });
  $('adm-item').innerHTML = Object.keys(COIN_PACKS).map(id => `<option value="${id}">${COIN_PACKS[id].coins} ${KA.coin.name} (${COIN_PACKS[id].gel} ₾)</option>`).join('') + Object.keys(SHOP).map(id => `<option value="${id}">${KA.shop.items[id]} (${SHOP[id].coins} ${KA.coin.name})</option>`).join('');
}
document.querySelectorAll('.adm-tabs [data-tab]').forEach(b => b.onclick = () => {
  S.adm.tab = b.dataset.tab;
  document.querySelectorAll('.adm-tabs [data-tab]').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('#admin section[data-pane]').forEach(x => x.classList.toggle('hidden', x.dataset.pane !== S.adm.tab));
  if (S.adm.tab === 'players' || S.adm.tab === 'server') send({ t: 'adm', a: 'players' });
  if (S.adm.tab === 'shop') send({ t: 'adm', a: 'reqs' });
  if (S.adm.tab === 'ideas') send({ t: 'adm', a: 'suggAll' });
  if (S.adm.tab === 'tr') send({ t: 'adm', a: 'trList' });
  if (S.adm.tab === 'snd') sndLoad();
});
function onAdmPlayers(m) {
  S.adm.list = m.list; S.adm.stat = m.stat;
  const st = m.stat;
  $('adm-stat').textContent = `v${st.version} · ${st.online} ${KA.adm.online} · ${st.tickMs} ms`;
  $('adm-ideas-n').textContent = st.ideasNew ? `(${st.ideasNew})` : '';
  $('adm-status').innerHTML = `<div><b>${st.online}</b> ${KA.adm.online} / ${st.players} ${KA.adm.accounts}</div><div>${KA.adm.ents}: <b>${st.ents}</b></div><div>${KA.adm.tick}: <b>${st.tickMs} ms</b> (${KA.adm.worst} ${st.tickMaxMs} ms)</div><div>${KA.adm.mem}: <b>${st.mem} MB</b></div><div>${KA.adm.wx}: <b>${KA.wx.name[st.wx]}</b>${st.event ? ` · ${KA.ev.name[st.event]}` : ''}</div><div>${KA.adm.wipe}: <b>${new Date(st.wipeAt).toLocaleString('ka-GE')}</b></div>`;
  $('adm-wxnow').textContent = `${KA.adm.wxNow}: ${KA.wx.name[st.wx]} · ${st.wxLeft >= 0 ? KA.adm.wxLeft.replace('{m}', st.wxLeft) : KA.adm.wxForever}`;
  $('adm-auto-st').textContent = st.autoWeather ? KA.adm.autoOn : KA.adm.autoOff; $('adm-auto').textContent = st.autoWeather ? KA.adm.autoBtnOff : KA.adm.autoBtnOn;
  if (st.donateUrl && document.activeElement !== $('adm-durl')) $('adm-durl').value = st.donateUrl;
  admTrBadge(st.trNew);
  renderAdmTable();
}
function renderAdmTable() {
  const q = ($('adm-search').value || '').trim().toLowerCase(), onl = $('adm-online').checked;
  const rows = S.adm.list.filter(p => (!q || p.name.toLowerCase().includes(q)) && (!onl || p.on)).sort((a, b) => b.on - a.on || b.g - a.g).slice(0, 200);
  $('adm-ptable').innerHTML = rows.map(p => `<tr data-pid="${p.id}" class="${p.id === S.adm.sel ? 'sel' : ''}"><td>${p.on ? '<i class="dot on"></i>' : '<i class="dot"></i>'}${esc(p.name)}${p.admin ? ' 👑' : ''}${p.team ? ' <span class="muted">⚑</span>' : ''}</td><td>${p.towns}</td><td>${p.g}</td><td>${p.coins}</td><td>${p.ban ? `<span class="bad">${KA.adm.banned}</span>` : p.prot ? `🛡 ${p.prot}′` : ''}</td></tr>`).join('') || `<tr><td colspan="5" class="muted">${KA.adm.none}</td></tr>`;
  $('adm-ptable').querySelectorAll('tr[data-pid]').forEach(tr => tr.onclick = () => { S.adm.sel = +tr.dataset.pid; const p = S.adm.list.find(x => x.id === S.adm.sel); $('adm-selname').textContent = p ? p.name : '—'; renderAdmTable(); });
}
function renderAdminSugg() {
  const only = $('adm-ideas-new').checked, l = (S.suggAll || []).filter(x => !only || x.st === 'new').sort((a, b) => b.at - a.at).slice(0, 100);
  $('adm-ideas').innerHTML = l.length ? l.map(x => `<div class="sg-row ${x.st}"><div class="sg-top"><b>${esc(x.name)}</b> <span class="sg-st ${x.st}">${x.kind === 'bug' ? '🐞 ' + KA.sugg.bug : '💡 ' + KA.sugg.idea} · ${KA.sugg.st[x.st]}</span> <span class="muted">👍 ${x.likes} · ${new Date(x.at).toLocaleDateString('ka-GE')}</span></div><div class="sg-text">${esc(x.text)}</div>
    <div class="adm-row"><button data-sg="${x.id}" data-st="planned">✓ ${KA.adm.approveIdea}</button><button data-sg="${x.id}" data-st="done" class="secondary">${KA.sugg.st.done}</button><button data-sg="${x.id}" data-st="rejected" class="danger-btn">${KA.adm.reject}</button></div></div>`).join('') : `<p class="muted">${KA.sugg.empty}</p>`;
  $('adm-ideas').querySelectorAll('[data-sg]').forEach(b => b.onclick = () => send({ t: 'adm', a: 'suggSet', id: +b.dataset.sg, st: b.dataset.st }));
}
$('adm-ideas-new').onchange = renderAdminSugg; $('adm-ideas-refresh').onclick = () => send({ t: 'adm', a: 'suggAll' });
$('adm-search').oninput = renderAdmTable; $('adm-online').onchange = renderAdmTable; $('adm-refresh').onclick = () => send({ t: 'adm', a: 'players' });
const admPid = () => { if (!S.adm.sel) toast(KA.adm.pickPlayer, 'warn'); return S.adm.sel; };
const admSelName = () => (S.adm.list.find(x => x.id === S.adm.sel) || {}).name || '';
$('adm-goto').onclick = () => { const p = S.adm.list.find(x => x.id === admPid()); if (p && p.home) { closeOverlays(); centerOn(p.home[0] + 1.5, p.home[1] + 1.5); } else if (p) toast(KA.adm.noTown, 'warn'); };
$('adm-ann').onclick = () => { const t = $('adm-text').value.trim(); if (t) { send({ t: 'adm', a: 'ann', text: t }); $('adm-text').value = ''; } };
$('adm-give').onclick = () => { const pid = admPid(); if (!pid) return; send({ t: 'adm', a: 'give', pid, res: { f: +$('adm-f').value || 0, w: +$('adm-w').value || 0, g: +$('adm-g').value || 0, s: +$('adm-s').value || 0 } }); for (const k of 'fwgs') $('adm-' + k).value = ''; setTimeout(() => send({ t: 'adm', a: 'players' }), 300); };
$('adm-coin').onclick = () => { const pid = admPid(), n = +$('adm-coins').value | 0; if (!pid || !n) return; send({ t: 'adm', a: 'coins', pid, n }); $('adm-coins').value = ''; setTimeout(() => send({ t: 'adm', a: 'players' }), 300); };
$('adm-kick').onclick = () => { const pid = admPid(); if (pid && confirm(KA.adm.sure + ' ' + admSelName())) send({ t: 'adm', a: 'kick', pid }); };
$('adm-ban').onclick = () => { const pid = admPid(); if (pid && confirm(KA.adm.sure + ' ' + admSelName())) { send({ t: 'adm', a: 'ban', pid }); setTimeout(() => send({ t: 'adm', a: 'players' }), 300); } };
$('adm-unban').onclick = () => { const pid = admPid(); if (pid) { send({ t: 'adm', a: 'unban', pid }); setTimeout(() => send({ t: 'adm', a: 'players' }), 300); } };
document.querySelectorAll('[data-ev]').forEach(b => b.onclick = () => { if (confirm(KA.adm.evSure.replace('{e}', KA.ev.name[b.dataset.ev]))) send({ t: 'adm', a: 'event', k: b.dataset.ev, min: +$('adm-evmin').value || 60 }); });
$('adm-evend').onclick = () => send({ t: 'adm', a: 'eventEnd' });
// T1: where the invasion starts
$('adm-bwhere').innerHTML = ['random', 'map', 'region', 'player'].map(w => `<option value="${w}">${KA.adm.invWhere}: ${KA.adm['inv' + w[0].toUpperCase() + w.slice(1)]}</option>`).join('');
$('adm-bregion').innerHTML = Object.entries(KA.regions).map(([id, n]) => `<option value="${id}">${n}</option>`).join('');
[...$('adm-bgroups').options].forEach(o => o.textContent = `${o.value} ${KA.adm.invGroups}`);
$('adm-bpick').textContent = '📍 ' + KA.adm.invMap;
$('adm-bwhere').onchange = () => { const w = $('adm-bwhere').value; $('adm-bregion').classList.toggle('hidden', w !== 'region'); $('adm-bpick').classList.toggle('hidden', w !== 'map'); };
$('adm-bpick').onclick = () => { S.admPick = true; closeOverlays(); toast(KA.adm.invPick); };
$('adm-bstart').onclick = () => {
  const k = $('adm-boss').value, where = $('adm-bwhere').value, o = { t: 'adm', a: 'event', k, min: +$('adm-evmin').value || EVENTS[k].min, str: +$('adm-bstr').value, gold: +$('adm-bgold').value || 0, where, groups: +$('adm-bgroups').value };
  let label = KA.adm['inv' + where[0].toUpperCase() + where.slice(1)];
  if (where === 'player') { const pid = admPid(); if (!pid) return; o.target = pid; label = admSelName(); }
  if (where === 'region') { o.region = $('adm-bregion').value; label = KA.regions[o.region]; }
  if (where === 'map') { if (!S.admSpot) { toast(KA.adm.invNoSpot, 'warn'); return; } o.x = S.admSpot[0]; o.y = S.admSpot[1]; }
  if (confirm(KA.adm.evSure.replace('{e}', KA.ev.name[k]) + ' → ' + label)) send(o);
};
$('adm-bretarget').onclick = () => { const pid = admPid(); if (pid) send({ t: 'adm', a: 'boss', b: 'retarget', target: pid }); };
$('adm-bwave').onclick = () => send({ t: 'adm', a: 'boss', b: 'wave' });
$('adm-bretreat').onclick = () => send({ t: 'adm', a: 'boss', b: 'retreat' });
$('adm-bctl').onclick = () => { S.bossCtl = !S.bossCtl; $('adm-bctl').classList.toggle('on', S.bossCtl); toast(S.bossCtl ? KA.adm.ctlOn : KA.adm.ctlOff); };
document.querySelectorAll('[data-wx]').forEach(b => b.onclick = () => { send({ t: 'adm', a: 'weather', k: b.dataset.wx, min: +$('adm-wxmin').value }); setTimeout(() => send({ t: 'adm', a: 'players' }), 400); });
$('adm-wxdur-l').textContent = KA.adm.wxDur + ':'; [...$('adm-wxmin').options].forEach(o => o.textContent = +o.value ? `${o.value} ${KA.adm.min}` : KA.adm.wxForever);
$('adm-auto').onclick = () => { send({ t: 'adm', a: 'autoWeather', on: !(S.adm.stat && S.adm.stat.autoWeather) }); setTimeout(() => send({ t: 'adm', a: 'players' }), 400); };
$('adm-durl-l').textContent = KA.adm.donateUrl + ':'; $('adm-durl-save').textContent = KA.adm.save;
$('adm-durl-save').onclick = () => { const u = $('adm-durl').value.trim(); if (!/^https:\/\//.test(u)) { toast(KA.adm.badUrl, 'warn'); return; } send({ t: 'adm', a: 'donateUrl', url: u }); S.donateUrl = u; };

// ---------- Admin → ხმები: own recordings per sound slot (saved on the server, survive every update) ----------
function sndLoad() { send({ t: 'adm', a: 'sndList' }); }
const sizeStr = (b) => b >= 1048576 ? (b / 1048576).toFixed(1) + ' ' + KA.snd.mb : Math.round(b / 1024) + ' ' + KA.snd.kb;
function onSndList(m) {
  S.adm.snd = m.list;
  if (m.done === 'sndImport') toast(t('snd.imported', { n: m.n || 0 }));
  renderSnd();
}
function renderSnd() {
  const f = $('snd-filter').value, list = (S.adm.snd || []).filter(x => !f || (f === 'own' ? x.mode === 'own' : f === 'gen' ? x.mode === 'gen' : f === 'old' ? x.mode === 'old' : x.kind === f));
  let kind = '', h = '';
  for (const x of list) {
    if (x.kind !== kind) { kind = x.kind; h += `<h3>${KA.snd.kinds[kind]}</h3>`; }
    const music = x.kind === 'music', desc = KA.snd.desc[x.kind] && KA.snd.desc[x.kind][x.slot] || '';
    const files = x.mode === 'own' ? x.own.map((o, i) => `<div class="sndf" data-f="${esc(o.f)}"><button class="secondary snd-play" data-u="audio/${x.kind}/${esc(o.f)}">▶</button><span class="sndn" title="${esc(o.name || o.f)}">${esc(o.name || o.f)}</span><span class="muted">${sizeStr(o.size)} · ${new Date(o.at).toLocaleDateString('ka-GE')}</span>` +
      `<input type="range" class="snd-vol" min="0" max="2" step="0.05" value="${o.vol}" title="${KA.snd.vol}"><b class="sndv">${Math.round(o.vol * 100)}%</b>` +
      (music && x.own.length > 1 ? `<button class="secondary snd-up" title="${KA.snd.up}"${i ? '' : ' disabled'}>↑</button><button class="secondary snd-down" title="${KA.snd.down}"${i < x.own.length - 1 ? '' : ' disabled'}>↓</button>` : '') +
      `<button class="secondary snd-del" title="${KA.snd.del}">✕</button></div>`).join('')
      : x.mode === 'old' ? x.old.map(o => `<div class="sndf"><button class="secondary snd-play" data-u="audio/${x.kind}/${esc(o.f)}">▶</button><span class="sndn">${esc(o.f)}</span><span class="muted">${sizeStr(o.size)}</span></div>`).join('') : '';
    h += `<div class="sndrow ${x.mode}" data-kind="${x.kind}" data-slot="${x.slot}"><div class="sndhead"><b>${x.slot}</b> <span class="sndst">${KA.snd[x.mode]}</span> <span class="muted">${esc(desc)}</span></div>${files}` +
      `<div class="adm-row">${music ? `<span class="muted">${KA.snd.noGenMusic}</span>` : `<button class="secondary snd-gen">${KA.snd.playGen}</button>`}<button class="snd-upload">${music ? KA.snd.addTrack : KA.snd.upload}</button>${x.mode !== 'gen' ? `<button class="secondary snd-reset">${KA.snd.toGen}</button>` : ''}</div></div>`;
  }
  $('snd-list').innerHTML = h;
}
$('snd-filter').innerHTML = [['', KA.snd.all], ['own', KA.snd.own], ['old', KA.snd.old], ['gen', KA.snd.gen], ['voice', KA.snd.kinds.voice], ['music', KA.snd.kinds.music], ['sfx', KA.snd.kinds.sfx]].map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
$('snd-filter').onchange = renderSnd;
$('snd-refresh').onclick = sndLoad;
$('snd-import').onclick = () => send({ t: 'adm', a: 'sndImport' });
$('snd-list').addEventListener('click', e => {
  const row = e.target.closest('.sndrow'); if (!row) return;
  const kind = row.dataset.kind, slot = row.dataset.slot, fEl = e.target.closest('.sndf'), f = fEl && fEl.dataset.f;
  const x = S.adm.snd.find(y => y.kind === kind && y.slot === slot);
  if (e.target.closest('.snd-play')) { const v = fEl.querySelector('.snd-vol'); previewFile(e.target.closest('.snd-play').dataset.u, v ? +v.value : 1); }
  else if (e.target.closest('.snd-gen')) previewGenerated(kind, slot);
  else if (e.target.closest('.snd-upload')) { S.adm.sndTarget = { kind, slot }; $('snd-file').click(); }
  else if (e.target.closest('.snd-reset')) { if (confirm(KA.snd.toGenSure)) send({ t: 'adm', a: 'sndReset', kind, slot }); }
  else if (e.target.closest('.snd-del')) { if (confirm(KA.snd.delSure)) send({ t: 'adm', a: 'sndDel', kind, slot, f }); }
  else if (e.target.closest('.snd-up') || e.target.closest('.snd-down')) {
    const files = x.own.map(o => o.f), i = files.indexOf(f), j = i + (e.target.closest('.snd-up') ? -1 : 1);
    if (j < 0 || j >= files.length) return; [files[i], files[j]] = [files[j], files[i]];
    send({ t: 'adm', a: 'sndOrder', kind, slot, files });
  }
});
$('snd-list').addEventListener('input', e => { const v = e.target.closest('.snd-vol'); if (v) v.parentElement.querySelector('.sndv').textContent = Math.round(v.value * 100) + '%'; });
$('snd-list').addEventListener('change', e => {
  const v = e.target.closest('.snd-vol'); if (!v) return;
  const row = v.closest('.sndrow'); send({ t: 'adm', a: 'sndVol', kind: row.dataset.kind, slot: row.dataset.slot, f: v.closest('.sndf').dataset.f, vol: +v.value });
});
$('snd-file').onchange = async () => {
  const file = $('snd-file').files[0], tg = S.adm.sndTarget; $('snd-file').value = ''; if (!file || !tg) return;
  toast(KA.snd.uploading);
  try {
    const r = await fetch(`/admin/sound?kind=${tg.kind}&slot=${tg.slot}&name=${encodeURIComponent(file.name.slice(0, 80))}`, { method: 'POST', headers: { 'x-token': S.token }, body: file });
    const o = await r.json().catch(() => ({ err: 'sndFail' }));
    if (o.err) toast(KA.err[o.err] || o.err, 'warn'); else toast(KA.snd.uploaded);
  } catch { toast(KA.err.sndFail, 'warn'); }
  sndLoad();
};

// ---------- Admin → თარგმანი: the admin's own texts (saved on the server, survive every update) ----------
const PHRE = /\{[A-Za-z0-9_]+\}/g;
const phSet = (s) => [...new Set(String(s).match(PHRE) || [])].sort();
function onTrList(m) {
  S.adm.tr = { rows: m.rows, removed: m.removed || [], by: new Map(m.rows.map(r => [r[0], r])) };
  admTrBadge(m.newN);
  const cats = [...new Set(m.rows.map(r => r[1]))].sort();
  const cur = $('tr-cat').value;
  $('tr-cat').innerHTML = `<option value="">${KA.adm.tr.allCats}</option>` + cats.map(c => `<option${c === cur ? ' selected' : ''}>${esc(c)}</option>`).join('');
  renderTr();
}
function admTrBadge(n) { $('adm-tr-n').textContent = n ? `(${n})` : ''; }
function admTrMerge(set) { for (const [k, v] of Object.entries(set || {})) { const r = S.adm.tr && S.adm.tr.by.get(k); if (r) r[4] = v || ''; } }
function trFilterRows() {
  const tr = S.adm.tr; if (!tr) return [];
  const q = $('tr-search').value.trim().toLowerCase(), f = $('tr-filter').value, cat = $('tr-cat').value, en = $('tr-lang').value === 'en';
  return tr.rows.filter(r => {
    if (cat && r[1] !== cat) return false;
    const mine = en ? r[5] : r[4];
    if (f === 'new' && r[6] !== 'new') return false;
    if (f === 'changed' && r[6] !== 'changed') return false;
    if (f === 'mine' && !mine) return false;
    if (f === 'untr' && (mine || (en ? r[3] : r[2]))) return false;
    return !q || r[0].toLowerCase().includes(q) || r[2].toLowerCase().includes(q) || r[3].toLowerCase().includes(q) || r[4].toLowerCase().includes(q) || r[5].toLowerCase().includes(q);
  });
}
function renderTr() {
  const rows = trFilterRows(), en = $('tr-lang').value === 'en', MAX = 150;
  $('tr-count').textContent = t('adm.tr.shown', { n: Math.min(MAX, rows.length), all: rows.length }) + (rows.length > MAX ? ' — ' + KA.adm.tr.more : '') + (S.adm.tr.removed.length ? ' · ' + t('adm.tr.removed', { n: S.adm.tr.removed.length }) : '');
  $('tr-body').innerHTML = rows.slice(0, MAX).map(r => {
    const mine = en ? r[5] : r[4], def = en ? (r[3] || '') : r[2];
    const badge = r[6] ? `<span class="trb ${r[6]}">${KA.adm.tr[r[6]]}</span>` : '';
    return `<tr data-k="${esc(r[0])}"><td><code>${esc(r[0])}</code>${badge}</td><td class="trdef">${esc(def)}${en ? `<div class="muted">${esc(r[2])}</div>` : ''}</td>` +
      `<td><textarea rows="${Math.min(4, Math.ceil(Math.max(mine.length, def.length) / 40) || 1)}" placeholder="${esc(def)}">${esc(mine)}</textarea><div class="trerr"></div></td>` +
      `<td class="tract"><button class="tr-save" title="${KA.adm.tr.save}">✓</button>${mine ? `<button class="secondary tr-reset" title="${KA.adm.tr.reset}">↺</button>` : ''}${r[6] ? `<button class="secondary tr-seen" title="${KA.adm.tr.seen}">👁</button>` : ''}</td></tr>`;
  }).join('');
}
function trSave(tr, val) {
  const k = tr.dataset.k, r = S.adm.tr.by.get(k), lang = $('tr-lang').value;
  if (val) { const need = phSet(r[2]), got = phSet(val); if (need.join() !== got.join()) { tr.querySelector('.trerr').textContent = t('adm.tr.phMiss', { p: need.filter(p => !got.includes(p)).concat(got.filter(p => !need.includes(p))).join(' ') }); return; } }
  tr.querySelector('.trerr').textContent = '';
  S.adm.trPending = { k, lang, val };
  send({ t: 'adm', a: 'trSet', lang, key: k, val });
}
$('tr-body').addEventListener('click', e => {
  const tr = e.target.closest('tr[data-k]'); if (!tr) return;
  if (e.target.closest('.tr-save')) trSave(tr, tr.querySelector('textarea').value.trim());
  else if (e.target.closest('.tr-reset')) { if (confirm(KA.adm.tr.resetSure)) trSave(tr, ''); }
  else if (e.target.closest('.tr-seen')) { send({ t: 'adm', a: 'trSeen', key: tr.dataset.k }); const r = S.adm.tr.by.get(tr.dataset.k); r[6] = ''; renderTr(); }
});
$('tr-body').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { const tr = e.target.closest('tr[data-k]'); if (tr) trSave(tr, e.target.value.trim()); } });
let trTimer = 0;
$('tr-search').oninput = () => { clearTimeout(trTimer); trTimer = setTimeout(renderTr, 200); };
$('tr-filter').innerHTML = ['all', 'new', 'changed', 'mine', 'untr'].map(f => `<option value="${f === 'all' ? '' : f}">${KA.adm.tr[f]}</option>`).join('');
$('tr-filter').onchange = $('tr-cat').onchange = $('tr-lang').onchange = renderTr;
$('tr-seenall').onclick = () => { send({ t: 'adm', a: 'trSeen', key: '*' }); if (S.adm.tr) { for (const r of S.adm.tr.rows) r[6] = ''; renderTr(); } };
function onTrAck(m) {
  admTrBadge(m.newN);
  const p = S.adm.trPending; S.adm.trPending = null;
  if (S.adm.trImport) { const im = S.adm.trImport; im.ok += m.n; im.err += Object.keys(m.errs || {}).length; if (--im.left <= 0) { S.adm.trImport = null; toast(t('adm.tr.imported', { n: im.ok, e: im.err }), im.err ? 'warn' : ''); send({ t: 'adm', a: 'trList' }); } return; }
  if (!p) return;
  const e = m.errs && m.errs[p.k];
  const row = [...$('tr-body').querySelectorAll('tr[data-k]')].find(x => x.dataset.k === p.k);
  if (e) { if (row) row.querySelector('.trerr').textContent = KA.err[e] || e; return; }
  const r = S.adm.tr.by.get(p.k); r[p.lang === 'en' ? 5 : 4] = p.val; r[6] = '';
  toast(p.lang === 'en' ? KA.adm.tr.savedEn : KA.adm.tr.saved);
  renderTr();
}
// export / import (JSON, or CSV that Excel and Google Sheets open)
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
const csvCell = (v) => /[",\n\r]/.test(v) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
$('tr-exp-json').onclick = () => { const tr = S.adm.tr; if (!tr) return; const o = { ka: {}, en: {} }; for (const r of tr.rows) { if (r[4]) o.ka[r[0]] = r[4]; if (r[5]) o.en[r[0]] = r[5]; } download('kolkheti-texts.json', JSON.stringify(o, null, 1), 'application/json'); };
$('tr-exp-csv').onclick = () => {
  const tr = S.adm.tr; if (!tr) return;
  const lines = [['key', 'category', 'default_ka', 'my_ka', 'default_en', 'my_en'].join(',')].concat(tr.rows.map(r => [r[0], r[1], r[2], r[4], r[3], r[5]].map(csvCell).join(',')));
  download('kolkheti-texts.csv', '﻿' + lines.join('\r\n'), 'text/csv;charset=utf-8');
};
function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true; else if (ch === ',' || ch === ';') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
$('tr-imp-btn').onclick = () => $('tr-imp').click();
$('tr-imp').onchange = async () => {
  const f = $('tr-imp').files[0]; $('tr-imp').value = ''; if (!f) return;
  let data = { ka: {}, en: {} };
  try {
    const text = await f.text();
    if (/\.json$/i.test(f.name) || text.trim().startsWith('{')) { const o = JSON.parse(text); data = { ka: o.ka || {}, en: o.en || {} }; }
    else {
      const [head, ...rows] = parseCsv(text), col = (n) => head.findIndex(h => h.trim() === n);
      const ck = col('key'), cka = col('my_ka'), cen = col('my_en'); if (ck < 0) throw 0;
      for (const r of rows) { const k = (r[ck] || '').trim(); if (!k) continue; if (cka >= 0 && (r[cka] || '').trim()) data.ka[k] = r[cka].trim(); if (cen >= 0 && (r[cen] || '').trim()) data.en[k] = r[cen].trim(); }
    }
  } catch { toast(KA.adm.tr.badFile, 'warn'); return; }
  // send in small parts (one message may carry at most ~16 KB)
  const parts = [];
  for (const lang of ['ka', 'en']) { let cur = {}, size = 0; for (const [k, v] of Object.entries(data[lang])) { const n = (k.length + String(v).length) * 3 + 10; if (size + n > 12000 && size) { parts.push([lang, cur]); cur = {}; size = 0; } cur[k] = String(v); size += n; } if (size) parts.push([lang, cur]); }
  if (!parts.length) { toast(t('adm.tr.imported', { n: 0, e: 0 })); return; }
  S.adm.trImport = { left: parts.length, ok: 0, err: 0 };
  for (const [lang, items] of parts) send({ t: 'adm', a: 'trBatch', lang, items });
};
$('adm-grant').onclick = () => { const pid = admPid(); if (pid && confirm(KA.adm.sure + ' ' + admSelName())) send({ t: 'adm', a: 'grant', pid, item: $('adm-item').value }); };
$('adm-see').onclick = () => send({ t: 'adm', a: 'see' });
$('adm-save').onclick = () => send({ t: 'adm', a: 'save' });
$('adm-restart').onclick = () => { if (confirm(KA.adm.sure)) send({ t: 'adm', a: 'restart' }); };
$('adm-wipe').onclick = () => { if (confirm(KA.adm.wipeSure) && confirm(KA.adm.sure)) send({ t: 'adm', a: 'wipe' }); };
$('btn-gfx').onclick = () => { R.hi = !R.hi; localStorage.setItem('kolkheti_gfx', R.hi ? 'hi' : 'lo'); updateGfxBtn(); sfx('click'); };
updateGfxBtn();
$('btn-map').onclick = () => openGeorgia();
$('btn-logout').onclick = () => { localStorage.removeItem('kolkheti_token'); location.reload(); };

// full map of Georgia
let lockImg = new Image(); lockImg.src = art('lock');
function openGeorgia() {
  const ov = $('georgia'); ov.classList.toggle('hidden');
  if (ov.classList.contains('hidden')) return;
  const c = $('georgia-map'); c.width = Math.min(1900, c.clientWidth * dpr()); c.height = c.width * 0.525;
  const m = drawGeorgia(c, { tiles: S.tiles, W: S.W, H: S.H, blds: S.mm.b, colorOf, regions: S.regions || [] });
  c.onclick = (e) => {
    const r = c.getBoundingClientRect();
    const p = m.toPlay((e.clientX - r.left) / r.width * c.width, (e.clientY - r.top) / r.height * c.height);
    if (p) { centerOn(p[0] * S.W, p[1] * S.H); closeOverlays(); } else toast(KA.mapSoon);
  };
}
document.querySelectorAll('.close').forEach(b => b.onclick = closeOverlays);
$('respawn').onclick = () => send({ t: 'respawn' });
$('btn-surrender').onclick = () => { initAudio(); sfx('click'); $('surrender').classList.remove('hidden'); };
$('surrender-no').onclick = () => { $('surrender').classList.add('hidden'); sfx('ack'); };
$('surrender-yes').onclick = () => { $('surrender').classList.add('hidden'); send({ t: 'surrender' }); sfx('surrender'); voice('surrender'); S.sel.clear(); };
$('help-list').innerHTML = (TOUCH ? KA.helpTouch : KA.help).map(([k, v]) => `<tr><td><kbd>${k}</kbd></td><td>${v}</td></tr>`).join('');

function showForm() { $('continue-box').classList.add('hidden'); $('form-box').classList.remove('hidden'); }
function loginTexts() {
  $('title').textContent = KA.title; $('subtitle').textContent = KA.subtitle;
  $('name').placeholder = KA.namePh; $('pass').placeholder = KA.passPh; $('play').textContent = KA.play;
  $('account-note').textContent = KA.accountNote;
  $('tips').textContent = KA.tips;
  $('news-title').textContent = KA.whatsNew;
  $('news').innerHTML = KA.news.map(n => `<li>${n}</li>`).join('');
  $('other').textContent = KA.otherAccount; if (S.token && S.name) $('continue').textContent = `${KA.continueAs} ${S.name}`;
}
function initLogin() {
  loginTexts(); $('name').value = S.name;
  $('login-status').textContent = KA.connecting; $('play').disabled = true;
  if (S.token && S.name) {
    $('continue-box').classList.remove('hidden'); $('form-box').classList.add('hidden');
    $('continue').textContent = `${KA.continueAs} ${S.name}`; $('continue').disabled = true;
    $('other').textContent = KA.otherAccount;
  }
  $('continue').onclick = () => { initAudio(); send({ t: 'join', token: S.token, region: $('region').value }); };
  $('other').onclick = () => { S.token = ''; localStorage.removeItem('kolkheti_token'); showForm(); };
  const go = () => {
    initAudio();
    S.name = $('name').value.trim();
    send({ t: 'join', name: S.name, pass: $('pass').value, region: $('region').value });
  };
  $('play').onclick = go;
  $('pass').onkeydown = e => { if (e.key === 'Enter') go(); };
  $('name').onkeydown = e => { if (e.key === 'Enter') $('pass').focus(); };
  fetch('/halloffame.json').then(r => r.json()).then(h => {
    const w = h[0];
    $('hof').innerHTML = `<h3>${ico('trophy')} ${KA.hof}</h3>` + (w && w.ranking.length ? '<ol>' + w.ranking.slice(0, 5).map(r => `<li><i style="background:${r.color}"></i>${esc(r.name)} <small>${r.glory} ${KA.glory}</small></li>`).join('') + '</ol>' : `<p>${KA.noHof}</p>`);
  }).catch(() => { });
  fetch('/status').then(r => r.json()).then(st => { $('server-info').innerHTML = `${KA.onlineNow}: <b>${st.online}</b> · v${st.version || ''}`; }).catch(() => { });
  // background: full map of Georgia with the playable region
  const lm = $('login-map');
  const paintLogin = (data) => {
    lm.width = lm.clientWidth * dpr(); lm.height = lm.clientHeight * dpr();
    const tiles = data ? Uint8Array.from(atob(data.map), c => c.charCodeAt(0)) : null;
    loginMap = drawGeorgia(lm, { tiles, W: data && data.W, H: data && data.H, sea: '#0f2438', regions: (data && data.regions) || [], pick: $('region').value });
    if (data && data.regions && $('region').options.length <= 1) {
      $('region').innerHTML = `<option value="">${KA.regionAny}</option>` + (nameGeo([], data.regions), data.regions).map(r => `<option value="${r.id}">${r.name}</option>`).join('');
      const saved = localStorage.getItem('kolkheti_region'); if (saved) $('region').value = saved;
    }
  };
  let mapData = null;
  fetch('/map.json').then(r => r.json()).then(d => { mapData = d; paintLogin(d); }).catch(() => paintLogin(null));
  addEventListener('resize', () => { if (!S.joined) paintLogin(mapData); });
  $('region').onchange = () => { localStorage.setItem('kolkheti_region', $('region').value); paintLogin(mapData); };
  $('login-map').addEventListener('click', (ev) => { // tap a region on the map to choose it
    if (!loginMap || !loginMap.nearestRegion) return;
    const c = $('login-map'), r = c.getBoundingClientRect(), id = loginMap.nearestRegion((ev.clientX - r.left) * c.width / r.width, (ev.clientY - r.top) * c.height / r.height);
    if (id) { $('region').value = id; localStorage.setItem('kolkheti_region', id); paintLogin(mapData); }
  });
  $('login-map-label').textContent = KA.regionHint;
}

// ---------------- minimap ----------------
const mmCv = $('minimap'), mmG = mmCv.getContext('2d');
let mmBase = null, mmImg = null, loginMap = null;
let fogCv = null, fogImg = null;
const circCache = new Map();
function circ(r) { let c = circCache.get(r); if (!c) { c = []; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + r) c.push(dx, dy); circCache.set(r, c); } return c; }
function showAnn(text) {
  const d = $('ann'); d.textContent = text; d.classList.remove('hidden'); sfx('bell');
  clearTimeout(showAnn.t); showAnn.t = setTimeout(() => d.classList.add('hidden'), 12000);
}
function updateFog() {
  if (!fogCv) return;
  const W = S.W, H = S.H, v = S.vis, ex = S.explored; v.fill(0);
  const me = S.players.get(S.me), myTeam = me && me.team;
  const stamp = (x, y, r) => { const c = circ(Math.round(r)), cx = Math.floor(x), cy = Math.floor(y); for (let i = 0; i < c.length; i += 2) { const tx = cx + c[i], ty = cy + c[i + 1]; if (tx >= 0 && ty >= 0 && tx < W && ty < H) { const k = ty * W + tx; v[k] = 1; ex[k] = 1; } } };
  const bow = (S.tech.has('longbow1') ? 1 : 0) + (S.tech.has('longbow2') ? 1 : 0);
  for (const e of S.ents.values()) {
    const o = S.players.get(e.owner); if (e.owner !== S.me && !(myTeam && o && o.team === myTeam)) continue;
    if (e.k === 'u') stamp(e.rx ?? e.x, e.ry ?? e.y, UNITS[e.type].sight + (e.type === 'archer' ? bow : 0));
    else { const d = BUILDINGS[e.type]; stamp(e.x + e.size / 2, e.y + e.size / 2, (d.wall ? 2 : (d.sight || e.size + 4)) + e.size / 2); }
  }
  for (const [x, y, r] of S.rv || []) stamp(x, y, r);
  const px = fogImg.data;
  for (let i = 0, j = 3; i < v.length; i++, j += 4) { px[j - 3] = px[j - 2] = px[j - 1] = 8; px[j] = S.seeAll || v[i] ? 0 : ex[i] ? 115 : 255; }
  fogCv.getContext('2d').putImageData(fogImg, 0, 0);
}
// tile (x, y) -> screen is affine for each view rotation, so the fog image is drawn with one transform
function fogTransform() {
  const W = S.W, H = S.H;
  const [ax, ay, a0, bx, by, b0] = [[1, 0, 0, 0, 1, 0], [0, -1, H, 1, 0, 0], [-1, 0, W, 0, -1, H], [0, 1, 0, -1, 0, W]][VIEW.r];
  return [HW * (ax - bx), HH * (ax + bx), HW * (ay - by), HH * (ay + by), HW * (a0 - b0), HH * (a0 + b0)];
}
function drawFog(g) {
  if (!fogCv || S.seeAll) return;
  g.save(); g.transform(...fogTransform()); g.imageSmoothingEnabled = true; g.drawImage(fogCv, 0, 0); g.restore();
}
function buildMinimapBase() {
  mmBase = document.createElement('canvas'); mmBase.width = S.W; mmBase.height = S.H;
  const g = mmBase.getContext('2d'); mmImg = g.createImageData(S.W, S.H);
  for (let i = 0; i < S.W * S.H; i++) setMiniPixel(i, true);
  g.putImageData(mmImg, 0, 0);
}
function setMiniPixel(i, bulk) {
  if (!mmImg) return;
  let t = S.tiles[i];
  if ((t === T.FOREST && !S.layers.trees) || ((t === T.GOLD || t === T.STONE || t === T.BERRY) && !S.layers.res)) t = T.GRASS;
  const c = MINI[t] || [0, 0, 0];
  mmImg.data[i * 4] = c[0]; mmImg.data[i * 4 + 1] = c[1]; mmImg.data[i * 4 + 2] = c[2]; mmImg.data[i * 4 + 3] = 255;
  if (!bulk) mmBase.getContext('2d').putImageData(mmImg, 0, 0);
}
// diamond minimap matching the isometric view: tile (x,y) -> (k(x-y) + kH, k(x+y)/2)
let MK = 1, MOX = 0, MOY = 0;
const mmPt = (x, y) => [MK * (x - y) + MOX, MK * (x + y) / 2 + MOY];
function mmToTile(px, py) { const u = (px - MOX) / MK, v = 2 * (py - MOY) / MK; return [(u + v) / 2, (v - u) / 2]; }
function drawMinimap() {
  if (!mmBase) return;
  const w = mmCv.width, h = mmCv.height;
  MK = Math.min(w / (S.W + S.H), h / ((S.W + S.H) / 2)); MOX = (w - MK * (S.W + S.H)) / 2 + MK * S.H; MOY = (h - MK * (S.W + S.H) / 2) / 2;
  mmG.setTransform(1, 0, 0, 1, 0, 0); mmG.fillStyle = '#0d1a26'; mmG.fillRect(0, 0, w, h);
  mmG.imageSmoothingEnabled = false;
  mmG.setTransform(MK, MK / 2, -MK, MK / 2, MOX, MOY);
  mmG.drawImage(mmBase, 0, 0);
  if (fogCv && !S.seeAll) { mmG.imageSmoothingEnabled = true; mmG.drawImage(fogCv, 0, 0); }
  mmG.setTransform(1, 0, 0, 1, 0, 0);
  const sx = 1, sy = 1; void sx; void sy;
  const b = S.layers.blds ? S.mm.b : [];
  for (let i = 0; i < b.length; i += 3) { const [x, y] = mmPt(b[i] + 1, b[i + 1] + 1); mmG.fillStyle = colorOf(b[i + 2]); mmG.fillRect(x - 2, y - 1.5, 4, 3); }
  const sg = S.mm.s || [];
  mmG.font = 'bold 9px sans-serif'; mmG.textAlign = 'left';
  for (let i = 0; i < sg.length; i += 3) {
    const [x, y] = mmPt(sg[i] + 0.5, sg[i + 1] + 0.5);
    mmG.fillStyle = '#ffd34a'; mmG.beginPath(); mmG.moveTo(x, y); mmG.lineTo(x, y - 7); mmG.lineTo(x + 5, y - 5); mmG.lineTo(x, y - 3); mmG.fill();
    if (sg[i + 2]) { mmG.lineWidth = 2.5; mmG.strokeStyle = 'rgba(0,0,0,0.8)'; mmG.strokeText(sg[i + 2], x + 6, y - 2); mmG.fillStyle = '#ffe9a8'; mmG.fillText(sg[i + 2], x + 6, y - 2); }
  }
  mmG.fillStyle = '#fff';
  const u = S.layers.units ? S.mm.u : []; for (let i = 0; i < u.length; i += 2) { const [x, y] = mmPt(u[i], u[i + 1]); mmG.fillRect(x, y, 1.5, 1.5); }
  S.cities.forEach((c, i) => {
    const [x, y] = mmPt(c.x, c.y);
    mmG.strokeStyle = S.cityOwner[i] ? colorOf(S.cityOwner[i]) : 'rgba(255,255,255,0.8)'; mmG.lineWidth = 1.2;
    mmG.beginPath(); mmG.moveTo(x, y - 3); mmG.lineTo(x + 3, y); mmG.lineTo(x, y + 3); mmG.lineTo(x - 3, y); mmG.closePath(); mmG.stroke();
  });
  const now = performance.now();
  S.pings = S.pings.filter(p => now - p.t < 4000);
  if (S.invSpots) for (const [sx, sy] of S.invSpots) { const [x, y] = mmPt(sx, sy); mmG.fillStyle = '#ff3030'; mmG.strokeStyle = '#000'; mmG.lineWidth = 1; mmG.beginPath(); mmG.moveTo(x, y - 5); mmG.lineTo(x + 4, y + 3); mmG.lineTo(x - 4, y + 3); mmG.closePath(); mmG.fill(); mmG.stroke(); }
  for (const p of S.pings) { const [x, y] = mmPt(p.x, p.y); mmG.strokeStyle = `rgba(255,60,60,${1 - (now - p.t) / 4000})`; mmG.lineWidth = 2; mmG.beginPath(); mmG.arc(x, y, 4 + ((now - p.t) / 120) % 10, 0, 7); mmG.stroke(); }
  const cs = [[0, 0], [innerWidth, 0], [innerWidth, innerHeight], [0, innerHeight]].map(([x, y]) => mmPt(...screenToTile(x, y)));
  mmG.strokeStyle = '#fff'; mmG.lineWidth = 1; mmG.beginPath();
  cs.forEach(([x, y], i) => i ? mmG.lineTo(x, y) : mmG.moveTo(x, y)); mmG.closePath(); mmG.stroke();
}
function buildLayerButtons() {
  const box = $('mm-layers'); box.innerHTML = '';
  for (const [k, ic] of [['trees', 'ltree'], ['res', 'lmine'], ['blds', 'lhouse'], ['units', 'lunit']]) {
    const b = document.createElement('button'); b.title = KA.layers[k]; b.innerHTML = `<img src="${art(ic)}">`;
    b.classList.toggle('on', !!S.layers[k]);
    b.onclick = (e) => { e.stopPropagation(); S.layers[k] = !S.layers[k]; b.classList.toggle('on', S.layers[k]); localStorage.setItem('kolkheti_layers', JSON.stringify(S.layers)); if (k === 'trees' || k === 'res') buildMinimapBase(); sfx('click'); };
    box.appendChild(b);
  }
}
let mmDown = false;
const mmLocal = (e) => { const r = mmCv.getBoundingClientRect(); return mmToTile((e.clientX - r.left) / r.width * mmCv.width, (e.clientY - r.top) / r.height * mmCv.height); };
const mmJump = (e) => centerOn(...mmLocal(e));
mmCv.addEventListener('mousedown', e => { if (e.button === 2) { const own = selectedOwn().filter(u => u.k === 'u'); const [x, y] = mmLocal(e); if (own.length) send({ t: 'rc', ids: own.map(u => u.id), x, y }); return; } mmDown = true; mmJump(e); });
mmCv.addEventListener('contextmenu', e => e.preventDefault());
mmCv.addEventListener('touchstart', e => { e.preventDefault(); initAudio(); mmJump(e.touches[0]); }, { passive: false });
mmCv.addEventListener('touchend', () => { if (document.body.classList.contains('bigmap')) setTimeout(() => document.body.classList.remove('bigmap'), 150); });
mmCv.addEventListener('touchmove', e => { e.preventDefault(); mmJump(e.touches[0]); }, { passive: false });
addEventListener('mousemove', e => { if (mmDown) mmJump(e); });
addEventListener('mouseup', () => { mmDown = false; });

// ---------------- work & ambient sounds ----------------
const WORK_SFX = { 1: 'farm', 2: 'chop', 3: 'mine', 4: 'mine', 5: 'hammer' };
const RANGED = new Set(['archer', 'slinger']);
function workSounds() {
  const [cx, cy] = screenToTile(innerWidth / 2, innerHeight / 2);
  const near = {}; let fighters = 0, riders = null, burning = null;
  const keep = (k, e, d) => { const l = near[k] || (near[k] = []); l.push([d, e]); };
  for (const e of S.ents.values()) {
    if (e.k === 'b') { if (e.hp < 60 && e.progress >= 100 && !WALLS.has(e.type)) { const d = Math.hypot(e.x - cx, e.y - cy); if (!burning || d < burning[0]) burning = [d, e]; } continue; }
    if (e.k !== 'u') continue;
    const d = Math.hypot(e.rx - cx, e.ry - cy);
    if (d > 26) continue;
    if (e.working && WORK_SFX[e.task]) {
      let k = WORK_SFX[e.task];
      if (e.task === 1) { const ux = Math.floor(e.rx), uy = Math.floor(e.ry); if ([[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => S.tiles[(uy + b) * S.W + ux + a] === T.BERRY)) k = 'berry'; } // picking berries, not reaping
      keep(k, e, d);
    }
    if (e.task === 7) { fighters++; if (!RANGED.has(e.type)) keep('clash', e, d); }
    if (e.moving && (e.type === 'horseman' || e.type === 'aznauri' || e.type === 'scout' || e.type === 'b_cav' || e.type === 'b_lord')) { if (!riders || d < riders[0]) riders = [d, e]; }
  }
  // each kind: the 2 nearest, a bit out of step so it sounds like separate people
  for (const [k, l] of Object.entries(near)) {
    l.sort((a, b) => a[0] - b[0]);
    l.slice(0, 2).forEach(([, e], i) => setTimeout(() => sfxAt(k, e.rx, e.ry), i * 140 + Math.random() * 120));
  }
  battleLayer(fighters);
  if (riders) sfxAt('gallop', riders[1].rx, riders[1].ry);
  if (burning && Math.random() < 0.5) sfxAt('crackle', burning[1].x + burning[1].size / 2, burning[1].y + burning[1].size / 2);
  // what's on screen decides the ambience: sea waves, birds in forests
  let sea = 0, forest = 0, water = 0;
  for (let k = 0; k < 40; k++) {
    const x = Math.floor(cx + (Math.random() - 0.5) * 30), y = Math.floor(cy + (Math.random() - 0.5) * 30);
    if (x < 0 || y < 0 || x >= S.W || y >= S.H) continue;
    const t = S.tiles[y * S.W + x];
    if (t === T.SEA) sea++; else if (t === T.FOREST) forest++; else if (t === T.WATER || t === T.FORD || t === T.BRIDGE) water++;
  }
  ambient(sea / 40, forest / 40, water / 40);
}

// ---------------- render loop ----------------
let lastFrame = performance.now(), lastView = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000); lastFrame = now;
  R.time = now / 1000;
  if (S.joined) {
    if (S.camV) { S.cam.x += S.camV[0] * dt; S.cam.y += S.camV[1] * dt; const k = Math.pow(0.04, dt); S.camV[0] *= k; S.camV[1] *= k; clampCam(); if (Math.hypot(S.camV[0], S.camV[1]) < 20) S.camV = null; }
    // camera pan
    const sp = 900 * dt / S.cam.z;
    const edge = mouse.over && !TOUCH;
    if (keys.has('ArrowLeft') || keys.has('KeyA') || (edge && mouse.x < 6)) S.cam.x -= sp;
    if (keys.has('ArrowRight') || keys.has('KeyD') || (edge && mouse.x > innerWidth - 6)) S.cam.x += sp;
    if (keys.has('ArrowUp') || keys.has('KeyW') || (edge && mouse.y < 6)) S.cam.y -= sp;
    if (keys.has('ArrowDown') || keys.has('KeyS') || (edge && mouse.y > innerHeight - 6)) S.cam.y += sp;
    clampCam();
    if (now - lastView > 250) {
      lastView = now;
      if (S.sel.size === 1) { const id = [...S.sel][0]; if (!S.insp || S.insp.id !== id || now - (S.inspAt || 0) > 2000) { if (!S.insp || S.insp.id !== id) S.insp = null; S.inspAt = now; send({ t: 'insp', id }); } }
      const v = viewTiles(4).map(Math.floor), k = v.join(',');
      if (k !== S.view) { S.view = k; send({ t: 'view', v }); }
      updateTop();
      updateFog();
      setMood(S.bs && !S.bs[5] ? 'boss' : now - (S.fightAt || -1e9) < 20000 ? 'battle' : 'peace');
      workSounds();
    }
    draw(now);
    drawMinimap();
  }
  requestAnimationFrame(frame);
}

let vignette = null;
const PERF = window.__perf = { n: 0, sum: 0, max: 0 };
const resImgs = Object.fromEntries('fwgs'.split('').map(k => { const im = new Image(); im.src = art(k); return [k, im]; }));
function draw(now) {
  const g = R.ctx, z = S.cam.z, d = dpr();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#1b3550'; g.fillRect(0, 0, cv.width, cv.height);
  g.setTransform(d * z, 0, 0, d * z, d * (innerWidth / 2 - S.cam.x * z), d * (innerHeight / 2 - S.cam.y * z));
  g.imageSmoothingEnabled = z < 1;
  const [tx0, ty0, tx1, ty1] = viewTiles(1);
  R.buildUntil = performance.now() + (TOUCH ? 4 : 6); R.built = 0;
  const far = S.cam.z < 0.55; // zoomed out: trees are baked into terrain chunks
  R.far = far; R.mid = S.cam.z < 0.8;
  const tDraw = performance.now();
  // terrain chunks
  const cx0 = Math.max(0, Math.floor(tx0 / 16)), cy0 = Math.max(0, Math.floor(ty0 / 16)), cx1 = Math.min(Math.ceil(S.W / 16) - 1, Math.floor(tx1 / 16)), cy1 = Math.min(Math.ceil(S.H / 16) - 1, Math.floor(ty1 / 16));
  const [wx0, wy0] = screenToWorld(0, 0), [wx1, wy1] = screenToWorld(innerWidth, innerHeight);
  const list = [];
  for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) list.push([cx, cy, depthOf(cx * 16 + 8, cy * 16 + 8)]);
  list.sort((a, b) => a[2] - b[2]);
  for (const [cx, cy] of list) {
    const { ox, oy } = R.chunkBox(cx, cy);
    if (ox > wx1 || ox + 1024 < wx0 || oy > wy1 || oy + 556 < wy0) continue;
    const c = R.chunk(cx, cy, far); if (c) g.drawImage(c.cv, c.ox, c.oy, c.w, c.h);
  }
  // build the chunks just outside the view ahead of time, so panning doesn't show holes
  for (let cy = cy0 - 1; cy <= cy1 + 1; cy++) for (let cx = cx0 - 1; cx <= cx1 + 1; cx++) {
    if (cx < 0 || cy < 0 || cx * 16 >= S.W || cy * 16 >= S.H || performance.now() > R.buildUntil) continue;
    if (cy === cy0 - 1 || cy === cy1 + 1 || cx === cx0 - 1 || cx === cx1 + 1) R.chunk(cx, cy, far);
  }
  // build ghost (on the ground)
  const gh = ghost();
  const ghostTiles = gh ? (gh.line || [gh]) : [];
  for (const t of ghostTiles) {
    const s = gh.s;
    const pts = [iso(t.x, t.y), iso(t.x + s, t.y), iso(t.x + s, t.y + s), iso(t.x, t.y + s)];
    g.fillStyle = t.ok ? 'rgba(80,255,80,0.35)' : 'rgba(255,60,60,0.4)';
    g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); g.fill();
  }
  // collect objects
  const objs = [];
  const ix0 = Math.max(0, Math.floor(tx0)), iy0 = Math.max(0, Math.floor(ty0)), ix1 = Math.min(S.W - 1, Math.ceil(tx1)), iy1 = Math.min(S.H - 1, Math.ceil(ty1));
  for (let y = iy0; y <= iy1; y++) for (let x = ix0; x <= ix1; x++) {
    const tt = S.tiles[y * S.W + x];
    if (far) continue;
    if (tt === T.SEA || tt === T.WATER) { // animated water glints
      const h = hash(x, y);
      if (h > 0.82) {
        const [sx, sy] = iso(x + 0.5, y + 0.5);
        if (sx < wx0 - 40 || sx > wx1 + 40 || sy < wy0 - 20 || sy > wy1 + 20) continue;
        const a = Math.sin(now / 700 + h * 40);
        if (a > 0.3) { g.strokeStyle = `rgba(255,255,255,${(a - 0.3) * 0.5})`; g.lineWidth = 1.3; g.beginPath(); g.moveTo(sx - 9, sy + 1); g.quadraticCurveTo(sx - 2, sy - 3 + a, sx + 6, sy + 1); g.stroke(); }
      }
      continue;
    }
    if (!RES_TILES[tt]) continue;
    const [sx, sy] = iso(x + 0.5, y + 0.5);
    if (sx < wx0 - 40 || sx > wx1 + 40 || sy < wy0 - 10 || sy > wy1 + 80) continue;
    const o = R.resObject(x, y); if (o) { o.depth = depthOf(x + 0.5, y + 0.5); objs.push(o); }
  }
  const fdt = Math.min(0.1, (now - (S.lastDraw || now)) / 1000); S.lastDraw = now;
  const kc = 1 - Math.exp(-fdt * 8);
  for (const e of S.ents.values()) {
    if (e.k === 'u') {
      // predicted position = last server position + velocity * time since (capped), then glide toward it
      const ahead = Math.max(-0.3, Math.min((now - e.tA) / 1000, 0.9));
      const tx = e.x + e.vx * ahead, ty = e.y + e.vy * ahead;
      e.rx += e.vx * fdt * (ahead < 0.9 ? 1 : 0) + (tx - e.rx) * kc;
      e.ry += e.vy * fdt * (ahead < 0.9 ? 1 : 0) + (ty - e.ry) * kc;
      objs.push({ e, depth: depthOf(e.rx, e.ry) });
    } else objs.push({ e, depth: depthOf(e.x + e.size / 2, e.y + e.size / 2) + e.size - 1.2 });
  }
  // wall connections: each wall piece links to neighbouring wall pieces
  const wallAt = new Map();
  for (const e of S.ents.values()) if (e.k === 'b' && WALLS.has(e.type)) wallAt.set(e.x + ',' + e.y, e);
  for (const t of ghostTiles) if (WALLS.has(S.build) && t.ok) wallAt.set(t.x + ',' + t.y, { ghost: true });
  const linksOf = (x, y) => {
    const L = [], has = (dx, dy) => wallAt.has((x + dx) + ',' + (y + dy));
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (has(dx, dy)) L.push([dx, dy]);
    for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) if (has(dx, dy) && !has(dx, 0) && !has(0, dy)) L.push([dx, dy]);
    return L;
  };
  for (const e of wallAt.values()) if (!e.ghost) e.links = linksOf(e.x, e.y);
  if (gh) for (const t of ghostTiles) objs.push({ ghost: { x: t.x, y: t.y, s: gh.s, links: WALLS.has(S.build) ? linksOf(t.x, t.y) : [] }, depth: depthOf(t.x + gh.s / 2, t.y + gh.s / 2) + gh.s - 1.2 });
  objs.sort((a, b) => a.depth - b.depth);
  for (const o of objs) {
    if (o.s) g.drawImage(o.s.cv, o.x - o.s.ax, o.y - o.s.ay);
    else if (o.ghost) { g.globalAlpha = 0.55; R.drawBuilding(g, { type: S.build, x: o.ghost.x, y: o.ghost.y, size: o.ghost.s, progress: 100, links: o.ghost.links }, colorOf(S.me), false); g.globalAlpha = 1; }
    else if (o.e.k === 'u') R.drawUnitFast(g, o.e, colorOf(o.e.owner), S.sel.has(o.e.id));
    else R.drawBuildingFast(g, o.e, colorOf(o.e.owner), S.sel.has(o.e.id), (S.players.get(o.e.owner) || {}).look);
  }
  // hp bars
  drawFog(g);
  for (const e of S.ents.values()) { // 🕊 white pigeon circles a protected town hall
    if (e.k !== 'b' || e.type !== 'tc' || e.progress < 100) continue;
    const o = S.players.get(e.owner); if (!o || !o.protEnd || o.protEnd < now) continue;
    const [bx, by] = iso(e.x + 1.5, e.y + 1.5), a = now / 1400 + e.id;
    R.pigeon(g, bx + Math.cos(a) * 34, by - 118 + Math.sin(a) * 12, Math.cos(a + Math.PI / 2) > 0 ? 1 : -1, now / 90);
    const left = Math.ceil((o.protEnd - now) / 1000), txt = left >= 3600 ? `${Math.floor(left / 3600)}:${String(Math.floor(left % 3600 / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}` : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    g.font = '600 12px "Noto Sans Georgian", sans-serif'; g.textAlign = 'center'; const w = g.measureText(txt).width + 12;
    g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(bx - w / 2, by - 150, w, 17); g.fillStyle = '#2a4a6a'; g.fillText(txt, bx, by - 137);
  }
  for (const e of S.ents.values()) {
    if (!(S.sel.has(e.id) || e.hp < 100)) continue;
    if (e.k === 'u') { const [x, y] = iso(e.rx, e.ry), big = e.type === 'devi' ? 92 : e.type === 'veshapi' ? 62 : e.type === 'b_lord' ? 70 : 0; R.hpBar(g, x, y - (big || (BIG_UNITS.has(e.type) ? 40 : 32)), e.hp, big ? 40 : 18); }
    else { const [x, y] = iso(e.x + e.size / 2, e.y + e.size / 2); R.hpBar(g, x, y - (e.type === 'tower' ? 92 : e.type === 'tc' ? 96 : 50), e.hp, 36); }
  }
  // priest blessing radius
  for (const e of selectedOwn()) if (e.type === 'priest') {
    const r = S.tech.has('prayer') ? 9 : UNITS.priest.aura, [x, y] = iso(e.rx, e.ry);
    g.strokeStyle = 'rgba(255,215,110,0.7)'; g.lineWidth = 1.5; g.setLineDash([8, 6]);
    g.beginPath(); g.ellipse(x, y, r * HW * Math.SQRT2, r * HH * Math.SQRT2, 0, 0, 7); g.stroke(); g.setLineDash([]);
  }
  // well / campfire reach, signpost labels
  for (const e of selectedOwn()) if (e.k === 'b' && (e.type === 'well' || e.type === 'campfire')) {
    const r = e.type === 'well' ? RULES.wellRadius : RULES.fireRadius, [x, y] = iso(e.x + 0.5, e.y + 0.5);
    g.strokeStyle = e.type === 'well' ? 'rgba(120,190,255,0.75)' : 'rgba(255,160,80,0.75)'; g.lineWidth = 1.5; g.setLineDash([8, 6]);
    g.beginPath(); g.ellipse(x, y, r * HW * Math.SQRT2, r * HH * Math.SQRT2, 0, 0, 7); g.stroke(); g.setLineDash([]);
  }
  g.textAlign = 'center'; g.font = '600 12px "Noto Sans Georgian", sans-serif';
  for (const e of S.ents.values()) if (e.k === 'b' && e.type === 'sign' && e.label) {
    const [x, y] = iso(e.x + 0.5, e.y + 0.5), w = g.measureText(e.label).width + 12;
    g.fillStyle = 'rgba(60,40,20,0.8)'; g.fillRect(x - w / 2, y - 62, w, 17); g.fillStyle = '#ffe9a8'; g.fillText(e.label, x, y - 49);
  }
  // city names
  g.textAlign = 'center'; g.font = '600 13px "Noto Sans Georgian", sans-serif';
  S.cities.forEach((c, i) => {
    const [x, y] = iso(c.x + 0.5, c.y + 0.5);
    if (x < wx0 - 100 || x > wx1 + 100 || y < wy0 - 50 || y > wy1 + 50) return;
    const o = S.cityOwner[i];
    g.fillStyle = 'rgba(0,0,0,0.45)'; const w = g.measureText(c.name).width + 14;
    g.fillRect(x - w / 2, y - 62, w, 19);
    if (o) { g.fillStyle = colorOf(o); g.fillRect(x - w / 2, y - 45, w, 2.5); }
    g.fillStyle = '#f4ead0'; g.fillText(c.name, x, y - 48);
  });
  // effects
  S.fx = S.fx.filter(f => now - f.t < f.d);
  for (const f of S.fx) {
    const p = (now - f.t) / f.d;
    if (f.k === 'bolt') {
      const [sx, sy] = iso(f.x, f.y); g.strokeStyle = `rgba(255,255,220,${1 - p})`; g.lineWidth = 4; g.beginPath(); g.moveTo(sx + 30, sy - 420);
      for (let k = 1; k <= 8; k++) g.lineTo(sx + (k === 8 ? 0 : Math.sin(k * 7.3 + f.t) * 22), sy - 420 + k * 52.5); g.stroke();
      g.strokeStyle = `rgba(160,200,255,${0.6 * (1 - p)})`; g.lineWidth = 10; g.stroke();
      continue;
    }
    if (f.k === 'rock') { const x = f.x + (f.x2 - f.x) * p, y = f.y + (f.y2 - f.y) * p, [sx, sy] = iso(x, y), hgt = 70 * (1 - p) + Math.sin(p * Math.PI) * 30; g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(sx, sy, 5, 2.5, 0, 0, 7); g.fill(); g.fillStyle = '#7d7468'; g.beginPath(); g.arc(sx, sy - 8 - hgt, 5, 0, 7); g.fill(); g.fillStyle = '#9a9084'; g.beginPath(); g.arc(sx - 1.5, sy - 9.5 - hgt, 2, 0, 7); g.fill(); }
    else if (f.k === 'stone') { const x = f.x + (f.x2 - f.x) * p, y = f.y + (f.y2 - f.y) * p, [sx, sy] = iso(x, y); g.fillStyle = '#777'; g.beginPath(); g.arc(sx, sy - 14 - Math.sin(p * Math.PI) * 20, 2, 0, 7); g.fill(); }
    else if (f.k === 'arrow') {
      const bend = f.wind ? Math.sin(p * Math.PI) * 0.7 : 0;
      const x = f.x + (f.x2 - f.x) * p + (f.wind ? f.wind[0] * bend : 0), y = f.y + (f.y2 - f.y) * p + (f.wind ? f.wind[1] * bend : 0);
      const [sx, sy] = iso(x, y), [nx, ny] = iso(f.x2, f.y2), [ox, oy] = iso(f.x, f.y);
      const arc = Math.sin(p * Math.PI) * 24, ang = Math.atan2(ny - oy, nx - ox);
      g.strokeStyle = f.fire ? '#ff7020' : '#2a1a0a'; g.lineWidth = f.fire ? 2.4 : 1.5; g.beginPath(); g.moveTo(sx, sy - 16 - arc); g.lineTo(sx - Math.cos(ang) * 8, sy - 16 - arc - Math.sin(ang) * 8); g.stroke();
    } else if (f.k === 'spark') {
      const [sx, sy] = iso(f.x, f.y); g.fillStyle = `rgba(255,240,180,${1 - p})`;
      for (let k = 0; k < 4; k++) g.fillRect(sx + Math.cos(k * 1.6) * 8 * p, sy - 14 + Math.sin(k * 1.6) * 8 * p, 2, 2);
    } else if (f.k === 'puff' || f.k === 'dust') {
      const [sx, sy] = iso(f.x, f.y), r = (f.k === 'dust' ? 40 : 10) * (0.4 + p);
      g.fillStyle = f.k === 'dust' ? `rgba(150,130,100,${0.6 * (1 - p)})` : `rgba(200,200,200,${0.5 * (1 - p)})`;
      g.beginPath(); g.ellipse(sx, sy - r * 0.4, r, r * 0.6, 0, 0, 7); g.fill();
    } else if (f.k === 'pop') { // floating "+1 gold +2 stone"
      const [sx, sy] = iso(f.x, f.y); g.globalAlpha = Math.min(1, (1 - p) * 2); g.font = 'bold 12px "Noto Sans Georgian", sans-serif'; g.textAlign = 'center';
      g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.75)'; g.strokeText(f.text, sx, sy - 40 - p * 30); g.fillStyle = '#ffe070'; g.fillText(f.text, sx, sy - 40 - p * 30); g.globalAlpha = 1;
    } else if (f.k === 'heal') {
      const [sx, sy] = iso(f.x, f.y);
      g.fillStyle = `rgba(110,255,140,${1 - p})`;
      for (let k = 0; k < 3; k++) { const ox = (k - 1) * 9, oy = -20 - p * 26 - k * 5; g.fillRect(sx + ox - 3.5, sy + oy - 1, 7, 2); g.fillRect(sx + ox - 1, sy + oy - 3.5, 2, 7); }
    } else if (f.k === 'marker' || f.k === 'flag') {
      const [sx, sy] = iso(f.x, f.y);
      g.strokeStyle = f.c || '#ffe060'; g.lineWidth = 2; g.globalAlpha = 1 - p;
      g.beginPath(); g.ellipse(sx, sy, 14 * (1 - p * 0.6), 7 * (1 - p * 0.6), 0, 0, 7); g.stroke(); g.globalAlpha = 1;
    }
  }
  // wall line: segment count and cost next to the cursor
  if (gh && gh.line && S.lineStart) {
    const n = gh.line.filter(t => t.ok).length, [cost] = Object.entries(BUILDINGS[S.build].cost);
    const last = gh.line[gh.line.length - 1], [lx, ly] = iso(last.x + 0.5, last.y + 0.5);
    const txt = `${n} ${KA.wallCount} · ${n * cost[1]}`;
    g.font = '700 13px "Noto Sans Georgian", sans-serif'; g.textAlign = 'left';
    const w = g.measureText(txt).width + 28;
    g.fillStyle = 'rgba(20,14,8,0.85)'; g.fillRect(lx + 14, ly - 34, w, 22);
    g.drawImage(resImgs[cost[0]], lx + 18, ly - 31, 16, 16);
    g.fillStyle = S.res['fwgs'.indexOf(cost[0])] < n * cost[1] ? '#ff8a7a' : '#fff'; g.fillText(txt, lx + 38, ly - 18);
  }
  // drag box
  g.setTransform(d, 0, 0, d, 0, 0);
  // soft vignette for depth
  if (!vignette || vignette.w !== innerWidth || vignette.h !== innerHeight) {
    const v = g.createRadialGradient(innerWidth / 2, innerHeight / 2, Math.min(innerWidth, innerHeight) * 0.45, innerWidth / 2, innerHeight / 2, Math.max(innerWidth, innerHeight) * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(10,6,0,0.32)');
    vignette = { g: v, w: innerWidth, h: innerHeight };
  }
  WX.draw(g, innerWidth, innerHeight, now, S.cam, R.hi ? 1 : 0.5);
  g.fillStyle = vignette.g; g.fillRect(0, 0, innerWidth, innerHeight);
  const dt = performance.now() - tDraw; PERF.n++; PERF.sum += dt; PERF.max = Math.max(PERF.max, dt);
  if (drag && (Math.abs(drag.x1 - drag.x0) > 4 || Math.abs(drag.y1 - drag.y0) > 4)) {
    g.strokeStyle = '#fff'; g.lineWidth = 1; g.fillStyle = 'rgba(255,255,255,0.08)';
    g.fillRect(drag.x0, drag.y0, drag.x1 - drag.x0, drag.y1 - drag.y0); g.strokeRect(drag.x0, drag.y0, drag.x1 - drag.x0, drag.y1 - drag.y0);
  }
}

// ---------------- v0.5 dialogs: market, team, boxes, cards, donation ----------------
function openDlg(id) { closeOverlays(); $(id).classList.remove('hidden'); }
function openMarket() { openDlg('market'); send({ t: 'mkt' }); renderMarket(); }
function renderMarket() {
  if ($('market').classList.contains('hidden') || !S.mkt) return;
  const { prices, cut, offers } = S.mkt;
  $('market-prices').innerHTML = ['f', 'w', 's'].map(r => `<div class="mk-item"><img src="${art(r)}"><div><b>${KA.res[r]}</b> · ${KA.per100}</div>
    <div class="row"><button class="buy" data-op="buy" data-r="${r}">${KA.buy} ${ico('g')}${prices[r]}</button><button class="sell" data-op="sell" data-r="${r}">${KA.sell} ${ico('g')}${Math.round(prices[r] * cut)}</button></div></div>`).join('');
  $('market-prices').querySelectorAll('button').forEach(b => b.onclick = () => { sfx('click'); send({ t: 'trade', op: b.dataset.op, r: b.dataset.r }); });
  $('offers').innerHTML = offers.length ? offers.map(o => `<div class="offer"><span class="who">${esc(o.from)}</span>${KA.give}: ${ico(o.gr)}${o.gn} → ${KA.want}: ${ico(o.wr)}${o.wn}
    ${o.mine === S.me ? `<button data-cancel="${o.id}">${KA.cancel}</button>` : `<button data-acc="${o.id}">${KA.accept}</button>`}</div>`).join('') : `<p class="muted">${KA.noOffers}</p>`;
  $('offers').querySelectorAll('[data-acc]').forEach(b => b.onclick = () => send({ t: 'acceptOffer', id: +b.dataset.acc }));
  $('offers').querySelectorAll('[data-cancel]').forEach(b => b.onclick = () => send({ t: 'cancelOffer', id: +b.dataset.cancel }));
  if (!$('offer-form').dataset.built) {
    const opts = 'fwgs'.split('').map(r => `<option value="${r}">${KA.res[r]}</option>`).join('');
    $('offer-form').innerHTML = `<b>${KA.newOffer}:</b> ${KA.give} <input id="of-gn" type="number" value="100" min="10" max="5000"><select id="of-gr">${opts}</select>
      → ${KA.want} <input id="of-wn" type="number" value="50" min="10" max="5000"><select id="of-wr">${opts}</select><button id="of-post">${KA.post}</button>`;
    $('of-wr').value = 'g';
    $('of-post').onclick = () => send({ t: 'offer', gr: $('of-gr').value, gn: +$('of-gn').value, wr: $('of-wr').value, wn: +$('of-wn').value });
    $('offer-form').dataset.built = '1';
  }
}
function openTeam() {
  openDlg('teamdlg'); $('btn-team').classList.remove('hot');
  const mates = [...S.players.values()].filter(p => S.team && p.team === S.team);
  const hasPalace = [...S.ents.values()].some(e => e.type === 'palace' && e.owner === S.me && e.progress >= 100);
  let h = (hasPalace ? '' : `<p class="warn">${KA.teamNeedsPalace}</p>`) + (S.team ? `<h3>${KA.teammates}</h3>` + mates.map(p => `<div class="team-m"><i style="background:${p.color}"></i>${esc(p.name)} ${p.online ? '<span class="on">●</span>' : ''}</div>`).join('') : `<p>${KA.noTeam}</p>`);
  if (S.lastInvite) h += `<p><b>${KA.invited}</b> ${esc(S.lastInvite)} <button id="tm-accept">${KA.join}</button></p>`;
  h += `<p><input id="tm-name" placeholder="${KA.invitePh}" maxlength="16"> <button id="tm-invite">${KA.invite}</button></p>`;
  if (S.team) h += `<p><button id="tm-leave">${KA.leave}</button></p>`;
  $('team-body').innerHTML = h;
  if ($('tm-accept')) $('tm-accept').onclick = () => { send({ t: 'teamAccept' }); S.lastInvite = null; setTimeout(openTeam, 600); };
  $('tm-invite').onclick = () => { send({ t: 'invite', name: $('tm-name').value }); $('tm-name').value = ''; };
  if ($('tm-leave')) $('tm-leave').onclick = () => { send({ t: 'teamLeave' }); setTimeout(openTeam, 600); };
}
function openBoxes() {
  openDlg('boxdlg'); $('btn-gift').classList.remove('hot');
  $('box-body').innerHTML = `<p>${KA.boxAdSoon}</p><button id="box-watch" class="primary">${KA.boxWatch}</button>`;
  $('box-watch').onclick = () => {
    // Rewarded-ad hook: when an ad network is approved, show the ad here and send boxOpen when it completes.
    $('box-watch').disabled = true; send({ t: 'boxOpen' });
  };
}
function renderBoxes() {
  $('box-body').innerHTML = `<p>${KA.boxPick} · ${KA.boxLeft} ${S.boxLeft}</p><div class="boxes">${[0, 1, 2].map(i => `<button data-i="${i}"><img src="${art('gift')}">?</button>`).join('')}</div>`;
  $('box-body').querySelectorAll('.boxes button').forEach(b => b.onclick = () => { sfx('click'); $('box-body').querySelectorAll('.boxes button').forEach(x => x.disabled = true); send({ t: 'boxPick', i: +b.dataset.i }); });
}
const rewardText = (r) => r.k === 'res' ? KA.boxRewards.res : r.k === 'deco' ? KA.boxRewards.deco.replace('{d}', KA.blds[r.d] || '') : KA.boxRewards[r.k].replace('{n}', r.n);
function showBoxResult(m) {
  sfx('chest');
  $('box-body').querySelectorAll('.boxes button').forEach((b, i) => { b.classList.add(i === m.picked ? 'picked' : 'other'); const k = m.all[i].k; b.innerHTML = `<img src="${k === 'deco' ? icon(m.all[i].d) : k === 'coins' ? coinArt() : art(k === 'res' ? 'g' : k === 'building' ? 'lhouse' : k === 'soldiers' ? 'atk' : k === 'shield' ? 'shield' : 'pop')}">${rewardText(m.all[i])}`; });
  toast(rewardText(m.all[m.picked]), 'big');
}
function showCards(offer) {
  S.cardShown = true; openDlg('carddlg'); sfx('research');
  $('card-title').textContent = KA.cardTitle;
  $('card-body').innerHTML = offer.map((c, i) => { const r = CARDS[c].r; return `<div class="ucard ${r}" data-i="${i}"><div class="rar">${KA.cardRar[r]}</div><img src="${art('card')}"><h3>${KA.cards[c][0]}</h3><p>${KA.cards[c][1]}</p></div>`; }).join('');
  $('card-body').querySelectorAll('.ucard').forEach(el => el.onclick = () => { send({ t: 'card', i: +el.dataset.i }); $('carddlg').classList.add('hidden'); setTimeout(() => { S.cardShown = false; }, 1500); sfx('built'); });
}
$('btn-gift').onclick = () => { initAudio(); openBoxes(); };
$('btn-team').onclick = () => { initAudio(); openTeam(); };
$('btn-donate').onclick = () => { initAudio(); $('donate-go').href = S.donateUrl || 'https://www.kisa.ge/donate/ezpz'; openDlg('donate'); };

$('chat-x').onclick = () => { document.body.classList.toggle('chat-hidden'); };
$('panel-toggle').onclick = () => { document.body.classList.toggle('panel-hidden'); $('panel-toggle').innerHTML = `<img src="${art(document.body.classList.contains('panel-hidden') ? 'chevup' : 'chevdown')}">`; };

// ---------------- boot ----------------
// texts that sit on the page: set at start and again when the admin edits a text (Admin → თარგმანი)
function staticTexts() {
  applyDom();
  document.title = KA.title;
  $('defeat-title').textContent = KA.defeated; $('defeat-sub').textContent = KA.defeatedSub; $('respawn').textContent = KA.respawn; $('rotate-text').textContent = KA.rotate; $('rotate-ok').textContent = KA.rotateOk;
  $('board-title').textContent = KA.leaderboard; $('help-title').textContent = KA.helpTitle;
  $('board-head').innerHTML = `<tr><th>#</th><th></th><th>${KA.glory}</th><th title="${KA.townhalls}">${KA.cities}</th><th title="${KA.destroyed}">${KA.kills}</th></tr>`;
  $('btn-surrender').title = KA.surrenderSub;
  $('surrender-title').textContent = `${KA.surrender} — ${KA.surrenderSub}`; $('surrender-text').textContent = KA.surrenderAsk;
  $('surrender-yes').textContent = KA.surrenderYes; $('surrender-no').textContent = KA.surrenderNo;
  $('wipe-l').textContent = KA.wipeIn; $('prot-l').textContent = KA.protection;
  $('menu-lbl').textContent = KA.menu.btn; $('menu-title').textContent = KA.menu.title;
  $('log-title').textContent = KA.log.title; $('keys-title').textContent = KA.hotkeys.title;
  $('keys-list').innerHTML = KA.hotkeys.rows.map(([k, v]) => `<tr><td><kbd>${k}</kbd></td><td>${v}</td></tr>`).join('');
  $('ideas-title').textContent = KA.sugg.title; $('sg-idea').textContent = '💡 ' + KA.sugg.idea; $('sg-bug').textContent = '🐞 ' + KA.sugg.bug; $('sg-text').placeholder = KA.sugg.ph; $('sg-send').textContent = KA.sugg.send;
  $('idle-v').title = KA.idleV; $('idle-m').title = KA.idleM;
  $('market-title').textContent = KA.marketTitle; $('offers-title').textContent = KA.offersTitle; $('team-title').textContent = KA.teamTitle; $('box-title').textContent = KA.boxTitle;
  $('donate-title').textContent = KA.donateTitle; $('donate-text').textContent = KA.donateText;  $('donate-go').textContent = KA.donateGo; $('donate-note').textContent = KA.donateNote;
  $('georgia-title').textContent = KA.mapTitle; $('georgia-note').textContent = KA.mapPlayable;
  $('region-label').textContent = KA.regionLabel; $('region').title = KA.regionHint;
  $('r-pop').parentElement.title = KA.pop; $('r-glory').parentElement.title = KA.glory;
  'fwgs'.split('').forEach(k => { $('ri-' + k).parentElement.title = KA.res[k]; });
  for (const k of ['gift', 'shop', 'ideas', 'team', 'map', 'board', 'log', 'chat', 'help', 'keys', 'rotate', 'gfx', 'music', 'sound', 'full', 'donate', 'admin', 'surrender', 'logout']) $('btn-' + k).querySelector('.mlbl').textContent = KA.menu[k];
  $('coin-pill').title = KA.coin.title;
  $('chat-x').title = KA.chatClose; $('panel-toggle').title = KA.panelToggle; $('chat-input').placeholder = KA.chatPh;
}
chatTabs();
'fwgs'.split('').forEach(k => { $('ri-' + k).innerHTML = ico(k); });
$('ri-pop').innerHTML = ico('pop'); $('ri-glory').innerHTML = ico('glory'); $('ri-shield').innerHTML = ico('shield'); $('ri-hour').innerHTML = ico('hourglass');
// main menu: one big button in the top bar opens a grid of illustrated tiles
for (const k of ['gift', 'shop', 'ideas', 'team', 'map', 'board', 'log', 'chat', 'help', 'keys', 'rotate', 'gfx', 'music', 'sound', 'full', 'donate', 'admin', 'surrender', 'logout']) {
  $('btn-' + k).innerHTML = `<img src="${menuArt(k)}" alt=""><span class="mlbl"></span><span class="mstate"></span>`;
}
$('btn-menu').onclick = () => { initAudio(); sfx('click'); if ($('menu').classList.contains('hidden')) openDlg('menu'); else closeOverlays(); };
$('menu').addEventListener('click', (e) => { const t = e.target.closest('.mtile'); if (t && !t.classList.contains('keep')) $('menu').classList.add('hidden'); }, true);
$('btn-log').onclick = () => { openDlg('logdlg'); renderLog(); };
$('btn-keys').onclick = () => openDlg('keysdlg');
$('ri-coin').src = coinArt(); $('coin-pill').onclick = () => { initAudio(); openDlg('shop'); send({ t: 'me' }); };
S.suggKind = 'idea'; $('sg-note').textContent = KA.sugg.reward;
const sgKind = (k) => { S.suggKind = k; $('sg-idea').classList.toggle('on', k === 'idea'); $('sg-bug').classList.toggle('on', k === 'bug'); $('sg-note').textContent = k === 'bug' ? KA.sugg.bugNote : KA.sugg.reward; };
$('sg-idea').onclick = () => sgKind('idea'); $('sg-bug').onclick = () => sgKind('bug');
$('sg-send').onclick = () => { const text = $('sg-text').value.trim(); if (text.length < 8) { toast(KA.err.suggShort, 'warn'); return; } send({ t: 'sugg', kind: S.suggKind, text }); $('sg-text').value = ''; toast(KA.sugg.sent); };
$('btn-ideas').onclick = () => { initAudio(); openDlg('ideas'); send({ t: 'suggList' }); };
$('idle-v').onclick = () => idleJump(0); $('idle-m').onclick = () => idleJump(1);
setInterval(() => { if (S.joined) updateIdleBar(); }, 1000);
setInterval(() => { const hot = $('btn-gift').classList.contains('hot') || $('btn-team').classList.contains('hot'); $('menu-badge').classList.toggle('hidden', !hot); $('btn-menu').classList.toggle('hot', hot); }, 700);
$('chat-x').innerHTML = `<img src="${art('close')}">`;
$('panel-toggle').innerHTML = `<img src="${art('chevdown')}">`;
$('region').innerHTML = `<option value="">${KA.regionAny}</option>`;
document.querySelector('#rotate .rot-icon').innerHTML = `<img src="${art('rotate')}">`;
if (localStorage.getItem('kolkheti_muted') === '1') audio.muted = true;
buildLayerButtons(); updateAudioBtns();
staticTexts();
initLogin();
// the admin's own texts, before anyone logs in (the login screen uses them too)
fetch('/texts.json').then(r => r.ok ? r.json() : null).then(tr => { if (!tr || S.joined) return; applyTexts(tr); staticTexts(); loginTexts(); }).catch(() => { });
connect();
requestAnimationFrame(frame);
window.__S = S; window.__R = R; window.__dbg = { send: (m) => send(m), updatePanel, centerOn, setWeather }; // for debugging
