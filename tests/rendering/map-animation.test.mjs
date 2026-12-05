import test from 'node:test';
import assert from 'node:assert/strict';
import {mapAnimationFrame, tileAnimationLayers} from '../../public/map-animation.mjs';

test('map animation alternates every ten source26ms draws on one shared continuous clock', () => {
  for (const [time, frame] of [
    [0, 0],
    [25, 0],
    [259, 0],
    [260, 1],
    [519, 1],
    [520, 0],
    [780, 1],
  ])
    assert.equal(mapAnimationFrame(time), frame);
  assert.throws(() => mapAnimationFrame(NaN), /time/);
  assert.throws(() => mapAnimationFrame(Infinity), /time/);
});
test('BG2 and FG2 are alternate frames, never extra simultaneously composited layers', () => {
  const tile = Object.freeze({bg1: 100, bg2: 200, fg1: 300, fg2: 400});
  assert.deepEqual(tileAnimationLayers(tile, 0), {background: 'bg1', foreground: 'fg1'});
  assert.deepEqual(tileAnimationLayers(tile, 1), {background: 'bg2', foreground: 'fg2'});
  assert.deepEqual(tile, {bg1: 100, bg2: 200, fg1: 300, fg2: 400});
});
test('empty second frames fall back to first; second-only frames appear on phase1 only', () => {
  assert.deepEqual(tileAnimationLayers({bg1: 100, bg2: 0, fg1: 300, fg2: 0}, 1), {
    background: 'bg1',
    foreground: 'fg1',
  });
  assert.deepEqual(tileAnimationLayers({bg1: 0, bg2: 200, fg1: 0, fg2: 400}, 0), {
    background: 'bg1',
    foreground: 'fg1',
  });
  assert.deepEqual(tileAnimationLayers({bg1: 0, bg2: 200, fg1: 0, fg2: 400}, 1), {
    background: 'bg2',
    foreground: 'fg2',
  });
  assert.throws(() => tileAnimationLayers({bg1: 1, bg2: 2, fg1: 3, fg2: 4}, 2), /frame/);
});
