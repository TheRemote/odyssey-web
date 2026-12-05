import test from 'node:test';
import assert from 'node:assert/strict';
import {start, player} from '../helpers/live-world.mjs';

test('real HTTP API serves maps and per-account players without exposing private exports', async t => {
  const api = await start(t),
    base = api.origin;
  const post = (path, body, headers = {}) =>
    fetch(base + path, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', ...headers},
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  let res = await fetch(base + '/api/maps');
  assert.equal(res.status, 200);
  const maps = await res.json();
  assert.equal(maps.length, 719); // the 1,520 original maps stitched into world maps (docs/world-merge.md; Shadecall Bog 384 is part of map 1; Small Clearing 516, Under the Water Fall 540 and The Lost City 525 of map 500)
  assert.equal(maps.find(m => m.id === 1).name, 'City of Crendale');
  const a = await player(t, api, 'Wanderer'),
    b = await player(t, api, 'Stayer');
  assert.notEqual(a.id, b.id);
  res = await fetch(`${base}/api/map?id=1`);
  const overworld = await res.json(); // compact world map: 12x12 chunks (docs/world-merge.md)
  assert.ok(overworld.chunks.length > 250 && overworld.chunks.every(c => c.tiles.length === 144));
  // Jumping to an original map number lands in its block (map 2 is a block of the overworld).
  assert.equal((await post('/api/jump', {sessionId: a.id, mapId: 3})).status, 200);
  assert.equal(a.session.state.mapId, 3);
  assert.notEqual(b.session.state.mapId, 3, "one player's jump never moves another");
  for (const mapId of [0, 3001, '2', null])
    assert.equal((await post('/api/jump', {sessionId: a.id, mapId})).status, 400);
  assert.equal((await post('/api/move', {sessionId: a.id, direction: 'diagonal'})).status, 400);
  assert.equal((await post('/api/move', {sessionId: 'missing', direction: 'up'})).status, 404);
  assert.equal((await post('/api/move', {sessionId: a.id, direction: 'up'})).status, 200);
  for (const path of [
    '/data/game/scripts.json',
    '/data/game/catalog.json',
    '/data/source/schema.sql',
    '/data/source/tables/Accounts.csv',
    '/data/source/maps/manifest.json',
    '/data/Accounts.csv',
    '/data/Accounts.json',
    '/data/game/npcs.json',
    '/data/NPCs.csv',
    '/data/Scripts.csv',
    '/server_schema.sql',
    '/tools/extract_maps',
    '/.saves/sessions.json',
    '/game/accounts/sessions.mjs',
    '/game/npcs/bank.mjs',
    '/data/game/monsters.json',
    '/.saves/pre-bank-backup.json',
    '/COMBAT_SOURCE_NOTES.md',
    '/maps-raw/manifest.json',
    '/data/source/game/maps/map_0001.json',
    '/assets/../data/Accounts.csv',
    '/assets/%2e%2e%2fdata%2fAccounts.csv',
  ])
    assert.equal((await fetch(base + path)).status, 404, path);
  res = await fetch(base + '/assets/tiles_rsc.png');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  for (const name of ['interface', 'inventory', 'stats', 'InterfaceLights', 'menu']) {
    res = await fetch(`${base}/assets/hd/${name}@4x.webp`);
    assert.equal(res.status, 200, name);
    assert.equal(res.headers.get('content-type'), 'image/webp');
    assert.equal(
      Buffer.from(await res.arrayBuffer())
        .subarray(8, 12)
        .toString(),
      'WEBP',
      name,
    );
  }
  for (const bad of [
    '/assets/hd/tiles@4x.webp',
    '/assets/hd/interface@2x.webp',
    '/assets/hd/interface@4x.webp.bak',
  ])
    assert.equal((await fetch(base + bad)).status, 404, bad);
  // The session goes in a header, never the address (addresses end up in proxy access logs).
  assert.equal((await fetch(base + '/api/state?sessionId=' + a.id)).status, 404);
  assert.equal((await fetch(base + '/api/state', {headers: {'X-Session-Id': a.id}})).status, 200);
  assert.equal((await post('/api/move', '{')).status, 400);
  assert.equal((await post('/api/move', {padding: 'x'.repeat(5000)})).status, 413);
  assert.equal(
    (await post('/api/move', {sessionId: a.id, direction: 'up'}, {Origin: 'https://evil.example'})).status,
    403,
  );
  assert.equal(
    (await post('/api/session', {})).status,
    404,
    'players log in with an account; there are no anonymous sessions',
  );
});

test('behind a trusted local proxy the client address is the last X-Forwarded-For entry', async t => {
  const {createServer} = await import('../../server.mjs');
  const make = async trustProxy => {
    const server = await createServer({devJump: true, joinGame: false, exposeInternals: true, trustProxy});
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    t.after(
      () =>
        new Promise(r => {
          server.closeAllConnections();
          server.close(r);
        }),
    );
    return {server, origin: `http://127.0.0.1:${server.address().port}`};
  };
  const login = async (origin, xff, username) => {
    await fetch(origin + '/api/account', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({action: 'register', username, password: 'pw-secret'}),
    });
    const r = await fetch(origin + '/api/account', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Forwarded-For': xff},
      body: JSON.stringify({action: 'login', username, password: 'pw-secret'}),
    });
    const id = (await r.json()).sessionId;
    // The address is recorded when the event stream connects (GetPlayerIP).
    const controller = new AbortController();
    t.after(() => controller.abort());
    await fetch(`${origin}/api/events`, {
      headers: {'X-Session-Id': id, 'X-Forwarded-For': xff},
      signal: controller.signal,
    });
    return id;
  };
  const trusted = await make(true),
    plain = await make(false);
  const a = await login(trusted.origin, '6.6.6.6, 203.0.113.9', 'proxyuser1');
  assert.equal(
    trusted.server.internals.sessions.get(a).ip,
    '203.0.113.9',
    'the address the proxy added, not a forged earlier entry',
  );
  const b = await login(plain.origin, '203.0.113.9', 'proxyuser2');
  assert.equal(
    plain.server.internals.sessions.get(b).ip,
    '127.0.0.1',
    'without trustProxy the header is ignored',
  );
});

