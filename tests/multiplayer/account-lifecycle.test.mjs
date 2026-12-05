import {tmpdir as osTmpdir} from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, readFile, rename, mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createServer} from '../../server.mjs';
import {savedText} from '../helpers/save-files.mjs';

async function start(t, saveFile, options = {}) {
  const server = await createServer({devJump: true, saveFile, random: () => 0.99, ...options});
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
    return {status: r.status, data: await r.json()};
  };
  return {origin, post, state, close};
}
async function save(t) {
  const dir = await mkdtemp(path.join(osTmpdir(), 'account-lifecycle-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  return path.join(dir, 'save.json');
}
const credentials = {username: 'TravelerQA', password: 'Password123'};

test('expired connected account tokens are revoked atomically and their streams are closed', async t => {
  const file = await save(t),
    api = await start(t, file);
  await api.post('/api/account', {action: 'register', ...credentials});
  const id = (await api.post('/api/account', {action: 'login', ...credentials})).data.sessionId;
  await api.post('/api/character', {sessionId: id, classId: 1});
  await api.post('/api/appearance', {sessionId: id, gender: 0});
  const controller = new AbortController();
  t.after(() => controller.abort());
  const response = await fetch(`${api.origin}/api/events`, {
    headers: {'X-Session-Id': id},
    signal: controller.signal,
  });
  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  await reader.read();
  t.mock.timers.enable({apis: ['Date'], now: Date.now() + 30 * 24 * 60 * 60 * 1000 + 1000});
  assert.equal((await api.state(id)).status, 404);
  const timer = setTimeout(() => controller.abort(), 1000);
  let text = '';
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      text += new TextDecoder().decode(value);
    }
  } finally {
    clearTimeout(timer);
  }
  assert.match(text, /auth-expired/);
  t.mock.timers.reset(); // Account engine's captured clock stays real during this server TTL test.
  const login = await api.post('/api/account', {action: 'login', ...credentials});
  assert.equal(login.status, 200);
  assert.equal(
    (await api.state(login.data.sessionId)).data.character.classId,
    1,
    'expiry must preserve account progress',
  );
});

test('re-login revokes the old connected stream only after successful authentication', async t => {
  const api = await start(t, null);
  await api.post('/api/account', {action: 'register', ...credentials});
  const id = (await api.post('/api/account', {action: 'login', ...credentials})).data.sessionId;
  await api.post('/api/character', {sessionId: id, classId: 1});
  await api.post('/api/appearance', {sessionId: id, gender: 0});
  const controller = new AbortController();
  t.after(() => controller.abort());
  const response = await fetch(`${api.origin}/api/events`, {
    headers: {'X-Session-Id': id},
    signal: controller.signal,
  });
  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  await reader.read();
  const before = (await api.state(id)).data;
  assert.equal(
    (await api.post('/api/account', {action: 'login', ...credentials, password: 'incorrect'})).status,
    401,
  );
  assert.equal((await api.state(id)).status, 200);
  const next = await api.post('/api/account', {action: 'login', ...credentials});
  assert.equal(next.status, 200);
  assert.equal((await api.state(id)).status, 404);
  let text = '';
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    text += new TextDecoder().decode(value);
  }
  assert.match(text, /auth-expired/);
  const after = (await api.state(next.data.sessionId)).data;
  assert.deepEqual(after.character, before.character);
  assert.deepEqual(after.inventory, before.inventory);
  assert.deepEqual(after.account, {username: credentials.username});
  assert.equal(JSON.stringify(after).includes('passwordHash'), false);
});

test('the served client offers login, registration and logout controls', async t => {
  const api = await start(t, null),
    html = await (await fetch(api.origin + '/')).text();
  for (const id of [
    'account-form',
    'account-username',
    'account-password',
    'account-login',
    'account-register',
    'account-logout',
  ])
    assert.ok(html.includes(`id="${id}"`), id);
});

