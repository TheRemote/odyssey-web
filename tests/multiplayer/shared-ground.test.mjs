import test from 'node:test';
import assert from 'node:assert/strict';
import {SharedGroundItems} from '../../game/items/ground.mjs';
import {Affixes} from '../../game/items/affixes.mjs';
import {readFileSync} from 'node:fs';

const catalog = JSON.parse(readFileSync(new URL('../../data/game/catalog.json', import.meta.url)));
const extendedCatalog = JSON.parse(
  readFileSync(new URL('../../data/game/extended-catalog.json', import.meta.url)),
);
const hookPolicy = JSON.parse(readFileSync(new URL('../../data/game/hook-policy.json', import.meta.url)));

function makeGround() {
  return new SharedGroundItems(catalog, {
    resetTime: hookPolicy.objectResetTime,
    hooks: {present: new Set(), run: () => ({ok: true, message: ''})},
    affixes: new Affixes(extendedCatalog),
  });
}

function makeMap(tilesOverrides = {}) {
  const tiles = Array(144)
    .fill(null)
    .map((_, i) => ({
      x: i % 12,
      y: Math.floor(i / 12),
      att: 0,
      attData: [0, 0, 0, 0],
      att2: 0,
      ground: 0,
      ground2: 0,
      bg1: 0,
      bg2: 0,
      fg1: 0,
      fg2: 0,
    }));
  for (const [idx, override] of Object.entries(tilesOverrides)) {
    Object.assign(tiles[Number(idx)], override);
  }
  return {id: 5, tiles};
}

test('shared ground: drop by one player is visible and pickable by another on same map', async () => {
  const ground = makeGround();

  const sessionB = {
    state: {mapId: 5, x: 5, y: 5, hp: 20, maxHp: 20},
    inventory: {items: [], level: 1, capacity: 20},
    death: null,
    gender: 1,
    sprite: 1,
  };
  const map = makeMap({[5 * 12 + 5]: {x: 5, y: 5, att: 0, attData: [0, 0, 0, 0], att2: 0}});
  const drop = ground.drop(map, {objectId: 6, value: 1, x: 5, y: 5}); // Gold Coins = objectId 6
  assert.equal(drop.ok, true);
  const listA = ground.list(map);
  const listB = ground.list(map);
  assert.equal(listA.length, 1);
  assert.equal(listB.length, 1);
  assert.equal(listA[0].objectId, 6);
  assert.equal(listB[0].objectId, 6);
  assert.equal(listA[0].key, listB[0].key, 'both sessions see same loot identity');
  const pickup = ground.pickup(sessionB, map, listB[0].key);
  assert.equal(pickup.ok, true);
  const listA2 = ground.list(map);
  assert.equal(listA2.length, 0, 'picked up by B disappears from A');
});

test('shared ground: player drop transfers inventory item to ground with original identity/value', async () => {
  const ground = makeGround();
  const session = {
    state: {mapId: 5, x: 5, y: 5, hp: 20, maxHp: 20},
    inventory: {
      items: [{slot: 1, objectId: 6, quantity: 1, value: 1, durability: null, equipped: false}],
      level: 1,
      capacity: 20,
    },
    death: null,
    gender: 0,
    sprite: 1,
  };
  const map = makeMap({[5 * 12 + 5]: {x: 5, y: 5, att: 0, attData: [0, 0, 0, 0], att2: 0}});
  const drop = ground.playerDrop(session, map, {slot: 1});
  assert.equal(drop.ok, true);
  const list = ground.list(map);
  assert.equal(list.length, 1);
  assert.equal(list[0].objectId, 6);
  assert.equal(list[0].value, 1);
  assert.equal(session.inventory.items.length, 0);
});

test('shared ground: drop fails when ground slots exhausted (80)', async () => {
  const ground = makeGround();

  const map = makeMap({[5 * 12 + 5]: {x: 5, y: 5, att: 0, attData: [0, 0, 0, 0], att2: 0}});
  // (A tile apiece: gold dropped on gold joins the pile instead of taking a slot.)
  for (let i = 0; i < 80; i++) {
    const r = ground.drop(map, {objectId: 6, value: 1, x: i % 12, y: Math.floor(i / 12)});
    if (!r.ok) break;
  }
  const result = ground.drop(map, {objectId: 6, value: 1, x: 8, y: 6});
  assert.equal(result.ok, false);
  assert.equal(result.message, 'Ground is full; loot cannot be created.');
});

