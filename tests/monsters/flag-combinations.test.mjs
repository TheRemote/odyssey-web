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
const monsters = load('data/game/monsters.json');
const catalog = load('data/game/catalog.json');
const config = load('data/game/character-config.json');
const extCatalog = load('data/game/extended-catalog.json');
const map119 = load('data/source/game/maps/map_0119.json');
const map2117 = load('data/source/game/maps/map_2117.json');

function makeSession(overrides = {}) {
  const s = {
    character: {classId: 1, experience: 0},
    inventory: {capacity: 20, level: 1, items: []},
    flags: {},
    state: {mapId: 119, x: 4, y: 4, direction: 3, hp: 51, maxHp: 51},
    ...overrides,
  };
  const characters = new Characters(config, catalog, new Affixes(extCatalog));
  characters.apply(s, {initialize: true});
  return s;
}

// ============================================================================
// FLAG COMBINATION BEHAVIORAL TESTS (via playerMoved for non-supersight aggro)
// ============================================================================

test('guard flag (bit 0=1): monster acquires only criminal players on move (modMovement.bas:80-82)', () => {
  const rng = () => 0.5;
  const simulation = new MonsterSimulation(monsters, {rng});
  const state = simulation.create(map119);
  const criminalWolf = {...monsters.monsters.find(m => m.id === 2), flags: 1};
  const sim = Object.assign(Object.create(simulation), {
    definitions: new Map([[2, criminalWolf]]),
    rng,
    hook: () => 0,
  });
  const innocent = makeSession({state: {...makeSession().state, x: 6, y: 4}});
  const session = makeSession({status: 1, state: {...makeSession().state, x: 6, y: 4}});
  const actor = sim.spawn(map119, state, 0, 2, 5, 4);
  assert.equal(sim.playerMoved(map119, state, {index: 2, session: innocent}), false);
  assert.equal(actor.target, 0);
  const acquired = sim.playerMoved(map119, state, {index: 1, session});
  assert.ok(acquired);
  assert.equal(actor.target, 1);
  assert.equal(actor.targetIsMonster, false);
});

test('supersight flag (bit 1=2): movement never triggers acquisition; step() scans instead', () => {
  const rng = () => 0.5;
  const simulation = new MonsterSimulation(monsters, {rng});
  const state = simulation.create(map119);
  const friendlyWolf = {...monsters.monsters.find(m => m.id === 2), flags: 2};
  const sim = Object.assign(Object.create(simulation), {
    definitions: new Map([[2, friendlyWolf]]),
    rng,
  });
  const session = makeSession({state: {...makeSession().state, status: 0, x: 6, y: 4}, flags: {guild: 1}});
  const actor = sim.spawn(map119, state, 0, 2, 5, 4);
  const acquired = sim.playerMoved(map119, state, {index: 1, session});
  assert.equal(acquired, false);
  assert.equal(actor.target, 0);
});

test('MvM see flag (bit 6=64): moving monster triggers hunter acquisition', () => {
  const rng = () => 0.5;
  const simulation = new MonsterSimulation(monsters, {rng});
  const state = simulation.create(map119);
  const hunterDef = {...monsters.monsters.find(m => m.id === 2), flags: 64};
  const movingDef = {...monsters.monsters.find(m => m.id === 2), flags: 0};
  const sim = Object.assign(Object.create(simulation), {
    definitions: new Map([
      [2, hunterDef],
      [3, movingDef],
    ]),
    rng,
    hook: () => 0,
  });
  const actors = [{index: 1, session: makeSession(), playing: true}];
  const hunter = sim.spawn(map119, state, 0, 2, 5, 4);
  const moving = sim.spawn(map119, state, 1, 3, 7, 4);
  moving.target = 1;
  moving.targetIsMonster = false;
  sim.noticeMonster(map119, state, moving);
  assert.equal(hunter.target, 1);
  assert.equal(hunter.targetIsMonster, true);
});

test('supersight flag (bit 1=2): monster acquires closest player via step() (modMonsters.bas MonsterHasNoTarget)', () => {
  const rng = () => 0.5;
  const simulation = new MonsterSimulation(monsters, {rng});
  const state = simulation.create(map119);
  const superWolf = {...monsters.monsters.find(m => m.id === 2), flags: 2};
  const sim = Object.assign(Object.create(simulation), {
    definitions: new Map([[2, superWolf]]),
    rng,
    hook: () => 0,
  });
  const session = makeSession({state: {...makeSession().state, x: 6, y: 4}});
  const actors = [{index: 1, session, playing: true}];
  const actor = sim.spawn(map119, state, 0, 2, 5, 4);
  sim.step(map119, state, actors, 1000);
  assert.equal(actor.target, 1);
  assert.equal(actor.targetIsMonster, false);
});

