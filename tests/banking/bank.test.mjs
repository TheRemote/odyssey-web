import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync, existsSync} from 'node:fs';
const read = path => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url)));
const catalog = read('data/game/catalog.json'),
  npcs = read('data/game/npcs.json'),
  map = read('data/source/game/maps/map_0005.json');
const engine = async () => new (await import('../../game/npcs/bank.mjs')).Bank(npcs, catalog);
// Unit-only fixtures: never playable grants.
const item = (slot = 1, objectId = 6, value = 700) => ({
  slot,
  objectId,
  quantity: [6, 42].includes(objectId) ? value : 1,
  value,
  durability: objectId === 1 ? value : null,
  equipped: false,
});
const session = () => ({
  state: {mapId: 5, x: 0, y: 11, hp: 100},
  inventory: {items: [item()], capacity: 20, level: 1},
});
const reject = (bank, s, request, m = map) => {
  const before = structuredClone(s);
  const result = bank.action(s, m, request);
  assert.equal(result.ok, false, result.message);
  assert.equal(typeof result.message, 'string');
  assert.deepEqual(s, before);
};

test('money deposit and withdrawal preserve old-save bag and isolate sessions', async () => {
  const bank = await engine(),
    s = session(),
    other = session();
  assert.equal(bank.action(s, map, {action: 'depositMoney', amount: 500}).ok, true);
  assert.deepEqual(s.bank, {balance: 500, capacity: 30, items: []});
  assert.equal(s.inventory.items[0].value, 200);
  assert.equal(s.inventory.items[0].quantity, 200);
  assert.equal(bank.action(s, map, {action: 'withdrawMoney', amount: 100}).ok, true);
  assert.equal(s.bank.balance, 400);
  assert.equal(s.inventory.items[0].value, 300);
  assert.deepEqual(other, session());
  assert.equal(bank.validate(s.bank), true);
  assert.equal(bank.action(s, map, {action: 'depositMoney', amount: 300}).ok, true);
  assert.deepEqual(s.inventory.items, []);
  assert.equal(bank.action(s, map, {action: 'withdrawMoney', amount: 700}).ok, true);
  assert.deepEqual(s.inventory.items, [item()]);
  assert.equal(s.bank.balance, 0);
});

test('money requests reject invalid context, amounts, insufficient funds, full bag and overflow atomically', async () => {
  const bank = await engine();
  for (const amount of [undefined, null, 0, -1, 0.5, '1', NaN, Infinity, 2147483648, 701])
    reject(bank, session(), {action: 'depositMoney', amount});
  for (const action of [null, {}, {action: 'bad'}, {action: 'withdrawMoney', amount: 1}])
    reject(bank, session(), action);
  for (const state of [{hp: 0}, {hp: -1}, {mapId: 4}, {x: 12}, {x: 0.5}]) {
    const s = session();
    Object.assign(s.state, state);
    reject(bank, s, {action: 'depositMoney', amount: 1});
  }
  reject(bank, session(), {action: 'depositMoney', amount: 1}, read('data/source/game/maps/map_0004.json'));
  const s = session();
  s.bank = {balance: 2147483647, capacity: 30, items: []};
  reject(bank, s, {action: 'depositMoney', amount: 1});
  s.bank.balance = 1;
  s.inventory.items[0] = item(1, 6, 2147483647);
  reject(bank, s, {action: 'withdrawMoney', amount: 1});
  s.inventory.items = Array.from({length: 20}, (_, i) => item(i + 1, 66, 0));
  reject(bank, s, {action: 'withdrawMoney', amount: 1});
  s.inventory.items.pop();
  assert.equal(bank.action(s, map, {action: 'withdrawMoney', amount: 1}).ok, true);
  assert.equal(s.inventory.items.find(i => i.objectId === 6).slot, 20);
});

test('physical banking preserves durability and stable 1-based slots without granting extras', async () => {
  const bank = await engine(),
    s = session();
  s.inventory.items = [item(7, 1, 37), item(4, 66, 0)];
  assert.equal(bank.action(s, map, {action: 'depositItem', slot: 7}).ok, true);
  assert.deepEqual(s.bank.items, [item(1, 1, 37)]);
  assert.deepEqual(s.inventory.items, [item(4, 66, 0)]);
  assert.equal(bank.validate(s.bank), true);
  assert.equal(bank.action(s, map, {action: 'depositItem', slot: 4}).ok, true);
  assert.equal(bank.action(s, map, {action: 'withdrawItem', slot: 1}).ok, true);
  assert.deepEqual(s.inventory.items, [item(1, 1, 37)]);
  assert.equal(s.bank.items[0].slot, 2);
  const view = bank.describe(s, map);
  view.items[0].value = 999;
  assert.equal(s.bank.items[0].value, 0);
});

