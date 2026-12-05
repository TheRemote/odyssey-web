import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SourceCombat} from '../../game/combat/combat.mjs';
import {SourceCharacters} from '../../game/players/characters.mjs';
import {Affixes} from '../../game/items/affixes.mjs';
import {GroundItems} from '../../game/items/ground-rules.mjs';
import {Bank} from '../../game/npcs/bank.mjs';
const load = p => JSON.parse(readFileSync(new URL('../../' + p, import.meta.url))),
  catalog = load('data/game/catalog.json'),
  config = load('data/game/character-config.json'),
  monsters = load('data/game/monsters.json');
function fixture(random = null) {
  let clock = 1000;
  const tile = load('data/source/game/maps/map_0061.json').tiles.find(t => t.att === 0 && t.att2 === 0),
    draws = [0, (tile.x + 0.1) / 12, (tile.y + 0.1) / 12, 0];
  let used = 0;
  const rng = random ?? (() => draws[used++ % 4]),
    affixes = new Affixes(load('data/game/extended-catalog.json')),
    characters = new SourceCharacters(config, catalog, affixes),
    ground = new GroundItems(catalog, {rng, affixes, now: () => clock}),
    maps = new Map(
      [1, 8, 30, 61, 119, 1315, 2117, 677, 355, 226].map(id => [
        id,
        load(`data/source/game/maps/map_${String(id).padStart(4, '0')}.json`),
      ]),
    ),
    bank = new Bank(load('data/game/npcs.json'), catalog, affixes),
    combat = new SourceCombat(monsters, maps, {
      now: () => clock,
      rng,
      characters,
      ground,
      bank,
      maxLevel: 80,
      catalog,
    });
  const session = {
    character: {classId: 1, experience: 0},
    inventory: {capacity: 20, level: 1, items: []},
    gender: 0,
    sprite: 1,
    state: {mapId: 61, x: 5, y: 5, direction: 0},
  };
  characters.apply(session, {initialize: true});
  // A one-player live roster (the server passes its LiveServer here).
  combat.shareWorld({
    players: () => ({1: session}),
    slot: s => (s === session ? 1 : null),
    clients: new Map(),
  });
  return {combat, session, maps, ground, characters, setClock: n => (clock = n)};
}
test('source facade melee uses real monster death source instead of the old encounter translation', () => {
  const f = fixture(() => 0.99);
  Object.assign(f.session.state, {mapId: 30, x: 4, y: 4, direction: 3});
  const map = f.maps.get(30);
  f.combat.advance(f.session, map);
  const state = f.session.combat.maps[30],
    m = f.combat.simulation.spawn(map, state, 20, 1, 5, 4);
  m.hp = 1;
  f.combat.sync(f.combat.context(f.session));
  const r = f.combat.attack(f.session, map, m.instanceId);
  assert.equal(r.event, 'kill');
  assert.equal(state.monsters.length, 0);
  assert.equal(f.session.character.experience, monsters.monsters.find(m => m.id === 1).experience);
  assert.equal(f.session.combat.nextAttack, 1850);
  assert.ok(f.session.combat.sourceReceipts.some(r => r.some(s => s.name.toUpperCase() === 'RAREDROP')));
});
test('source facade projectile impact uses source concentration, death source and real actor slot20', () => {
  const f = fixture(() => 0.99);
  Object.assign(f.session.state, {mapId: 30, x: 4, y: 4, direction: 3});
  const map = f.maps.get(30);
  f.combat.advance(f.session, map);
  const m = f.combat.simulation.spawn(map, f.session.combat.maps[30], 20, 1, 5, 4);
  m.hp = 1;
  f.combat.sync(f.combat.context(f.session));
  const r = f.combat.magicHit(f.session, map, m, 1);
  assert.equal(r.event, 'kill');
  assert.equal(f.session.combat.maps[30].monsters.length, 0);
  assert.equal(f.session.combat.nextAttack, 0);
  assert.ok(f.session.combat.sourceReceipts.some(r => r.some(s => s.name.toUpperCase() === 'RAREDROP')));
});
test('authoritative source facade dispatches the original watcher timer on its player frame', () => {
  const f = fixture(() => 0.99);
  f.session.state.mapId = 2117;
  const map = f.maps.get(2117);
  f.combat.advance(f.session, map);
  const c = f.combat.context(f.session);
  f.combat.invoke(c, 'MONSTERDIE406', [1]);
  f.combat.sync(c);
  const due = f.session.combat.runtimeTimers.find(Boolean).due;
  f.setClock(due);
  f.combat.advance(f.session, map);
  assert.equal(f.session.combat.maps[2117].monsters.filter(m => m.monsterId === 406).length, 1);
  assert.equal(f.session.combat.runtimeTimers.filter(Boolean).length, 0);
  f.combat.advance(f.session, map);
  assert.equal(f.session.combat.maps[2117].monsters.filter(m => m.monsterId === 406).length, 1);
});
test('facade lethal AI damage enters original death and resurrects through original map lifecycle', () => {
  const f = fixture(() => 0.99);
  Object.assign(f.session.state, {mapId: 30, x: 4, y: 4, hp: 1});
  const map = f.maps.get(30);
  f.combat.advance(f.session, map);
  const m = f.combat.simulation.spawn(map, f.session.combat.maps[30], 20, 1, 5, 4);
  m.target = 1;
  f.setClock(1050);
  const hit = f.combat.advance(f.session, map);
  assert.equal(f.session.state.hp, 0);
  assert.ok(f.session.death);
  assert.equal(hit.monsterAttacks[0].outcome, 'death');
  const due = f.session.death.respawnAt;
  f.setClock(due);
  f.combat.advance(f.session, map);
  assert.ok(f.session.death);
  f.setClock(due + 2000);
  const r = f.combat.advance(f.session, map);
  assert.equal(r.event, 'resurrect');
  assert.equal(f.session.death, undefined);
  assert.ok(f.session.state.hp > 0);
  assert.notEqual(f.session.state.mapId, 30);
  assert.deepEqual(f.session.combat.maps[30].occupants, []);
  assert.deepEqual(f.session.combat.maps[f.session.state.mapId].occupants, [1]);
});
test('source movement acquires numeric targets and retains map cache and player timer across exits', () => {
  const f = fixture(() => 0.99),
    map = f.maps.get(61);
  f.combat.advance(f.session, map);
  const state = f.session.combat.maps[61],
    m = f.combat.simulation.spawn(map, state, 20, 5, 5, 4);
  f.combat.sync(f.combat.context(f.session));
  assert.equal(f.combat.playerMoved(f.session, map), true);
  assert.equal(m.target, 1);
  assert.equal(m.targetIsMonster, false);
  Object.assign(f.session.state, {mapId: 119, x: 4, y: 4});
  f.setClock(2900);
  f.combat.playerMoved(f.session, f.maps.get(119));
  assert.equal(f.session.combat.maps[61], state);
  assert.equal(m.target, 0);
  assert.deepEqual(state.occupants, []);
  assert.equal(f.session.combat.playerTick, 1000);
  f.session.state.mapId = 61;
  f.setClock(3000);
  f.combat.playerMoved(f.session, map);
  assert.equal(state.monsters[0].instanceId, m.instanceId);
  assert.deepEqual(state.occupants, [1]);
});
test('an external move leaves the old area (by area, not a rewound position) and keeps part-handler state changes', () => {
  const f = fixture(() => 0.99);
  f.combat.advance(f.session, f.maps.get(61));
  let observed;
  const part = f.combat.services.part.bind(f.combat.services);
  f.combat.services.part = (c, p, caps, area) => {
    observed = area;
    part(c, p, caps, area);
    c.session.state.hp = 1;
  };
  Object.assign(f.session.state, {mapId: 119, x: 2, y: 3, direction: 1});
  f.combat.playerMoved(f.session, f.maps.get(119));
  assert.equal(observed.id, 61, "the area left is the old map's");
  assert.equal(f.session.state.hp, 1);
  assert.deepEqual(
    [f.session.state.mapId, f.session.state.x, f.session.state.y, f.session.state.direction],
    [119, 2, 3, 1],
  );
});
test('unchanged MONSTERDIE230 can reset an unloaded source slot without poisoning the facade cache', () => {
  const f = fixture(() => 0.99);
  f.session.state.mapId = 30;
  f.combat.advance(f.session, f.maps.get(30));
  const c = f.combat.context(f.session);
  f.combat.invoke(c, 'MONSTERDIE230', [1]);
  f.combat.sync(c);
  assert.equal(f.maps.has(1489), false);
  assert.ok(f.session.combat.maps[1489]);
  assert.equal(f.combat.validate(f.session.combat), true);
  assert.equal(f.session.state.mapId, 1315);
  f.setClock(1050);
  assert.equal(f.combat.advance(f.session, f.maps.get(1315)).ok, true);
  assert.equal(f.combat.supported(f.session, {id: 1489}), false);
});
test('source engine requires an explicit legacy appearance instead of inventing gender for sprite hooks', () => {
  const f = fixture();
  delete f.session.gender;
  delete f.session.sprite;
  const r = f.combat.advance(f.session, f.maps.get(61));
  assert.equal(r.ok, false);
  assert.match(r.message, /appearance/i);
  assert.equal(f.session.combat, undefined);
  assert.equal(f.session.gender, undefined);
});
test('source tile-death adapter uses the same unchanged player-death pipeline as monster lethals', () => {
  const f = fixture(() => 0.99);
  f.session.state.mapId = 30;
  f.combat.advance(f.session, f.maps.get(30));
  const r = f.combat.killPlayer(f.session, f.maps.get(30), {x: 6, y: 4, direction: 3});
  assert.equal(r.ok, true);
  assert.equal(r.event, 'death');
  assert.equal(f.session.state.hp, 0);
  assert.equal(f.session.death.respawnAt, 7000);
  assert.equal(f.session.inventory.items.length, 0);
  assert.ok(f.session.combat.sourceReceipts.some(r => r.some(s => s.name.toUpperCase() === 'PLAYERDIE')));
});
test('authoritative source facade initializes a general world runtime and consumes original mixed spawn data', () => {
  const f = fixture(),
    map = f.maps.get(61);
  assert.equal(f.combat.supported(f.session, map), true);
  f.combat.advance(f.session, map);
  f.setClock(1050);
  f.combat.advance(f.session, map);
  const view = f.combat.describe(f.session, map);
  assert.equal(view.supported, true);
  assert.ok(view.monsters.some(m => m.monsterId === 5));
  assert.ok(view.monsters.some(m => m.monsterId === 54));
  assert.equal(f.combat.validate(f.session.combat), true);
  assert.deepEqual(f.session.combat.maps[61].occupants, [1]);
});
