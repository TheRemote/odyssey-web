// Synthetic source-backed conformance contexts; never playable grants.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../../game/scripting/runtime.mjs';
import {scriptRuntime} from '../../../game/scripting/library.mjs';
import {SourceCharacters as Characters} from '../../../game/players/characters.mjs';
import {Affixes} from '../../../game/items/affixes.mjs';
const load = p => JSON.parse(readFileSync(p));
const corpus = load('data/game/scripts.json'),
  catalog = load('data/game/catalog.json'),
  config = load('data/game/character-config.json');
const affixes = new Affixes(load('data/game/extended-catalog.json'));
const characters = new Characters(config, catalog, affixes),
  monsterCatalog = load('data/game/monsters.json');
function fixture() {
  const map = {
    id: 119,
    name: 'Conformance map',
    flags: 0,
    tiles: Array.from({length: 144}, (_, n) => ({
      x: n % 12,
      y: Math.floor(n / 12),
      att: 0,
      att2: 0,
      attData: [0, 0, 0, 0],
    })),
  };
  const maps = new Map([[119, map]]);
  const c = {
    playerId: 1,
    mapId: 119,
    now: 1000,
    parameters: [1, 0, 0, 0, 0, 0],
    session: {
      state: {mapId: 119, x: 5, y: 5, direction: 1, hp: 20, mana: 10, energy: 10},
      character: {classId: 1, experience: 0},
      inventory: {
        capacity: 20,
        level: 1,
        items: [{slot: 1, objectId: 48, value: 0, quantity: 1, durability: null, equipped: false}],
      },
      combat: {
        mapId: 119,
        monsters: [
          {
            index: 2,
            instanceId: '119:1',
            monsterId: 2,
            x: 4,
            y: 6,
            direction: 3,
            hp: 1,
            target: false,
            moveTimer: 0,
            attackTimer: 0,
          },
        ],
      },
    },
  };
  characters.apply(c.session);
  const options = {world: config.world, affixes, characters, maps, monsterCatalog};
  return {c, map, maps, options, registry: createGameRegistry(catalog, options)};
}
function run(body, f) {
  return new ScriptRuntime(
    {
      ...corpus,
      rows: [{name: 'test-only-twenty', source: `Function Main(p As Long) As Long\n${body}\nEnd Function`}],
    },
    f.registry,
  ).execute('test-only-twenty', f.c);
}
function fails(body, f, pattern) {
  const before = structuredClone(f.c),
    stateAlias = f.c.session.state,
    bagAlias = f.c.session.inventory.items;
  assert.throws(() => run(`TakeObj(p,48,1)\n${body}`, f), pattern);
  assert.deepEqual(f.c, before);
  assert.deepEqual(stateAlias, before.session.state);
  assert.deepEqual(bagAlias, before.session.inventory.items);
}
function gear(f, id = 1, slot = 2, equipped = true) {
  const item = {slot, objectId: id, value: 100, quantity: 1, durability: 100, equipped};
  f.c.session.inventory.items.push(item);
  characters.apply(f.c.session);
  return item;
}
test('GetMapName reads actual map metadata and rejects unavailable maps atomically', () => {
  const f = fixture(),
    before = structuredClone(f.c);
  assert.equal(run('PlayerMessage(p,GetMapName(119),7)', f).messages[0].text, f.map.name);
  assert.deepEqual(f.c, before);
  fails('PlayerMessage(p,GetMapName(999),7)', f, /map.*context/i);
});
test('GetTileAtt reads the primary layer, 0 while a shared door slot holds the tile, and fails on unavailable maps', () => {
  const f = fixture(),
    tile = f.map.tiles.find(t => t.x === 4 && t.y === 4);
  tile.att = 17;
  tile.att2 = 3;
  assert.equal(run('Main = GetTileAtt(119,4,4)', f).value, 17);
  assert.equal(run('Main = GetTileAtt(119,-1,4)', f).value, 0);
  tile.att = 4;
  f.c.openDoors = ['119:4:4'];
  assert.equal(run('Main = GetTileAtt(119,4,4)', f).value, 0);
  assert.equal(tile.att, 4);
  f.c.openDoors = [];
  assert.equal(run('Main = GetTileAtt(119,4,4)', f).value, 4);
  fails('Main = GetTileAtt(999,4,4)', f, /map.*context/i);
});
test('GetTileAtt2 reads independent secondary layer and refuses malformed tiles', () => {
  const f = fixture(),
    tile = f.map.tiles.find(t => t.x === 4 && t.y === 4);
  tile.att = 1;
  tile.att2 = 17;
  assert.equal(run('Main = GetTileAtt2(119,4,4)', f).value, 17);
  assert.equal(run('Main = GetTileAtt2(119,12,4)', f).value, 0);
  tile.att2 = '17';
  fails('Main = GetTileAtt2(119,4,4)', f, /tile context/i);
});
// ExamineBit gives a Byte 255 for a set bit and "= True" converts True to that Byte type (255),
// so GetMapIsFriendly / PK / Arena are True (-1) exactly when bits 0 / 6 / 7 are set.
test('GetMapIsFriendly, GetMapIsPK and GetMapIsArena read map flag bits 0, 6 and 7', () => {
  const f = fixture();
  for (const [flags, friendly, pk, arena] of [
    [0, 0, 0, 0],
    [1, -1, 0, 0],
    [2, 0, 0, 0],
    [64, 0, -1, 0],
    [65, -1, -1, 0],
    [128, 0, 0, -1],
    [193, -1, -1, -1],
  ]) {
    f.map.flags = flags;
    assert.deepEqual(
      ['GetMapIsFriendly', 'GetMapIsPK', 'GetMapIsArena'].map(n => run(`Main = ${n}(119)`, f).value),
      [friendly, pk, arena],
      `flags ${flags}`,
    );
  }
  assert.equal(run('Main = GetMapIsFriendly(999)', f).value, 0, 'a map that is not there: False');
  // After the world merge an original map is a zone: its flags answer for its number.
  f.map.zones = [{id: 119, name: 'Whole', x1: 0, y1: 0, x2: 11, y2: 11, flags: 64}];
  assert.equal(run('Main = GetMapIsPK(119)', f).value, -1);
  f.maps.set(1, {
    id: 1,
    name: 'World',
    tiles: [],
    zones: [
      {id: 1, flags: 0},
      {id: 240, flags: 129},
    ],
  });
  assert.equal(run('Main = GetMapIsArena(240)', f).value, -1);
  assert.equal(run('Main = GetMapIsFriendly(240)', f).value, -1);
});
test('GetTileNoDirectionalWalls honors all eight primary bits, edges and ignores secondary directional walls', () => {
  for (const [dir, dx, dy, enter, leave] of [
    [0, 0, -1, 3, 1],
    [1, 0, 1, 0, 2],
    [2, -1, 0, 6, 4],
    [3, 1, 0, 5, 7],
  ]) {
    const f = fixture(),
      from = f.map.tiles.find(t => t.x === 5 && t.y === 5),
      to = f.map.tiles.find(t => t.x === 5 + dx && t.y === 5 + dy);
    assert.equal(run(`Main = GetTileNoDirectionalWalls(119,5,5,${dir})`, f).value, -1);
    from.att = 17;
    from.attData[0] = 1 << leave;
    assert.equal(run(`Main = GetTileNoDirectionalWalls(119,5,5,${dir})`, f).value, 0);
    from.att = 0;
    to.att = 17;
    to.attData[0] = 1 << enter;
    assert.equal(run(`Main = GetTileNoDirectionalWalls(119,5,5,${dir})`, f).value, 0);
    to.att = 0;
    to.att2 = 17;
    assert.equal(run(`Main = GetTileNoDirectionalWalls(119,5,5,${dir})`, f).value, -1);
  }
  const f = fixture();
  assert.equal(run('Main = GetTileNoDirectionalWalls(119,0,0,0)', f).value, -1);
  assert.equal(run('Main = GetTileNoDirectionalWalls(119,0,0,4)', f).value, 0);
  fails('Main = GetTileNoDirectionalWalls(999,5,5,0)', f, /map.*context/i);
});
test('GetTileIsVacant uses both blocking layers, primary lights and actual actors with VB booleans', () => {
  const f = fixture(),
    tile = f.map.tiles.find(t => t.x === 3 && t.y === 3);
  assert.equal(run('Main = GetTileIsVacant(119,3,3)', f).value, -1);
  assert.equal(run('Main = GetTileIsVacant(119,5,5)', f).value, 0);
  assert.equal(run('Main = GetTileIsVacant(119,4,6)', f).value, 0);
  for (const att of [1, 2, 3, 13, 14, 15, 16]) {
    tile.att = att;
    assert.equal(run('Main = GetTileIsVacant(119,3,3)', f).value, 0);
    tile.att = 0;
    tile.att2 = att;
    assert.equal(run('Main = GetTileIsVacant(119,3,3)', f).value, 0);
    tile.att2 = 0;
  }
  tile.att = 19;
  tile.attData[2] = 1;
  assert.equal(run('Main = GetTileIsVacant(119,3,3)', f).value, 0);
  tile.attData[2] = 0;
  assert.equal(run('Main = GetTileIsVacant(119,3,3)', f).value, -1);
  delete f.c.session.combat;
  fails('Main = GetTileIsVacant(119,3,3)', f, /actor.*context/i);
});
test('GetMonsterType maps original runtime slot not definition ID or array position', () => {
  const f = fixture();
  assert.equal(run('Main = GetMonsterType(119,2)', f).value, 2);
  assert.equal(run('Main = GetMonsterType(119,0)', f).value, 0);
  assert.equal(run('Main = GetMonsterType(119,21)', f).value, 0);
  f.c.session.combat.monsters.push({...f.c.session.combat.monsters[0]});
  fails('Main = GetMonsterType(119,2)', f, /actor.*context/i);
});
test('GetMonsterX reads current live actor field and refuses unretained empty-slot state', () => {
  const f = fixture();
  assert.equal(run('Main = GetMonsterX(119,2)', f).value, 4);
  fails('Main = GetMonsterX(119,0)', f, /empty monster.*context/i);
  fails('Main = GetMonsterX(999,2)', f, /map.*context/i);
  f.c.session.combat.monsters[0].hp = 0;
  fails('Main = GetMonsterX(119,2)', f, /actor.*context/i);
});
test('GetMonsterY reads current live actor field and refuses unretained empty-slot state', () => {
  const f = fixture();
  assert.equal(run('Main = GetMonsterY(119,2)', f).value, 6);
  fails('Main = GetMonsterY(119,0)', f, /empty monster.*context/i);
  fails('Main = GetMonsterY(999,2)', f, /map.*context/i);
  f.c.session.combat.monsters[0].hp = 0;
  fails('Main = GetMonsterY(119,2)', f, /actor.*context/i);
});
test('GetMonsterHP reads current live actor field and refuses unretained empty-slot state', () => {
  const f = fixture();
  assert.equal(run('Main = GetMonsterHP(119,2)', f).value, 1);
  fails('Main = GetMonsterHP(119,0)', f, /empty monster.*context/i);
  fails('Main = GetMonsterHP(999,2)', f, /map.*context/i);
  f.c.session.combat.monsters[0].hp = 0;
  fails('Main = GetMonsterHP(119,2)', f, /actor.*context/i);
});
test('GetMonsterDirection reads real facing and rejects stale or missing actors', () => {
  const f = fixture();
  assert.equal(run('Main = GetMonsterDirection(119,2)', f).value, 3);
  fails('Main = GetMonsterDirection(119,0)', f, /empty monster.*context/i);
  f.c.session.combat.monsters[0].direction = 4;
  fails('Main = GetMonsterDirection(119,2)', f, /actor.*context/i);
});
test('GetObjectData reads the four raw Byte columns without using item values', () => {
  const f = fixture(),
    object = catalog.objects.find(o => o.id === 1);
  for (const col of [0, 1, 2, 3])
    assert.equal(run(`Main = GetObjectData(1,${col})`, f).value, object.data[col]);
  assert.equal(run('Main = GetObjectData(1,4)', f).value, 0);
  fails('Main = GetObjectData(65535,0)', f, /object data.*context/i);
});
test('GetPrefixName returns literal catalog name and known unconfigured slot empty string', () => {
  const f = fixture();
  assert.equal(
    run('PlayerMessage(p,GetPrefixName(2),7)', f).messages[0].text,
    affixes.tables.prefix.get(2).Name,
  );
  assert.equal(run('PlayerMessage(p,GetPrefixName(1),7)', f).messages[0].text, '');
  fails('PlayerMessage(p,GetPrefixName(256),7)', f, /prefix.*context/i);
  const missing = fixture();
  missing.registry = createGameRegistry(catalog, {...missing.options, affixes: null});
  fails('PlayerMessage(p,GetPrefixName(2),7)', missing, /prefix.*context/i);
});
test('GetEquippedItemPrefix maps equipment type, returns raw Byte and never reads bag position', () => {
  const f = fixture(),
    item = gear(f, 1, 9);
  item.prefix = 111;
  assert.equal(run('Main = GetEquippedItemPrefix(p,1)', f).value, 111);
  assert.equal(run('Main = GetEquippedItemPrefix(p,2)', f).value, 0);
  assert.equal(run('Main = GetEquippedItemPrefix(p,6)', f).value, 0);
  fails('Main = GetEquippedItemPrefix(2,1)', f, /authority/);
  item.prefix = 256;
  fails('Main = GetEquippedItemPrefix(p,1)', f, /prefix.*context/i);
});
test('SetItemPrefix mutates actual bag modifiers, preserves stats and rolls back later errors', () => {
  const f = fixture(),
    item = gear(f, 1, 2, false),
    stats = structuredClone(f.c.session.stats);
  run('SetItemPrefix(p,2,111)', f);
  assert.equal(item.prefix, 111);
  assert.deepEqual(f.c.session.stats, stats);
  run('SetItemPrefix(p,2,0)', f);
  assert.equal(item.prefix, 0);
  fails('SetItemPrefix(p,2,256)', f, /prefix.*overflow/i);
  run('SetItemPrefix(p,2,255)', f);
  assert.equal(item.prefix, 255, 'any Byte: no row, no effect');
  assert.deepEqual(f.c.session.stats, stats);
  run('SetItemPrefix(p,2,0)', f);
  fails('SetItemPrefix(2,2,111)', f, /authority/);
  fails(
    'SetItemPrefix(p,2,111)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    f,
    /Unsupported native ReadIniInt/,
  );
  const empty = fixture(),
    before = structuredClone(empty.c);
  run('SetItemPrefix(p,20,111)', empty);
  assert.deepEqual(empty.c, before);
});
test('SetEquippedItemPrefix changes real equipment and recalculates actual stats atomically', () => {
  const f = fixture(),
    item = gear(f),
    beforeAttack = f.c.session.stats.physicalAttack;
  run('SetEquippedItemPrefix(p,1,111)', f);
  assert.equal(item.prefix, 111);
  assert.equal(f.c.session.stats.physicalAttack, beforeAttack + 1);
  {
    const attack = f.c.session.stats.physicalAttack;
    run('SetEquippedItemPrefix(p,1,255)', f);
    assert.equal(item.prefix, 255);
    assert.equal(
      f.c.session.stats.physicalAttack,
      attack - 1,
      'no row: the old prefix bonus goes, none comes',
    );
    run('SetEquippedItemPrefix(p,1,111)', f);
  }
  fails('SetEquippedItemPrefix(p,1,256)', f, /prefix.*overflow/i);
  fails('SetEquippedItemPrefix(2,1,111)', f, /authority/);
  fails(
    'SetEquippedItemPrefix(p,1,112)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    f,
    /Unsupported native ReadIniInt/,
  );
  const empty = fixture(),
    before = structuredClone(empty.c);
  run('SetEquippedItemPrefix(p,5,111)', empty);
  assert.deepEqual(empty.c, before);
});
test('SetEquippedItemSuffix changes maxima and clamps vitals through real recalculation', () => {
  const f = fixture(),
    item = gear(f),
    max = f.c.session.state.maxHp;
  run('SetEquippedItemSuffix(p,1,2)', f);
  assert.equal(item.suffix, 2);
  assert.equal(f.c.session.state.maxHp, max + 10);
  f.c.session.state.hp = max + 10;
  run('SetEquippedItemSuffix(p,1,0)', f);
  assert.equal(item.suffix, 0);
  assert.equal(f.c.session.state.maxHp, max);
  assert.equal(f.c.session.state.hp, max);
  {
    const max = f.c.session.state.maxHp;
    run('SetEquippedItemSuffix(p,1,255)', f);
    assert.equal(item.suffix, 255);
    assert.equal(f.c.session.state.maxHp, max, 'no row: no bonus');
    run('SetEquippedItemSuffix(p,1,0)', f);
  }
  fails('SetEquippedItemSuffix(p,1,256)', f, /suffix.*overflow/i);
  fails(
    'SetEquippedItemSuffix(p,1,2)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    f,
    /Unsupported native ReadIniInt/,
  );
});
test('CalculateStats recomputes authoritative derived state, clamps HP and rejects missing engine capability', () => {
  const f = fixture();
  gear(f);
  f.c.session.stats = {physicalAttack: 999};
  f.c.session.state.hp = 255;
  f.c.session.state.maxHp = 255;
  const expected = characters.calculate(f.c.session);
  run('CalculateStats(p)', f);
  assert.deepEqual(f.c.session.stats, expected);
  assert.equal(f.c.session.state.hp, expected.maxHp);
  fails('CalculateStats(2)', f, /authority/);
  fails(
    'CalculateStats(p)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    f,
    /Unsupported native ReadIniInt/,
  );
  const missing = fixture();
  missing.registry = createGameRegistry(catalog, {...missing.options, characters: null});
  fails('CalculateStats(p)', missing, /character.*context/i);
});
test('GetPlayerDamage performs native wear, destruction and actual attack recalculation with rollback', () => {
  const f = fixture(),
    item = gear(f, 27);
  item.value = 2;
  item.durability = 2;
  const def = catalog.objects.find(o => o.id === 27);
  assert.equal(def.flags & 2, 0);
  assert.equal(run('Main = GetPlayerDamage(p)', f).value, config.world.StatStrength + def.data[1]);
  assert.equal(item.value, 1);
  assert.equal(item.durability, 1);
  assert.equal(run('Main = GetPlayerDamage(p)', f).value, config.world.StatStrength);
  assert.equal(
    f.c.session.inventory.items.some(i => i.objectId === 27),
    false,
  );
  const rollback = fixture();
  gear(rollback);
  fails(
    'Main = GetPlayerDamage(p)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    rollback,
    /Unsupported native ReadIniInt/,
  );
  fails('Main = GetPlayerDamage(2)', rollback, /authority/);
});
test('configured gameplay registry supplies real map, actor and character capabilities', () => {
  const f = fixture();
  f.registry = scriptRuntime.registry;
  const actual = load('data/source/game/maps/map_0119.json');
  assert.equal(run('PlayerMessage(p,GetMapName(119),7)', f).messages[0].text, actual.name);
  assert.equal(
    run('Main = GetTileAtt(119,0,0)', f).value,
    actual.tiles.find(t => t.x === 0 && t.y === 0).att,
  );
  assert.equal(run('Main = GetMonsterHP(119,2)', f).value, 1);
  run('CalculateStats(p)', f);
  assert.deepEqual(f.c.session.stats, characters.calculate(f.c.session));
});
test('unchanged useobj608 applies real prefix100 to bag armour only and nested errors roll it back', () => {
  const f = fixture(),
    bagItem = gear(f, 608, 2, false),
    equipped = gear(f, 608, 3, true);
  const beforeStats = structuredClone(f.c.session.stats);
  const r = scriptRuntime.execute('useobj608', f.c);
  assert.equal(r.value, 0);
  assert.equal(bagItem.prefix, 100);
  assert.equal(equipped.prefix, undefined);
  assert.deepEqual(f.c.session.stats, beforeStats);
  const rollback = fixture();
  gear(rollback, 608, 2, false);
  const before = structuredClone(rollback.c),
    alias = rollback.c.session.inventory.items;
  const driver = {
    name: 'test-only-prefix-driver',
    source:
      'Function Main(p As Long) As Long\nMain = RunScript1("useobj608",p)\nMain = ReadIniInt("blocked-test.ini","test","value",0)\nEnd Function',
  };
  assert.throws(
    () =>
      new ScriptRuntime({...corpus, rows: [...corpus.rows, driver]}, scriptRuntime.registry).execute(
        driver.name,
        rollback.c,
      ),
    /Unsupported native ReadIniInt/,
  );
  assert.deepEqual(rollback.c, before);
  assert.deepEqual(alias, before.session.inventory.items);
  // testbuff sets suffix 251 on the worn armour: any Byte is stored, as in the original.
  const buffed = fixture(),
    armour = gear(buffed, 608, 2, true);
  assert.equal(scriptRuntime.execute('testbuff', buffed.c).value, 0);
  assert.equal(armour.suffix, 251);
});
// NEXT_NATIVE_TEST
// On a merged world map, GetMapIsFriendly(GetPlayerMap(p)) asks about where the player stands
// (the zone there), not the world map's first zone ("You must be on a friendly map" on one).
test("GetMapIsFriendly / GetMapIsPK of the player's own world map read the zone they stand in", () => {
  const f = fixture();
  f.map.width = 12;
  f.map.height = 12;
  f.map.zones = [
    {id: 119, name: 'Wilds', x1: 0, y1: 0, x2: 11, y2: 11, flags: 64},
    {id: 5001, name: 'Town', x1: 4, y1: 4, x2: 7, y2: 7, flags: 1},
  ];
  f.c.session.state.x = 5;
  f.c.session.state.y = 5;
  assert.equal(run('Main = GetMapIsFriendly(119)', f).value, -1, 'standing in the friendly town');
  assert.equal(run('Main = GetMapIsPK(119)', f).value, 0);
  f.c.session.state.x = 1;
  f.c.session.state.y = 1;
  assert.equal(run('Main = GetMapIsFriendly(119)', f).value, 0, 'out in the PK wilds');
  assert.equal(run('Main = GetMapIsPK(119)', f).value, -1);
});
