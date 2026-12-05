import test from 'node:test';
import assert from 'node:assert/strict';
import {createMotion, canStartMove, createAttack, sampleMotion} from '../../public/animation.mjs';
const from = {mapId: 1, x: 5, y: 5},
  to = {...from, y: 6};
test('release/repress cannot replace an unfinished tile walk after the short HTTP cooldown', () => {
  const presentation = {motion: createMotion(from, to, 100)};
  for (const elapsed of [0, 90, 115, 150, 208, 390, 415])
    assert.equal(canStartMove(presentation, 100 + elapsed), false, `elapsed ${elapsed}`);
  assert.equal(canStartMove(presentation, 516), true);
  assert.equal(sampleMotion(presentation.motion, 516).y, 192);
  assert.equal(canStartMove(presentation, 900), true);
});
test('movement gate follows motion speed and acknowledgement time, not key state or attack pose', () => {
  const presentation = {
    motion: createMotion(from, to, 300, {step: 4}),
    attack: createAttack('player-hit-monster', 480),
  };
  assert.equal(canStartMove(presentation, 507), false);
  assert.equal(canStartMove(presentation, 508), true);
  assert.equal(canStartMove({attack: presentation.attack}, 500), true);
  assert.equal(canStartMove(null, 0), true);
  assert.throws(() => canStartMove(null, NaN), /finite/);
});
