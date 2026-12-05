import {tmpdir as osTmpdir} from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, readFile, rename, mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import * as fs from 'node:fs/promises';
import {createServer} from '../../server.mjs';
import {createGameRegistry} from '../../game/scripting/runtime.mjs';
import {reduceWorldEvents} from '../../public/world-protocol.mjs';
import {breakSave, readSave, savedText} from '../helpers/save-files.mjs';

async function start(t, saveFile = null, options = {}) {
  const server = await createServer({saveFile, random: () => 0.99, ...options});
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    server.closeAllConnections();
    await new Promise(r => server.close(r));
  };
  t.after(close);
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = async (route, data) => {
    const r = await fetch(origin + route, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(data),
    });
    return {status: r.status, data: await r.json()};
  };
  const state = async id => {
    const r = await fetch(`${origin}/api/state`, {headers: {'X-Session-Id': id}});
    assert.equal(r.status, 200);
    return r.json();
  };
  return {origin, post, state, close};
}
async function player(api, username = 'IdentityUser') {
  assert.equal(
    (await api.post('/api/account', {action: 'register', username, password: 'testpassword'})).status,
    201,
  );
  const login = await api.post('/api/account', {action: 'login', username, password: 'testpassword'});
  assert.equal(login.status, 200);
  const id = login.data.sessionId;
  assert.ok(id);
  assert.equal((await api.post('/api/character', {sessionId: id, classId: 1})).status, 200);
  assert.equal((await api.post('/api/appearance', {sessionId: id, gender: 0})).status, 200);
  return id;
}
async function save(t) {
  const dir = await mkdtemp(path.join(osTmpdir(), 'character-identity-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  return path.join(dir, 'save.json');
}
async function stream(t, api, id) {
  const controller = new AbortController();
  t.after(() => controller.abort());
  const response = await fetch(`${api.origin}/api/events`, {
    headers: {'X-Session-Id': id},
    signal: controller.signal,
  });
  assert.equal(response.status, 200);
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let buffer = '',
    state = {};
  return {
    get state() {
      return state;
    },
    async until(predicate) {
      for (let i = 0; i < 40; i++) {
        const packet = await this.next();
        if (predicate(state)) return {state, packet};
      }
      assert.fail('Expected streamed identity not received');
    },
    async next() {
      const timer = setTimeout(() => controller.abort(), 2000);
      try {
        for (;;) {
          const end = buffer.indexOf('\n\n');
          if (end >= 0) {
            const block = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const line = block.split('\n').find(v => v.startsWith('data: '));
            if (!line) continue;
            const p = JSON.parse(line.slice(6));
            state = p.snapshot ?? reduceWorldEvents(state, p.events);
            return p;
          }
          const {done, value} = await reader.read();
          assert.equal(done, false);
          buffer += decoder.decode(value, {stream: true});
        }
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

test('names survive restart and re-login; script name and user readers use distinct authoritative fields', async t => {
  const file = await save(t);
  let api = await start(t, file);
  const id = await player(api);
  assert.equal((await api.post('/api/identity', {sessionId: id, name: 'Red Fox'})).data.ok, true);
  const before = await api.state(id);
  await api.close();
  api = await start(t, file);
  assert.deepEqual((await api.state(id)).identity, before.identity);
  const other = await player(api, 'PersistentOther');
  assert.equal(
    (await api.post('/api/identity', {sessionId: other, name: 'rEd fOx'})).data.ok,
    false,
    'restart must retain name reservations',
  );
  const login = await api.post('/api/account', {
    action: 'login',
    username: 'IdentityUser',
    password: 'testpassword',
  });
  assert.equal(login.status, 200);
  const after = await api.state(login.data.sessionId);
  assert.deepEqual(after.identity, before.identity);
  for (const key of ['state', 'inventory', 'character', 'appearance'])
    assert.deepEqual(after[key], before[key]);
  const payload = readSave(file),
    record = payload.sessions.find(([sid]) => sid === login.data.sessionId)[1],
    registry = createGameRegistry({objects: []}),
    context = {playerId: 1, session: record};
  assert.equal(registry.get('GETPLAYERNAME')([1], context), 'Red Fox');
  assert.equal(registry.get('GETPLAYERUSER')([1], context), 'IdentityUser');
  await api.close();
  record.name = 123;
  const text = JSON.stringify(payload);
  await writeFile(file, text);
  await assert.rejects(createServer({saveFile: file}), /Invalid saved/);
  assert.equal(await readFile(file, 'utf8'), text, 'invalid named records must be preserved, not reset');
});

test('a committed name reaches its owner and map peers through targeted events without credentials', async t => {
  const api = await start(t),
    a = await player(api, 'FirstIdentity'),
    b = await player(api, 'OtherIdentity');
  const sa = await stream(t, api, a),
    sb = await stream(t, api, b);
  await sa.next();
  await sb.next();
  const self = sa.state.self;
  const named = await api.post('/api/identity', {sessionId: a, name: 'Red Fox'});
  assert.equal(named.status, 200);
  assert.equal(named.data.type, 'ack');
  assert.equal(named.data.ok, true);
  const own = await sa.until(s => s.identity?.name === 'Red Fox');
  assert.equal(Object.hasOwn(own.packet, 'snapshot'), false);
  assert.ok(own.packet.events.some(e => e.type === 'identity.update'));
  const peer = await sb.until(s => s.players.some(p => p.id === self && p.name === 'Red Fox'));
  assert.equal(Object.hasOwn(peer.packet, 'snapshot'), false);
  assert.equal(JSON.stringify(peer.state.players).includes('FirstIdentity'), false);
  assert.equal(JSON.stringify(peer.state.players).includes(a), false);
  assert.equal(JSON.stringify(peer.packet).includes('"tiles"'), false);
});

test('NPC names and character names held by logged-out accounts cannot be claimed, including case variants', async t => {
  const api = await start(t),
    a = await player(api, 'FirstIdentity'),
    b = await player(api, 'OtherIdentity');
  const npc = await api.post('/api/identity', {sessionId: a, name: 'gArAd'});
  assert.equal(npc.status, 200);
  assert.equal(npc.data.ok, false);
  const concurrent = await Promise.all(
    [a, b].map(sessionId => api.post('/api/identity', {sessionId, name: 'Red Fox'})),
  );
  assert.equal(
    concurrent.filter(r => r.status === 200 && r.data.ok).length,
    1,
    'only one concurrent claimant may win',
  );
  const winner = concurrent[0].data.ok ? a : b,
    loser = winner === a ? b : a;
  assert.equal((await api.post('/api/account', {action: 'logout', sessionId: winner})).status, 200);
  const duplicate = await api.post('/api/identity', {sessionId: loser, name: 'rEd fOx'});
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.data.ok, false);
  assert.deepEqual((await api.state(loser)).identity, {name: null, description: '', status: 0});
});

test('name selection rejects malformed/foreign requests and server recovers from corrupted save file', async t => {
  const file = await save(t),
    api = await start(t, file),
    a = await player(api, 'FirstIdentity'),
    b = await player(api, 'OtherIdentity');
  for (const data of [{name: 'A'}, {name: 'Red-Fox'}, {name: 123}, {name: 'Valid Name', sprite: 999}])
    assert.equal((await api.post('/api/identity', {sessionId: a, ...data})).status, 400);
  assert.equal((await api.post('/api/identity', {sessionId: 'missing', name: 'Valid Name'})).status, 404);
  assert.equal(
    (
      await fetch(api.origin + '/api/identity', {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Origin: 'https://foreign.example'},
        body: JSON.stringify({sessionId: a, name: 'Valid Name'}),
      })
    ).status,
    403,
  );
  // Corrupt the save file - server should recover by overwriting with valid state
  const before = await api.state(a);
  const dir = path.dirname(file);
  const tmp = path.join(dir, 'tmp');
  await rm(tmp, {recursive: true, force: true});
  await mkdir(tmp);
  const tempFile = path.join(tmp, 'save.json');
  await writeFile(tempFile, '{}');
  await rename(tempFile, file);
  // Server overwrites corrupted save with current valid state
  const named = await api.post('/api/identity', {sessionId: a, name: 'Red Fox'});
  assert.equal(named.status, 200);
  assert.equal(named.data.ok, true);
  const after = await api.state(a);
  assert.deepEqual(after.identity, {name: 'Red Fox', description: '', status: 0});
  // Other player cannot claim the name
  assert.equal((await api.post('/api/identity', {sessionId: b, name: 'Red Fox'})).data.ok, false);
  assert.equal(
    (await api.post('/api/identity', {sessionId: a, name: 'Blue Fox'})).data.ok,
    false,
    'one name per character',
  );
  for (const key of ['state', 'inventory', 'bank', 'character', 'appearance'])
    assert.deepEqual(after[key], before[key]);
  // The save is whole again once the server stops (the journal is folded into a fresh base).
  await api.close();
  const payload = JSON.parse(await readFile(file, 'utf8'));
  assert.ok(payload.version === 1 && Array.isArray(payload.sessions));
});

test('served character controls include name selection and a public nearby-player roster', async t => {
  const api = await start(t),
    html = await (await fetch(api.origin + '/')).text();
  for (const id of ['identity-form', 'identity-name', 'identity-submit', 'traveler-name', 'inspect-body'])
    assert.ok(html.includes(`id="${id}"`), id);
});

test('one-time character naming is separate from login identity and preserves the entire traveler', async t => {
  const api = await start(t),
    id = await player(api),
    before = await api.state(id);
  const named = await api.post('/api/identity', {sessionId: id, name: '  9 Red  Fox_  '});
  assert.equal(named.status, 200);
  assert.equal(named.data.ok, true);
  const after = await api.state(id);
  assert.deepEqual(after.identity, {name: '9 Red  Fox_', description: '', status: 0});
  assert.deepEqual(after.account, before.account);
  for (const key of [
    'state',
    'inventory',
    'bank',
    'character',
    'appearance',
    'ordinaryDoors',
    'unlockedDoors',
  ])
    assert.deepEqual(after[key], before[key], key);
  const renameResult = await api.post('/api/identity', {sessionId: id, name: 'Another Name'});
  assert.equal(renameResult.status, 200);
  assert.equal(renameResult.data.ok, false);
  assert.deepEqual((await api.state(id)).identity, after.identity);
});
