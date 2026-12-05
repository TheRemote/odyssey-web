// Isolated appearance fixtures, never playable grants or account migration.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Appearance} from '../../game/players/appearance.mjs';
const engine = new Appearance();
const session = (classId = 2) => ({
  character: {classId, experience: 123},
  state: {mapId: 678, x: 5, y: 5, hp: 20},
  inventory: {level: 10, items: []},
  bank: {balance: 91, items: []},
  collected: ['206:5:4'],
});
test('all original class/gender pairs choose the source sprite without changing gameplay state', () => {
  for (let classId = 1; classId <= 4; classId++)
    for (const gender of [0, 1]) {
      const s = session(classId),
        before = structuredClone(s);
      assert.equal(engine.choose(s, gender).ok, true);
      assert.deepEqual(s, {...before, gender, sprite: classId * 2 + gender - 1});
      assert.deepEqual(engine.describe(s), {gender, sprite: classId * 2 + gender - 1});
      assert.equal(engine.validate(s), true);
      const chosen = structuredClone(s);
      assert.equal(engine.choose(s, 1 - gender).ok, false);
      assert.deepEqual(s, chosen);
    }
});
test('legacy appearance stays absent and malformed or unauthorized choices reject atomically', () => {
  const s = session(),
    before = structuredClone(s);
  assert.equal(engine.validate(s), true);
  assert.equal(engine.describe(s), null);
  assert.deepEqual(s, before);
  for (const gender of [null, undefined, -1, 2, '0', true, 0.5]) {
    const c = session(),
      old = structuredClone(c);
    assert.equal(engine.choose(c, gender).ok, false);
    assert.deepEqual(c, old);
  }
  for (const change of [
    {character: undefined},
    {character: {classId: 9, experience: 0}},
    {state: {hp: 0}},
    {gender: 0},
  ]) {
    const c = {...session(), ...change},
      old = structuredClone(c);
    assert.equal(engine.choose(c, 1).ok, false);
    assert.deepEqual(c, old);
  }
  for (const change of [
    {gender: null, sprite: 3},
    {gender: 0},
    {sprite: 3},
    {gender: 0, sprite: 4},
    {gender: 1, sprite: 643},
    {gender: 0, sprite: '3'},
    {gender: true, sprite: 4},
  ])
    assert.equal(engine.validate({...session(), ...change}), false);
});
