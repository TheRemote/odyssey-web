import test from 'node:test';
import assert from 'node:assert/strict';
import {SharedWorld} from '../../game/world/vacancy.mjs';

test('shared world tracks map vacancy and reset', async t => {
  const world = new SharedWorld({now: () => 1000, resetTime: 300000, maxVacant: 60000});
  t.after(() => world.destroy());
  const session = {state: {mapId: 1}};

  // Enter first player
  world.enter(session, 1);
  const state1 = world.getState(1);
  assert.equal(state1.playerCount, 1);
  assert.equal(state1.vacantSince, 0);

  // Enter second player
  world.enter(session, 1);
  const state2 = world.getState(1);
  assert.equal(state2.playerCount, 2);

  // First player leaves
  world.leave(session, 1);
  const state3 = world.getState(1);
  assert.equal(state3.playerCount, 1);

  // Second player leaves - map becomes vacant
  world.leave(session, 1);
  const state4 = world.getState(1);
  assert.equal(state4.playerCount, 0);
  assert.equal(state4.vacantSince, 1000);
  assert.ok(state4.vacantSince > 0, 'map should be vacant');

  // Map reset after maxVacant
  world.advance(1000 + 60001);
  const state5 = world.getState(1);
  assert.equal(state5.vacantSince, 0, 'map should have reset');
  assert.equal(state5.playerCount, 0);
  assert.ok(state5.vacantSince === 0, 'map should have reset');
});

test('shared world serialization preserves state', async t => {
  const world = new SharedWorld({now: () => 1000, resetTime: 300000, maxVacant: 60000});
  t.after(() => world.destroy());
  const session = {state: {mapId: 1}};
  world.enter(session, 1);
  world.leave(session, 1);

  const data = world.serialize();
  assert.ok(data.maps['1']);

  // Deserialize into new instance
  const world2 = new SharedWorld({now: () => 1000, resetTime: 300000, maxVacant: 60000});
  t.after(() => world2.destroy());
  world2.deserialize(data);
  const state = world2.getState(1);
  assert.equal(state.playerCount, 0);
  assert.ok(state.vacantSince > 0, 'vacantSince should be preserved');

  // Advance time and verify reset persists through serialization
  world2.advance(1000 + 60001);
  const data2 = world2.serialize();
  assert.ok(!data2.maps['1'], 'map should be gone after reset');
});
