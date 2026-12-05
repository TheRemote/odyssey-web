// Synthetic contexts, exact unchanged corpus sources; no gameplay grants.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../../game/scripting/runtime.mjs';
const corpus = JSON.parse(readFileSync('data/game/scripts.json'));
const rt = new ScriptRuntime(
  {
    ...corpus,
    rows: [
      ...corpus.rows,
      {
        name: 'test-only-class',
        source: 'Function Main(p As Long) As Long\nMain = GetPlayerClass(p)\nEnd Function',
      },
      {
        name: 'test-only-class-rollback',
        source: 'Function Main(p As Long) As Long\nTakeObj(p, 48, 1)\nMain = GetPlayerClass(p)\nEnd Function',
      },
    ],
  },
  createGameRegistry(JSON.parse(readFileSync('data/game/catalog.json'))),
);
const context = classId => ({
  playerId: 1,
  parameters: [1, 0, 0, 0, 0, 0],
  session: {
    character: {classId, experience: 0},
    inventory: {
      level: 1,
      items: [{slot: 1, objectId: 48, value: 0, quantity: 1, durability: null, equipped: false}],
    },
  },
});
test('GetPlayerClass returns the authoritative selected class1..4 unchanged', () => {
  for (const id of [1, 2, 3, 4]) {
    const c = context(id),
      before = structuredClone(c);
    assert.equal(rt.execute('test-only-class', c).value, id);
    assert.deepEqual(c, before);
  }
});
test('GetPlayerClass denies missing/invalid/foreign context and rolls back prior removal', () => {
  for (const id of [undefined, null, 0, -1, 5, 1.5, '4']) {
    const c = context(id),
      before = structuredClone(c),
      alias = c.session.inventory.items;
    assert.throws(() => rt.execute('test-only-class-rollback', c), /class context/i);
    assert.deepEqual(c, before);
    assert.deepEqual(alias, before.session.inventory.items);
  }
  const c = context(4);
  delete c.session.character;
  assert.throws(() => rt.execute('test-only-class', c), /class context/i);
  const d = context(4);
  d.parameters[0] = 2;
  assert.throws(() => rt.execute('test-only-class', d), /authority/);
});
test('unchanged getobj411 permits only class4 with original denial text', () => {
  for (const id of [1, 2, 3, 4]) {
    const c = context(id),
      before = structuredClone(c),
      r = rt.execute('getobj411', c);
    assert.equal(r.value, id === 4 ? 0 : 1);
    assert.deepEqual(c, before);
    if (id === 4) assert.deepEqual(r.messages, []);
    else {
      assert.equal(r.messages.length, 1);
      assert.equal(r.messages[0].text, 'As you touch the Living Essence it burns you!');
    }
  }
});
test('unchanged getobj411 does not enforce commented-out carry cap', () => {
  const c = context(4);
  c.parameters[1] = 100;
  c.session.inventory.items = [
    {slot: 1, objectId: 411, value: 0, quantity: 1, durability: null, equipped: false},
    {slot: 2, objectId: 411, value: 0, quantity: 1, durability: null, equipped: false},
  ];
  const before = structuredClone(c),
    r = rt.execute('getobj411', c);
  assert.equal(r.value, 0);
  assert.deepEqual(r.messages, []);
  assert.deepEqual(c, before);
  assert.equal(
    r.trace.some(t => t.name === 'HasObj'),
    false,
  );
});
