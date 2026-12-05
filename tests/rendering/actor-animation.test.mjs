import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SOURCE_FRAME_MS,
  createMotion,
  sampleMotion,
  createAttack,
  sampleActor,
} from '../../public/animation.mjs';

const old = {mapId: 119, x: 4, y: 4, direction: 3, sprite: 57};
const next = {...old, x: 5};

test('the source animation loop is 26 ms', () => {
  assert.equal(SOURCE_FRAME_MS, 26);
});
test('walk is timed pixel travel with a frame toggle at 16px and 32px, not per request', () => {
  const motion = createMotion(old, next, 100);
  assert.deepEqual(sampleMotion(motion, 100), {x: 128, y: 128, walkFrame: 0, moving: true});
  assert.deepEqual(sampleMotion(motion, 282), {x: 142, y: 128, walkFrame: 0, moving: true});
  assert.deepEqual(sampleMotion(motion, 308), {x: 144, y: 128, walkFrame: 1, moving: true});
  assert.deepEqual(sampleMotion(motion, 490), {x: 158, y: 128, walkFrame: 1, moving: true});
  assert.deepEqual(sampleMotion(motion, 516), {x: 160, y: 128, walkFrame: 0, moving: false});
  assert.deepEqual(sampleMotion(motion, 900), sampleMotion(motion, 516));
});
test('runner takes 208ms and preserves an initial walk phase', () => {
  const motion = createMotion(old, next, 0, {step: 4, walkFrame: 1});
  assert.equal(sampleMotion(motion, 104).walkFrame, 0);
  assert.deepEqual(sampleMotion(motion, 208), {x: 160, y: 128, walkFrame: 1, moving: false});
});
test('all cardinal directions interpolate correctly without touching source snapshots', () => {
  const before = structuredClone(old);
  for (const [dx, dy] of [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ]) {
    const to = {...old, x: old.x + dx, y: old.y + dy};
    const motion = createMotion(old, to, 0);
    assert.deepEqual(sampleMotion(motion, 208), {
      x: 128 + dx * 16,
      y: 128 + dy * 16,
      walkFrame: 1,
      moving: true,
    });
  }
  assert.deepEqual(old, before);
});
test('blocked moves, turns, map changes, respawn jumps and missing predecessors do not invent travel', () => {
  for (const [from, to] of [
    [null, next],
    [old, old],
    [old, {...old, direction: 0}],
    [old, {...next, mapId: 20}],
    [old, {...next, x: 7}],
    [old, {...next, y: 5}],
  ]) {
    assert.equal(createMotion(from, to, 0), null);
  }
});
test('motion requires stable identity when caller supplies it', () => {
  assert.equal(createMotion({...old, instanceId: '119:1'}, {...next, instanceId: '119:2'}, 0), null);
  assert.ok(createMotion({...old, instanceId: '119:1'}, {...next, instanceId: '119:1'}, 0));
});
test('player monster-hit pose lasts 6 source frames; monster pose lasts 5', () => {
  const player = createAttack('player-hit-monster', 100);
  const monster = createAttack('monster-attack', 100);
  assert.equal(sampleActor(next, 255, {attack: player}).frame, 2);
  assert.equal(sampleActor(next, 256, {attack: player}).frame, 0);
  assert.equal(sampleActor(next, 229, {attack: monster}).frame, 2);
  assert.equal(sampleActor(next, 230, {attack: monster}).frame, 0);
  assert.equal(sampleActor(next, 99, {attack: monster}).frame, 0);
});
test('no unsupported response is converted to a source attack pose', () => {
  for (const kind of ['miss', 'missed', 'kill', 'blocked', 'cooldown', 'damaged', undefined])
    assert.equal(createAttack(kind, 0), null);
});
test('attack overrides walk sprite, but travel continues and underlying phase returns afterward', () => {
  const motion = createMotion(old, next, 0);
  const attack = createAttack('monster-attack', 180);
  const during = sampleActor(next, 208, {motion, attack});
  assert.equal(during.frame, 2);
  assert.equal(during.x, 144);
  assert.equal(during.walkFrame, 1);
  assert.equal(during.active, true);
  assert.equal(sampleActor(next, 312, {motion, attack}).frame, 1);
  assert.equal(sampleActor(next, 416, {motion, attack}).active, false);
});
test('atlas has four directions times three frames and uses sprite row minus one, feet minus 16', () => {
  for (let direction = 0; direction < 4; direction++) {
    const pose = sampleActor({...next, direction}, 0, {attack: createAttack('monster-attack', 0)});
    assert.deepEqual(pose.source, {x: (direction * 3 + 2) * 32, y: 56 * 32, width: 32, height: 32});
    assert.deepEqual(pose.destination, {x: 160, y: 112, width: 32, height: 32});
  }
});
test('idle phase is stable, invalid atlas entries reject rather than sampling spare row', () => {
  assert.equal(sampleActor(next, 100, {walkFrame: 1}).frame, 1);
  for (const actor of [
    {...next, sprite: 644},
    {...next, sprite: 0},
    {...next, direction: 4},
    {...next, x: NaN},
  ])
    assert.equal(sampleActor(actor, 0), null);
});
test('time and motion settings fail closed; samples are deterministic and do not mutate', () => {
  assert.throws(() => createMotion(old, next, NaN), RangeError);
  assert.throws(() => createMotion(old, next, 0, {step: 3}), RangeError);
  const motion = Object.freeze(createMotion(old, next, 0));
  assert.deepEqual(sampleMotion(motion, 208), sampleMotion(motion, 208));
  assert.deepEqual(sampleMotion(motion, -1), sampleMotion(motion, 0));
  assert.throws(() => sampleMotion(motion, Infinity), RangeError);
});
