// Test-only contexts. Unchanged corpus execution is distinct from synthetic native tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SourceCharacters as Characters} from '../../game/players/characters.mjs';
import {scriptRuntime} from '../../game/scripting/library.mjs';
const load = n => JSON.parse(readFileSync('data/game/' + n));
const characters = new Characters(load('character-config.json'), load('catalog.json'));
const food = (id = 41, slot = 1) => ({
  slot,
  objectId: id,
  value: 0,
  quantity: 1,
  durability: null,
  equipped: false,
});
const setup = () => {
  const s = {
    state: {mapId: 678, x: 4, y: 5, direction: 1, hp: 1, mana: 0, energy: 0},
    inventory: {capacity: 20, level: 1, items: []},
  };
  characters.select(s, 3);
  s.state.hp = 1;
  return s;
};
const context = s => ({playerId: 1, mapId: s.state.mapId, parameters: [1, 17, 23, 0, 0, 0], session: s});
test('unchanged SPELL255 executes all9 food priorities and no-food Exit Sub with actual text/effects', () => {
  const priority = [
    [41, 20],
    [330, 18],
    [138, 15],
    [198, 15],
    [149, 15],
    [329, 12],
    [99, 12],
    [48, 6],
    [39, 5],
  ];
  for (let j = 0; j < priority.length; j++) {
    const s = setup();
    s.inventory.items = priority.slice(j).map(([id], i) => food(id, i + 1));
    const c = context(s),
      r = scriptRuntime.execute('SPELL255', c);
    assert.equal(r.value, 0);
    assert.equal(s.state.hp, Math.min(s.state.maxHp, 1 + priority[j][1]));
    assert.equal(
      s.inventory.items.some(i => i.objectId === priority[j][0]),
      false,
    );
    assert.deepEqual(r.trace.find(t => t.name === 'TakeObj').args, [1, priority[j][0], 1]);
    assert.deepEqual(r.floatTexts, [{mapId: 678, x: 4, y: 5, text: String(priority[j][1]), color: 10}]);
    assert.deepEqual(c.parameters, [1, 17, 23, 0, 0, 0]);
  }
  const s = setup(),
    before = structuredClone(s),
    r = scriptRuntime.execute('SPELL255', context(s));
  assert.deepEqual(s, before);
  assert.match(r.messages[0].text, /no Health Potions/);
  assert.equal(r.floatTexts.length, 0);
  assert.equal(
    r.trace.some(t => t.name === 'SetPlayerHP'),
    false,
  );
});
