import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SourceCharacters as Characters} from '../../game/players/characters.mjs';
const load = p => JSON.parse(readFileSync(p)),
  catalog = load('data/game/catalog.json');
const c = new Characters(load('data/game/character-config.json'), catalog);
const gear = (id, value = 5) => ({
  slot: (id % 20) + 1,
  objectId: id,
  quantity: 1,
  value,
  durability: value,
  equipped: true,
});
const s = () => ({
  character: {classId: 1, experience: 0},
  inventory: {level: 1, items: [gear(1), gear(11), gear(35), gear(10)]},
  state: {hp: 51, maxHp: 51, mana: 11, energy: 41},
});
test('armor helmet derive defense and magic columns, shield conditional30% block; wear bit1 sets1', () => {
  const p = s();
  c.apply(p);
  assert.equal(c.combatEquipmentSupported(p), true);
  assert.equal(p.stats.physicalAttack, 18);
  assert.equal(p.stats.totalDefense, 2);
  assert.equal(
    c.playerArmor(p, 6, () => 0.29),
    3,
  );
  assert.equal(p.inventory.items.find(i => i.objectId === 11).value, 1);
  assert.equal(p.inventory.items.find(i => i.objectId === 35).value, 1);
  assert.equal(
    c.playerArmor(p, 6, () => 0.3),
    4,
  );
});
test('armor destruction recalculates before subtraction; shield still subtracts its base on breaking block', () => {
  const p = s();
  p.inventory.items = [gear(32, 1), gear(18, 1)];
  c.apply(p);
  assert.equal(p.stats.totalDefense, 4);
  assert.equal(p.stats.magicDefense, 3);
  assert.equal(
    c.playerArmor(p, 10, () => 0),
    6,
  );
  assert.deepEqual(p.inventory.items, []);
  assert.equal(p.stats.totalDefense, 0);
});
test('defense denies ring unknown invalid durability duplicates and class exclusions', () => {
  for (const mutate of [
    p => p.inventory.items.push(gear(2)),
    p => p.inventory.items.push(gear(99999)),
    p => (p.inventory.items[0].value = 0),
    p => p.inventory.items.push({...gear(35), slot: 19}),
    p => (p.inventory.items[0].prefix = 255),
  ]) {
    const p = s();
    mutate(p);
    assert.equal(c.combatEquipmentSupported(p), false);
  }
});
