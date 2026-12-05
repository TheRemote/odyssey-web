import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SourceCombat} from '../../game/combat/combat.mjs';
import {SourceCharacters} from '../../game/players/characters.mjs';
import {GroundItems} from '../../game/items/ground-rules.mjs';
import {Affixes} from '../../game/items/affixes.mjs';
import {Bank} from '../../game/npcs/bank.mjs';
import {ScriptRuntime} from '../../game/scripting/runtime.mjs';
const load = p => JSON.parse(readFileSync(new URL('../../' + p, import.meta.url)));
function fixture() {
  let clock = 1000,
    rolls = [];
  const rng = () => (rolls.length ? rolls.shift() : 0.99),
    catalog = load('data/game/catalog.json'),
    affixes = new Affixes(load('data/game/extended-catalog.json'));
  const characters = new SourceCharacters(load('data/game/character-config.json'), catalog, affixes),
    ground = new GroundItems(catalog, {affixes, rng, now: () => clock});
  const maps = new Map(
    [1, 8, 30, 119, 677, 1427, 1799].map(id => [
      id,
      load(`data/source/game/maps/map_${String(id).padStart(4, '0')}.json`),
    ]),
  );
  const combat = new SourceCombat(load('data/game/monsters.json'), maps, {
    characters,
    ground,
    catalog,
    rng,
    now: () => clock,
    bank: new Bank(load('data/game/npcs.json'), catalog, affixes),
  });
  const players = [0, 1].map(i => {
    const s = {
      character: {classId: 1, experience: 0},
      inventory: {capacity: 20, level: 1, items: []},
      gender: 0,
      sprite: 1,
      state: {mapId: 30, x: 5 + i, y: 5, direction: 0},
    };
    characters.apply(s, {initialize: true});
    return s;
  });
  combat.sharedGround.now = () => clock;
  combat.shareWorld({players: () => ({1: players[0], 2: players[1]}), slot: s => players.indexOf(s) + 1});
  combat.advanceFrame(players, clock);
  return {combat, maps, players, setRolls: r => (rolls = r.slice()), setClock: t => (clock = t)};
}

test('unchanged MONSTERDIE1/RareDrop creates shared rare loot without erasing the ordinary kill drop', () => {
  const f = fixture(),
    [a, b] = f.players,
    map = f.maps.get(30);
  const actor = f.combat.simulation.spawn(map, f.combat.shared.maps[30], 0, 1, 5, 4);
  actor.hp = 1;
  // Synthetic deterministic branch fixture, NOT an earned rarity claim:
  // hit, ordinary loot slot, ordinary expiry, original Random(20000), rare expiry.
  f.setRolls([0.99, 0, 0.5, 0, 0.5]);
  const result = f.combat.attack(a, map, actor.instanceId);
  assert.equal(result.event, 'kill');
  const drops = f.combat.shared.ground.list(map).filter(i => !i.mapGround);
  assert.equal(drops.length, 2, 'ordinary gold and original scripted rare must coexist in the shared map');
  assert.deepEqual(
    drops.map(i => i.objectId),
    [6, 356],
  );
  assert.equal(drops[1].value, 500);
  assert.deepEqual(
    [drops[1].x, drops[1].y],
    [5, 5],
    'original PRIMARY-attribute fallback places rare on the player',
  );
  assert.equal(a.groundLoot, undefined, 'scripted loot cannot be stranded in the killer record');
  assert.equal(b.groundLoot, undefined);
  const receipts = a.combat.sourceReceipts.flat();
  // The executed sources are the world corpus's (RAREDROP is converted to world coordinates).
  const corpus = new Map(
    JSON.parse(readFileSync(new URL('../../data/game/scripts.json', import.meta.url))).rows.map(r => [
      r.name.toUpperCase(),
      r.sourceSha256,
    ]),
  );
  for (const name of ['MONSTERDIE1', 'RAREDROP'])
    assert.ok(
      receipts.some(r => r.name.toUpperCase() === name && r.sourceSha256 === corpus.get(name)),
      name,
    );
});

