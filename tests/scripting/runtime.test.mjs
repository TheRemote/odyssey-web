import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../game/scripting/runtime.mjs';
const corpus = JSON.parse(readFileSync('data/game/scripts.json'));
const catalog = JSON.parse(readFileSync('data/game/catalog.json'));
const registry = createGameRegistry(catalog);
const runtime = new ScriptRuntime(corpus, registry);
const ctx = () => ({
  playerId: 1,
  mapId: 677,
  session: {
    state: {
      mapId: 677,
      x: 5,
      y: 17,
      /* old map 678 = block (0,12) of map 677 */ hp: 2,
      maxHp: 51,
      mana: 3,
      maxMana: 35,
      energy: 4,
      maxEnergy: 41,
    },
    inventory: {items: []},
  },
  parameters: [1, 0, 0, 0, 0, 0],
});
function testOnly(source, extra = []) {
  return new ScriptRuntime({...corpus, rows: [{name: 'test-only', source}, ...extra]}, registry);
}
test('unchanged tutorial executes conditional native message and original Continue', () => {
  const c = ctx(),
    r = runtime.execute('useobj1', c);
  assert.equal(r.value, 0);
  assert.equal(r.messages.length, 1);
  assert.equal(r.messages[0].color, 10);
  assert.deepEqual(
    r.trace.map(c => c.name),
    ['PlayerInArea', 'PlayerMessage'],
  ); // GetPlayerMap(p) = 678 in world coordinates
  c.mapId = 1;
  c.session.state.mapId = 1;
  assert.equal(runtime.execute('USEOBJ1', c).messages.length, 0);
});
test('unchanged nested ration helpers count real physical items and retain contradictory original denial text', () => {
  for (const [name, ids, helper] of [
    ['GETOBJ7', [40, 7, 90], 'energyration'],
    ['getobj48', [39, 99, 48, 329, 330, 41, 138, 198, 149], 'ration'],
  ]) {
    const c = ctx();
    c.session.inventory.items = Array.from({length: 4}, (_, i) => ({
      slot: i + 1,
      objectId: ids[i % ids.length],
      quantity: 1,
      value: 0,
      equipped: false,
    }));
    const a = runtime.execute(name, c);
    assert.equal(a.value, 0);
    assert.deepEqual(
      a.scripts.map(n => n.toLowerCase()),
      [name.toLowerCase(), helper],
    );
    c.session.inventory.items.push({...c.session.inventory.items[0], slot: 5});
    const before = structuredClone(c);
    const b = runtime.execute(name, c);
    assert.equal(b.value, 1);
    assert.equal(b.messages.length, 1);
    assert.deepEqual(c, before);
  }
});
test('unchanged restore script mutates actual vitals using real native clamps, no persisted stats', () => {
  const c = ctx();
  const r = runtime.execute('restore', c);
  assert.equal(r.value, 0);
  assert.deepEqual([c.session.state.hp, c.session.state.mana, c.session.state.energy], [51, 35, 41]);
  assert.equal(r.trace.filter(t => t.name.startsWith('SetPlayer')).length, 3);
});
test('test-only Long/type validation, local case/scoping, calls and true=-1 comparisons', () => {
  const r = testOnly(
    'Function Main(p As Long) As Long\nDim A As Long\na = 1 + 2 * 3\nIf a = 7 Then\nMain = More(a)\nElse\nMain = Stop\nEnd If\nEnd Function\nFunction More(v As Long) As Long\nMain = 0\nMore = v >= 7\nEnd Function',
  );
  assert.throws(() => r.execute('test-only', ctx()), /Undeclared.*Main/);
  const valid = testOnly(
    'Function Main(p As Long) As Long\nDim A As Long\na = 1 + 2 * 3\nMain = More(a)\nEnd Function\nFunction More(v As Long) As Long\nMore = v >= 7\nEnd Function',
  );
  assert.equal(valid.execute('test-only', ctx()).value, -1);
  assert.throws(
    () => testOnly('Function Main() As Long\nMain = "1" + 1\nEnd Function').execute('test-only', ctx()),
    /LONG/,
  );
  // MBSC codegen is plain ADD/SUB/IMUL with no overflow check: results wrap in
  // 32-bit two's complement (Definitions.cpp:168-208). Batch06 fail-closed
  // overflow block removed with compiler evidence.
  assert.equal(
    testOnly('Function Main() As Long\nMain = 2147483647 + 1\nEnd Function').execute('test-only', ctx())
      .value,
    -2147483648,
  );
});
test('test-only real native byte clamps, signatures and foreign-player authority reject without fabricated state', () => {
  const c = ctx();
  testOnly(
    'Sub Main(p As Long)\nSetPlayerHP(p, -9)\nSetPlayerMana(p, 999)\nSetPlayerEnergy(p, -1)\nEnd Sub',
  ).execute('test-only', c);
  assert.deepEqual([c.session.state.hp, c.session.state.mana, c.session.state.energy], [1, 255, 0]);
  for (const [body, pattern] of [
    ['GetPlayerMap(1, 2)', /arity/],
    ['PlayerMessage(1, 3, 7)', /STRING/],
    ['SetPlayerEnergy(2, 10)', /authority/],
    ['SetPlayerEnergy(1, "3")', /LONG/],
  ]) {
    const before = structuredClone(c);
    assert.throws(() => testOnly(`Sub Main(p As Long)\n${body}\nEnd Sub`).execute('test-only', c), pattern);
    assert.deepEqual(c, before);
  }
});
test('test-only unsupported binding, recursion, loop and memory budgets roll back actual state', () => {
  const c = ctx(),
    before = structuredClone(c);
  const bad = testOnly('Sub Main(p As Long)\nSetPlayerEnergy(p, 999)\nReadIniInt("x", "y", "z", 0)\nEnd Sub');
  assert.throws(() => bad.execute('test-only', c), /Unsupported native.*ReadIniInt/);
  assert.deepEqual(c, before);
  assert.throws(
    () =>
      testOnly('Sub Main(p As Long)\nWhile 1\nSetPlayerEnergy(p, 8)\nWend\nEnd Sub').execute('test-only', c, {
        instructions: 40,
      }),
    /Instruction budget/,
  );
  assert.deepEqual(c, before);
  assert.throws(
    () => testOnly('Sub Main(p As Long)\nMain(p)\nEnd Sub').execute('test-only', c, {recursion: 4}),
    /Recursion budget/,
  );
  assert.throws(() => runtime.execute('USEOBJ1', c, {memory: 40}), /Memory budget/);
  assert.deepEqual(c, before);
});
test('test-only finite For/While/Select/Exit and Stop assignment does not skip following statements', () => {
  const r = testOnly(
    'Function Main(p As Long) As Long\nDim i As Long, total As Long\ntotal = 0\nMain = Stop\nFor i = 1 To 3\ntotal = total + i\nNext i\nWhile total < 8\ntotal = total + 1\nWend\nSelect Case total\nCase 8\nSetPlayerEnergy(p, total)\nExit Function\nCase Else\nMain = Continue\nEnd Select\nEnd Function',
  );
  const c = ctx();
  assert.equal(r.execute('test-only', c).value, 1);
  assert.equal(c.session.state.energy, 8);
  assert.equal(
    testOnly('Function Main() As Long\nMain = -2147483648\nEnd Function').execute('test-only', ctx()).value,
    -2147483648,
  );
  assert.throws(() => r.execute('test-only', ctx(), {recursion: 1000}), /budget/i);
});
test('test-only staged transaction does not leak mutation through caller aliases on failure', () => {
  const c = ctx(),
    state = c.session.state,
    before = structuredClone(state);
  const r = testOnly('Sub Main(p As Long)\nSetPlayerEnergy(p, 255)\nNoSuchCapability()\nEnd Sub');
  assert.throws(() => r.execute('test-only', c), /Unknown function/);
  assert.deepEqual(state, before);
});
test('test-only native authority, physical vs currency counts, parameter sharing and absent/present unsupported', () => {
  const c = ctx();
  assert.throws(() => runtime.execute('USEOBJ1', {...c, playerId: 2}), /authority/);
  assert.equal(runtime.execute('not_present', c).value, 0);
  assert.throws(() => runtime.execute('COLORS', c), /authority/);
  const r = testOnly('Function Main(p As Long) As Long\nMain = RunScript1("child", 1)\nEnd Function', [
    {name: 'child', source: 'Function Main(p As Long) As Long\nMain = HasObj(p, 6)\nEnd Function'},
  ]);
  c.session.inventory.items = [{slot: 1, objectId: 6, quantity: 12, value: 12, equipped: false}];
  assert.equal(r.execute('test-only', c).value, 12);
  c.session.inventory.items[0].quantity = 1;
  assert.throws(() => r.execute('test-only', c), /inventory/);
});
test('test-only bare zero-argument native syntax resolves original source capacity', () => {
  const r = testOnly('Function Main() As Long\nMain = GetMaxUsers\nEnd Function');
  assert.equal(r.execute('test-only', ctx()).value, 80);
});
test('test-only injected RNG and bounded timer scheduling executes unchanged source at inclusive deadline, isolated and transactional', () => {
  const c = ctx();
  Object.assign(c, {now: 1000, runtimeTimers: Array(20).fill(null), randomValues: [0.75], randomIndex: 0});
  const r = testOnly(
    'Function Main(p As Long) As Long\nTimer(p, 2, "USEOBJ1")\nMain = Random(4)\nEnd Function',
    corpus.rows.filter(r => r.name === 'USEOBJ1'),
  );
  assert.equal(r.execute('test-only', c).value, 3);
  assert.equal(c.runtimeTimers[0].due, 3000);
  assert.equal(c.randomIndex, 1);
  const other = ctx();
  other.runtimeTimers = Array(20).fill(null);
  other.now = 3000;
  assert.equal(r.runDueTimers(other).length, 0);
  c.now = 2999;
  assert.equal(r.runDueTimers(c).length, 0);
  c.now = 3000;
  assert.equal(r.runDueTimers(c)[0].messages[0].color, 10);
  assert.equal(c.runtimeTimers[0], null);
  c.runtimeTimers[0] = {due: 3000, name: 'COLORS', player: 1};
  const before = structuredClone(c);
  assert.throws(() => runtime.runDueTimers(c), /authority/);
  assert.deepEqual(c, before);
});
