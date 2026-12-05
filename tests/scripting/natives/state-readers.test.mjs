// Synthetic reference contexts, not gameplay grants or real-source coverage.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../../game/scripting/runtime.mjs';
const corpus = JSON.parse(readFileSync('data/game/scripts.json'));
const registry = createGameRegistry(JSON.parse(readFileSync('data/game/catalog.json')));
const context = () => ({
  playerId: 1,
  parameters: [1, 0, 0, 0, 0, 0],
  session: {
    character: {classId: 1, experience: 1234},
    inventory: {items: [{slot: 1, objectId: 48, value: 0, quantity: 1, durability: null, equipped: false}]},
  },
});
function run(body, c = context()) {
  return new ScriptRuntime(
    {
      ...corpus,
      rows: [{name: 'test-only-readers', source: `Function Main(p As Long) As Long\n${body}\nEnd Function`}],
    },
    registry,
  ).execute('test-only-readers', c);
}
function atomicFailure(body, mutate, pattern) {
  const c = context();
  mutate(c);
  const before = structuredClone(c),
    alias = c.session.inventory.items;
  assert.throws(() => run(`TakeObj(p, 48, 1)\n${body}`, c), pattern);
  assert.deepEqual(c, before);
  assert.deepEqual(alias, before.session.inventory.items);
}
test('GetPlayerExperience reads saved LONG experience with authority and atomic invalid-state rejection', () => {
  for (const experience of [0, 1234, 2147483647]) {
    const c = context();
    c.session.character.experience = experience;
    const before = structuredClone(c);
    assert.equal(run('Main = GetPlayerExperience(p)', c).value, experience);
    assert.deepEqual(c, before);
  }
  for (const v of [undefined, null, -1, 2147483648, 1.5, '1234'])
    atomicFailure(
      'Main = GetPlayerExperience(p)',
      c => (c.session.character.experience = v),
      /experience context/i,
    );
  atomicFailure('Main = GetPlayerExperience(2)', () => {}, /authority/);
  atomicFailure('Main = GetPlayerExperience(p)', c => delete c.session.character, /experience context/i);
});
test('GetPlayerBank reads balance and treats only absent old-save bank as zero without initialization', () => {
  const old = context(),
    before = structuredClone(old);
  assert.equal(run('Main = GetPlayerBank(p)', old).value, 0);
  assert.deepEqual(old, before);
  assert.equal(Object.hasOwn(old.session, 'bank'), false);
  for (const balance of [0, 500, 2147483647]) {
    const c = context();
    c.session.bank = {balance, capacity: 30, items: []};
    const before = structuredClone(c);
    assert.equal(run('Main = GetPlayerBank(p)', c).value, balance);
    assert.deepEqual(c, before);
  }
  for (const bank of [null, {}, [], {balance: -1}, {balance: 2147483648}, {balance: 1.5}, {balance: '5'}])
    atomicFailure('Main = GetPlayerBank(p)', c => (c.session.bank = bank), /bank context/i);
  atomicFailure('Main = GetPlayerBank(2)', () => {}, /authority/);
  const missing = {playerId: 1, parameters: [1, 0, 0, 0, 0, 0]};
  assert.throws(() => run('Main = GetPlayerBank(p)', missing), /bank context/i);
});
test('GetPlayerInvValue reads raw bag value not quantity and excludes equipped entries', () => {
  const c = context();
  c.session.inventory.items.push(
    {slot: 2, objectId: 1, value: 57, quantity: 1, durability: 57, equipped: false},
    {slot: 3, objectId: 407, value: 2147483647, quantity: 2147483647, durability: null, equipped: false},
    {slot: 4, objectId: 11, value: 20, quantity: 1, durability: 20, equipped: true},
  );
  const before = structuredClone(c);
  for (const [slot, want] of [
    [1, 0],
    [2, 57],
    [3, 2147483647],
    [4, 0],
    [20, 0],
    [0, 0],
    [21, 0],
    [-1, 0],
  ])
    assert.equal(run(`Main = GetPlayerInvValue(p, ${slot})`, c).value, want);
  assert.deepEqual(c, before);
  for (const value of [undefined, -1, 2147483648, 1.5, '20'])
    atomicFailure(
      'Main = GetPlayerInvValue(p, 2)',
      c =>
        c.session.inventory.items.push({
          slot: 2,
          objectId: 1,
          value,
          quantity: 1,
          durability: value,
          equipped: false,
        }),
      /inventory value context/i,
    );
  atomicFailure('Main = GetPlayerInvValue(2, 1)', () => {}, /authority/);
  atomicFailure(
    'Main = GetPlayerInvValue(p, 1)',
    c => c.session.inventory.items.push({...c.session.inventory.items[0]}),
    /inventory context/i,
  );
});
test('GetPlayerEquipped maps original slots independently of bag slots and rejects ambiguous equipment', () => {
  const c = context();
  const ids = [1, 11, 4, 5, 53];
  c.session.inventory.items.push(
    ...ids.map((objectId, i) => ({
      slot: 20 - i,
      objectId,
      value: 20,
      quantity: 1,
      durability: 20,
      equipped: true,
    })),
  );
  const before = structuredClone(c);
  for (const [slot, want] of [
    [1, 1],
    [2, 11],
    [3, 4],
    [4, 5],
    [5, 53],
    [6, 0],
    [0, 0],
    [7, 0],
  ])
    assert.equal(run(`Main = GetPlayerEquipped(p, ${slot})`, c).value, want);
  assert.deepEqual(c, before);
  const empty = context();
  assert.equal(run('Main = GetPlayerEquipped(p, 1)', empty).value, 0);
  atomicFailure('Main = GetPlayerEquipped(2, 1)', () => {}, /authority/);
  atomicFailure(
    'Main = GetPlayerEquipped(p, 1)',
    c =>
      c.session.inventory.items.push({
        slot: 2,
        objectId: 48,
        value: 0,
        quantity: 1,
        durability: null,
        equipped: true,
      }),
    /equipment context/i,
  );
  atomicFailure(
    'Main = GetPlayerEquipped(p, 1)',
    c =>
      c.session.inventory.items.push(
        ...[2, 3].map(slot => ({slot, objectId: 1, value: 20, quantity: 1, durability: 20, equipped: true})),
      ),
    /equipment context/i,
  );
});
test('StrLen counts supported ANSI characters and rejects unevidenced encoding atomically', () => {
  for (const [text, want] of [
    ['', 0],
    ['a', 1],
    ['Odyssey', 7],
    ['a b!', 4],
    ['x'.repeat(4096), 4096],
  ])
    assert.equal(run(`Main = StrLen("${text}")`).value, want);
  for (const text of ['é', '😀', 'a\u0000b'])
    atomicFailure(`Main = StrLen("${text}")`, () => {}, /StrLen ANSI context/i);
  assert.throws(() => run('Main = StrLen(123)'), /STRING|type/i);
});
test('unchanged CTF rejection reads actual experience without entering unsupported warp/flag branch', () => {
  const row = corpus.rows.find(r => r.name === 'ctfwarp');
  assert.ok(row);
  const c = context();
  c.mapId = 1;
  c.session.state = {mapId: 1};
  c.session.inventory.level = 1;
  const before = structuredClone(c),
    r = new ScriptRuntime(corpus, registry).execute(row.name, c);
  assert.deepEqual(c, before);
  assert.equal(r.messages.length, 1);
  assert.match(r.messages[0].text, /level 1 and be on map 1/);
  assert.ok(r.trace.some(t => t.name === 'GetPlayerExperience'));
  assert.equal(
    r.trace.some(t => t.name === 'PlayerWarp'),
    false,
  );
});
