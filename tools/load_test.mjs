// Load test: N players join a copy of the world and walk around Crendale (half running) for a
// while; prints CPU, event-loop delay and stream throughput. Profile with --cpu-prof.
//   N=60 SECONDS=20 ODYSSEY_VERIFY_COMMITS=0 node tools/load_test.mjs <dir with sessions-content.json>
// (ODYSSEY_VERIFY_COMMITS=0: the commit scope check tests turn on is off, as in production.)
import path from 'node:path';
import {createServer} from '../server.mjs';
import {performance, monitorEventLoopDelay} from 'node:perf_hooks';
const N = Number(process.env.N ?? 60),
  SECONDS = Number(process.env.SECONDS ?? 25);
const server = await createServer({
  joinGame: false,
  exposeInternals: true,
  devJump: true,
  saveFile: path.join(path.resolve(process.argv[2] ?? '.saves/work/load'), 'sessions.json'),
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const post = async (route, body) => {
  const r = await fetch(origin + route, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body),
  });
  return {status: r.status, data: await r.json().catch(() => null)};
};
const players = [];
let bytes = 0;
const t0 = performance.now();
for (let i = 0; i < N; i++) {
  const username = `load${i}x${Date.now() % 100000}`;
  await post('/api/account', {action: 'register', username, password: 'pw-secret'});
  const login = await post('/api/account', {action: 'login', username, password: 'pw-secret'});
  const id = login.data.sessionId;
  await post('/api/character', {sessionId: id, classId: 1 + (i % 4)});
  await post('/api/appearance', {sessionId: id, gender: 0});
  await post('/api/identity', {sessionId: id, name: `Load${i}`});
  const ctl = new AbortController();
  const res = await fetch(`${origin}/api/events`, {headers: {'X-Session-Id': id}, signal: ctl.signal});
  const reader = res.body.getReader();
  (async () => {
    try {
      for (;;) {
        const {done, value} = await reader.read();
        if (done) return;
        bytes += value.length;
      }
    } catch {}
  })();
  players.push({id, ctl});
}
const joined = performance.now();
// spread them around Crendale on the Overworld
for (const [i, p] of players.entries())
  await post('/api/jump', {
    sessionId: p.id,
    mapId: 1,
    x: 110 + (i % 12) * 2,
    y: 92 + Math.floor(i / 12) * 2,
  }).catch(() => {});
const h = monitorEventLoopDelay({resolution: 10});
h.enable();
const dirs = ['up', 'down', 'left', 'right'];
let moves = 0,
  ok = 0;
const tEnd = performance.now() + SECONDS * 1000;
const cpu0 = process.cpuUsage();
const w0 = performance.now();
bytes = 0;
await Promise.all(
  players.map(async (p, i) => {
    while (performance.now() < tEnd) {
      const r = await post('/api/move', {
        sessionId: p.id,
        direction: dirs[(Math.random() * 4) | 0],
        running: i % 2 === 0,
      });
      moves++;
      if (r.status === 200) ok++;
      await new Promise(r => setTimeout(r, 250));
    }
  }),
);
const wall = (performance.now() - w0) / 1000,
  cpu = process.cpuUsage(cpu0);
h.disable();
console.log(
  JSON.stringify({
    N,
    joinSeconds: ((joined - t0) / 1000).toFixed(1),
    wall: wall.toFixed(1),
    moves,
    ok,
    cpuPct: (((cpu.user + cpu.system) / 1e6 / wall) * 100).toFixed(1),
    loopP50: (h.percentile(50) / 1e6).toFixed(1),
    loopP99: (h.percentile(99) / 1e6).toFixed(1),
    loopMax: (h.max / 1e6).toFixed(1),
    streamKBps: (bytes / 1024 / wall).toFixed(0),
    rssMB: Math.round(process.memoryUsage().rss / 1e6),
  }),
);
const perf = server.internals.perf ?? server.internals.ctx?.perf;
if (perf?.totals)
  console.log('PERF', JSON.stringify([...perf.totals].sort((a, b) => b[1].total - a[1].total).slice(0, 15)));
for (const p of players) p.ctl.abort();
process.exit(0);
