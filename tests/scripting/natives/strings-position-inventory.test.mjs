// Test-only contexts, not earned player grants. Source: qa/batch07-source-notes.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../../game/scripting/runtime.mjs';
import {Affixes} from '../../../game/items/affixes.mjs';
const load = p => JSON.parse(readFileSync(p));
const corpus = load('data/game/scripts.json');
const catalog = load('data/game/catalog.json');
const map = load('data/source/game/maps/map_0001.json');
const registry = createGameRegistry(catalog, {
  maps: new Map([[1, map]]),
  affixes: new Affixes(load('data/game/extended-catalog.json')),
});
const runtime = new ScriptRuntime(corpus, registry);
const ctx = () => ({
  playerId: 1,
  mapId: 1,
  parameters: [1, 0, 0, 0, 0, 0],
  session: {
    state: {mapId: 1, x: 3, y: 7, direction: 2},
    inventory: {
      items: [
        {slot: 1, objectId: 56, quantity: 1, value: 50, durability: 50, equipped: false, suffix: 9},
        {slot: 20, objectId: 56, quantity: 1, value: 50, durability: 50, equipped: true, suffix: 9},
      ],
    },
  },
});
function run(body, c = ctx(), result = 'LONG') {
  return new ScriptRuntime(
    {
      ...corpus,
      rows: [{name: 'test-only', source: `Function Main(p As Long) As ${result}\n${body}\nEnd Function`}],
    },
    registry,
  ).execute('test-only', c);
}
test('source string natives: ASCII case-insensitive VB Boolean, order, signed decimal and 1-based InStr', () => {
  assert.equal(run('Main = StrCmp("Crendale", "cRENDale")').value, -1);
  assert.equal(run('Main = StrCmp("a", "b")').value, 0);
  assert.equal(run('Main = StrCat("left", "right")', ctx(), 'STRING').value, 'leftright');
  assert.equal(run('Main = Str(-2147483648)', ctx(), 'STRING').value, '-2147483648');
  assert.equal(run('Main = InStr("AbCd", "BC")').value, 2);
  assert.equal(run('Main = InStr("abc", "z")').value, 0);
  assert.equal(run('Main = InStr("abc", "")').value, 1);
  assert.equal(run('Main = InStr("", "")').value, 0);
  assert.equal(run('Main = StrCmp("é", "É")').value, -1, 'ANSI (Windows-1252) case-insensitive');
  assert.throws(() => run('Main = Str("1")'), /LONG/);
});
test('position natives read authoritative state, validate missing context and deny foreign players', () => {
  assert.equal(run('Main = GetPlayerX(p) * 100 + GetPlayerY(p) * 10 + GetPlayerDirection(p)').value, 372);
  for (const name of ['GetPlayerX', 'GetPlayerY', 'GetPlayerDirection']) {
    assert.throws(() => run(`Main = ${name}(2)`), /authority/);
    const c = ctx();
    c.session.state = {};
    assert.throws(() => run(`Main = ${name}(p)`, c), /position/);
  }
});
test('inventory slots read bag only, including empty/invalid slot default0 and equipped exclusion', () => {
  assert.equal(run('Main = GetPlayerInvObject(p, 1)').value, 56);
  for (const slot of [0, 2, 20, 21]) assert.equal(run(`Main = GetPlayerInvObject(p, ${slot})`).value, 0);
  const c = ctx();
  c.session.inventory.items.push({...c.session.inventory.items[0]});
  assert.throws(() => run('Main = GetPlayerInvObject(p, 1)', c), /inventory/);
  assert.throws(() => run('Main = GetPlayerInvObject(2, 1)'), /authority/);
});
test('SetItemSuffix mutates real supported bag item, preserves equipment, and denies unsupported affix effects transactionally', () => {
  const c = ctx();
  run('SetItemSuffix(p, 1, 0)', c);
  assert.equal(c.session.inventory.items[0].suffix, 0);
  assert.equal(c.session.inventory.items[1].suffix, 9);
  run('SetItemSuffix(p, 1, 9)', c);
  assert.equal(c.session.inventory.items[0].suffix, 9);
  for (const slot of [0, 2, 20, 21]) {
    const before = structuredClone(c);
    run(`SetItemSuffix(p, ${slot}, 0)`, c);
    assert.deepEqual(c, before);
  }
  // Outside a Byte is VB overflow (an error); any Byte is stored (no row: no effect).
  for (const suffix of [-1, 256]) {
    const before = structuredClone(c);
    assert.throws(() => run(`SetItemSuffix(p, 1, ${suffix})`, c), /suffix|modifier|overflow/i);
    assert.deepEqual(c, before);
  }
  run('SetItemSuffix(p, 1, 1)', c);
  assert.equal(c.session.inventory.items[0].suffix, 1);
  run('SetItemSuffix(p, 1, 9)', c);
  const item = c.session.inventory.items[0],
    before = structuredClone(c);
  assert.throws(
    () => run('SetItemSuffix(p, 1, 0)\nMain = ReadIniInt("blocked-test.ini","test","value",0)', c),
    /Unsupported native/,
  );
  assert.deepEqual(c, before);
  assert.equal(item.suffix, 9);
  c.session.inventory.items[0] = {slot: 1, objectId: 6, quantity: 3, value: 3, equipped: false};
  const cash = structuredClone(c);
  run('SetItemSuffix(p, 1, 9)', c);
  assert.deepEqual(c, cash);
});
test('unchanged GETOBJ407 over-cap warns but continues; USEOBJ56 scans20 bag slots', () => {
  const c = ctx();
  c.parameters[1] = 6;
  const powder = runtime.execute('GETOBJ407', c);
  assert.equal(powder.value, 0);
  assert.match(powder.messages[0].text, /Blinding Powder/);
  c.parameters[1] = 1;
  assert.equal(runtime.execute('GETOBJ407', c).messages.length, 0);
  const ring = runtime.execute('USEOBJ56', c);
  assert.equal(ring.value, 0);
  assert.equal(c.session.inventory.items[0].suffix, 0);
  assert.equal(c.session.inventory.items[1].suffix, 9);
  assert.equal(ring.trace.filter(t => t.name === 'GetPlayerInvObject').length, 20);
  assert.equal(ring.trace.filter(t => t.name === 'SetItemSuffix').length, 1);
});
