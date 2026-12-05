import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SharedGroundItems} from '../../game/items/ground.mjs';
import {SourceCombat} from '../../game/combat/combat.mjs';
import {SourceCharacters} from '../../game/players/characters.mjs';
import {Affixes} from '../../game/items/affixes.mjs';
import {GroundItems} from '../../game/items/ground-rules.mjs';
import {Bank} from '../../game/npcs/bank.mjs';
const load = p => JSON.parse(readFileSync(new URL('../../' + p, import.meta.url)));
const catalog = load('data/game/catalog.json');
const config = load('data/game/character-config.json');
const monsters = load('data/game/monsters.json');
const affixes = new Affixes(
  JSON.parse(readFileSync(new URL('../../data/game/extended-catalog.json', import.meta.url))),
);
const characters = new SourceCharacters(config, catalog, affixes);
const map30 = JSON.parse(readFileSync(new URL('../../data/source/game/maps/map_0030.json', import.meta.url)));
const maps = new Map([[30, map30]]);
const bank = new Bank(
  JSON.parse(readFileSync(new URL('../../data/game/npcs.json', import.meta.url))),
  catalog,
  new Affixes(JSON.parse(readFileSync(new URL('../../data/game/extended-catalog.json', import.meta.url)))),
);
const ground = new GroundItems(catalog, {affixes, resetTime: 300000});
const combat = new SourceCombat(monsters, new Map([[30, map30]]), {
  now: () => 1000,
  rng: () => 0.99,
  characters,
  ground,
  bank,
  maxLevel: 80,
  catalog,
});

test('shared ground items: monster drops are visible to all players on the map', async t => {
  const shared = new SharedGroundItems(catalog, {
    now: () => 1000,
    rng: () => 0.5,
    resetTime: 300000,
    affixes,
  });
  const map = maps.get(30);
  const result = shared.drop(map, {objectId: 1, value: 1, x: 5, y: 5});
  assert.equal(result.ok, true);

  const session1 = {state: {mapId: 30, x: 5, y: 5, hp: 50}, inventory: {items: []}};
  const session2 = {state: {mapId: 30, x: 5, y: 5, hp: 50}, inventory: {items: []}};

  const items1 = shared.list(map);
  const dropped = items1.find(i => !i.mapGround);
  assert.ok(dropped, 'monster drop should appear in shared ground');

  const items2 = shared.list(map);
  const dropped2 = items2.find(i => !i.mapGround);
  assert.ok(dropped2, 'second player should see the same drop');
  assert.equal(dropped2.id, dropped.id);
});

test('shared ground items: pickup race - only one player gets the item', async t => {
  const affixes2 = new Affixes(
    JSON.parse(readFileSync(new URL('../../data/game/extended-catalog.json', import.meta.url))),
  );
  const shared = new SharedGroundItems(catalog, {
    now: () => 1000,
    rng: () => 0.5,
    resetTime: 300000,
    affixes: affixes2,
  });
  const result = shared.drop(map30, {objectId: 6, value: 100, x: 5, y: 5});
  assert.equal(result.ok, true);

  const session1 = {state: {mapId: 30, x: 5, y: 5, hp: 50}, inventory: {items: []}};
  const session2 = {state: {mapId: 30, x: 5, y: 5, hp: 50}, inventory: {items: []}};

  const pick1 = shared.pickup(session1, map30, `loot:30:${result.item.id}`);
  const pick2 = shared.pickup(session2, map30, `loot:30:${result.item.id}`);

  const successCount = [pick1.ok, pick2.ok].filter(Boolean).length;
  assert.equal(successCount, 1, 'only one player can pick up the item');

  const winner = pick1.ok ? session1 : session2;
  const gold = winner.inventory.items.find(i => i.objectId === 6);
  assert.ok(gold, 'winner should have the gold in inventory');
});

test('shared ground items: expired items are cleaned up', async t => {
  const affixes2 = new Affixes(
    JSON.parse(readFileSync(new URL('../../data/game/extended-catalog.json', import.meta.url))),
  );
  const shared = new SharedGroundItems(catalog, {
    now: () => 1000,
    rng: () => 0.5,
    resetTime: 300000,
    affixes: affixes2,
  });
  const result = shared.drop(map30, {objectId: 6, value: 100, x: 5, y: 5});
  assert.equal(result.ok, true);

  shared.now = () => 1000 + 300000 + 10000;
  const items = shared.list(map30);
  const dropped = items.find(i => !i.mapGround);
  assert.ok(!dropped, 'expired drop should be cleaned up');
});

test('shared ground items: map reset clears dynamic drops', async t => {
  const affixes2 = new Affixes(
    JSON.parse(readFileSync(new URL('../../data/game/extended-catalog.json', import.meta.url))),
  );
  const shared = new SharedGroundItems(catalog, {
    now: () => 1000,
    rng: () => 0.5,
    resetTime: 300000,
    affixes: affixes2,
    world: {onEvent: () => {}, advance: () => {}},
  });
  const result = shared.drop(map30, {objectId: 6, value: 100, x: 5, y: 5});
  assert.equal(result.ok, true);

  shared.maps.delete(30);
  const items = shared.list(map30);
  const dropped = items.find(i => !i.mapGround);
  assert.ok(!dropped, 'map reset should clear dynamic drops');
});

test('shared ground items: persistent map-ground objects survive reset', async t => {
  const affixes2 = new Affixes(
    JSON.parse(readFileSync(new URL('../../data/game/extended-catalog.json', import.meta.url))),
  );
  const shared = new SharedGroundItems(catalog, {
    now: () => 1000,
    rng: () => 0.5,
    resetTime: 300000,
    affixes: affixes2,
    world: {onEvent: () => {}, advance: () => {}},
  });
  const result = shared.drop(map30, {objectId: 6, value: 100, x: 5, y: 5});
  assert.equal(result.ok, true);

  shared.maps.delete(30);
  const items = shared.list(map30);
  const persistent = items.filter(i => i.mapGround);
  assert.ok(persistent.length > 0, 'persistent map-ground objects should survive reset');
});
