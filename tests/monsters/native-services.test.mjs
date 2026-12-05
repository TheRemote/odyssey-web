import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MonsterSimulation} from '../../game/monsters/simulation.mjs';
import {MonsterScripts} from '../../game/monsters/scripts.mjs';
import {MonsterServices} from '../../game/monsters/services.mjs';
import {ScriptRuntime} from '../../game/scripting/runtime.mjs';
import {scriptRuntime} from '../../game/scripting/library.mjs';
import {SourceCharacters as Characters} from '../../game/players/characters.mjs';
import {Affixes} from '../../game/items/affixes.mjs';
import {GroundItems} from '../../game/items/ground-rules.mjs';
import {SharedGroundItems} from '../../game/items/ground.mjs';
import {SharedDoors} from '../../game/world/doors.mjs';
const load = p => JSON.parse(readFileSync(new URL('../../' + p, import.meta.url)));
const catalog = load('data/game/catalog.json'),
  monsters = load('data/game/monsters.json'),
  config = load('data/game/character-config.json');
function fixture(rng = () => 0.99) {
  const affixes = new Affixes(load('data/game/extended-catalog.json')),
    characters = new Characters(config, catalog, affixes),
    objects = new GroundItems(catalog, {rng, affixes}),
    ground = new SharedGroundItems(catalog, {rng, affixes});
  const maps = new Map(
    [1, 8, 30, 119, 226, 355, 677, 2117].map(id => [
      id,
      load(`data/source/game/maps/map_${String(id).padStart(4, '0')}.json`),
    ]),
  );
  const simulation = new MonsterSimulation(monsters, {rng, characters, sharedGround: ground}),
    services = new MonsterServices({simulation, characters, ground: objects, sharedGround: ground, maps}),
    scripts = new MonsterScripts(scriptRuntime.registry, {rng, simulation, maps, services});
  const session = {
    character: {classId: 1, experience: 0},
    inventory: {capacity: 20, level: 1, items: []},
    state: {mapId: 119, x: 4, y: 4, direction: 3},
    gender: 0,
    sprite: 1,
    status: 0,
    guild: 0,
    access: 0,
  };
  characters.apply(session, {initialize: true});
  const state = simulation.create(maps.get(119)),
    actor = simulation.spawn(maps.get(119), state, 20, 2, 5, 4);
  const context = {
    playerId: 1,
    mapId: 119,
    session,
    players: {1: session},
    monsterMaps: {119: state},
    sharedGroundMaps: {},
    parameters: [1, 20, 255, 0, 0, 0],
    now: 1000,
    runtimeTimers: Array(20).fill(null),
  };
  // As SourceCombat.syncGround: the script's view of the map ground becomes the shared ground.
  const sync = () => {
    ground.maps = new Map(Object.entries(context.sharedGroundMaps).map(([id, v]) => [Number(id), v]));
  };
  const share = () => {
    context.sharedGroundMaps = Object.fromEntries(ground.maps);
  };
  const run = source =>
    new ScriptRuntime(
      {
        rows: [...scripts.runtime.rows.values(), {name: 'NATIVE_CONTRACT', source}],
        natives: [...scripts.runtime.natives.values()],
        constants: Object.fromEntries(scripts.runtime.constants),
      },
      scripts.runtime.registry,
    ).execute('NATIVE_CONTRACT', context);
  return {
    rng,
    characters,
    ground,
    maps,
    simulation,
    services,
    scripts,
    session,
    state,
    actor,
    context,
    run: source => {
      share();
      const r = run(source);
      sync();
      return r;
    },
  };
}
test('native magic adds source concentration without melee wear/miss and returns True even without a kill', () => {
  const f = fixture(),
    hp = f.actor.hp,
    def = monsters.monsters.find(m => m.id === 2);
  f.context.parameters[2] = 5;
  const r = f.run(
    'Function Main(p As Long,n As Long,d As Long) As Long\nMain=MagicAttackMonster(p,n,d)\nEnd Function',
  );
  assert.equal(r.value, -1);
  assert.equal(
    f.actor.hp,
    hp - Math.max(0, Math.min(255, 5 + config.world.StatConcentration - def.magicDefense)),
  );
  assert.equal(f.actor.target, 1);
  assert.equal(f.session.character.experience, 0);
});
test('source warp retains old-map actors, clears departing player targets, and joins destination without inventing new enemies', () => {
  const f = fixture();
  f.simulation.join(f.maps.get(119), f.state, 1, 1000);
  f.actor.target = 1;
  f.run('Sub Main(p As Long)\nPlayerWarp(p,30,5,5)\nEnd Sub');
  assert.deepEqual([f.session.state.mapId, f.session.state.x, f.session.state.y], [30, 5, 5]);
  assert.equal(f.actor.target, 0);
  assert.equal(f.state.monsters.length, 1);
  assert.deepEqual(f.state.occupants, []);
  assert.equal(f.state.resetAt, 1000);
  assert.deepEqual(f.context.monsterMaps[30].occupants, [1]);
  assert.equal(f.context.mapId, 30);
});
test('ResetMap addresses declared empty source slots without manufacturing a decoded map row', () => {
  const f = fixture();
  assert.equal(f.maps.has(1489), false);
  const r = f.run('Sub Main()\nResetMap(1489)\nEnd Sub');
  assert.equal(r.value, 0);
  assert.equal(f.maps.has(1489), false);
  assert.equal(f.context.monsterMaps[1489].monsters.length, 0);
  assert.equal(f.context.monsterMaps[1489].resetAt, 0);
  assert.equal(f.services.mapSlots.get(1489).sourceRecordPresent, false);
  assert.equal(f.services.mapSlots.get(0), undefined);
  assert.equal(f.services.mapSlots.get(3001), undefined);
});
test('corrected MONSTERDIE254 uses the strict four-argument ABI and records both source hashes', () => {
  const f = fixture(),
    r = f.scripts.execute('MONSTERDIE254', f.context);
  assert.equal(f.state.monsters.filter(m => m.monsterId === 254).length, 2);
  const source = r.provenance.find(s => s.name.toUpperCase() === 'MONSTERDIE254');
  assert.equal(source.executionMode, 'compatibility-corrected');
  assert.notEqual(source.executedSourceSha256, source.sourceSha256);
  assert.equal(source.corrections.length, 2);
  assert.equal(f.scripts.runtime.natives.get('SPAWNMONSTER').params.length, 4);
});
test('source ResetMap clears actors, dropped loot and doors on that map only, keeping protected (TimeStamp 1) objects', () => {
  const f = fixture(),
    money = catalog.objects.find(o => o.type === 6),
    doors = new SharedDoors({now: () => 1000});
  f.services.resetDoors = area => doors.maps.delete(area.mapId);
  assert.equal(f.ground.drop(f.maps.get(119), {objectId: money.id, value: 1, x: 0, y: 0}).ok, true);
  assert.equal(f.ground.drop(f.maps.get(30), {objectId: money.id, value: 1, x: 0, y: 0}).ok, true);
  assert.equal(f.ground.place(f.maps.get(119), {objectId: money.id, value: 3}, 2, 2), true);
  doors.openOrdinaryDoor(119, 1, 1, 1000);
  doors.openOrdinaryDoor(30, 1, 1, 1000);
  f.state.spawnTimers[0] = 777;
  f.run('Sub Main()\nResetMap(119)\nEnd Sub');
  assert.equal(f.state.monsters.length, 0);
  assert.equal(f.state.spawnTimers[0], 777);
  assert.deepEqual(
    f.ground.maps.get(119).items.map(i => [i.x, i.y, i.value]),
    [[2, 2, 3]],
    'only the protected object stays',
  );
  assert.equal(f.ground.maps.get(30).items.length, 1, 'other maps are untouched');
  assert.deepEqual(doors.listOpen(119), []);
  assert.equal(doors.listOpen(30).length, 1);
});
test('map reset keeps protected loot in its slot and gives static map objects the free slots without overlap', () => {
  const f = fixture(),
    m = f.maps.get(2117),
    money = catalog.objects.find(o => o.type === 6);
  assert.ok(m.tiles.some(t => t.att === 7));
  assert.equal(f.ground.place(m, {objectId: money.id, value: 1}, 0, 0), true);
  const slot = f.ground.maps.get(2117).items[0].slot;
  f.run('Sub Main()\nResetMap(2117)\nEnd Sub');
  const items = f.ground.list(m);
  assert.equal(new Set(items.map(i => i.slot)).size, items.length);
  assert.equal(items.find(i => !i.mapGround && i.objectId === money.id).slot, slot);
  assert.ok(
    items.some(i => i.mapGround),
    'static objects respawn',
  );
});
test('SpawnObject uses real source normalization, remote map allocation and its original minus-one return', () => {
  const f = fixture(),
    object = catalog.objects.find(o => o.type === 7);
  f.context.parameters = [object.id, 0, 0, 0, 0, 0];
  const r = f.run('Function Main(o As Long) As Long\nMain=SpawnObject(2117,o,999,4,4)\nEnd Function');
  assert.equal(r.value, -1);
  const item = f.ground.maps.get(2117).items[0];
  assert.deepEqual([item.mapId, item.objectId, item.value, item.x, item.y], [2117, object.id, 0, 4, 4]);
  assert.ok(item.expiresAt > 1000 && item.expiresAt < 1000000);
});
test('script reset/spawn preserves actor slot aliases instead of overwriting a removed slot with another array position', () => {
  const f = fixture(),
    old = f.actor;
  f.run('Sub Main()\nResetMap(119)\nSpawnMonster(119,1,5,5)\nEnd Sub');
  assert.equal(f.state.monsters.length, 1);
  assert.equal(f.state.monsters[0].index, 0);
  assert.equal(f.state.monsters[0].monsterId, 1);
  assert.equal(old.index, 20);
  assert.equal(old.monsterId, 0);
  assert.notEqual(f.state.monsters[0], old);
});
test('visual natives emit actual transactional effect packets, including the client monster-frame decoding quirk', () => {
  const f = fixture();
  f.run(
    'Sub Main()\nCreateTileEffect(119,-3,40,1,50,7,1,0)\nCreateCharacterEffect(119,1,2,60,7,0,0)\nCreateMonsterEffect(119,1,20,3,50,7,0)\nEnd Sub',
  );
  const effects = f.context.visualEffects;
  assert.equal(effects.length, 3);
  assert.deepEqual(
    [
      effects[0].kind,
      effects[0].x,
      effects[0].y,
      effects[0].sprite,
      effects[0].speed,
      effects[0].totalFrames,
      effects[0].loopCount,
    ],
    ['tile', 0, 11, 1, 50, 7, 1],
  );
  assert.equal(effects[1].kind, 'character');
  assert.equal(effects[1].player, 1);
  assert.equal(effects[2].kind, 'monster');
  assert.equal(effects[2].index, 20);
  assert.equal(effects[2].totalFrames, 50);
  assert.equal(new Set(effects.map(e => e.id)).size, 3);
});
test('guild bank natives mutate supplied authoritative records and preserve unused source slots as zero', () => {
  const f = fixture();
  f.context.guilds = {5: {name: 'fixture', bank: 7, sprite: 0, hall: 0}};
  const r = f.run(
    'Function Main() As Long\nSetGuildBank(5,27)\nMain=GetGuildBank(5)+GetGuildBank(6)\nEnd Function',
  );
  assert.equal(r.value, 27);
  assert.equal(f.context.guilds[5].bank, 27);
  assert.equal(f.context.guilds[6], undefined);
});
test('SetPlayerHP preserves the source one-to255 clamp without inventing death or a max-HP clamp', () => {
  const f = fixture();
  f.context.parameters[2] = 255;
  f.run('Sub Main(p As Long,n As Long,h As Long)\nSetPlayerHP(p,h)\nEnd Sub');
  assert.equal(f.session.state.hp, 255);
  assert.ok(f.session.state.maxHp < 255);
  assert.equal(f.session.death, undefined);
  f.run('Sub Main(p As Long)\nSetPlayerHP(p,0)\nEnd Sub');
  assert.equal(f.session.state.hp, 1);
});
test('native monster lethal hit executes unchanged PLAYERDIE protection and records source death time', () => {
  const f = fixture(),
    food = catalog.objects.find(o => o.type === 5);
  f.session.state.hp = 1;
  f.session.inventory.items.push({
    slot: 5,
    objectId: food.id,
    quantity: 1,
    value: 0,
    durability: null,
    equipped: false,
  });
  const r = f.run('Sub Main()\nMonsterAttackPlayer(119,20,1,255)\nEnd Sub');
  assert.ok(r.scripts.some(n => n.toUpperCase() === 'PLAYERDIE'));
  assert.equal(f.session.state.hp, 0);
  assert.equal(f.session.death.respawnAt, 7000);
  assert.equal(f.session.inventory.items.length, 1);
  assert.equal(f.session.character.experience, 0);
  assert.equal(
    f.scripts.runtime.registry.get('GETPLAYERHP')([1], f.context),
    1,
    'dead source HP is preserved independently of public HP0',
  );
});
test('unprotected monster death runs original drop hooks and drops the actual selected bag item on the shared ground without rerolling', () => {
  const f = fixture(() => 0.1),
    food = catalog.objects.find(o => o.type === 5 && !(o.flags & 4));
  f.session.inventory.level = 21;
  f.characters.apply(f.session, {initialize: true});
  f.session.state.hp = 1;
  f.session.inventory.items = [
    {slot: 5, objectId: food.id, quantity: 1, value: 0, durability: null, equipped: false},
  ];
  f.session.status = 1;
  f.run('Sub Main()\nMonsterAttackPlayer(119,20,1,255)\nEnd Sub');
  assert.equal(f.session.state.hp, 0);
  assert.equal(f.session.inventory.items.length, 0);
  assert.equal(f.session.status, 0);
  const dropped = f.ground.maps.get(119).items;
  assert.equal(dropped.length, 1);
  assert.equal(dropped[0].objectId, food.id);
  assert.equal(dropped[0].expiresAt, Number.MAX_SAFE_INTEGER);
});
test('source resurrection waits strictly past death time, uses actual starts, then runs unchanged resurrection/warp hooks', () => {
  const f = fixture();
  f.session.state.hp = 1;
  f.simulation.join(f.maps.get(119), f.state, 1, 1000);
  f.run('Sub Main()\nMonsterAttackPlayer(119,20,1,255)\nEnd Sub');
  const caps = {
    playerAt: (c, p) => c.players[p],
    draw: f.rng,
    invoke: (name, args) => {
      args.forEach((v, i) => (f.context.parameters[i] = v));
      return f.scripts.execute(name, f.context).value;
    },
    part: p =>
      f.services.part(f.context, p, {
        stateAt: id => ({
          map: f.maps.get(id),
          state: (f.context.monsterMaps[id] ??= f.simulation.create(f.maps.get(id))),
        }),
        playerAt: (_c, p) => f.context.players[p],
        invoke: (name, args) => {
          args.forEach((v, i) => (f.context.parameters[i] = v));
          return f.scripts.execute(name, f.context).value;
        },
      }),
    join: p =>
      f.services.join(f.context, p, {
        stateAt: id => ({
          map: f.maps.get(id),
          state: (f.context.monsterMaps[id] ??= f.simulation.create(f.maps.get(id))),
        }),
        playerAt: (_c, p) => f.context.players[p],
        invoke: (name, args) => {
          args.forEach((v, i) => (f.context.parameters[i] = v));
          return f.scripts.execute(name, f.context).value;
        },
        draw: f.rng,
      }),
  };
  f.context.now = 7000;
  assert.equal(f.services.life.advance(f.context, 1, caps), null);
  f.context.now = 7001;
  assert.equal(f.services.life.advance(f.context, 1, caps).event, 'resurrect');
  assert.equal(f.session.death, undefined);
  assert.deepEqual([f.session.state.mapId, f.session.state.x, f.session.state.y], [677, 2, 2]);
  assert.equal(f.session.state.hp, f.session.state.maxHp);
  assert.equal(f.session.state.mana, f.session.state.maxMana);
});
test('AttackPlayer preserves guild/friendly/range predicates and damages the real supplied target rather than a monster', () => {
  const f = fixture();
  f.context.players[2] = structuredClone(f.session);
  Object.assign(f.context.players[2].state, {x: 5, y: 4, hp: 20});
  let r = f.run('Function Main() As Long\nMain=AttackPlayer(1,2,5)\nEnd Function');
  assert.equal(r.value, -1);
  assert.equal(
    f.context.players[2].state.hp,
    20,
    'ordinary nonguild player is protected by the original predicate',
  );
  f.session.guild = 5;
  f.context.players[2].guild = 6;
  f.context.guilds = {
    5: {name: 'a', bank: 0, sprite: 0, hall: 0},
    6: {name: 'b', bank: 0, sprite: 0, hall: 0},
  };
  r = f.run('Function Main() As Long\nMain=AttackPlayer(1,2,5)\nEnd Function');
  assert.equal(r.value, -1);
  assert.equal(f.context.players[2].state.hp, 15);
  assert.equal(f.actor.hp, monsters.monsters.find(m => m.id === 2).hp);
});
test('native AttackMonster executes the real lethal pipeline for slot20 and returns original True', () => {
  const f = fixture();
  f.actor.hp = 1;
  const receipt = f.run(
    'Function Main(p As Long, n As Long, damage As Long) As Long\nMain = AttackMonster(p,n,damage)\nEnd Function',
  );
  assert.equal(receipt.value, -1);
  assert.equal(f.state.monsters.length, 0);
  assert.equal(f.state.remnants[20].hp, 1);
  assert.equal(f.session.character.experience, monsters.monsters.find(m => m.id === 2).experience);
});
test('on an arena (map flag bit 7) a lethal hit kills without PLAYERDIE and drops nothing (modServer.bas 1077)', () => {
  const f = fixture(),
    map = f.maps.get(119);
  map.flags = (map.flags ?? 0) | 128;
  const sword = catalog.objects.find(o => o.type === 1);
  f.session.state.hp = 1;
  f.session.inventory.items.push({
    slot: 5,
    objectId: sword.id,
    quantity: 1,
    value: 100,
    durability: 100,
    equipped: false,
  });
  const r = f.run('Sub Main()\nMonsterAttackPlayer(119,20,1,255)\nEnd Sub');
  assert.ok(!r.scripts.some(n => n.toUpperCase() === 'PLAYERDIE'), 'PLAYERDIE does not run on an arena');
  assert.equal(f.session.state.hp, 0);
  assert.ok(f.session.death, 'still dead');
  assert.ok(
    f.session.inventory.items.some(i => i.objectId === sword.id),
    'nothing dropped',
  );
});
