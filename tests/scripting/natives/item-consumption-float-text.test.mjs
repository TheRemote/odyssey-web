// Synthetic native conformance contexts, never corpus coverage or browser grants.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../../game/scripting/runtime.mjs';
const load = p => JSON.parse(readFileSync(p));
const corpus = load('data/game/scripts.json'),
  registry = createGameRegistry(load('data/game/catalog.json'));
const food = (slot = 1) => ({slot, objectId: 48, value: 0, quantity: 1, durability: null, equipped: false});
const context = () => ({
  playerId: 1,
  mapId: 678,
  parameters: [1, 0, 0, 0, 0, 0],
  session: {
    state: {mapId: 678, x: 4, y: 5},
    inventory: {items: [food(5), food(2), {...food(1), equipped: true}]},
  },
});
function run(body, c = context()) {
  return new ScriptRuntime(
    {
      ...corpus,
      rows: [{name: 'test-only', source: `Function Main(p As Long) As Long\n${body}\nEnd Function`}],
    },
    registry,
  ).execute('test-only', c);
}
test('CreatePlayerFloatText emits real map/tile/color/text output; foreign/malformed/ANSI context is atomic', () => {
  const c = context(),
    r = run('CreatePlayerFloatText(p, "20", 26)', c);
  assert.deepEqual(r.floatTexts, [{mapId: 678, x: 4, y: 5, text: '20', color: 10}]);
  // Windows-1252 text (ANSI) is shown as written.
  assert.equal(run('CreatePlayerFloatText(p, "é", 10)', context()).floatTexts[0].text, 'é');
  for (const body of ['CreatePlayerFloatText(2, "20", 10)', 'CreatePlayerFloatText(p, "20", -1)']) {
    const d = context(),
      before = structuredClone(d);
    assert.throws(() => run(body, d), /authority|color|ANSI/i);
    assert.deepEqual(d, before);
  }
  for (const mutate of [
    c => delete c.session.state.x,
    c => (c.session.state.mapId = 1),
    c => (c.session.state.y = 12),
  ]) {
    const d = context();
    mutate(d);
    assert.throws(() => run('CreatePlayerFloatText(p, "20", 10)', d), /position|map|context/i);
  }
  const d = context(),
    old = structuredClone(d);
  assert.throws(
    () =>
      run(
        'Main = TakeObj(p, 48, 1)\nCreatePlayerFloatText(p, "20", 10)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
        d,
      ),
    /Unsupported native/,
  );
  assert.deepEqual(d, old);
});
test('CreatePlayerFloatText accepts twenty outputs but rolls back item consumption on the twenty-first', () => {
  const effect = 'CreatePlayerFloatText(p, "20", 10)';
  const c = context(),
    result = run(`Main = TakeObj(p, 48, 1)\n${Array(20).fill(effect).join('\n')}`, c);
  assert.equal(result.value, 1);
  assert.equal(result.floatTexts.length, 20);
  assert.deepEqual(
    c.session.inventory.items.map(i => i.slot),
    [5, 1],
  );
  // Past twenty the rest are not shown, but the script runs on: the item is still taken.
  const d = context(),
    over = run(`Main = TakeObj(p, 48, 1)\n${Array(21).fill(effect).join('\n')}`, d);
  assert.equal(over.value, 1);
  assert.equal(over.floatTexts.length, 20);
  assert.deepEqual(
    d.session.inventory.items.map(i => i.slot),
    [5, 1],
  );
});
test('CreatePlayerFloatText text-length boundary is enforced atomically', () => {
  const accepted = 'x'.repeat(4096),
    rejected = 'x'.repeat(4097);
  assert.equal(run(`CreatePlayerFloatText(p, "${accepted}", 10)`).floatTexts[0].text, accepted);
  const c = context(),
    before = structuredClone(c),
    alias = c.session.inventory.items;
  assert.throws(
    () => run(`Main = TakeObj(p, 48, 1)\nCreatePlayerFloatText(p, "${rejected}", 10)`, c),
    /text bounds/,
  );
  assert.deepEqual(c, before);
  assert.deepEqual(alias, before.session.inventory.items);
});
test('TakeObj source first unequipped slot, physical one regardless positive amount; no item returns0', () => {
  const c = context();
  assert.equal(run('Main = TakeObj(p, 48, 3)', c).value, 1);
  assert.deepEqual(
    c.session.inventory.items.map(i => i.slot),
    [5, 1],
  );
  assert.equal(run('Main = TakeObj(p, 48, 1)', c).value, 1);
  assert.equal(run('Main = TakeObj(p, 48, 1)', c).value, 0);
  assert.equal(c.session.inventory.items.length, 1);
});
test('TakeObj stack insufficiency is unchanged, partial updates value/quantity and exact removes slot', () => {
  const c = context();
  c.session.inventory.items = [
    {slot: 1, objectId: 407, value: 4, quantity: 4, durability: null, equipped: false},
  ];
  const before = structuredClone(c);
  assert.equal(run('Main = TakeObj(p, 407, 5)', c).value, 0);
  assert.deepEqual(c, before);
  assert.equal(run('Main = TakeObj(p, 407, 3)', c).value, 3);
  assert.equal(c.session.inventory.items[0].quantity, 1);
  assert.equal(c.session.inventory.items[0].value, 1);
  assert.equal(run('Main = TakeObj(p, 407, 1)', c).value, 1);
  assert.deepEqual(c.session.inventory.items, []);
});
test('TakeObj never combines stacks or skips an insufficient lowest slot', () => {
  const c = context();
  c.session.inventory.items = [
    {slot: 7, objectId: 407, value: 10, quantity: 10, durability: null, equipped: false},
    {slot: 2, objectId: 407, value: 2, quantity: 2, durability: null, equipped: false},
  ];
  const before = structuredClone(c);
  assert.equal(run('Main = TakeObj(p, 407, 3)', c).value, 0);
  assert.deepEqual(c, before);
});
test('TakeObj partial stack removal preserves modifiers and other slots', () => {
  const c = context();
  c.session.inventory.items = [
    {
      slot: 3,
      objectId: 407,
      value: 10,
      quantity: 10,
      durability: null,
      equipped: false,
      prefix: 2,
      suffix: 4,
    },
    food(9),
  ];
  const other = structuredClone(c.session.inventory.items[1]);
  assert.equal(run('Main = TakeObj(p, 407, 4)', c).value, 4);
  assert.deepEqual(c.session.inventory.items[0], {
    slot: 3,
    objectId: 407,
    value: 6,
    quantity: 6,
    durability: null,
    equipped: false,
    prefix: 2,
    suffix: 4,
  });
  assert.deepEqual(c.session.inventory.items[1], other);
});
test('TakeObj malformed, foreign and later execution failures preserve external aliases', () => {
  // TakeObj(p, 48, 0) is a legal no-op in modScript.bas:436-472, not a failure.
  // modScript.bas:438: an object outside 1-MaxObjects takes nothing and returns 0.
  {
    const c = context(),
      before = structuredClone(c);
    assert.equal(run('Main = TakeObj(p, 65535, 1)', c).value, 0);
    assert.deepEqual(c, before);
  }
  for (const body of ['Main = TakeObj(2, 48, 1)', 'Main = TakeObj(p, 48, -1)']) {
    const c = context(),
      before = structuredClone(c);
    assert.throws(() => run(body, c), /authority|amount|object/i);
    assert.deepEqual(c, before);
  }
  const c = context();
  c.session.inventory.items[1].quantity = 2;
  const before = structuredClone(c);
  assert.throws(() => run('Main = TakeObj(p, 48, 1)', c), /inventory|physical/i);
  assert.deepEqual(c, before);
  const d = context(),
    bag = d.session.inventory.items,
    old = structuredClone(d);
  assert.throws(
    () => run('Main = TakeObj(p, 48, 1)\nMain = ReadIniInt("blocked-test.ini","test","value",0)', d),
    /Unsupported native/,
  );
  assert.deepEqual(d, old);
  assert.deepEqual(bag, old.session.inventory.items);
});
test('labelled synthetic nested driver shares parameters with unchanged resetpots and later errors roll back helper mutations', () => {
  const driver = {
    name: 'test-only',
    source: 'Function Main(p As Long) As Long\nMain = RunScript2("resetpots", p, 77)\nEnd Function',
  };
  const rt = new ScriptRuntime({...corpus, rows: [...corpus.rows, driver]}, registry),
    c = context();
  c.parameters = [1, 12, 34, 56, 0, 0];
  c.session.inventory.items = [
    {slot: 1, objectId: 407, value: 8, quantity: 8, durability: null, equipped: false},
  ];
  const r = rt.execute('test-only', c);
  assert.equal(c.session.inventory.items[0].value, 5);
  assert.deepEqual(c.parameters, [1, 77, 34, 56, 0, 0]);
  assert.deepEqual(r.scripts, ['test-only', 'resetpots']);
  assert.equal(r.trace.filter(t => t.name === 'TakeObj').length, 3);
  const broken = {
      ...driver,
      source: driver.source.replace(
        'End Function',
        'Main = ReadIniInt("blocked-test.ini","test","value",0)\nEnd Function',
      ),
    },
    d = context();
  d.session.inventory.items = [
    {slot: 1, objectId: 407, value: 8, quantity: 8, durability: null, equipped: false},
  ];
  const before = structuredClone(d),
    alias = d.session.inventory.items;
  assert.throws(
    () => new ScriptRuntime({...corpus, rows: [...corpus.rows, broken]}, registry).execute('test-only', d),
    /Unsupported native/,
  );
  assert.deepEqual(d, before);
  assert.deepEqual(alias, before.session.inventory.items);
});
