import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Regeneration} from '../../game/players/regeneration.mjs';
const config = JSON.parse(readFileSync('data/game/character-config.json')),
  policy = JSON.parse(readFileSync('data/game/hook-policy.json'));
const s = () => ({
  character: {classId: 1, experience: 0},
  inventory: {level: 1},
  state: {hp: 20, maxHp: 51, mana: 1, maxMana: 35, energy: 1, maxEnergy: 41},
});
test('source2000ms player timer restores HP8/mana7 and energy from post-heal HP ratio, clamped, no poll spam/offline catchup', () => {
  let now = 1000;
  const regen = new Regeneration(config, policy, {now: () => now}),
    p = s();
  regen.advance(p);
  now = 2999;
  regen.advance(p);
  assert.equal(p.state.hp, 20);
  now = 3000;
  regen.advance(p);
  assert.equal(p.state.hp, 28);
  assert.equal(p.state.mana, 8);
  assert.equal(p.state.energy, 3);
  regen.advance(p);
  assert.equal(p.state.hp, 28);
  now = 100000;
  regen.advance(p);
  assert.equal(p.state.hp, 36);
});
test('dead/unselected and present unknown PLAYERREGEN never receive invented restoration, source values immutable', () => {
  let now = 1000;
  const r = new Regeneration(config, policy, {now: () => now});
  const p = s();
  p.state.hp = 0;
  const before = structuredClone(p);
  r.advance(p);
  now = 5000;
  r.advance(p);
  assert.deepEqual(p.state, before.state);
  const bad = structuredClone(policy);
  bad.present.push('PLAYERREGEN');
  assert.throws(() => new Regeneration(config, bad));
});
