// კოლხეთი — browser client: networking, input, UI, render loop.
import { UNITS, BUILDINGS, UNIT_TYPES, BLD_TYPES, BUILD_MENU, MARKET_BUILDS, FLOWERS, RULES, TECHS, TECH_LIST, CARDS, MILITARY_TYPES, DECOS, SHOP, EVENTS, COIN_PACKS, COLORS, BAL, xpForLevel } from '/defs.js';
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
      if (m.e === 'wFull' && !$('menu-box').classList.contains('hidden')) { toast(KA.err.wFull, 'warn'); sfx('error'); break; }
      if (S.joined) { S.joined = false; $('hud').classList.add('hidden'); $('login').classList.remove('hidden'); showForm(); }
      if (m.e === 'nameTaken' || m.e === 'badName') $('name-box').classList.remove('hidden');
      $('login-status').textContent = KA.err[m.e] || m.e; $('play').disabled = false; break;
    case 'menu': onMenu(m); break;
    case 'tile': S.tileInfo = { ...m, at: performance.now() }; if (!S.sel.size) updatePanel(true); break;
    case 'needName': $('name-box').classList.remove('hidden'); $('gbtn').classList.add('hidden'); $('login-status').textContent = ''; $('name').focus(); break;
    case 'capital': onCapital(m); break;
    case 'adCfg': S.adCfg = m; fillAdAdmin(); break;
    case 'init': onInit(m); break;
    case 's': onSnap(m); break;
    case 'r':
      if (m.err) { toast(fillErr(KA.err[m.err] || m.err, m), 'warn'); sfx('error'); }
      if (m.msg) { toast(fillErr(KA.err[m.msg] || m.msg, m), 'warn'); sfx('error'); }
      if (m.ack === 'adm') { toast(KA.adm.done); break; }
      if (m.ack === 'tr') { onTrAck(m); break; }
      if (m.ack === 'truce') { sfx('bell'); toast(KA.truceOn); }
      if (m.ack) {
        sfx(m.ack === 'build' ? 'place' : m.ack === 'research' ? 'click' : m.ack === 'trade' || m.ack === 'offer' ? 'coins' : 'ack');
        if (m.ack !== 'train' && m.ack !== 'research') voice('ack_' + m.ack);
        if (selectedOwn().some(e => e.type === 'horseman')) sfx('horse');
      }
      break;
    case 'chat': addChat(m.from, m.nc || m.color, m.text, m.pid, m.ch, m.to, m.sticker); break;
    case 'me': $('sticker-btn').classList.toggle('hidden', !(m.owned || []).includes('stickers')); S.shop = m; S.coins = m.coins || 0; if (m.donateUrl) S.donateUrl = m.donateUrl; $('r-coin').textContent = S.coins; renderShop(); renderBoxInv(); if (m.boxes && m.boxes.length + m.daily > 0) $('btn-gift').classList.add('hot'); adButtons(); break;
    case 'suggList': S.sugg = m; renderIdeas(); break;
    case 'suggAnn': showAnn(KA.sugg.ann.replace('{n}', m.name).replace('{t}', m.text)); logEvent(KA.sugg.ann.replace('{n}', m.name).replace('{t}', m.text)); break;
    case 'suggNew': toast(`💡 ${KA.adm.suggNew} (${m.n})`); break;
    case 'suggAll': S.suggAll = m.list; if (typeof renderAdminSugg === 'function') renderAdminSugg(); break;
    case 'admPlayers': onAdmPlayers(m); break;
    case 'admXp': { const p = S.adm.list.find(x => x.id === m.id); if (p) { p.xp = m.xp; p.lvl = m.lvl; } admXpInfo(); break; }
    case 'admLog': { const box = thBox(); box.innerHTML = '<div class="th-form"><b></b><pre class="adm-log"></pre></div>'; box.querySelector('b').textContent = KA.adm.xpLog; box.querySelector('pre').textContent = m.text || '—'; break; }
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
    case 'box': renderBoxes(m.pick, m.bt); break;
    case 'rooms': S.rooms = m.list; if (S.mView === 'list') renderMatches(); break;
    case 'room': onRoom(m); break;
    case 'mEnd': onMatchEnd(m.res); break;
    case 'mAdm': renderAdmMatches(m.list); break;
    case 'shopNews': onShopNews(m); break;
    case 'annNew': toast('📣 ' + m.n, 'warn'); if (S.adm && S.adm.tab === 'shop') send({ t: 'adm', a: 'shopList' }); break;
    case 'shopAdm': onShopAdm(m); break;
    case 'lootAdm': onLootAdm(m); break;
    case 'lootSim': onLootSim(m); break;
    case 'boxResult': showBoxResult(m); break;
    case 'wipe': toast(KA.wiped, 'big'); S.ents.clear(); S.sel.clear(); break;
    case 'home': S.home = m.home; centerOn(m.home[0], m.home[1]); break;
  }
}

function showTip(el) {
  showTip.el = el; const t = $('tip'); t.innerHTML = el.dataset.tip; t.classList.remove('hidden');
  const r = el.getBoundingClientRect(), w = t.offsetWidth, h = t.offsetHeight;
  t.style.left = Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2)) + 'px';
  t.style.top = Math.max(6, r.top - h - 8) + 'px';
}
function hideTip() { showTip.el = null; const t = $('tip'); if (t) t.classList.add('hidden'); }
// 2.2: a tooltip whose button disappeared (window closed, panel redrawn) never got its mouseleave — drop it
setInterval(() => { const el = showTip.el; if (el && (!el.isConnected || !el.offsetParent || !el.matches(':hover'))) hideTip(); }, 200);
addEventListener('pointerdown', () => { if (showTip.el) hideTip(); }, true);
addEventListener('keydown', () => { if (showTip.el) hideTip(); }, true);
// B5: the one ბაზარი page — yard things, flowers, decorations, gift-box decorations (same page for villagers and the market)
function marketPage(btn, act) {
  const pick = (t) => () => { S.build = t; S.moveDeco = 0; S.lineStart = null; S.touchGhost = null; if (isLine(t)) toast(KA.lineHint); else if (TOUCH) toast(KA.tapPlace); updatePanel(true); };
  const group = (name) => { const d = document.createElement('div'); d.className = 'grp'; d.textContent = name; act.appendChild(d); };
  const tokens = Object.entries(S.tokens || {});
  if (tokens.length) { group(KA.mgroup.gifts); for (const [t, n] of tokens) { const b = btn(`${KA.blds[t]} ×${n}`, decoIcon(t), KA.coin.free, pick(t), KA.coin.tokens); b.classList.add('gift'); if (S.build === t) b.classList.add('active'); } }
  group(KA.mgroup.yard); for (const t of MARKET_BUILDS) { const b = btn(KA.blds[t], icon(t), costStr(BUILDINGS[t].cost), pick(t), KA.desc[t], KA.needsMarket); if (S.build === t) b.classList.add('active'); }
  group(KA.mgroup.flowers); for (const t of FLOWERS) { const b = btn(KA.blds[t], icon(t), costStr(BUILDINGS[t].cost), pick(t), KA.decoHint); if (S.build === t) b.classList.add('active'); }
  group(KA.mgroup.decos); for (const t of DECOS) if (!FLOWERS.includes(t) && !BUILDINGS[t].premium) { const b = btn(KA.blds[t], icon(t), costStr(BUILDINGS[t].cost), pick(t), KA.decoHint); if (S.build === t) b.classList.add('active'); }
}
function updateIdleBar() {
  const v = (S.idle[0] || []).length / 3, m = (S.idle[1] || []).length / 3;
  $('idle-v').classList.toggle('hidden', !v); $('idle-m').classList.toggle('hidden', !m);
  $('idle-v').innerHTML = `<img src="${icon('villager')}"><b>${v}</b>`; $('idle-m').innerHTML = `<img src="${icon('swordsman')}"><b>${m}</b>`;
}
function renderIdeas() {
  if ($('ideas').classList.contains('hidden') || !S.sugg) return;
  const row = (x) => `<div class="sg-row ${x.st}"><div class="sg-top"><b>${esc(x.name)}</b> <span class="sg-st ${x.st}">${x.kind === 'bug' ? '🐞 ' : ''}${KA.sugg.st[x.st]}</span>${x.kind === 'idea' && (x.st === 'planned' || x.st === 'done') ? `<button class="sg-like ${x.liked ? 'on' : ''}" data-like="${x.id}">👍 ${x.likes}</button>` : ''}</div><div class="sg-text">${esc(x.text)}</div></div>`;
  const mrow = (x) => row(x).replace('<div class="sg-top">', `<div class="sg-top"><button class="sg-x" data-hide="${x.id}" title="${KA.sugg.hide}">✕</button>`); // 2.4: clear your own entries
  $('ideas-body').innerHTML = (S.sugg.mine.length ? `<h3>${KA.sugg.mine}</h3>${S.sugg.mine.map(mrow).join('')}` : '') + `<h3>${KA.sugg.board}</h3>${S.sugg.pub.length ? S.sugg.pub.map(row).join('') : `<p class="muted">${KA.sugg.empty}</p>`}`;
  $('ideas-body').querySelectorAll('[data-hide]').forEach(b => b.onclick = () => { sfx('click'); send({ t: 'suggHide', id: +b.dataset.hide }); });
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
  if (!changed && !news && $('wx-ico').innerHTML) return; // (first call: fill the pill even for the default clear sky)
  $('wx-ico').innerHTML = ico('wx_' + k); $('wx-name').textContent = ''; // 2.3: icons only (the name is in the tooltip)
  $('wx-pill').title = `${KA.wx.name[k]}: ${KA.wx.fx[k]}`;
  weatherSound(k);
  if (news) { toast(`${KA.wx.news[k]} — ${KA.wx.fx[k]}`); if (typeof logEvent === 'function') logEvent(KA.wx.news[k]); }
}
function refreshTexts() { // the admin changed a text: show it everywhere without a reload
  staticTexts(); nameGeo(S.cities, S.regions); chatTabs();
  if (WX.k) { $('wx-name').textContent = ''; $('wx-pill').title = `${KA.wx.name[WX.k]}: ${KA.wx.fx[WX.k]}`; }
  if (S.joined) { updatePanel(true); updateEventHud(); }
}
function onInit(m) {
  if (m.tr) { applyTexts(m.tr); staticTexts(); }
  if (m.wx) setWeather(m.wx[0], m.wx[1]);
  if (m.donateUrl) S.donateUrl = m.donateUrl;
  S.invSpots = m.inv ? m.inv.spots : null; S.invRegion = m.inv ? m.inv.region : null;
  S.me = m.you; S.token = m.token; S.name = m.name; S.joined = true; S.cap = m.cap || null;
  S.match = m.match || null; S.mt = S.match; S.cityOwner = []; S.bs = null; S.dead = 0; S.insp = null; S.pings = []; S.mOutSeen = false;
  document.body.classList.toggle('in-match', !!S.match); $('defeat').classList.add('hidden'); $('mres').classList.add('hidden'); updateMatchBar();
  if (S.match) { closeOverlays(); toast(KA.mt.mode[S.match.mode] + ' — ' + KA.mt.modeSub[S.match.mode], 'big'); }
  localStorage.setItem('kolkheti_token', m.token); localStorage.setItem('kolkheti_name', m.name);
  if (m.alog) { S.log = S.log || []; for (const a of m.alog.slice().reverse()) { if (S.log.some(l => l.kind === 'attack' && l.at === a.at)) continue; const who = a.boss ? (KA.ev.name[a.boss] || KA.log.whoBoss[a.boss] || KA.log.enemy) : a.name ? a.name + (a.team && a.team.length ? ` (${KA.log.team}: ${a.team.join(', ')})` : '') : KA.log.enemy; const text = (a.n > 1 ? KA.log.attackMany.replace('{n}', a.n) : KA.log.attackBy.replace('{what}', KA.blds[a.hit] || KA.units[a.hit] || '')).replace('{who}', who).replace('{where}', ''); S.log.unshift({ text, x: a.x, y: a.y, kind: 'attack', by: a.by, at: a.at, n: a.n }); } }
  S.W = m.W; S.H = m.H; S.bounds = m.match && m.match.bounds || null; S.cities = m.cities; S.regions = m.regions || []; nameGeo(S.cities, S.regions); S.wipeAt = m.wipeAt; S.home = m.home;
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
  $('login').classList.add('hidden'); $('menu-box').classList.add('hidden');
  $('hud').classList.remove('hidden'); S.srv = m.srv || ''; S.srvName = m.srvName || '';
  if (S.home) centerOn(S.home[0], S.home[1]);
  updatePanel(true);
}