test('runner/elite XP flag (bit 4=16): grants XP for levels < MaxLevel', () => {
  const rng = () => 0.99;
  const affixes = new Affixes(extCatalog);
  const characters = new Characters(config, catalog, affixes);
  const ground = new SharedGroundItems(catalog, {rng, affixes});
  const simulation = new MonsterSimulation(monsters, {rng, characters, sharedGround: ground});
  const state = simulation.create(map119);
  const runnerTroll = {...monsters.monsters.find(m => m.id === 1), flags: 16};
  const sim = Object.assign(Object.create(simulation), {
    definitions: new Map([[1, runnerTroll]]),
    rng,
    characters,
    ground,
    hook: () => 0,
  });
  // Equip a basic weapon (Rusty Dagger, id=1) for combat
  const session = makeSession({
    inventory: {
      level: 1,
      items: [
        {
          objectId: 1,
          equipped: true,
          value: 10,
          durability: 10,
          quantity: 1,
        },
      ],
    },
  });
  const actors = [{index: 1, session, nextAttack: 0}];
  const actor = sim.spawn(map119, state, 0, 1, 5, 4);
  actor.hp = 1;
  const result = sim.playerMelee(map119, state, actors[0], 0, 1000);
  assert.equal(result.event, 'kill');
  assert.ok(session.character.experience > 0);
});

test('monster with combined flags: friendly+fast_move+fast_attack (flag 44) never acquires', () => {
  const rng = () => 0.5;
  const affixes = new Affixes(extCatalog);
  const characters = new Characters(config, catalog, affixes);
  const ground = new SharedGroundItems(catalog, {rng, affixes});
  const simulation = new MonsterSimulation(monsters, {rng, characters, sharedGround: ground});
  const state = simulation.create(map119);
  const comboDef = {...monsters.monsters.find(m => m.id === 2), flags: 44}; // 8+4+32
  const sim = Object.assign(Object.create(simulation), {
    definitions: new Map([[2, comboDef]]),
    rng,
    characters,
    ground,
    hook: () => 0,
  });
  const session = makeSession({status: 1, state: {...makeSession().state, x: 6, y: 4}});
  const actor = sim.spawn(map119, state, 0, 2, 5, 4);
  sim.playerMoved(map119, state, {index: 1, session});
  sim.step(map119, state, [{index: 1, session, playing: true}], 1000);
  assert.equal(actor.target, 0);
  assert.equal(actor.moveTimer, 1240); // fast move = 240ms
});

test('monster with guard+supersight+friendly (flag 11): friendly bit suppresses all acquisition', () => {
  const rng = () => 0.5;
  const simulation = new MonsterSimulation(monsters, {rng});
  const state = simulation.create(map119);
  const comboDef = {...monsters.monsters.find(m => m.id === 2), flags: 11}; // 1+2+8
  const sim = Object.assign(Object.create(simulation), {
    definitions: new Map([[2, comboDef]]),
    rng,
    hook: () => 0,
  });
  const session = makeSession({status: 1, state: {...makeSession().state, x: 6, y: 4}});
  const actor = sim.spawn(map119, state, 0, 2, 5, 4);
  sim.playerMoved(map119, state, {index: 1, session});
  sim.step(map119, state, [{index: 1, session, playing: true}], 1000);
  assert.equal(actor.target, 0);
});

test('MvM attack hook (MVMATTACK): veto prevents damage', () => {
  const rng = () => 0.99;
  const simulation = new MonsterSimulation(monsters, {rng});
  const state = simulation.create(map119);
  let veto = false;
  const sim = Object.assign(Object.create(simulation), {
    definitions: new Map([[2, {...monsters.monsters.find(m => m.id === 2), strength: 50}]]),
    rng,
    hook: name => {
      if (name === 'MVMATTACK2') {
        veto = true;
        return 1;
      }
      return 0;
    },
  });
  const actors = [{index: 1, session: makeSession(), playing: true}];
  const attacker = sim.spawn(map119, state, 0, 2, 5, 4);
  const victim = sim.spawn(map119, state, 1, 2, 6, 4);
  attacker.target = 1;
  attacker.targetIsMonster = true;
  const events = [];
  sim.attack(map119, state, actors, attacker, 1000, events);
  assert.ok(veto);
  assert.equal(events.length, 0);
});

