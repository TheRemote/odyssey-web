import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MonsterSimulation} from '../../game/monsters/simulation.mjs';
import {SourceCharacters as Characters} from '../../game/players/characters.mjs';
const catalog = JSON.parse(readFileSync(new URL('../../data/game/monsters.json', import.meta.url)));
const map = {
  id: 333,
  flags: 0,
  flags2: 0,
  monsterSpawns: [{monster: 1, rate: 0}, ...Array.from({length: 9}, () => ({monster: 0, rate: 0}))],
  tiles: Array.from({length: 144}, (_, i) => ({
    x: i % 12,
    y: Math.floor(i / 12),
    att: 0,
    att2: 0,
    attData: [0, 0, 0, 0],
  })),
};
test('natural spawning uses source placement retries and allows overlapping actors', () => {
  let draws = 0;
  const sim = new MonsterSimulation(catalog, {
      rng: () => {
        draws++;
        return 0;
      },
    }),
    state = sim.create(map);
  const a = sim.naturalSpawn(map, state, 0);
  assert.deepEqual([a.x, a.y], [0, 0]);
  const b = sim.naturalSpawn(map, state, 2);
  assert.equal(b, null, 'empty paired definition');
  const c = sim.naturalSpawn(map, state, 0);
  assert.notEqual(c.instanceId, a.instanceId);
  assert.deepEqual([c.x, c.y], [0, 0]);
  const blocked = structuredClone(map);
  blocked.tiles.forEach(t => (t.att = 1));
  draws = 0;
  assert.equal(sim.naturalSpawn(blocked, sim.create(blocked), 0), null);
  assert.equal(draws, 42, 'initial coordinate pair + 20 retry pairs; no direction roll');
});
test('player movement uses VB Long-rounded sight and emits original notice parameters', () => {
  const calls = [],
    defs = structuredClone(catalog);
  defs.monsters.find(m => m.id === 1).sight = 2;
  const sim = new MonsterSimulation(defs, {
      rng: () => 0,
      hook: (name, parameters) => {
        calls.push({name, parameters});
        return 0;
      },
    }),
    state = sim.create(map);
  const actor = sim.spawn(map, state, 20, 1, 0, 0),
    p = {index: 3, session: {state: {mapId: map.id, x: 2, y: 1, hp: 10}, access: 0, status: 0}};
  assert.equal(sim.playerMoved(map, state, p), true);
  assert.equal(actor.target, 3);
  assert.equal(actor.targetIsMonster, false);
  assert.deepEqual(calls, [{name: 'MONSTERSEE1', parameters: [3]}]);
});
test('natural scheduler visits only first five definition pairs and uses strict shared 500ms timers', () => {
  const sim = new MonsterSimulation(catalog, {rng: () => 0}),
    m = structuredClone(map);
  m.monsterSpawns.forEach(d => (d.monster = 1));
  const state = sim.create(m);
  sim.step(m, state, [], 0);
  assert.equal(state.monsters.length, 0);
  sim.step(m, state, [], 50);
  assert.deepEqual(
    state.monsters.map(a => a.index),
    [0, 2, 4, 6, 8],
  );
  assert.deepEqual(state.spawnTimers, [550, 550, 550, 550, 550]);
});
test('idle AI updates explicit slot20 and preserves strict normal/runner cadence', () => {
  const defs = structuredClone(catalog);
  defs.monsters.find(m => m.id === 1).flags = 4;
  const sim = new MonsterSimulation(defs, {rng: () => 0}),
    state = sim.create(map),
    a = sim.spawn(map, state, 20, 1, 5, 5);
  sim.step(map, state, [], 0);
  assert.equal(a.y, 5);
  sim.step(map, state, [], 50);
  assert.equal(a.y, 4);
  assert.equal(a.moveTimer, 290);
  sim.step(map, state, [], 290);
  assert.equal(a.y, 4);
  sim.step(map, state, [], 300);
  assert.equal(a.y, 3);
  assert.equal(a.moveTimer, 540);
});
test('pursuit accepts player or monster targets including monster slot0 and invalid targets clear without same-tick wandering', () => {
  const sim = new MonsterSimulation(catalog, {rng: () => 0}),
    s = sim.create(map),
    a = sim.spawn(map, s, 20, 1, 5, 5);
  const p = {index: 2, playing: true, session: {state: {mapId: map.id, x: 8, y: 5, hp: 20}}};
  a.target = 2;
  sim.step(map, s, [p], 50);
  assert.deepEqual([a.x, a.y], [6, 5]);
  p.session.state.mapId = 99;
  sim.step(map, s, [p], 500);
  assert.equal(a.target, 0);
  assert.deepEqual([a.x, a.y], [6, 5]);
  const victim = sim.spawn(map, s, 0, 2, 9, 5);
  a.target = 0;
  a.targetIsMonster = true;
  sim.step(map, s, [], 1000);
  assert.deepEqual([a.x, a.y], [7, 5]);
  assert.equal(a.targetIsMonster, true);
  victim.monsterId = 0;
  s.monsters.splice(s.monsters.indexOf(victim), 1);
  sim.step(map, s, [], 1500);
  assert.equal(a.targetIsMonster, false);
  assert.equal(a.target, 0);
  assert.deepEqual([a.x, a.y], [7, 5]);
});
test('moving monster activates different-species MvM hunters and preserves original moved-species hook routing', () => {
  const defs = structuredClone(catalog);
  Object.assign(
    defs.monsters.find(m => m.id === 2),
    {flags: 64, sight: 2},
  );
  const calls = [],
    sim = new MonsterSimulation(defs, {
      rng: () => 0,
      hook: (name, parameters) => {
        calls.push({name, parameters});
        return 0;
      },
    }),
    s = sim.create(map);
  const moving = sim.spawn(map, s, 0, 1, 5, 5),
    hunter = sim.spawn(map, s, 19, 2, 7, 4);
  sim.update(map, s, [], moving, 50, []);
  assert.equal(hunter.targetIsMonster, true);
  assert.equal(hunter.target, 0);
  assert.deepEqual(calls, [{name: 'MVMSEE1', parameters: [map.id, 0, 19]}]);
});
test('MvM hits use armor without miss/loot RNG; lethal hook observes pre-hit HP and no player XP is granted', () => {
  const defs = structuredClone(catalog);
  Object.assign(
    defs.monsters.find(m => m.id === 1),
    {flags: 32, strength: 20},
  );
  Object.assign(
    defs.monsters.find(m => m.id === 2),
    {hp: 40, armor: 5},
  );
  let draws = 0;
  const calls = [],
    sim = new MonsterSimulation(defs, {
      rng: () => {
        draws++;
        return 0;
      },
      hook: (name, parameters) => {
        calls.push({name, parameters});
        return 0;
      },
    }),
    s = sim.create(map);
  const a = sim.spawn(map, s, 20, 1, 4, 5),
    b = sim.spawn(map, s, 1, 2, 5, 5);
  a.target = 1;
  a.targetIsMonster = true;
  draws = 0;
  const events = [];
  sim.attack(map, s, [], a, 100, events);
  assert.equal(b.hp, 25);
  assert.equal(b.target, 20);
  assert.equal(b.targetIsMonster, true);
  assert.equal(a.attackTimer, 540, 'fast attack (flag bit 5): 440 ms (modMonsters.bas 449)');
  sim.attack(map, s, [], a, 540, events);
  assert.equal(b.hp, 25);
  sim.attack(map, s, [], a, 541, events);
  assert.equal(b.hp, 10);
  sim.attack(map, s, [], a, 982, events);
  assert.equal(s.monsters.includes(b), false);
  assert.equal(a.target, 0);
  assert.equal(a.targetIsMonster, false);
  assert.equal(draws, 0);
  assert.deepEqual(calls.at(-1), {name: 'MVMDIE2', parameters: [map.id, 20, 1]});
  assert.equal(events.at(-1).targetHp, 10);
  assert.equal(events.at(-1).damage, 15);
});
test('pursuing monster also alerts an idle MvM hunter', () => {
  const defs = structuredClone(catalog);
  Object.assign(
    defs.monsters.find(m => m.id === 2),
    {flags: 64, sight: 2},
  );
  const sim = new MonsterSimulation(defs, {rng: () => 0, hook: () => 0}),
    s = sim.create(map),
    moving = sim.spawn(map, s, 0, 1, 5, 5),
    hunter = sim.spawn(map, s, 19, 2, 8, 5);
  const p = {index: 2, playing: true, session: {state: {mapId: map.id, x: 8, y: 5, hp: 20}}};
  moving.target = 2;
  sim.update(map, s, [p], moving, 50, []);
  assert.equal(moving.x, 6);
  assert.equal(hunter.targetIsMonster, true);
  assert.equal(hunter.target, 0);
});
test('map part clears only departing player targets and sets the vacancy timer on the last departure', () => {
  const sim = new MonsterSimulation(catalog, {rng: () => 0}),
    s = sim.create(map);
  sim.join(map, s, 1, 100);
  sim.join(map, s, 2, 200);
  const a = sim.spawn(map, s, 0, 1, 5, 5),
    b = sim.spawn(map, s, 20, 2, 6, 5);
  a.target = 1;
  b.target = 1;
  b.targetIsMonster = true;
  sim.part(map, s, 1, 300);
  assert.equal(a.target, 0);
  assert.equal(b.target, 1);
  assert.equal(b.targetIsMonster, true);
  assert.equal(s.resetAt, 0);
  assert.deepEqual(s.occupants, [2]);
  sim.part(map, s, 2, 400);
  assert.deepEqual(s.occupants, []);
  assert.equal(s.resetAt, 400);
});
test('joining preserves actors before two minutes, resets exactly at boundary, and honors Flags2 no-reset', () => {
  const sim = new MonsterSimulation(catalog, {rng: () => 0}),
    s = sim.create(map);
  sim.join(map, s, 1, 100);
  const a = sim.spawn(map, s, 20, 2, 5, 5);
  s.spawnTimers[0] = 777;
  sim.part(map, s, 1, 200);
  sim.join(map, s, 1, 120199);
  assert.equal(s.monsters[0], a);
  sim.part(map, s, 1, 130000);
  sim.join(map, s, 1, 250000);
  assert.equal(s.monsters.length, 0);
  assert.equal(s.spawnTimers[0], 777);
  assert.equal(s.resetAt, 0);
  const noReset = {...map, flags2: 4},
    s2 = sim.create(noReset);
  sim.join(noReset, s2, 1, 100);
  const b = sim.spawn(noReset, s2, 20, 2, 5, 5);
  sim.part(noReset, s2, 1, 200);
  sim.join(noReset, s2, 1, 500000);
  assert.equal(s2.monsters[0], b);
  assert.equal(s2.resetAt, 200);
});
test('monster player attack uses source hit chance, mitigation and MONSTERKILL veto before death', () => {
  const defs = structuredClone(catalog);
  Object.assign(
    defs.monsters.find(m => m.id === 1),
    {strength: 20, agility: 30},
  );
  const calls = [];
  let deaths = 0;
  const sim = new MonsterSimulation(defs, {
      rng: () => 0.99,
      characters: {playerArmor: (_s, damage) => damage - 3},
      playerDied: () => {
        deaths++;
      },
      hook: (name, parameters) => {
        calls.push({name, parameters});
        return 1;
      },
    }),
    s = sim.create(map);
  const a = sim.spawn(map, s, 20, 1, 4, 5),
    p = {index: 2, playing: true, session: {state: {mapId: map.id, x: 5, y: 5, hp: 10}}};
  a.target = 2;
  const events = [];
  sim.attack(map, s, [p], a, 100, events);
  assert.equal(p.session.state.hp, 10);
  assert.equal(deaths, 0);
  assert.deepEqual(calls, [{name: 'MONSTERKILL1', parameters: [1, 20, 2]}]);
  assert.equal(events[0].damage, 17);
  assert.equal(events[0].outcome, 'veto');
  sim.hook = () => 0;
  sim.attack(map, s, [p], a, 901, events);
  assert.equal(deaths, 1);
  assert.equal(a.target, 0);
  assert.equal(a.targetIsMonster, false);
});
test('melee executes species then generic hooks; kill awards XP before death hook and keeps actor populated until hook returns', () => {
  const objects = JSON.parse(readFileSync(new URL('../../data/game/catalog.json', import.meta.url))),
    config = JSON.parse(readFileSync(new URL('../../data/game/character-config.json', import.meta.url))),
    characters = new Characters(config, objects);
  const weapon = objects.objects.find(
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
    state: {mapId: map.id, x: 4, y: 5, direction: 3},
  };
  characters.apply(session, {initialize: true});
  const calls = [],
    sim = new MonsterSimulation(catalog, {
      rng: () => 0.99,
      characters,
      hook: (name, parameters, {state}) => {
        calls.push({name, parameters});
        if (name === 'MONSTERDIE2') {
          assert.equal(state.monsters.length, 1);
          assert.ok(session.character.experience > 0);
        }
        return 0;
      },
    }),
    s = sim.create(map),
    m = sim.spawn(map, s, 20, 2, 5, 5);
  m.hp = 1;
  const player = {index: 1, session, nextAttack: 0},
    result = sim.playerMelee(map, s, player, m.index, 1000);
  assert.equal(result.event, 'kill');
  assert.equal(s.monsters.length, 0);
  assert.equal(session.character.experience, catalog.monsters.find(m => m.id === 2).experience);
  assert.equal(player.nextAttack, 1850);
  assert.equal(session.inventory.items[0].value, 9);
  assert.deepEqual(calls, [
    {name: 'ATTACKMONSTER2', parameters: [1]},
    {name: 'ATTACKMONSTER', parameters: [1, map.id, 20]},
    {name: 'MONSTERDIE2', parameters: [1]},
  ]);
});
test('despawn and reset retain source empty-slot coordinates and HP without loot, hooks or respawn timer changes', () => {
  const sim = new MonsterSimulation(catalog, {rng: () => 0}),
    s = sim.create(map),
    a = sim.spawn(map, s, 20, 2, 7, 8);
  a.hp = 3;
  a.target = 2;
  assert.equal(sim.remove(map, s, 20), 1);
  assert.equal(s.monsters.length, 0);
  assert.deepEqual(
    [s.remnants[20].monsterId, s.remnants[20].x, s.remnants[20].y, s.remnants[20].hp, s.remnants[20].target],
    [0, 7, 8, 3, 2],
  );
  assert.equal(sim.remove(map, s, 20), 0);
  const b = sim.spawn(map, s, 0, 1, 2, 3);
  b.hp = 2;
  sim.reset(map, s);
  assert.equal(s.remnants[0].hp, 2);
  assert.equal(s.monsters.length, 0);
});
// Source SpawnMapMonster explicitly addresses 0..MaxMonsters, inclusive (21).
test('explicit spawning admits every original definition into all 21 instance slots without curated map/type gates', () => {
  const sim = new MonsterSimulation(catalog, {rng: () => 0});
  for (const def of catalog.monsters) {
    const state = sim.create(map);
    for (let index = 0; index <= 20; index++) {
      const actor = sim.spawn(map, state, index, def.id, 5, 5);
      assert.equal(actor.monsterId, def.id);
      assert.equal(actor.hp, def.hp);
      assert.deepEqual(
        [actor.x, actor.y, actor.index, actor.target, actor.targetIsMonster],
        [5, 5, index, 0, false],
      );
    }
    assert.equal(state.monsters.length, 21);
    assert.equal(sim.validate(map, state), true);
    assert.equal(new Set(state.monsters.map(m => m.instanceId)).size, 21);
    assert.throws(() => sim.spawn(map, state, 21, def.id, 0, 0), /index/i);
  }
});

