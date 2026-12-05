import test from 'node:test';
import assert from 'node:assert/strict';
import {WorldConnection} from '../../public/world-connection.mjs';
// A compact 12x12 world map, as /api/map sends it (docs/world-merge.md).
const blankRaw = id => ({
  id,
  width: 12,
  height: 12,
  zones: [],
  npcs: [],
  spawns: [],
  edges: [],
  chunks: [
    {x: 0, y: 0, source: id, tiles: Array.from({length: 144}, () => [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])},
  ],
});
const base = {
  sessionId: 'test-only',
  worldEpoch: 'first',
  revision: 5,
  self: 1,
  mapRef: {id: 2, version: 'a'},
  state: {mapId: 2, x: 2, y: 11, hp: 20},
  players: [],
  combat: {monsters: []},
  inventory: {capacity: 20, items: []},
  groundItems: [],
  ordinaryDoors: [],
  unlockedDoors: [],
};

test('auth revocation closes EventSource and reports logged-out without reconnecting', async () => {
  const listeners = {},
    statuses = [];
  let closed = false;
  const source = {
    addEventListener: (name, fn) => (listeners[name] = fn),
    close: () => {
      closed = true;
    },
  };
  const c = new WorldConnection({
    loadMap: async () => {},
    accept: () => {},
    open: () => source,
    ticket: async () => 'one-time',
    status: s => statuses.push(s),
  });
  c.connect('test-only');
  await new Promise(r => setTimeout(r, 0)); // the ticket arrives, then the stream opens
  assert.equal(typeof listeners['auth-expired'], 'function');
  listeners['auth-expired']({data: JSON.stringify({message: 'Session ended.'})});
  assert.equal(closed, true);
  assert.equal(c.source, null);
  assert.equal(statuses.at(-1), 'logged-out');
  source.onerror();
  assert.equal(statuses.at(-1), 'logged-out');
});

test('entity reducer caches maps, rejects stale snapshots, clears transient effects and accepts a new server epoch', async () => {
  const loads = [],
    accepted = [];
  const connection = new WorldConnection({
    loadMap: async ref => {
      loads.push(ref);
      return blankRaw(ref.id);
    },
    accept: s => accepted.push(s),
  });
  await connection.snapshot(base);
  await connection.event({
    sequence: 1,
    revision: 6,
    snapshot: {...base, revision: 6, state: {...base.state, y: 10}},
  });
  await connection.snapshot({...base, revision: 5, state: {...base.state, x: 9, y: 9}});
  assert.equal(accepted.at(-1).state.y, 10);
  assert.equal(loads.length, 1);
  await connection.event({
    sequence: 2,
    revision: 7,
    events: [
      {type: 'player.enter', entity: {id: 2, x: 3, y: 3}},
      {type: 'float.text', event: {mapId: 2, x: 2, y: 10, text: 'hit', color: 15}},
    ],
  });
  assert.equal(accepted.at(-1).players.length, 1);
  assert.equal(accepted.at(-1).floatTexts.length, 1);
  await connection.event({
    sequence: 3,
    revision: 8,
    events: [{type: 'player.resources', id: 1, changes: {hp: 15}}],
  });
  assert.equal(accepted.at(-1).floatTexts.length, 0);
  assert.equal(accepted.at(-1).state.hp, 15);
  await connection.event({sequence: 1, revision: 1, snapshot: {...base, worldEpoch: 'second', revision: 1}});
  assert.equal(accepted.at(-1).worldEpoch, 'second');
  assert.equal(loads.length, 1);
  await connection.event({
    sequence: 2,
    revision: 2,
    events: [
      {type: 'map.enter', ref: {id: 1, version: 'b'}},
      {type: 'player.move', id: 1, changes: {mapId: 1, x: 5, y: 5}},
    ],
  });
  assert.equal(loads.length, 2);
  assert.equal(accepted.at(-1).map.id, 1);
  assert.equal(accepted.at(-1).players.length, 0);
});

test('command acknowledgement waits for committed stream state and handles events arriving before the HTTP reply', async () => {
  const accepted = [];
  const c = new WorldConnection({loadMap: async ref => blankRaw(ref.id), accept: s => accepted.push(s)});
  await c.event({sequence: 1, revision: 5, snapshot: base});
  const ack = {type: 'ack', ok: true, event: 'hit', commandId: 7, revision: 6, worldEpoch: 'first'};
  let finished = false;
  const waiting = c.ack(ack).then(result => {
    finished = true;
    assert.equal(accepted.at(-1).state.hp, 15);
    return result;
  });
  await Promise.resolve();
  assert.equal(finished, false, 'HTTP receipt must not advance or release gameplay before push applies');
  await c.event({
    sequence: 2,
    revision: 6,
    events: [
      {type: 'player.resources', id: 1, changes: {hp: 15}},
      {type: 'command.result', id: 7, ok: true, event: 'hit', message: 'Hit confirmed.', damage: 5},
    ],
  });
  assert.equal((await waiting).message, 'Hit confirmed.');
  assert.equal((await c.ack(ack)).damage, 5, 'already-applied stream result must not be lost');
  const count = accepted.length;
  await c.event({sequence: 2, revision: 6, events: []});
  assert.equal(accepted.length, count, 'duplicate event cannot replay effects');
});

test('missing event sequence performs one explicit resynchronization instead of applying a partial world', async () => {
  let recovered = 0;
  const accepted = [];
  const c = new WorldConnection({
    loadMap: async ref => blankRaw(ref.id),
    accept: s => accepted.push(s),
    recover: async () => {
      recovered++;
      return {...base, revision: 9, state: {...base.state, x: 8}};
    },
  });
  await c.event({sequence: 1, revision: 5, snapshot: base});
  await c.event({sequence: 3, revision: 8, events: [{type: 'player.move', id: 1, changes: {x: 3}}]});
  assert.equal(recovered, 1);
  assert.equal(accepted.at(-1).state.x, 8);
  assert.equal(c.revision, 9);
});

test('lost committed command feedback recovers state once without replaying the mutation', async () => {
  let recovered = 0;
  const accepted = [];
  const c = new WorldConnection({
    ackTimeout: 20,
    loadMap: async ref => blankRaw(ref.id),
    accept: s => accepted.push(s),
    recover: async () => {
      recovered++;
      return {...base, revision: 7, state: {...base.state, hp: 14}};
    },
  });
  await c.event({sequence: 1, revision: 5, snapshot: base});
  const result = await c.ack({
    type: 'ack',
    ok: true,
    event: 'cast',
    commandId: 8,
    revision: 6,
    worldEpoch: 'first',
  });
  assert.equal(result.recovered, true);
  assert.equal(recovered, 1);
  assert.equal(accepted.at(-1).state.hp, 14);
  assert.equal(c.waiters.size, 0);
});
