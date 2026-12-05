// Session tokens stay out of addresses (and so out of proxy access logs): GETs name the session
// in the X-Session-Id header, and the event stream opens with a one-time ticket. The client
// connection reconnects after an error with a fresh ticket each time.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {start, player} from '../helpers/live-world.mjs';
import {WorldConnection} from '../../public/world-connection.mjs';

const openStream = (origin, query) =>
  new Promise(resolve => {
    const req = http.get(`${origin}/api/events?${query}`, res => {
      res.destroy();
      resolve(res.statusCode);
    });
    req.on('error', () => resolve(0));
  });

test('GETs by X-Session-Id header; the event stream by a one-time ticket', async t => {
  const api = await start(t);
  const p = await player(t, api, 'Tokened');
  const get = (path, id) => fetch(api.origin + path, {headers: {'X-Session-Id': id}});
  assert.equal((await get('/api/quests', p.id)).status, 200, 'header names the session');
  assert.equal((await get('/api/state', p.id)).status, 200);
  assert.equal(
    (await get('/api/quests', '00000000-0000-4000-8000-000000000000')).status,
    404,
    'an unknown session is refused',
  );
  const {status, data} = await api.post('/api/stream-ticket', {sessionId: p.id});
  assert.equal(status, 200);
  assert.match(data.ticket, /^[0-9a-f-]{36}$/);
  assert.notEqual(data.ticket, p.id, 'the ticket is not the session token');
  assert.equal(await openStream(api.origin, `ticket=${data.ticket}`), 200, 'the ticket opens the stream');
  assert.equal(await openStream(api.origin, `ticket=${data.ticket}`), 401, 'only once');
  assert.equal(await openStream(api.origin, 'ticket=nope'), 401);
  assert.equal(
    (await api.post('/api/stream-ticket', {sessionId: '00000000-0000-4000-8000-000000000000'})).status,
    404,
  );
  assert.equal((await api.post('/api/stream-ticket', {sessionId: p.id, extra: 1})).status, 400);
});

test('the connection opens its stream with a ticket and, after an error, reconnects with a new one', async () => {
  const opened = [],
    sources = [],
    timers = [];
  let n = 0;
  const c = new WorldConnection({
    loadMap: async () => {},
    accept: () => {},
    status: () => {},
    ticket: async id => `t${++n}-${id}`,
    later: (f, ms) => timers.push([f, ms]),
    open: url => {
      opened.push(url);
      const s = {
        addEventListener: () => {},
        close() {
          s.closed = true;
        },
      };
      sources.push(s);
      return s;
    },
  });
  c.connect('sess');
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(opened, ['/api/events?ticket=t1-sess&greet=1']);
  assert.ok(!opened[0].includes('sessionId'), 'no session token in the address');
  sources[0].onerror();
  assert.equal(sources[0].closed, true, 'the spent stream is closed, not retried as is');
  assert.equal(timers.length, 1);
  assert.equal(timers[0][1], 1000);
  timers[0][0]();
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(opened.at(-1), '/api/events?ticket=t2-sess', 'a fresh ticket, no second greeting');
  // A session that has ended: the ticket request is refused and the player is logged out.
  const statuses = [];
  const d = new WorldConnection({
    loadMap: async () => {},
    accept: () => {},
    status: s => statuses.push(s),
    ticket: async () => {
      const e = new Error('Session expired.');
      e.status = 404;
      throw e;
    },
    open: () => assert.fail('no stream'),
  });
  d.connect('gone');
  await new Promise(r => setTimeout(r, 0));
  assert.equal(statuses.at(-1), 'logged-out');
});

test('new accounts are limited to 5 an hour per address (behind the proxy, loopback included)', async t => {
  const api = await start(t, {trustProxy: true});
  const register = (name, ip) =>
    fetch(api.origin + '/api/account', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Forwarded-For': ip},
      body: JSON.stringify({action: 'register', username: name, password: 'pw-secret'}),
    }).then(r => r.status);
  for (let i = 0; i < 5; i++)
    assert.equal(await register(`limit${i}x${Date.now() % 1000}`, '203.0.113.9'), 201);
  assert.equal(
    await register(`limitz${Date.now() % 1000}`, '203.0.113.9'),
    429,
    'the sixth from that address',
  );
  assert.equal(
    await register(`other${Date.now() % 1000}`, '198.51.100.4'),
    201,
    'another address is not affected',
  );
  for (let i = 0; i < 5; i++)
    assert.equal(await register(`local${i}x${Date.now() % 1000}`, '127.0.0.1'), 201);
  assert.equal(
    await register(`localz${Date.now() % 1000}`, '127.0.0.1'),
    429,
    'behind the proxy, loopback is the proxy: limited like anyone',
  );
});

test('a player sending far more requests than play needs is refused for a moment', async t => {
  const api = await start(t);
  const p = await player(t, api, 'Hasty');
  const statuses = [];
  for (let i = 0; i < 140; i++)
    statuses.push((await api.post('/api/info', {sessionId: p.id, topic: 'ping'})).status);
  assert.ok(
    statuses.slice(0, 110).every(s => s === 200),
    'a burst of over 100 is fine',
  );
  assert.ok(statuses.includes(429), 'beyond the burst the requests are refused');
  await new Promise(r => setTimeout(r, 600));
  assert.equal(
    (await api.post('/api/info', {sessionId: p.id, topic: 'ping'})).status,
    200,
    'and allowed again shortly after',
  );
});

test('a large inspector save is read only for staff named in the header', async t => {
  const api = await start(t);
  const p = await player(t, api, 'Bulky');
  const big = JSON.stringify({sessionId: p.id, kind: 'maps', id: 1, record: {pad: 'x'.repeat(700000)}});
  // Refused mid-upload: a 413, or the connection reset while the body is still being sent.
  const send = headers =>
    fetch(api.origin + '/api/inspector/save', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', ...headers},
      body: big,
    }).then(
      r => r.status,
      () => 413,
    );
  // (Staff first: a refused upload cuts its connection, which the next request may reuse.)
  api.internals.sessions.get(p.id).access = 1;
  assert.equal(await send({'X-Session-Id': p.id}), 400, 'staff: read in full, then the record is checked');
  api.internals.sessions.get(p.id).access = 0;
  assert.equal(await send({'X-Session-Id': p.id}), 413, 'a player is not staff');
  assert.equal(await send({}), 413, 'no header: held to 512 KB');
});
