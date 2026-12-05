import test from 'node:test';
import assert from 'node:assert/strict';
import {World, playerMovementStep} from '../../game/world/movement.mjs';
function fixture(energy = 3) {
  const map = {
    id: 1,
    name: 'test-only',
    exits: {},
    tiles: Array.from({length: 144}, (_, i) => ({
      x: i % 12,
      y: Math.floor(i / 12),
      att: 0,
      att2: 0,
      attData: [0, 0, 0, 0],
    })),
  };
  const world = new World(new Map([[1, map]]));
  const state = {...world.createState(), energy};
  return {world, map, state};
}
test('a valid running tile consumes exactly one source energy point', () => {
  const f = fixture();
  assert.equal(f.world.move(f.state, 'down', {running: true}).ok, true);
  assert.equal(f.state.y, 6);
  assert.equal(f.state.energy, 2);
});

test('last energy point allows one full run then depleted energy falls back to walking', () => {
  const f = fixture(1);
  assert.equal(playerMovementStep(f.state, true), 4);
  f.world.move(f.state, 'down', {running: true});
  assert.equal(f.state.energy, 0);
  assert.equal(playerMovementStep(f.state, true), 2);
  f.world.move(f.state, 'down', {running: true});
  assert.equal(f.state.energy, 0);
  assert.equal(f.state.y, 7);
  const empty = fixture();
  delete empty.state.energy;
  assert.equal(playerMovementStep(empty.state, true), 2);
  empty.world.move(empty.state, 'down', {running: true});
  assert.equal(Object.hasOwn(empty.state, 'energy'), false);
  const walk = fixture();
  walk.world.move(walk.state, 'down');
  assert.equal(walk.state.energy, 3);
});
test('blocked movement and map-edge exits do not spend running energy', () => {
  const f = fixture();
  f.map.tiles.find(t => t.x === 5 && t.y === 6).att = 1;
  assert.equal(f.world.move(f.state, 'down', {running: true}).ok, false);
  assert.equal(f.state.energy, 3);
  f.state.x = 0;
  f.map.exits.left = 1;
  assert.equal(f.world.move(f.state, 'left', {running: true}).event, 'exit');
  assert.equal(f.state.energy, 3);
});
test('valid warp tile spends energy before landing; invalid warp does not', () => {
  const f = fixture(),
    tile = f.map.tiles.find(t => t.x === 5 && t.y === 6);
  tile.att = 2;
  tile.attData = [0, 2, 5, 5];
  assert.equal(f.world.move(f.state, 'down', {running: true}).ok, false);
  assert.equal(f.state.energy, 3);
  tile.attData = [0, 1, 2, 3];
  assert.equal(f.world.move(f.state, 'down', {running: true}).event, 'warp');
  assert.equal(f.state.energy, 2);
  assert.deepEqual([f.state.x, f.state.y], [2, 3]);
});
test('lethal callback sees paid running energy; rejected lethal transition restores it', () => {
  const f = fixture(),
    tile = f.map.tiles.find(t => t.x === 5 && t.y === 6);
  tile.att = 9;
  tile.attData = [255, 0, 0, 0];
  let seen;
  const r = f.world.move(f.state, 'down', {
    running: true,
    onLethal: () => {
      seen = f.state.energy;
      return {ok: false, event: 'blocked'};
    },
  });
  assert.equal(r.ok, false);
  assert.equal(seen, 2);
  assert.equal(f.state.energy, 3);
});
