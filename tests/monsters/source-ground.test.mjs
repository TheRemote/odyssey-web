import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SharedGroundItems} from '../../game/items/ground.mjs';
import {Affixes} from '../../game/items/affixes.mjs';
const load = p => JSON.parse(readFileSync(new URL('../../' + p, import.meta.url)));
const catalog = load('data/game/catalog.json'),
  affixes = new Affixes(load('data/game/extended-catalog.json'));
test('the 80-slot object capacity applies per map, not across the entire world', () => {
  const ground = new SharedGroundItems(catalog, {now: () => 1000, rng: () => 0.99, affixes}),
    a = load('data/source/game/maps/map_2117.json'),
    b = load('data/source/game/maps/map_0119.json'),
    // (Not a stackable: gold dropped on gold joins the pile instead of taking a slot.)
    o = catalog.objects.find(o => o.type === 5);
  while (ground.list(a).length < 80)
    assert.equal(ground.drop(a, {objectId: o.id, value: 1, x: 0, y: 0}).ok, true);
  assert.equal(ground.drop(a, {objectId: o.id, value: 1, x: 0, y: 0}).ok, false);
  for (let i = 0; i < 3; i++) assert.equal(ground.drop(b, {objectId: o.id, value: 1, x: 0, y: 0}).ok, true);
});
test('source-created drops support every object category on arbitrary original maps, including remote maps', () => {
  const ground = new SharedGroundItems(catalog, {now: () => 1000, rng: () => 0.99, affixes}),
    map = load('data/source/game/maps/map_2117.json');
  for (const type of [...new Set(catalog.objects.map(o => o.type))]) {
    const object = catalog.objects.find(o => o.type === type),
      result = ground.drop(map, {objectId: object.id, value: 3, x: 5, y: 5});
    assert.equal(result.ok, true, `source object category ${type}: ${result.message}`);
    const item = ground.maps.get(2117).items.at(-1),
      expected = [1, 2, 3, 4].includes(type)
        ? object.data[0] * 10
        : type === 8
          ? object.data[1] * 10
          : [6, 11].includes(type)
            ? 3
            : 0;
    assert.equal(item.value, expected);
    assert.equal(item.mapId, 2117);
  }
});
