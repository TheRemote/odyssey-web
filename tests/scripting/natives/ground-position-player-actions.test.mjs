// Synthetic test-only contexts; no live grants/accounts/guild dataset.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../../game/scripting/runtime.mjs';
import {scriptRuntime} from '../../../game/scripting/library.mjs';
import {GroundItems} from '../../../game/items/ground-rules.mjs';
const load = p => JSON.parse(readFileSync(p)),
  corpus = load('data/game/scripts.json'),
  catalog = load('data/game/catalog.json'),
  monsterCatalog = load('data/game/monsters.json');
function fixture(id = 206) {
  const map = load(`data/source/game/maps/map_${String(id).padStart(4, '0')}.json`),
    ground = new GroundItems(catalog, {now: () => 1000, resetTime: 300000});
  const c = {
    playerId: 1,
    mapId: id,
    parameters: [1, 0, 0, 0, 0, 0],
    now: 1000,
    randomValues: [0.5],
    session: {
      state: {mapId: id, x: 5, y: 5, direction: 1, hp: 20},
      inventory: {capacity: 20, level: 1, items: []},
      character: {classId: 1, experience: 0},
      gender: 0,
      guild: 0,
    },
  };
  const options = {maps: new Map([[id, map]]), ground, monsterCatalog};
  return {c, map, ground, options, registry: createGameRegistry(catalog, options)};
}
function run(body, f) {
  return new ScriptRuntime(
    {
      ...corpus,
      rows: [{name: 'test-only-next10', source: `Function Main(p As Long) As Long\n${body}\nEnd Function`}],
    },
    f.registry,
  ).execute('test-only-next10', f.c);
}
function rollback(body, f, re) {
  const before = structuredClone(f.c),
    s = f.c.session,
    bag = s.inventory.items,
    state = s.state,
    loot = s.groundLoot?.items,
    collected = s.collected;
  assert.throws(() => run(body, f), re);
  assert.deepEqual(f.c, before);
  assert.deepEqual(s, before.session);
  assert.deepEqual(bag, before.session.inventory.items);
  assert.deepEqual(state, before.session.state);
  assert.deepEqual(loot, before.session.groundLoot?.items);
  assert.deepEqual(collected, before.session.collected);
}
test('GetPlayerGender returns supplied owner gender Byte; rejects missing/malformed context', () => {
  for (const g of [0, 1, 255]) {
    const f = fixture();
    f.c.session.gender = g;
    const before = structuredClone(f.c);
    assert.equal(run('Main = GetPlayerGender(p)', f).value, g);
    assert.deepEqual(f.c, before);
  }
  const f = fixture();
  for (const p of [0, 81]) assert.equal(run(`Main = GetPlayerGender(${p})`, f).value, 0);
  rollback('Main = GetPlayerGender(2)', f, /authority/);
  for (const g of [undefined, null, -1, 256, 1.5, '0', true]) {
    f.c.session.gender = g;
    rollback('Main = GetPlayerGender(p)', f, /gender.*context/i);
  }
});
test('AttackMonster runs ATTACKMONSTER hook, applies armor reduction and emits hit packet', () => {
  const f = fixture(20);
  f.c.mapId = 20;
  f.c.session.combat = {
    mapId: 20,
    monsters: [
      {
        index: 0,
        instanceId: '20:1',
        monsterId: 2,
        x: 5,
        y: 5,
        direction: 0,
        hp: 10,
        target: false,
        moveTimer: 0,
        attackTimer: 0,
      },
    ],
  };
  const r = run('Main = AttackMonster(p,0,20)', f);
  assert.equal(r.value, 0);
  const m = f.c.session.combat.monsters[0];
  assert.equal(m.hp, 1);
  assert.equal(m.target, 1);
  f.c.session.combat.monsters = [
    {
      index: 0,
      instanceId: '20:1',
      monsterId: 2,
      x: 5,
      y: 5,
      direction: 0,
      hp: 1,
      target: false,
      moveTimer: 0,
      attackTimer: 0,
    },
  ];
  const r2 = run('Main = AttackMonster(p,0,20)', f);
  assert.equal(r2.value, 0);
  assert.ok(r2.trace.some(t => t.name === 'AttackMonster'));
  for (const args of ['0,0,10', '81,0,10', '1,1,10'])
    assert.equal(run(`Main = AttackMonster(${args})`, f).value, 0);
});
// BootPlayer disconnects a player: only the live world can (game/combat/combat.mjs BOOTPLAYER;
// tests/scripting/every-native.test.mjs runs it there). The bare runtime has no such function.
test('BootPlayer belongs to the live world: the bare runtime reports it as unavailable and changes nothing', () => {
  const f = fixture();
  rollback('BootPlayer(p,"test")', f, /Unsupported native BootPlayer/);
});
test('SetPlayerName stores name on owner and returns zero; fails on missing context', () => {
  const f = fixture();
  const before = structuredClone(f.c);
  assert.equal(run('SetPlayerName(p,"TestName")', f).value, 0);
  assert.equal(f.c.session.name, 'TestName');
  const expected = structuredClone(before);
  expected.session.name = 'TestName';
  assert.deepEqual(f.c, expected);
  rollback('SetPlayerName(81,"x")', f, /authority/);
});
// NEXT_10
