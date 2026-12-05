// Key doors (Att 3, modProcess.bas Case 10 type 7): a fitting key opens the
// shared door slot for ten seconds for every player on the map.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Keys} from '../../game/items/keys.mjs';
import {World} from '../../game/world/movement.mjs';
import {SharedDoors} from '../../game/world/doors.mjs';
const load = p => JSON.parse(readFileSync(p)),
  catalog = load('data/game/catalog.json'),
  policy = load('data/game/hook-policy.json');
const keyHolder = (mapId, x, y, direction, objectId) => ({
  state: {mapId, x, y, direction, hp: 10},
  inventory: {level: 1, items: [{slot: 1, objectId, value: 0, quantity: 1, equipped: false}]},
});
test('real Carved Key 44 opens the original map 1022 door for everyone, is consumed, and the slot expires after ten seconds', () => {
  let now = 1000;
  const map = load('data/source/game/maps/map_1022.json'),
    doors = new SharedDoors({now: () => now}),
    world = new World(new Map([[1022, map]]), {doors, now: () => now}),
    keys = new Keys(catalog, policy, {now: () => now});
  const s = keyHolder(1022, 5, 11, 0, 44),
    other = {...structuredClone(s.state)};
  assert.equal(world.move(structuredClone(s.state), 'up').ok, false);
  assert.equal(keys.use(s, map, 1, doors).ok, true);
  assert.equal(s.inventory.items.length, 0, 'Data(0)=0 keys are consumed');
  assert.equal(world.move(other, 'up').ok, true, 'another player walks through the opened door');
  assert.equal(map.tiles.find(t => t.x === 5 && t.y === 10).att, 3);
  now = 11000;
  assert.equal(doors.listOpen(1022).length, 1);
  now++;
  assert.equal(doors.listOpen(1022).length, 0);
});
test('wrong target, dead holder, wrong object, present USEOBJ hook and full door slots reject without changes', () => {
  const map = load('data/source/game/maps/map_1022.json'),
    k = new Keys(catalog, policy);
  for (const change of [
    s => (s.state.hp = 0),
    s => (s.state.hp = NaN),
    s => (s.state.direction = 3),
    s => (s.inventory.items[0].objectId = 45),
    s => (s.inventory.items[0].quantity = 2),
  ]) {
    const s = keyHolder(1022, 5, 11, 0, 44);
    change(s);
    const old = structuredClone(s);
    assert.equal(k.use(s, map, 1, new SharedDoors()).ok, false);
    assert.deepEqual(s, old);
  }
  const p = structuredClone(policy);
  p.present.push('USEOBJ44');
  assert.equal(new Keys(catalog, p).use(keyHolder(1022, 5, 11, 0, 44), map, 1, new SharedDoors()).ok, false);
  const full = new SharedDoors();
  for (let i = 0; i < 10; i++) full.openOrdinaryDoor(1022, i, 0, Date.now());
  const s = keyHolder(1022, 5, 11, 0, 44),
    old = structuredClone(s);
  assert.equal(k.use(s, map, 1, full).ok, false);
  assert.deepEqual(s, old);
});
test('a Data(0)=1 key (Raft 61) is kept; an open door never clears a blocking secondary attribute', () => {
  const map = load('data/source/game/maps/map_0213.json'),
    doors = new SharedDoors({now: () => 1000}),
    keys = new Keys(catalog, policy, {now: () => 1000}),
    s = keyHolder(213, 1, 4, 1, 61);
  assert.equal(keys.use(s, map, 1, doors).ok, true);
  assert.equal(s.inventory.items.length, 1);
  const blocked = structuredClone(map);
  blocked.tiles.find(t => t.x === 1 && t.y === 5).att2 = 1;
  const w = new World(new Map([[213, blocked]]), {doors, now: () => 1000});
  assert.equal(w.move(s.state, 'down').ok, false);
  assert.equal(blocked.tiles.find(t => t.x === 1 && t.y === 5).att, 3);
});
