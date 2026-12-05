import test from 'node:test';
import assert from 'node:assert/strict';
import {worldEvents} from '../../game/live/events.mjs';
import {reduceWorldEvents} from '../../public/world-protocol.mjs';
const item = {slot: 1, objectId: 6, quantity: 100, value: 100, durability: null, equipped: false};
function view() {
  return {
    sessionId: 'private-test',
    worldEpoch: 'a',
    self: 1,
    mapRef: {id: 5, version: 'v'},
    state: {mapId: 5, x: 5, y: 5, direction: 1, hp: 20, maxHp: 20},
    players: [],
    combat: {supported: true, message: 'source', monsters: []},
    inventory: {capacity: 20, level: 1, items: [item]},
    bank: null,
    character: null,
    appearance: null,
    spells: {readyAt: 0, spells: []},
    shop: null,
    repair: null,
    death: null,
    projectileEffect: null,
    groundItems: [],
    ordinaryDoors: [],
    unlockedDoors: [],
  };
}

test('opening a bank and transferring money reconstructs both stable slot lists and metadata exactly', () => {
  const before = view(),
    after = structuredClone(before);
  after.bank = {
    balance: 30,
    capacity: 30,
    moneyObjectId: 6,
    npc: {id: 1, name: 'Banker'},
    items: [{...item, value: 2, quantity: 2}],
  };
  after.inventory.items[0].value = 70;
  after.inventory.items[0].quantity = 70;
  const events = worldEvents(before, after),
    wire = JSON.parse(JSON.stringify(events)),
    decoded = reduceWorldEvents(before, wire);
  for (const key of Object.keys(after)) assert.deepEqual(decoded[key], after[key], key);
  assert.deepEqual(before, view(), 'event encoder/decoder must not mutate previous snapshots');
  assert.deepEqual(
    events.find(e => e.type === 'inventory.slot.update'),
    {type: 'inventory.slot.update', id: 1, changes: {quantity: 70, value: 70}},
  );
});
