// Synthetic native conformance fixtures; not unchanged-corpus execution coverage.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../../game/scripting/runtime.mjs';
const corpus = JSON.parse(readFileSync('data/game/scripts.json'));
const registry = createGameRegistry(JSON.parse(readFileSync('data/game/catalog.json')));
const source = 'Function Main(v As Long) As Long\nMain = Abs(v)\nEnd Function';
const runtime = new ScriptRuntime({...corpus, rows: [{name: 'test-only-abs', source}]}, registry);
const context = v => ({playerId: 1, parameters: [v, 0, 0, 0, 0, 0]});
test('Abs native slot58 returns exact LONG magnitude including signed boundaries', () => {
  for (const [v, want] of [
    [0, 0],
    [1, 1],
    [-1, 1],
    [2147483647, 2147483647],
    [-2147483647, 2147483647],
  ]) {
    const c = context(v),
      before = structuredClone(c),
      r = runtime.execute('test-only-abs', c);
    assert.equal(r.value, want);
    assert.deepEqual(c, before);
    assert.deepEqual(r.trace.find(t => t.name === 'Abs').args, [v]);
  }
});
test('Abs LONG_MIN overflow rolls back a preceding real inventory mutation', () => {
  const c = {
    ...context(1),
    session: {
      inventory: {items: [{slot: 1, objectId: 48, value: 0, quantity: 1, durability: null, equipped: false}]},
    },
  };
  const before = structuredClone(c),
    alias = c.session.inventory.items;
  const rt = new ScriptRuntime(
    {
      ...corpus,
      rows: [
        {
          name: 'test-only-overflow',
          source:
            'Function Main(p As Long, v As Long) As Long\nTakeObj(p, 48, 1)\nMain = Abs(v)\nEnd Function',
        },
      ],
    },
    registry,
  );
  c.parameters[1] = -2147483648;
  before.parameters[1] = -2147483648;
  assert.throws(() => rt.execute('test-only-overflow', c), /Abs LONG overflow/);
  assert.deepEqual(c, before);
  assert.deepEqual(alias, before.session.inventory.items);
});
