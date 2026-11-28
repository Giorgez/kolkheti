// v1.5: custom games — rooms, start, four modes, results, separate worlds, titles
import { Game } from '../server/game.js';
import { Matches } from '../server/matches.js';
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const pub = new Game(4242);
const acc = (n) => pub.addPlayer(n, 'tok_' + n);
const [a, b, c, d] = ['ana', 'beka', 'gio', 'dato'].map(acc);
const M = new Matches({ max: 3 });
const run = (r, sec) => { for (let i = 0; i < sec * 10; i++) { r.game.tick(0.1); if (i % 10 === 9 && r.state === 'run') M.secondTick(r); } };

// lobby
const pubN = pub.ents.size;
let r = M.create(a, { mode: 'conquest', region: 'imereti', slots: 3, pass: 'xy' }).room;
ok(r && r.code.length === 6 && r.players.length === 1, 'room created with an invite code');
ok(M.join(b, r.code, 'no').err === 'mPass' && M.join(b, r.code, 'xy').room === r, 'password checked, second player joins');
ok(M.create(b, {}).err === 'mInRoom', 'one room at a time');
ok(M.start(a).err === 'mNotReady', 'host waits until everyone is ready');
M.me(b, { ready: true, color: r.players[0].color }); ok(r.players[1].color !== r.players[0].color, 'colours stay unique');
ok(M.list().some(x => x.id === r.id && x.lock), 'room shows in the list (locked)');
const s = M.start(a); ok(s.room && r.state === 'run' && r.game !== pub, 'match starts in its own world');
const g = r.game, ma = g.players.get(r.byAcc.get(a.id)), mb = g.players.get(r.byAcc.get(b.id));
ok(ma && mb && g.townHall(ma) && g.townHall(mb) && ma.protUntil === 0, 'both players spawned, no newcomer protection');
ok(pub.ents.size === pubN && !pub.players.has(-99) && [...g.players.values()].filter(x => !x.sys).length === 2, 'public world untouched');
ok(g.opts.maxPop === 200 && g.wx.k === 'clear', 'room settings applied, clear sky');
run(r, 3);
// conquest: b loses the town hall
g.cmdSurrender(mb); run(r, 2);
ok(r.state === 'over' && r.results.rows.find(x => x.name === 'ana').won && !r.results.rows.find(x => x.name === 'beka').won, 'conquest: last town standing wins');
ok(a.cgWins === 1 && a.cgWeek === 1 && !a.matchId && !b.matchId, 'win counted on the account, players free again');

// king of the hill (teams)
r = M.create(c, { mode: 'hill', region: 'kakheti', teams: true, time: 20 }).room; M.join(d, r.code); M.me(d, { ready: true, team: 2 }); M.me(c, { team: 1 });
ok(M.start(c).room && r.hill, `hill placed at ${r.hill}`);
const mc = r.game.players.get(r.byAcc.get(c.id));
const sw = r.game.createUnit(mc, 'swordsman', r.hill[0] + 0.5, r.hill[1] + 0.5); sw.stance = 1;
r.holds['t' + mc.team] = 238; run(r, 3);
ok(r.state === 'over' && r.results.rows.find(x => x.name === 'gio').won, 'king of the hill: holding it alone wins');

// timed score
r = M.create(a, { mode: 'score', region: 'samegrelo' }).room; M.join(b, r.code); M.me(b, { ready: true }); M.start(a);
const sa = r.game.players.get(r.byAcc.get(a.id)); sa.res.g += 5000; r.until = Date.now() - 1; run(r, 1);
ok(r.state === 'over' && r.results.why === 'time' && r.results.rows.find(x => x.name === 'ana').won, 'timed score: best score wins at the end');

// survive the boss (alone)
r = M.create(c, { mode: 'boss', region: 'imereti' }).room;
ok(M.start(c).room && r.game.boss && r.bossK, `boss mode starts alone (${r.bossK})`);
const bg = r.game; bg.boss.lordDown = 1; run(r, 2);
ok(r.state === 'over' && r.results.rows[0].won && r.results.why === 'bossBeaten', 'killing the commander wins');

// limits and separation
const r1 = M.create(a, { mode: 'boss' }).room; M.start(a); const r2 = M.create(b, { mode: 'boss' }).room; M.start(b); M.max = 2; const r3 = M.create(d, { mode: 'boss' }).room;
ok(M.start(d).err === 'mFull', 'at most MAX_MATCHES running');
ok(r1.game !== r2.game && r1.game.ents !== r2.game.ents, 'every match is its own world');
M.close(r1.id); ok(!M.rooms.has(r1.id) && !a.matchId, 'admin can close a match');
// performance: public + 2 matches
const t0 = performance.now(); for (let i = 0; i < 100; i++) { pub.tick(0.1); r2.game.tick(0.1); } const ms = (performance.now() - t0) / 100;
ok(ms < 40, `public world + match tick ${ms.toFixed(1)} ms`);
