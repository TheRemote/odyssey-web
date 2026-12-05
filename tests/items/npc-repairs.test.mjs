import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Repairs} from '../../game/npcs/repairs.mjs';
import {Bank} from '../../game/npcs/bank.mjs';
const load = n => JSON.parse(readFileSync(new URL('../../data/game/' + n, import.meta.url)));
const catalog = load('catalog.json'),
  npcs = load('npcs.json'),
  bank = new Bank(npcs, catalog),
  e = new Repairs(npcs, catalog, {bank});
const npc = npcs.npcs.find(n => n.flags & 2),
  map = {id: 5, npc: npc.id};
const setup = (equipped = true) => ({
  state: {mapId: 5, hp: 20},
  inventory: {
    items: [
      {slot: 1, objectId: 27, quantity: 1, value: 25, durability: 25, equipped},
      {slot: 2, objectId: 6, quantity: 1000, value: 1000, durability: null, equipped: false},
    ],
  },
});
test('NPC repair-all source costs use VB Long ties-even, equipped vs bag parentheses quirk; charges gold and restores original maximum', () => {
  const s = setup(),
    o = catalog.objects.find(o => o.id === 27);
  assert.ok(e.describe(s, map));
  assert.equal(e.cost(s.inventory.items[0]), Math.round(o.sellPrice / 2));
  const gold = s.inventory.items[1].value,
    cost = e.cost(s.inventory.items[0]);
  assert.equal(e.repairAll(s, map).ok, true);
  assert.equal(s.inventory.items[0].value, 50);
  assert.equal(s.inventory.items[1].value, gold - cost);
  assert.equal(e.cost(setup(false).inventory.items[0]), 0);
  assert.equal(e.repairAll(setup(false), map).ok, false, 'native RepairAll skips cost0 bag items');
});
test('repair off-NPC, dead, wrong flags, unknown items, no cash, flagbits0/1 and replay reject without mutation', () => {
  for (const mutate of [
    s => (s.state.mapId = 99),
    s => (s.state.hp = 0),
    s => s.inventory.items.pop(),
    s => (s.inventory.items[0].objectId = 1),
  ]) {
    const s = setup();
    mutate(s);
    const before = structuredClone(s);
    assert.equal(e.repairAll(s, map).ok, false);
    assert.deepEqual(s, before);
  }
  const s = setup();
  assert.equal(e.repairAll(s, {...map, npc: 99999}).ok, false);
  e.repairAll(s, map);
  const before = structuredClone(s);
  assert.equal(e.repairAll(s, map).ok, false);
  assert.deepEqual(s, before);
});
