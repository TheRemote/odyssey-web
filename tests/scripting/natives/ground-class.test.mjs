// Test-only original-map contexts, never playable grants or class-change routes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../../game/scripting/runtime.mjs';
import {scriptRuntime} from '../../../game/scripting/library.mjs';
import {GroundItems} from '../../../game/items/ground-rules.mjs';
import {SourceCharacters as Characters} from '../../../game/players/characters.mjs';
import {Affixes} from '../../../game/items/affixes.mjs';
const load = p => JSON.parse(readFileSync(p)),
  corpus = load('data/game/scripts.json'),
  catalog = load('data/game/catalog.json'),
  config = load('data/game/character-config.json');
const affixes = new Affixes(load('data/game/extended-catalog.json')),
  characters = new Characters(config, catalog, affixes);
function fixture(id = 206) {
  const map = load(`data/source/game/maps/map_${String(id).padStart(4, '0')}.json`),
    ground = new GroundItems(catalog, {now: () => 1000, affixes, resetTime: 300000});
  const c = {
    playerId: 1,
    mapId: id,
    parameters: [1, 0, 0, 0, 0, 0],
    now: 1000,
    randomValues: [0.5],
    session: {
      state: {mapId: id, x: 5, y: 5, direction: 1, hp: 1, mana: 1, energy: 1},
      inventory: {capacity: 20, level: 10, items: []},
      character: {classId: 1, experience: 123},
      gender: 0,
      guild: 0,
    },
  };
  characters.apply(c.session);
  const options = {maps: new Map([[id, map]]), ground, characters, affixes};
  return {c, map, ground, options, registry: createGameRegistry(catalog, options)};
}
function run(body, f) {
  return new ScriptRuntime(
    {
      ...corpus,
      rows: [
        {name: 'test-only-ground-class', source: `Function Main(p As Long) As Long\n${body}\nEnd Function`},
      ],
    },
    f.registry,
  ).execute('test-only-ground-class', f.c);
}
function rollback(body, f, re) {
  const before = structuredClone(f.c),
    s = f.c.session,
    character = s.character,
    items = s.inventory.items,
    state = s.state;
  assert.throws(() => run(body, f), re);
  assert.deepEqual(f.c, before);
  assert.deepEqual(s, before.session);
  assert.deepEqual(character, before.session.character);
  assert.deepEqual(items, before.session.inventory.items);
  assert.deepEqual(state, before.session.state);
}
test('SetPlayerClass replaces class, recalculates real stats and clamps vitals, preserving XP, level and inventory', () => {
  for (const id of [1, 2, 3, 4]) {
    const f = fixture();
    for (const [v, m] of [
      ['hp', 'maxHp'],
      ['mana', 'maxMana'],
      ['energy', 'maxEnergy'],
    ])
      f.c.session.state[v] = f.c.session.state[m];
    const expected = structuredClone(f.c);
    expected.session.character.classId = id;
    characters.apply(expected.session);
    expected.session.sprite = id * 2 - 1;
    assert.equal(run(`SetPlayerClass(p,${id})`, f).value, 0);
    assert.deepEqual(f.c, expected);
    assert.equal(f.c.session.character.experience, 123);
    assert.equal(f.c.session.inventory.level, 10);
  }
  const f = fixture();
  f.c.session.gender = 1;
  run('SetPlayerClass(p,2)', f);
  assert.equal(f.c.session.sprite, 4);
  f.c.session.guild = 42;
  f.registry = createGameRegistry(catalog, {...f.options, guilds: new Map([[42, {sprite: 17}]])});
  run('SetPlayerClass(p,3)', f);
  assert.equal(f.c.session.sprite, 6, 'the stored look follows the new class');
  assert.equal(run('Main = GetPlayerSprite(p)', f).value, 17, 'the guild uniform is shown');
  assert.equal(f.c.session.character.classId, 3);
  for (const id of [0, -1, 5]) {
    const before = structuredClone(f.c);
    run(`SetPlayerClass(p,${id})`, f);
    assert.deepEqual(f.c, before);
  }
  rollback('SetPlayerClass(2,2)', f, /authority/);
  rollback('SetPlayerClass(p,2)\nMain = ReadIniInt("x","x","x",0)', f, /Unsupported native/);
  const missing = fixture();
  delete missing.c.session.gender;
  const look = missing.c.session.sprite;
  run('SetPlayerClass(p,2)', missing);
  assert.equal(missing.c.session.character.classId, 2);
  assert.equal(missing.c.session.sprite, look, 'no appearance chosen yet: no look to reset');
});
test('SetPlayerClass does not use one-time selection, preserves worn compatible gear and rejects unrepresentable equipment', () => {
  const f = fixture();
  f.c.session.inventory.items = [
    {slot: 1, objectId: 27, value: 48, quantity: 1, durability: 48, equipped: true},
  ];
  characters.apply(f.c.session);
  run('SetPlayerClass(p,2)', f);
  assert.equal(f.c.session.character.classId, 2);
  assert.equal(f.c.session.inventory.items[0].value, 48);
  assert.equal(f.c.session.stats.physicalAttack, characters.calculate(f.c.session).physicalAttack);
  const g = fixture();
  g.c.session.inventory.items = [
    {slot: 1, objectId: 505, value: 2550, quantity: 1, durability: 2550, equipped: true},
  ];
  characters.apply(g.c.session);
  rollback('SetPlayerClass(p,2)', g, /class-change equipment/);
  const h = fixture();
  h.registry = createGameRegistry(catalog, {...h.options, characters: null});
  rollback('SetPlayerClass(p,2)', h, /class configuration/);
  const k = fixture();
  delete k.c.session.character;
  rollback('SetPlayerClass(p,2)', k, /character.*context/i);
});
test('unchanged MAPSAY3 (now ZONESAY3) receives its STRING message; an empty (NULL BSTR) slot matches nothing and changes nothing', () => {
  const f = fixture();
  const before = structuredClone(f.c);
  const r = scriptRuntime.execute('ZONESAY3', f.c);
  assert.equal(r.value, 0);
  assert.deepEqual(f.c, before);
  f.c.parameters[1] = 'knight';
  const said = scriptRuntime.execute('ZONESAY3', f.c);
  assert.ok(
    said.messages.some(m => /unequip|gold/.test(m.text)),
    JSON.stringify(said.messages),
  );
});
// NEXT_PAIR
