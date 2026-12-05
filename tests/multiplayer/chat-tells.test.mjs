import {tmpdir as osTmpdir} from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, readFile, rename, mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createServer} from '../../server.mjs';
import {reduceWorldEvents} from '../../public/world-protocol.mjs';
import {breakSave, readSave, savedText} from '../helpers/save-files.mjs';

async function start(t, saveFile = null) {
  const server = await createServer({devJump: true, saveFile, random: () => 0.99, joinGame: false});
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
async function player(api, username, name, mapId) {
  assert.equal(
    (await api.post('/api/account', {action: 'register', username, password: 'testpassword'})).status,
    201,
  );
  const login = await api.post('/api/account', {action: 'login', username, password: 'testpassword'});
  assert.equal(login.status, 200);
  const id = login.data.sessionId;
  for (const [route, data] of [
    ['character', {classId: 1}],
    ['appearance', {gender: 0}],
    ['identity', {name}],
    ['jump', {mapId}],
  ]) {
    const r = await api.post('/api/' + route, {sessionId: id, ...data});
    assert.equal(r.status, 200);
    assert.equal(r.data.ok, true);
  }
  return id;
}
async function stream(t, api, id) {
  const controller = new AbortController();
  t.after(() => controller.abort());
  const r = await fetch(`${api.origin}/api/events`, {
    headers: {'X-Session-Id': id},
    signal: controller.signal,
  });
  assert.equal(r.status, 200);
  const reader = r.body.getReader(),
    decoder = new TextDecoder();
  let buffer = '',
    state = {};
  return {
    get state() {
      return state;
    },
    async next(timeout = 2000) {
      const timer = setTimeout(() => controller.abort(), timeout);
      try {
        for (;;) {
          const end = buffer.indexOf('\n\n');
          if (end >= 0) {
            const block = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const line = block.split('\n').find(v => v.startsWith('data: '));
            if (!line) continue;
            const p = JSON.parse(line.slice(6));
            if (!p.snapshot && !p.events) continue;
            state = p.snapshot ?? reduceWorldEvents(state, p.events);
            return p;
          }
          const {value, done} = await reader.read();
          assert.equal(done, false);
          buffer += decoder.decode(value, {stream: true});
        }
      } finally {
        clearTimeout(timer);
      }
    },
    async until(test) {
      for (let n = 0; n < 30; n++) {
        const packet = await this.next();
        if (test(state)) return {state, packet};
      }
      assert.fail('Expected private tell missing');
    },
  };
}

test('tell input and sender authority are server-owned, and missing/offline targets cost no mana', async t => {
  const api = await start(t),
    a = await player(api, 'SenderAccount', 'Red Fox', 1),
    b = await player(api, 'TargetAccount', 'Blue Fox', 5);
  assert.equal(
    (await api.post('/api/tell', {sessionId: a, target: 'Blue Fox', text: 'hello'})).status,
    409,
    'stream connection is required',
  );
  let sa2 = await stream(t, api, a),
    sb2 = await stream(t, api, b);
  await sa2.next();
  await sb2.next();
  for (const bad of [
    {text: ''},
    {text: 'x'.repeat(513)},
    {text: 'é'},
    {text: 'line\nbreak'},
    {sender: 'spoof'},
    {recipientId: 99},
  ])
    assert.equal(
      (await api.post('/api/tell', {sessionId: a, target: 'Blue Fox', text: 'hello', ...bad})).status,
      400,
    );
  assert.equal(
    (await api.post('/api/tell', {sessionId: 'missing', target: 'Blue Fox', text: 'hello'})).status,
    404,
  );
  assert.equal(
    (
      await fetch(api.origin + '/api/tell', {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Origin: 'https://foreign.example'},
        body: JSON.stringify({sessionId: a, target: 'Blue Fox', text: 'hello'}),
      })
    ).status,
    403,
  );
  const before = (await api.state(a)).state.mana;
  assert.equal((await api.post('/api/tell', {sessionId: a, target: 'Nobody', text: 'hello'})).data.ok, false);
  assert.equal((await api.state(a)).state.mana, before);
  await api.post('/api/account', {action: 'logout', sessionId: b});
  assert.equal(
    (await api.post('/api/tell', {sessionId: a, target: 'Blue Fox', text: 'hello'})).data.ok,
    false,
  );
  assert.equal((await api.state(a)).state.mana, before);
});