function run(f, source, {fail = false} = {}) {
  const scripts = f.combat.scripts.runtime,
    bindings = new Map(scripts.registry);
  if (fail)
    bindings.set('GETPLAYERLEVEL', () => {
      throw new Error('Injected post-spawn failure');
    });
  const runtime = new ScriptRuntime(
    {
      rows: [...scripts.rows.values(), {name: 'SHARED_GROUND_FIXTURE', source}],
      natives: [...scripts.natives.values()],
      constants: Object.fromEntries(scripts.constants),
    },
    bindings,
  );
  const c = f.combat.context(f.players[0]),
    result = runtime.execute('SHARED_GROUND_FIXTURE', c);
  f.combat.sync(c);
  return result;
}

test('source ground readers address shared remote native slots rather than the invoking player record', () => {
  const f = fixture();
  assert.equal(run(f, 'Function Main() As Long\nMain=SpawnObject(1427,6,17,1,3)\nEnd Function').value, -1);
  for (const [name, value] of [
    ['GetObjNum', 6],
    ['GetObjX', 1],
    ['GetObjY', 3],
    ['GetObjVal', 17],
  ]) {
    assert.equal(run(f, `Function Main() As Long\nMain=${name}(1427,0)\nEnd Function`).value, value, name);
  }
  assert.equal(f.players[0].groundLoot, undefined);
  assert.equal(f.players[1].groundLoot, undefined);
});

test('DestroyObject erases shared slots without rewards, preserves empty coordinates, and rolls back on a later error', () => {
  const f = fixture(),
    map = f.maps.get(1427);
  run(f, 'Sub Main()\nSpawnObject(1427,6,17,1,3)\nEnd Sub');
  const before = structuredClone(f.combat.shared.ground.maps);
  assert.throws(
    () =>
      run(f, 'Function Main() As Long\nDestroyObject(1427,0)\nMain=GetPlayerLevel(1)\nEnd Function', {
        fail: true,
      }),
    /Injected post-spawn failure/,
  );
  assert.deepEqual(f.combat.shared.ground.maps, before);
  assert.equal(run(f, 'Sub Main()\nDestroyObject(1427,0)\nEnd Sub').value, 0);
  assert.equal(f.combat.shared.ground.list(map).filter(i => !i.mapGround).length, 0);
  for (const [native, value] of [
    ['GetObjNum', 0],
    ['GetObjVal', 0],
    ['GetObjX', 1],
    ['GetObjY', 3],
  ])
    assert.equal(run(f, `Function Main() As Long\nMain=${native}(1427,0)\nEnd Function`).value, value);
  assert.equal(f.players[0].character.experience, 0);
  assert.equal(f.players[0].inventory.items.length, 0);
  const spawned = f.combat.shared.ground.drop(map, {objectId: 6, value: 5, x: 2, y: 4});
  assert.equal(spawned.item.slot, 0);
  assert.equal(spawned.item.id, 2, 'public identity remains monotonic when a native slot is reused');
});

test('unchanged warpitems reads, respawns and destroys shared native slots without duplicating retained empty coordinates', () => {
  const f = fixture(),
    map = f.maps.get(1799);
  assert.equal(f.combat.shared.ground.drop(map, {objectId: 6, value: 9, x: 1, y: 5}).ok, true);
  let c = f.combat.context(f.players[0]);
  f.combat.invoke(c, 'warpitems', []);
  let items = f.combat.shared.ground.list(map).filter(i => !i.mapGround);
  assert.equal(items.length, 1);
  assert.deepEqual([items[0].objectId, items[0].value, items[0].x, items[0].y], [6, 9, 4, 0]);
  assert.equal(f.combat.shared.ground.slot(map, 0).objectId, 0);
  assert.equal(f.combat.shared.ground.slot(map, 0).x, 1);
  c = f.combat.context(f.players[1]);
  f.combat.invoke(c, 'warpitems', []);
  items = f.combat.shared.ground.list(map).filter(i => !i.mapGround);
  assert.equal(items.length, 1);
  assert.equal(items[0].value, 9);
  assert.ok(
    f.players[0].combat.sourceReceipts
      .flat()
      .some(
        r =>
          r.name.toUpperCase() === 'WARPITEMS' &&
          r.sourceSha256 === '91ab561419bbf3b6e818a837821807739940a07498658921c565ad339f50583f',
      ),
  );
});

