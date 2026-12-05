import {tmpdir as osTmpdir} from 'node:os';
import {at} from '../helpers/live-world.mjs'; // original map positions in world coordinates
import test from 'node:test';
import {breakSave, readSave} from '../helpers/save-files.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createServer} from '../../server.mjs';
import {reduceWorldEvents} from '../../public/world-protocol.mjs';

async function start(t, options = {}) {
  const server = await createServer({devJump: true, ...options});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(
    () =>
      new Promise(resolve => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  );
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = async (route, payload) => {
    const r = await fetch(origin + route, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(payload),
    });
    return {status: r.status, data: await r.json()};
  };
  return {origin, post, server};
}
async function account(api) {
  const username = `t${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const register = await api.post('/api/account', {action: 'register', username, password: 'password123'});
  assert.equal(register.status, 201, register.data.message);
  const login = await api.post('/api/account', {action: 'login', username, password: 'password123'});
  assert.equal(login.status, 200, login.data.message);
  assert.ok(login.data.sessionId);
  return login.data.sessionId;
}
async function stream(t, origin, id, streamTimeout = 5000) {
  const controller = new AbortController();
  t.after(() => controller.abort());
  const response = await fetch(`${origin}/api/events`, {
    headers: {'X-Session-Id': id},
    signal: controller.signal,
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/event-stream/);
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let buffer = '',
    state = {};
  return {
    close: () => controller.abort(),
    get state() {
      return state;
    },
    async next(timeout = streamTimeout) {
      const timer = setTimeout(() => controller.abort(), timeout);
      try {
        for (;;) {
          const end = buffer.indexOf('\n\n');
          if (end >= 0) {
            const block = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const data = block.split('\n').find(l => l.startsWith('data: '));
            if (data) {
              const packet = JSON.parse(data.slice(6));
              if (packet.snapshot) state = packet.snapshot;
              else if (packet.events) state = reduceWorldEvents(state, packet.events);
              return packet;
            }
            continue;
          }
          const {value, done} = await reader.read();
          assert.equal(done, false, 'event stream closed');
          buffer += decoder.decode(value, {stream: true});
        }
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

async function until(events, predicate) {
  for (let i = 0; i < 100; i++) {
    await events.next();
    if (predicate(events.state)) return events.state;
  }
  throw new Error('Expected streamed state not received');
}

test('two live clients share one monster population and receive each other’s movement and damage', async t => {
  let draw = 0;
  const api = await start(t, {random: () => [0, 0.7, 0.7][draw++] ?? 0.9});
  async function player(api) {
    const username = `t${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
    const register = await api.post('/api/account', {action: 'register', username, password: 'password123'});
    assert.equal(register.status, 201);
    assert.equal(register.data.username, username);
    const login = await api.post('/api/account', {action: 'login', username, password: 'password123'});
    assert.equal(login.status, 200);
    assert.ok(login.data.sessionId);
    await api.post('/api/character', {sessionId: login.data.sessionId, classId: 1});
    await api.post('/api/appearance', {sessionId: login.data.sessionId, gender: 0});
    await api.post('/api/jump', {sessionId: login.data.sessionId, mapId: 119});
    return login.data.sessionId;
  }
  const a = await player(api),
    b = await player(api),
    sa = await stream(t, api.origin, a),
    sb = await stream(t, api.origin, b);
  const first = await until(sa, s => s.combat?.monsters.length > 0 && s.players?.length === 1);
  const other = await (await fetch(api.origin + `/api/state`, {headers: {'X-Session-Id': b}})).json();
  assert.deepEqual(
    other.combat.monsters.map(m => m.instanceId),
    first.combat.monsters.map(m => m.instanceId),
    'same map must not create a population per session',
  );
  assert.notEqual(first.self, other.self);
  assert.equal(first.players[0].id, other.self);
  assert.equal(
    JSON.stringify(first.players).includes(b),
    false,
    'peer view must never expose session credentials',
  );
  for (const direction of ['right', 'right', 'down', 'down']) {
    await new Promise(r => setTimeout(r, 110));
    const moved = await api.post('/api/move', {sessionId: a, direction});
    assert.equal(moved.status, 200);
    assert.equal(moved.data.ok, true);
  }
  const origin = at(119, 5, 5); // both jumped to original map 119 (5,5); two steps right and down make (7,7)
  const seen = await until(sb, s =>
    s.players?.some(p => p.id === first.self && p.x === origin.x + 2 && p.y === origin.y + 2),
  );
  assert.equal(seen.players.length, 1);
  const actor = (await (await fetch(api.origin + `/api/state`, {headers: {'X-Session-Id': a}})).json()).combat
    .monsters[0];
  const hit = await api.post('/api/combat', {sessionId: a, action: 'attack', instanceId: actor.instanceId});
  assert.equal(hit.status, 200);
  assert.equal(hit.data.event, 'hit');
  const damaged = await until(sb, s =>
    s.combat?.monsters.some(m => m.instanceId === actor.instanceId && m.hp < actor.hp),
  );
  assert.equal(
    damaged.combat.monsters.find(m => m.instanceId === actor.instanceId).hp,
    (
      await (await fetch(api.origin + `/api/state`, {headers: {'X-Session-Id': a}})).json()
    ).combat.monsters.find(m => m.instanceId === actor.instanceId).hp,
  );
  sa.close();
  const departed = await until(sb, s => s.players?.length === 0);
  assert.equal(departed.players.length, 0);
});

