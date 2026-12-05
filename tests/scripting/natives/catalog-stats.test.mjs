// Synthetic conformance contexts; original source scenarios labelled separately.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../../game/scripting/runtime.mjs';
import {scriptRuntime} from '../../../game/scripting/library.mjs';
const corpus = JSON.parse(readFileSync('data/game/scripts.json'));
const catalog = JSON.parse(readFileSync('data/game/catalog.json'));
const world = JSON.parse(readFileSync('data/game/character-config.json')).world;
const registry = createGameRegistry(catalog, {world});
const context = () => ({
  playerId: 1,
  mapId: 678,
  parameters: [1, 0, 0, 0, 0, 0],
  session: {
    state: {mapId: 678, x: 4, y: 5, direction: 2},
    inventory: {
      level: 1,
      items: [{slot: 1, objectId: 48, value: 0, quantity: 1, durability: null, equipped: false}],
    },
  },
});
function run(body, c = context(), bindings = registry) {
  return new ScriptRuntime(
    {
      ...corpus,
      rows: [
        {name: 'test-only-catalog-stats', source: `Function Main(p As Long) As Long\n${body}\nEnd Function`},
      ],
    },
    bindings,
  ).execute('test-only-catalog-stats', c);
}
function atomicFailure(body, pattern, c = context(), bindings = registry) {
  const before = structuredClone(c),
    alias = c.session.inventory.items;
  assert.throws(() => run(`TakeObj(p, 48, 1)\n${body}`, c, bindings), pattern);
  assert.deepEqual(c, before);
  assert.deepEqual(alias, before.session.inventory.items);
}
test('GetObjectName returns exact original catalog text via STRING native result', () => {
  for (const id of [1, 48, 407]) {
    const c = context(),
      before = structuredClone(c),
      r = run(`PlayerMessage(p, GetObjectName(${id}), 7)`, c);
    assert.equal(r.messages[0].text, catalog.objects.find(o => o.id === id).name);
    assert.deepEqual(c, before);
  }
  // modScript.bas GetObjectName: outside 1..MaxObjects (or an unused record) the result is "".
  for (const id of [0, -1, 1001, 65535])
    assert.equal(
      run(`PlayerMessage(p, StrCat("[", StrCat(GetObjectName(${id}), "]")), 7)`, context()).messages[0].text,
      '[]',
    );
  const bad = structuredClone(catalog);
  bad.objects.find(o => o.id === 48).name = null;
  atomicFailure(
    'PlayerMessage(p, GetObjectName(48), 7)',
    /object.*context/i,
    context(),
    createGameRegistry(bad, {world}),
  );
});
test('GetObjectType reads exact catalog type including zero and denies unknown catalog entries atomically', () => {
  for (const object of catalog.objects) {
    const c = context(),
      before = structuredClone(c);
    assert.equal(run(`Main = GetObjectType(${object.id})`, c).value, object.type);
    assert.deepEqual(c, before);
  }
  // modScript.bas GetObjectType: outside 1..MaxObjects (or an unused record) the result is 0.
  for (const id of [0, -1, 1001, 65535]) assert.equal(run(`Main = GetObjectType(${id})`, context()).value, 0);
  const bad = structuredClone(catalog);
  bad.objects.find(o => o.id === 48).type = '5';
  atomicFailure('Main = GetObjectType(48)', /object.*context/i, context(), createGameRegistry(bad, {world}));
});
test('GetPlayerAgility preserves original constant30 instead of inferring stats from progression', () => {
  for (const level of [1, 80]) {
    const c = context();
    c.session.inventory.level = level;
    c.session.stats = {agility: 99};
    const before = structuredClone(c);
    assert.equal(run('Main = GetPlayerAgility(p)', c).value, 30);
    assert.deepEqual(c, before);
  }
  atomicFailure('Main = GetPlayerAgility(2)', /authority/);
});
test('GetPlayerStrength reads the live server world Byte (editable World options), never session stats', () => {
  for (const value of [0, 10, 255]) {
    const config = {StatStrength: 99},
      bindings = createGameRegistry(catalog, {world: config});
    config.StatStrength = value;
    const c = context();
    c.session.stats = {strength: 123};
    const before = structuredClone(c);
    assert.equal(run('Main = GetPlayerStrength(p)', c, bindings).value, value);
    assert.deepEqual(c, before);
  }
  for (const config of [
    null,
    {},
    {StatStrength: -1},
    {StatStrength: 256},
    {StatStrength: 1.5},
    {StatStrength: '10'},
  ])
    atomicFailure(
      'Main = GetPlayerStrength(p)',
      /strength.*context/i,
      context(),
      createGameRegistry(catalog, {world: config}),
    );
  atomicFailure('Main = GetPlayerStrength(2)', /authority/);
});
test('gameplay interpreter receives verified world config for unchanged MONSTERDIE130 low and high level branches', () => {
  const c = context(),
    before = structuredClone(c),
    r = scriptRuntime.execute('MONSTERDIE130', c);
  assert.equal(r.value, 0);
  assert.deepEqual(c, before);
  assert.deepEqual(r.messages, []);
  assert.ok(r.trace.some(t => t.name === 'GetPlayerStrength'));
  const zero = new ScriptRuntime(corpus, createGameRegistry(catalog, {world: {StatStrength: 0}}));
  assert.match(zero.execute('MONSTERDIE130', context()).messages[0].text, /Type \/train/);
  assert.equal(
    r.trace.some(t => t.name === 'PlayerWarp'),
    false,
  );
  const high = context();
  high.session.inventory.level = 11;
  const h = scriptRuntime.execute('MONSTERDIE130', high);
  assert.equal(h.value, 0);
  /* original 679 (5,11) in world coordinates */ const at = JSON.parse(
    readFileSync(new URL('../../../data/game/legacy.json', import.meta.url)),
  ).maps[679];
  assert.equal(high.session.state.mapId, at.map);
  assert.equal(high.session.state.x, at.x + 5);
  assert.equal(high.session.state.y, at.y + 11);
  assert.ok(h.trace.some(t => t.name === 'PlayerWarp'));
});
test('SetPlayerDirection mutates only facing and preserves original invalid-direction no-change branch', () => {
  for (const direction of [0, 1, 2, 3, -1, 4, 2147483647]) {
    const c = context(),
      before = structuredClone(c),
      r = run(`SetPlayerDirection(p, ${direction})`, c);
    const expected = structuredClone(before);
    if (direction >= 0 && direction <= 3) expected.session.state.direction = direction;
    assert.equal(r.value, 0);
    assert.deepEqual(c, expected);
  }
  atomicFailure('SetPlayerDirection(2, 0)', /authority/);
  const missing = context();
  delete missing.session.state;
  atomicFailure('SetPlayerDirection(p, 0)', /direction.*context/i, missing);
  const bad = context();
  bad.session.state.mapId = 1;
  atomicFailure('SetPlayerDirection(p, 0)', /direction.*context/i, bad);
});
test('SetPlayerDirection and preceding consumption roll back aliases on later native failure', () => {
  const c = context(),
    before = structuredClone(c),
    stateAlias = c.session.state,
    bagAlias = c.session.inventory.items;
  assert.throws(
    () =>
      run(
        'TakeObj(p, 48, 1)\nSetPlayerDirection(p, 0)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
        c,
      ),
    /Unsupported native ReadIniInt/,
  );
  assert.deepEqual(c, before);
  assert.deepEqual(stateAlias, before.session.state);
  assert.deepEqual(bagAlias, before.session.inventory.items);
});
test('unchanged map177_8_5 (now MAP1_128_137) sets original Up without moving or consuming items', () => {
  for (const direction of [0, 1, 2, 3]) {
    const c = context();
    c.session.state.direction = direction;
    const expected = structuredClone(c);
    expected.session.state.direction = 0;
    const rt = new ScriptRuntime(corpus, registry),
      r = rt.execute('MAP1_128_137', c); /* map177_8_5 in world coordinates */
    assert.equal(r.value, 0);
    assert.deepEqual(c, expected);
    assert.deepEqual(r.trace.find(t => t.name === 'SetPlayerDirection').args, [1, 0]);
  }
});
