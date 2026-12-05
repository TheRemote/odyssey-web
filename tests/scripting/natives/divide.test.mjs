// Synthetic conformance tests, not unchanged-source behavioral coverage.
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
      {
        name: 'test-only-divide',
        source: 'Function Main(a As Long, b As Long) As Long\nMain = Divide(a, b)\nEnd Function',
      },
    ],
  },
  registry,
);
const context = (a, b) => ({playerId: 1, parameters: [a, b, 0, 0, 0, 0]});
test('Divide native uses signed nearest-even LONG conversion, not truncating operator division', () => {
  // Expectations independently generated with Python round(Fraction(a,b)).
  const cases = [
    [0, 1, 0],
    [1, 2, 0],
    [3, 2, 2],
    [5, 2, 2],
    [7, 2, 4],
    [-1, 2, 0],
    [-3, 2, -2],
    [-5, 2, -2],
    [-7, 2, -4],
    [7, -2, -4],
    [-7, -2, 4],
    [4, 3, 1],
    [-4, 3, -1],
    [5, 3, 2],
    [-5, 3, -2],
    [2147483647, 1, 2147483647],
    [-2147483648, 1, -2147483648],
    [2147483647, 2, 1073741824],
    [-2147483648, 3, -715827883],
    [2147483647, 2147483646, 1],
  ];
  for (const [a, b, want] of cases) {
    const c = context(a, b),
      before = structuredClone(c),
      r = rt.execute('test-only-divide', c);
    assert.equal(r.value, want, `${a}/${b}`);
    assert.deepEqual(c, before);
    assert.deepEqual(r.trace.find(t => t.name === 'Divide').args, [a, b]);
  }
});
test('Divide returns default zero for zero divisor, including LONG boundaries', () => {
  for (const a of [0, 1, -1, -2147483648, 2147483647])
    assert.equal(rt.execute('test-only-divide', context(a, 0)).value, 0);
});
test('Divide LONG overflow atomically rolls back prior inventory removal', () => {
  const c = {
    playerId: 1,
    parameters: [1, -2147483648, -1, 0, 0, 0],
    session: {
      inventory: {items: [{slot: 1, objectId: 48, value: 0, quantity: 1, durability: null, equipped: false}]},
    },
  };
  const before = structuredClone(c),
    alias = c.session.inventory.items;
  const r = new ScriptRuntime(
    {
      ...corpus,
      rows: [
        {
          name: 'test-only-overflow',
          source:
            'Function Main(p As Long, a As Long, b As Long) As Long\nTakeObj(p, 48, 1)\nMain = Divide(a, b)\nEnd Function',
        },
      ],
    },
    registry,
  );
  assert.throws(() => r.execute('test-only-overflow', c), /Divide LONG overflow/);
  assert.deepEqual(c, before);
  assert.deepEqual(alias, before.session.inventory.items);
});
