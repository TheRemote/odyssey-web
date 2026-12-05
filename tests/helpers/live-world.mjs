// Shared harness for tests against the real live server: accounts, characters
// and an open event stream per player, as the browser client uses them.
import {createServer} from '../../server.mjs';
import {readFileSync} from 'node:fs';

// World merge (docs/world-merge.md): an original map position in world coordinates,
// as {mapId, x, y}. Tests written against the original maps place players with it.
const legacy = JSON.parse(readFileSync(new URL('../../data/game/legacy.json', import.meta.url), 'utf8')).maps;
export function at(map, x = 0, y = 0) {
  const l = legacy[map];
  return l ? {mapId: l.map, x: l.x + x, y: l.y + y} : {mapId: map, x, y};
} // other numbers: blank maps

export async function start(t, options = {}) {
  const server = await createServer({
    random: () => 0.9,
    exposeInternals: true,
    joinGame: false,
    devJump: true,
    ...options,
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  let closed = false;
  const stop = () =>
    closed
      ? Promise.resolve()
      : new Promise(r => {
          closed = true;
          server.closeAllConnections();
          server.close(r);
        });
  t.after(stop);
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = async (route, body) => {
    const r = await fetch(origin + route, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(body),
    });
    return {status: r.status, data: await r.json()};
  };
  return {origin, post, internals: server.internals, stop};
}

// Registers (or logs back in), picks a class and name, and joins the world.
export async function player(
  t,
  api,
  name,
  {classId = 1, username = `t${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`, register = true} = {},
) {
  if (register) await api.post('/api/account', {action: 'register', username, password: 'pw-secret'});
  const login = await api.post('/api/account', {action: 'login', username, password: 'pw-secret'});
  if (login.status !== 200) throw new Error(`login failed: ${JSON.stringify(login.data)}`);
  const id = login.data.sessionId;
  if (register) {
    await api.post('/api/character', {sessionId: id, classId});
    await api.post('/api/appearance', {sessionId: id, gender: 0});
    await api.post('/api/identity', {sessionId: id, name});
  }
  const controller = new AbortController();
  t.after(() => controller.abort());
  const response = await fetch(`${api.origin}/api/events`, {
    headers: {'X-Session-Id': id},
    signal: controller.signal,
  });
  const reader = response.body.getReader(),
    decoder = new TextDecoder(),
    events = [];
  let buffer = '';
  (async () => {
    try {
      for (;;) {
        const {done, value} = await reader.read();
        if (done) return;
        buffer += decoder.decode(value);
        let i;
        while ((i = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, i);
          buffer = buffer.slice(i + 2);
          const line = block.split('\n').find(l => l.startsWith('data: '));
          if (line)
            try {
              const d = JSON.parse(line.slice(6));
              events.push(...(d.events ?? [d]));
            } catch {}
        }
      }
    } catch {}
  })();
  await settle();
  const session = api.internals.sessions.get(id);
  const notices = () =>
    events
      .flatMap(e => (e.type === 'notice' ? [e.notice] : e.type === 'command.result' ? (e.notices ?? []) : []))
      .filter(n => n?.text)
      .map(n => n.text);
  return {id, username, session, events, notices, disconnect: () => controller.abort()};
}

export const settle = (ms = 250) => new Promise(r => setTimeout(r, ms));
// Waits until check() is true (polled), up to `timeout` ms: for a result that arrives through the
// live world's ticks or stream, which a fixed wait sometimes missed on a busy machine.
export async function until(check, {timeout = 5000, every = 20} = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    let ok = false;
    try {
      ok = await check();
    } catch {}
    if (ok) return true;
    if (Date.now() > end) return false;
    await new Promise(r => setTimeout(r, every));
  }
}
