import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SharedGroundItems} from '../../game/items/ground.mjs';
import {Affixes} from '../../game/items/affixes.mjs';
const load = p => JSON.parse(readFileSync(new URL('../../' + p, import.meta.url)));
const catalog = load('data/game/catalog.json'),
  affixes = new Affixes(load('data/game/extended-catalog.json'));
const map = id => load(`data/source/game/maps/map_${String(id).padStart(4, '0')}.json`);
const ground = () =>
  new SharedGroundItems(catalog, {
    affixes,
    hooks: {present: new Set(), run: () => ({ok: true, message: ''})},
  });

test('real map 206 dagger: pickup needs the same tile, restores durability, and is gone for everyone afterwards', () => {
  const g = ground(),
    m = map(206),
    session = {
      state: {mapId: 206, x: 4, y: 4, hp: 100, maxHp: 100},
      inventory: {items: [], capacity: 20, level: 1},
    };
  const dagger = g.list(m).find(o => o.x === 5 && o.y === 4);
  assert.equal(dagger.objectId, 1);
  assert.equal(dagger.value, 100);
  assert.equal(g.pickup(session, m, dagger.key).ok, false);
  session.state.x = 5;
  assert.equal(g.pickup(session, m, dagger.key).ok, true);
  assert.deepEqual(session.inventory.items[0], {
    slot: 1,
    objectId: 1,
    quantity: 1,
    equipped: false,
    value: 100,
    durability: 100,
  });
  assert.equal(g.pickup(session, m, dagger.key).ok, false);
  assert.equal(session.inventory.items.length, 1);
  assert.equal(
    g.list(m).some(o => o.key === dagger.key),
    false,
  );
});

test('original bank coins stack onto carried gold; a full bag or forged key leaves the ground unchanged', () => {
  const g = ground(),
    m = map(5);
  const full = {
    state: {mapId: 5, x: 9, y: 1, hp: 100, maxHp: 100},
    inventory: {
      items: Array.from({length: 20}, (_, i) => ({
        slot: i + 1,
        objectId: 1,
        quantity: 1,
        value: 100,
        durability: 100,
        equipped: false,
      })),
      capacity: 20,
      level: 1,
    },
  };
  const coins = g.list(m).find(o => o.objectId === 6);
  assert.equal(coins.value, 5);
  assert.equal(g.pickup(full, m, coins.key).ok, false);
  assert.ok(
    g.list(m).some(o => o.key === coins.key),
    'still on the ground',
  );
  const s = {
    state: {mapId: 5, x: 9, y: 1, hp: 100, maxHp: 100},
    inventory: {
      items: [{slot: 1, objectId: 6, quantity: 5, value: 5, durability: null, equipped: false}],
      capacity: 20,
      level: 1,
    },
  };
  assert.equal(g.pickup(s, m, coins.key).ok, true);
  assert.equal(s.inventory.items[0].value, 10);
  assert.equal(g.pickup(s, m, 'forged').ok, false);
});