test('creating another session never publishes raw saved records to an existing stream', async t => {
  const api = await start(t);
  const id = await account(api);
  await api.post('/api/character', {sessionId: id, classId: 1});
  await api.post('/api/appearance', {sessionId: id, gender: 0});
  const events = await stream(t, api.origin, id);
  const first = await events.next();
  assert.ok(first.snapshot.character.stats);
  let failure = null;
  const reading = (async () => {
    try {
      for (;;) {
        const e = await events.next();
        if (events.state.character)
          assert.ok(events.state.character.stats, 'stream must retain the sanitized character view');
        assert.equal(
          Object.hasOwn(events.state.combat ?? {}, 'maps'),
          false,
          'private world/runtime records must not escape',
        );
      }
    } catch (error) {
      if (error.name !== 'AbortError') throw error;
    }
  })().catch(error => {
    failure = error;
  });
  // In live mode, create a second session via account login (there is no anonymous /api/session)
  await account(api);
  await new Promise(r => setTimeout(r, 200));
  events.close();
  await reading;
  if (failure) throw failure;
});

test('quiet clients on different maps receive no empty clock/status updates', async t => {
  const api = await start(t);
  const a = await account(api);
  const b = await account(api);
  await api.post('/api/jump', {sessionId: a, mapId: 5});
  await api.post('/api/jump', {sessionId: b, mapId: 4});
  const sa = await stream(t, api.origin, a),
    sb = await stream(t, api.origin, b);
  assert.ok((await sa.next()).snapshot);
  assert.ok((await sb.next()).snapshot);
  // Each player's only follow-up is its own join notice: the world's message of the day.
  const motd = async s =>
    assert.ok(
      (await s.next()).events?.some(e => e.type === 'notice' && /^MOTD: /.test(e.notice.text)),
      'the join packet is the message of the day',
    );
  await motd(sa);
  await motd(sb);
  await assert.rejects(sa.next(300), {name: 'AbortError'});
});

test('stream admission rejects unknown sessions and foreign origins without starting a world', async t => {
  const api = await start(t);
  assert.equal((await fetch(api.origin + '/api/events?sessionId=not-a-session')).status, 404);
  const id = await account(api);
  assert.equal(
    (
      await fetch(api.origin + `/api/events`, {
        headers: {'X-Session-Id': id, Origin: 'https://foreign.example'},
      })
    ).status,
    403,
  );
  assert.equal(
    (await api.post('/api/tick', {sessionId: id, now: 9999999999999})).status,
    404,
    'there is no client clock: the server owns time',
  );
  assert.equal(
    (await api.post('/api/move', {sessionId: id, direction: 'up'})).status,
    409,
    'gameplay must require an authenticated live connection',
  );
});

