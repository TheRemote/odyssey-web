// Shops show their stock with display objects (attribute 21): the picture of an object
// with nothing anyone can pick up. Attribute 7 still spawns real objects elsewhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SharedGroundItems} from '../../game/items/ground.mjs';
import {SHOPS, convertShop} from '../../tools/shop_display_objects.mjs';

const read = p => JSON.parse(readFileSync(new URL(`../../data/game/${p}`, import.meta.url)));
const catalog = read('catalog.json');

test('the shops hold display objects, not objects to pick up', () => {
  for (const id of SHOPS.keys()) {
    const map = read(`maps/map_${String(id).padStart(4, '0')}.json`);
    assert.equal(convertShop(map), 0, `map ${id} has no attribute 7 left in the shop`);
    assert.ok(
      map.chunks.some(c => c.tiles.some(t => t[6] === 21)),
      `map ${id} shows its stock`,
    );
  }
  // A reward room keeps its real objects.
  assert.ok(read('maps/map_0295.json').chunks.some(c => c.tiles.some(t => t[6] === 7)));
});

test('a display object spawns nothing; attribute 7 does', () => {
  const ground = new SharedGroundItems(catalog, {
    resetTime: 600000,
    hooks: {present: new Set(), run: () => ({ok: true, message: ''})},
  });
  const map = (att, id) => ({
    id,
    tiles: Array.from({length: 144}, (_, i) => ({
      x: i % 12,
      y: Math.floor(i / 12),
      att: i === 13 ? att : 0,
      attData: i === 13 ? [1, 0, 0, 0] : [0, 0, 0, 0],
      att2: 0,
    })),
  });
  assert.equal(ground.list(map(21, 900)).length, 0);
  assert.equal(ground.list(map(7, 901)).length, 1);
});
