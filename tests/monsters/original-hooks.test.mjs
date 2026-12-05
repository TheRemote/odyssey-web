import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MonsterSimulation} from '../../game/monsters/simulation.mjs';
import {MonsterScripts} from '../../game/monsters/scripts.mjs';
import {scriptRuntime} from '../../game/scripting/library.mjs';
import {SourceCharacters as Characters} from '../../game/players/characters.mjs';
import {Affixes} from '../../game/items/affixes.mjs';
import {SharedGroundItems} from '../../game/items/ground.mjs';
const load = p => JSON.parse(readFileSync(new URL('../../' + p, import.meta.url)));
const monsters = load('data/game/monsters.json'),
  catalog = load('data/game/catalog.json'),
  config = load('data/game/character-config.json'),
  map = load('data/source/game/maps/map_0030.json');
test('monster script capability fills all 21 original slots instead of the old ten-slot limit', () => {
  const rng = () => 0.5,
    simulation = new MonsterSimulation(monsters, {rng}),
    state = simulation.create(map),
    maps = new Map([[map.id, map]]);
  const scripts = new MonsterScripts(scriptRuntime.registry, {rng, simulation, maps}),
    c = {monsterMaps: {[map.id]: state}};
  const spawn = scripts.runtime.registry.get('SPAWNMONSTER');
  for (let i = 0; i <= 20; i++) assert.equal(spawn([map.id, 1, 5, 5], c), 1);
  assert.deepEqual(
    state.monsters.map(m => m.index),
    Array.from({length: 21}, (_, i) => i),
  );
  assert.equal(spawn([map.id, 1, 5, 5], c), 0);
  assert.equal(state.monsters[20].target, 0);
  assert.equal(state.monsters[20].targetIsMonster, false);
});
test('original actor getters and target setters address slot20 and preserve empty-slot remnants', () => {
  const rng = () => 0.5,
    simulation = new MonsterSimulation(monsters, {rng}),
    state = simulation.create(map),
    scripts = new MonsterScripts(scriptRuntime.registry, {rng, simulation, maps: new Map([[map.id, map]])}),
    c = {monsterMaps: {[map.id]: state}};
  const get = (name, args) => scripts.runtime.registry.get(name)(args, c);
  assert.equal(get('GETMONSTERHP', [30, 20]), 0);
  const actor = simulation.spawn(map, state, 20, 2, 7, 8);
  assert.equal(get('GETMONSTERX', [30, 20]), 7);
  assert.equal(get('GETMONSTERY', [30, 20]), 8);
  assert.equal(get('GETMONSTERHP', [30, 20]), actor.hp);
  get('SETMONSTERTARGET', [30, 20, 3]);
  assert.equal(actor.target, 3);
  assert.equal(actor.targetIsMonster, false);
  get('SETMONSTERHP', [30, 20, 2]);
  assert.equal(actor.hp, 2);
  assert.equal(get('DESPAWNMONSTER', [30, 20]), 1);
  assert.equal(get('GETMONSTERTYPE', [30, 20]), 0);
  assert.equal(get('GETMONSTERHP', [30, 20]), 2);
  assert.equal(get('GETMONSTERX', [30, 20]), 7);
});
test('unchanged party XP helper operates on real same-world player records rather than assuming all other indices absent', () => {
  const characters = new Characters(config, catalog),
    make = user => {
      const s = {
        character: {classId: 1, experience: 0},
        inventory: {capacity: 20, level: 1, items: []},
        flags: {201: 7},
        user,
        state: {mapId: 30, x: 4, y: 4, direction: 3},
      };
      characters.apply(s, {initialize: true});
      return s;
    };
  const session = make('fixture-one'),
    other = make('fixture-two'),
    scripts = new MonsterScripts(scriptRuntime.registry, {rng: () => 0.99});
  const context = {
    playerId: 1,
    mapId: 30,
    session,
    players: {1: session, 2: other},
    parameters: [1, 0, 0, 0, 0, 0],
    now: 1000,
  };
  const receipt = scripts.execute('MONSTERDIE1', context);
  assert.equal(other.character.experience, 75);
  assert.ok(receipt.trace.some(t => t.name.toUpperCase() === 'GIVEPLAYEREXP' && t.args[0] === 2));
});
test('unchanged death timer dispatches the original watcher respawn at its inclusive deadline', () => {
  const rng = () => 0,
    simulation = new MonsterSimulation(monsters, {rng}),
    remote = load('data/source/game/maps/map_2117.json');
  const scripts = new MonsterScripts(scriptRuntime.registry, {
    rng,
    simulation,
    maps: new Map([
      [map.id, map],
      [remote.id, remote],
    ]),
  });
  const session = {state: {mapId: 30, x: 4, y: 4, direction: 3}},
    context = {
      playerId: 1,
      mapId: 30,
      session,
      parameters: [1, 9, 8, 7, 6, 5],
      now: 1000,
      runtimeTimers: Array(20).fill(null),
      monsterMaps: {},
    };
  const scheduled = scripts.execute('MONSTERDIE406', context);
  assert.deepEqual(
    scheduled.provenance.map(s => s.name.toUpperCase()),
    ['MONSTERDIE406'],
  );
  assert.deepEqual(context.runtimeTimers[0], {due: 21000, name: 'fortwatcher2', player: 1});
  context.now = 20999;
  assert.deepEqual(scripts.runDueTimers(context), []);
  assert.equal(context.monsterMaps[2117], undefined);
  context.now = 21000;
  const results = scripts.runDueTimers(context);
  assert.equal(results.length, 1);
  assert.deepEqual(
    results[0].provenance.map(s => s.name.toUpperCase()),
    ['FORTWATCHER2'],
  );
  assert.equal(context.monsterMaps[2117].monsters.length, 1);
  assert.equal(context.monsterMaps[2117].monsters[0].monsterId, 406);
  assert.equal(context.runtimeTimers[0], null);
  assert.deepEqual(context.parameters, [1, 9, 8, 7, 6, 5]);
  assert.deepEqual(scripts.runDueTimers(context), [], 'a consumed source timer cannot respawn twice');
});
test('original timer overflow is a silent discarded schedule, not a script failure', () => {
  const scripts = new MonsterScripts(scriptRuntime.registry),
    timers = Array.from({length: 20}, (_, i) => ({due: 50000 + i, name: 'fortwatcher2', player: 1}));
  const context = {
    playerId: 1,
    mapId: 30,
    session: {state: {mapId: 30}},
    parameters: [1, 0, 0, 0, 0, 0],
    now: 1000,
    runtimeTimers: structuredClone(timers),
  };
  const receipt = scripts.execute('MONSTERDIE406', context);
  assert.equal(receipt.value, 0);
  assert.deepEqual(context.runtimeTimers, timers);
});
test('timer dispatch includes other registered players and leaves owner timers separate', () => {
  const rng = () => 0,
    simulation = new MonsterSimulation(monsters, {rng}),
    remote = load('data/source/game/maps/map_2117.json'),
    scripts = new MonsterScripts(scriptRuntime.registry, {rng, simulation, maps: new Map([[2117, remote]])});
  const session = {state: {mapId: 30}},
    other = {state: {mapId: 30}},
    context = {
      playerId: 1,
      mapId: 30,
      session,
      players: {1: session, 2: other},
      parameters: [2, 0, 0, 0, 0, 0],
      now: 1000,
      runtimeTimers: Array(20).fill(null),
      monsterMaps: {},
    };
  scripts.execute('MONSTERDIE406', context);
  assert.ok(context.runtimeTimers.every(t => t === null));
  assert.equal(context.playerTimers[2][0].player, 2);
  context.now = 21000;
  const results = scripts.runDueTimers(context);
  assert.equal(results.length, 1);
  assert.equal(context.parameters[0], 2);
  assert.equal(context.monsterMaps[2117].monsters[0].monsterId, 406);
  assert.equal(context.playerTimers[2][0], null);
});
test('the timer frame shares one execution budget and rolls back every callback on exhaustion', () => {
  const rng = () => 0,
    simulation = new MonsterSimulation(monsters, {rng}),
    remote = load('data/source/game/maps/map_2117.json'),
    state = simulation.create(remote);
  const scripts = new MonsterScripts(scriptRuntime.registry, {
      rng,
      simulation,
      maps: new Map([[2117, remote]]),
    }),
    session = {state: {mapId: 30}};
  const context = {
    playerId: 1,
    mapId: 30,
    session,
    parameters: [1, 0, 0, 0, 0, 0],
    now: 21000,
    runtimeTimers: [
      {due: 21000, name: 'fortwatcher2', player: 1},
      {due: 21000, name: 'fortwatcher2', player: 1},
      ...Array(18).fill(null),
    ],
    monsterMaps: {2117: state},
  };
  const before = structuredClone(context),
    actorAlias = state.monsters,
    timerAlias = context.runtimeTimers;
  assert.throws(() => scripts.runDueTimers(context, {instructions: 30}), /Instruction budget exceeded/);
  assert.deepEqual(context, before);
  assert.equal(actorAlias.length, 0);
  assert.deepEqual(timerAlias, before.runtimeTimers);
  const retried = scripts.runDueTimers(context, {instructions: 44});
  assert.equal(retried.length, 2);
  assert.equal(state.monsters.length, 2);
  assert.deepEqual(
    state.monsters.map(m => m.index),
    [0, 1],
  );
});
test('the sixteenth pending timer warns actual same-world staff, not normal players', () => {
  const scripts = new MonsterScripts(scriptRuntime.registry),
    session = {name: 'fixture', access: 0, state: {mapId: 30}},
    admin = {access: 1, state: {mapId: 1}},
    other = {access: 0, state: {mapId: 30}};
  const context = {
    playerId: 1,
    mapId: 30,
    session,
    players: {1: session, 2: admin, 3: other},
    parameters: [1, 0, 0, 0, 0, 0],
    now: 1000,
    runtimeTimers: [
      ...Array.from({length: 15}, () => ({due: 50000, name: 'fortwatcher2', player: 1})),
      ...Array(5).fill(null),
    ],
  };
  const receipt = scripts.execute('MONSTERDIE406', context);
  assert.equal(receipt.messages.length, 1);
  assert.equal(receipt.messages[0].player, 2);
  assert.equal(receipt.messages[0].color, 7);
  assert.match(receipt.messages[0].text, /16 timers running/);
});
test('original monster announcements deliver to actual world/map recipients without treating remote maps as unsupported', () => {
  const scripts = new MonsterScripts(scriptRuntime.registry),
    session = {state: {mapId: 30}},
    remote = {state: {mapId: 1572, x: 5, y: 17}} /* old map 1572 is the block at (0,12) of world map 1572 */,
    third = {state: {mapId: 1}};
  const context = {
    playerId: 1,
    mapId: 30,
    session,
    players: {1: session, 2: remote, 3: third},
    parameters: [1, 0, 0, 0, 0, 0],
    now: 1000,
    runtimeTimers: Array(20).fill(null),
  };
  const receipt = scripts.execute('MONSTERDIE220', context);
  assert.deepEqual(
    receipt.messages.map(m => m.player),
    [2, 1, 2, 3],
  );
  assert.deepEqual(context.runtimeTimers[0], {due: 8000, name: 'khargres', player: 1});
  context.now = 8000;
  const callbacks = scripts.runDueTimers(context);
  assert.deepEqual(
    callbacks[0].provenance.map(s => s.name.toUpperCase()),
    ['KHARGRES'],
  );
  assert.deepEqual(
    callbacks[0].messages.map(m => m.player),
    [2, 2],
  );
  assert.deepEqual(context.runtimeTimers[0], {due: 18000, name: 'khargres2', player: 1});
});
test('corrected spawn callers still reject missing world capabilities and preserve pending timer state', () => {
  const scripts = new MonsterScripts(scriptRuntime.registry),
    context = {
      playerId: 1,
      mapId: 30,
      session: {state: {mapId: 30, x: 5, y: 5}},
      parameters: [1, 0, 0, 0, 0, 0],
      now: 18000,
      runtimeTimers: [{due: 18000, name: 'khargres2', player: 1}, ...Array(19).fill(null)],
      monsterMaps: {},
    };
  const before = structuredClone(context);
  assert.throws(() => scripts.execute('MONSTERDIE254', context), /Monster map capability unavailable/);
  assert.deepEqual(context, before);
  assert.throws(() => scripts.runDueTimers(context), /Monster map capability unavailable/);
  assert.deepEqual(context, before);
});
test('unchanged delayed flag cleanup mutates its actual target player and preserves owner/unrelated flags', () => {
  const scripts = new MonsterScripts(scriptRuntime.registry),
    session = {flags: {109: 3}, state: {mapId: 30}},
    other = {flags: {109: 1, 7: 9}, state: {mapId: 30}};
  const context = {
    playerId: 1,
    mapId: 30,
    session,
    players: {1: session, 2: other},
    parameters: [1, 0, 0, 0, 0, 0],
    now: 2000,
    runtimeTimers: Array(20).fill(null),
    playerTimers: {2: [{due: 2000, name: 'pushtimer', player: 2}, ...Array(19).fill(null)]},
  };
  const alias = other.flags,
    receipts = scripts.runDueTimers(context);
  assert.deepEqual(
    receipts[0].provenance.map(s => s.name.toUpperCase()),
    ['PUSHTIMER'],
  );
  assert.deepEqual(other.flags, {7: 9});
  assert.deepEqual(alias, {7: 9});
  assert.deepEqual(session.flags, {109: 3});
  assert.equal(context.playerTimers[2][0], null);
});
test('explicit inactive flag records remain readable without becoming playing users', () => {
  const scripts = new MonsterScripts(scriptRuntime.registry),
    c = {playerId: 1, session: {state: {mapId: 30}}, inactivePlayers: {2: {flags: {109: 4, 8: 9}}}};
  const invoke = (name, args) => scripts.runtime.registry.get(name)(args, c);
  assert.equal(invoke('GETPLAYERFLAG', [2, 109]), 4);
  assert.equal(invoke('GETPLAYERMAP', [2]), 0);
  invoke('SETPLAYERFLAG', [2, 109, 0]);
  assert.equal(invoke('GETPLAYERFLAG', [2, 109]), 0);
  assert.deepEqual(c.inactivePlayers[2].flags, {8: 9});
});
test('monster hooks cannot silently fall back to experimental legacy native bodies', () => {
  const scripts = new MonsterScripts(scriptRuntime.registry),
    pending = [
      'GETGUILDBANK',
      'SETGUILDBANK',
      'ATTACKMONSTER',
      'MAGICATTACKMONSTER',
      'ATTACKPLAYER',
      'MONSTERATTACKPLAYER',
      'MONSTERMAGICATTACKPLAYER',
      'RESETMAP',
      'PLAYERWARP',
      'SETPLAYERHP',
      'CREATECHARACTEREFFECT',
      'CREATETILEEFFECT',
      'CREATEMONSTEREFFECT',
    ];
  for (const name of pending) {
    const signature = scripts.runtime.natives.get(name);
    assert.ok(signature);
    const args = signature.params.map(p => (p.type === 'STRING' ? 'fixture' : 1));
    assert.throws(
      () =>
        scripts.runtime.registry.get(name)(
          args,
          {playerId: 1, session: {state: {mapId: 30, hp: 20}}},
          {messages: [], floatTexts: []},
        ),
      /Monster native context unavailable/,
      name,
    );
  }
});
test('script random choices and spawn facing share the same authoritative RNG stream', () => {
  const simulation = new MonsterSimulation(monsters, {
      rng: () => {
        throw new Error('shared simulation RNG must not be mutated or used by script capability');
      },
    }),
    remote = load('data/source/game/maps/map_2117.json');
  const draws = [0, 0.75];
  let used = 0;
  const scripts = new MonsterScripts(scriptRuntime.registry, {
    rng: () => draws[used++],
    simulation,
    maps: new Map([[2117, remote]]),
  });
  const context = {
    playerId: 1,
    mapId: 30,
    session: {state: {mapId: 30}},
    parameters: [1, 0, 0, 0, 0, 0],
    monsterMaps: {},
  };
  scripts.execute('FORTWATCHER2', context);
  assert.equal(used, 2);
  assert.equal(context.monsterMaps[2117].monsters[0].direction, 3);
  assert.throws(() => simulation.rng(), /shared simulation RNG/);
});
test('real melee kill executes unchanged MONSTERDIE1 and RareDrop through the generic runtime', () => {
  const rng = () => 0.99,
    affixes = new Affixes(load('data/game/extended-catalog.json')),
    characters = new Characters(config, catalog, affixes),
    ground = new SharedGroundItems(catalog, {rng, affixes});
  const weapon = catalog.objects.find(
    o =>
      o.type === 1 &&
      o.data[1] > 0 &&
      o.levelRequired <= 1 &&
      !(o.classRestrictionMask & 1) &&
      !(o.flags & 2),
  );
  assert.ok(weapon);
  const session = {
    character: {classId: 1, experience: 0},
    inventory: {
      capacity: 20,
      level: 1,
      items: [{slot: 1, objectId: weapon.id, quantity: 1, value: 10, durability: 10, equipped: true}],
    },
    state: {mapId: 30, x: 4, y: 4, direction: 3},
  };
  characters.apply(session, {initialize: true});
  const scripts = new MonsterScripts(scriptRuntime.registry, {rng}),
    receipts = [];
  const sim = new MonsterSimulation(monsters, {
      rng,
      characters,
      sharedGround: ground,
      hook: (name, parameters, {state}) => {
        const context = {playerId: 1, mapId: 30, session, parameters: [0, 0, 0, 0, 0, 0], now: 1000};
        parameters.forEach((v, i) => (context.parameters[i] = v));
        const receipt = scripts.execute(name, context);
        receipts.push(receipt);
        return receipt.value;
      },
    }),
    state = sim.create(map),
    actor = sim.spawn(map, state, 20, 1, 5, 4);
  actor.hp = 1;
  const result = sim.playerMelee(map, state, {index: 1, session, nextAttack: 0}, 20, 1000);
  assert.equal(result.event, 'kill');
  const death = receipts.find(r => r.provenance.some(s => s.name.toUpperCase() === 'MONSTERDIE1'));
  assert.ok(death);
  assert.deepEqual(
    death.provenance.map(s => s.name.toUpperCase()),
    ['MONSTERDIE1', 'RAREDROP'],
  );
  assert.ok(death.provenance.every(s => /^[a-f0-9]{64}$/.test(s.sourceSha256)));
  assert.equal(state.monsters.length, 0);
});
