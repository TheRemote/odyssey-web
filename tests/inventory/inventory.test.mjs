import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';

const root = new URL('../../', import.meta.url);
const catalog = JSON.parse(readFileSync(new URL('data/game/catalog.json', root)));

test('new sessions have the verified empty inventory and independent state', async () => {
  const {Inventory} = await import('../../game/items/inventory.mjs');
  const engine = new Inventory(catalog);
  const first = engine.createState();
  assert.deepEqual(first, {items: [], capacity: 20, level: 1});
  assert.notEqual(first.items, engine.createState().items);
});

test('equipment fixture toggles by stable slot without turning durability into quantity', async () => {
  const {Inventory} = await import('../../game/items/inventory.mjs');
  const engine = new Inventory(catalog);
  // Unit-test fixture only: this dagger is NOT granted to playable characters.
  const state = engine.createState();
  state.items.push({slot: 1, objectId: 1, quantity: 1, equipped: false, value: 100, durability: 100});
  // EquipObject moves the weapon out of the bag to equipment position 1 (slot 21).
  assert.equal(engine.action(state, {action: 'equip', slot: 1}).ok, true);
  assert.equal(state.items[0].equipped, true);
  assert.equal(state.items[0].slot, 21, 'the bag slot is freed');
  assert.equal(state.items[0].quantity, 1);
  assert.equal(state.items[0].durability, 100);
  assert.equal(engine.action(state, {action: 'unequip', slot: 21}).ok, true);
  assert.equal(state.items[0].equipped, false);
  assert.equal(state.items[0].slot, 1, 'UnEquipObject returns it to the first free bag slot');
});

test('invalid actions and missing slots reject without mutation or exceptions', async () => {
  const {Inventory} = await import('../../game/items/inventory.mjs');
  const engine = new Inventory(catalog);
  const state = engine.createState();
  for (const request of [
    null,
    {},
    {action: 'drop', slot: 1},
    {action: 'equip', slot: 0},
    {action: 'equip', slot: 21},
    {action: 'equip', slot: '1'},
    {action: 'equip', slot: 1.5},
    {action: 'equip', slot: 1},
  ]) {
    const before = JSON.stringify(state);
    const result = engine.action(state, request);
    assert.equal(result.ok, false);
    assert.equal(typeof result.message, 'string');
    assert.equal(JSON.stringify(state), before);
  }
});

test('use rejects unported systems without consuming items', async () => {
  const {Inventory} = await import('../../game/items/inventory.mjs');
  const engine = new Inventory(catalog);
  // Fixtures cover actual catalog object types; no playable grants.
  for (const type of [5, 6, 7]) {
    const object = catalog.objects.find(o => o.type === type);
    assert.ok(object, `actual object type ${type}`);
    const state = {items: [{slot: 1, objectId: object.id, quantity: 1, equipped: false}], level: 1};
    for (const action of ['use', 'equip', 'unequip']) {
      const before = JSON.stringify(state);
      const result = engine.action(state, {action, slot: 1});
      assert.equal(result.ok, false, `type ${type} ${action}`);
      assert.match(result.message, /not supported|cannot|not equipped/i);
      assert.equal(JSON.stringify(state), before);
    }
  }
});

test('equipment categories are exclusive while separate categories coexist', async () => {
  const {Inventory} = await import('../../game/items/inventory.mjs');
  const engine = new Inventory(catalog);
  const state = {
    items: [1, 1, 4, 5].map((objectId, i) => ({slot: i + 1, objectId, quantity: 1, equipped: false})),
    level: 1,
  };
  // Dagger, dagger, chainmail, coif; test level is raised only for these fixtures.
  state.level = 100;
  for (const slot of [1, 2, 3, 4]) assert.equal(engine.action(state, {action: 'equip', slot}).ok, true);
  // The second dagger replaces the first, which returns to the first free bag slot.
  assert.deepEqual(
    state.items.map(i => [i.equipped, i.slot]),
    [
      [false, 1],
      [true, 21],
      [true, 23],
      [true, 24],
    ],
  );
  assert.equal(engine.action(state, {action: 'unequip', slot: 21}).ok, true);
  assert.deepEqual(
    state.items.map(i => [i.equipped, i.slot]),
    [
      [false, 1],
      [false, 2],
      [true, 23],
      [true, 24],
    ],
  );
  state.items.push(
    ...Array.from({length: 18}, (_, i) => ({
      slot: i + 3,
      objectId: 6,
      quantity: 1,
      value: 1,
      equipped: false,
    })),
  );
  assert.match(
    engine.action(state, {action: 'unequip', slot: 23}).message,
    /inventory is full/,
    'unequipping needs a free bag slot',
  );
});