test('MvM die hook (MVMDIE): runs on monster death', () => {
  const rng = () => 0.99;
  const simulation = new MonsterSimulation(monsters, {rng});
  const state = simulation.create(map119);
  let mvmdieCalled = false;
  const sim = Object.assign(Object.create(simulation), {
    definitions: new Map([[2, {...monsters.monsters.find(m => m.id === 2), strength: 50}]]),
    rng,
    hook: name => {
      if (name === 'MVMDIE2') {
        mvmdieCalled = true;
        return 0;
      }
      return 0;
    },
  });
  const actors = [{index: 1, session: makeSession(), playing: true}];
  const attacker = sim.spawn(map119, state, 0, 2, 5, 4);
  const victim = sim.spawn(map119, state, 1, 2, 6, 4);
  victim.hp = 1;
  attacker.target = 1;
  attacker.targetIsMonster = true;
  const events = [];
  sim.attack(map119, state, actors, attacker, 1000, events);
  assert.ok(mvmdieCalled);
  assert.equal(events[0].outcome, 'death');
});

test('MONSTERKILL hook: veto prevents player death', () => {
  const rng = () => 0.99;
  const affixes = new Affixes(extCatalog);
  const characters = new Characters(config, catalog, affixes);
  const ground = new SharedGroundItems(catalog, {rng, affixes});
  const simulation = new MonsterSimulation(monsters, {rng, characters, sharedGround: ground});
  const state = simulation.create(map119);
  // Use a monster with very high strength to ensure lethal damage
  const lethalDef = {...monsters.monsters.find(m => m.id === 2), strength: 100};
  let veto = false;
  const sim = Object.assign(Object.create(simulation), {
    definitions: new Map([[2, lethalDef]]),
    rng,
    characters,
    ground,
    hook: name => {
      if (name === 'MONSTERKILL2') {
        veto = true;
        return 1;
      }
      return 0;
    },
  });
  // Session gets initialized with maxHp=51, so veto keeps it at 51 (not 0)
  const session = makeSession({state: {...makeSession().state, hp: 51}});
  const actors = [{index: 1, session, playing: true}];
  const actor = sim.spawn(map119, state, 0, 2, 5, 4);
  actor.target = 1;
  actor.targetIsMonster = false;
  const events = [];
  sim.attack(map119, state, actors, actor, 1000, events);
  assert.ok(veto, 'MONSTERKILL2 hook should be called and return veto');
  assert.equal(events[0].outcome, 'veto', 'Outcome should be veto');
  assert.equal(session.state.hp, 51, 'HP should remain at maxHp (veto prevents damage)');
  // Veto prevents death but monster keeps target (source behavior)
  assert.equal(actor.target, 1, 'Monster keeps target on veto');
});

test('player death context: playerDied callback invoked on lethal attack', () => {
  const rng = () => 0.99;
  const affixes = new Affixes(extCatalog);
  const characters = new Characters(config, catalog, affixes);
  const simulation = new MonsterSimulation(monsters, {rng, characters});
  const state = simulation.create(map119);
  const strongDef = {...monsters.monsters.find(m => m.id === 2), strength: 100};
  const sim = Object.assign(Object.create(simulation), {
    definitions: new Map([[2, strongDef]]),
    rng,
    characters,
    hook: name => {
      if (name === 'MONSTERKILL2') return 0;
      return 0;
    },
  });
  let playerDied = false;
  const forked = Object.assign(Object.create(sim), {
    playerDied: (player, killer, ctx) => {
      playerDied = true;
    },
  });
  const session = makeSession({state: {...makeSession().state, hp: 1}});
  const actors = [{index: 1, session, playing: true}];
  const actor = forked.spawn(map119, state, 0, 2, 5, 4);
  actor.target = 1;
  actor.targetIsMonster = false;
  const events = [];
  forked.attack(map119, state, actors, actor, 1000, events);
  assert.ok(playerDied);
  assert.equal(events[0].outcome, 'death');
  assert.equal(actor.target, 0);
});

// ============================================================================
// CORE AI BEHAVIOR TESTS (via MonsterSimulation.step with full context)
// ============================================================================