function setPlayers(list) {
  S.players.clear();
  const t0 = performance.now(); for (const [id, name, color, glory, online, cities, kills, team, hist, sys, prot, adm, title, lk] of list) { const [skin, banner, frame, fx, nc, mm, town] = String(lk || '||').split('|'); S.players.set(id, { id, name: sys ? (KA.sys[name] || name) : name, color, glory, online, cities, kills, team, hist, sys, protEnd: prot ? t0 + prot * 1000 : 0, adm, title, look: { skin, banner, frame, fx: new Set((fx || '').split(',').filter(Boolean)), nc: nc || '', mm: !!mm, town: town || '' } }); }
}
const colorOf = (o) => (o === -4 && S.cap && S.cap[2] && S.players.get(S.cap[2]) ? S.players.get(S.cap[2]) : S.players.get(o) || {}).color || '#888'; // Tbilisi wears its holder's colour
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
  if (m.mt) { S.mt = m.mt; updateMatchBar(); }
  if (m.cap !== undefined) S.cap = m.cap;
  if (m.dead !== S.dead) { S.dead = m.dead; if (S.match) { if (S.dead && !S.mOutSeen) { S.mOutSeen = true; $('defeat').classList.remove('hidden'); } } else $('defeat').classList.toggle('hidden', !S.dead); matchDefeatTexts(); adButtons(); }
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
      Object.assign(e, { type, owner: r[2], x: r[3], y: r[4], size: BUILDINGS[type].size, hp: r[5], progress: Math.min(100, r[6]), up: r[6] === 101, mw: r[6] >= 110 ? r[6] - 110 : 0, q: r[7] || [], qp: r[8] || 0, housed: r[9] || 0, upg: r[10] || 0, label: r[11] || '', rep: r[12] != null ? UNIT_TYPES[r[12]] : null, burn: r[13] || 0 });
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
  if (m.nr) { sfx('research'); voice('research'); const t = m.nr === 'rock' ? KA.rockReady : m.nr === 'stone' ? KA.alarm.stoneReady : `${KA.researchDone} ${KA.techs[m.nr][0]}`; toast(t); logEvent(t); }
  if (m.idl) S.idle = m.idl;
  if (m.uty) { S.uty = m.uty; renderTypeBar(); }
  if (m.hh) S.hh = m.hh;
  if (m.rw) { const old = S.rw; S.rw = m.rw; renderLevel(); if (!old || old[4] !== m.rw[4] || old[5] !== m.rw[5] || old[2] !== m.rw[2]) updatePanel(true); }
  if (m.ex) { const b = Uint8Array.from(atob(m.ex), c => c.charCodeAt(0)); for (let i = 0; i < S.explored.length; i++) if ((b[i >> 3] >> (i & 7)) & 1) S.explored[i] = 1; S.mmDirty = true; } // 2.2: teammates' explored map
  if (m.pu) { const was = S.al; S.pu = m.pu; S.puAt = now; S.inst = m.inst || 0; S.al = m.al || 0; S.gr = m.gr || null; R.ringing = S.al > 0 ? S.me : 0; if (S.al) S.pu = S.pu.concat([['alarm', S.al, 0]]); updatePuBar(); if (!!was !== !!S.al) updatePanel(true); }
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
  if (m.n && m.n.e === 'boxGot') { sfx('chest'); toast(t('loot.got', { b: boxName(m.n.t) }) + ' — ' + (KA.loot.src[m.n.src] || ''), 'big'); $('btn-gift').classList.add('hot'); send({ t: 'me' }); }
  if (m.n && m.n.e === 'ownEv') { sfx(m.n.k === 'raid' ? 'horn' : 'victory'); showAnn(KA.loot.ownEv[m.n.k]); }
  if (m.n && m.n.e === 'raidWon') { sfx('victory'); toast(t('loot.raidWon', { g: m.n.g }), 'big'); }
  if (m.n && m.n.e === 'raidLost') toast(KA.loot.raidLost, 'warn');
  if (m.n && m.n.e === 'alarmEnd') toast(KA.alarm.over);
  if (m.n && m.n.e === 'shieldOn') { sfx('bell'); toast(KA.loot.shieldOn, 'big'); }
  if (m.n && m.n.e === 'truceBroken') { sfx('alarm'); toast(KA.truceBroken, 'warn'); }
  if (m.n && m.n.e === 'mineFull') toast(t('workFull', { w: KA.workIn[m.n.b] || KA.workIn.mine, n: m.n.n || 5 }), 'warn');
  if (m.n && m.n.e === 'burning') { sfx('alarm'); toast(t(m.n.n > 1 ? 'fire.manyOn' : 'fire.on', { b: KA.blds[m.n.b] || '', n: m.n.n, m: m.n.min }), 'warn', () => centerOn(m.n.x, m.n.y)); }
  if (m.n && m.n.e === 'burnDown') { sfx('collapse'); toast(t('fire.down', { b: KA.blds[m.n.b] || '' }), 'warn', () => centerOn(m.n.x, m.n.y)); }
  if (m.n && m.n.e === 'repairNoRes') toast(t('fire.noRes', { b: KA.blds[m.n.b] || '' }), 'warn');
  if (m.n && m.n.e === 'offerFor') { sfx('coins'); toast(t('th.offerFor', { n: m.n.name }), 'big'); }
  if (m.n && m.n.e === 'gotGift') { sfx('chest'); toast(t('th.gotGift', { n: m.n.name, d: KA.blds[m.n.d] || m.n.d }), 'big'); send({ t: 'me' }); }
  if (m.n && m.n.e === 'campDown') { sfx('victory'); toast(KA.camp.down, 'big'); }
  if (m.n && m.n.e === 'needRanch') toast(KA.err.needRanch, 'warn');
  if (m.n && m.n.e === 'ranchFull') toast(KA.err.ranchFull, 'warn');
  if (m.n && m.n.e === 'levelUp') { sfx('victory'); toast(t('lvl.up', { n: m.n.lvl }) + (KA.lvl.reward[m.n.lvl] ? ' ' + t('lvl.unlocked', { r: KA.lvl.reward[m.n.lvl][0] }) : ''), 'big', () => openRewards()); }
  if (m.n && m.n.e === 'survived') { sfx('victory'); toast(t('lvl.survived', { n: m.n.xp }), 'big'); }
  if (m.n && m.n.e === 'tcReward') { sfx('coins'); toast(t('lvl.tcReward', { c: m.n.coins, x: m.n.xp, n: m.n.name }), 'big'); }
  if (m.n && m.n.e === 'lhOut') toast(KA.lh.out, 'warn');
  if (m.n && m.n.e === 'heroBack') { sfx('horn'); toast(KA.hero.back, 'big'); }
  if (m.n && m.n.e === 'boatFull') toast(KA.boatFull, 'warn');
  if (m.n && m.n.e === 'tunnelReady') { toast(KA.tun.readyMsg, 'big', () => centerOn(m.n.x, m.n.y)); sfx('bell'); }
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
const decoIcon = (d) => BUILDINGS[d] && BUILDINGS[d].premium ? shopArt(d) : icon(d);
function hasFx(pid, f) { const p = S.players.get(pid); return !!(p && p.look && p.look.fx && p.look.fx.has(f)); }
function onEvent(ev) {
  const now = performance.now();
  if (ev.e === 'arrow' || ev.e === 'stone' || ev.e === 'hit' || ev.e === 'rock' || ev.e === 'ram') S.fightAt = now;
  if (ev.e === 'horn') sfx('horn');
  if (ev.e === 'mined') { S.fx.push({ k: 'puff', x: ev.x + 0.6, y: ev.y + 0.4, t: now, d: 700 }); /* 2.1 (#21): no pop-up text over the mine */ sfxAt('mine', ev.x, ev.y); }
  if (ev.e === 'fire') S.fx.push({ k: 'dust', x: ev.x, y: ev.y, t: now, d: 900 });
  if (ev.e === 'breath') { S.fx.push({ k: 'breath', x: ev.x, y: ev.y, x2: ev.tx, y2: ev.ty, t: now, d: 900 }); sfxAt('crackle', ev.tx, ev.ty); } // 2.3: dragon fire
  if (ev.e === 'dragonUp') sfxAt('horn', ev.x, ev.y);
  if (ev.e === 'trade' && ev.o === S.me) { S.fx.push({ k: 'pop', x: ev.x, y: ev.y, t: now, d: 1600, text: '+' + ev.n + ' 🪙' }); sfxAt('coins', ev.x, ev.y); }
  if (ev.e === 'arrow' || ev.e === 'stone') {
    const wx = WX.k === 'wind' ? [Math.cos(WX.ang), Math.sin(WX.ang)] : null, miss = ev.m && wx ? 1.4 : 0;
    S.fx.push({ k: ev.e, fire: ev.f, x: ev.x, y: ev.y, x2: ev.x2 + (wx ? wx[0] * miss : 0), y2: ev.y2 + (wx ? wx[1] * miss : 0), wind: wx, t: now, d: 300 });
    if (ev.e === 'arrow') { sfxAt('twang', ev.x, ev.y); setTimeout(() => sfxAt('arrow', (ev.x + ev.x2) / 2, (ev.y + ev.y2) / 2), 80); } else sfxAt('twang', ev.x, ev.y);
  }
  else if (ev.e === 'fireworks') { for (let k = 0; k < (ev.n || 4); k++) S.fx.push({ k: 'firework', x: ev.x + (Math.random() - 0.5) * 3, y: ev.y + (Math.random() - 0.5) * 3, t: now + k * 380, d: 1500, c: ev.c || ['#ff5050', '#ffd040', '#50c0ff', '#60ff80', '#ff70e0'][k % 5] }); setTimeout(() => sfx('victory'), 200); }
  else if (ev.e === 'bolt') { S.fx.push({ k: 'bolt', x: ev.x, y: ev.y, t: now, d: 700 }); S.flashAt = now; sfx('alarm'); }
  else if (ev.e === 'truce') { sfx('bell'); }
  else if (ev.e === 'rock') { S.fx.push({ k: 'rock', x: ev.x, y: ev.y, x2: ev.x2, y2: ev.y2, t: now, d: ev.big ? 1500 : 1100, big: ev.big }); sfxAt(ev.big ? 'thud' : 'twang', ev.x, ev.y); }
  else if (ev.e === 'wine') { if (ev.o === S.me) S.fx.push({ k: 'pop', x: ev.x, y: ev.y, t: now, d: 1600, text: `🍷 +${ev.g} ${KA.res.g}` }); }
  else if (ev.e === 'bell') { sfxAt('bell', ev.x, ev.y); if (ev.o === S.me) { S.fightAt = now; toast(KA.alarm.rung, 'warn'); } }
  else if (ev.e === 'rockHit') { S.fx.push({ k: 'dust', x: ev.x, y: ev.y, t: now, d: 700 }); sfxAt('thud', ev.x, ev.y); }
  else if (ev.e === 'ram') { S.fx.push({ k: 'dust', x: ev.x, y: ev.y, t: now, d: 500 }); sfxAt('thud', ev.x, ev.y); }
  else if (ev.e === 'hit') { S.fx.push({ k: 'spark', x: ev.x, y: ev.y, t: now, d: 200 }); sfxAt(Math.random() < 0.45 ? 'clash' : 'hit', ev.x, ev.y); }
  else if (ev.e === 'ud') { S.fx.push({ k: 'puff', x: ev.x, y: ev.y, t: now, d: 600 }); if (ev.ko && hasFx(ev.ko, 'dance')) for (const u of S.ents.values()) if (u.k === 'u' && u.owner === ev.ko && MILITARY_TYPES.includes(u.type) && Math.hypot(u.x - ev.x, u.y - ev.y) < 7) u.danceUntil = now + 2600; if (!/^(deer|boar|wolf|bear|goldram)$/.test(ev.t || '')) sfxAt('death', ev.x, ev.y); else sfxAt('hit', ev.x, ev.y); }
  else if (ev.e === 'built') { if (hasFx(ev.o, 'gold')) S.fx.push({ k: 'gold', x: ev.x, y: ev.y, t: now, d: 1600 }); }
  else if (ev.e === 'bd') { S.fx.push({ k: 'dust', x: ev.x, y: ev.y, t: now, d: 1200 }); if (ev.ko && hasFx(ev.ko, 'gold')) S.fx.push({ k: 'gold', x: ev.x, y: ev.y, t: now + 300, d: 1600 }); sfxAt('collapse', ev.x, ev.y); }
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
  const [bx0, by0, bx1, by1] = S.bounds || [0, 0, S.W, S.H]; // a region-only match is clamped to its region
  const c = [iso(bx0, by0), iso(bx1, by0), iso(bx0, by1), iso(bx1, by1)];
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
    if (S.dline) { const [tx, ty] = screenToTile(e.clientX, e.clientY); dlineClick(tx, ty); return; } // 2.4 dragon fly-by
    if (S.tunX) { const [tx, ty] = screenToTile(e.clientX, e.clientY); tunXClick(tx, ty, false); return; } // 2.5 გვირაბი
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

function fillErr(s, m) { return String(s).replace(/\{(\w+)\}/g, (_, k) => m[k] != null ? m[k] : ''); } // 2.5: '{n}' in error texts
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
  else if (e.key === 'Escape') { if (S.dline || S.tunX) { S.dline = null; S.tunX = null; } else if (S.build) { S.build = null; S.lineStart = null; } else S.sel.clear(); closeOverlays(); updatePanel(true); }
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
  else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); // 2.3 (A2): Mac keyboards send Backspace for delete (text boxes return above)
    if (!S.sel.size && S.tileInfo && S.tileInfo.own && S.tileInfo.tt === T.MOAT) { send({ t: 'delTile', x: S.tileInfo.x, y: S.tileInfo.y }); S.tileInfo = null; updatePanel(true); }
    for (const id of S.sel) send({ t: 'del', id }); }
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
    if (e.k === 'u' && mine(e) && lastClick.id === e.id && now - lastClick.t < 350) { // double click: every unit of that type on screen
      for (const o of S.ents.values()) if (o.k === 'u' && o.owner === e.owner && o.type === e.type && isOnScreen(o)) S.sel.add(o.id);
    } else S.sel.add(e.id);
    lastClick = { t: now, id: e.id };
    sfx('click');
    if (mine(e) && e.k === 'u') {
      voice(e.type === 'villager' ? 'select_villager' : e.type === 'nun' ? 'select_nun' : e.type === 'priest' ? 'select_priest' : 'select_military');
      if (e.type === 'horseman') sfx('horse');
    }
    if (e.owner === S.me && e.k === 'b') sfx(e.type === 'church' ? 'bell' : e.type === 'smithy' ? 'anvil' : 'click');
  } else if (!add) { // #12: a tree, gold, stone, berries or fish — ask how much is left
    const [tx, ty] = screenToTile(px, py).map(Math.floor), tt = S.tiles && S.tiles[ty * S.W + tx];
    S.tileInfo = null; if ([T.FOREST, T.GOLD, T.STONE, T.BERRY, T.FISH, T.MOAT].includes(tt)) { send({ t: 'tile', x: tx, y: ty }); sfx('click'); }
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
const lent = (e) => !!(S.hh && S.hh.includes(e.owner) && (e.k === 'u' ? (e.type === 'villager' || (UNITS[e.type] && UNITS[e.type].naval)) : (BUILDINGS[e.type].workers || e.type === 'tower' || e.type === 'post'))); // 2.4 ხელი-ხელს ბანს
const mine = (e) => e.owner === S.me || (S.bossCtl && e.owner === BOSS_ID && e.k === 'u') || lent(e);
function selectedOwn() { return [...S.sel].map(id => S.ents.get(id)).filter(e => e && mine(e)); }

function onRightClick(px, py) {
  if (S.dline || S.tunX) { S.dline = null; S.tunX = null; updatePanel(true); return; } // 2.5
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

const isLine = (t) => t === 'fence' || t === 'wall' || t === 'palisade' || !!(BUILDINGS[t] && BUILDINGS[t].line);
function lineTiles(a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], out = [];
  const adx = Math.abs(dx), ady = Math.abs(dy), sx = Math.sign(dx), sy = Math.sign(dy);
  if (adx > 2 * ady) for (let i = 0; i <= adx; i++) out.push([a[0] + i * sx, a[1]]);
  else if (ady > 2 * adx) for (let i = 0; i <= ady; i++) out.push([a[0], a[1] + i * sy]);
  else for (let i = 0; i <= Math.min(adx, ady); i++) out.push([a[0] + i * sx, a[1] + i * sy]);
  return out.slice(0, S.build === 'bridge' ? RULES.maxBridge : RULES.maxWallLine);
}
function dlineClick(tx, ty) { // first tap = where the fire starts, second = where it ends
  const d = S.dline; sfx('click');
  if (!d.a) { d.a = [tx, ty]; toast(KA.dr.lineEnd); return; }
  send({ t: 'dragonLine', id: d.id, x1: d.a[0], y1: d.a[1], x2: tx, y2: ty }); S.dline = null; sfx('horn');
}
function tunXGhost(tx, ty) { // 2.5: where the tunnel exit would come up, and whether it may
  const s = BAL.tunnel.size, x = Math.floor(tx - s / 2 + 0.5), y = Math.floor(ty - s / 2 + 0.5);
  let ok = true;
  for (let yy = y; yy < y + s; yy++) for (let xx = x; xx < x + s; xx++) if (!tileFree(xx, yy) || (S.explored && !S.explored[yy * S.W + xx])) ok = false;
  if (ok) for (const e of S.ents.values()) if (e.k === 'b' && e.owner > 0 && e.owner !== S.me && !(S.team && (S.players.get(e.owner) || {}).team === S.team) && Math.hypot(e.x + e.size / 2 - x - s / 2, e.y + e.size / 2 - y - s / 2) - e.size / 2 < BAL.tunnel.enemyDist) { ok = false; break; }
  return { x, y, s, ok };
}
function tunXClick(tx, ty, touch) { // desktop: one click; phone: tap to see it, tap it again to confirm
  const g = tunXGhost(tx, ty), t = S.tunX;
  if (touch && !(t.g && tx >= t.g.x - 0.5 && tx < t.g.x + g.s + 0.5 && ty >= t.g.y - 0.5 && ty < t.g.y + g.s + 0.5)) { t.g = g; sfx('click'); toast(KA.tun.tapAgain); return; }
  send({ t: 'tunnelExit', id: t.id, x: g.x + g.s / 2, y: g.y + g.s / 2 }); S.tunX = null; updatePanel(true);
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
  if (S.moveDeco && S.ents.has(S.moveDeco) && S.ents.get(S.moveDeco).type === S.build) { send({ t: 'moveDeco', id: S.moveDeco, x: g.x, y: g.y }); S.moveDeco = 0; S.build = null; updatePanel(true); return; } // 2.2
  S.moveDeco = 0;
  send({ t: 'build', ids: vills.map(v => v.id), type: S.build, x: g.x, y: g.y, q: keep ? 1 : 0 });
  if (!keep) S.build = null;
  updatePanel(true);
}
function tileFree(xx, yy) {
  if (xx < 0 || yy < 0 || xx >= S.W || yy >= S.H) return false;
  const t = S.tiles[yy * S.W + xx];
  if (S.build === 'bridge') { if (!(t === T.WATER || t === T.FORD)) return false; }
  else if (S.build === 'road') { if (!(t === T.GRASS || t === T.HILL || t === T.SAND || t === T.SWAMP)) return false; }
  else if (S.build === 'moat') { if (!(t === T.GRASS || t === T.HILL || t === T.SAND)) return false; }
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
function isOnScreen(e) { const [wx, wy] = iso(e.rx ?? e.x, e.ry ?? e.y), sx = (wx - S.cam.x) * S.cam.z + innerWidth / 2, sy = (wy - 10 - S.cam.y) * S.cam.z + innerHeight / 2; return sx >= 0 && sx <= innerWidth && sy >= 0 && sy <= innerHeight; }
// #14: one button per unit type you own; click = jump to the next one, double click = select all of that type on screen
function renderTypeBar() {
  const bar = $('typebar'); if (!bar) return;
  const ty = S.uty || {}, order = Object.keys(UNITS).filter(k => ty[k] && ty[k][0] > 0 && k !== 'villager');
  const key = order.map(k => k + ty[k][0]).join(',');
  if (bar.dataset.k === key) return; bar.dataset.k = key;
  bar.innerHTML = order.map(k => `<button class="idle-btn" data-ut="${k}" title="${esc(KA.units[k] || k)}"><img src="${icon(k)}"><b>${ty[k][0]}</b></button>`).join('');
}
function typeJump(k) {
  const l = (S.uty || {})[k]; if (!l || l.length < 4) return;
  const n = (l.length - 1) / 3, i = (typeJump[k] = ((typeJump[k] || 0) + 1)) % n, id = l[1 + i * 3], x = l[2 + i * 3], y = l[3 + i * 3];
  S.sel.clear(); if (S.ents.has(id)) S.sel.add(id); else S.pendSel = { ids: [id], until: performance.now() + 2500 };
  centerOn(x, y); updatePanel(true); sfx('click');
}
function typeSelectOnScreen(k) { S.sel.clear(); for (const o of S.ents.values()) if (o.k === 'u' && o.owner === S.me && o.type === k && isOnScreen(o)) S.sel.add(o.id); updatePanel(true); sfx('click'); if (!S.sel.size) toast(KA.typeNone || ''); }
$('typebar').addEventListener('click', (e) => { const b = e.target.closest('[data-ut]'); if (!b) return; const k = b.dataset.ut, now = performance.now();
  if (typeJump.last === k && now - (typeJump.at || 0) < 350) { clearTimeout(typeJump.tm); typeSelectOnScreen(k); typeJump.last = ''; return; }
  typeJump.last = k; typeJump.at = now; clearTimeout(typeJump.tm); typeJump.tm = setTimeout(() => typeJump(k), 340); });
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
  if (S.dline) { const [tx, ty] = screenToTile(px, py); dlineClick(tx, ty); return; }
  if (S.tunX) { const [tx, ty] = screenToTile(px, py); tunXClick(tx, ty, true); return; }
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
      (nuns && hurt) ||
      (e.k === 'b' && e.type === 'tunnel' && e.progress >= 100 && ((e.mw || 0) & 2))); // 2.5: tap a ready tunnel with units selected = send them in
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
// 2.2: messages are told by the queen (დედოფალი) at the side of the screen instead of the middle
function toast(text, kind = '', onClick = null) {
  if (!text) return;
  const q = $('queen'), box = $('queen-msgs');
  if (!q || !$('hud') || $('hud').classList.contains('hidden')) { // before the game (login, menu): the old small note at the top
    const d = document.createElement('div'); d.className = 'toast ' + kind + (onClick ? ' click' : ''); d.textContent = text;
    if (onClick) d.onclick = () => { onClick(); d.remove(); };
    $('toasts').appendChild(d); setTimeout(() => d.classList.add('out'), 2600); setTimeout(() => d.remove(), 3200);
    while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
    return;
  }
  const last = box.lastElementChild;
  if (last && last.dataset.txt === text && !last.classList.contains('out')) { last.dataset.n = (+last.dataset.n || 1) + 1; last.querySelector('.qn').textContent = '×' + last.dataset.n; clearTimeout(last._t); last._t = setTimeout(() => qOut(last), kind === 'warn' || kind === 'big' || onClick ? 6000 : 4000); return; }
  const d = document.createElement('div'); d.className = 'qmsg ' + kind + (onClick ? ' click' : ''); d.dataset.txt = text;
  d.innerHTML = '<span class="qt"></span><span class="qn"></span>'; d.querySelector('.qt').textContent = text;
  d.onclick = () => { if (onClick) onClick(); qOut(d); };
  box.appendChild(d); q.classList.add('on'); q.classList.toggle('alert', kind === 'warn');
  d._t = setTimeout(() => qOut(d), kind === 'warn' || kind === 'big' || onClick ? 6000 : 4000);
  while (box.children.length > 3) box.firstChild.remove();
}
function qOut(d) { d.classList.add('out'); setTimeout(() => { d.remove(); if (!$('queen-msgs').children.length) $('queen').classList.remove('on', 'alert'); }, 400); }
// chat with three channels: all / team / private (/w name text)
S.chatCh = 'all'; S.chatUnread = { team: 0, pm: 0 }; S.pmWith = '';
function addChat(from, color, text, pid, ch = 'all', to = '', sticker = null) {
  const d = document.createElement('div'); d.dataset.ch = ch; d.className = 'cm-' + ch;
  if (ch !== 'all') { const tag = document.createElement('span'); tag.className = 'ctag'; tag.textContent = ch === 'team' ? KA.chat.teamTag : (pid === S.me ? `→ ${to}` : KA.chat.pmTag); d.appendChild(tag); }
  const n = document.createElement('b'); n.style.color = color; const pp = pid && S.players.get(pid);
  if (pp) { n.innerHTML = nameHtml(pp) + ': '; } else n.textContent = from + ': ';
  d.appendChild(n); if (sticker != null && STICKERS[sticker]) { const st = document.createElement('span'); st.className = 'chat-sticker'; st.textContent = STICKERS[sticker]; d.appendChild(st); } else d.appendChild(document.createTextNode(text));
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
  $('wipe-t').textContent = S.wipeAt ? fmtTime(S.wipeAt - Date.now()) : KA.srv.noWipe; // 2.3: GEO 2 never resets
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
// ---------------- 2.3: level, XP bar and the rewards screen ----------------
function myLevel() { return S.rw ? S.rw[1] : 0; }
function renderLevel() {
  const pill = $('lvl-pill'); if (!pill) return;
  const xp = S.rw ? S.rw[0] : 0, L = myLevel(), a = xpForLevel(L), b = xpForLevel(L + 1), max = L >= BAL.xp.maxLevel;
  $('lvl-name').textContent = S.name || ''; $('lvl-n').textContent = t('lvl.short', { n: L });
  $('xp-fill').style.width = (max ? 100 : Math.max(0, Math.min(100, (xp - a) / (b - a) * 100))) + '%';
  pill.title = max ? t('lvl.tipMax', { x: xp }) : t('lvl.tip', { x: xp - a, need: b - a, n: L + 1 });
}
function openRewards() {
  const box = thBox(), L = myLevel(), xp = S.rw ? S.rw[0] : 0;
  const rows = [];
  for (let n = 1; n <= BAL.xp.maxLevel; n++) {
    const r = KA.lvl.reward[n], open = L >= n;
    if (!r) { rows.push(`<div class="rw-row soon"><span class="rw-lv">${t('lvl.short', { n })}</span><div class="rw-blur"><b>??????</b><span>?????????????</span></div></div>`); continue; }
    rows.push(`<div class="rw-row ${open ? 'open' : 'locked'}"><span class="rw-lv">${t('lvl.short', { n })}</span><img src="${icon(['', 'lighthouse', 'dragonnest', 'royalstable', 'caravan', 'amirani', 'tunnel', '', '', '', 'royalflag'][n] || 'tc')}"><div><b>${open ? '✅ ' : '🔒 '}${r[0]}</b><span>${r[1]}</span><small>${t('lvl.atXp', { x: xpForLevel(n) })}</small></div></div>`);
  }
  box.innerHTML = `<div class="rw-card"><h3>⭐ ${KA.lvl.title}</h3><div class="rw-me">${t('lvl.me', { n: L, x: xp })}</div>
    <div class="rw-how">${t('lvl.how', { a: BAL.xp.tcKill, b: BAL.xp.survive, c: BAL.xp.unit })}</div>
    <div class="rw-list">${rows.join('')}${rows.some(r => r.includes('rw-row soon')) ? `<div class="rw-soon rw-soon-end">🔒 ${KA.lvl.soon}</div>` : ''}</div>
    <small class="muted">${S.wipeAt ? KA.lvl.resetNote : KA.lvl.keepNote}</small></div>`;
}
function bannerPopup() { // 2.3 (C5): clicking a banner shows its text (plain text, never HTML)
  const sel = [...S.sel].map(id => S.ents.get(id)).filter(Boolean);
  const b = sel.length === 1 && sel[0].k === 'b' && sel[0].type === 'banner' ? sel[0] : null;
  if (!b) { S.bannerShown = 0; return; }
  if (S.bannerShown === b.id) return; S.bannerShown = b.id;
  const box = thBox(); box.innerHTML = '<div class="banner-pop"><b></b><p></p><small></small></div>';
  const q = S.players.get(b.owner); box.querySelector('b').textContent = '🚩 ' + KA.blds.banner;
  box.querySelector('p').textContent = b.label || KA.bnr.empty; box.querySelector('small').textContent = q ? q.name : '';
}
// a panel rebuild between press and release used to swallow the click (players had to click twice): remember what was pressed, replay it on the rebuilt button
{ let dn = null;
  const act0 = $('actions');
  act0.addEventListener('pointerdown', (e) => { const b = e.target.closest('button'); dn = b ? { i: [...act0.children].indexOf(b), lbl: b.textContent, t: performance.now(), el: b } : null; }, true);
  act0.addEventListener('click', (e) => {
    if (!dn) return;
    const d = dn; dn = null;
    if (e.target.closest('button') || performance.now() - d.t > 700 || d.el.isConnected) return; // normal click, too old, or button still alive
    const nb = act0.children[d.i]; if (nb && nb.textContent === d.lbl) nb.click();
  });
}
function updatePanel(force) {
  bannerPopup();
  const sel = [...S.sel].map(id => S.ents.get(id)).filter(Boolean);
  const key = sel.map(e => `${e.id}:${e.hp}:${e.st}:${e.carry}:${e.progress}:${(e.q || []).join('.')}:${e.qp}:${e.housed}:${e.stance}:${e.up}:${e.upg}:${e.burn}`).join('|') + ':' + (S.form || 0) + S.res.join(',') + S.build;
  if (!force && key === panelKey) return;
  panelKey = key;
  const info = $('info'), act = $('actions');
  info.innerHTML = ''; act.innerHTML = '';
  if (!sel.length && S.tileInfo && S.tileInfo.tt === T.MOAT && performance.now() - S.tileInfo.at < 30000) { // 2.3 (A3): a moat tile: delete it (yours)
    const ti = S.tileInfo; info.innerHTML = `<div class="tileinfo"><b>🌊 ${KA.blds.moat}</b><span>${ti.own ? KA.moatOwn : KA.moatOther}</span></div>`;
    if (ti.own && !S.match) { const b = document.createElement('button'); b.className = 'danger small'; b.textContent = '🗑 ' + KA.del; b.onclick = () => { send({ t: 'delTile', x: ti.x, y: ti.y }); S.tileInfo = null; updatePanel(true); }; info.appendChild(b); }
    return;
  }
  if (!sel.length && S.tileInfo && performance.now() - S.tileInfo.at < 15000) { const ti = S.tileInfo, nm = KA.tileRes[ti.tt] || ''; info.innerHTML = `<div class="tileinfo"><b>${nm}</b><span>${t('tileLeft', { n: ti.n, r: KA.tileUnit[ti.tt] || '' })}</span></div>`; return; }
  if (!sel.length) { info.innerHTML = `<div class="hint">${S.match ? `<b>${KA.mt.mode[S.match.mode]}</b> — ${KA.mt.modeSub[S.match.mode]}<br>` : ''}${TOUCH ? KA.touchTips : S.match ? '' : KA.tips}</div>`; return; }
  if (TOUCH) setTimeout(() => { const x = document.createElement('button'); x.className = 'desel'; x.textContent = '✕'; x.onclick = () => { S.sel.clear(); S.build = null; S.touchGhost = null; updatePanel(true); }; info.prepend(x); });
  if (sel.length === 1) {
    const e = sel[0], p = S.players.get(e.owner) || { name: '?', color: '#888' };
    const name = e.k === 'u' ? KA.units[e.type] : KA.blds[e.type];
    const maxHp = e.k === 'u' ? UNITS[e.type].hp : BUILDINGS[e.type].hp;
    let h = `<div class="sel-head"><img src="${icon(e.type)}"><div><div class="sel-name">${name}</div>
      <div class="sel-owner"><i style="background:${p.color}"></i>${esc(p.name)}</div>
      <div class="bar"><b style="width:${e.hp}%"></b></div><small>${KA.hp}: ${Math.round(maxHp * e.hp / 100)}/${maxHp}</small></div></div>`;
    if (S.insp && S.insp.id === e.id) h += statsHtml(S.insp);
    if (e.k === 'b' && e.burn) h += `<div class="burnline">🔥 ${t('fire.left', { n: e.burn })}<small>${KA.fire.help}</small></div>`;
    if (e.k === 'b' && e.upg) h += `<div class="queue"><img class="qtech" src="${art('rock')}"><div class="bar small"><b style="width:${e.upg}%"></b></div></div>`;
    if (e.k === 'u') {
      h += `<div class="sel-state">${e.type === 'dragon' ? '🐉 ' + KA.dr.flying + (S.dline && S.dline.id === e.id ? ' · ' + (S.dline.a ? KA.dr.lineEnd : KA.dr.lineStart) : '') : e.task === 8 && e.st === 0 ? KA.autoOn : (KA.states[e.st] || '')}${e.carry ? ` · ${KA.carrying} ${ico(e.carry)}` : ''}</div>`;
      h += `<div class="sel-desc">${KA.desc[e.type]}</div>`;
    } else {
      if (e.progress < 100) h += `<div class="sel-state">${KA.underConstruction}: ${e.progress}%</div>`;
      if (S.gr && S.gr[e.id]) h += `<div class="sel-state">🔔 ${t('alarm.inside', { n: S.gr[e.id] })}</div>`;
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
  if (!S.match && sel.length === 1 && sel[0].k === 'b' && sel[0].type === 'tc' && sel[0].owner > 0 && sel[0].owner !== S.me) { // #15: another player's town hall
    const q = S.players.get(sel[0].owner), name = q ? q.name : '';
    const mk = (emo, label, fn, help) => { const b = document.createElement('button'); b.innerHTML = `<span class="emo">${emo}</span><span class="lbl">${label}</span>`; if (help) b.title = help; b.onclick = () => { sfx('click'); fn(); }; act.appendChild(b); };
    if (name) {
      mk('👥', KA.th.invite, () => send({ t: 'invite', name }), KA.th.inviteHelp);
      mk('✉', KA.th.pm, () => { S.chatCh = 'pm'; S.pmWith = name; document.body.classList.remove('chat-hidden'); document.querySelectorAll('.chat-tabs [data-ch]').forEach(b => b.classList.toggle('on', b.dataset.ch === 'pm')); const ci = $('chat-input') || document.querySelector('#chat input'); if (ci) { ci.placeholder = t('th.pmTo', { n: name }); ci.focus(); } });
      mk('🤝', KA.th.trade, () => tradeTo(sel[0].owner, name), KA.th.tradeHelp);
      mk('🎁', KA.th.gift, () => giftTo(sel[0].owner, name), KA.th.giftHelp);
    }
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
      if (BUILDINGS[t].lvl && S.match) continue; // level rewards: public servers only
      if (BUILDINGS[t].lvl && myLevel() < BUILDINGS[t].lvl) { const lb = btn(`🔒 ${KA.blds[t]}`, icon(t), KA.lvl.need.replace('{n}', BUILDINGS[t].lvl), () => openRewards(), KA.desc[t]); lb.classList.add('locked'); continue; } // (t is the building type here, not the text helper)
      const b = btn(KA.blds[t], icon(t), costStr(BUILDINGS[t].cost), () => { S.build = t; S.moveDeco = 0; S.lineStart = null; S.touchGhost = null; if (isLine(t)) toast(KA.lineHint); else if (TOUCH) toast(KA.tapPlace); updatePanel(true); }, KA.desc[t], BUILDINGS[t].needs === 'market' ? KA.needsMarket : '');
      if (S.build === t) b.classList.add('active');
    }
    if (S.bpage !== 'market') { const mb = btn(`${KA.blds.market} ▸`, icon('market'), '', () => { S.bpage = 'market'; S.build = null; updatePanel(true); }, KA.marketPage); mb.classList.add('pagebtn'); if (Object.keys(S.tokens || {}).length) mb.classList.add('hot'); }
  }
  const trs = own.filter(e => e.k === 'u' && e.type === 'transport');
  if (trs.length) {
    const n = trs.reduce((a, e) => a + (e.cargo || 0), 0);
    btn(`${KA.unload} (${n}/${UNITS.transport.cap * trs.length})`, icon('transport'), '', () => send({ t: 'unload', ids: trs.map(e => e.id) }), KA.unloadHelp);
  }
  if (own.length === 1 && own[0].k === 'b' && BUILDINGS[own[0].type].workers && own[0].progress >= 100) { // mine, farm, wine cellar: who's working, output, fill it up
    const mb = own[0], n = mb.mw || 0, W5 = BUILDINGS[mb.type].workers, ty = mb.type;
    const info = document.createElement('div'); info.className = 'mineinfo';
    const rate = ty === 'farm' ? t('work.farmRate', { f: n * 24 }) : ty === 'marani' ? t('work.wineRate', { f: n * 24, g: n * 12 }) : KA.mineRate.replace('{g}', (n * 6).toFixed(0)).replace('{s}', (n * 12).toFixed(0));
    info.innerHTML = `<b>${ty === 'farm' ? '🌾' : ty === 'marani' ? '🍷' : '⛏'} ${n}/${W5}</b><span>${KA.work.inside}</span><span>${rate}</span>`;
    act.appendChild(info);
    if (n < W5) btn(KA.mineFill, icon('villager'), '', () => send({ t: 'minefill', id: mb.id }), KA.mineFillHelp);
  }
  if (own.length === 1 && own[0].k === 'b' && own[0].type === 'ranch' && own[0].progress >= 100) { // ფერმა: animals inside
    const rb = own[0], n = rb.mw || 0;
    const info = document.createElement('div'); info.className = 'mineinfo';
    info.innerHTML = `<b>🐄 ${n}/${BUILDINGS.ranch.pens}</b><span>${t('work.ranchRate', { f: n * 12 })}</span><span>${S.tech.has('taming') ? KA.work.tameHow : KA.work.needTaming}</span>`;
    act.appendChild(info);
  }
  if (own.length === 1 && own[0].k === 'b' && own[0].type === 'lighthouse' && own[0].progress >= 100) { // 2.3 შუქურა: light on/off, free time, cost
    const lh = own[0], lit = (lh.mw || 0) > 0, used = S.rw ? S.rw[2] : 0, freeLeft = Math.max(0, BAL.lighthouse.freeMin * 60 - used);
    const info = document.createElement('div'); info.className = 'mineinfo';
    info.innerHTML = `<b>${lit ? '💡 ' + KA.lh.on : '⚫ ' + KA.lh.off}</b><span>${freeLeft > 0 ? t('lh.free', { m: Math.ceil(freeLeft / 60) }) : t('lh.cost', { g: BAL.lighthouse.goldPerMin })}</span>`;
    act.appendChild(info);
    btn(lit ? KA.lh.turnOff : KA.lh.turnOn, icon('lighthouse'), '', () => send({ t: 'light', id: lh.id, on: !lit }));
  }
  if (own.length === 1 && own[0].k === 'b' && own[0].type === 'dragonnest' && own[0].progress >= 100) { // 2.3 დრაკონი: fly / call back, rest and cost
    const nb = own[0], rw = S.rw || [0, 0, 0, 0, 0, 0], out = rw[5] || (nb.mw || 0) > 0, rest = rw[4], freeLeft = Math.max(0, BAL.dragon.freeUses - rw[3]);
    const info = document.createElement('div'); info.className = 'mineinfo';
    info.innerHTML = `<b>🐉 ${out ? KA.dr.flying : rest > 0 ? t('dr.rest', { m: Math.floor(rest / 60), s: String(rest % 60).padStart(2, '0') }) : KA.dr.ready}</b><span>${freeLeft > 0 ? t('dr.free', { n: freeLeft }) : t('dr.cost', { f: BAL.dragon.useCost.f })}</span><span>${t('dr.rule', { s: BAL.dragon.flySec / 60 })}</span>`;
    act.appendChild(info);
    if (out) btn(KA.dr.back, icon('dragonnest'), '', () => send({ t: 'dragon', id: nb.id, a: 'back' }));
    else if (rest <= 0) btn(KA.dr.fly, icon('dragonnest'), freeLeft > 0 ? KA.dr.freeTag : costStr(BAL.dragon.useCost), () => { send({ t: 'dragon', id: nb.id, a: 'fly' }); sfx('horn'); });
  }
  if (own.length === 1 && own[0].k === 'b' && own[0].type === 'tunnel' && own[0].progress >= 100) { // 2.5 გვირაბი
    const tb = own[0], st = tb.mw || 0, placed = st & 1, ready = st & 2, inside = st >> 2;
    const info = document.createElement('div'); info.className = 'mineinfo';
    info.innerHTML = `<b>🕳️ ${ready ? KA.tun.ready : placed ? KA.tun.digging : KA.tun.noExit}</b><span>${ready ? t('tun.use', { s: BAL.tunnel.travelSec }) : placed ? t('tun.digInfo', { m: Math.max(1, Math.round(BAL.tunnel.digSec / 60)) }) : t('tun.rule', { n: BAL.tunnel.enemyDist })}</span>${inside ? `<span>${t('tun.inside', { n: inside })}</span>` : ''}`;
    act.appendChild(info);
    if (!placed) btn(KA.tun.place, icon('tunnelout'), '', () => { S.tunX = { id: tb.id, g: null, x: tb.x + tb.size / 2, y: tb.y + tb.size / 2 }; S.build = null; toast(TOUCH ? KA.tun.tapPick : KA.tun.pick); updatePanel(true); }, KA.tun.placeHelp);
  }
  if (own.length === 1 && own[0].k === 'b' && own[0].type === 'royalflag' && own[0].progress >= 100) { const info = document.createElement('div'); info.className = 'mineinfo'; info.innerHTML = `<b>🚩 ${KA.blds.royalflag}</b><span>${t('rf.info', { r: BAL.royalFlag.radius, p: Math.round(BAL.royalFlag.dmgCut * 100) })}</span>`; act.appendChild(info); }
  if (own.length === 1 && own[0].k === 'u' && own[0].type === 'dragon') btn(KA.dr.line, icon('dragon'), '', () => { S.dline = { id: own[0].id, a: null }; toast(KA.dr.lineStart); }, KA.dr.lineHelp);
  if (own.length === 1 && own[0].k === 'u' && own[0].type === 'dragon') btn(KA.dr.back, icon('dragonnest'), '', () => { const nest = [...S.ents.values()].find(e => e.k === 'b' && e.type === 'dragonnest' && e.owner === S.me); if (nest) send({ t: 'dragon', id: nest.id, a: 'back' }); });
  if (own.length === 1 && own[0].k === 'b' && own[0].type === 'banner' && own[0].progress >= 100) { // 2.3 ბანერი: write its text
    const bn = own[0];
    btn(KA.bnr.edit, icon('banner'), '', () => { const v = prompt(t('bnr.ask', { n: BAL.banner.maxLen }), bn.label || ''); if (v !== null) send({ t: 'banner', id: bn.id, text: v.slice(0, BAL.banner.maxLen) }); });
  }
  if (own.length === 1 && own[0].k === 'b' && own[0].progress < 100 && S.inst > 0) btn(t('loot.instant', { n: S.inst }), null, '', () => send({ t: 'instant', id: own[0].id }));
  if (own.length === 1 && own[0].k === 'b' && own[0].type === 'sign' && own[0].progress >= 100) {
    const sg = own[0];
    btn(KA.signName, icon('sign'), '', () => { const v = prompt(KA.signAsk, sg.label || ''); if (v !== null) send({ t: 'sign', id: sg.id, text: v.slice(0, RULES.signLen) }); });
  }
  if (own.length === 1 && own[0].k === 'b' && own[0].progress >= 100 && BUILDINGS[own[0].type].trains) {
    const bb = own[0];
    for (const t of BUILDINGS[bb.type].trains) {
      if (UNITS[t].lvl && (S.match || bb.owner !== S.me)) continue; // level rewards: public servers, own buildings
      if (UNITS[t].lvl && myLevel() < UNITS[t].lvl) { const lb = btn(`🔒 ${KA.units[t]}`, icon(t), KA.lvl.need.replace('{n}', UNITS[t].lvl), () => openRewards(), KA.desc[t]); lb.classList.add('locked'); continue; } // 2.4 (t is the unit type here)
      const b = btn(KA.units[t], icon(t), costStr(UNITS[t].cost), (ev) => { S.lastTrain = t; send({ t: 'train', id: bb.id, type: t, n: ev && ev.shiftKey ? 5 : 1 }); }, KA.desc[t], KA.batchHint);
      if (bb.rep === t) b.classList.add('repeat');
    }
    const canRep = (u) => UNITS[u] && !UNITS[u].hero && UNITS[u].max !== 1; // 2.5.1: Amirani and other one-of-a-kind units are never repeated
    const rt = bb.rep || (BUILDINGS[bb.type].trains.includes(S.lastTrain) && canRep(S.lastTrain) ? S.lastTrain : BUILDINGS[bb.type].trains.find(canRep) || BUILDINGS[bb.type].trains[0]);
    const rb = btn(`↻ ${KA.repeat}`, icon(rt), '', () => { send({ t: 'repeat', id: bb.id, type: bb.rep ? null : rt }); toast(bb.rep ? KA.repeatOff : KA.repeatOn.replace('{u}', KA.units[rt])); }, KA.repeatHelp);
    rb.classList.toggle('on', !!bb.rep);
  }
  if (own.length === 1 && own[0].k === 'b' && own[0].progress >= 100 && BUILDINGS[own[0].type].researches) {
    for (const t of BUILDINGS[own[0].type].researches) {
      if (S.tech.has(t) || S.researching.has(t)) continue;
      if (TECHS[t].req && !S.tech.has(TECHS[t].req)) { // 2.4: show the next step locked instead of hiding it, so players know it exists
        const [nm, ds] = KA.techs[t], rq = KA.techs[TECHS[t].req][0];
        const lb = btn(`🔒 ${nm}`, art(t), costStr(TECHS[t].cost), () => toast(KA.techFirst.replace('{n}', rq), 'warn'), ds, KA.techFirst.replace('{n}', rq)); lb.classList.add('tech', 'locked'); continue;
      }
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
  if (own.length === 1 && own[0].type === 'post' && own[0].progress >= 100 && !own[0].up && !own[0].upg) { const b = btn(KA.alarm.stoneUp, icon('tower'), costStr(RULES.stoneTowerCost), () => send({ t: 'rock', id: own[0].id }), KA.alarm.stoneDesc); b.classList.add('tech'); }
  if (own.length === 1 && own[0].type === 'bell' && own[0].progress >= 100) { const b = btn(S.al > 0 ? `${KA.alarm.stop} (${Math.ceil(S.al / 60)}')` : KA.alarm.ring, icon('bell'), '', () => send({ t: 'bell', id: own[0].id }), KA.alarm.desc); if (S.al > 0) b.classList.add('active'); }
  if (own.length === 1 && own[0].type === 'tower' && own[0].progress >= 100 && !own[0].up && !own[0].upg) { const b = btn(KA.techs.rock[0], art('rock'), costStr(RULES.rockCost), () => send({ t: 'rock', id: own[0].id }), KA.techs.rock[1]); b.classList.add('tech'); }
  if (own.length === 1 && own[0].k === 'b' && BUILDINGS[own[0].type].deco) btn(KA.moveDeco, icon(own[0].type), costStr(RULES.decoMove), () => { S.moveDeco = own[0].id; S.build = own[0].type; S.lineStart = null; toast(KA.moveDecoHint); }, KA.moveDecoHelp); // 2.2
  if (own.some(e => e.k === 'u')) btn(KA.stop, null, '', () => send({ t: 'stop', ids: own.map(e => e.id) }));
  if (own.some(e => e.owner !== S.me)) return; // a teammate's things: no delete
  const del = btn(KA.del, null, '', () => { for (const e of own) send({ t: 'del', id: e.id }); }); del.classList.add('danger'); delete del.dataset.hot; (del.querySelector('kbd') || del.appendChild(document.createElement('kbd'))).textContent = 'Del'; hot--;
}
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// icons rendered from the same drawing code as the game
const iconCache = new Map();
function icon(type) {
  if (iconCache.has(type)) return iconCache.get(type);
  if (type === 'moat') { const u = art('moat'); iconCache.set(type, u); return u; } // 2.3 (A3): a tile has no building sprite, so use its drawn icon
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
    const sc = { dragon: 1.15, amirani: 1.45, caravan: 2.1 }[type] || 3; // 2.4: big units drawn smaller so they fit
    g.translate(type === 'dragon' ? 46 : 48, type === 'dragon' ? 90 : 84); g.scale(sc, sc);
    R.drawUnit(g, { type, rx: 0, ry: 0, id: 1, face: 1 }, color, false);
  }
  VIEW.r = savedR;
  const url = c.toDataURL(); iconCache.set(type, url); return url;
}

// leaderboard / help / login
function closeOverlays() { const th = $('thdlg'); if (th) th.classList.add('hidden'); for (const id of ['matches', 'board', 'help', 'surrender', 'georgia', 'market', 'teamdlg', 'boxdlg', 'donate', 'admin', 'shop', 'menu', 'logdlg', 'keysdlg', 'ideas']) $(id).classList.add('hidden'); hideTip(); }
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
// ---------- coin shop (items, prices and sales come from the server: Admin → მაღაზია) ----------
const itemName = (id, it) => (it && it.name) || KA.shop.items[id] || KA.blds[id] || id;
const itemDesc = (id, it) => (it && it.desc) || t('shop.desc.' + id, { min: it && it.min || '', pct: it && it.pct || '' }).replace('shop.desc.' + id, '');
const SHOP_SECTIONS = [['skin', () => KA.shop.cat.skin], ['banner', () => KA.shop.cat.banner], ['color', () => KA.shop.cat.color], ['frame', () => KA.shop.cat.frame], ['pass', () => KA.shop.cat.pass],
  ['deco', () => KA.shop.cat2.deco], ['fx', () => KA.shop.cat2.fx], ['events', () => KA.shop.cat2.events], ['profile', () => KA.shop.cat2.profile]];
const SECTION_OF = { skin: 'skin', banner: 'banner', color: 'color', frame: 'frame', pass: 'pass', deco: 'deco', fx: 'fx', fireworks: 'fx', ev_own: 'events', ev_server: 'events', rename: 'profile', townname: 'profile', namecol: 'profile', mmflag: 'profile', stickers: 'profile', annmsg: 'profile', decoslots: 'profile' };
const NAME_COLORS = ['#e8c43a', '#e05a4a', '#4aa0e8', '#5ac86a', '#c070e0', '#f0f0f0', '#f09030', '#40d0c8'];
const STICKERS = ['🍇', '🍷', '⚔️', '🛡️', '🏰', '👑', '🐺', '🐎', '🔥', '🎉', '😂', '🙏'];
function renderShop(buying) {
  if ($('shop').classList.contains('hidden') || !S.shop) return;
  const me = S.shop, look = me.look || {}, vip = me.vip > 0, cat = me.cat || {};
  let h = `<div class="coinbar"><img src="${coinArt()}"><b>${me.coins || 0}</b> ${KA.coin.name}<span class="sp"></span><button id="coin-buy">${KA.coin.get}</button><button id="coin-donate" class="secondary">❤ ${KA.coin.donate}</button><button id="coin-ad" class="secondary" ${me.ads ? '' : 'disabled'}>${me.ads ? KA.coin.ad : KA.coin.adSoon}</button></div><p class="muted">${KA.shop.intro} ${KA.shop.noPay2win}</p>`;
  if (vip) h += `<p class="vip">${KA.shop.passLeft} ${fmtTime(me.vip)}</p>`;
  h += `<div class="shop-tabs">${SHOP_SECTIONS.map(([k, l]) => `<button data-sec="${k}" class="${(S.shopSec || 'skin') === k ? 'on' : ''}">${l()}</button>`).join('')}</div>`;
  const sec = S.shopSec || 'skin';
  const ids = Object.keys(cat).filter(id => SECTION_OF[cat[id].k] === sec);
  if (sec === 'banner' && vip) ids.push('ban_pass'); if (sec === 'frame' && vip) ids.push('fr_pass');
  if (sec === 'events' && me.serverEvLeft > 0) h += `<p class="muted">${t('shop.serverEvIn', { m: Math.ceil(me.serverEvLeft / 60000) })}</p>`;
  h += `<div class="shop-grid">` + ids.map(id => {
    const it = cat[id], pass = id === 'ban_pass' || id === 'fr_pass', k = it ? it.k : sec;
    const own = pass ? vip : (me.owned || []).includes(id), sold = it && it.stock === 0, lim = it && it.limit && (me.bought[id] || 0) >= it.limit;
    let act = '';
    if (['skin', 'banner', 'color', 'frame'].includes(k) && own) { const on = look[k] === id; act = `<button data-eq="${k}" data-item="${on ? '' : id}" class="${on ? 'on' : ''}">${on ? KA.shop.off : KA.shop.use}</button>`; }
    else if (k === 'fx' && own) { const on = (look.fx || []).includes(it.fx); act = `<button data-eq="fx" data-item="${id}" class="${on ? 'on' : ''}">${on ? KA.shop.off : KA.shop.use}</button>`; }
    else if (k === 'namecol' && own) act = `<div class="swatches">${NAME_COLORS.map((c, i) => `<i data-col="${i}" style="background:${c}" class="${me.nameCol === c ? 'on' : ''}"></i>`).join('')}<i data-col="" class="off" title="${KA.shop.namecolOff}">✕</i></div>`;
    else if (k === 'mmflag' && own) act = `<button data-eq="mmflag" class="${look.mm ? 'on' : ''}">${look.mm ? KA.shop.mmOn : KA.shop.mmOff}</button>`;
    else if (k === 'stickers' && own) act = `<span class="stk">${STICKERS.slice(0, 6).join('')}</span>`;
    else if (pass) act = `<span class="price">${KA.shop.passOnly}</span>`;
    else if (sold) act = `<button disabled>${KA.shop.soldOut}</button>`;
    else if (lim) act = `<button disabled>✓</button>`;
    else {
      const label = k === 'pass' && vip ? KA.shop.extend : k.startsWith('ev_') ? KA.shop.start : KA.shop.buy;
      act = `<button data-buy="${id}" ${(me.coins || 0) < it.coins ? 'class="poor"' : ''}>${label}</button>`;
      if (k === 'fireworks' && me.fw > 0) act += `<button id="fw-use" class="secondary">🎆 ${t('shop.fwUse', { n: me.fw })}</button>`;
      if (k === 'deco' && S.tokens && S.tokens[it.d]) act += `<span class="muted">✓ ${S.tokens[it.d]}</span>`;
    }
    const price = !it || pass ? '' : `<span class="price">${it.was ? `<s>${it.was}</s> ` : ''}<img src="${coinArt()}">${it.coins}</span>` + (it.saleUntil ? `<span class="sale">${t('shop.saleTill', { d: new Date(it.saleUntil).toLocaleDateString('ka-GE') })}</span>` : '') + (it.stock != null && it.stock > 0 ? `<span class="muted">${t('shop.left', { n: it.stock })}</span>` : '') + (it.limit ? `<span class="muted">${t('shop.limitN', { n: it.limit })}</span>` : '');
    const ds = itemDesc(id, it);
    return `<div class="shop-item ${['skin', 'banner', 'color', 'frame'].includes(k) && look[k] === id ? 'equipped' : ''}" title="${esc(ds)}"><img src="${shopArt(id)}"><b>${esc(itemName(id, it))}</b>${ds ? `<span class="sdesc">${esc(ds)}</span>` : ''}${price}${act}</div>`;
  }).join('') + '</div>';
  if (buying === 'packs') { // coin packs: pay on kisa.ge, the admin confirms
    h = `<h3>${KA.coin.packs}</h3><p class="muted">${KA.coin.rate}</p><div class="shop-grid">` + Object.entries(COIN_PACKS).map(([id, p]) => `<div class="shop-item"><img src="${coinArt(3)}"><b>${p.coins} ${KA.coin.name}</b><span>${p.gel} ₾</span><button data-pack="${id}">${KA.shop.buy}</button></div>`).join('') + `</div><button id="shop-back" class="secondary">${KA.shop.back}</button>`;
  } else if (buying && COIN_PACKS[buying]) {
    const d = COIN_PACKS[buying], code = `KOLKHETI ${S.name} ${buying}`;
    h = `<div class="pay"><h3>${d.coins} ${KA.coin.name} — ${d.gel} ₾</h3><p>${KA.shop.payHow} <b>${d.gel} ₾</b></p><div class="acc"><a class="btn-link primary" href="${esc(S.donateUrl || '#')}" target="_blank" rel="noopener">${KA.shop.payGo}</a></div><p>${KA.shop.payNote}</p><div class="acc"><code>${esc(code)}</code> <button id="shop-copy" class="secondary small-btn">${KA.shop.copy}</button></div><p>${KA.shop.payStep3}</p><p class="muted">${KA.shop.payWait}</p><div class="adm-row"><button id="shop-paid">${KA.shop.paid}</button><button id="shop-back" class="secondary">${KA.shop.back}</button></div></div>` + (me.req ? `<p class="muted">${KA.shop.pending}: ${KA.shop.items[me.req] || me.req}</p>` : '');
  } else if (me.req) h = `<p class="vip">${KA.shop.pending}: ${COIN_PACKS[me.req] ? COIN_PACKS[me.req].coins + ' ' + KA.coin.name : KA.shop.items[me.req] || me.req}</p>` + h;
  $('shop-body').innerHTML = h;
  const B = $('shop-body');
  B.querySelectorAll('[data-sec]').forEach(b => b.onclick = () => { S.shopSec = b.dataset.sec; sfx('click'); renderShop(); });
  B.querySelectorAll('[data-eq]').forEach(b => b.onclick = () => { sfx('click'); send({ t: 'equip', kind: b.dataset.eq, item: b.dataset.item || null }); });
  B.querySelectorAll('[data-col]').forEach(b => b.onclick = () => { sfx('click'); send({ t: 'equip', kind: 'namecol', item: b.dataset.col === '' ? null : b.dataset.col }); });
  B.querySelectorAll('[data-buy]').forEach(b => b.onclick = () => {
    const id = b.dataset.buy, it = cat[id];
    if ((me.coins || 0) < it.coins) { toast(KA.coin.need.replace('{n}', it.coins - (me.coins || 0)), 'warn'); renderShop('packs'); return; }
    let arg = '';
    if (it.k === 'rename') { arg = prompt(KA.shop.askName, S.name) || ''; if (!arg.trim()) return; }
    else if (it.k === 'townname') { arg = prompt(KA.shop.askTown, me.townName || '') || ''; if (!arg.trim()) return; }
    else if (it.k === 'annmsg') { arg = prompt(KA.shop.askAnn, '') || ''; if (!arg.trim()) return; }
    else if (!confirm(KA.coin.sure.replace('{i}', itemName(id, it)).replace('{n}', it.coins))) return;
    send({ t: 'buy', item: id, arg }); sfx('coins');
    if (it.k === 'annmsg') toast(KA.shop.annSent);
  });
  if ($('fw-use')) $('fw-use').onclick = () => { send({ t: 'fireworks' }); };
  B.querySelectorAll('[data-pack]').forEach(b => b.onclick = () => { sfx('click'); renderShop(b.dataset.pack); });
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
  const c = document.createElement('canvas'); c.width = c.height = 72; const g = c.getContext('2d'), d = (S.shop && S.shop.cat && S.shop.cat[id]) || SHOP[id] || {}, k = d.k || (id.startsWith('ban') ? 'banner' : 'frame');
  const EMO = { fx_glow: '✨', fx_smoke: '💨', fx_petals: '🌸', fx_snow: '❄️', fx_dance: '💃', fx_gold: '🌟', fireworks: '🎆', ev_festival: '🎉', ev_fair: '⚖️', ev_raid1: '🗡️', ev_raid2: '⚔️', ev_raid3: '🏴', ev_feast: '🍷', ev_show: '🐉', rename: '✏️', townname: '🏰', namecol: '🎨', mmflag: '🚩', stickers: '😀', annmsg: '📣', decoslots: '➕' };
  if ((k === 'deco' && d.d && BUILDINGS[d.d]) || (id.startsWith('d_') && BUILDINGS[id])) { const dt = d.d || id; g.translate(36, 58); g.scale(0.95, 0.95); g.translate(-iso(0.5, 0.5)[0], -iso(0.5, 0.5)[1]); const sv = VIEW.r; VIEW.r = 0; R._anch = null; R.drawBuilding(g, { type: dt, x: 0, y: 0, size: 1, progress: 100, id: 1 }, S.players.get(S.me)?.color || '#d33c3c', false); VIEW.r = sv; const u0 = c.toDataURL(); shopArtCache.set(id, u0); return u0; }
  if (!['skin', 'banner', 'color', 'frame', 'pass'].includes(k)) { g.font = '40px serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(EMO[id] || ({ fx: '✨', fireworks: '🎆', ev_own: '🎉', ev_server: '🍷' }[k]) || '🎁', 36, 38); const u0 = c.toDataURL(); shopArtCache.set(id, u0); return u0; }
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
function onShopNews(m) {
  if (m.e === 'feast') { sfx('bell'); showAnn(t('loot.feast', { by: m.by, pct: m.pct, min: m.min })); logEvent(t('loot.feast', { by: m.by, pct: m.pct, min: m.min })); }
  else if (m.e === 'show') { sfx('victory'); showAnn(t('loot.show', { by: m.by })); const [ax, ay] = screenToWorld(-120, innerHeight * 0.3), [bx2, by2] = screenToWorld(innerWidth + 120, innerHeight * 0.18); S.fx.push({ k: 'dragon', t: performance.now(), d: 9000, ax, ay, bx: bx2, by: by2 }); setTimeout(() => sfx('horn'), 800); }
  else if (m.e === 'ann') { sfx('chat'); showAnn(t('loot.ann', { by: m.by, text: m.text })); addChat('📣', '#e8c43a', `${m.by}: ${m.text}`, 0); }
}
function updatePuBar() { // active power-ups and own events, top-left under the resources
  const box = $('pu-bar'); if (!box) return;
  const el = Math.floor((performance.now() - (S.puAt || 0)) / 1000);
  box.innerHTML = (S.pu || []).map(([k, sec, pct]) => { const left = Math.max(0, sec - el); return `<span class="pu" title="${esc(k === 'alarm' ? KA.alarm.desc : t('loot.pu.' + k, { pct }))}">${{ gather: '⛏', build: '🔨', train: '🛡', combat: '⚔', fest: '🎉', fair: '⚖', feast: '🍷', shieldWait: '🛡', raid: '🗡', alarm: '🔔' }[k] || '⚡'} ${k === 'raid' ? pct : k === 'shieldWait' ? '…' : Math.ceil(left / 60) + "'"}</span>`; }).join('');
}
setInterval(() => { if (S.joined) updatePuBar(); }, 5000);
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
  if (S.adm.tab === 'server') send({ t: 'adm', a: 'mAdm' });
  if (S.adm.tab === 'shop') send({ t: 'adm', a: 'adGet' });
  if (S.adm.tab === 'shop') { send({ t: 'adm', a: 'reqs' }); send({ t: 'adm', a: 'shopList' }); }
  if (S.adm.tab === 'loot') send({ t: 'adm', a: 'lootList' });
  if (S.adm.tab === 'ideas') send({ t: 'adm', a: 'suggAll' });
  if (S.adm.tab === 'tr') send({ t: 'adm', a: 'trList' });
  if (S.adm.tab === 'snd') sndLoad();
});
function onAdmPlayers(m) {
  S.adm.list = m.list; S.adm.stat = m.stat;
  const st = m.stat;
  $('adm-stat').textContent = `v${st.version} · ${st.online} ${KA.adm.online} · ${st.tickMs} ms`;
  if (st.worlds) $('adm-stat').textContent += ' · ' + st.worlds.map(w => `${w.name}${w.name === st.here ? '★' : ''}: ${w.n}/${w.max} (${w.on} on)`).join(' · ');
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
  $('adm-ptable').querySelectorAll('tr[data-pid]').forEach(tr => tr.onclick = () => { S.adm.sel = +tr.dataset.pid; const p = S.adm.list.find(x => x.id === S.adm.sel); $('adm-selname').textContent = p ? p.name : '—'; admXpInfo(); renderAdmTable(); });
}
function admXpInfo() {
  const p = S.adm.list.find(x => x.id === S.adm.sel);
  $('adm-xpinfo').textContent = p ? t('adm.xpInfo', { l: p.lvl || 0, x: p.xp || 0, h: p.lh || 0, d: p.du || 0 }) : '';
}
function renderAdminSugg() {
  const only = $('adm-ideas-new').checked, l = (S.suggAll || []).filter(x => !only || x.st === 'new').sort((a, b) => (a.st === 'new' ? 0 : 1) - (b.st === 'new' ? 0 : 1) || b.at - a.at).slice(0, 150); // 2.4: new ones always on top
  $('adm-ideas').innerHTML = l.length ? l.map(x => `<div class="sg-row ${x.st}"><div class="sg-top"><b>${esc(x.name)}</b> <span class="sg-st ${x.st}">${x.kind === 'bug' ? '🐞 ' + KA.sugg.bug : '💡 ' + KA.sugg.idea} · ${KA.sugg.st[x.st]}</span> <span class="muted">👍 ${x.likes} · ${new Date(x.at).toLocaleDateString('ka-GE')}</span></div><div class="sg-text">${esc(x.text)}</div>
    <div class="adm-row"><button data-sg="${x.id}" data-st="planned">✓ ${KA.adm.approveIdea}</button><button data-sg="${x.id}" data-st="done" class="secondary">${KA.sugg.st.done}</button><button data-sg="${x.id}" data-st="rejected" class="danger-btn">${KA.adm.reject}</button><button data-sgdel="${x.id}" class="danger-btn">🗑 ${KA.adm.ideaDel}</button></div></div>`).join('') : `<p class="muted">${KA.sugg.empty}</p>`;
  $('adm-ideas').querySelectorAll('[data-sg]').forEach(b => b.onclick = () => send({ t: 'adm', a: 'suggSet', id: +b.dataset.sg, st: b.dataset.st }));
  $('adm-ideas').querySelectorAll('[data-sgdel]').forEach(b => b.onclick = () => send({ t: 'adm', a: 'suggDel', id: +b.dataset.sgdel }));
  const old = (S.suggAll || []).filter(x => x.st !== 'new'); // one button clears everything already handled
  if (old.length) { const b = document.createElement('button'); b.className = 'danger-btn'; b.textContent = t('adm.ideaDelOld', { n: old.length }); b.onclick = () => { if (confirm(t('adm.ideaDelOld', { n: old.length }) + '?')) send({ t: 'adm', a: 'suggDel', ids: old.map(x => x.id) }); }; $('adm-ideas').prepend(b); }
}
$('adm-ideas-new').onchange = renderAdminSugg; $('adm-ideas-refresh').onclick = () => send({ t: 'adm', a: 'suggAll' });
$('adm-search').oninput = renderAdmTable; $('adm-online').onchange = renderAdmTable; $('adm-refresh').onclick = () => send({ t: 'adm', a: 'players' });
const admPid = () => { if (!S.adm.sel) toast(KA.adm.pickPlayer, 'warn'); return S.adm.sel; };
const admSelName = () => (S.adm.list.find(x => x.id === S.adm.sel) || {}).name || '';
$('adm-goto').onclick = () => { const p = S.adm.list.find(x => x.id === admPid()); if (p && p.home) { closeOverlays(); centerOn(p.home[0] + 1.5, p.home[1] + 1.5); } else if (p) toast(KA.adm.noTown, 'warn'); };
$('adm-ann').onclick = () => { const t = $('adm-text').value.trim(); if (t) { send({ t: 'adm', a: 'ann', text: t }); $('adm-text').value = ''; } };
$('adm-give').onclick = () => { const pid = admPid(); if (!pid) return; send({ t: 'adm', a: 'give', pid, res: { f: +$('adm-f').value || 0, w: +$('adm-w').value || 0, g: +$('adm-g').value || 0, s: +$('adm-s').value || 0 } }); for (const k of 'fwgs') $('adm-' + k).value = ''; setTimeout(() => send({ t: 'adm', a: 'players' }), 300); };
// 2.3 (D12): XP / level / reward usages of the selected player (logged on the server)
$('adm-xpadd').textContent = KA.adm.xpAdd; $('adm-xpset').textContent = KA.adm.xpSet; $('adm-lvl').textContent = KA.adm.lvlSet; $('adm-rwreset').textContent = KA.adm.rwReset; $('adm-xplog').textContent = KA.adm.xpLog; $('adm-xpv').placeholder = KA.adm.xpPh;
const admXp = (op) => { const pid = admPid(), v = $('adm-xpv').value; if (!pid || v === '') return; if (op !== 'add' && !confirm(KA.adm.xpSure)) return; send({ t: 'adm', a: 'xp', pid, op, v: +v }); };
$('adm-xpadd').onclick = () => admXp('add'); $('adm-xpset').onclick = () => admXp('set'); $('adm-lvl').onclick = () => admXp('lvl');
$('adm-rwreset').onclick = () => { const pid = admPid(); if (pid && confirm(KA.adm.rwSure)) send({ t: 'adm', a: 'rwReset', pid }); };
$('adm-xplog').onclick = () => send({ t: 'adm', a: 'admLog' });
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

// ---------- Admin → მაღაზია: every coin item (built-in and own), paid announcements ----------
const SA_CAT = { skin: 'look', banner: 'look', color: 'look', frame: 'look', pass: 'pass', deco: 'deco', fx: 'fx', fireworks: 'fx', ev_own: 'events', ev_server: 'events', rename: 'profile', townname: 'profile', namecol: 'profile', mmflag: 'profile', stickers: 'profile', annmsg: 'profile', decoslots: 'profile' };
const SA_PARAMS = { deco: ['d'], fx: ['fx'], color: ['c'], fireworks: ['n'], ev_own: ['ev', 'str', 'min', 'pct'], ev_server: ['ev', 'min', 'pct'], pass: ['days'], decoslots: ['n'] };
function onShopAdm(m) {
  S.adm.shopItems = m.items;
  $('sa-evmin').value = m.serverEvMin;
  $('sa-ann').innerHTML = m.ann.length ? m.ann.map(a => `<div class="adm-row"><span style="flex:1"><b>${esc(a.name)}</b>: ${esc(a.text)}</span><button data-ann="${a.id}" data-ok="1">${KA.adm.sa.approve}</button><button data-ann="${a.id}" class="secondary">${KA.adm.sa.reject}</button></div>`).join('') : `<p class="muted">${KA.adm.sa.noAnn}</p>`;
  $('adm-item').innerHTML = Object.keys(COIN_PACKS).map(id => `<option value="${id}">${COIN_PACKS[id].coins} ${KA.coin.name} (${COIN_PACKS[id].gel} ₾)</option>`).join('') +
    Object.entries(m.items).filter(([, it]) => !['ev_own', 'ev_server', 'rename', 'townname', 'annmsg'].includes(it.k)).map(([id, it]) => `<option value="${id}">${esc(itemName(id, it))}</option>`).join('');
  renderShopAdm();
}
function renderShopAdm() {
  const items = S.adm.shopItems || {}, q = $('sa-search').value.trim().toLowerCase(), cat = $('sa-cat').value;
  $('sa-body').innerHTML = Object.entries(items).filter(([id, it]) => (!cat || SA_CAT[it.k] === cat) && (!q || id.includes(q) || itemName(id, it).toLowerCase().includes(q))).map(([id, it]) => {
    const until = it.sale && it.sale.until ? new Date(it.sale.until - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 16) : '';
    return `<tr data-id="${id}" class="${it.on ? '' : 'off'}"><td><label class="chk"><input type="checkbox" class="sa-on" ${it.on ? 'checked' : ''}></label> <b>${esc(itemName(id, it))}</b><div class="muted">${id} · ${KA.adm.sa.kinds[it.k] || it.k}${it.builtin ? '' : ' · ' + KA.adm.sa.own}</div></td>` +
      `<td><input type="number" class="sa-coins" min="0" value="${it.coins}" style="width:70px"></td>` +
      `<td><input type="number" class="sa-pct" min="0" max="90" value="${it.sale ? it.sale.pct : ''}" placeholder="%" style="width:55px"><input type="datetime-local" class="sa-until" value="${until}"></td>` +
      `<td><input type="number" class="sa-stock" min="0" value="${it.stock ?? ''}" placeholder="∞" style="width:60px"><input type="number" class="sa-limit" min="1" value="${it.limit ?? ''}" placeholder="∞" style="width:55px"></td>` +
      `<td><button class="sa-save">${KA.adm.sa.save}</button><button class="secondary sa-del">${KA.adm.sa.del}</button></td></tr>`;
  }).join('');
}
$('sa-cat').innerHTML = Object.entries(KA.adm.sa.cats).map(([k, n]) => `<option value="${k === 'all' ? '' : k}">${n}</option>`).join('');
$('sa-search').oninput = renderShopAdm; $('sa-cat').onchange = renderShopAdm;
$('sa-body').addEventListener('click', e => {
  const tr = e.target.closest('tr[data-id]'); if (!tr) return; const id = tr.dataset.id, v = (c) => tr.querySelector(c).value;
  if (e.target.closest('.sa-save')) send({ t: 'adm', a: 'shopSet', id, f: { coins: v('.sa-coins'), on: tr.querySelector('.sa-on').checked, stock: v('.sa-stock'), limit: v('.sa-limit'), sale: { pct: v('.sa-pct'), until: v('.sa-until') ? new Date(v('.sa-until')).getTime() : 0 } } });
  else if (e.target.closest('.sa-del')) { if (confirm(KA.adm.sa.delSure)) send({ t: 'adm', a: 'shopDel', id }); }
});
$('sa-ann').addEventListener('click', e => { const b = e.target.closest('[data-ann]'); if (b) send({ t: 'adm', a: 'annOk', id: +b.dataset.ann, ok: !!b.dataset.ok }); });
$('sa-evmin-save').onclick = () => send({ t: 'adm', a: 'serverEvMin', min: +$('sa-evmin').value });
$('sa-kind').innerHTML = Object.entries(KA.adm.sa.kinds).map(([k, n]) => `<option value="${k}">${n}</option>`).join('');
function saParams() {
  const k = $('sa-kind').value, P = SA_PARAMS[k] || [];
  $('sa-params').innerHTML = P.map(p => p === 'd' ? `<select data-p="d">${DECOS.map(d => `<option value="${d}">${KA.blds[d] || d}</option>`).join('')}</select>`
    : p === 'fx' ? `<select data-p="fx">${['glow', 'smoke', 'petals', 'snow', 'dance', 'gold'].map(f => `<option value="${f}">${KA.shop.items['fx_' + f]}</option>`).join('')}</select>`
    : p === 'ev' ? `<select data-p="ev">${(k === 'ev_own' ? ['festival', 'fair', 'raid'] : ['feast', 'show']).map(f => `<option value="${f}">${f}</option>`).join('')}</select>`
    : `<input data-p="${p}" placeholder="${KA.adm.sa.p[p]}" ${p === 'c' ? 'type="color"' : 'type="number" style="width:70px"'}>`).join('');
}
$('sa-kind').onchange = saParams; saParams();
$('sa-add').onclick = () => {
  const f = { k: $('sa-kind').value, name: $('sa-name').value.trim(), desc: $('sa-desc').value.trim(), coins: $('sa-price').value, on: true };
  $('sa-params').querySelectorAll('[data-p]').forEach(el => { if (el.value !== '') f[el.dataset.p] = el.value; });
  send({ t: 'adm', a: 'shopSet', id: $('sa-id').value.trim(), f });
};

// ---------- Admin → ყუთები: box types, odds, power-ups, sources, gifts, history ----------
const LA_KINDS = ['res', 'coins', 'cosmetic', 'deco', 'card', 'box', 'pu', 'villagers', 'soldiers'];
const LA_PU = ['gather', 'build', 'train', 'combat', 'instant', 'units', 'shield', 'scout'];
function onLootAdm(m) {
  S.adm.loot = m;
  const tn = (id) => (m.types[id] && m.types[id].name) || KA.loot.types[id] || id;
  $('la-types').innerHTML = Object.entries(m.types).map(([id, tp]) => `<div class="box-item tier-${tp.tier} ${tp.on ? '' : 'off'}"><img src="${boxArt(tp.look)}"><b>${esc(tn(id))}</b><span class="muted">${id} · ${KA.loot.tiers[tp.tier]} · ${tp.n}×${tp.pick ? ' ☝' : ''}${tp.dates ? ` · ${tp.dates.from}…${tp.dates.to}` : ''}</span><div><button data-le="${id}">${KA.adm.la.edit}</button><button class="secondary" data-lc="${id}">${KA.adm.la.copy}</button><button class="secondary" data-ld="${id}">✕</button></div></div>`).join('');
  const opts = Object.keys(m.types).map(id => `<option value="${id}">${esc(tn(id))}</option>`).join('');
  $('la-gift-type').innerHTML = opts;
  $('la-gift-to').innerHTML = Object.entries(KA.adm.la.to).map(([k, n]) => `<option value="${k}">${n}</option>`).join('');
  $('la-pu').innerHTML = LA_PU.map(k => { const c = m.pu[k]; const has = (f) => f in c; return `<tr data-pu="${k}"><td>${t('loot.pu.' + k, { pct: c.pct || '' })}</td><td>${has('pct') ? `<input type="number" data-f="pct" value="${c.pct}" style="width:60px">` : ''}</td><td>${has('min') ? `<input type="number" data-f="min" value="${c.min}" style="width:60px">` : k === 'units' ? `👨‍🌾<input type="number" data-f="villagers" value="${c.villagers}" style="width:45px"> ⚔<input type="number" data-f="soldiers" value="${c.soldiers}" style="width:45px">` : k === 'instant' ? `<input type="number" data-f="n" value="${c.n}" style="width:45px">` : ''}</td><td>${has('cd') ? `<input type="number" data-f="cd" value="${c.cd}" style="width:60px">` : ''}</td><td>${has('stack') ? `<input type="checkbox" data-f="stack" ${c.stack ? 'checked' : ''}>` : ''}</td><td><button class="la-pu-save">✓</button></td></tr>`; }).join('');
  const st = m.settings, L = KA.adm.la.set;
  $('la-settings').innerHTML = `<div class="adm-row">${['inventory', 'pityN', 'dupeCoins', 'streakDays'].map(k => `<label>${L[k]} <input type="number" data-s="${k}" value="${st[k]}" style="width:60px"></label>`).join('')}</div>` +
    `<div class="adm-row"><label>${L.pityTier} <select data-s="pityTier">${['c', 'r', 'e', 'l'].map(x => `<option value="${x}" ${st.pityTier === x ? 'selected' : ''}>${KA.loot.tiers[x]}</option>`).join('')}</select></label><label>${L.dupe} <select data-s="dupe"><option value="coins" ${st.dupe === 'coins' ? 'selected' : ''}>${KA.coin.name}</option></select></label><label>${L.streakBox} <select data-s="streakBox">${opts}</select></label></div>` +
    `<p class="muted">${KA.adm.la.srcTitle}</p><div class="adm-row">${Object.keys(st.sources).map(k => `<label>${KA.loot.src[k]} <select data-src="${k}">${opts}</select></label>`).join('')}</div><button id="la-set-save">${KA.adm.la.save}</button>`;
  $('la-settings').querySelector('[data-s="streakBox"]').value = st.streakBox;
  $('la-settings').querySelectorAll('[data-src]').forEach(el => el.value = st.sources[el.dataset.src]);
  $('la-set-save').onclick = () => { const f = { sources: {} }; $('la-settings').querySelectorAll('[data-s]').forEach(el => f[el.dataset.s] = el.value); $('la-settings').querySelectorAll('[data-src]').forEach(el => f.sources[el.dataset.src] = el.value); send({ t: 'adm', a: 'lootSettings', f }); };
  $('la-log').innerHTML = m.log.slice().reverse().map(([at, who, what, type, extra]) => `<div><span class="muted">${new Date(at).toLocaleString('ka-GE')}</span> <b>${esc(who)}</b> ${KA.adm.la.logw[what] || what} <i>${esc(tn(type) || type)}</i> ${esc(String(extra || ''))}</div>`).join('');
  if (S.adm.laEdit && m.types[S.adm.laEdit]) laEditor(S.adm.laEdit, false);
}
function laParam(k, r) {
  const m = S.adm.loot;
  if (k === 'res') return `<select data-r="r">${['all', 'f', 'w', 'g', 's'].map(x => `<option value="${x}" ${r.r === x ? 'selected' : ''}>${KA.loot.res[x]}</option>`).join('')}</select>`;
  if (k === 'pu') return `<select data-r="pu">${LA_PU.map(x => `<option value="${x}" ${r.pu === x ? 'selected' : ''}>${t('loot.pu.' + x, { pct: '' })}</option>`).join('')}</select>`;
  if (k === 'box') return `<select data-r="box">${Object.keys(m.types).map(x => `<option value="${x}" ${r.box === x ? 'selected' : ''}>${esc((m.types[x].name) || KA.loot.types[x] || x)}</option>`).join('')}</select>`;
  if (k === 'deco') return `<select data-r="d"><option value="">${KA.adm.la.any}</option>${DECOS.map(x => `<option value="${x}" ${r.d === x ? 'selected' : ''}>${KA.blds[x] || x}</option>`).join('')}</select>`;
  if (k === 'cosmetic') return `<select data-r="item"><option value="">${KA.adm.la.any}</option>${m.shop.filter(x => /^(skin|ban|col|fr|fx)_/.test(x)).map(x => `<option value="${x}" ${r.item === x ? 'selected' : ''}>${esc(itemName(x, (S.adm.shopItems || {})[x]))}</option>`).join('')}</select>`;
  return '';
}
const laAmount = (k) => ['res', 'coins', 'villagers', 'soldiers'].includes(k);
function laEditor(id, fresh = true) {
  const m = S.adm.loot, tp = m.types[id] || { look: 'wood', tier: 'c', n: 1, pick: false, on: true, rewards: [] }, A = KA.adm.la;
  S.adm.laEdit = id; if (fresh || !S.adm.laRows) S.adm.laRows = JSON.parse(JSON.stringify(tp.rewards || []));
  const rows = S.adm.laRows, sum = Math.round(rows.reduce((a, r) => a + (+r.w || 0), 0) * 100) / 100;
  $('la-edit').innerHTML = `<div class="la-ed"><h3>${esc(tp.name || KA.loot.types[id] || id)} <span class="muted">(${id})</span></h3>
    <div class="adm-row"><input id="le-name" placeholder="${A.name}" value="${esc(tp.name || '')}"><input id="le-desc" placeholder="${A.desc}" value="${esc(tp.desc || '')}"></div>
    <div class="adm-row"><label>${A.look} <select id="le-look">${['wood', 'iron', 'silver', 'gold', 'royal'].map(x => `<option value="${x}" ${tp.look === x ? 'selected' : ''}>${KA.loot.looks[x]}</option>`).join('')}</select></label>
    <label>${A.tier} <select id="le-tier">${['c', 'r', 'e', 'l'].map(x => `<option value="${x}" ${tp.tier === x ? 'selected' : ''}>${KA.loot.tiers[x]}</option>`).join('')}</select></label>
    <label>${A.n} <input id="le-n" type="number" min="1" max="6" value="${tp.n}" style="width:50px"></label>
    <label class="chk"><input id="le-pick" type="checkbox" ${tp.pick ? 'checked' : ''}> ${A.pick}</label><label class="chk"><input id="le-on" type="checkbox" ${tp.on ? 'checked' : ''}> ${A.on}</label>
    <label>${A.dates} <input id="le-from" placeholder="12-25" value="${tp.dates ? tp.dates.from : ''}" style="width:60px">–<input id="le-to" placeholder="01-07" value="${tp.dates ? tp.dates.to : ''}" style="width:60px"></label></div>
    <table class="adm-table la-rows"><thead><tr><th>${A.kind}</th><th>${A.param}</th><th>${A.min}</th><th>${A.max}</th><th>${A.tier}</th><th>${A.w}</th><th class="la-sim"></th><th></th></tr></thead><tbody>${rows.map((r, i) => `<tr data-i="${i}">
      <td><select data-r="k">${LA_KINDS.map(k => `<option value="${k}" ${r.k === k ? 'selected' : ''}>${KA.loot.kinds[k]}</option>`).join('')}</select></td><td>${laParam(r.k, r)}</td>
      <td>${laAmount(r.k) ? `<input type="number" data-r="min" value="${r.min ?? ''}" style="width:60px">` : ''}</td><td>${laAmount(r.k) ? `<input type="number" data-r="max" value="${r.max ?? ''}" style="width:60px">` : ''}</td>
      <td><select data-r="tier">${['c', 'r', 'e', 'l'].map(x => `<option value="${x}" ${r.tier === x ? 'selected' : ''}>${KA.loot.tiers[x]}</option>`).join('')}</select></td>
      <td><input type="number" data-r="w" step="0.1" min="0" max="100" value="${r.w}" style="width:65px"></td><td class="la-sim" data-sim="${i}"></td><td><button class="secondary la-rm">✕</button></td></tr>`).join('')}</tbody></table>
    <div class="adm-row"><button id="le-add" class="secondary">${A.add}</button><b id="le-sum" class="${Math.abs(sum - 100) > 0.5 ? 'bad' : ''}">${t('adm.la.total', { n: sum })}</b><button id="le-norm" class="secondary">${A.norm}</button><button id="le-sim" class="secondary">${A.sim}</button></div>
    <div class="adm-row"><button id="le-save">${A.save}</button><button id="le-close" class="secondary">${A.close}</button></div></div>`;
  const tb = $('la-edit').querySelector('tbody');
  tb.addEventListener('change', e => { const tr = e.target.closest('tr[data-i]'), el = e.target.closest('[data-r]'); if (!tr || !el) return; const r = rows[+tr.dataset.i]; r[el.dataset.r] = el.type === 'number' ? (el.value === '' ? null : +el.value) : el.value; if (el.dataset.r === 'k') laEditor(id, false); else { const s2 = Math.round(rows.reduce((a, x) => a + (+x.w || 0), 0) * 100) / 100; $('le-sum').textContent = t('adm.la.total', { n: s2 }); $('le-sum').className = Math.abs(s2 - 100) > 0.5 ? 'bad' : ''; } });
  tb.addEventListener('click', e => { const tr = e.target.closest('tr[data-i]'); if (tr && e.target.closest('.la-rm')) { rows.splice(+tr.dataset.i, 1); laEditor(id, false); } });
  $('le-add').onclick = () => { rows.push({ k: 'res', r: 'all', min: 100, max: 200, tier: 'c', w: 0 }); laEditor(id, false); };
  $('le-norm').onclick = () => { const s2 = rows.reduce((a, r) => a + (+r.w || 0), 0); if (!s2) return; let acc = 0; rows.forEach((r, i) => { r.w = i === rows.length - 1 ? Math.round((100 - acc) * 100) / 100 : Math.round(r.w / s2 * 10000) / 100; acc += r.w; }); laEditor(id, false); };
  $('le-sim').onclick = () => send({ t: 'adm', a: 'lootSim', id, n: 1000 });
  $('le-close').onclick = () => { S.adm.laEdit = null; $('la-edit').innerHTML = ''; };
  $('le-save').onclick = () => {
    const f = { name: $('le-name').value.trim(), desc: $('le-desc').value.trim(), look: $('le-look').value, tier: $('le-tier').value, n: +$('le-n').value, pick: $('le-pick').checked, on: $('le-on').checked, rewards: rows };
    f.dates = $('le-from').value && $('le-to').value ? { from: $('le-from').value.trim(), to: $('le-to').value.trim() } : null;
    send({ t: 'adm', a: 'lootSet', id, f }); S.adm.laRows = null;
  };
}
function onLootSim(m) {
  if (S.adm.laEdit !== m.id) return;
  $('la-edit').querySelectorAll('th.la-sim').forEach(th => th.textContent = t('adm.la.simRes', { n: m.n }));
  $('la-edit').querySelectorAll('[data-sim]').forEach(td => td.textContent = (m.pct[+td.dataset.sim] ?? 0) + '%');
}
$('la-types').addEventListener('click', e => {
  const ed = e.target.closest('[data-le]'), cp = e.target.closest('[data-lc]'), dl = e.target.closest('[data-ld]');
  if (ed) laEditor(ed.dataset.le);
  if (cp) { const nid = prompt(KA.adm.la.newId, cp.dataset.lc + '_2'); if (!nid) return; const name = prompt(KA.adm.la.copyName, '') || nid; send({ t: 'adm', a: 'lootCopy', from: cp.dataset.lc, id: nid, name }); }
  if (dl && confirm(KA.adm.la.delSure)) send({ t: 'adm', a: 'lootDel', id: dl.dataset.ld });
});
$('la-new').onclick = () => { const id = prompt(KA.adm.la.newId, ''); if (!id) return; S.adm.laRows = [{ k: 'res', r: 'all', min: 100, max: 200, tier: 'c', w: 100 }]; S.adm.loot.types[id] = S.adm.loot.types[id] || { look: 'wood', tier: 'c', n: 1, pick: false, on: true, rewards: S.adm.laRows }; laEditor(id, false); };
$('la-pu').addEventListener('click', e => { const tr = e.target.closest('tr[data-pu]'); if (!tr || !e.target.closest('.la-pu-save')) return; const f = {}; tr.querySelectorAll('[data-f]').forEach(el => f[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value); send({ t: 'adm', a: 'lootPu', k: tr.dataset.pu, f }); });
$('la-gift-go').onclick = () => { const to = $('la-gift-to').value; if ((to === 'player' || to === 'team') && !admPid()) return; send({ t: 'adm', a: 'lootGift', type: $('la-gift-type').value, to, pid: admPid() || 0 }); };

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
$('respawn').onclick = () => { if (S.match) { $('defeat').classList.add('hidden'); return; } send({ t: 'respawn' }); };
$('defeat-ad') && ($('defeat-ad').onclick = () => rewardAd('resp'));
$('btn-surrender').onclick = () => { initAudio(); sfx('click'); $('surrender').classList.remove('hidden'); };
$('surrender-no').onclick = () => { $('surrender').classList.add('hidden'); sfx('ack'); };
$('surrender-yes').onclick = () => { $('surrender').classList.add('hidden'); send({ t: 'surrender' }); sfx('surrender'); voice('surrender'); S.sel.clear(); };
$('help-list').innerHTML = (TOUCH ? KA.helpTouch : KA.help).map(([k, v]) => `<tr><td><kbd>${k}</kbd></td><td>${v}</td></tr>`).join('');

function showForm() { $('continue-box').classList.add('hidden'); $('form-box').classList.remove('hidden'); $('gbtn').classList.remove('hidden'); }
function loginTexts() {
  $('title').textContent = KA.title; $('subtitle').textContent = KA.subtitle;
  $('name').placeholder = KA.g.namePh; $('play').textContent = KA.g.start; $('name-l').textContent = KA.g.pickName; $('g-note').textContent = KA.g.signIn; $('privacy-link').textContent = KA.g.privacy;
  $('tips').textContent = KA.tips;
  $('hero-badge').textContent = KA.home.badge; $('hero-h').innerHTML = KA.home.h; $('hero-p').textContent = KA.home.p;
  $('hero-feat').innerHTML = KA.home.feat.map(([i, h, d]) => `<li><span>${i}</span><div><b>${h}</b><small>${d}</small></div></li>`).join('');
  $('hero-stats').innerHTML = `<div><b id="hs-online">${window.__online ?? '–'}</b><small>${KA.home.stat.online}</small></div><div><b>0 ₾</b><small>${KA.home.stat.free}</small></div><div><b>⚡</b><small>${KA.home.stat.nodl}</small></div>`;
  $('other').textContent = KA.g.other; if (S.token && S.name) $('continue').textContent = `${KA.continueAs} ${S.name}`;
}
function initLogin() {
  loginTexts();
  $('login-status').textContent = KA.connecting; $('play').disabled = true;
  if (S.token && S.name) {
    $('continue-box').classList.remove('hidden'); $('form-box').classList.add('hidden');
    $('continue').textContent = `${KA.continueAs} ${S.name}`; $('continue').disabled = true;
    $('other').textContent = KA.g.other;
  }
  $('continue').onclick = () => { initAudio(); send({ t: 'join', token: S.token, region: $('region').value }); };
  $('other').onclick = () => { S.token = ''; localStorage.removeItem('kolkheti_token'); showForm(); };
  const go = () => { // a new Google account: the chosen in-game name
    initAudio();
    if (!S.gcred) return;
    send({ t: 'join', g: S.gcred, name: $('name').value.trim(), region: $('region').value });
  };
  $('play').onclick = go;
  $('name').onkeydown = e => { if (e.key === 'Enter') go(); };
  fetch('/halloffame.json').then(r => r.json()).then(h => {
    const w = h[0];
    $('hof').innerHTML = `<h3>${ico('trophy')} ${KA.hof}</h3>` + (w && w.ranking.length ? '<ol>' + w.ranking.slice(0, 5).map(r => `<li><i style="background:${r.color}"></i>${esc(r.name)} <small>${r.glory} ${KA.glory}</small></li>`).join('') + '</ol>' : `<p>${KA.noHof}</p>`);
  }).catch(() => { });
  fetch('/status').then(r => r.json()).then(st => { $('server-info').innerHTML = `${KA.onlineNow}: <b>${st.online}</b> · v${st.version || ''}`; window.__online = st.online; const hs = $('hs-online'); if (hs) hs.textContent = st.online; S.gid = st.gid; S.adc = st.ad; googleButton(); loadAds(); }).catch(() => { });
  // background: full map of Georgia with the playable region
  const lm = $('login-map');
  const paintLogin = (data) => {
    lm.width = lm.clientWidth * dpr(); lm.height = lm.clientHeight * dpr();
    const tiles = data ? Uint8Array.from(atob(data.map), c => c.charCodeAt(0)) : null;
    loginMap = drawGeorgia(lm, { tiles, W: data && data.W, H: data && data.H, capital: true, regions: (data && data.regions) || [], pick: $('region').value });
    if (data && data.regions && $('region').options.length <= 1) {
      $('region').innerHTML = `<option value="">${KA.regionAny}</option>` + (nameGeo([], data.regions), data.regions).filter(r => r.id !== 'tbilisi').map(r => `<option value="${r.id}">${r.name}</option>`).join('');
      const saved = localStorage.getItem('kolkheti_region'); if (saved) $('region').value = saved;
    }
  };
  let mapData = null;
  fetch('/map.json').then(r => r.json()).then(d => { nameGeo(d.cities, d.regions); mapData = d; S.mapData = d; paintLogin(d); }).catch(() => paintLogin(null));
  addEventListener('resize', () => { if (!S.joined) paintLogin(mapData); });
  $('region').onchange = () => { localStorage.setItem('kolkheti_region', $('region').value); paintLogin(mapData); };
  $('login-map').addEventListener('click', (ev) => { // tap a region on the map to choose it
    if (!loginMap || !loginMap.nearestRegion) return;
    const c = $('login-map'), r = c.getBoundingClientRect(), id = loginMap.nearestRegion((ev.clientX - r.left) * c.width / r.width, (ev.clientY - r.top) * c.height / r.height);
    if (id && id !== 'tbilisi') { $('region').value = id; localStorage.setItem('kolkheti_region', id); paintLogin(mapData); }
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
  if (S.cap && !S.match) { const c = circ(9); for (let i = 0; i < c.length; i += 2) { const tx = S.cap[0] + c[i], ty = S.cap[1] + c[i + 1]; if (tx >= 0 && ty >= 0 && tx < W && ty < H) ex[ty * W + tx] = 1; } } // Tbilisi is known to everyone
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
  if (fogCv && !S.seeAll) { g.save(); g.transform(...fogTransform()); g.imageSmoothingEnabled = true; g.drawImage(fogCv, 0, 0); g.restore(); }
  if (S.match && S.mt && S.mt.hill) { // king of the hill: the ring on the ground
    const [hx, hy, hr] = S.mt.hill, col = S.mt.holder === S.mt.me ? '80,220,90' : S.mt.holder && S.mt.holder !== 'contested' ? '230,70,60' : '255,215,90';
    g.lineWidth = 3 / S.cam.z; g.strokeStyle = `rgba(${col},${0.55 + 0.3 * Math.sin(performance.now() / 300)})`; g.fillStyle = `rgba(${col},0.10)`; g.beginPath();
    for (let k = 0; k <= 48; k++) { const a = k / 48 * Math.PI * 2, [px, py] = iso(hx + Math.cos(a) * hr, hy + Math.sin(a) * hr); k ? g.lineTo(px, py) : g.moveTo(px, py); }
    g.fill(); g.stroke();
  }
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
let MB = [0, 0]; // minimap origin tile (a region-only match shows just its region)
const mmPt = (x, y) => [MK * ((x - MB[0]) - (y - MB[1])) + MOX, MK * ((x - MB[0]) + (y - MB[1])) / 2 + MOY];
function mmToTile(px, py) { const u = (px - MOX) / MK, v = 2 * (py - MOY) / MK; return [(u + v) / 2 + MB[0], (v - u) / 2 + MB[1]]; }
function drawMinimap() {
  if (!mmBase) return;
  const w = mmCv.width, h = mmCv.height;
  const B = S.bounds || [0, 0, S.W, S.H], bw = B[2] - B[0], bh = B[3] - B[1]; MB = [B[0], B[1]];
  MK = Math.min(w / (bw + bh), h / ((bw + bh) / 2)); MOX = (w - MK * (bw + bh)) / 2 + MK * bh; MOY = (h - MK * (bw + bh) / 2) / 2;
  mmG.setTransform(1, 0, 0, 1, 0, 0); mmG.fillStyle = '#0d1a26'; mmG.fillRect(0, 0, w, h);
  mmG.imageSmoothingEnabled = false;
  mmG.setTransform(MK, MK / 2, -MK, MK / 2, MOX, MOY);
  mmG.translate(-MB[0], -MB[1]); mmG.drawImage(mmBase, 0, 0);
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
  { const seen = new Set(), b = S.mm.b || []; // own flags on the minimap (shop item)
    for (let i = 0; i < b.length; i += 3) { const o = S.players.get(b[i + 2]); if (!o || !o.look || !o.look.mm || seen.has(o.id)) continue; seen.add(o.id); const [x, y] = mmPt(b[i], b[i + 1]); mmG.strokeStyle = '#000'; mmG.lineWidth = 1; mmG.beginPath(); mmG.moveTo(x, y); mmG.lineTo(x, y - 9); mmG.stroke(); mmG.fillStyle = o.color; mmG.fillRect(x, y - 9, 7, 5); mmG.strokeRect(x, y - 9, 7, 5); } }
  if (S.invSpots) for (const [sx, sy] of S.invSpots) { const [x, y] = mmPt(sx, sy); mmG.fillStyle = '#ff3030'; mmG.strokeStyle = '#000'; mmG.lineWidth = 1; mmG.beginPath(); mmG.moveTo(x, y - 5); mmG.lineTo(x + 4, y + 3); mmG.lineTo(x - 4, y + 3); mmG.closePath(); mmG.fill(); mmG.stroke(); }
  if (!S.match && S.cap) { const [x, y] = mmPt(S.cap[0], S.cap[1]), hp = S.cap[2] ? S.players.get(S.cap[2]) : null; mmG.fillStyle = hp ? hp.color : '#c9a227'; mmG.strokeStyle = '#ffe08a'; mmG.lineWidth = 1.5; mmG.beginPath(); mmG.moveTo(x - 6, y + 3); mmG.lineTo(x - 6, y - 3); mmG.lineTo(x - 3, y); mmG.lineTo(x, y - 5); mmG.lineTo(x + 3, y); mmG.lineTo(x + 6, y - 3); mmG.lineTo(x + 6, y + 3); mmG.closePath(); mmG.fill(); mmG.stroke(); }
  if (S.match && S.mt && S.mt.hill) { const [x, y] = mmPt(S.mt.hill[0], S.mt.hill[1]); mmG.strokeStyle = '#ffd84a'; mmG.lineWidth = 2; mmG.beginPath(); mmG.arc(x, y, 5, 0, Math.PI * 2); mmG.stroke(); mmG.fillStyle = '#ffd84a'; mmG.fillRect(x - 1, y - 1, 2, 2); }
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
  if (!far) { // 2.3: animated moat water
    const mx0 = Math.max(0, Math.floor(tx0)), my0 = Math.max(0, Math.floor(ty0)), mx1 = Math.min(S.W - 1, Math.ceil(tx1)), my1 = Math.min(S.H - 1, Math.ceil(ty1));
    for (let y = my0; y <= my1; y++) for (let x = mx0; x <= mx1; x++) if (S.tiles[y * S.W + x] === T.MOAT && (!S.explored || S.explored[y * S.W + x])) R.drawMoatAnim(g, x, y);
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
      objs.push({ e, depth: UNITS[e.type] && UNITS[e.type].fly ? 1e7 : depthOf(e.rx, e.ry) }); // 2.5.1: the dragon flies above everything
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
    else if (o.e.k === 'u') { const hop = o.e.danceUntil > now ? Math.abs(Math.sin(now / 110 + o.e.id)) * 7 : 0; if (hop) g.translate(0, -hop); R.drawUnitFast(g, o.e, colorOf(o.e.owner), S.sel.has(o.e.id)); if (hop) g.translate(0, hop); }
    else R.drawBuildingFast(g, o.e, colorOf(o.e.owner), S.sel.has(o.e.id), (S.players.get(o.e.owner) || {}).look);
  }
  // hp bars
  drawFog(g);
  for (const e of S.ents.values()) { // shop effects over town halls: glow, coloured smoke, petals, snow; the town's name
    if (e.k !== 'b' || e.type !== 'tc' || e.progress < 100) continue;
    const o = S.players.get(e.owner); if (!o || !o.look) continue;
    const L = o.look, [bx, by] = iso(e.x + 1.5, e.y + 1.5), tt = now / 1000;
    if (L.fx.has('glow')) { const gr = g.createRadialGradient(bx, by - 50, 10, bx, by - 50, 95); gr.addColorStop(0, `rgba(255,220,120,${0.32 + Math.sin(tt * 2) * 0.08})`); gr.addColorStop(1, 'rgba(255,220,120,0)'); g.fillStyle = gr; g.beginPath(); g.ellipse(bx, by - 50, 95, 70, 0, 0, 7); g.fill(); }
    if (L.fx.has('smoke')) for (let k = 0; k < 5; k++) { const ph = (tt * 0.25 + k / 5) % 1; g.fillStyle = o.color; g.globalAlpha = 0.45 * (1 - ph); g.beginPath(); g.arc(bx + 14 + Math.sin(tt + k) * 6 + ph * 10, by - 100 - ph * 70, 5 + ph * 12, 0, 7); g.fill(); } g.globalAlpha = 1;
    if (L.fx.has('petals') || L.fx.has('snow')) { const sn = L.fx.has('snow') && !L.fx.has('petals'); for (let k = 0; k < 26; k++) { const ph = (tt * 0.12 + hash(k, e.id) ) % 1, px = bx + (hash(e.id, k) - 0.5) * 220 + Math.sin(tt * 1.5 + k) * 8, py = by - 160 + ph * 190; g.fillStyle = sn ? 'rgba(255,255,255,0.85)' : k % 2 ? 'rgba(240,120,150,0.85)' : 'rgba(255,170,190,0.85)'; g.beginPath(); sn ? g.arc(px, py, 1.8, 0, 7) : g.ellipse(px, py, 2.6, 1.4, tt * 2 + k, 0, 7); g.fill(); } }
    if (L.town) { g.font = '700 13px "Noto Serif Georgian", serif'; g.textAlign = 'center'; const w = g.measureText(L.town).width + 14; g.fillStyle = 'rgba(30,20,10,0.7)'; g.fillRect(bx - w / 2, by + 8, w, 18); g.fillStyle = L.nc || '#ffe9b0'; g.fillText(L.town, bx, by + 22); }
  }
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
  S.fx = S.fx.filter(f => now - f.t < f.d || f.t > now);
  for (const f of S.fx) {
    const p = (now - f.t) / f.d;
    if (p < 0) continue;
    if (f.k === 'breath') { // 2.3: a stream of fire from the dragon's mouth to the ground, then flames there
      const [ax, ay] = iso(f.x, f.y), [bx, by] = iso(f.x2, f.y2), hy = ay - 44;
      g.save(); g.globalCompositeOperation = 'lighter';
      for (let k = 0; k < 14; k++) { const q = Math.min(1, p * 1.6) * (k / 13), jx = Math.sin(now / 40 + k) * 4 * q; const px = ax + (bx - ax) * q + jx, py = hy + (by - hy) * q; const r = 3 + q * 9; g.fillStyle = `rgba(255,${Math.round(200 - q * 120)},40,${0.55 * (1 - p)})`; g.beginPath(); g.arc(px, py, r, 0, 7); g.fill(); }
      g.restore(); continue;
    }
    if (f.k === 'firework') { // rocket up, then a burst of sparks
      const [sx, sy] = iso(f.x, f.y), top = sy - 150 - (f.x * 7 % 40);
      if (p < 0.3) { const q = p / 0.3; g.fillStyle = '#fff3c0'; g.fillRect(sx - 1, sy - 20 - (sy - 20 - top) * q, 2, 6); }
      else { const q = (p - 0.3) / 0.7; for (let k = 0; k < 18; k++) { const a = k / 18 * 6.283, r = 10 + q * 48; g.fillStyle = f.c; g.globalAlpha = 1 - q; g.beginPath(); g.arc(sx + Math.cos(a) * r, top + Math.sin(a) * r + q * q * 30, 2.2, 0, 7); g.fill(); } g.globalAlpha = 1; }
      continue;
    }
    if (f.k === 'dragon') { // the show: a dragon flies across the sky, breathing fire
      const x = f.ax + (f.bx - f.ax) * p, y = f.ay + (f.by - f.ay) * p + Math.sin(p * 12) * 14, fl = Math.sin(now / 120) * 18, sc = 1.6;
      g.save(); g.translate(x, y); g.scale(sc, sc);
      g.fillStyle = '#2f7a3a'; g.beginPath(); g.ellipse(0, 0, 30, 10, 0, 0, 7); g.fill();                                   // body
      g.beginPath(); g.moveTo(-28, 0); g.quadraticCurveTo(-55, 8, -70, -4); g.lineTo(-60, 2); g.quadraticCurveTo(-45, 6, -28, 4); g.fill(); // tail
      g.beginPath(); g.moveTo(26, -4); g.quadraticCurveTo(40, -14, 50, -10); g.lineTo(54, -4); g.lineTo(42, -2); g.closePath(); g.fill(); // head
      g.fillStyle = '#4fa858'; g.beginPath(); g.moveTo(-6, -4); g.lineTo(-30, -34 - fl); g.lineTo(4, -12); g.closePath(); g.fill(); g.beginPath(); g.moveTo(6, -4); g.lineTo(-8, -40 - fl); g.lineTo(18, -10); g.closePath(); g.fill(); // wings
      g.fillStyle = '#ffd040'; g.beginPath(); g.arc(46, -10, 1.6, 0, 7); g.fill();
      if (Math.sin(now / 400) > 0.3) { for (let k = 0; k < 8; k++) { g.fillStyle = k % 2 ? 'rgba(255,200,60,0.8)' : 'rgba(255,90,30,0.75)'; g.beginPath(); g.arc(58 + k * 6, -4 + Math.sin(k + now / 60) * 3, 3 + k * 0.8, 0, 7); g.fill(); } }
      g.restore(); continue;
    }
    if (f.k === 'gold') { const [sx, sy] = iso(f.x, f.y); for (let k = 0; k < 14; k++) { const a = k * 2.4, r = 8 + p * 40; g.fillStyle = `rgba(255,${200 + (k % 3) * 20},80,${1 - p})`; g.fillRect(sx + Math.cos(a) * r, sy - 20 - p * 40 + Math.sin(a) * r * 0.5, 3, 3); } continue; }
    if (f.k === 'bolt') {
      const [sx, sy] = iso(f.x, f.y); g.strokeStyle = `rgba(255,255,220,${1 - p})`; g.lineWidth = 4; g.beginPath(); g.moveTo(sx + 30, sy - 420);
      for (let k = 1; k <= 8; k++) g.lineTo(sx + (k === 8 ? 0 : Math.sin(k * 7.3 + f.t) * 22), sy - 420 + k * 52.5); g.stroke();
      g.strokeStyle = `rgba(160,200,255,${0.6 * (1 - p)})`; g.lineWidth = 10; g.stroke();
      continue;
    }
    if (f.k === 'rock') { const x = f.x + (f.x2 - f.x) * p, y = f.y + (f.y2 - f.y) * p, [sx, sy] = iso(x, y), hgt = f.big ? Math.sin(p * Math.PI) * 90 : 70 * (1 - p) + Math.sin(p * Math.PI) * 30; g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(sx, sy, 5, 2.5, 0, 0, 7); g.fill(); g.fillStyle = '#7d7468'; g.beginPath(); g.arc(sx, sy - 8 - hgt, 5, 0, 7); g.fill(); g.fillStyle = '#9a9084'; g.beginPath(); g.arc(sx - 1.5, sy - 9.5 - hgt, 2, 0, 7); g.fill(); }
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
  // 2.5: previews — dragon fire line, tunnel exit, royal flag reach
  const ring = (cx, cy, r, col) => { g.beginPath(); for (let k = 0; k <= 48; k++) { const a = k / 48 * 6.2832, [px, py] = iso(cx + Math.cos(a) * r, cy + Math.sin(a) * r); k ? g.lineTo(px, py) : g.moveTo(px, py); } g.strokeStyle = col; g.lineWidth = 2; g.setLineDash([6, 5]); g.stroke(); g.setLineDash([]); };
  const mt = mouse.over ? screenToTile(mouse.x, mouse.y) : null;
  if (S.dline) {
    const D = BAL.dragon, a = S.dline.a;
    if (a) {
      const [sx, sy] = iso(a[0], a[1]); g.fillStyle = 'rgba(255,120,30,0.9)'; g.beginPath(); g.ellipse(sx, sy, 9, 4.5, 0, 0, 7); g.fill();
      ring(a[0], a[1], D.lineMax, 'rgba(255,150,60,0.35)');
      if (mt) {
        let [bx, by] = mt; const len = Math.hypot(bx - a[0], by - a[1]);
        if (len > D.lineMax) { bx = a[0] + (bx - a[0]) / len * D.lineMax; by = a[1] + (by - a[1]) / len * D.lineMax; }
        const [ex, ey] = iso(bx, by), fl = 0.6 + 0.4 * Math.sin(now / 90);
        g.strokeStyle = `rgba(255,${Math.round(90 + 60 * fl)},20,0.9)`; g.lineWidth = 5; g.setLineDash([12, 7]); g.lineDashOffset = -now / 25;
        g.beginPath(); g.moveTo(sx, sy); g.lineTo(ex, ey); g.stroke(); g.setLineDash([]); g.lineDashOffset = 0;
        g.fillStyle = 'rgba(255,200,80,0.9)'; g.beginPath(); g.ellipse(ex, ey, 7, 3.5, 0, 0, 7); g.fill();
      }
    } else if (mt) { const [sx, sy] = iso(mt[0], mt[1]); g.strokeStyle = 'rgba(255,140,40,0.9)'; g.lineWidth = 2; g.beginPath(); g.ellipse(sx, sy, 10, 5, 0, 0, 7); g.stroke(); }
  }
  if (S.tunX) {
    const tg = (TOUCH && S.tunX.g) ? S.tunX.g : mt ? tunXGhost(mt[0], mt[1]) : null;
    if (tg) {
      const pts = [iso(tg.x, tg.y), iso(tg.x + tg.s, tg.y), iso(tg.x + tg.s, tg.y + tg.s), iso(tg.x, tg.y + tg.s)];
      g.fillStyle = tg.ok ? 'rgba(80,255,80,0.35)' : 'rgba(255,60,60,0.4)'; g.beginPath(); pts.forEach((q, i) => i ? g.lineTo(...q) : g.moveTo(...q)); g.closePath(); g.fill();
      const [ax, ay] = iso(S.tunX.x, S.tunX.y), [bx, by] = iso(tg.x + tg.s / 2, tg.y + tg.s / 2);
      g.strokeStyle = 'rgba(120,80,40,0.8)'; g.lineWidth = 3; g.setLineDash([4, 6]); g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); g.setLineDash([]);
    }
  }
  { const sf = S.build === 'royalflag' && gh ? [gh.x + 0.5, gh.y + 0.5] : null, sel = sf ? null : [...S.sel].map(id => S.ents.get(id)).find(e => e && e.k === 'b' && e.type === 'royalflag');
    const c = sf || (sel ? [sel.x + 0.5, sel.y + 0.5] : null); if (c) ring(c[0], c[1], BAL.royalFlag.radius, 'rgba(240,200,70,0.7)'); }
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
  $('offers').innerHTML = offers.length ? offers.map(o => `<div class="offer"><span class="who">${esc(o.from)}${o.to ? ` → ${esc(o.to)} 🔒` : ""}</span>${KA.give}: ${ico(o.gr)}${o.gn} → ${KA.want}: ${ico(o.wr)}${o.wn}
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
// chat stickers (shop item): a button next to the chat input
$('sticker-btn').onclick = () => { const p2 = $('sticker-pop'); p2.innerHTML = STICKERS.map((x, i) => `<button data-s="${i}">${x}</button>`).join(''); p2.classList.toggle('hidden'); };
$('sticker-pop').addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (!b) return; const text = `:s${b.dataset.s}:`; if (S.chatCh === 'pm') { if (S.pmWith) send({ t: 'chat', ch: 'pm', to: S.pmWith, text }); } else send({ t: 'chat', ch: S.chatCh, text }); $('sticker-pop').classList.add('hidden'); });
// ---------- gift boxes: today's free box + the box inventory (boxes are earned, never sold) ----------
const BOX_COL = { wood: ['#8a5a30', '#5a3a1e'], iron: ['#6a6f78', '#3e4248'], silver: ['#c8d0d8', '#8a929a'], gold: ['#f0c848', '#a8801a'], royal: ['#9a4ad8', '#5a2a88'] };
function boxArt(look = 'wood') {
  const key = 'box_' + look; if (shopArtCache.has(key)) return shopArtCache.get(key);
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), [a, b] = BOX_COL[look] || BOX_COL.wood;
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(32, 56, 24, 5, 0, 0, 7); g.fill();
  g.fillStyle = b; g.fillRect(10, 28, 44, 26); g.fillStyle = a; g.fillRect(10, 28, 44, 6);
  g.fillStyle = a; g.beginPath(); g.moveTo(8, 30); g.quadraticCurveTo(32, 6, 56, 30); g.closePath(); g.fill();
  g.fillStyle = '#e8c043'; g.fillRect(29, 24, 6, 30); g.fillRect(8, 29, 48, 3); g.fillStyle = '#3a2a10'; g.fillRect(30, 34, 4, 5);
  if (look === 'gold' || look === 'royal') { g.fillStyle = '#fff6c0'; for (const [x, y] of [[18, 20], [46, 16], [40, 44]]) { g.beginPath(); g.arc(x, y, 1.6, 0, 7); g.fill(); } }
  const u = c.toDataURL(); shopArtCache.set(key, u); return u;
}
const boxName = (t) => (S.shop && S.shop.loot && S.shop.loot[t] && S.shop.loot[t].name) || KA.loot.types[t] || KA.loot.types[BOX_LEGACY[t]] || t;
const REWARD_EMO = { res: '📦', coins: '🪙', cosmetic: '🎨', deco: '🏛️', card: '🃏', box: '🎁', pu: '⚡', villagers: '👨‍🌾', soldiers: '⚔️' };
function rewardText(r) {
  if (r.k === 'res') return `${r.n} ${KA.loot.res[r.r] || ''}`;
  if (r.k === 'coins') return KA.boxRewards.coins.replace('{n}', r.n) + (r.dupe ? '' : '');
  if (r.k === 'villagers' || r.k === 'soldiers') return KA.boxRewards[r.k].replace('{n}', r.n);
  if (r.k === 'deco') return KA.boxRewards.deco.replace('{d}', KA.blds[r.d] || r.d || '');
  if (r.k === 'card') return KA.loot.kinds.card;
  if (r.k === 'box') return `${KA.loot.kinds.box}: ${boxName(r.box)}` + (r.lost ? ` (${KA.loot.lost})` : '');
  if (r.k === 'pu') return t('loot.pu.' + r.pu, { pct: r.pct || '' }).replace(/\s*\+%/, '') + (r.min ? ` · ${r.min} ${KA.mins}` : '');
  if (r.k === 'cosmetic') return itemName(r.item, S.shop && S.shop.cat && S.shop.cat[r.item]) + (r.dupe ? ' — ' + t('loot.dupe', { n: r.n, w: KA.coin.name }) : '');
  return r.k;
}
function openBoxes() { openDlg('boxdlg'); $('btn-gift').classList.remove('hot'); S.boxView = 'list'; send({ t: 'me' }); renderBoxInv(); }
const BOX_LEGACY = { common: 'upgrade', rare: 'upgrade', epic: 'upgrade', legendary: 'decor', streak: 'decor', newyear: 'decor', giorgoba: 'decor' };
const boxId = (t) => (S.shop && S.shop.loot && S.shop.loot[t]) ? t : BOX_LEGACY[t] || t;
function renderBoxInv() { // 2.1: a cleaner box window — the daily box, the ad button, the inventory
  if ($('boxdlg').classList.contains('hidden') || S.boxView !== 'list') return;
  const me = S.shop; if (!me || !me.loot) { $('box-body').innerHTML = '<p class="muted">…</p>'; return; }
  if (me.pending) { S.boxLeft = 0; renderBoxes(me.pending, me.pendingT); return; }
  const dl = me.loot.daily ? me.loot.daily.look : 'wood';
  let h = `<div class="box-hero"><button id="box-daily" class="box-big"${me.daily > 0 ? '' : ' disabled'}><img src="${boxArt(dl)}"><b>${KA.loot.dailyBtn}</b><span>${t('loot.dailyLeft', { n: me.daily })}</span></button>`;
  if (me.adLeft) h += `<button id="box-ad" class="box-big ad"${me.adLeft[0] ? '' : ' disabled'}><span class="emo">📺</span><b>+1</b><span>${me.adLeft[0]}</span></button>`;
  h += `</div>`;
  const inv = me.boxes.map(([bt], i) => [boxId(bt), i]);
  h += inv.length ? `<div class="box-inv">${inv.map(([bt, i]) => { const L = me.loot[bt] || {}; return `<button class="box-item tier-${L.tier || 'c'}" data-open="${i}" title="${esc((KA.loot.typeSub || {})[bt] || '')}"><img src="${boxArt(L.look)}"><b>${esc(boxName(bt))}</b></button>`; }).join('')}</div>`
    : `<p class="muted small">${KA.loot.none}</p>`;
  h += `<p class="box-odds">${['upgrade', 'decor'].filter(k => me.loot[k]).map(k => `<button class="link" data-odds="${k}">${KA.loot.odds}: ${esc(boxName(k))}</button>`).join(' · ')}</p>`;
  $('box-body').innerHTML = h;
  if ($('box-daily')) $('box-daily').onclick = () => { if (me.daily <= 0) return; boxOpening(dl); send({ t: 'boxOpen' }); };
  $('box-body').querySelectorAll('[data-open]').forEach(b => b.onclick = () => { const L = me.loot[boxId(me.boxes[+b.dataset.open][0])] || {}; boxOpening(L.look); send({ t: 'boxOpen', i: +b.dataset.open }); });
  $('box-body').querySelectorAll('[data-odds]').forEach(b => b.onclick = () => showOdds(b.dataset.odds));
}
function boxOpening(look) { // the box shakes while the server rolls
  sfx('click'); S.boxView = 'open';
  $('box-body').innerHTML = `<div class="box-stage"><div class="box-glow"></div><img class="box-shake" src="${boxArt(look || 'wood')}"><p>${KA.loot.opening}</p></div>`;
}
function showOdds(bt) {
  const L = S.shop.loot[bt]; if (!L) return;
  const rows = L.odds.map(([k, w, tier, par, mn, mx]) => `<tr class="tier-${tier}"><td>${REWARD_EMO[k] || ''} ${KA.loot.kinds[k]}${k === 'pu' ? ': ' + t('loot.pu.' + par, { pct: '' }).replace(/\s*\+%/, '') : k === 'res' ? ': ' + (KA.loot.res[par] || '') : k === 'deco' && par ? ': ' + (KA.blds[par] || par) : k === 'box' ? ': ' + boxName(par) : k === 'cosmetic' && par ? ': ' + itemName(par, S.shop.cat[par]) : ''}${mn != null && mx != null && (mn || mx) ? ` (${mn}${mx !== mn ? '–' + mx : ''})` : ''}</td><td>${KA.loot.tiers[tier]}</td><td><b>${w}%</b></td></tr>`).join('');
  $('box-body').innerHTML = `<h3>${t('loot.oddsTitle', { b: esc(boxName(bt)) })}</h3><p class="muted">${L.n} × ${L.pick ? KA.loot.pick : ''}</p><table class="odds">${rows}</table><button id="odds-back" class="secondary">${KA.shop.back}</button>`;
  $('odds-back').onclick = () => { S.boxView = 'list'; renderBoxInv(); };
}
function renderBoxes(n = 3, bt = '') { // a box where you pick one of the hidden rewards
  S.boxView = 'pick';
  $('box-body').innerHTML = `<p>${esc(boxName(bt))} — ${KA.loot.pick}</p><div class="boxes">${Array.from({ length: n }, (_, i) => `<button data-i="${i}"><img src="${art('gift')}">?</button>`).join('')}</div>`;
  $('box-body').querySelectorAll('.boxes button').forEach(b => b.onclick = () => { sfx('click'); $('box-body').querySelectorAll('.boxes button').forEach(x => x.disabled = true); send({ t: 'boxPick', i: +b.dataset.i }); });
}
function showBoxResult(m) {
  sfx('chest'); S.boxView = 'result';
  const card = (r, i) => `<button class="${m.picked < 0 || i === m.picked ? 'picked' : 'other'} tier-${r.tier || 'c'}" disabled><span class="emo">${r.k === 'deco' ? `<img src="${decoIcon(r.d)}">` : r.k === 'coins' ? `<img src="${coinArt()}">` : REWARD_EMO[r.k] || '🎁'}</span>${esc(rewardText(r))}</button>`;
  $('box-body').innerHTML = `<div class="box-burst"></div><p class="box-res-title"><b>${esc(boxName(boxId(m.bt)))}</b></p><div class="boxes reveal">${m.all.map(card).join('')}</div><button id="box-back" class="primary">${KA.shop.back}</button>`;
  $('box-body').querySelectorAll('.boxes.reveal button').forEach((b, i) => b.style.animationDelay = (0.12 + i * 0.18) + 's');
  $('box-back').onclick = () => { S.boxView = 'list'; send({ t: 'me' }); renderBoxInv(); };
  toast(m.picked >= 0 ? rewardText(m.all[m.picked]) : m.all.map(rewardText).join(' · '), 'big');
}
function showCards(offer) {
  S.cardShown = true; openDlg('carddlg'); sfx('research');
  $('card-title').textContent = KA.cardTitle;
  $('card-body').innerHTML = offer.map((c, i) => { const r = CARDS[c].r; return `<div class="ucard ${r}" data-i="${i}"><div class="rar">${KA.cardRar[r]}</div><img src="${art('card')}"><h3>${KA.cards[c][0]}</h3><p>${KA.cards[c][1]}</p></div>`; }).join('');
  $('card-body').querySelectorAll('.ucard').forEach(el => el.onclick = () => { send({ t: 'card', i: +el.dataset.i }); $('carddlg').classList.add('hidden'); setTimeout(() => { S.cardShown = false; }, 1500); sfx('built'); });
}
$('btn-gift').onclick = () => { initAudio(); openBoxes(); };
$('box-body').addEventListener('click', (e) => { if (e.target && e.target.id === 'box-ad') rewardAd('box'); });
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
  for (const k of ['home', 'matches', 'gift', 'shop', 'ideas', 'team', 'map', 'board', 'log', 'chat', 'help', 'keys', 'rotate', 'gfx', 'music', 'sound', 'full', 'donate', 'admin', 'surrender', 'logout']) $('btn-' + k).querySelector('.mlbl').textContent = KA.menu[k];
  $('coin-pill').title = KA.coin.title;
  $('chat-x').title = KA.chatClose; $('panel-toggle').title = KA.panelToggle; $('chat-input').placeholder = KA.chatPh;
}
chatTabs();
'fwgs'.split('').forEach(k => { $('ri-' + k).innerHTML = ico(k); });
$('ri-pop').innerHTML = ico('pop'); $('ri-glory').innerHTML = ico('glory'); $('ri-shield').innerHTML = ico('shield'); $('ri-hour').innerHTML = ico('hourglass');
// main menu: one big button in the top bar opens a grid of illustrated tiles
for (const k of ['home', 'matches', 'gift', 'shop', 'ideas', 'team', 'map', 'board', 'log', 'chat', 'help', 'keys', 'rotate', 'gfx', 'music', 'sound', 'full', 'donate', 'admin', 'surrender', 'logout']) {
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

// ---------------- custom games (მატჩები) ----------------
S.mView = 'list'; S.rooms = []; S.room = null;
const opt = (v, label, cur) => `<option value="${v}"${String(v) === String(cur) ? ' selected' : ''}>${esc(label)}</option>`;
const mModeLbl = (k) => KA.mt.mode[k] || k;
const mRegionLbl = (k) => k === 'all' ? KA.mt.allMap : KA.regions[k] || k;
function openMatches() { initAudio(); openDlg('matches'); if (S.match) { S.mView = 'in'; renderMatches(); return; } S.mView = S.room ? 'room' : 'list'; send({ t: 'mRoom' }); send({ t: 'mList' }); renderMatches(); }
$('btn-matches').onclick = openMatches;
function onRoom(m) {
  if (m.kicked) toast(KA.mt.kicked, 'warn');
  S.room = m.room;
  if (!S.room && S.mView === 'room') S.mView = 'list';
  if (S.room && S.room.state === 'lobby') S.mView = 'room';
  if (!$('matches').classList.contains('hidden')) { if (S.mView === 'list') send({ t: 'mList' }); renderMatches(); }
}
function regionPicker(root, set, onPick) { // #6: pick the match map by clicking a region
  const cv = root.querySelector('.mregion'); if (!cv) return;
  const go = (d) => {
    if (d && !S.mapTiles) S.mapTiles = Uint8Array.from(atob(d.map), c => c.charCodeAt(0));
    if (d) nameGeo([], d.regions);
    const mp = drawGeorgia(cv, { tiles: S.mapTiles, W: d && d.W, H: d && d.H, regions: (d && d.regions) || [], pick: set.region === 'all' ? '' : set.region });
    if (!cv.classList.contains('on')) return;
    cv.onclick = (ev) => { const r = cv.getBoundingClientRect(), id = mp.nearestRegion((ev.clientX - r.left) * cv.width / r.width, (ev.clientY - r.top) * cv.height / r.height); if (id) { sfx('click'); onPick(id); } };
  };
  if (S.mapData) go(S.mapData); else fetch('/map.json').then(r => r.json()).then(d => { nameGeo(d.cities, d.regions); S.mapData = d; go(d); }).catch(() => go(null));
  const all = root.querySelector('[data-allmap]'); if (all) all.onclick = () => onPick('all');
}
function settingsForm(set, editable) {
  const P = { res: ['low', 'normal', 'high', 'vhigh'], gather: [1, 2, 3], units: [50, 100, 200], blds: [50, 150, 300], time: [20, 30, 45], slots: [2, 3, 4, 5, 6] };
  const dis = editable ? '' : ' disabled';
  const row = (k, html) => `<label class="mf"><span>${KA.mt.f[k]}</span>${html}</label>`;
  return `<div class="mform">
    ${row('mode', `<select data-k="mode"${dis}>${Object.keys(KA.mt.mode).map(k => opt(k, mModeLbl(k), set.mode)).join('')}</select>`)}
    <div class="muted mf-sub">${KA.mt.modeSub[set.mode] || ''}</div>
    <div class="mf mregion-row"><span>${KA.mt.f.region}: <b>${esc(mRegionLbl(set.region))}</b></span><input type="hidden" data-k="region" value="${set.region}">
      <canvas class="mregion${editable ? ' on' : ''}" width="520" height="250"></canvas>${editable ? `<button type="button" class="secondary small" data-allmap>${KA.mt.allMap}</button>` : ''}</div>
    ${row('res', `<select data-k="res"${dis}>${P.res.map(k => opt(k, KA.mt.res[k], set.res)).join('')}</select>`)}
    ${row('gather', `<select data-k="gather"${dis}>${P.gather.map(k => opt(k, '×' + k, set.gather)).join('')}</select>`)}
    ${row('units', `<select data-k="units"${dis}>${P.units.map(k => opt(k, k, set.units)).join('')}</select>`)}
    ${row('blds', `<select data-k="blds"${dis}>${P.blds.map(k => opt(k, k, set.blds)).join('')}</select>`)}
    ${row('time', `<select data-k="time"${dis}>${P.time.map(k => opt(k, t('mt.min', { n: k }), set.time)).join('')}</select>`)}
    ${row('slots', `<select data-k="slots"${dis}>${P.slots.map(k => opt(k, k, set.slots)).join('')}</select>`)}
    ${set.mode === 'boss' ? '' : row('teams', `<select data-k="teams"${dis}>${opt('0', KA.mt.ffa, set.teams ? 1 : 0)}${opt('1', KA.mt.f.teams, set.teams ? 1 : 0)}</select>`)}
  </div>`;
}
function readForm(root) { const o = {}; root.querySelectorAll('[data-k]').forEach(el => { const k = el.dataset.k; o[k] = k === 'teams' ? el.value === '1' : ['gather', 'units', 'blds', 'time', 'slots'].includes(k) ? +el.value : el.value; }); return o; }
function renderMatches() {
  const b = $('m-body'); if (!b) return;
  if (S.match) { b.innerHTML = `<p>${KA.mt.inMatch}: <b>${mModeLbl(S.match.mode)}</b></p><button class="secondary" id="m-quit">${KA.mt.leave}</button>`; $('m-quit').onclick = () => { if (confirm(KA.surrenderSub)) send({ t: 'mLeave' }); closeOverlays(); }; return; }
  if (S.mView === 'create') {
    const set = S.mDraft || (S.mDraft = { mode: 'conquest', region: 'imereti', res: 'normal', gather: 1, units: 200, blds: 300, time: 30, slots: 4, teams: false });
    b.innerHTML = `<button class="secondary small" id="m-back">${KA.mt.back}</button>
      <label class="mf"><span>${KA.mt.name}</span><input id="m-name" maxlength="30" value="${esc(set.name || S.name || '')}"></label>
      ${settingsForm(set, true)}
      <label class="mf"><span>${KA.mt.pass}</span><input id="m-pass" maxlength="20" value=""></label>
      <button class="primary wide" id="m-make">${KA.mt.make}</button>`;
    b.querySelectorAll('[data-k]').forEach(el => el.onchange = () => { Object.assign(set, readForm(b)); set.name = $('m-name').value; renderMatches(); });
    regionPicker(b, set, (id) => { Object.assign(set, readForm(b)); set.name = $('m-name').value; set.region = id; renderMatches(); });
    $('m-back').onclick = () => { S.mView = 'list'; renderMatches(); };
    $('m-make').onclick = () => { Object.assign(set, readForm(b)); send({ t: 'mCreate', s: { ...set, name: $('m-name').value, pass: $('m-pass').value } }); sfx('click'); };
    return;
  }
  if (S.mView === 'room' && S.room) {
    const r = S.room, me = r.players.find(x => x.pid === S.me) || {}, amHost = r.host === S.me;
    const used = new Set(r.players.filter(x => x !== me).map(x => x.color));
    b.innerHTML = `<div class="mroom-head"><b>${esc(r.set.name || '')}</b> <span class="pill">${KA.mt.code}: <b id="m-code">${r.code}</b></span> <button class="secondary small" id="m-copy">${KA.mt.copy}</button></div>
      <h3>${KA.mt.players} (${r.players.length}/${r.set.slots})</h3>
      <div class="mplayers">${r.players.map(x => `<div class="mpl"><i class="sw" style="background:${x.color}"></i><b>${esc(x.name)}</b>${x.pid === r.host ? ` <em>${KA.mt.host}</em>` : ''}
        ${r.set.teams && r.set.mode !== 'boss' ? `<span class="pill">${t('mt.teamN', { n: x.team || 1 })}</span>` : ''}
        <span class="mrd ${x.ready || x.pid === r.host ? 'on' : ''}">${x.ready || x.pid === r.host ? KA.mt.isReady : KA.mt.waiting}</span>
        ${amHost && x.pid !== r.host ? `<button class="secondary small" data-kick="${x.pid}">${KA.mt.kick}</button>` : ''}</div>`).join('')}</div>
      <div class="mme"><span>${KA.mt.colour}:</span> ${COLORS.slice(0, 12).map(c => `<button class="swb${c === me.color ? ' on' : ''}" data-col="${c}" style="background:${c}"${used.has(c) ? ' disabled' : ''}></button>`).join('')}
        ${r.set.teams && r.set.mode !== 'boss' ? ` <span>${KA.mt.team}:</span> <select id="m-team">${[1, 2, 3].map(n => opt(n, t('mt.teamN', { n }), me.team || 1)).join('')}</select>` : ''}</div>
      <h3>${KA.mt.settings}</h3>${amHost ? '' : `<div class="muted">${KA.mt.onlyHost}</div>`}
      <div id="m-set">${settingsForm(r.set, amHost)}</div>
      <div class="adm-row">${amHost ? `<button class="primary" id="m-start">${KA.mt.start}</button>` : `<button class="${me.ready ? 'secondary' : 'primary'}" id="m-ready">${me.ready ? KA.mt.notReady : KA.mt.ready}</button>`}<button class="secondary" id="m-leave">${KA.mt.leave}</button></div>`;
    $('m-copy').onclick = () => { try { navigator.clipboard.writeText(r.code); toast(KA.mt.copied); } catch { } };
    b.querySelectorAll('[data-col]').forEach(x => x.onclick = () => send({ t: 'mMe', f: { color: x.dataset.col } }));
    b.querySelectorAll('[data-kick]').forEach(x => x.onclick = () => send({ t: 'mKick', pid: +x.dataset.kick }));
    if ($('m-team')) $('m-team').onchange = () => send({ t: 'mMe', f: { team: +$('m-team').value } });
    if (amHost) $('m-set').querySelectorAll('[data-k]').forEach(el => el.onchange = () => send({ t: 'mSet', s: readForm($('m-set')) }));
    regionPicker($('m-set'), r.set, (id) => send({ t: 'mSet', s: { ...readForm($('m-set')), region: id } }));
    if ($('m-ready')) $('m-ready').onclick = () => { send({ t: 'mMe', f: { ready: !me.ready } }); sfx('click'); };
    if ($('m-start')) $('m-start').onclick = () => { send({ t: 'mStart' }); sfx('click'); };
    $('m-leave').onclick = () => { send({ t: 'mLeave' }); S.room = null; S.mView = 'list'; send({ t: 'mList' }); renderMatches(); };
    return;
  }
  const list = S.rooms || [];
  b.innerHTML = `<p class="muted">${KA.mt.sub}</p>
    <div class="adm-row"><button class="primary" id="m-new">${KA.mt.create}</button><input id="m-code-in" maxlength="8" placeholder="${KA.mt.code}" style="width:110px"><button class="secondary" id="m-join">${KA.mt.join}</button><button class="secondary small" id="m-ref">${KA.mt.refresh}</button></div>
    <div class="mrooms">${list.length ? list.map(r => `<div class="mroom"><b>${esc(r.name)}</b> ${r.lock ? KA.mt.locked : ''}<span class="muted">${mModeLbl(r.mode)} · ${esc(mRegionLbl(r.region))} · ${t('mt.min', { n: r.time })}</span>
      <span class="pill">${r.n}/${r.slots}</span>${r.state === 'run' ? `<span class="pill">${KA.mt.running}</span>` : `<button class="secondary small" data-join="${r.id}" data-lock="${r.lock ? 1 : 0}"${r.n >= r.slots ? ' disabled' : ''}>${KA.mt.join}</button>`}</div>`).join('') : `<div class="muted">${KA.mt.empty}</div>`}</div>`;
  $('m-new').onclick = () => { S.mView = 'create'; renderMatches(); };
  $('m-ref').onclick = () => send({ t: 'mList' });
  $('m-join').onclick = () => { const code = $('m-code-in').value.trim().toUpperCase(); if (code) send({ t: 'mJoin', code, pass: '' }); };
  b.querySelectorAll('[data-join]').forEach(x => x.onclick = () => { const pass = x.dataset.lock === '1' ? prompt(KA.mt.passAsk) : ''; if (pass === null) return; send({ t: 'mJoin', code: +x.dataset.join, pass }); });
}
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
function sideName(side, name) { return side[0] === 't' ? t('mt.teamN', { n: side.slice(1) }) : name; }
function updateMatchBar() {
  const el = $('mbar'); const m = S.match ? S.mt : null;
  el.classList.toggle('hidden', !m); if (!m) return;
  let hill = '';
  if (m.mode === 'hill') {
    const st = !m.holder ? KA.mt.hillFree : m.holder === 'contested' ? KA.mt.hillFight : m.holder === m.me ? KA.mt.hillYou : sideName(m.holder, (m.sides.find(x => x[0] === m.holder) || [])[1] || '');
    const mine = (m.holds || {})[m.me] || 0, best = Math.max(0, ...Object.values(m.holds || {}));
    hill = `<div>${KA.mt.hill}: <b>${esc(st)}</b> · ${KA.mt.you} ${mmss(mine)} / ${mmss(m.need)}${best > mine ? ` · max ${mmss(best)}` : ''}</div>`;
  }
  const seen = new Set(), sides = m.sides.filter(x => !seen.has(x[0]) && seen.add(x[0]));
  const sc = m.mode === 'boss' ? '' : `<div class="msides">${sides.map(x => { const tot = m.sides.filter(y => y[0] === x[0]).reduce((a, y) => a + y[3], 0), out = m.sides.filter(y => y[0] === x[0]).every(y => y[4]); return `<span class="${out ? 'out' : ''}${x[0] === m.me ? ' me' : ''}"><i class="sw" style="background:${x[2]}"></i>${esc(sideName(x[0], x[1]))} <b>${tot}</b></span>`; }).join('')}</div>`;
  el.innerHTML = `<div><b>${mModeLbl(m.mode)}</b> · ${KA.mt.left} <b>${mmss(m.left || 0)}</b></div>${hill}${sc}`;
}
setInterval(() => { if (S.match && S.mt && S.mt.left > 0) { S.mt.left--; updateMatchBar(); } }, 1000);
function matchDefeatTexts() {
  $('defeat-title').textContent = S.match ? KA.mt.outTitle : KA.defeated; $('defeat-sub').textContent = S.match ? KA.mt.outSub : KA.defeatedSub; $('respawn').textContent = S.match ? KA.mt.watch : KA.respawn;
  let q = $('defeat-world'); if (!q) { q = document.createElement('button'); q.id = 'defeat-world'; q.className = 'secondary'; q.style.marginLeft = '8px'; $('respawn').after(q); q.onclick = () => { send({ t: 'mLeave' }); }; }
  q.textContent = KA.mt.toWorld; q.classList.toggle('hidden', !S.match);
}
function onMatchEnd(res) {
  if (!res) return;
  const me = res.rows.find(x => x.name === S.name), won = res.rows.filter(x => x.won);
  sfx(me && me.won ? 'victory' : 'error');
  $('defeat').classList.add('hidden');
  const C = KA.mt.col;
  $('mres-body').innerHTML = `<h3>${me ? (me.won ? KA.mt.win : won.length ? KA.mt.lose : KA.mt.draw) : ''}</h3><p>${KA.mt.why[res.why] || ''}${won.length ? ' · ' + t('mt.winner', { n: esc(won.map(x => x.name).join(', ')) }) : ''} · ${t('mt.minutes', { n: res.min })}</p>
    <table class="mtable"><tr><th>${C.name}</th><th>${C.kills}</th><th>${C.lost}</th><th>${C.built}</th><th>${C.res}</th><th>${C.score}</th></tr>
    ${res.rows.slice().sort((a, b) => b.won - a.won || b.score - a.score).map(x => `<tr class="${x.won ? 'won' : ''}"><td><i class="sw" style="background:${x.color}"></i>${x.won ? '🏆 ' : ''}${esc(x.name)}${x.team ? ` (${t('mt.teamN', { n: x.team })})` : ''}</td><td>${x.kills}</td><td>${x.lost}</td><td>${x.built}</td><td>${x.res}</td><td><b>${x.score}</b></td></tr>`).join('')}</table>
    ${me ? `<p class="muted">${t('mt.myWins', { n: me.wins })}</p>` : ''}`;
  $('mres').classList.remove('hidden');
  S.room = null; S.mView = 'list';
}
$('mres-back').onclick = () => { $('mres').classList.add('hidden'); send({ t: 'mBack' }); };
function renderAdmMatches(list) {
  const el = $('adm-matches'); if (!el) return;
  el.innerHTML = list.length ? list.map(r => `<div class="adm-row"><b>${esc(r.name)}</b> <span class="muted">${mModeLbl(r.mode)} · ${esc(mRegionLbl(r.region))} · ${r.n}/${r.slots} · ${r.state === 'run' ? KA.mt.running : KA.mt.open}</span><button class="danger-btn small" data-mclose="${r.id}">${KA.mt.close}</button></div>`).join('') : `<div class="muted">${KA.mt.admNone}</div>`;
  el.querySelectorAll('[data-mclose]').forEach(b => b.onclick = () => { if (confirm(KA.mt.close + '?')) send({ t: 'adm', a: 'mClose', id: +b.dataset.mclose }); });
}

// ---------------- 2.0: Google sign-in ----------------
function googleButton() {
  if (!S.gid || S.gReady) return;
  const box = $('gbtn'); box.textContent = KA.g.loading;
  const sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true;
  sc.onerror = () => { box.textContent = KA.g.noGoogle; };
  sc.onload = () => {
    try {
      S.gReady = true; box.textContent = '';
      google.accounts.id.initialize({ client_id: S.gid, callback: (r) => { initAudio(); S.gcred = r.credential; $('login-status').textContent = KA.connecting; send({ t: 'join', g: S.gcred, region: $('region').value }); }, ux_mode: 'popup' });
      google.accounts.id.renderButton(box, { theme: 'filled_blue', size: 'large', text: 'signin_with', shape: 'pill', locale: 'ka', width: Math.min(300, box.clientWidth || 300) });
    } catch (e) { box.textContent = KA.g.noGoogle; }
  };
  document.head.appendChild(sc);
}
// ---------------- 2.0: Tbilisi, the capital ----------------
function onCapital(m) {
  const msg = m.holder ? t('cap.taken', { n: m.name }) : KA.cap.lost;
  if (S.joined) { showAnn ? showAnn(msg) : toast(msg, 'big'); logEvent(msg); if (m.holder === S.me) toast(KA.cap.youHold, 'big'); sfx(m.holder === S.me ? 'victory' : 'bell'); }
}
// ---------------- 2.0: rewarded ads (Google AdSense H5 Games, Ad Placement API) ----------------
function loadAds() {
  if (!S.adc || S.adLoaded) return; S.adLoaded = true;
  const sc = document.createElement('script'); sc.async = true; sc.crossOrigin = 'anonymous';
  sc.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(S.adc.c);
  sc.setAttribute('data-ad-client', S.adc.c); if (S.adc.t) sc.setAttribute('data-adbreak-test', 'on');
  sc.setAttribute('data-ad-frequency-hint', '120s');
  document.head.appendChild(sc);
  window.adsbygoogle = window.adsbygoogle || [];
  window.adBreak = window.adConfig = function (o) { window.adsbygoogle.push(o); };
  window.adConfig({ preloadAdBreaks: 'on', sound: 'on' });
}
function rewardAd(kind) { // kind: 'box' (+1 gift box) or 'resp' (+50% start resources after defeat)
  if (!window.adBreak) { toast(KA.ad.none, 'warn'); return; }
  let got = false;
  window.adBreak({
    type: 'reward', name: kind === 'box' ? 'gift_box' : 'respawn_bonus',
    beforeAd: () => { S.adMuted = audio.muted; setMuted(true); },
    afterAd: () => { setMuted(!!S.adMuted); },
    beforeReward: (showAdFn) => showAdFn(), // the player already pressed the button
    adDismissed: () => { },
    adViewed: () => { got = true; send({ t: 'adReward', k: kind }); toast(KA.ad.thanks); },
    adBreakDone: (info) => { if (!got && info && info.breakStatus !== 'viewed') toast(KA.ad.none, 'warn'); },
  });
}
function adButtons() { // the defeat screen's ad button
  const me = S.shop, b = $('defeat-ad'); if (!b) return;
  const show = !S.match && me && me.adLeft && (me.adLeft[1] > 0 || me.adLeft[2]);
  b.classList.toggle('hidden', !show); if (!show) return;
  b.textContent = me.adLeft[2] ? KA.ad.respOn : KA.ad.resp; b.disabled = !!me.adLeft[2];
}
function fillAdAdmin() { const a = S.adCfg; if (!a || !$('adm-adc')) return; $('adm-adc').value = a.c || ''; $('adm-adt').checked = !!a.test; $('adm-adb').value = a.box; $('adm-adr').value = a.resp; }
$('adm-ad-save').onclick = () => send({ t: 'adm', a: 'adSet', client: $('adm-adc').value.trim(), test: $('adm-adt').checked, box: +$('adm-adb').value, resp: +$('adm-adr').value });

// ---------------- 2.1: menu screen after login (GEO 1 / GEO 2 / matches) ----------------
function onMenu(m) {
  if (m.tr) { applyTexts(m.tr); staticTexts(); }
  S.me = m.you; S.token = m.token; S.name = m.name; S.joined = false; S.match = null; S.admin = !!m.adm; S.menuData = m;
  localStorage.setItem('kolkheti_token', m.token); localStorage.setItem('kolkheti_name', m.name);
  closeOverlays(); $('hud').classList.add('hidden'); $('login').classList.remove('hidden'); document.body.classList.remove('in-match');
  $('continue-box').classList.add('hidden'); $('form-box').classList.add('hidden'); $('menu-box').classList.remove('hidden');
  $('login-status').textContent = ''; setMusic(false);
  $('menu-hello').innerHTML = t('srv.hello', { n: esc(m.name) });
  $('srv-list').innerHTML = m.worlds.map(w => `<button class="srv-card${w.n >= w.max && !w.mine ? ' full' : ''}" data-w="${w.id}"><b>${esc(w.name)}</b>
    <span>${t('srv.towns', { n: w.n, max: w.max })} · ${t('srv.online', { n: w.on })}</span><small class="srv-wipe" data-wipe="${w.wipeAt || 0}" data-days="${w.wipeDays || 0}">${w.wipeDays ? t('srv.every', { d: w.wipeDays / 7 }) : KA.srv.noWipe}</small>${w.mine ? `<em>${KA.srv.mine}</em>` : w.n >= w.max ? `<em class="bad">${KA.srv.full}</em>` : ''}</button>`).join('')
    + `<div class="srv-soon">${KA.srv.soon}</div>`;
  $('srv-list').querySelectorAll('[data-w]').forEach(b => b.onclick = () => { initAudio(); sfx('click'); $('login-status').textContent = KA.connecting; send({ t: 'enter', w: b.dataset.w, region: $('region').value }); });
  $('menu-matches').innerHTML = `<b>⚔ ${KA.mt.title}</b><span>${KA.srv.matchesSub}</span>`;
  $('menu-logout').textContent = KA.srv.logout;
  if (m.room) { S.room = m.room; }
}
document.body.appendChild($('matches')); // 2.1: the matches window opens from the menu too, where the game HUD is hidden
$('menu-matches').onclick = () => { initAudio(); sfx('click'); openMatches(); };
$('menu-logout').onclick = () => { localStorage.removeItem('kolkheti_token'); location.reload(); };
$('queen-name').textContent = KA.queen;
$('btn-home').onclick = () => { initAudio(); sfx('click'); send({ t: 'toMenu' }); };
// 2.1 #11: every window opened from the menu has a ← back button to the menu
document.querySelectorAll('.overlay > .card').forEach(card => {
  const ov = card.parentElement; if (['menu', 'login', 'defeat', 'mres', 'surrender'].includes(ov.id) || card.querySelector('.back-btn')) return;
  const b = document.createElement('button'); b.className = 'back-btn'; b.textContent = '←'; b.title = KA.back || '';
  b.onclick = () => { closeOverlays(); if (S.joined) openDlg('menu'); };
  card.prepend(b);
});

// ---------------- 2.1 (#15): trade with / gift to one player from their town hall ----------------
function thBox() { // a small window of its own, so snapshots that redraw the side panel do not wipe the form
  let o = $('thdlg'); if (!o) { o = document.createElement('div'); o.id = 'thdlg'; o.className = 'overlay hidden'; o.innerHTML = '<div class="card th-card"><button class="x" id="th-x">✕</button><div id="th-body"></div></div>'; document.body.appendChild(o); $('th-x').onclick = () => o.classList.add('hidden'); o.onclick = (e) => { if (e.target === o) o.classList.add('hidden'); }; }
  o.classList.remove('hidden'); return $('th-body');
}
function tradeTo(id, name) {
  const R = ['f', 'w', 'g', 's'], o = (r) => R.map(k => `<option value="${k}"${k === r ? ' selected' : ''}>${KA.resIcon[k]} ${KA.res[k]}</option>`).join('');
  const box = thBox(); box.innerHTML = `<div class="th-form"><b>🤝 ${t('th.tradeWith', { n: esc(name) })}</b>
    <label>${KA.th.give} <input id="tr-gn" type="number" min="10" max="5000" value="100"><select id="tr-gr">${o('w')}</select></label>
    <label>${KA.th.want} <input id="tr-wn" type="number" min="10" max="5000" value="100"><select id="tr-wr">${o('g')}</select></label>
    <button id="tr-send" class="primary small">${KA.th.send}</button><span class="muted small">${KA.th.tradeRule}</span></div>`;
  $('tr-send').onclick = () => { send({ t: 'offer', to: id, gr: $('tr-gr').value, gn: +$('tr-gn').value, wr: $('tr-wr').value, wn: +$('tr-wn').value }); sfx('coins'); $('thdlg').classList.add('hidden'); };
}
function giftTo(id, name) {
  const tk = Object.entries(S.tokens || {}).filter(([, n]) => n > 0);
  const box = thBox();
  if (!tk.length) { box.innerHTML = `<div class="th-form"><b>🎁 ${t('th.giftTo', { n: esc(name) })}</b><span class="muted">${KA.th.noTokens}</span></div>`; return; }
  box.innerHTML = `<div class="th-form"><b>🎁 ${t('th.giftTo', { n: esc(name) })}</b><div class="th-gifts">${tk.map(([d, n]) => `<button data-gd="${d}"><img src="${decoIcon(d)}"><span>${esc(KA.blds[d] || d)} ×${n}</span></button>`).join('')}</div></div>`;
  box.querySelectorAll('[data-gd]').forEach(b => b.onclick = () => { if (confirm(t('th.giftSure', { d: KA.blds[b.dataset.gd] || b.dataset.gd, n: name }))) { send({ t: 'giftDeco', to: id, d: b.dataset.gd }); sfx('chest'); $('thdlg').classList.add('hidden'); } });
}
$('lvl-pill').onclick = () => { sfx('click'); openRewards(); };
R.beam = BAL.lighthouse; // 2.4: the renderer draws the beam where the server lights the map
setInterval(() => { for (const el of document.querySelectorAll('.srv-wipe[data-wipe]')) { const at = +el.dataset.wipe; if (at) el.textContent = t('srv.every', { d: (+el.dataset.days || 14) / 7 }) + ' · ' + t('srv.left', { t: fmtLong(at - Date.now()) }); } }, 1000); // 2.3: countdown under GEO 1
function fmtLong(ms) { ms = Math.max(0, ms); const d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5), m = Math.floor(ms % 36e5 / 6e4); return d ? t('srv.dhm', { d, h, m }) : h ? t('srv.hm', { h, m }) : t('srv.m', { m }); }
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
window.__S = S; window.__R = R; window.__dbg = { send: (m) => send(m), updatePanel, centerOn, setWeather, renderTypeBar, toast }; // for debugging