test('account registration survives save corruption', async t => {
  const file = await save(t),
    api = await start(t, file),
    backup = file + '.old';
  await api.post('/api/account', {action: 'register', ...credentials});
  const id = (await api.post('/api/account', {action: 'login', ...credentials})).data.sessionId;
  await api.post('/api/character', {sessionId: id, classId: 2});
  await api.post('/api/appearance', {sessionId: id, gender: 0});
  await api.post('/api/jump', {sessionId: id, mapId: 5});
  const before = (await api.state(id)).data;
  // Corrupt save file - server session remains valid
  await rename(file, backup);
  const dir = path.dirname(file);
  const tmp = path.join(dir, 'tmp');
  await rm(tmp, {recursive: true, force: true});
  await mkdir(tmp);
  const tempFile = path.join(tmp, 'save.json');
  await writeFile(tempFile, '{}');
  await rename(tempFile, file);
  // Session remains valid (read-only endpoint doesn't require SSE)
  assert.equal((await api.state(id)).status, 200);
  assert.deepEqual((await api.state(id)).data.character, before.character);
});

test('account HTTP rejects malformed credentials, privilege fields, foreign origins and wrong passwords', async t => {
  const api = await start(t, null);
  assert.equal(
    (await api.post('/api/account', {action: 'register', ...credentials, access: 10})).status,
    400,
  );
  assert.equal((await api.post('/api/account', {action: 'register', ...credentials})).status, 201);
  const id = (await api.post('/api/account', {action: 'login', ...credentials})).data.sessionId;
  for (const invalid of [{username: {}}, {password: []}, {password: 'wrong'}]) {
    const result = await api.post('/api/account', {action: 'login', ...credentials, ...invalid});
    assert.ok([400, 401].includes(result.status));
    assert.equal((await api.state(id)).status, 200);
  }
  assert.equal(
    (
      await fetch(api.origin + '/api/account', {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Origin: 'https://foreign.example'},
        body: JSON.stringify({action: 'login', ...credentials}),
      })
    ).status,
    403,
  );
});

test('logout revokes a live stream but preserves character for the next login', async t => {
  const file = await save(t),
    api = await start(t, file);
  await api.post('/api/account', {action: 'register', ...credentials});
  const id = (await api.post('/api/account', {action: 'login', ...credentials})).data.sessionId;
  await api.post('/api/character', {sessionId: id, classId: 1});
  await api.post('/api/appearance', {sessionId: id, gender: 0});
  const before = (await api.state(id)).data;
  const controller = new AbortController();
  t.after(() => controller.abort());
  const response = await fetch(`${api.origin}/api/events`, {
    headers: {'X-Session-Id': id},
    signal: controller.signal,
  });
  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  await reader.read();
  assert.equal((await api.post('/api/account', {action: 'logout', sessionId: id})).status, 200);
  assert.equal((await api.state(id)).status, 404);
  let text = '';
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    text += new TextDecoder().decode(value);
  }
  assert.match(text, /auth-expired/);
  const next = (await api.post('/api/account', {action: 'login', ...credentials})).data.sessionId;
  assert.deepEqual((await api.state(next)).data.character, before.character);
});

test('account registration is durable before login; restart and re-login retain the whole player', async t => {
  const file = await save(t);
  let api = await start(t, file);
  assert.equal((await api.post('/api/account', {action: 'register', ...credentials})).status, 201);
  await api.close();
  api = await start(t, file);
  const login = await api.post('/api/account', {action: 'login', ...credentials});
  assert.equal(login.status, 200);
  const id = login.data.sessionId;
  assert.equal((await api.post('/api/character', {sessionId: id, classId: 2})).status, 200);
  assert.equal((await api.post('/api/appearance', {sessionId: id, gender: 1})).status, 200);
  assert.equal((await api.post('/api/jump', {sessionId: id, mapId: 5})).status, 200);
  const before = (await api.state(id)).data;
  await api.close();
  api = await start(t, file);
  assert.equal((await api.state(id)).status, 200, 'browser token survives restart');
  const next = await api.post('/api/account', {action: 'login', ...credentials});
  assert.equal(next.status, 200);
  assert.notEqual(next.data.sessionId, id);
  assert.equal((await api.state(id)).status, 404, 'old credential is revoked');
  const after = (await api.state(next.data.sessionId)).data;
  for (const key of ['state', 'inventory', 'bank', 'character', 'appearance'])
    assert.deepEqual(after[key], before[key], key);
  const disk = savedText(file);
  assert.ok(!disk.includes(credentials.password));
});
