import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SourceCharacters as Characters} from '../../game/players/characters.mjs';
import {Inventory} from '../../game/items/inventory.mjs';
const load = p => JSON.parse(readFileSync(p));
const catalog = load('data/game/catalog.json'),
  config = load('data/game/character-config.json');
const policy = load('data/game/consumable-policy.json');
const fixture = () => ({
  state: {hp: 51, maxHp: 51, mana: 0, energy: 20},
  character: {classId: 1, experience: 0},
  inventory: {
    capacity: 20,
    level: 10,
    items: [{slot: 1, objectId: 9, equipped: true, quantity: 1, value: 2, durability: 2}],
  },
});
test('plain weapon stats and source wear destroy before damage recalculation; bit1 flag retains value1', () => {
  const c = new Characters(config, catalog),
    s = fixture();
  assert.equal(c.calculate(s).physicalAttack, 24);
  assert.equal(c.combatEquipmentSupported(s), true);
  c.apply(s);
  assert.equal(c.playerDamage(s), 24);
  assert.equal(s.inventory.items[0].value, 1);
  assert.equal(c.playerDamage(s), 10);
  assert.deepEqual(s.inventory.items, []);
  s.inventory.items = [{slot: 1, objectId: 1, equipped: true, quantity: 1, value: 100, durability: 100}];
  assert.equal(c.playerDamage(s), 18);
  assert.equal(s.inventory.items[0].value, 1);
  assert.equal(c.playerDamage(s), 18);
  assert.equal(s.inventory.items[0].value, 1);
});
test('weapon combat fails closed on armor, malformed durability, affixes and unknown objects', () => {
  const c = new Characters(config, catalog);
  for (const delta of [
    {objectId: 2},
    {objectId: 9999},
    {value: 0, durability: 0},
    {durability: 3},
    {prefix: 1},
    {suffix: 1},
  ]) {
    const s = fixture();
    Object.assign(s.inventory.items[0], delta);
    assert.equal(c.combatEquipmentSupported(s), false);
  }
});
test('selected class exclusion mask and present USEOBJ are enforced before replacing gear', () => {
  const altered = structuredClone(catalog),
    o = altered.objects.find(o => o.id === 9);
  o.classRestrictionMask = 1;
  const engine = new Inventory(altered, policy),
    s = fixture();
  s.inventory.items[0].equipped = false;
  const before = structuredClone(s.inventory);
  assert.equal(engine.action(s.inventory, {action: 'equip', slot: 1}, s.character).ok, false);
  assert.deepEqual(s.inventory, before);
  s.character.classId = 2;
  assert.equal(engine.action(s.inventory, {action: 'equip', slot: 1}, s.character).ok, true);
  const hooked = new Inventory(altered, {useScriptObjectIds: [9]});
  s.inventory.items[0].equipped = false;
  assert.equal(hooked.action(s.inventory, {action: 'equip', slot: 1}, s.character).ok, false);
});
