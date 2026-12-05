import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SourceCombat} from '../../game/combat/combat.mjs';
import {SourceCharacters} from '../../game/players/characters.mjs';
import {Affixes} from '../../game/items/affixes.mjs';
import {Bank} from '../../game/npcs/bank.mjs';
import {GroundItems} from '../../game/items/ground-rules.mjs';
const load = p => JSON.parse(readFileSync(new URL('../../' + p, import.meta.url)));

// Synthetic engine fixtures, not playable grants. Both clients really join the
// live provider; every population assertion below requires a nonempty map.
function fixture(mapIds = [30, 30]) {
  let clock = 1000;
  const catalog = load('data/game/catalog.json'),
    affixes = new Affixes(load('data/game/extended-catalog.json'));
  const characters = new SourceCharacters(load('data/game/character-config.json'), catalog, affixes);
  const maps = new Map(
    [1, 8, 30, 119, 677].map(id => [
      id,
      load(`data/source/game/maps/map_${String(id).padStart(4, '0')}.json`),
    ]),
  );
  const ground = new GroundItems(catalog, {affixes, rng: () => 0.99, now: () => clock});
  const combat = new SourceCombat(load('data/game/monsters.json'), maps, {
    characters,
    ground,
    catalog,
    rng: () => 0.99,
    now: () => clock,
    bank: new Bank(load('data/game/npcs.json'), catalog, affixes),
  });
  const sessions = mapIds.map((mapId, i) => {
    const s = {
      character: {classId: 1, experience: 0},
      inventory: {capacity: 20, level: 1, items: []},
      gender: 0,
      sprite: 1,
      state: {mapId, x: 5 + (i % 2), y: 5, direction: 0},
    };
    characters.apply(s, {initialize: true});
    return s;
  });
  const roster = Object.fromEntries(sessions.map((s, i) => [i + 1, s]));
  combat.shareWorld({
    players: () => roster,
    slot: s => Number(Object.keys(roster).find(k => roster[k] === s)) || null,
  });
  const frame = tick => {
    clock = tick;
    return combat.advanceFrame(sessions, tick);
  };
  return {combat, maps, sessions, roster, frame};
}

test('one authoritative map step damages its real target once, independent of observer count', () => {
  const f = fixture(),
    [a, b] = f.sessions;
  f.frame(1000);
  const state = f.combat.shared.maps[30];
  const monster = f.combat.simulation.spawn(f.maps.get(30), state, 0, 1, 5, 4);
  monster.target = 1;
  monster.direction = 1;
  const hp = a.state.hp;
  const result = f.frame(1050);
  assert.ok(a.state.hp < hp, 'monster must actually hit, not pass on an empty population');
  const attacks = [...result.values()].flatMap(r => r.monsterAttacks);
  assert.equal(attacks.length, 1, 'one shared attack, not one per observer');
  assert.equal(attacks[0].target.player, 1);
  assert.equal(hp - a.state.hp, attacks[0].damage);
  assert.equal(result.size, 2);
  const first = f.combat.describe(a, f.maps.get(30)),
    second = f.combat.describe(b, f.maps.get(30));
  assert.equal(first.monsters.length, 1);
  assert.deepEqual(
    first.monsters.map(({targeted, ...m}) => m),
    second.monsters.map(({targeted, ...m}) => m),
  );
  f.frame(1050);
  assert.equal(a.state.hp, hp - attacks[0].damage, 'repeating the same timestamp cannot reattack');
  assert.equal(a.combat.maps, b.combat.maps, 'sessions alias the authoritative map book');
});

