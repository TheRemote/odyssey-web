import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SourceCharacters} from '../../game/players/characters.mjs';
import {Affixes} from '../../game/items/affixes.mjs';
const load = p => JSON.parse(readFileSync(new URL('../../' + p, import.meta.url))),
  catalog = load('data/game/catalog.json'),
  config = load('data/game/character-config.json');
function fixture(mode) {
  const engine = new SourceCharacters(config, catalog, new Affixes(load('data/game/extended-catalog.json'))),
    ring = catalog.objects.find(
      o =>
        o.type === 8 &&
        o.data[0] === mode &&
        !(o.flags & 2) &&
        !(o.classRestrictionMask & 1) &&
        o.levelRequired <= 80,
    ),
    food = catalog.objects.find(o => o.type === 5);
  assert.ok(ring);
  const session = {
    character: {classId: 1, experience: 0},
    inventory: {
      capacity: 20,
      level: 80,
      items: [
        {slot: 4, objectId: ring.id, quantity: 1, value: 1, durability: 1, equipped: true},
        {slot: 5, objectId: food.id, quantity: 1, value: 0, durability: null, equipped: false},
      ],
    },
    state: {mapId: 119, x: 4, y: 4, direction: 3},
  };
  engine.apply(session, {initialize: true});
  return {engine, session, ring};
}
test('magic ring wears only on magic defense and preserves the native Inv0 rather than Inv5 destruction bug', () => {
  const {engine, session, ring} = fixture(2);
  assert.equal(session.stats.magicDefense, ring.data[2]);
  engine.playerDamage(session);
  const worn = session.inventory.items.find(i => i.equipped);
  assert.ok(worn, 'magic ring must not wear on offense');
  assert.equal(worn.value, 1);
  assert.equal(
    engine.magicArmor(session, 20, () => 0.99),
    20,
  );
  assert.equal(session.inventory.items.length, 1);
  assert.equal(session.inventory.items[0].slot, 5);
  assert.equal(session.stats.magicDefense, 0);
});
test('source defensive ring breaks before mitigation and preserves unrelated Inv5 corruption', () => {
  const {engine, session, ring} = fixture(1);
  assert.equal(engine.combatEquipmentSupported(session), true);
  assert.equal(session.stats.totalDefense, ring.data[2]);
  assert.equal(
    engine.playerArmor(session, 20, () => 0.99),
    20,
  );
  assert.equal(session.inventory.items.length, 0);
  assert.equal(session.stats.totalDefense, 0);
});
