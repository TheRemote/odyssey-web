// World maps: monsters chase across area borders (up to their leash) and the Double
// Monsters flag fills the odd spawn slots, set on a spawn area or on the zone over it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {start, player, settle} from '../helpers/live-world.mjs';
import {readFileSync} from 'node:fs';
import {expandMap, areas, tileAt} from '../../game/world/map.mjs';
import {MonsterSimulation} from '../../game/monsters/simulation.mjs';
import {LEASH} from '../../game/monsters/motion.mjs';

const monsters = JSON.parse(readFileSync(new URL('../../data/game/monsters.json', import.meta.url), 'utf8'));
const plain = monsters.monsters.find(m => !(m.flags & (1 | 2 | 8 | 64)) && m.sight >= 4); // ordinary: no guard/supersight/friendly/hunter

test('a chasing monster follows a player across an area border, and gives up past its leash', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Chased');
  const {commit, combatEngine: engine, maps, liveRuntime} = api.internals;
  const world = maps.get(1);
  // Two areas side by side with an open row across their border.
  let spot = null;
  for (const A of areas(world)) {
    if (spot) break;
    const B = areas(world).find(b => b.x1 === A.x2 + 1 && b.y1 === A.y1);
    if (!B) continue;
    for (let y = A.y1 + 1; y < A.y2 && !spot; y++) {
      const row = [-3, -2, -1, 0, 1, 2, 3].map(d => tileAt(world, A.x2 + d, y));
      if (row.every(t => t && t.att === 0 && t.att2 === 0)) spot = {A, B, y};
    }
  }
  assert.ok(spot, 'two neighbouring areas with an open border row');
  const {A, B, y} = spot;
  commit(a.id, () => {
    Object.assign(a.session.state, {mapId: 1, x: A.x2, y, direction: 3, hp: 5000, maxHp: 5000});
    return {ok: true};
  });
  await settle(300);
  const slot = liveRuntime.slot(a.session),
    state = engine.shared.maps[A.id];
  commit(a.id, () => {
    engine.simulation.spawn(A, engine.shared.maps[A.id], 20, plain.id, A.x2 - 3, y);
    const m = engine.shared.maps[A.id].monsters.find(m => m.index === 20);
    m.target = slot;
    m.targetIsMonster = false;
    return {ok: true};
  });
  const monster = () => engine.shared.maps[A.id].monsters.find(m => m.index === 20);
  // Step across the border into area B.
  for (const _ of [1, 2])
    (assert.equal((await api.post('/api/move', {sessionId: a.id, direction: 'right'})).status, 200),
      await settle(150));
  assert.ok(a.session.state.x > A.x2, 'the player is in the next area');
  await settle(1500);
  assert.equal(monster()?.target, slot, 'the monster still chases after the player changed areas');
  assert.ok(monster().x > A.x2 - 3, 'and it came after them');
  // Far beyond the monster's leash (same world map): it gives up.
  commit(a.id, () => {
    Object.assign(a.session.state, {x: A.x2 + LEASH + 3});
    return {ok: true};
  }); // past the leash, still close enough for the area to run
  await settle(1500);
  assert.equal(monster()?.target ?? 0, 0, 'a target beyond the leash is dropped');
  void state;
});

test('a chasing monster gives up on a player out of its sight (more than a screen away), even within its leash', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Fled');
  const {commit, combatEngine: engine, maps, liveRuntime} = api.internals;
  const world = maps.get(1);
  let spot = null;
  for (const A of areas(world)) {
    if (spot) break;
    for (let y = A.y1 + 1; y < A.y2 && !spot; y++) {
      const row = [-3, 10].map(d => tileAt(world, A.x2 + d, y));
      if (row.every(t => t && t.att === 0 && t.att2 === 0)) spot = {A, y};
    }
  }
  assert.ok(spot);
  const {A, y} = spot;
  commit(a.id, () => {
    Object.assign(a.session.state, {mapId: 1, x: A.x2, y, direction: 3, hp: 5000, maxHp: 5000});
    return {ok: true};
  });
  await settle(300);
  const slot = liveRuntime.slot(a.session);
  commit(a.id, () => {
    engine.simulation.spawn(A, engine.shared.maps[A.id], 20, plain.id, A.x2 - 3, y);
    const m = engine.shared.maps[A.id].monsters.find(m => m.index === 20);
    m.target = slot;
    m.targetIsMonster = false;
    Object.assign(a.session.state, {x: A.x2 + 10});
    return {ok: true};
  });
  assert.ok(A.x2 + 10 <= A.x2 + LEASH, 'the player is within the leash');
  await settle(800);
  assert.equal(
    engine.shared.maps[A.id].monsters.find(m => m.index === 20)?.target ?? 0,
    0,
    '13 tiles away: out of sight, dropped',
  );
});

test('Double Monsters fills the odd spawn slots, from the spawn area or the zone over it', () => {
  const world = expandMap(
    JSON.parse(readFileSync(new URL('../../data/game/maps/map_0001.json', import.meta.url), 'utf8')),
  );
  const spawnAll = mutate => {
    const w = structuredClone(world);
    mutate(w);
    const area = areas(w).find(a => a.id === 1);
    area.monsterSpawns.splice(
      0,
      10,
      ...Array.from({length: 10}, (_, i) => (i === 0 ? {monster: plain.id, rate: 1} : {monster: 0, rate: 0})),
    );
    let seed = 99;
    const sim = new MonsterSimulation(monsters, {
        rng: () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648,
      }),
      s = sim.create(area);
    return [0, 1].map(i => !!sim.naturalSpawn(area, s, i));
  };
  assert.deepEqual(
    spawnAll(w => {
      for (const z of w.zones) if (z.id === 1) z.flags = 0;
      w.spawns.find(a => a.id === 1).flags = 0;
    }),
    [true, false],
    'without the flag only even slots spawn',
  );
  assert.deepEqual(
    spawnAll(w => {
      w.spawns.find(a => a.id === 1).flags = 16;
    }),
    [true, true],
    'the spawn area flag',
  );
  assert.deepEqual(
    spawnAll(w => {
      w.spawns.find(a => a.id === 1).flags = 0;
      w.zones.find(z => z.id === 1).flags = 16;
    }),
    [true, true],
    'the zone flag',
  );
});

test('a spawn of a monster missing from the original table spawns nothing instead of failing the tick', () => {
  const world = expandMap(
    JSON.parse(readFileSync(new URL('../../data/game/maps/map_2120.json', import.meta.url), 'utf8')),
  );
  const area = areas(world).find(a => a.monsterSpawns.some(s => s.monster === 364));
  assert.ok(area, 'Ancient Battlegrounds still spawns monster 364 (not in the original table)');
  const index = 2 * area.monsterSpawns.findIndex(s => s.monster === 364),
    sim = new MonsterSimulation(monsters, {rng: () => 0.5}),
    s = sim.create(area);
  assert.equal(sim.naturalSpawn(area, s, index), null);
  assert.equal(s.monsters.length, 0);
});
