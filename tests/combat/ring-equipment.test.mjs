import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SourceCharacters as Characters} from '../../game/players/characters.mjs';
import {Affixes} from '../../game/items/affixes.mjs';
const load = n => JSON.parse(readFileSync(new URL('../../data/game/' + n, import.meta.url)));
const c = new Characters(
  load('character-config.json'),
  load('catalog.json'),
  new Affixes(load('extended-catalog.json')),
);
const setup = (id = 56, value = 2550) => {
  const s = {
    state: {hp: 1, mana: 0, energy: 0},
    inventory: {
      capacity: 20,
      level: 15,
      items: [{slot: 7, objectId: id, quantity: 1, value, durability: value, equipped: true}],
    },
    character: {classId: 3, experience: 0},
  };
  c.apply(s);
  return s;
};
test('reviewed offensive Fenrir ring adds3 attack, wears only on offense, breaks before damage recalculation', () => {
  const s = setup();
  assert.equal(c.combatEquipmentSupported(s), true);
  assert.equal(c.calculate(s).physicalAttack, 13);
  assert.equal(c.playerDamage(s), 13);
  assert.equal(s.inventory.items[0].value, 2549);
  c.playerArmor(s, 6, () => 0.9);
  assert.equal(s.inventory.items[0].value, 2549);
  const t = setup(56, 1),
    bag5 = {slot: 5, objectId: 66, quantity: 1, value: 0, durability: null, equipped: false};
  t.inventory.items.push(bag5);
  assert.equal(c.playerDamage(t), 10);
  assert.deepEqual(t.inventory.items, [bag5], 'offensive destruction never corrupts unrelated bag slot5');
});