test('shared ground: map tiles with att=7 provide persistent ground objects independent of drops', async () => {
  const ground = makeGround();

  // Map 5 has att=7 at (9,1) with Gold Coins (objectId 6), value 5
  const map = makeMap({[9 * 12 + 1]: {x: 9, y: 1, att: 7, attData: [6, 0, 0, 5], att2: 0}});
  const list = ground.list(map);
  assert.equal(list.length, 1);
  assert.equal(list[0].objectId, 6);
  assert.equal(list[0].value, 5);
  assert.ok(list[0].key.startsWith('5:9:1'), 'map ground uses coord key');
  assert.equal(list[0].mapGround, true);
});

test('shared ground: separate maps have independent loot pools (each map starts nextId at 1)', async () => {
  const ground = makeGround();

  const map5 = makeMap({[5 * 12 + 5]: {x: 5, y: 5, att: 0, attData: [0, 0, 0, 0], att2: 0}});
  const tiles6 = Array(144)
    .fill(null)
    .map((_, i) => ({
      x: i % 12,
      y: Math.floor(i / 12),
      att: 0,
      attData: [0, 0, 0, 0],
      att2: 0,
      ground: 0,
      ground2: 0,
      bg1: 0,
      bg2: 0,
      fg1: 0,
      fg2: 0,
    }));
  tiles6[6 * 12 + 6] = {
    x: 6,
    y: 6,
    att: 0,
    attData: [0, 0, 0, 0],
    att2: 0,
    ground: 0,
    ground2: 0,
    bg1: 0,
    bg2: 0,
    fg1: 0,
    fg2: 0,
  };
  const map6 = {id: 6, tiles: tiles6};
  ground.drop(map5, {objectId: 6, value: 1, x: 5, y: 5});
  ground.drop(map6, {objectId: 6, value: 1, x: 6, y: 6});
  const list5 = ground.list(map5);
  const list6 = ground.list(map6);
  assert.equal(list5.length, 1);
  assert.equal(list6.length, 1);
  // Each map has its own nextId counter, so both get loot:1
  // Loot keys name their area, so items of neighbouring areas never collide in one view.
  assert.equal(list5[0].key, 'loot:5:1');
  assert.equal(list6[0].key, 'loot:6:1');
  assert.equal(list5[0].mapId, 5);
  assert.equal(list6[0].mapId, 6);
});

test('shared ground: expired loot is cleaned up automatically', async () => {
  let now = 1000000;
  const ground = new SharedGroundItems(catalog, {
    now: () => now,
    resetTime: 300000,
    hooks: {present: new Set(), run: () => ({ok: true, message: ''})},
    affixes: new Affixes(extendedCatalog),
  });

  const map = makeMap({[5 * 12 + 5]: {x: 5, y: 5, att: 0, attData: [0, 0, 0, 0], att2: 0}});
  ground.drop(map, {objectId: 6, value: 1, x: 5, y: 5});
  assert.equal(ground.list(map).length, 1);
  now += 400000; // past expiry
  assert.equal(ground.list(map).length, 0, 'expired loot removed');
});

test('shared ground: natural objects and dynamic loot allocate from the same stable eighty-slot table', () => {
  const ground = makeGround(),
    map = makeMap({13: {att: 7, attData: [6, 0, 0, 5]}});
  const result = ground.drop(map, {objectId: 6, value: 9, x: 5, y: 5});
  assert.equal(result.ok, true);
  const items = ground.list(map);
  assert.equal(items.length, 2);
  assert.deepEqual(
    items.map(i => i.slot),
    [0, 1],
    'dynamic allocation must reserve the original natural slot',
  );
  // (A tile apiece, skipping (5, 5): gold dropped on gold joins the pile instead of a slot.)
  const tiles = Array.from({length: 144}, (_, i) => [i % 12, Math.floor(i / 12)]).filter(
    ([x, y]) => !(x === 5 && y === 5),
  );
  for (let i = 0; i < 78; i++)
    assert.equal(ground.drop(map, {objectId: 6, value: 1, x: tiles[i][0], y: tiles[i][1]}).ok, true);
  assert.equal(ground.drop(map, {objectId: 6, value: 1, x: tiles[78][0], y: tiles[78][1]}).ok, false);
  assert.equal(ground.list(map).length, 80);
  assert.equal(new Set(ground.list(map).map(i => i.slot)).size, 80);
});

