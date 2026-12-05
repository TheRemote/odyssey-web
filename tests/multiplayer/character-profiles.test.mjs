import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from '../../server.mjs';
import {reduceWorldEvents} from '../../public/world-protocol.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {breakSave, readSave, savedText} from '../helpers/save-files.mjs';

async function start(t, saveFile = null) {
  const server = await createServer({devJump: true, saveFile, random: () => 0.99});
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
    async expectNoChat(ms = 250) {
      const timer = setTimeout(() => controller.abort(), ms);
      try {
        for (;;) {
          await this.next();
          assert.equal(state.inspection ?? null, null, 'inspection leaked before commit');
        }
      } catch (error) {
        if (error.name !== 'AbortError') throw error;
      } finally {
        clearTimeout(timer);
      }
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
      for (let i = 0; i < 40; i++) {
        const packet = await this.next();
        if (test(state)) return {packet, state};
      }
      assert.fail('Public message was not delivered');
    },
  };
}

test('old absent descriptions load without writes and malformed present descriptions fail closed', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'profile-validation-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const file = path.join(dir, 'save.json'),
    api = await start(t, file);
  await player(api, 'ProfileValid', 'Validate Fox', 1);
  await api.close();
  const original = await fs.readFile(file, 'utf8'),
    payload = JSON.parse(original);
  assert.equal(Object.hasOwn(payload.sessions[0][1], 'description'), false);
  const loaded = await createServer({devJump: true, saveFile: file});
  await new Promise(r => loaded.close(r));
  assert.equal(await fs.readFile(file, 'utf8'), original);
  for (const description of [null, 123, {}, 'x'.repeat(256), 'tab\t']) {
    const bad = structuredClone(payload);
    bad.sessions[0][1].description = description;
    const raw = JSON.stringify(bad);
    await fs.writeFile(file, raw);
    await assert.rejects(createServer({devJump: true, saveFile: file}), /Invalid saved session/);
    assert.equal(await fs.readFile(file, 'utf8'), raw);
  }
});

test('description and look boundaries reject malformed input without altering text', async t => {
  const api = await start(t),
    a = await player(api, 'ProfileBounds', 'Bounds Fox', 1),
    s = await stream(t, api, a);
  await s.next();
  for (const description of ['', null, 123, 'x'.repeat(256), 'tab\t', 'é'])
    assert.equal((await api.post('/api/description', {sessionId: a, description})).status, 400);
  assert.equal(
    (await api.post('/api/description', {sessionId: a, description: 'x'.repeat(255)})).data.ok,
    true,
  );
  assert.equal(
    (await api.post('/api/description', {sessionId: a, description: 'forged', name: 'Other'})).status,
    400,
  );
  for (const playerId of [0, 81, 1.5, '1', null])
    assert.equal((await api.post('/api/look', {sessionId: a, playerId})).status, 400);
  assert.equal((await api.post('/api/look', {sessionId: a, playerId: 80})).data.ok, false);
  assert.equal((await api.state(a)).identity.description.length, 255);
});

test('failed profile save rolls back text and can be retried', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'profile-rollback-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const file = path.join(dir, 'save.json'),
    api = await start(t, file),
    a = await player(api, 'ProfileRollback', 'Rollback Fox', 1),
    s = await stream(t, api, a);
  await s.next();
  await api.post('/api/description', {sessionId: a, description: 'Old text'});
  let restore = breakSave(file);
  const original = console.error;
  t.mock.method(console, 'error', (...args) => {
    if (args[0]?.code !== 'EISDIR') original(...args);
  });
  const failed = await api.post('/api/description', {sessionId: a, description: 'UNCOMMITTED_DESCRIPTION'});
  restore();
  assert.equal(failed.status, 500);
  assert.equal((await api.state(a)).identity.description, 'Old text');
  await new Promise(r => setTimeout(r, 5));
  restore = breakSave(file);
  const look = await api.post('/api/look', {sessionId: a, playerId: 1});
  restore();
  assert.equal(look.status, 500);
  await s.expectNoChat();
  const resumed = await stream(t, api, a);
  await resumed.next();
  assert.equal((await api.post('/api/description', {sessionId: a, description: 'New text'})).data.ok, true);
  assert.equal((await api.state(a)).identity.description, 'New text');
  assert.equal(savedText(file).includes('UNCOMMITTED_DESCRIPTION'), false);
});

test('profile controls are served with a description editor and inspection result', async t => {
  const api = await start(t),
    html = await (await fetch(api.origin + '/')).text();
  for (const id of ['description-form', 'description-text', 'description-submit', 'inspection-result'])
    assert.ok(html.includes(`id="${id}"`), id);
});

test('inspection runs unchanged CLICKPLAYER and delivers the description only to its requester', async t => {
  const api = await start(t),
    a = await player(api, 'InspectQA_A', 'Inspect Red', 1),
    b = await player(api, 'InspectQA_B', 'Inspect Blue', 1);
  const sa = await stream(t, api, a),
    sb = await stream(t, api, b);
  await sa.next();
  await sb.next();
  const text = '<img src=x onerror=alert(1)> A quiet traveler.';
  assert.equal((await api.post('/api/description', {sessionId: b, description: text})).data.ok, true);
  const state = await api.state(a),
    target = state.players.find(p => p.name === 'Inspect Blue');
  assert.ok(target);
  assert.equal(Object.hasOwn(target, 'description'), false, 'descriptions are not roster broadcasts');
  const sent = await api.post('/api/look', {sessionId: a, playerId: target.id});
  assert.equal(sent.status, 200);
  assert.equal(sent.data.ok, true);
  assert.equal(sent.data.type, 'ack');
  const {packet, state: seen} = await sa.until(s => s.inspection?.name === 'Inspect Blue');
  assert.equal(seen.inspection.description, text);
  assert.ok(packet.events.some(e => e.type === 'player.inspect'));
  const wire = JSON.stringify(packet);
  for (const secret of [a, b, 'InspectQA_A', 'InspectQA_B']) assert.equal(wire.includes(secret), false);
  assert.equal((await api.state(b)).inspection, null);
  assert.equal((await api.state(a)).inspection, null, 'inspection is not an HTTP snapshot archive');
});

test('description edits preserve exact text and persist without changing the character', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'character-description-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const file = path.join(dir, 'save.json');
  const api = await start(t, file),
    id = await player(api, 'DescriptionQA', 'Desc Red', 1),
    s = await stream(t, api, id);
  await s.next();
  const before = await api.state(id),
    text = '  A traveler. <b>Literal</b>  ';
  const r = await api.post('/api/description', {sessionId: id, description: text});
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, true);
  assert.equal(r.data.type, 'ack');
  const current = await api.state(id);
  assert.equal(current.identity.description, text);
  for (const key of ['state', 'inventory', 'bank', 'character', 'appearance'])
    assert.deepEqual(current[key], before[key]);
  await api.close();
  const resumed = await start(t, file);
  assert.equal((await resumed.state(id)).identity.description, text);
});