test('monster idle: 30% random cardinal move when no target', () => {
  const rng = () => 0.1;
  const simulation = new MonsterSimulation(monsters, {rng});
  const state = simulation.create(map119);
  const session = makeSession({state: {...makeSession().state, x: 11, y: 11}});
  const actors = [{index: 1, session, playing: true}];
  const actor = simulation.spawn(map119, state, 0, 2, 5, 4);
  const origX = actor.x,
    origY = actor.y;
  simulation.step(map119, state, actors, 1000);
  assert.ok(actor.x !== origX || actor.y !== origY);
  assert.equal(actor.moveTimer, 1440);
});

test('monster pursuit: does not wander in same tick after invalid target clears', () => {
  const rng = () => 0.5;
  const affixes = new Affixes(extCatalog);
  const characters = new Characters(config, catalog, affixes);
  const simulation = new MonsterSimulation(monsters, {rng, characters});
  const state = simulation.create(map119);
  const session = makeSession({state: {...makeSession().state, hp: 0}, death: {sourceHp: 0}});
  const actors = [{index: 1, session, playing: true}];
  const actor = simulation.spawn(map119, state, 0, 2, 5, 4);
  actor.target = 1;
  actor.targetIsMonster = false;
  const origX = actor.x,
    origY = actor.y;
  simulation.step(map119, state, actors, 1000);
  assert.equal(actor.target, 0);
  assert.equal(actor.x, origX);
  assert.equal(actor.y, origY);
});

test('monster pursuit: L-shape resolution with H priority and coin-flip tie-break', () => {
  const rng = () => 0.99;
  const affixes = new Affixes(extCatalog);
  const characters = new Characters(config, catalog, affixes);
  const simulation = new MonsterSimulation(monsters, {rng, characters});
  const state = simulation.create(map119);
  const session = makeSession({state: {...makeSession().state, x: 7, y: 5}});
  const actors = [{index: 1, session, playing: true}];
  const actor = simulation.spawn(map119, state, 0, 2, 5, 4);
  actor.target = 1;
  actor.targetIsMonster = false;
  simulation.step(map119, state, actors, 1000);
  assert.deepEqual([actor.x, actor.y], [6, 4]);
  simulation.step(map119, state, actors, 1540);
  assert.deepEqual([actor.x, actor.y], [7, 4]);
});

test('a walled-in horizontal chase side-steps up on vertical fallback', () => {
  const rng = () => 0.25;
  const affixes = new Affixes(extCatalog);
  const characters = new Characters(config, catalog, affixes);
  const simulation = new MonsterSimulation(monsters, {rng, characters});
  const state = simulation.create(map119);
  map119.tiles.find(t => t.x === 6 && t.y === 4).att = 16;
  const session = makeSession({state: {...makeSession().state, x: 7, y: 4}});
  const actors = [{index: 1, session, playing: true}];
  const actor = simulation.spawn(map119, state, 0, 2, 5, 4);
  actor.target = 1;
  actor.targetIsMonster = false;
  simulation.step(map119, state, actors, 1000);
  assert.deepEqual([actor.x, actor.y, actor.direction], [5, 3, 0]);
});

// ============================================================================
// NATURAL SPAWN TESTS
// ============================================================================

test('natural spawn only fills indices 0..9 (MaxNaturalMonsters=9)', () => {
  const rng = () => 0;
  const simulation = new MonsterSimulation(monsters, {rng});
  const state = simulation.create(map119);
  map119.monsterSpawns = [
    {monster: 2, rate: 1},
    {monster: 2, rate: 1},
    {monster: 2, rate: 1},
    {monster: 2, rate: 1},
    {monster: 2, rate: 1},
  ];
  const actors = [{index: 1, session: makeSession(), playing: true}];
  for (let tick = 1000; tick <= 10000; tick += 500) {
    simulation.step(map119, state, actors, tick);
  }
  assert.ok(state.monsters.length <= 10);
  const maxIndex = Math.max(...state.monsters.map(m => m.index));
  assert.ok(maxIndex <= 9);
});

// ============================================================================
// SCRIPT HOOK INTEGRATION TESTS (via MonsterScripts with services)
// ============================================================================

test('SPAWNMONSTER native: creates explicit instance in first free slot 0..20', () => {
  const rng = () => 0.5;
  const simulation = new MonsterSimulation(monsters, {rng});
  const scripts = new MonsterScripts(scriptRuntime.registry, {
    rng,
    simulation,
    maps: new Map([[119, map119]]),
  });
  const context = {
    playerId: 1,
    mapId: 119,
    session: makeSession(),
    parameters: [0, 0, 0, 0, 0, 0],
    now: 1000,
    monsterMaps: {119: simulation.create(map119)},
  };
  const spawn = scripts.runtime.registry.get('SPAWNMONSTER');
  for (let i = 0; i <= 20; i++) {
    assert.equal(spawn([119, 2, 5, 4], context), 1);
  }
  assert.equal(spawn([119, 2, 5, 4], context), 0);
  const state = context.monsterMaps[119];
  assert.equal(state.monsters.length, 21);
});

