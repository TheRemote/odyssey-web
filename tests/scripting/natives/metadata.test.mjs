// Synthetic owned metadata contexts; no live grants/accounts/guild dataset.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../../game/scripting/runtime.mjs';
import {scriptRuntime} from '../../../game/scripting/library.mjs';
const load = p => JSON.parse(readFileSync(p)),
  catalog = load('data/game/catalog.json'),
  corpus = load('data/game/scripts.json');
function fixture(id = 119) {
  const map = load(`data/source/game/maps/map_${String(id).padStart(4, '0')}.json`);
  const c = {
    playerId: 1,
    mapId: id,
    parameters: [1, 0, 0, 0, 0, 0],
    session: {
      state: {mapId: id, x: 5, y: 5, hp: 20},
      status: 0,
      guild: 42,
      guildRank: 3,
      ip: '192.0.2.44',
      inventory: {items: [{slot: 1, objectId: 48, value: 0, quantity: 1, durability: null, equipped: false}]},
    },
  };
  return {
    c,
    map,
    registry: createGameRegistry(catalog, {
      maps: new Map([[id, map]]),
      guilds: new Map([
        [42, {hall: 22, sprite: 17}],
        [43, {hall: 0, sprite: 0}],
      ]),
    }),
  };
}
function run(body, f) {
  return new ScriptRuntime(
    {
      ...corpus,
      rows: [{name: 'test-only-metadata', source: `Function Main(p As Long) As Long\n${body}\nEnd Function`}],
    },
    f.registry,
  ).execute('test-only-metadata', f.c);
}
function rollback(body, f, re) {
  const before = structuredClone(f.c),
    s = f.c.session,
    bag = s.inventory.items,
    state = s.state;
  assert.throws(() => run(body, f), re);
  assert.deepEqual(f.c, before);
  assert.deepEqual(s, before.session);
  assert.deepEqual(state, before.session.state);
  assert.deepEqual(bag, before.session.inventory.items);
}
test('SetPlayerStatus stores only source 0..100 status on playing owner and rolls back aliases', () => {
  for (const value of [0, 1, 9, 100]) {
    const f = fixture(),
      before = structuredClone(f.c);
    assert.equal(run(`SetPlayerStatus(p,${value})`, f).value, 0);
    before.session.status = value;
    assert.deepEqual(f.c, before);
  }
  for (const value of [-1, 101, 2147483647]) {
    const f = fixture(),
      before = structuredClone(f.c);
    run(`SetPlayerStatus(p,${value})`, f);
    assert.deepEqual(f.c, before);
  }
  const f = fixture();
  run('SetPlayerStatus(81,9)', f);
  assert.equal(f.c.session.status, 0);
  rollback('SetPlayerStatus(2,9)', f, /authority/);
  rollback('SetPlayerStatus(p,9)\nMain = ReadIniInt("x","x","x",0)', f, /Unsupported native/);
  delete f.c.session.state;
  rollback('SetPlayerStatus(p,9)', f, /playing owner/);
});
test('GetPlayerGuildRank returns the raw Byte rank, independent of membership, with strict owner metadata', () => {
  for (const rank of [0, 1, 3, 255]) {
    const f = fixture();
    f.c.session.guildRank = rank;
    f.c.session.guild = 0;
    const before = structuredClone(f.c);
    assert.equal(run('Main = GetPlayerGuildRank(p)', f).value, rank);
    assert.deepEqual(f.c, before);
  }
  const f = fixture();
  for (const p of [0, 81]) assert.equal(run(`Main = GetPlayerGuildRank(${p})`, f).value, 0);
  rollback('Main = GetPlayerGuildRank(2)', f, /authority/);
  // Never in a guild: no rank stored, which the original's Byte reads as 0.
  {
    const g = fixture();
    delete g.c.session.guildRank;
    assert.equal(run('Main = GetPlayerGuildRank(p)', g).value, 0);
  }
  for (const rank of [-1, 256, 1.5, '3', true]) {
    f.c.session.guildRank = rank;
    rollback('Main = GetPlayerGuildRank(p)', f, /guild rank.*context/i);
  }
  rollback('SetPlayerStatus(p,9)\nMain = GetPlayerGuildRank(p)', f, /guild rank.*context/i);
});
test('GetPlayerStatus reads signed Integer storage, distinct from setter bounds, and observes preceding setters', () => {
  for (const status of [-32768, -1, 0, 1, 9, 100, 101, 32767]) {
    const f = fixture();
    f.c.session.status = status;
    const before = structuredClone(f.c);
    assert.equal(run('Main = GetPlayerStatus(p)', f).value, status);
    assert.deepEqual(f.c, before);
  }
  const f = fixture();
  assert.equal(run('SetPlayerStatus(p,9)\nMain = GetPlayerStatus(p)', f).value, 9);
  assert.equal(run('Main = GetPlayerStatus(81)', f).value, 0);
  rollback('Main = GetPlayerStatus(2)', f, /authority/);
  for (const status of [undefined, null, -32769, 32768, 1.5, '9', true]) {
    f.c.session.status = status;
    rollback('Main = GetPlayerStatus(p)', f, /status.*context/i);
  }
});
test('unchanged carndie and MAP1_8_1 set real status and appearance through configured runtime', () => {
  const f = fixture(1),
    before = structuredClone(f.c);
  assert.equal(scriptRuntime.execute('carndie', f.c).value, 0);
  before.session.status = 9;
  assert.deepEqual(f.c, before);
  const r = scriptRuntime.execute('MAP1_116_85', f.c); /* MAP1_8_1 in world coordinates */
  assert.equal(r.value, 0);
  assert.equal(f.c.session.spriteOverride, 255);
  assert.equal(f.c.session.status, 9);
  assert.deepEqual(
    r.trace.map(t => t.name),
    ['SetPlayerStatus', 'SetPlayerSprite'],
  );
});
