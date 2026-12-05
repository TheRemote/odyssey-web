import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Affixes} from '../../game/items/affixes.mjs';
const data = JSON.parse(readFileSync('data/game/extended-catalog.json'));
const a = new Affixes(data);
test('real catalog gap at1 yields no natural affixes, consumes each41% chance roll without fabricating names', () => {
  let calls = 0;
  assert.deepEqual(
    a.roll(() => {
      calls++;
      return 0;
    }),
    {prefix: 0, suffix: 0},
  );
  assert.equal(calls, 2);
});
test('supported modifier lifecycle validates absent vs malformed fields and exact names/effects', () => {
  const o = {type: 1, name: 'Hatchet'};
  assert.equal(a.valid({}, o), true);
  assert.equal(a.valid({prefix: 111, suffix: 9}, o), true);
  assert.deepEqual(a.effects({prefix: 111, suffix: 9}), {
    physicalAttack: 3,
    totalDefense: 0,
    magicDefense: 0,
    maxHp: 0,
    maxMana: 0,
    maxEnergy: 0,
  });
  assert.equal(a.name({prefix: 111, suffix: 9}, o), 'Ruinous Hatchet of Power');
  for (const i of [{prefix: null}, {suffix: '9'}, {itemPrefix: 111}, {prefix: 256}, {suffix: -1}])
    assert.equal(a.valid(i, o), false);
  // Any other Byte is valid, as in the original's 0-255 arrays: no row (1) or a row whose
  // ModificationType isn't 8-13 (3) adds nothing.
  for (const i of [{prefix: 1}, {prefix: 3}, {suffix: 255}]) {
    assert.equal(a.valid(i, o), true);
    assert.deepEqual(a.effects(i), {
      physicalAttack: 0,
      totalDefense: 0,
      magicDefense: 0,
      maxHp: 0,
      maxMana: 0,
      maxEnergy: 0,
    });
  }
  assert.equal(a.valid({prefix: 111}, {type: 5}), false);
});