test('DESPAWNMONSTER native: removes instance, preserves remnants', () => {
  const rng = () => 0.5;
  const simulation = new MonsterSimulation(monsters, {rng});
  const scripts = new MonsterScripts(scriptRuntime.registry, {
    rng,
    simulation,
    maps: new Map([[119, map119]]),
  });
  const context = {
    playerId: 1,
    mapId: 119,
    session: makeSession(),
    parameters: [0, 0, 0, 0, 0, 0],
    now: 1000,
    monsterMaps: {119: simulation.create(map119)},
  };
  const spawn = scripts.runtime.registry.get('SPAWNMONSTER');
  const despawn = scripts.runtime.registry.get('DESPAWNMONSTER');
  spawn([119, 2, 5, 4], context);
  const state = context.monsterMaps[119];
  const actor = state.monsters[0];
  assert.equal(despawn([119, actor.index], context), 1);
  assert.equal(state.monsters.length, 0);
  assert.ok(state.remnants[actor.index].instanceId === actor.instanceId);
});

test('MONSTERSEE hook: veto prevents supersight acquisition', () => {
  const rng = () => 0.5;
  const simulation = new MonsterSimulation(monsters, {rng});
  const state = simulation.create(map119);
  const superWolf = {...monsters.monsters.find(m => m.id === 2), flags: 2};
  let veto = false;
  const sim = Object.assign(Object.create(simulation), {
    definitions: new Map([[2, superWolf]]),
    rng,
    hook: name => {
      if (name === 'MONSTERSEE2') {
        veto = true;
        return 1;
      }
      return 0;
    },
  });
  const session = makeSession({state: {...makeSession().state, x: 6, y: 4}});
  const actors = [{index: 1, session, playing: true}];
  const actor = sim.spawn(map119, state, 0, 2, 5, 4);
  sim.step(map119, state, actors, 1000);
  assert.ok(veto);
  assert.equal(actor.target, 0);
});

test('monster announcement hooks: deliver to same-map players only', () => {
  const rng = () => 0.5;
  const simulation = new MonsterSimulation(monsters, {rng});
  const scripts = new MonsterScripts(scriptRuntime.registry, {
    rng,
    simulation,
    maps: new Map([
      [119, map119],
      [1, map119],
    ]),
  });
  const session1 = makeSession({state: {...makeSession().state, mapId: 119}});
  const session2 = makeSession({state: {...makeSession().state, mapId: 1}});
  const context = {
    playerId: 1,
    mapId: 119,
    session: session1,
    players: {1: session1, 2: session2},
    parameters: [0, 0, 0, 0, 0, 0],
    now: 1000,
    runtimeTimers: Array(20).fill(null),
    monsterMaps: {},
  };
  const receipt = scripts.execute('MONSTERDIE220', context);
  const players = receipt.messages.map(m => m.player).sort();
  assert.deepEqual(players, [1, 2]);
});

test('timer overflow: silently discards new timer when 20 slots full', () => {
  const rng = () => 0.5;
  const simulation = new MonsterSimulation(monsters, {rng});
  const scripts = new MonsterScripts(scriptRuntime.registry, {
    rng,
    simulation,
    maps: new Map([[119, map119]]),
  });
  const timers = Array.from({length: 20}, (_, i) => ({due: 50000 + i, name: 'fortwatcher2', player: 1}));
  const context = {
    playerId: 1,
    mapId: 119,
    session: makeSession(),
    parameters: [1, 0, 0, 0, 0, 0],
    now: 1000,
    runtimeTimers: structuredClone(timers),
    monsterMaps: {},
  };
  const receipt = scripts.execute('MONSTERDIE406', context);
  assert.equal(receipt.value, 0);
  assert.deepEqual(context.runtimeTimers, timers);
});