test('shared ground: natural pickup is global and leaves stable holes reusable by dynamic loot', () => {
  const ground = makeGround(),
    map = makeMap({13: {att: 7, attData: [6, 0, 0, 5]}, 14: {att: 7, attData: [6, 0, 0, 7]}});
  const player = () => ({
      state: {mapId: 5, x: 1, y: 1, hp: 20},
      inventory: {items: [], capacity: 20, level: 1},
    }),
    a = player(),
    b = player();
  const first = ground.list(map)[0];
  assert.equal(ground.pickup(a, map, first.key).ok, true);
  assert.equal(
    ground.list(map).some(i => i.key === first.key),
    false,
    'natural item disappears for every viewer',
  );
  assert.equal(ground.pickup(b, map, first.key).ok, false);
  assert.equal(ground.pickup(a, map, first.key).ok, false);
  assert.equal(a.inventory.items[0].quantity, 5);
  assert.equal(b.inventory.items.length, 0);
  assert.equal(ground.list(map)[0].slot, 1, 'later natural slots must not shift into the hole');
  const drop = ground.drop(map, {objectId: 6, value: 9, x: 5, y: 5});
  assert.equal(drop.item.slot, 0);
  assert.equal(new Set(ground.list(map).map(i => i.slot)).size, 2);
});

test('shared ground: slot metadata round-trips without reviving erased natural objects or losing empty coordinates', () => {
  const ground = makeGround(),
    map = makeMap({13: {att: 7, attData: [6, 0, 0, 5]}, 14: {att: 7, attData: [6, 0, 0, 7]}});
  ground.list(map);
  ground.destroy(map, 0);
  const snapshot = ground.serialize(map.id),
    restored = makeGround();
  restored.deserialize(map.id, snapshot);
  assert.deepEqual(restored.list(map), ground.list(map));
  assert.deepEqual(restored.slot(map, 0), {x: 1, y: 1, objectId: 0, value: 0, prefix: 0, suffix: 0});
  assert.equal(restored.drop(map, {objectId: 6, value: 9, x: 5, y: 5}).item.slot, 0);
});

test('shared ground: persistent map ground (att=7) never expires', async () => {
  let now = 1000000;
  const ground = new SharedGroundItems(catalog, {
    now: () => now,
    resetTime: 300000,
    hooks: {present: new Set(), run: () => ({ok: true, message: ''})},
    affixes: new Affixes(extendedCatalog),
  });

  const map = makeMap({[9 * 12 + 1]: {x: 9, y: 1, att: 7, attData: [6, 0, 0, 5], att2: 0}});
  assert.equal(ground.list(map).length, 1);
  now += 400000;
  assert.equal(ground.list(map).length, 1, 'map ground never expires');
});

test('shared ground: stackable items dropped where the same item lies join that pile', () => {
  const ground = makeGround();
  const map = makeMap();
  // Two gold drops on one tile: one pile of 30; on another tile: a pile of its own.
  assert.equal(ground.drop(map, {objectId: 6, value: 10, x: 3, y: 3}).ok, true);
  const second = ground.drop(map, {objectId: 6, value: 20, x: 3, y: 3});
  assert.equal(second.ok, true);
  ground.drop(map, {objectId: 6, value: 5, x: 4, y: 3});
  const gold = ground.list(map).filter(i => i.objectId === 6);
  assert.deepEqual(gold.map(i => [i.x, i.y, i.value]).sort(), [
    [3, 3, 30],
    [4, 3, 5],
  ]);
  // Something that does not stack (wine, a plain object) makes a pile per drop.
  ground.drop(map, {objectId: 7, value: 0, x: 3, y: 3});
  ground.drop(map, {objectId: 7, value: 0, x: 3, y: 3});
  assert.equal(ground.list(map).filter(i => i.objectId === 7).length, 2);
  // A player dropping gold onto the pile adds to it too.
  const session = {
    state: {mapId: 5, x: 3, y: 3, hp: 20, maxHp: 20},
    inventory: {
      items: [{slot: 1, objectId: 6, value: 12, quantity: 12, durability: null, equipped: false}],
      level: 1,
      capacity: 20,
    },
    death: null,
  };
  const dropped = ground.playerDrop(session, map, {slot: 1, amount: 4});
  assert.equal(dropped.ok, true, dropped.message);
  assert.equal(ground.list(map).find(i => i.objectId === 6 && i.x === 3).value, 34);
  assert.equal(session.inventory.items[0].value, 8);
});