test('level requirements and unknown class restrictions fail closed before replacement', async () => {
  const {Inventory} = await import('../../game/items/inventory.mjs');
  const engine = new Inventory(catalog);
  const objects = [
    catalog.objects.find(o => [1, 2, 3, 4, 8].includes(o.type) && o.levelRequired > 1),
    catalog.objects.find(o => [1, 2, 3, 4, 8].includes(o.type) && o.classRestrictionMask > 0),
  ];
  for (const object of objects) {
    assert.ok(object);
    const state = {items: [{slot: 1, objectId: object.id, quantity: 1, equipped: false}], level: 1};
    const before = JSON.stringify(state);
    const result = engine.action(state, {action: 'equip', slot: 1});
    assert.equal(result.ok, false);
    assert.match(result.message, /level|class/i);
    assert.equal(JSON.stringify(state), before);
  }
});

test('repeated transitions reject explicitly and unknown objects cannot equip', async () => {
  const {Inventory} = await import('../../game/items/inventory.mjs');
  const engine = new Inventory(catalog);
  const state = {
    items: [
      {slot: 1, objectId: 1, quantity: 1, equipped: false},
      {slot: 2, objectId: 999999, quantity: 1, equipped: false},
    ],
    level: 1,
  };
  assert.equal(engine.action(state, {action: 'unequip', slot: 1}).ok, false);
  assert.equal(engine.action(state, {action: 'use', slot: 1}).ok, true);
  assert.equal(engine.action(state, {action: 'equip', slot: 1}).ok, false);
  assert.equal(engine.action(state, {action: 'equip', slot: 2}).ok, false);
  assert.equal(state.items[0].equipped, true);
  assert.equal(state.items[1].equipped, false);
});

test('exporter derives sanitized catalog and EMPTY starter config from schema-aligned CSV', async () => {
  const result = spawnSync('python', ['tools/export_catalog.py', '--stdout'], {cwd: root, encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr);
  const catalog = JSON.parse(result.stdout);
  assert.equal(catalog.objects.length, 542);
  assert.deepEqual(catalog.startingItems, []);
  assert.deepEqual(
    catalog.startingConfig,
    Array.from({length: 8}, (_, i) => ({slot: i + 1, objectId: 0, value: 0})),
  );
  assert.deepEqual(
    catalog.objects.find(o => o.id === 1),
    {
      id: 1,
      name: 'Rusty Dagger',
      description: '',
      sprite: 243,
      type: 1,
      data: [10, 8, 0, 0],
      classRestrictionMask: 0,
      levelRequired: 0,
      sellPrice: 10,
      flags: 6,
    },
  );
  assert.deepEqual(catalog.spriteSheet, {
    asset: 'objects_rsc.png',
    width: 32,
    cellSize: 32,
    columns: 1,
    indexBase: 1,
  });
  for (const object of catalog.objects)
    assert.deepEqual(
      Object.keys(object).sort(),
      [
        'id',
        'name',
        'description',
        'sprite',
        'type',
        'data',
        'classRestrictionMask',
        'levelRequired',
        'sellPrice',
        'flags',
      ].sort(),
    );
  assert.deepEqual(JSON.parse(readFileSync(new URL('data/game/catalog.json', root))), catalog);
});

test('projectile weapons share the weapon slot and ammunition needs a matching launcher (EquipObject / Use Object case 11)', async () => {
  const {Inventory} = await import('../../game/items/inventory.mjs');
  const engine = new Inventory(catalog);
  const launcher = catalog.objects.find(
    o =>
      o.type === 10 &&
      o.levelRequired <= 1 &&
      !o.classRestrictionMask &&
      [o.data[1], o.data[2], o.data[3]].some(id => catalog.objects.find(a => a.id === id)?.type === 11),
  );
  assert.ok(launcher, 'a real projectile weapon with real ammunition');
  const ammo = catalog.objects.find(
    o => o.type === 11 && [launcher.data[1], launcher.data[2], launcher.data[3]].includes(o.id),
  );
  const sword = catalog.objects.find(o => o.type === 1 && o.levelRequired <= 1 && !o.classRestrictionMask);
  const state = {
    items: [
      {slot: 21, objectId: sword.id, quantity: 1, equipped: true},
      {slot: 2, objectId: launcher.id, quantity: 1, equipped: false},
      {slot: 3, objectId: ammo.id, quantity: 5, value: 5, equipped: false},
    ],
    level: 1,
  };
  assert.match(engine.action(state, {action: 'equip', slot: 3}, {classId: 1}).message, /projectile weapon/);
  assert.equal(engine.action(state, {action: 'equip', slot: 2}, {classId: 1}).ok, true);
  assert.deepEqual(
    [state.items[0].equipped, state.items[0].slot, state.items[1].slot],
    [false, 1, 21],
    'the sword swaps back into the bag',
  );
  assert.equal(engine.action(state, {action: 'equip', slot: 3}, {classId: 1}).ok, true);
  assert.equal(state.items[2].slot, 3, 'equipped ammunition stays in its bag slot');
  assert.equal(engine.action(state, {action: 'equip', slot: 1}, {classId: 1}).ok, true);
  assert.deepEqual(
    state.items.map(i => [i.equipped, i.slot]),
    [
      [true, 21],
      [false, 1],
      [false, 3],
    ],
    'a melee weapon also unloads the ammunition',
  );
});
