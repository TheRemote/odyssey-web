import test from 'node:test';
import assert from 'node:assert/strict';
import {Projectiles} from '../../game/combat/projectiles.mjs';
test('authoritative stable effect event survives impact long enough for snapshot; never reused as HP inference', () => {
  let now = 1000;
  const combat = {supported: () => true, ready: () => '', tile: () => ({att: 1, att2: 0}), walls: () => true};
  const e = new Projectiles({combat, now: () => now}),
    s = {state: {mapId: 30, x: 5, y: 5, direction: 3, hp: 10}};
  assert.equal(e.launch(s, {id: 30}, {type: 10, damage: 4}).ok, true);
  const id = e.describe(s).id;
  assert.equal(e.describe(s).phase, 'travel');
  now = 1026;
  assert.equal(e.advance(s, {id: 30}).event, 'projectileEnd');
  assert.equal(e.describe(s).id, id);
  assert.equal(e.describe(s).phase, 'impact');
  assert.equal(e.describe(s).x, 168);
  now += 209;
  assert.equal(e.describe(s), null);
});
