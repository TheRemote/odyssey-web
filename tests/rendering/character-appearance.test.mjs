import test from 'node:test';
import assert from 'node:assert/strict';
import {playerSprite} from '../../public/character.mjs';
import {sampleActor} from '../../public/animation.mjs';

test('server-approved class appearance selects the original atlas row in every facing direction', () => {
  assert.equal(playerSprite(null, null), 1);
  assert.equal(playerSprite({classId: 2}, null), 1);
  for (let classId = 1; classId <= 4; classId++)
    for (const gender of [0, 1])
      for (let direction = 0; direction < 4; direction++) {
        const sprite = classId * 2 + gender - 1;
        assert.equal(playerSprite({classId}, {gender, sprite}), sprite);
        const frame = sampleActor({x: 5, y: 5, direction, sprite}, 1000);
        assert.equal(frame.source.y, (sprite - 1) * 32);
        assert.equal(frame.source.x, direction * 3 * 32);
      }
  for (const appearance of [
    {gender: 0, sprite: 4},
    {gender: 1, sprite: 643},
    {gender: '1', sprite: 4},
  ])
    assert.throws(() => playerSprite({classId: 2}, appearance), /appearance/i);
});