test('a monster without fast attack waits 800 ms; a map reset with "Monsters start on map" (flag bit 3) fills every natural slot at once', () => {
  const defs = structuredClone(catalog);
  Object.assign(
    defs.monsters.find(m => m.id === 1),
    {flags: 0, strength: 20},
  );
  const sim = new MonsterSimulation(defs, {rng: () => 0, hook: () => 0}),
    s = sim.create(map);
  const a = sim.spawn(map, s, 20, 1, 4, 5),
    _b = sim.spawn(map, s, 1, 2, 5, 5); // a second monster beside it
  a.target = 1;
  a.targetIsMonster = true;
  sim.attack(map, s, [], a, 100, []);
  assert.equal(a.attackTimer, 900);
  // Two natural spawn points (slots 0 and 2); a script's monster in slot 15.
  const starting = {
    ...structuredClone(map),
    flags: 8,
    monsterSpawns: [
      {monster: 1, rate: 0},
      {monster: 2, rate: 0},
      ...Array.from({length: 8}, () => ({monster: 0, rate: 0})),
    ],
  };
  const t = sim.create(starting);
  sim.spawn(starting, t, 15, 1, 3, 3);
  sim.reset(starting, t);
  assert.deepEqual(
    t.monsters.map(m => m.index).sort((x, y) => x - y),
    [0, 2, 15],
    'natural slots filled; the script monster stays',
  );
  // Without the flag a reset clears every monster.
  const plain = sim.create(map);
  sim.spawn(map, plain, 15, 1, 3, 3);
  sim.naturalSpawn(map, plain, 0);
  sim.reset(map, plain);
  assert.equal(plain.monsters.length, 0);
});
