import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const root = new URL('../../', import.meta.url);
const load = name => JSON.parse(readFileSync(new URL(`data/game/${name}.json`, root)));
const catalog = load('catalog');
const engine = async () =>
  new (await import('../../game/players/characters.mjs')).SourceCharacters(load('character-config'), catalog);
const session = () => ({
  state: {mapId: 1, x: 5, y: 5, direction: 0, hp: 100, maxHp: 100},
  inventory: {level: 1, capacity: 20, items: []},
  bank: {balance: 123, items: []},
});

test('players without a class stay unselected; selection initializes real derived stats without resetting possessions', async () => {
  const chars = await engine();
  const s = session();
  const inv = structuredClone(s.inventory),
    bank = structuredClone(s.bank);
  assert.equal(chars.describe(s), null);
  assert.equal(chars.apply(s), null);
  assert.equal(Object.hasOwn(s, 'character'), false);
  assert.equal(chars.select(s, 1).ok, true);
  assert.deepEqual(s.character, {classId: 1, experience: 0});
  assert.deepEqual(chars.describe(s), {
    classId: 1,
    className: 'Knight',
    experience: 0,
    level: 1,
    stats: {physicalAttack: 10, totalDefense: 0, magicDefense: 0, maxHp: 51, maxMana: 35, maxEnergy: 41},
  });
  assert.deepEqual(s.stats, chars.describe(s).stats);
  assert.equal(s.state.hp, 51);
  assert.equal(s.state.mana, 35);
  assert.equal(s.state.energy, 41);
  assert.deepEqual(s.inventory, inv);
  assert.deepEqual(s.bank, bank);
});

test('strict character/level bounds and one-time selection reject atomically', async () => {
  const chars = await engine();
  assert.equal(chars.validate(undefined), true);
  for (const value of [
    null,
    {},
    [],
    {classId: 0, experience: 0},
    {classId: '1', experience: 0},
    {classId: 5, experience: 0},
    {classId: 1, experience: -1},
    {classId: 1, experience: 2147483648},
    {classId: 1, experience: 0.5},
    {classId: 1, experience: 0, level: 1},
  ])
    assert.equal(chars.validate(value), false);
  assert.equal(chars.validate({classId: 4, experience: 2147483647}), true);
  for (const id of [null, 0, 5, '1', 1.5]) {
    const s = session(),
      before = structuredClone(s);
    assert.equal(chars.select(s, id).ok, false);
    assert.deepEqual(s, before);
  }
  const s = session();
  assert.equal(chars.select(s, 2).ok, true);
  const before = structuredClone(s);
  assert.equal(chars.select(s, 3).ok, false);
  assert.deepEqual(s, before);
  for (const level of [0, 81, '1', 1.5, 256]) {
    s.inventory.level = level;
    assert.throws(() => chars.apply(s), /level/i);
  }
  s.inventory.level = 80;
  assert.equal(chars.describe(s).level, 80);
  s.character = null;
  assert.throws(() => chars.describe(s), /character/i);
});

test('all actual classes interpolate using VB6 CInt ties-to-even, with byte caps', async () => {
  const chars = await engine();
  const expected = [
    [51, 35, 41],
    [36, 51, 41],
    [46, 36, 46],
    [41, 46, 41],
  ];
  for (let id = 1; id <= 4; id++) {
    const s = session();
    assert.equal(chars.select(s, id).ok, true);
    const stats = chars.describe(s).stats;
    assert.deepEqual([stats.maxHp, stats.maxMana, stats.maxEnergy], expected[id - 1]);
    s.inventory.level = 80;
    const c = load('character-config').classes[id - 1],
      end = chars.calculate(s);
    assert.equal(end.maxHp, c.MaxHP + 25);
    assert.equal(end.maxMana, c.MaxMana + 25);
    assert.equal(end.maxEnergy, c.MaxEnergy + 25);
  }
  const s = session();
  chars.select(s, 1);
  s.inventory.level = 24;
  assert.equal(chars.calculate(s).maxHp, 84); // 115 * (24/80) = 34.5 -> 34.
  const config = load('character-config');
  config.classes[0].MaxHP = 1000;
  const capped = new chars.constructor(config, catalog);
  s.inventory.level = 80;
  assert.equal(capped.calculate(s).maxHp, 255);
});

// The exporter reads modClasses.bas from the original VB6 source, which is not in git.
const NO_ORIGINAL =
  !existsSync(new URL('originalsource/OdysseyClassic-master/Server/modClasses.bas', root)) &&
  'needs originalsource/ (github.com/TheRemote/OdysseyClassic)';
test(
  'exporter deterministically selects actual Classic Main VB6 classes and allowlisted world fields',
  {skip: NO_ORIGINAL},
  () => {
    const run = () =>
      spawnSync('python', ['tools/export_character_config.py', '--stdout'], {cwd: root, encoding: 'utf8'});
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    assert.equal(run().stdout, first.stdout);
    const config = JSON.parse(first.stdout);
    assert.deepEqual(config.world, {
      MaxLevel: 80,
      StatStrength: 10,
      StatEndurance: 8,
      StatIntelligence: 7,
      StatConcentration: 0,
      StatConstitution: 25,
      StatStamina: 25,
      StatWisdom: 25,
    });
    assert.deepEqual(config.classes, [
      {
        id: 1,
        name: 'Knight',
        StartHP: 25,
        StartEnergy: 15,
        StartMana: 10,
        MaxHP: 140,
        MaxEnergy: 100,
        MaxMana: 20,
      },
      {
        id: 2,
        name: 'Mage',
        StartHP: 10,
        StartEnergy: 15,
        StartMana: 25,
        MaxHP: 68,
        MaxEnergy: 106,
        MaxMana: 140,
      },
      {
        id: 3,
        name: 'Rogue',
        StartHP: 20,
        StartEnergy: 20,
        StartMana: 10,
        MaxHP: 100,
        MaxEnergy: 134,
        MaxMana: 56,
      },
      {
        id: 4,
        name: 'Cleric',
        StartHP: 15,
        StartEnergy: 15,
        StartMana: 20,
        MaxHP: 95,
        MaxEnergy: 78,
        MaxMana: 105,
      },
    ]);
    assert.deepEqual(load('character-config'), config);
    assert.deepEqual(Object.keys(config).sort(), ['classes', 'source', 'world']);
  },
);
