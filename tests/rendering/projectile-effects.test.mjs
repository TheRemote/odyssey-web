import test from 'node:test';
import assert from 'node:assert/strict';
import {sampleEffect, drawEffect} from '../../public/projectile-effects.mjs';
import {createAttack} from '../../public/animation.mjs';
const shot = (direction = 3) => ({
  id: 'stable-shot',
  mapId: 30,
  x: 160,
  y: 160,
  direction,
  phase: 'travel',
  at: 1000,
});
test('source type10 uses effects row7/frame0 in flight, 8px/26ms in all four directions, directional edge clamp', () => {
  for (const [d, dx, dy] of [
    [0, 0, -8],
    [1, 0, 8],
    [2, -8, 0],
    [3, 8, 0],
  ]) {
    const s = shot(d);
    assert.deepEqual(sampleEffect(s, 1026).destination, {x: 160 + dx, y: 144 + dy, width: 32, height: 32});
    assert.deepEqual(sampleEffect(s, 1026).source, {x: 0, y: 192, width: 32, height: 32});
    assert.ok(sampleEffect(s, 2200).destination.x >= 0);
    /* world maps: no 12-tile screen clamp; the server stops it */ assert.equal(
      sampleEffect(s, 100000),
      null,
    );
  }
});
test('explicit authoritative stop animates exactly frames0..7 then cleans up; rendering uses original crop and feet offset', () => {
  const s = {...shot(), phase: 'impact', x: 184, y: 160};
  for (let f = 0; f < 8; f++) assert.equal(sampleEffect(s, 1000 + 26 * f).source.x, 32 * f);
  assert.equal(sampleEffect(s, 1208), null);
  const calls = [],
    ctx = {drawImage: (...a) => calls.push(a)},
    sheet = {width: 288, height: 2048};
  assert.equal(drawEffect(ctx, sheet, s, 1052), true);
  assert.deepEqual(calls[0], [sheet, 64, 192, 32, 32, 184, 144, 32, 32]);
  assert.equal(drawEffect(ctx, sheet, s, 1208), false);
  assert.equal(sampleEffect({...s, direction: 4}, 1000), null);
  assert.equal(sampleEffect({...s, phase: 'fake'}, 1000), null);
  assert.equal(sampleEffect(s, NaN), null);
  assert.equal(createAttack('player-projectile', 1000).frames, 5);
});
