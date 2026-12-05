// Equipment wear (modCombat.bas): each use takes one point of durability and the item
// breaks at 0 ("Your X breaks!"); an Indestructible object (flags bit 1) is set to 1
// instead, never breaks, and shows "Indestructible" (modOdyssey.bas DurString).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SourceCharacters} from '../../game/players/characters.mjs';
import {Affixes} from '../../game/items/affixes.mjs';
import {describeItem, durabilityPercent} from '../../public/hud.mjs';
const load = p => JSON.parse(readFileSync(new URL('../../' + p, import.meta.url)));
const catalog = load('data/game/catalog.json'),
  config = load('data/game/character-config.json');
const characters = new SourceCharacters(
  config,
  catalog,
  new Affixes(load('data/game/extended-catalog.json')),
);
const object = id => catalog.objects.find(o => o.id === id);
const weapon = flagsWanted =>
  catalog.objects.find(o => o.type === 1 && o.data[0] > 0 && (o.flags & 2) === flagsWanted);

test('an ordinary weapon wears down and breaks at 0 durability', () => {
  const sword = weapon(0),
    session = {
      accountUsername: 'a',
      inventory: {
        level: 1,
        items: [{slot: 21, objectId: sword.id, quantity: 1, equipped: true, value: 2, durability: 2}],
      },
      character: {classId: 1, experience: 0},
      state: {hp: 10, maxHp: 10, mana: 10, maxMana: 10, energy: 10, maxEnergy: 10},
    };
  characters.broken.length = 0;
  characters.wear(session, session.inventory.items[0]);
  assert.equal(session.inventory.items[0].value, 1);
  characters.wear(session, session.inventory.items[0]);
  assert.equal(session.inventory.items.length, 0, 'it broke');
  assert.deepEqual(
    characters.broken,
    [{account: 'a', name: sword.name}],
    '"Your X breaks!" goes to its owner',
  );
});

test('an Indestructible item never breaks and shows "Indestructible", not its durability', () => {
  const dagger = object(1); // Rusty Dagger, a starting weapon: Indestructible
  assert.ok(dagger.flags & 2);
  const item = {slot: 21, objectId: 1, quantity: 1, equipped: true, value: 5, durability: 5},
    session = {
      accountUsername: 'b',
      inventory: {level: 1, items: [item]},
      character: {classId: 1, experience: 0},
      state: {hp: 10, maxHp: 10, mana: 10, maxMana: 10, energy: 10, maxEnergy: 10},
    };
  characters.broken.length = 0;
  for (let i = 0; i < 10; i++) characters.wear(session, item);
  assert.equal(session.inventory.items.length, 1);
  assert.equal(item.value, 1);
  assert.equal(characters.broken.length, 0);
  assert.match(describeItem(item, dagger), /Condition: Indestructible/);
  assert.doesNotMatch(describeItem(item, dagger), /%/);
  assert.equal(
    durabilityPercent(item, dagger),
    null,
    'no wear bar or warning for it (its durability is kept at 1)',
  );
  const sword = weapon(0);
  assert.match(describeItem({...item, objectId: sword.id}, sword), /Condition: \w[\w ]* \(\d+%\)/);
});

test('item text follows the original layout (modInterface.bas RealDrawCurInvObject)', () => {
  const gold = object(6);
  assert.equal(
    describeItem({objectId: 6, quantity: 285, value: 285, durability: null}, gold)
      .split('\n')
      .slice(0, 2)
      .join('\n'),
    'Gold Coins\n[285]',
  );
  const sword = weapon(0),
    text = describeItem(
      {objectId: sword.id, quantity: 1, value: sword.data[0] * 10, durability: sword.data[0] * 10},
      sword,
      config.classes,
    );
  assert.match(
    text,
    new RegExp(
      `^${sword.name}\nWeapon \\(\\+${sword.data[1]} Damage\\)\nCondition: Excellent \\(100%\\)\nRequirements:  `,
    ),
  );
  const ammo = catalog.objects.find(o => o.type === 11);
  assert.match(
    describeItem({objectId: ammo.id, quantity: 40, value: 40, durability: null}, ammo),
    new RegExp(`^${ammo.name}\nAmmunition\n\\[40\\]\n\\+${ammo.data[0]} Damage`),
  );
  assert.match(
    describeItem(
      {
        objectId: 6,
        quantity: 1,
        value: 1,
        durability: null,
        bonuses: [
          {stat: 'HP', value: 5},
          {stat: 'Damage', value: 2},
        ],
      },
      gold,
    ),
    /^Gold Coins\nBonus \(\+5 HP, \+2 Damage\)/,
  );
});
