// Synthetic contexts. Named corpus scripts execute their exact stored source.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../../game/scripting/runtime.mjs';
const corpus = JSON.parse(readFileSync('data/game/scripts.json'));
const registry = createGameRegistry(JSON.parse(readFileSync('data/game/catalog.json')));
const rt = new ScriptRuntime(
  {
    ...corpus,
    rows: [
      ...corpus.rows,
      {
        name: 'test-only-level',
        source: 'Function Main(p As Long) As Long\nMain = GetPlayerLevel(p)\nEnd Function',
      },
      {
        name: 'test-only-rollback',
        source: 'Function Main(p As Long) As Long\nTakeObj(p, 48, 1)\nMain = GetPlayerLevel(p)\nEnd Function',
      },
    ],
  },
  registry,
);
const context = level => ({
  playerId: 1,
  parameters: [1, 0, 0, 0, 0, 0],
  session: {
    inventory: {
      level,
      items: [{slot: 1, objectId: 48, value: 0, quantity: 1, durability: null, equipped: false}],
    },
  },
});
test('GetPlayerLevel reads authoritative saved level across supported bounds', () => {
  for (const level of [1, 30, 74, 80]) {
    const c = context(level),
      before = structuredClone(c);
    assert.equal(rt.execute('test-only-level', c).value, level);
    assert.deepEqual(c, before);
  }
});
test('GetPlayerLevel rejects foreign players and invalid/missing context without mutation', () => {
  for (const level of [undefined, null, 0, -1, 81, 1.5, '74']) {
    const c = context(level),
      before = structuredClone(c),
      alias = c.session.inventory.items;
    assert.throws(() => rt.execute('test-only-rollback', c), /level context/i);
    assert.deepEqual(c, before);
    assert.deepEqual(alias, before.session.inventory.items);
  }
  const c = context(74);
  c.parameters[0] = 2;
  assert.throws(() => rt.execute('test-only-level', c), /authority/);
  const missing = {playerId: 1, parameters: [1, 0, 0, 0, 0, 0]};
  assert.throws(() => rt.execute('test-only-level', missing), /level context/i);
});
test('unchanged useobj259 preserves level74 gate despite level75 warning text', () => {
  for (const [level, want] of [
    [1, 1],
    [73, 1],
    [74, 0],
    [75, 0],
    [80, 0],
  ]) {
    const c = context(level),
      before = structuredClone(c),
      r = rt.execute('useobj259', c);
    assert.equal(r.value, want);
    assert.deepEqual(c, before);
    if (want)
      assert.deepEqual(r.messages, [
        {player: 1, text: 'You must be level 75 or above to equip this weapon.', color: 15},
      ]);
    else assert.deepEqual(r.messages, []);
  }
});
test('unchanged ATTACKMONSTER34 stops below50 and continues at50 without mutating inventory', () => {
  for (const [level, want] of [
    [49, 1],
    [50, 0],
  ]) {
    const c = context(level),
      before = structuredClone(c),
      r = rt.execute('ATTACKMONSTER34', c);
    assert.equal(r.value, want);
    assert.deepEqual(c, before);
    assert.equal(r.messages.length, want);
    if (want) assert.match(r.messages[0].text, /upset the guards/);
  }
});