test('timer frame budget: rolls back all callbacks on instruction exhaustion', () => {
  const rng = () => 0;
  const simulation = new MonsterSimulation(monsters, {rng});
  const scripts = new MonsterScripts(scriptRuntime.registry, {
    rng,
    simulation,
    maps: new Map([[2117, map2117]]),
  });
  const state = simulation.create(map2117);
  const session = makeSession();
  const context = {
    playerId: 1,
    mapId: 119,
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
  const before = structuredClone(context);
  assert.throws(() => scripts.runDueTimers(context, {instructions: 30}), /Instruction budget exceeded/);
  assert.deepEqual(context, before);
  assert.equal(state.monsters.length, 0);
});

test('sixteenth timer warning: sent to staff (access>0) only', () => {
  const simulation = new MonsterSimulation(monsters, {rng: () => 0.5});
  const scripts = new MonsterScripts(scriptRuntime.registry, {
    rng: () => 0.5,
    simulation,
    maps: new Map([[119, map119]]),
  });
  const session = makeSession({name: 'player', access: 0, state: {...makeSession().state, mapId: 119}});
  const admin = makeSession({name: 'admin', access: 1, state: {...makeSession().state, mapId: 1}});
  const other = makeSession({name: 'other', access: 0, state: {...makeSession().state, mapId: 119}});
  const context = {
    playerId: 1,
    mapId: 119,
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
  assert.match(receipt.messages[0].text, /16 timers running/);
});

test('original actor getters address slot 20', () => {
  const rng = () => 0.5;
  const simulation = new MonsterSimulation(monsters, {rng});
  const scripts = new MonsterScripts(scriptRuntime.registry, {
    rng,
    simulation,
    maps: new Map([[119, map119]]),
  });
  const context = {
    playerId: 1,
    mapId: 119,
    session: makeSession(),
    parameters: [0, 0, 0, 0, 0, 0],
    now: 1000,
    monsterMaps: {119: simulation.create(map119)},
  };
  const get = (name, args) => scripts.runtime.registry.get(name)(args, context);
  assert.equal(get('GETMONSTERHP', [119, 20]), 0);
  const actor = simulation.spawn(map119, context.monsterMaps[119], 20, 2, 7, 8);
  assert.equal(get('GETMONSTERX', [119, 20]), 7);
  assert.equal(get('GETMONSTERY', [119, 20]), 8);
  assert.equal(get('GETMONSTERHP', [119, 20]), actor.hp);
  get('SETMONSTERTARGET', [119, 20, 3]);
  assert.equal(actor.target, 3);
  assert.equal(actor.targetIsMonster, false);
  get('SETMONSTERHP', [119, 20, 2]);
  assert.equal(actor.hp, 2);
  assert.equal(get('DESPAWNMONSTER', [119, 20]), 1);
  assert.equal(get('GETMONSTERTYPE', [119, 20]), 0);
  assert.equal(get('GETMONSTERHP', [119, 20]), 2);
  assert.equal(get('GETMONSTERX', [119, 20]), 7);
});

test('unchanged party XP helper operates on real same-world player records', () => {
  const characters = new Characters(config, catalog, new Affixes(extCatalog));
  const make = user => {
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
  const session = make('fixture-one');
  const other = make('fixture-two');
  const scripts = new MonsterScripts(scriptRuntime.registry, {rng: () => 0.99});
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

test('unchanged death timer dispatches original watcher respawn at inclusive deadline', () => {
  const rng = () => 0;
  const simulation = new MonsterSimulation(monsters, {rng});
  const scripts = new MonsterScripts(scriptRuntime.registry, {
    rng,
    simulation,
    maps: new Map([
      [119, map119],
      [2117, map2117],
    ]),
  });
  const session = makeSession({state: {...makeSession().state, mapId: 30}});
  const context = {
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
  assert.deepEqual(scripts.runDueTimers(context), []);
});

test('script random choices and spawn facing share the same authoritative RNG stream', () => {
  const simulation = new MonsterSimulation(monsters, {
    rng: () => {
      throw new Error('shared simulation RNG must not be mutated or used by script capability');
    },
  });
  const draws = [0, 0.75];
  let used = 0;
  const scripts = new MonsterScripts(scriptRuntime.registry, {
    rng: () => draws[used++],
    simulation,
    maps: new Map([[2117, map2117]]),
  });
  const context = {
    playerId: 1,
    mapId: 30,
    session: makeSession({state: {...makeSession().state, mapId: 30}}),
    parameters: [1, 0, 0, 0, 0, 0],
    monsterMaps: {},
  };
  scripts.execute('FORTWATCHER2', context);
  assert.equal(used, 2);
  assert.equal(context.monsterMaps[2117].monsters[0].direction, 3);
  assert.throws(() => simulation.rng(), /shared simulation RNG/);
});