test('a script error after SpawnObject leaves no shared or per-player item through external aliases', () => {
  const f = fixture(),
    before = structuredClone(f.combat.shared.ground.maps),
    a = f.players[0],
    bag = a.inventory.items;
  assert.throws(
    () =>
      run(f, 'Function Main() As Long\nSpawnObject(1427,6,17,1,3)\nMain=GetPlayerLevel(1)\nEnd Function', {
        fail: true,
      }),
    /Injected post-spawn failure/,
  );
  assert.deepEqual(f.combat.shared.ground.maps, before);
  assert.deepEqual(bag, []);
  assert.equal(a.groundLoot, undefined);
  assert.equal(run(f, 'Function Main() As Long\nMain=SpawnObject(1427,6,17,1,3)\nEnd Function').value, -1);
  const items = f.combat.shared.ground.list(f.maps.get(1427)).filter(i => !i.mapGround);
  assert.equal(items.length, 1);
  assert.equal(items[0].value, 17);
});

test('script-native lethal attacks stage ordinary and scripted loot rather than leaking either on later failure', () => {
  for (const native of ['AttackMonster', 'MagicAttackMonster']) {
    const f = fixture(),
      map = f.maps.get(30),
      actor = f.combat.simulation.spawn(map, f.combat.shared.maps[30], 0, 1, 5, 4);
    actor.hp = 1;
    assert.throws(
      () =>
        run(f, `Function Main() As Long\nMain=${native}(1,0,255)\nMain=GetPlayerLevel(1)\nEnd Function`, {
          fail: true,
        }),
      /Injected post-spawn failure/,
    );
    assert.equal(actor.hp, 1);
    assert.equal(actor.monsterId, 1);
    assert.equal(f.players[0].character.experience, 0);
    assert.equal(f.combat.shared.ground.list(map).filter(i => !i.mapGround).length, 0);
    assert.equal(run(f, `Function Main() As Long\nMain=${native}(1,0,255)\nEnd Function`).value, -1);
    assert.equal(f.combat.shared.ground.list(map).filter(i => !i.mapGround).length, 1);
  }
});

test('unchanged timer helper creates remote shared loot and publishes only through successful frame completion', () => {
  const f = fixture(),
    a = f.players[0];
  a.combat.runtimeTimers[0] = {due: 3000, name: 'dodgeballspawn2', player: 1};
  f.setClock(3000);
  f.combat.advanceFrame(f.players, 3000);
  const items = f.combat.shared.ground.list(f.maps.get(1427)).filter(i => !i.mapGround);
  assert.equal(items.length, 1);
  assert.deepEqual([items[0].objectId, items[0].x, items[0].y], [362, 1, 3]);
  assert.equal(a.combat.runtimeTimers[0], null);
  assert.equal(a.groundLoot, undefined);
  assert.ok(
    a.combat.sourceReceipts
      .flat()
      .some(
        r =>
          r.name.toUpperCase() === 'DODGEBALLSPAWN2' &&
          r.sourceSha256 === 'e708d28e76e8dfe9b64cbab4da76007246b495b8017d622b955dba6a1323af0c',
      ),
  );
});

test('SpawnObject uses the combined shared capacity and returns original zero when all eighty dynamic slots are occupied', () => {
  const f = fixture(),
    map = f.maps.get(1427);
  // (Wine, not gold: gold dropped on gold joins the pile instead of taking a slot.)
  for (let i = 0; i < 80; i++)
    assert.equal(f.combat.shared.ground.drop(map, {objectId: 7, value: 1, x: 1, y: 3}).ok, true);
  const next = f.combat.shared.ground.maps.get(1427).nextId;
  assert.equal(run(f, 'Function Main() As Long\nMain=SpawnObject(1427,6,17,1,3)\nEnd Function').value, 0);
  assert.equal(f.combat.shared.ground.maps.get(1427).nextId, next);
  assert.equal(f.combat.shared.ground.list(map).filter(i => !i.mapGround).length, 80);
});