test('source value-item partial deposit/withdraw merges ammo and currency without clipping', async () => {
  const bank = await engine();
  for (const id of [6, 42]) {
    const s = session();
    s.inventory.items = [item(8, id, 100)];
    assert.equal(bank.action(s, map, {action: 'depositItem', slot: 8, amount: 25}).ok, true);
    assert.deepEqual(s.bank.items, [item(1, id, 25)]);
    assert.deepEqual(s.inventory.items, [item(8, id, 75)]);
    assert.equal(bank.action(s, map, {action: 'depositItem', slot: 8, amount: 25}).ok, true);
    assert.equal(s.bank.items[0].value, 50);
    assert.equal(bank.action(s, map, {action: 'withdrawItem', slot: 1, amount: 10}).ok, true);
    assert.equal(s.inventory.items[0].value, 60);
    assert.equal(s.bank.items[0].value, 40);
    assert.equal(bank.action(s, map, {action: 'withdrawItem', slot: 1}).ok, true);
    assert.deepEqual(s.bank.items, []);
    assert.equal(s.inventory.items[0].value, 100);
    reject(bank, s, {action: 'depositItem', slot: 8, amount: 101});
    for (const amount of [0, -1, 0.5, '1', null, 2147483648])
      reject(bank, s, {action: 'depositItem', slot: 8, amount});
    s.bank = {balance: 0, capacity: 30, items: [item(1, id, 2147483647)]};
    reject(bank, s, {action: 'depositItem', slot: 8, amount: 1});
    s.bank.items[0].value = 1;
    s.bank.items[0].quantity = 1;
    s.inventory.items = [item(8, id, 2147483647)];
    reject(bank, s, {action: 'withdrawItem', slot: 1});
  }
  const s = session();
  s.inventory.items = [item(2, 1, 37)];
  reject(bank, s, {action: 'depositItem', slot: 2, amount: 1});
});

test('persisted bank validator rejects malformed state and engine rejects tampering without mutation', async () => {
  const bank = await engine();
  const valid = {balance: 3, capacity: 30, items: [item(30, 1, 37)]};
  assert.equal(bank.validate(valid), true);
  for (const bad of [
    null,
    undefined,
    {},
    {...valid, balance: -1},
    {...valid, balance: 1.5},
    {...valid, balance: '1'},
    {...valid, balance: 2147483648},
    {...valid, capacity: 29},
    {...valid, extra: 1},
    {...valid, items: {}},
    {...valid, items: new Array(1)},
    {...valid, items: [null]},
    {...valid, items: [item(1, 1, 37), item(1, 66, 0)]},
  ])
    assert.equal(bank.validate(bad), false);
  for (const change of [
    {slot: 0},
    {slot: 31},
    {slot: '1'},
    {objectId: 99999},
    {quantity: 2},
    {value: -1},
    {value: 2147483648},
    {durability: 38},
    {equipped: true},
    {itemPrefix: 1},
  ])
    assert.equal(bank.validate({...valid, items: [{...item(1, 1, 37), ...change}]}), false);
  for (const change of [{quantity: 4}, {durability: 0}, {value: 0, quantity: 0}, {equipped: true}])
    assert.equal(bank.validate({...valid, items: [{...item(), ...change}]}), false);
  for (const bad of [null, {}, {...valid, balance: -1}, {...valid, items: [item(0, 66, 0)]}]) {
    const s = session();
    s.bank = bad;
    reject(bank, s, {action: 'depositMoney', amount: 1});
    reject(bank, s, {action: 'depositItem', slot: 1});
  }
  for (const change of [
    {slot: 0},
    {objectId: 99999},
    {quantity: 1},
    {value: -1},
    {durability: 0},
    {equipped: true},
  ]) {
    const s = session();
    Object.assign(s.inventory.items[0], change);
    reject(bank, s, {action: 'depositMoney', amount: 1});
    reject(bank, s, {action: 'depositItem', slot: 1});
  }
  for (const inventory of [
    null,
    {items: null},
    {items: [null]},
    {items: [item(), item()]},
    {...session().inventory, capacity: 21},
  ]) {
    const s = session();
    s.inventory = inventory;
    reject(bank, s, {action: 'depositMoney', amount: 1});
  }
});