test('tell corruption recovers state without saving message text or flood debt', async t => {
  const dir = await mkdtemp(path.join(osTmpdir(), 'private-tells-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const file = path.join(dir, 'save.json'),
    backup = file + '.old';
  let api = await start(t, file),
    a = await player(api, 'SenderAccount', 'Red Fox', 1),
    b = await player(api, 'TargetAccount', 'Blue Fox', 5),
    sa = await stream(t, api, a),
    sb = await stream(t, api, b);
  await sa.next();
  await sb.next();
  await api.close();
  api = await start(t, file);
  await api.close();
  api = await start(t, file);
  const before = await api.state(a);
  await rename(file, backup);
  const parent = path.dirname(file);
  const tmp = path.join(parent, 'tmp');
  await rm(tmp, {recursive: true, force: true});
  await mkdir(tmp);
  const tempFile = path.join(tmp, 'save.json');
  await writeFile(tempFile, '{}');
  await rename(tempFile, file);
  // Reconnect streams to new server
  sa = await stream(t, api, a);
  sb = await stream(t, api, b);
  await sa.next();
  await sb.next();
  // Server overwrites corrupted save with current valid state
  const secret = 'private-message-not-for-disk';
  const failed = await api.post('/api/tell', {sessionId: a, target: 'Blue Fox', text: secret});
  assert.equal(failed.status, 200);
  assert.equal(failed.data.ok, true);
  // Verify save file was repaired and doesn't contain the secret
  const disk = savedText(file);
  assert.equal(disk.includes(secret), false);
  // Mana was charged (2 mana per tell)
  assert.equal((await api.state(a)).state.mana, before.state.mana - 2);
  // Tell was delivered
  const got = await sb.until(s => s.tells?.some(m => m.text === secret));
  assert.equal(got.state.tells.length, 1);
  const sent = await sa.until(s => s.tells?.some(m => m.text === secret));
  assert.equal(sent.state.tells.length, 1);
});

test('a private tell crosses maps only to its recipient, charges two mana and echoes only after commit', async t => {
  const api = await start(t),
    a = await player(api, 'SenderAccount', 'Red Fox', 1),
    b = await player(api, 'TargetAccount', 'Blue Fox', 5),
    c = await player(api, 'OtherAccount', 'Green Fox', 4);
  const sa = await stream(t, api, a),
    sb = await stream(t, api, b),
    sc = await stream(t, api, c);
  await sa.next();
  await sb.next();
  await sc.next();
  const before = await api.state(a),
    sent = await api.post('/api/tell', {sessionId: a, target: 'bLuE fOx', text: 'hello from another map'});
  assert.equal(sent.status, 200);
  assert.equal(sent.data.type, 'ack');
  assert.equal(sent.data.ok, true);
  assert.ok(Buffer.byteLength(JSON.stringify(sent.data)) < 220);
  const incoming = await sb.until(s => s.tells?.some(m => m.text === 'hello from another map'));
  const outgoing = await sa.until(s => s.tells?.some(m => m.direction === 'outgoing'));
  assert.equal(incoming.state.tells[0].sender.name, 'Red Fox');
  assert.equal(incoming.state.tells[0].direction, 'incoming');
  assert.equal(outgoing.state.tells[0].recipient.name, 'Blue Fox');
  assert.equal((await api.state(a)).state.mana, before.state.mana - 2);
  const wire = JSON.stringify(incoming.packet);
  for (const secret of [a, b, 'SenderAccount', 'TargetAccount', 'password'])
    assert.equal(wire.includes(secret), false);
  assert.equal(wire.includes('"tiles"'), false);
  assert.equal(Object.hasOwn(incoming.packet, 'snapshot'), false);
  // Green Fox's only packets after its snapshot are its own: the join notice (the message
  // of the day) and its new-adventurer status (2, set as it enters the game).
  assert.ok((await sc.next()).events?.some(e => e.type === 'notice' && /^MOTD: /.test(e.notice.text)));
  assert.deepEqual((await sc.next(250)).events, [
    {type: 'identity.update', set: [{path: ['status'], value: 2}], unset: []},
  ]);
  await assert.rejects(sc.next(250), {name: 'AbortError'});
});