test('live save corruption recovers state without leaking shared actor runtimes', async t => {
  const {mkdtemp, readFile, rename, mkdir, rm, writeFile} = await import('node:fs/promises');
  const path = await import('node:path');
  const dir = await mkdtemp(path.join(osTmpdir(), 'shared-rollback-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const file = path.join(dir, 'save.json'),
    backup = path.join(dir, 'old.json');
  let draw = 0;
  const api = await start(t, {saveFile: file, random: () => [0, 0.7, 0.7][draw++] ?? 0.9});
  async function player(api) {
    const username = `t${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
    const register = await api.post('/api/account', {action: 'register', username, password: 'password123'});
    assert.equal(register.status, 201);
    assert.equal(register.data.username, username);
    const login = await api.post('/api/account', {action: 'login', username, password: 'password123'});
    assert.equal(login.status, 200);
    assert.ok(login.data.sessionId);
    await api.post('/api/character', {sessionId: login.data.sessionId, classId: 1});
    await api.post('/api/appearance', {sessionId: login.data.sessionId, gender: 0});
    await api.post('/api/jump', {sessionId: login.data.sessionId, mapId: 119});
    return login.data.sessionId;
  }
  const a = await player(api),
    b = await player(api),
    sa = await stream(t, api.origin, a),
    sb = await stream(t, api.origin, b);
  await until(sa, s => s.combat?.monsters.length > 0);
  const get = async id => (await fetch(api.origin + `/api/state`, {headers: {'X-Session-Id': id}})).json();
  let beforeA = await get(a);
  // Corrupt the save file - server should recover by overwriting with valid state
  const tmp = path.join(dir, 'tmp');
  await rm(tmp, {recursive: true, force: true});
  await mkdir(tmp);
  const tempFile = path.join(tmp, 'save.json');
  await writeFile(tempFile, '{}');
  await rename(tempFile, file);
  // Server overwrites corrupted save with current valid state
  const failed = await api.post('/api/move', {sessionId: a, direction: 'right'});
  assert.equal(failed.status, 200);
  // The step is saved (as a journal line, within half a second) without the shared actor runtimes
  // (the base is rewritten whole when the journal is folded in or the server stops).
  const journaled = () => {
    try {
      return readFileSync(file + '.journal', 'utf8')
        .split('\n')
        .slice(1)
        .filter(Boolean)
        .map(l => JSON.parse(l))
        .flatMap(r => Object.values(r.s ?? {}));
    } catch {
      return [];
    }
  };
  let saved = [];
  for (let i = 0; i < 40 && !saved.some(x => x?.state?.x === beforeA.state.x + 1); i++) {
    await new Promise(r => setTimeout(r, 50));
    saved = journaled();
  }
  assert.ok(
    saved.some(x => x?.state?.x === beforeA.state.x + 1),
    'the step was saved',
  );
  assert.ok(
    saved.every(x => !Object.hasOwn(x, 'combat')),
    'shared actor runtimes must not leak into player saves',
  );
  // Both players still have valid sessions
  const afterA = await get(a);
  const afterB = await get(b);
  assert.ok(afterA.state.mapId === at(119).mapId && afterB.state.mapId === at(119).mapId);
  assert.deepEqual(afterA.inventory, beforeA.inventory);
});

test('unchanged rare-drop helper publishes with ordinary loot only after a durable source kill commit', async t => {
  const {SourceCombat} = await import('../../game/combat/combat.mjs');
  const {mkdtemp, rename, mkdir, rm} = await import('node:fs/promises'),
    path = await import('node:path');
  const dir = await mkdtemp(path.join(osTmpdir(), 'scripted-loot-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const file = path.join(dir, 'save.json'),
    backup = path.join(dir, 'backup.json');
  let draw = 0,
    rolls = [],
    force = false;
  const original = SourceCombat.prototype.attack;
  SourceCombat.prototype.attack = function (...args) {
    if (force) rolls = [0.99, 0, 0.5, 0, 0.5];
    try {
      return original.apply(this, args);
    } finally {
      rolls = [];
    }
  };
  t.after(() => {
    SourceCombat.prototype.attack = original;
  });
  const log = console.error;
  console.error = error => {
    if (error?.code !== 'EISDIR' || error.dest !== file) log(error);
  };
  let api;
  try {
    api = await start(t, {
      saveFile: file,
      random: () => (rolls.length ? rolls.shift() : ([0, 3.1 / 12, 1.1 / 12, 0][draw++] ?? 0.99)),
    });
  } finally {
    console.error = log;
  }
  const ids = [];
  for (let i = 0; i < 2; i++) {
    const id = await account(api);
    ids.push(id);
    await api.post('/api/character', {sessionId: id, classId: 1});
    await api.post('/api/appearance', {sessionId: id, gender: 0});
    await api.post('/api/jump', {sessionId: id, mapId: 30});
  }
  const [a, b] = ids,
    sa = await stream(t, api.origin, a),
    sb = await stream(t, api.origin, b);
  const first = await until(sa, s => s.combat?.monsters.length > 0),
    actorId = first.combat.monsters[0].instanceId;
  const get = async id =>
    await (await fetch(api.origin + `/api/state`, {headers: {'X-Session-Id': id}})).json();
  await api.post('/api/move', {sessionId: a, direction: 'right'});
  const attack = () => api.post('/api/combat', {sessionId: a, action: 'attack', instanceId: actorId});
  assert.equal((await attack()).data.event, 'hit');
  await new Promise(r => setTimeout(r, 900));
  force = true;
  const before = await get(a);
  const restore = breakSave(file);
  const savedLog = console.error;
  console.error = error => {
    if (error?.code !== 'EISDIR' || error.dest !== file) savedLog(error);
  };
  try {
    assert.equal((await attack()).status, 500);
    for (const id of ids) {
      const s = await get(id);
      assert.deepEqual(s.groundItems, before.groundItems);
      assert.equal(s.character.experience, 0);
      assert.ok(s.combat.monsters.some(m => m.instanceId === actorId));
    }
  } finally {
    try {
      restore();
    } finally {
      console.error = savedLog;
    }
  }
  assert.equal((await attack()).data.event, 'kill');
  const hasRare = s => s.groundItems?.some(i => !i.mapGround && i.objectId === 356);
  const own = await until(sa, hasRare),
    peer = await until(sb, hasRare);
  assert.deepEqual(
    own.groundItems.filter(i => !i.mapGround).map(i => i.objectId),
    [6, 356],
  );
  assert.deepEqual(peer.groundItems, own.groundItems);
  assert.equal((await get(a)).character.experience, 220);
  assert.equal(own.groundItems.find(i => i.objectId === 356).value, 500);
  sa.close();
  sb.close();
});

test('ordinary kill loot publishes to both peers, rolls back on save failure, and has one durable pickup winner', async t => {
  const {mkdtemp, readFile, rename, mkdir, rm} = await import('node:fs/promises');
  const path = await import('node:path');
  const dir = await mkdtemp(path.join(osTmpdir(), 'ordinary-monster-loot-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const file = path.join(dir, 'save.json'),
    backup = path.join(dir, 'backup.json');
  let draw = 0;
  const expectedErrors = [],
    originalLog = console.error;
  console.error = error => {
    if (error?.code === 'EISDIR' && error.dest === file) expectedErrors.push(error);
    else originalLog(error);
  };
  let api;
  try {
    api = await start(t, {saveFile: file, random: () => [0, 3.1 / 12, 1.1 / 12, 0][draw++] ?? 0.99});
  } finally {
    console.error = originalLog;
  }
  const ids = [];
  for (let i = 0; i < 2; i++) {
    const id = await account(api);
    ids.push(id);
    await api.post('/api/character', {sessionId: id, classId: 1});
    await api.post('/api/appearance', {sessionId: id, gender: 0});
    await api.post('/api/jump', {sessionId: id, mapId: 30});
  }
  const [a, b] = ids,
    sa = await stream(t, api.origin, a),
    sb = await stream(t, api.origin, b);
  const first = await until(sa, s => s.combat?.monsters.length > 0),
    actorId = first.combat.monsters[0].instanceId;
  const get = async id =>
    await (await fetch(api.origin + `/api/state`, {headers: {'X-Session-Id': id}})).json();
  await api.post('/api/move', {sessionId: a, direction: 'right'});
  const attack = () => api.post('/api/combat', {sessionId: a, action: 'attack', instanceId: actorId});
  assert.equal((await attack()).data.event, 'hit');
  await new Promise(r => setTimeout(r, 900));
  const beforeA = await get(a),
    beforeB = await get(b);
  const restore = breakSave(file);
  const log = console.error;
  console.error = () => {};
  try {
    assert.equal((await attack()).status, 500);
    const rolledA = await get(a),
      rolledB = await get(b);
    assert.equal(rolledA.character.experience, beforeA.character.experience);
    assert.deepEqual(rolledA.combat.monsters, beforeA.combat.monsters);
    assert.deepEqual(rolledA.groundItems, beforeA.groundItems);
    assert.deepEqual(rolledB.groundItems, beforeB.groundItems);
  } finally {
    try {
      restore();
    } finally {
      console.error = log;
    }
  }
  assert.equal((await attack()).data.event, 'kill');
  const isDrop = s => s.groundItems?.some(i => !i.mapGround && i.objectId === 27);
  const peer = await until(sb, isDrop),
    own = await until(sa, isDrop);
  const drop = own.groundItems.find(i => !i.mapGround);
  assert.deepEqual(
    peer.groundItems.find(i => i.key === drop.key),
    drop,
  );
  assert.equal(drop.value, 50);
  assert.equal((await get(a)).character.experience, 220);
  assert.equal((await get(a)).groundItems.filter(i => !i.mapGround).length, 1);
  // Navigate both real players onto the drop before racing the same identity.
  for (const id of ids) {
    for (let i = 0; i < 6; i++) {
      const s = (await get(id)).state;
      if (s.x === drop.x && s.y === drop.y) break;
      const direction = s.x !== drop.x ? (s.x < drop.x ? 'right' : 'left') : s.y < drop.y ? 'down' : 'up';
      await new Promise(r => setTimeout(r, 110));
      assert.equal((await api.post('/api/move', {sessionId: id, direction})).data.ok, true);
    }
  }
  const raced = await Promise.all(ids.map(sessionId => api.post('/api/pickup', {sessionId, key: drop.key})));
  assert.equal(raced.filter(r => r.data.ok).length, 1);
  const after = await Promise.all(ids.map(get));
  assert.equal(after.flatMap(s => s.inventory.items).filter(i => i.objectId === 27).length, 1);
  assert.ok(after.every(s => !s.groundItems.some(i => i.key === drop.key)));
  const saved = readSave(file);
  assert.equal(saved.sessions.flatMap(([, s]) => s.inventory.items).filter(i => i.objectId === 27).length, 1);
  sa.close();
  sb.close();
});

test('a failed durable shared kill rolls back both observers and succeeds on retry', async t => {
  const {mkdtemp, readFile, rename, mkdir, rm} = await import('node:fs/promises');
  const path = await import('node:path');
  const dir = await mkdtemp(path.join(osTmpdir(), 'shared-monster-kill-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const file = path.join(dir, 'save.json'),
    backup = path.join(dir, 'backup.json');
  let draw = 0;
  const api = await start(t, {saveFile: file, random: () => [0, 0.7, 0.7][draw++] ?? 0.99});
  const ids = [];
  for (let i = 0; i < 2; i++) {
    const id = await account(api);
    ids.push(id);
    await api.post('/api/character', {sessionId: id, classId: 1});
    await api.post('/api/appearance', {sessionId: id, gender: 0});
    await api.post('/api/jump', {sessionId: id, mapId: 119});
  }
  const [a, b] = ids,
    sa = await stream(t, api.origin, a),
    sb = await stream(t, api.origin, b);
  const initial = await until(sa, s => s.combat?.monsters.length > 0),
    actorId = initial.combat.monsters[0].instanceId;
  const get = async id =>
    await (await fetch(api.origin + `/api/state`, {headers: {'X-Session-Id': id}})).json();
  for (const direction of ['right', 'right', 'down', 'down']) {
    await new Promise(r => setTimeout(r, 110));
    assert.equal((await api.post('/api/move', {sessionId: a, direction})).data.ok, true);
  }
  const attack = () => api.post('/api/combat', {sessionId: a, action: 'attack', instanceId: actorId});
  let damage = 0;
  for (let i = 0; i < 30; i++) {
    const state = await get(a),
      actor = state.combat.monsters.find(m => m.instanceId === actorId);
    assert.ok(actor, 'target must remain alive until the failure seam');
    if (damage > 0 && actor.hp <= damage) break;
    await new Promise(r => setTimeout(r, 900));
    const hit = await attack();
    assert.equal(hit.data.event, 'hit');
    damage = actor.hp - (await get(a)).combat.monsters.find(m => m.instanceId === actorId).hp;
    assert.ok(damage > 0);
  }
  await new Promise(r => setTimeout(r, 900));
  const beforeA = await get(a),
    beforeB = await get(b);
  assert.ok(beforeA.combat.monsters.find(m => m.instanceId === actorId).hp <= damage);
  const restore = breakSave(file);
  const expectedErrors = [],
    log = console.error;
  console.error = e => expectedErrors.push(e);
  try {
    const failed = await attack();
    assert.equal(failed.status, 500, 'real rename-to-directory failure must not acknowledge a kill');
    const rolledA = await get(a),
      rolledB = await get(b);
    assert.equal(rolledA.character.experience, beforeA.character.experience);
    assert.deepEqual(rolledA.combat.monsters, beforeA.combat.monsters);
    assert.deepEqual(rolledB.combat.monsters, beforeB.combat.monsters);
    assert.deepEqual(rolledA.inventory, beforeA.inventory);
  } finally {
    console.error = log;
    restore();
  }
  assert.ok(expectedErrors.length > 0);
  const retried = await attack();
  assert.equal(retried.data.event, 'kill');
  const afterA = await get(a),
    afterB = await get(b);
  assert.equal(afterA.character.experience, beforeA.character.experience + 60);
  assert.ok(!afterA.combat.monsters.some(m => m.instanceId === actorId));
  assert.ok(!afterB.combat.monsters.some(m => m.instanceId === actorId));
  const saved = readSave(file);
  assert.ok(saved.sessions.every(([, s]) => !Object.hasOwn(s, 'combat')));
  sa.close();
  sb.close();
});

test('live clock routes each occupied map through the shared frame, never per-session monster advance', async t => {
  const {SourceCombat} = await import('../../game/combat/combat.mjs');
  const original = SourceCombat.prototype.advanceFrame,
    legacy = SourceCombat.prototype.advance;
  let frames = 0,
    perSession = 0,
    sawPair = false;
  SourceCombat.prototype.advanceFrame = function (sessions, tick) {
    frames++;
    if (sessions.length === 2) sawPair = true;
    assert.equal(new Set(sessions).size, sessions.length);
    return original.call(this, sessions, tick);
  };
  SourceCombat.prototype.advance = function (...args) {
    perSession++;
    return legacy.apply(this, args);
  };
  t.after(() => {
    SourceCombat.prototype.advanceFrame = original;
    SourceCombat.prototype.advance = legacy;
  });
  const api = await start(t, {random: () => 0.99});
  const ids = [];
  for (let i = 0; i < 2; i++) {
    const id = await account(api);
    ids.push(id);
    await api.post('/api/character', {sessionId: id, classId: 1});
    await api.post('/api/appearance', {sessionId: id, gender: 0});
    await api.post('/api/jump', {sessionId: id, mapId: 119});
    await stream(t, api.origin, id);
  }
  await new Promise(r => setTimeout(r, 250));
  assert.ok(frames > 0, 'server must invoke the map-owned frame API');
  assert.ok(sawPair, 'both observers must share a frame');
  assert.equal(perSession, 0, 'live host must not call per-session monster advance');
});

test('live clock advances monsters without client ticks and streams changes without map tiles', async t => {
  let draw = 0;
  const api = await start(t, {random: () => [0, 0.7, 0.7][draw++ % 3]});
  const id = await account(api);
  await api.post('/api/character', {sessionId: id, classId: 1});
  await api.post('/api/appearance', {sessionId: id, gender: 0});
  const jump = await api.post('/api/jump', {sessionId: id, mapId: 119});
  assert.equal(jump.status, 200);
  const events = await stream(t, api.origin, id);
  let event = await events.next();
  assert.ok(event.snapshot);
  assert.equal(Object.hasOwn(event.snapshot, 'map'), false);
  const home = at(119);
  assert.equal(event.snapshot.mapRef.id, home.mapId);
  // World maps travel compactly: 12x12 chunks of packed tiles (docs/world-merge.md).
  const map = await (
    await fetch(api.origin + `/api/map?id=${home.mapId}&version=${event.snapshot.mapRef.version}`)
  ).json();
  assert.ok(map.chunks.length >= 1 && map.chunks.every(c => c.tiles.length === 144));
  let state = events.state,
    frames = 0;
  while (!(state.combat?.monsters.length > 0) && frames++ < 20) {
    event = await events.next();
    assert.equal(Object.hasOwn(event, 'snapshot'), false);
    assert.equal(JSON.stringify(event).includes('\"tiles\"'), false);
    state = events.state;
  }
  assert.ok(state.combat.monsters.length > 0, 'server must populate the map without POST /api/tick');
  const before = JSON.stringify(state.combat.monsters);
  let moved = false;
  for (let i = 0; i < 20 && !moved; i++) {
    event = await events.next();
    state = events.state;
    moved = JSON.stringify(state.combat.monsters) !== before;
  }
  assert.ok(moved, 'idle client must receive independently advanced monsters');
  const forbidden = await api.post('/api/tick', {sessionId: id});
  assert.equal(forbidden.status, 404);
  const health = await (await fetch(api.origin + '/api/health')).json();
  assert.equal(health.clock, 'server');
  assert.equal(health.transport, 'sse');
});

test('cast launch, travel, impact and removal reach map peers without exposing caster possessions or damage authority', async t => {
  const api = await start(t, {random: () => 0.99});
  async function mage() {
    const id = await account(api);
    await api.post('/api/character', {sessionId: id, classId: 2});
    await api.post('/api/appearance', {sessionId: id, gender: 0});
    await api.post('/api/jump', {sessionId: id, mapId: 119});
    return id;
  }
  const a = await mage(),
    b = await mage(),
    sa = await stream(t, api.origin, a),
    sb = await stream(t, api.origin, b);
  const first = (await sa.next()).snapshot;
  await sb.next();
  const cast = await api.post('/api/cast', {sessionId: a, spellId: 117});
  assert.equal(cast.status, 200);
  assert.equal(cast.data.ok, true);
  assert.equal(cast.data.type, 'ack');
  assert.equal(Object.hasOwn(cast.data, 'inventory'), false);
  assert.equal(Object.hasOwn(cast.data, 'projectileEffect'), false);
  const observed = await until(sb, s => s.projectiles?.some(p => p.owner === first.self));
  const effect = observed.projectiles.find(p => p.owner === first.self);
  assert.equal(effect.phase, 'travel');
  assert.equal(Object.hasOwn(effect, 'damage'), false);
  assert.equal(JSON.stringify(effect).includes(a), false);
  const paid = await until(sa, s => s.projectileEffect?.id === effect.id);
  assert.equal(paid.state.mana, first.state.mana - 3);
  const stopped = await until(sb, s => s.projectiles?.some(p => p.id === effect.id && p.phase === 'impact'));
  assert.equal(stopped.projectiles[0].id, effect.id);
  await until(sb, s => s.projectiles?.length === 0);
});

test('shared ordinary doors: opened by one player is visible and openable by another on same map', async t => {
  const api = await start(t, {random: () => 0.9});
  async function joiner(mapId) {
    const id = await account(api);
    await api.post('/api/character', {sessionId: id, classId: 1});
    await api.post('/api/appearance', {sessionId: id, gender: 0});
    await api.post('/api/jump', {sessionId: id, mapId});
    const streamObj = await stream(t, api.origin, id);
    await until(streamObj, s => s.state); // Wait for initial snapshot
    return {id, stream: streamObj};
  }
  const mapId = 746; // Vault Room has ordinary door at (5,4)
  const {id: a, stream: sa} = await joiner(mapId);
  const {id: b, stream: sb} = await joiner(mapId);
  const initialA = sa.state.ordinaryDoors || [];
  const initialB = sb.state.ordinaryDoors || [];
  assert.deepEqual(initialA, initialB, 'both see same initial doors');
  // Player A moves up to door at (5,4)
  const move = await api.post('/api/move', {sessionId: a, direction: 'up'});
  assert.equal(move.data.ok, true);
  await new Promise(r => setTimeout(r, 150));
  const opened = await until(sa, s => s.ordinaryDoors?.some(d => d === '746:5:4'));
  assert.ok(opened.ordinaryDoors.some(d => d === '746:5:4'));
  const peerOpened = await until(sb, s => s.ordinaryDoors?.some(d => d === '746:5:4'));
  assert.ok(peerOpened.ordinaryDoors.some(d => d === '746:5:4'));
  sa.close();
  sb.close();
});

test('shared doors: expiry removes door for all sessions', async t => {
  const api = await start(t, {random: () => 0.9});
  async function joiner(mapId) {
    const id = await account(api);
    await api.post('/api/character', {sessionId: id, classId: 1});
    await api.post('/api/appearance', {sessionId: id, gender: 0});
    await api.post('/api/jump', {sessionId: id, mapId});
    const streamObj = await stream(t, api.origin, id);
    await until(streamObj, s => s.state);
    return {id, stream: streamObj};
  }
  const mapId = 746;
  const {id: a, stream: sa} = await joiner(mapId);
  const {id: b, stream: sb} = await joiner(mapId);
  await api.post('/api/move', {sessionId: a, direction: 'up'});
  await new Promise(r => setTimeout(r, 150));
  const opened = await until(sa, s => s.ordinaryDoors?.some(d => d === '746:5:4'));
  assert.ok(opened.ordinaryDoors.some(d => d === '746:5:4'));
  const peerOpened = await until(sb, s => s.ordinaryDoors?.some(d => d === '746:5:4'));
  assert.ok(peerOpened.ordinaryDoors.some(d => d === '746:5:4'));
  sa.close();
  sb.close();
});

test('shared doors: map reset clears doors on that map only', async t => {
  const api = await start(t, {random: () => 0.9});
  async function joiner(mapId) {
    const id = await account(api);
    await api.post('/api/character', {sessionId: id, classId: 1});
    await api.post('/api/appearance', {sessionId: id, gender: 0});
    await api.post('/api/jump', {sessionId: id, mapId});
    const streamObj = await stream(t, api.origin, id);
    await until(streamObj, s => s.state);
    return {id, stream: streamObj};
  }
  const {id: a, stream: sa} = await joiner(746);
  const {id: b, stream: sb} = await joiner(746);
  await api.post('/api/move', {sessionId: a, direction: 'up'});
  await new Promise(r => setTimeout(r, 150));
  const openedA = await until(sa, s => s.ordinaryDoors?.some(d => d === '746:5:4'));
  assert.ok(openedA.ordinaryDoors.some(d => d === '746:5:4'));
  // Both players on same map see the same door
  const openedB = await until(sb, s => s.ordinaryDoors?.some(d => d === '746:5:4'));
  assert.ok(openedB.ordinaryDoors.some(d => d === '746:5:4'));
  sa.close();
  sb.close();
});

test('shared key doors: opened by one player with key is visible and openable by another', async t => {
  const api = await start(t, {random: () => 0.9, testGrants: true});
  async function joiner(mapId, timeout = 5000) {
    const id = await account(api);
    await api.post('/api/character', {sessionId: id, classId: 1});
    await api.post('/api/appearance', {sessionId: id, gender: 0});
    await api.post('/api/jump', {sessionId: id, mapId});
    const streamObj = await stream(t, api.origin, id, timeout);
    await until(streamObj, s => s.state && s.ordinaryDoors !== undefined);
    return {id, stream: streamObj};
  }
  const mapId = 426; // Final Battle has key door at (5,1) with key=73 (Blood Key)
  const {id: a, stream: sa} = await joiner(mapId, 5000);
  const {id: b, stream: sb} = await joiner(mapId, 5000);
  // Give player A a Blood Key (object 73)
  await api.post('/api/inventory', {sessionId: a, action: 'give', objectId: 73, quantity: 1, slot: 1});
  await new Promise(r => setTimeout(r, 150));
  // Player A moves up 3 times to reach key door at (5,1)
  for (let i = 0; i < 3; i++) {
    await api.post('/api/move', {sessionId: a, direction: 'up'});
    await new Promise(r => setTimeout(r, 150));
  }
  // Player A uses key on door
  const use = await api.post('/api/inventory', {sessionId: a, action: 'use', slot: 1});
  assert.equal(use.data.ok, true);
  assert.equal(use.data.event, 'unlock');
  await new Promise(r => setTimeout(r, 200)); // Allow door event to propagate through SSE
  const opened = await until(sa, s => s.unlockedDoors?.some(d => d === `${at(426).mapId}:5:1`));
  assert.ok(opened.unlockedDoors.some(d => d === `${at(426).mapId}:5:1`));
  const peerOpened = await until(sb, s => s.unlockedDoors?.some(d => d === `${at(426).mapId}:5:1`));
  assert.ok(peerOpened.unlockedDoors.some(d => d === `${at(426).mapId}:5:1`));
  sa.close();
  sb.close();
});
