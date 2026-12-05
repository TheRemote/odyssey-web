// Ordinary doors (Att 4): the original Map.Door slots, shared by every player.
import test from 'node:test';
import assert from 'node:assert/strict';
import {World} from '../../game/world/movement.mjs';
import {Keys} from '../../game/items/keys.mjs';
import {SharedDoors} from '../../game/world/doors.mjs';
import {readFileSync} from 'node:fs';
const fixture = () => {
  let now = 1000;
  const map = {
    id: 1,
    exits: {},
    tiles: Array.from({length: 144}, (_, i) => ({
      x: i % 12,
      y: Math.floor(i / 12),
      att: 0,
      att2: 0,
      attData: [0, 0, 0, 0],
    })),
  };
  map.tiles[4 * 12 + 5].att = 4;
  const w = new World(new Map([[1, map]]), {now: () => now}),
    s = {state: w.createState(), inventory: {level: 1, items: []}};
  w.doors.now = () => now;
  return {
    w,
    s,
    map,
    move: d => w.move(s.state, d),
    open: () => w.doors.listOpen(1).map(d => d.key),
    set: n => (now = n),
  };
};
test('ordinary door opens for ten seconds (strict boundary), walking through never extends it, and the map is never mutated', () => {
  const f = fixture(),
    before = structuredClone(f.map);
  assert.equal(f.move('up').event, 'door');
  assert.deepEqual(f.open(), ['1:5:4']);
  f.move('down');
  f.set(11000);
  assert.equal(f.move('up').event, 'move');
  assert.deepEqual(f.open(), ['1:5:4']);
  f.set(11001);
  assert.deepEqual(f.open(), []);
  f.move('down');
  assert.equal(f.move('up').event, 'door');
  assert.deepEqual(f.map, before);
});
test('ten occupied slots (doors or keys) let players pass a closed door without opening it; secondary attributes still block', () => {
  const f = fixture();
  for (let i = 0; i < 10; i++) f.w.doors.openOrdinaryDoor(1, i, 0, 1000);
  assert.equal(f.move('up').event, 'move');
  assert.equal(f.open().includes('1:5:4'), false);
  for (const att2 of [1, 3, 4, 11, 13, 14, 15, 16]) {
    const g = fixture();
    g.map.tiles[53].att2 = att2;
    assert.equal(g.move('up').ok, false);
    assert.deepEqual(g.open(), []);
  }
});
test('a key cannot open an eleventh door slot', () => {
  const catalog = JSON.parse(readFileSync(new URL('../../data/game/catalog.json', import.meta.url))),
    policy = JSON.parse(readFileSync(new URL('../../data/game/hook-policy.json', import.meta.url)));
  const k = new Keys(catalog, policy, {now: () => 1000}),
    doors = new SharedDoors({now: () => 1000});
  for (let i = 0; i < 10; i++) doors.openOrdinaryDoor(1021, i, 0, 1000);
  const s = {
    state: {mapId: 1021, x: 5, y: 9, direction: 1, hp: 20},
    inventory: {level: 1, items: [{slot: 1, objectId: 133, equipped: false, quantity: 1, value: 0}]},
  };
  const map = JSON.parse(readFileSync(new URL('../../data/source/game/maps/map_1021.json', import.meta.url)));
  const before = structuredClone(s);
  assert.equal(k.use(s, map, 1, doors).ok, false);
  assert.deepEqual(s, before);
});
