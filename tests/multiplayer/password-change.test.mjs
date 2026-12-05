import {tmpdir as osTmpdir} from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, readFile, rename, mkdir} from 'node:fs/promises';
import path from 'node:path';
import {createServer} from '../../server.mjs';
import {breakSave, readSave, savedText} from '../helpers/save-files.mjs';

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

test('password controls and their validator module are served together', async t => {
  const api = await start(t, null),
    html = await (await fetch(api.origin + '/')).text();
  for (const id of [
    'password-change-form',
    'password-current',
    'password-new',
    'password-confirm',
    'password-submit',
    'password-feedback',
  ])
    assert.ok(html.includes(`id="${id}"`), id);
  assert.equal((await fetch(api.origin + '/password-change.mjs')).status, 200);
});

test('password change closes every owner stream only after durable commit; another account stays valid', async t => {
  const api = await start(t, await save(t));
  await api.post('/api/account', {action: 'register', ...credentials});
  const id = (await api.post('/api/account', {action: 'login', ...credentials})).data.sessionId;
  await api.post('/api/account', {
    action: 'register',
    username: 'OtherPasswordQA',
    password: 'OtherPassword',
  });
  const other = (
    await api.post('/api/account', {action: 'login', username: 'OtherPasswordQA', password: 'OtherPassword'})
  ).data.sessionId;
  const streams = [];
  for (let i = 0; i < 2; i++) {
    const c = new AbortController();
    t.after(() => c.abort());
    const r = await fetch(`${api.origin}/api/events`, {headers: {'X-Session-Id': id}, signal: c.signal});
    assert.equal(r.status, 200);
    const reader = r.body.getReader();
    await reader.read();
    streams.push({reader, c});
  }
  assert.equal(
    (
      await api.post('/api/account', {
        action: 'password',
        sessionId: id,
        currentPassword: 'wrong',
        newPassword: 'Replacement',
      })
    ).status,
    401,
  );
  assert.equal((await api.state(id)).status, 200);
  assert.equal(
    (
      await api.post('/api/account', {
        action: 'password',
        sessionId: id,
        currentPassword: credentials.password,
        newPassword: 'Replacement',
      })
    ).status,
    200,
  );
  for (const {reader, c} of streams) {
    let text = '';
    const timer = setTimeout(() => c.abort(), 1500);
    try {
      for (;;) {
        const {value, done} = await reader.read();
        if (done) break;
        text += new TextDecoder().decode(value);
      }
    } finally {
      clearTimeout(timer);
    }
    assert.match(text, /auth-expired/);
    assert.equal(text.includes('Replacement'), false);
    assert.equal(text.includes(credentials.password), false);
  }
  assert.equal((await api.state(other)).status, 200);
  assert.equal((await api.state(id)).status, 404);
});

test('failed password commit preserves old credentials and the usable token; retry succeeds', async t => {
  const file = await save(t),
    api = await start(t, file);
  await api.post('/api/account', {action: 'register', ...credentials});
  const id = (await api.post('/api/account', {action: 'login', ...credentials})).data.sessionId;
  const before = readSave(file);
  const restore = breakSave(file);
  const original = console.error;
  t.mock.method(console, 'error', (...args) => {
    if (args[0]?.code !== 'EISDIR') original(...args);
  });
  const failed = await api.post('/api/account', {
    action: 'password',
    sessionId: id,
    currentPassword: credentials.password,
    newPassword: 'Replacement',
  });
  assert.equal(failed.status, 500);
  restore();
  assert.equal((await api.state(id)).status, 200);
  assert.equal(
    (
      await api.post('/api/account', {
        action: 'login',
        username: credentials.username,
        password: 'Replacement',
      })
    ).status,
    401,
  );
  assert.equal((await api.state(id)).status, 200);
  const current = readSave(file);
  assert.equal(
    current.metadata.accounts.accounts.travelerqa.passwordHash,
    before.metadata.accounts.accounts.travelerqa.passwordHash,
  );
  assert.equal(
    (
      await api.post('/api/account', {
        action: 'password',
        sessionId: id,
        currentPassword: credentials.password,
        newPassword: 'Replacement',
      })
    ).status,
    200,
  );
  assert.equal((await api.post('/api/account', {action: 'login', ...credentials})).status, 401);
  assert.equal(
    (
      await api.post('/api/account', {
        action: 'login',
        username: credentials.username,
        password: 'Replacement',
      })
    ).status,
    200,
  );
});

test('authenticated password change revokes the old token and preserves the entire traveler', async t => {
  const file = await save(t),
    api = await start(t, file);
  assert.equal((await api.post('/api/account', {action: 'register', ...credentials})).status, 201);
  const id = (await api.post('/api/account', {action: 'login', ...credentials})).data.sessionId;
  const controller = new AbortController();
  t.after(() => controller.abort());
  assert.equal(
    (await fetch(`${api.origin}/api/events`, {headers: {'X-Session-Id': id}, signal: controller.signal}))
      .status,
    200,
  );
  for (const [route, data] of [
    ['character', {classId: 1}],
    ['appearance', {gender: 0}],
    ['identity', {name: 'Password Fox'}],
    ['description', {description: 'The same traveler.'}],
    ['jump', {mapId: 1}],
  ])
    assert.equal((await api.post('/api/' + route, {sessionId: id, ...data})).status, 200);
  const before = (await api.state(id)).data;
  const changed = await api.post('/api/account', {
    action: 'password',
    sessionId: id,
    currentPassword: credentials.password,
    newPassword: 'NewPassword456',
  });
  assert.equal(changed.status, 200);
  assert.equal(changed.data.ok, true);
  assert.equal((await api.state(id)).status, 404);
  assert.equal((await api.post('/api/account', {action: 'login', ...credentials})).status, 401);
  const controller2 = new AbortController();
  t.after(() => controller2.abort());
  const streamResp = await fetch(`${api.origin}/api/events`, {
    headers: {'X-Session-Id': id},
    signal: controller2.signal,
  });
  assert.ok([404, 409].includes(streamResp.status));
  const login = await api.post('/api/account', {
    action: 'login',
    username: credentials.username,
    password: 'NewPassword456',
  });
  assert.equal(login.status, 200);
  const after = (await api.state(login.data.sessionId)).data;
  for (const key of ['state', 'character', 'inventory', 'bank', 'appearance'])
    assert.deepEqual(after[key], before[key], key);
  // Identity is kept; only the new-adventurer status (2) ends with the old session, as in the original.
  assert.deepEqual(after.identity, {...before.identity, status: 0});
  assert.equal(before.identity.status, 2);
  await api.close();
  const resumed = await start(t, file);
  assert.equal((await resumed.post('/api/account', {action: 'login', ...credentials})).status, 401);
  assert.equal(
    (
      await resumed.post('/api/account', {
        action: 'login',
        username: credentials.username,
        password: 'NewPassword456',
      })
    ).status,
    200,
  );
});
