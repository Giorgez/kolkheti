// Entry point for cPanel "Application Manager" (Phusion Passenger).
// Passenger may run several copies of this file and stop them when idle, but a game world must be ONE
// always-running process. So this file starts the real game server once, as a background process on a
// private local port, and simply forwards every web request to it.
const http = require('http');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const GAME_PORT = +process.env.GAME_PORT || 39271, HOST = '127.0.0.1';
const SERVER = path.join(__dirname, 'server', 'server.js');

function alive() {
  return new Promise((resolve) => {
    const q = http.get({ host: HOST, port: GAME_PORT, path: '/status', timeout: 1500 }, (r) => { r.resume(); resolve(r.statusCode === 200); });
    q.on('error', () => resolve(false)); q.on('timeout', () => { q.destroy(); resolve(false); });
  });
}
let starting = null;
async function ensureGame() {
  if (await alive()) return;
  if (!starting) starting = (async () => {
    const log = fs.openSync(path.join(__dirname, 'server', 'game.log'), 'a');
    const child = spawn(process.execPath, [SERVER], {
      cwd: path.dirname(SERVER), detached: true, stdio: ['ignore', log, log],
      env: { ...process.env, PORT: String(GAME_PORT), HOST },
    });
    child.unref();
    for (let i = 0; i < 60 && !(await alive()); i++) await new Promise((r) => setTimeout(r, 250));
  })().finally(() => { starting = null; });
  await starting;
}

function forward(req, res, body) {
  return new Promise((resolve) => {
    const headers = { ...req.headers, 'x-real-ip': req.headers['x-real-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || '' };
    const p = http.request({ host: HOST, port: GAME_PORT, method: req.method, path: req.url, headers }, (r) => {
      res.writeHead(r.statusCode, r.headers); r.pipe(res); resolve(true);
    });
    p.on('error', () => resolve(false));
    p.end(body);
  });
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    const body = Buffer.concat(chunks);
    if (await forward(req, res, body)) return;
    await ensureGame(); // game server not running yet (first visit, crash, reboot): start it and retry
    if (await forward(req, res, body)) return;
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Game server is starting, refresh in a few seconds.');
  });
});
// pass WebSocket upgrades straight through to the game server (works where the host allows it)
server.on('upgrade', (req, socket, head) => {
  const up = require('net').connect(GAME_PORT, HOST, () => {
    up.write(`${req.method} ${req.url} HTTP/1.1\r\n` + Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n') + '\r\n\r\n');
    if (head && head.length) up.write(head);
    socket.pipe(up).pipe(socket);
  });
  up.on('error', () => socket.destroy()); socket.on('error', () => up.destroy());
});
server.listen(+process.env.PORT || 3000);
ensureGame();