test('map music streams byte ranges and revalidates (a replaced track reaches everyone)', async t => {
  const {createServer} = await import('../../server.mjs');
  const server = await createServer({devJump: true, joinGame: false});
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(
    () =>
      new Promise(r => {
        server.closeAllConnections();
        server.close(r);
      }),
  );
  const origin = `http://127.0.0.1:${server.address().port}`;
  const whole = await fetch(origin + '/music/mus2.opus');
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  assert.match(whole.headers.get('cache-control'), /no-cache/);
  const etag = whole.headers.get('etag');
  assert.ok(etag);
  const size = Number(whole.headers.get('content-length'));
  await whole.arrayBuffer();
  const part = await fetch(origin + '/music/mus2.opus', {headers: {Range: 'bytes=100-199'}});
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 100-199/${size}`);
  assert.equal((await part.arrayBuffer()).byteLength, 100);
  const tail = await fetch(origin + '/music/mus2.opus', {headers: {Range: 'bytes=-10'}});
  assert.equal(tail.status, 206);
  assert.equal((await tail.arrayBuffer()).byteLength, 10);
  assert.equal(
    (await fetch(origin + '/music/mus2.opus', {headers: {Range: `bytes=${size + 5}-`}})).status,
    416,
  );
  assert.equal(
    (await fetch(origin + '/music/mus2.opus', {headers: {'If-None-Match': etag}})).status,
    304,
    'an unchanged track revalidates without downloading',
  );
  assert.equal((await fetch(origin + '/music/mus99.opus')).status, 404);
  assert.equal(whole.headers.get('content-type'), 'audio/ogg');
});