test('equipped, invalid slots, physical partials and full destinations reject atomically', async () => {
  const bank = await engine(),
    s = session();
  s.inventory.items = [{...item(2, 1, 37), equipped: true}];
  reject(bank, s, {action: 'depositItem', slot: 2});
  s.inventory.items[0].equipped = false;
  for (const slot of [0, 21, -1, 1.5, '2', null, undefined]) reject(bank, s, {action: 'depositItem', slot});
  s.bank = {balance: 0, capacity: 30, items: [item(1, 1, 37)]};
  reject(bank, s, {action: 'withdrawItem', slot: 1, amount: 1});
  for (const slot of [0, 31, -1, 1.5, '1', null, undefined]) reject(bank, s, {action: 'withdrawItem', slot});
  s.bank.items = Array.from({length: 30}, (_, i) => item(i + 1, 66, 0));
  reject(bank, s, {action: 'depositItem', slot: 2});
  s.inventory.items = Array.from({length: 20}, (_, i) => item(i + 1, 66, 0));
  reject(bank, s, {action: 'withdrawItem', slot: 1});
});

test('bank policy exactly regenerates from private schema-aligned data and script hook names', async () => {
  const {BANK_POLICY} = await import('../../game/npcs/bank.mjs');
  const generated = JSON.parse(
    execFileSync(
      'python',
      [
        '-c',
        String.raw`
import csv,json,re
from pathlib import Path
p=Path('.')
s=(p/'data/source/schema.sql').read_text()
f=re.findall(r'\[([^]]+)\]',s.split('CREATE TABLE [Data]')[1].split(');')[0])
r=next(csv.reader((p/'data/source/tables/Data.csv').open()))
hooks={'getObjectIds':set(),'dropObjectIds':set()}
for row in csv.reader((p/'data/source/tables/Scripts.csv').open()):
 m=re.fullmatch(r'(GETOBJ|DROPOBJ)(\d+)',row[0],re.I)
 if m: hooks['getObjectIds' if m[1].upper()=='GETOBJ' else 'dropObjectIds'].add(int(m[2]))
print(json.dumps({'moneyObjectId':int(r[f.index('ObjMoney')]),**{k:sorted(v) for k,v in hooks.items()}}))
`,
      ],
      {cwd: new URL('../../', import.meta.url), encoding: 'utf8'},
    ),
  );
  assert.deepEqual(BANK_POLICY, generated);
});

test('existing directional GETOBJ and DROPOBJ hooks fail closed rather than being bypassed', async () => {
  const bank = await engine();
  const physical = id => ({
    ...item(1, id, 0),
    durability: [1, 2, 3, 4, 8].includes(catalog.objects.find(o => o.id === id).type) ? 0 : null,
  });
  const s = session();
  s.inventory.items = [physical(252)];
  reject(bank, s, {action: 'depositItem', slot: 1});
  s.bank = {balance: 0, capacity: 30, items: [physical(252)]};
  reject(bank, s, {action: 'withdrawItem', slot: 1});
  s.inventory.items = [physical(48)];
  assert.equal(bank.action(s, map, {action: 'depositItem', slot: 1}).ok, true);
  reject(bank, s, {action: 'withdrawItem', slot: 2});
});

test('empty bank is isolated, validated and described only at original bank NPCs', async () => {
  const bank = await engine(),
    s = session();
  const a = bank.createState(),
    b = bank.createState();
  assert.deepEqual(a, {balance: 0, items: [], capacity: 30});
  assert.equal(bank.validate(a), true);
  a.items.push(item());
  assert.deepEqual(b.items, []);
  const before = structuredClone(s),
    view = bank.describe(s, map);
  assert.equal(view.balance, 0);
  assert.equal(view.capacity, 30);
  assert.equal(view.moneyObjectId, 6);
  assert.deepEqual(view.items, []);
  assert.equal(view.npc.name, 'Banker Tyler');
  assert.deepEqual(s, before);
  assert.equal(bank.describe(s, read('data/source/game/maps/map_0004.json')), null);
});