test('source kill puts the catalog-selected ordinary loot into the shared map for either player to pick once', () => {
  const f = fixture(),
    [a, b] = f.sessions;
  f.frame(1000);
  const map = f.maps.get(30),
    state = f.combat.shared.maps[30];
  const actor = f.combat.simulation.spawn(map, state, 0, 1, 5, 4);
  actor.hp = 1;
  const result = f.combat.attack(a, map, actor.instanceId);
  assert.equal(result.event, 'kill');
  assert.equal(a.character.experience, 220);
  const loot = f.combat.shared.ground.list(map).filter(i => !i.mapGround);
  assert.equal(loot.length, 1, 'the selected ordinary loot must reach shared ground');
  assert.equal(loot[0].objectId, 27, '.99 selects the third Troll Scout loot slot');
  assert.equal(loot[0].value, 50, 'Hatchet uses original full durability');
  assert.deepEqual([loot[0].x, loot[0].y], [5, 4]);
  assert.equal(a.groundLoot, undefined, 'live ordinary loot must not be stranded in the killer save');
  Object.assign(b.state, {x: 5, y: 4});
  Object.assign(a.state, {x: 5, y: 4});
  assert.equal(f.combat.shared.ground.pickup(b, map, loot[0].key).ok, true);
  assert.equal(f.combat.shared.ground.pickup(a, map, loot[0].key).ok, false);
  assert.equal(b.inventory.items.length, 1);
  assert.equal(a.inventory.items.length, 0);
});

test('bounded catch-up runs each occupied map before every player callback, with one phase per player', () => {
  const f = fixture([30, 30, 119]);
  f.frame(1000);
  for (const mapId of [30, 119])
    f.combat.simulation.spawn(f.maps.get(mapId), f.combat.shared.maps[mapId], 0, 1, 7, 7);
  const trace = [],
    step = f.combat.simulation.step,
    timers = f.combat.scripts.runDueTimers;
  f.combat.simulation.step = function (map, state, players, tick) {
    trace.push(['map', map.id, tick]);
    return step.call(this, map, state, players, tick);
  };
  f.combat.scripts.runDueTimers = function (c) {
    trace.push(['player', c.playerId, c.now]);
    return timers.call(this, c);
  };
  f.sessions.push(f.sessions[0]); // A second stream cannot add another player phase.
  const result = f.frame(3000);
  assert.equal(result.size, 3);
  assert.deepEqual(
    trace.filter(t => t[0] === 'map'),
    [30, 119].flatMap(id => [2800, 2850, 2900, 2950, 3000].map(t => ['map', id, t])),
  );
  assert.deepEqual(trace.slice(10), [
    ['player', 1, 3000],
    ['player', 2, 3000],
    ['player', 3, 3000],
  ]);
  assert.equal(f.combat.describe(f.sessions[0], f.maps.get(30)).monsters.length, 1);
  assert.equal(f.combat.describe(f.sessions[2], f.maps.get(119)).monsters.length, 1);
  trace.length = 0;
  f.frame(3000);
  assert.deepEqual(trace, [], 'same frame is idempotent');
  f.frame(2999);
  assert.deepEqual(trace, [], 'backward wall clock cannot replay simulation');
});

test('real movement acquisition and disconnect update the same nonempty shared population', () => {
  const f = fixture(),
    [a, b] = f.sessions;
  f.frame(1000);
  f.combat.simulation.spawn(f.maps.get(30), f.combat.shared.maps[30], 0, 1, 5, 4);
  assert.equal(f.combat.playerMoved(b, f.maps.get(30)), true);
  for (const s of [a, b]) {
    const actors = f.combat.describe(s, f.maps.get(30)).monsters;
    assert.equal(actors.length, 1);
    assert.equal(actors[0].target, 2);
  }
  f.combat.disconnect(b, 2);
  delete f.roster[2];
  f.sessions.splice(1, 1);
  const actor = f.combat.describe(a, f.maps.get(30)).monsters[0];
  assert.equal(actor.target, 0);
  assert.equal(actor.targetIsMonster, false);
  f.frame(1050);
  assert.equal(f.combat.shared.maps[30].monsters.length, 1, 'remaining observer retains the actor');
});
