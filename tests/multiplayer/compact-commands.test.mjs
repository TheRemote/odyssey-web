import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from '../../server.mjs';

test('live move returns only a compact commit acknowledgement, not a world snapshot', async t => {
  const server = await createServer({devJump: true});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const controller = new AbortController();
  t.after(() => {
    controller.abort();
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  });
  const post = async (route, body) => {
    const r = await fetch(origin + route, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(body),
    });
    assert.equal(r.status, 200);
    return r.json();
  };
  const username = `t${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const register = await fetch(origin + '/api/account', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({action: 'register', username, password: 'password123'}),
  });
  assert.equal(register.status, 201);
  const login = await fetch(origin + '/api/account', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({action: 'login', username, password: 'password123'}),
  });
  assert.equal(login.status, 200);
  const {sessionId} = await login.json();
  await fetch(origin + '/api/jump', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({sessionId, mapId: 5}),
  });
  const stream = await fetch(origin + `/api/events`, {
    headers: {'X-Session-Id': sessionId},
    signal: controller.signal,
  });
  assert.equal(stream.status, 200);
  const moved = await fetch(origin + '/api/move', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({sessionId, direction: 'down'}),
  });
  const movedData = await moved.json();
  assert.equal(Object.hasOwn(movedData, 'state'), false, 'move must not return player/map/HUD state');
  assert.equal(movedData.type, 'ack');
  assert.equal(movedData.ok, true);
  assert.ok(Number.isInteger(movedData.commandId));
  assert.ok(Number.isInteger(movedData.revision));
  assert.equal(typeof movedData.worldEpoch, 'string');
  assert.deepEqual(Object.keys(movedData).sort(), [
    'commandId',
    'event',
    'ok',
    'revision',
    'type',
    'worldEpoch',
  ]);
  assert.ok(Buffer.byteLength(JSON.stringify(movedData)) < 220);
});
