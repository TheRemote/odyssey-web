// Synthetic inventory/encounter contexts only; no grants to playable sessions.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../../game/scripting/runtime.mjs';
import {scriptRuntime} from '../../../game/scripting/library.mjs';
import {SourceCharacters as Characters} from '../../../game/players/characters.mjs';
import {Affixes} from '../../../game/items/affixes.mjs';
import {Bank} from '../../../game/npcs/bank.mjs';
const load = p => JSON.parse(readFileSync(p));
const corpus = load('data/game/scripts.json'),
  catalog = load('data/game/catalog.json'),
  config = load('data/game/character-config.json'),
  monsterCatalog = load('data/game/monsters.json');
const affixes = new Affixes(load('data/game/extended-catalog.json')),
  characters = new Characters(config, catalog, affixes),
  bank = new Bank(load('data/game/npcs.json'), catalog, affixes);
function fixture() {
  const map = load('data/source/game/maps/map_0119.json'),
    maps = new Map([[119, map]]);
  const c = {
    playerId: 1,
    mapId: 119,
    parameters: [1, 0, 0, 0, 0, 0],
    session: {
      state: {mapId: 119, x: 5, y: 5, direction: 1, hp: 1, mana: 0, energy: 0},
      character: {classId: 1, experience: 0},
      inventory: {
        capacity: 20,
        level: 1,
        items: [{slot: 1, objectId: 48, value: 0, quantity: 1, durability: null, equipped: false}],
      },
      combat: {
        runtimeId: 'test-only',
        attackSerial: 0,
        mapId: null,
        lastTick: null,
        nextAttack: 0,
        lastPlayer: null,
        spawnTimers: [0, 0, 0, 0, 0],
        monsters: [],
        serial: 0,
      },
    },
  };
  Object.assign(c.session.combat, {mapId: 119, lastTick: 1000, serial: 1});
  c.session.combat.monsters = [
    {
      index: 7,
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
  ];
  characters.apply(c.session);
  return {
    c,
    map,
    maps,
    options: {maps, world: config.world, characters, affixes, bank, monsterCatalog},
    registry: createGameRegistry(catalog, {
      maps,
      world: config.world,
      characters,
      affixes,
      bank,
      monsterCatalog,
    }),
  };
}
function run(body, f = fixture()) {
  return new ScriptRuntime(
    {
      ...corpus,
      rows: [
        {
          name: 'test-only-reward-monsters',
          source: `Function Main(p As Long) As Long\n${body}\nEnd Function`,
        },
      ],
    },
    f.registry,
  ).execute('test-only-reward-monsters', f.c);
}
function fails(body, f, pattern) {
  const before = structuredClone(f.c),
    bag = f.c.session.inventory.items,
    actor = f.c.session.combat.monsters,
    state = f.c.session.state;
  assert.throws(() => run(body, f), pattern);
  assert.deepEqual(f.c, before);
  assert.deepEqual(bag, before.session.inventory.items);
  assert.deepEqual(actor, before.session.combat.monsters);
  assert.deepEqual(state, before.session.state);
}
test('GiveObj grants actual source-valued items/stacks, returns original zero and fails atomically', () => {
  const f = fixture();
  assert.equal(run('Main = GiveObj(p,27,9)', f).value, 0);
  assert.deepEqual(
    f.c.session.inventory.items.find(i => i.objectId === 27),
    {slot: 2, objectId: 27, value: 50, quantity: 1, durability: 50, equipped: false, prefix: 0, suffix: 0},
  );
  run('GiveObj(p,56,9)', f);
  const ring = catalog.objects.find(o => o.id === 56);
  assert.equal(f.c.session.inventory.items.find(i => i.objectId === 56).value, ring.data[1] * 10);
  run('GiveObj(p,407,5)', f);
  run('GiveObj(p,407,3)', f);
  const powder = f.c.session.inventory.items.find(i => i.objectId === 407);
  assert.equal(powder.value, 8);
  assert.equal(powder.quantity, 8);
  fails('GiveObj(p,6,2147483647)\nGiveObj(p,6,1)', f, /stack.*overflow/i);
  fails('GiveObj(p,27,-1)', f, /amount/i);
  // modScript.bas:387-434: a zero amount still grants physical objects; zero currency is a no-op.
  const gold = f.c.session.inventory.items.find(i => i.objectId === 6)?.value;
  run('GiveObj(p,6,0)', f);
  assert.equal(f.c.session.inventory.items.find(i => i.objectId === 6)?.value, gold);
  fails('GiveObj(2,27,1)', f, /authority/);
  {
    const before = structuredClone(f.c);
    assert.equal(run('Main = GiveObj(p,65535,1)', f).value, 0);
    assert.deepEqual(f.c, before);
  } // modScript.bas:389: gives nothing
  fails(
    'GiveObj(p,27,1)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    f,
    /Unsupported native ReadIniInt/,
  );
  const full = fixture();
  full.c.session.inventory.items = Array.from({length: 20}, (_, i) => ({
    slot: i + 1,
    objectId: 48,
    value: 0,
    quantity: 1,
    durability: null,
    equipped: false,
  }));
  const before = structuredClone(full.c);
  assert.equal(run('Main = GiveObj(p,27,1)', full).value, 0);
  assert.deepEqual(full.c, before);
});
test('CanAttackMonster preserves source existence/map-bit predicate rather than adding cooldown or range rules', () => {
  const f = fixture();
  f.map.flags &= ~32;
  assert.equal(run('Main = CanAttackMonster(p,7)', f).value, -1);
  assert.equal(run('Main = CanAttackMonster(p,2)', f).value, 0);
  f.c.session.state.hp = 0;
  assert.equal(run('Main = CanAttackMonster(p,7)', f).value, -1);
  f.map.flags |= 32;
  assert.equal(run('Main = CanAttackMonster(p,7)', f).value, 0);
  fails('Main = CanAttackMonster(2,7)', f, /authority/);
  fails(
    'Main = CanAttackMonster(p,7)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    f,
    /Unsupported native ReadIniInt/,
  );
});
test('DespawnMonster retires the actual native slot without loot, XP or unrelated changes', () => {
  const f = fixture(),
    before = structuredClone(f.c);
  assert.equal(run('Main = DespawnMonster(119,7)', f).value, 1);
  assert.deepEqual(f.c.session.combat.monsters, []);
  const expected = structuredClone(before);
  expected.session.combat.monsters = [];
  assert.deepEqual(f.c, expected);
  assert.equal(run('Main = GetMonsterType(119,7)', f).value, 0);
  assert.equal(run('Main = DespawnMonster(119,7)', f).value, 0);
  const rollback = fixture();
  fails(
    'DespawnMonster(119,7)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    rollback,
    /Unsupported native ReadIniInt/,
  );
  fails('DespawnMonster(999,7)', fixture(), /map.*context/i);
});
test('SetMonsterHP mutates real HP, clamps to definition and preserves native invalid/no-actor branches', () => {
  const f = fixture(),
    max = monsterCatalog.monsters.find(m => m.id === 2).hp;
  run('SetMonsterHP(119,7,32000)', f);
  assert.equal(f.c.session.combat.monsters[0].hp, max);
  run('SetMonsterHP(119,7,1)', f);
  assert.equal(f.c.session.combat.monsters[0].hp, 1);
  const before = structuredClone(f.c);
  for (const hp of [0, -1, 32001]) run(`SetMonsterHP(119,7,${hp})`, f);
  run('SetMonsterHP(119,0,10)', f);
  assert.deepEqual(f.c, before);
  fails(
    'SetMonsterHP(119,7,32000)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    f,
    /Unsupported native ReadIniInt/,
  );
});
test('GivePlayerExp mutates XP, levels at most once with discarded carry and emits original floating amount', () => {
  const f = fixture(),
    hp = f.c.session.state.hp;
  const r = run('GivePlayerExp(p,999)', f);
  assert.equal(f.c.session.character.experience, 999);
  assert.equal(f.c.session.inventory.level, 1);
  assert.deepEqual(r.floatTexts, [{mapId: 119, x: 5, y: 5, text: '999', color: 13}]);
  run('GivePlayerExp(p,50000)', f);
  assert.equal(f.c.session.inventory.level, 2);
  assert.equal(f.c.session.character.experience, 0);
  assert.equal(f.c.session.state.hp, hp);
  const before = structuredClone(f.c);
  assert.deepEqual(run('GivePlayerExp(p,50001)', f).floatTexts, []);
  assert.deepEqual(f.c, before);
  {
    const xp = f.c.session.character.experience;
    run('GivePlayerExp(p,-1)', f);
    assert.equal(
      f.c.session.character.experience,
      Math.max(0, xp - 1),
      'a negative amount takes experience away, down to 0',
    );
  }
  fails(
    'GivePlayerExp(p,9)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    f,
    /Unsupported native ReadIniInt/,
  );
  fails('GivePlayerExp(2,9)', f, /authority/);
  const cap = fixture();
  cap.c.session.inventory.level = 80;
  characters.apply(cap.c.session);
  const old = structuredClone(cap.c);
  assert.deepEqual(run('GivePlayerExp(p,9)', cap).floatTexts, []);
  assert.deepEqual(cap.c, old);
  const high = fixture();
  high.c.session.inventory.level = 79;
  characters.apply(high.c.session);
  high.c.session.character.experience = Math.floor(1000 * 79 ** 1.3) - 1;
  run('GivePlayerExp(p,2)', high);
  assert.equal(high.c.session.inventory.level, 80);
  assert.equal(high.c.session.character.experience, 0);
  const overflow = fixture(),
    custom = structuredClone(config);
  custom.world.MaxLevel = 1;
  overflow.registry = createGameRegistry(catalog, {
    ...overflow.options,
    characters: new Characters(custom, catalog, affixes),
  });
  overflow.c.session.character.experience = 2147483640;
  run('GivePlayerExp(p,10)', overflow);
  assert.equal(overflow.c.session.character.experience, 2147483647);
});
test('unchanged cellar and CTF helpers make real rewards without invoking pickup hooks or duplicating held weapon', () => {
  const f = fixture();
  for (let i = 0; i < 6; i++) {
    const r = scriptRuntime.execute('MAP753_3_0', f.c);
    assert.equal(r.messages[0].text, 'You grab some wine from the cellar.');
    assert.deepEqual(r.scripts, ['MAP753_3_0']);
  }
  assert.equal(f.c.session.inventory.items.filter(i => i.objectId === 7).length, 6);
  const ctf = fixture();
  ctf.c.session.flags = {10: 1};
  assert.equal(scriptRuntime.execute('ctfweap', ctf.c).value, 0);
  assert.equal(ctf.c.session.inventory.items.filter(i => i.objectId === 505).length, 1);
  const again = scriptRuntime.execute('ctfweap', ctf.c);
  assert.equal(
    again.trace.some(t => t.name === 'GiveObj'),
    false,
  );
  assert.equal(ctf.c.session.inventory.items.filter(i => i.objectId === 505).length, 1);
});
test('unchanged LEVEL target3 uses one-level grants and restores vitals; Stop may still commit key reward', () => {
  const f = fixture();
  f.c.parameters[1] = 3;
  const r = scriptRuntime.execute('LEVEL', f.c);
  assert.equal(f.c.session.inventory.level, 3);
  assert.equal(f.c.session.character.experience, 0);
  assert.equal(r.trace.filter(t => t.name === 'GivePlayerExp').length, 2);
  assert.equal(f.c.session.state.hp, f.c.session.state.maxHp);
  assert.equal(f.c.session.state.mana, f.c.session.state.maxMana);
  assert.equal(f.c.session.state.energy, f.c.session.state.maxEnergy);
  const key = fixture();
  key.c.mapId = 555;
  key.c.session.state.mapId = 555;
  delete key.c.session.combat;
  const stop = scriptRuntime.execute('getobj357', key.c);
  assert.equal(stop.value, 1);
  assert.equal(key.c.session.inventory.items.filter(i => i.objectId === 357).length, 1);
  scriptRuntime.execute('getobj357', key.c);
  assert.equal(key.c.session.inventory.items.filter(i => i.objectId === 357).length, 1);
});
test('GetPlayerName returns the session character name via the source NewString reader and empty for absent/unset', () => {
  const f = fixture();
  f.c.session.name = 'Hero';
  assert.equal(run('PlayerMessage(p,GetPlayerName(p),7)', f).messages[0].text, 'Hero');
  f.c.session.name = 'Aldric';
  assert.equal(run('PlayerMessage(p,GetPlayerName(1),7)', f).messages[0].text, 'Aldric');
  assert.equal(run('PlayerMessage(p,GetPlayerName(2),7)', f).messages[0].text, '');
  assert.equal(run('PlayerMessage(p,GetPlayerName(81),7)', f).messages[0].text, '');
  assert.equal(run('PlayerMessage(p,GetPlayerName(0),7)', f).messages[0].text, '');
  const g = fixture();
  assert.equal(run('PlayerMessage(p,GetPlayerName(p),7)', g).messages[0].text, '');
  const h = fixture();
  h.c.session.name = 123;
  assert.equal(run('PlayerMessage(p,GetPlayerName(p),7)', h).messages[0].text, '');
  fails(
    'PlayerMessage(p,GetPlayerName(p),7)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    f,
    /Unsupported native ReadIniInt/,
  );
});
test('GetPlayerUser returns the session account name via the source NewString reader and empty for absent/unset', () => {
  const f = fixture();
  f.c.session.user = 'remote';
  assert.equal(run('PlayerMessage(p,GetPlayerUser(p),7)', f).messages[0].text, 'remote');
  f.c.session.user = 'james';
  assert.equal(run('PlayerMessage(p,GetPlayerUser(1),7)', f).messages[0].text, 'james');
  assert.equal(run('PlayerMessage(p,GetPlayerUser(2),7)', f).messages[0].text, '');
  assert.equal(run('PlayerMessage(p,GetPlayerUser(0),7)', f).messages[0].text, '');
  const g = fixture();
  assert.equal(run('PlayerMessage(p,GetPlayerUser(p),7)', g).messages[0].text, '');
  const h = fixture();
  h.c.session.user = 42;
  assert.equal(run('PlayerMessage(p,GetPlayerUser(p),7)', h).messages[0].text, '');
});
test('GetPlayerGuild returns the session guild index (0 for none) and zero for absent/out-of-range players', () => {
  const f = fixture();
  f.c.session.guild = 0;
  assert.equal(run('Main = GetPlayerGuild(p)', f).value, 0);
  f.c.session.guild = 42;
  assert.equal(run('Main = GetPlayerGuild(p)', f).value, 42);
  assert.equal(run('Main = GetPlayerGuild(2)', f).value, 0);
  assert.equal(run('Main = GetPlayerGuild(0)', f).value, 0);
  assert.equal(run('Main = GetPlayerGuild(81)', f).value, 0);
  const g = fixture();
  g.c.session.guild = 256;
  assert.equal(run('Main = GetPlayerGuild(p)', g).value, 0);
  const h = fixture();
  h.c.session.guild = 'none';
  assert.equal(run('Main = GetPlayerGuild(p)', h).value, 0);
  fails(
    'Main = GetPlayerGuild(p)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    f,
    /Unsupported native ReadIniInt/,
  );
});
test('CreateTileEffect validates the source map bounds and clamps X/Y as a client-visual no-op with no state change', () => {
  const f = fixture(),
    before = structuredClone(f.c);
  for (const code of [
    'CreateTileEffect(119,2,3,10,2,5,0,0)',
    'CreateTileEffect(119,-5,-9,10,2,5,0,0)',
    'CreateTileEffect(119,12,11,10,2,5,0,0)',
    'CreateTileEffect(3001,2,3,10,2,5,0,0)',
    'CreateTileEffect(0,2,3,10,2,5,0,0)',
  ])
    assert.equal(run(code, f).value, 0);
  assert.deepEqual(f.c, before);
  fails(
    'CreateTileEffect(119,2,3,10,2,5,0,0)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    f,
    /Unsupported native ReadIniInt/,
  );
});
test('PlayerWarp performs the source same-map reposition, no-ops on source bounds and fails closed on undecoded targets', () => {
  const f = fixture();
  f.c.session.ordinaryDoors = [{key: '119:2:3', until: 100000}];
  f.c.session.groundLoot = [{x: 3, y: 3, objectId: 7, value: 1}];
  assert.equal(run('PlayerWarp(p,119,8,9)', f).value, 0);
  assert.equal(f.c.session.state.x, 8);
  assert.equal(f.c.session.state.y, 9);
  assert.equal(f.c.session.state.mapId, 119);
  assert.equal(f.c.session.combat.monsters.length, 1);
  assert.deepEqual(f.c.session.ordinaryDoors, [{key: '119:2:3', until: 100000}]);
  assert.deepEqual(f.c.session.groundLoot, [{x: 3, y: 3, objectId: 7, value: 1}]);
  const before = structuredClone(f.c);
  for (const code of [
    'PlayerWarp(2,119,1,1)',
    'PlayerWarp(0,119,1,1)',
    'PlayerWarp(81,119,1,1)',
    'PlayerWarp(p,3001,1,1)',
    'PlayerWarp(p,0,1,1)',
    'PlayerWarp(p,119,12,1)',
    'PlayerWarp(p,119,1,12)',
    'PlayerWarp(p,119,-1,1)',
    'PlayerWarp(p,119,1,-1)',
  ])
    run(code, f);
  assert.deepEqual(f.c, before);
  fails('PlayerWarp(p,1234,1,1)', f, /map.*context/i);
});
test('PlayerWarp cross-map resets per-map state and preserves character/inventory', () => {
  const f = fixture();
  const map1 = load('data/source/game/maps/map_0001.json');
  const maps = new Map([
    [119, f.map],
    [1, map1],
  ]);
  f.registry = createGameRegistry(catalog, {
    maps,
    world: config.world,
    characters,
    affixes,
    bank,
    monsterCatalog,
  });
  fails('PlayerWarp(p,555,1,1)', f, /map.*context/i);
  f.c.session.ordinaryDoors = [{key: '119:2:3', until: 100000}];
  f.c.session.groundLoot = [{x: 3, y: 3, objectId: 7, value: 1}];
  const hpBefore = f.c.session.state.hp,
    invBefore = structuredClone(f.c.session.inventory);
  assert.equal(run('PlayerWarp(p,1,2,3)', f).value, 0);
  assert.equal(f.c.session.state.mapId, 1);
  assert.equal(f.c.session.state.x, 2);
  assert.equal(f.c.session.state.y, 3);
  assert.equal(f.c.session.combat, undefined);
  assert.equal(f.c.session.ordinaryDoors, undefined);
  assert.equal(f.c.session.groundLoot, undefined);
  assert.equal(f.c.session.state.hp, hpBefore);
  assert.deepEqual(f.c.session.inventory, invBefore);
});
// NEXT_FIVE_TEST
