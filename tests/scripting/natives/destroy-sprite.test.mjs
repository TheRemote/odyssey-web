// Synthetic owned contexts; no live item deletion, grants or hook authorization.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../../game/scripting/runtime.mjs';
import {scriptRuntime} from '../../../game/scripting/library.mjs';
import {GroundItems} from '../../../game/items/ground-rules.mjs';
const load = p => JSON.parse(readFileSync(p)),
  corpus = load('data/game/scripts.json'),
  catalog = load('data/game/catalog.json');
function fixture(id = 206) {
  const map = load(`data/source/game/maps/map_${String(id).padStart(4, '0')}.json`),
    ground = new GroundItems(catalog, {now: () => 1000, resetTime: 300000});
  const c = {
    playerId: 1,
    mapId: id,
    parameters: [1, 0, 0, 0, 0, 0],
    now: 1000,
    randomValues: [0.5, 0.5, 0.5],
    session: {
      state: {mapId: id, x: 5, y: 5, direction: 1, hp: 20},
      inventory: {capacity: 20, level: 1, items: []},
      sprite: 255,
      status: 9,
      character: {classId: 1, experience: 0},
      gender: 0,
      guild: 0,
    },
  };
  const options = {maps: new Map([[id, map]]), ground};
  return {c, map, ground, options, registry: createGameRegistry(catalog, options)};
}
function run(body, f) {
  return new ScriptRuntime(
    {
      ...corpus,
      rows: [
        {name: 'test-only-destroy-sprite', source: `Function Main(p As Long) As Long\n${body}\nEnd Function`},
      ],
    },
    f.registry,
  ).execute('test-only-destroy-sprite', f.c);
}
function rollback(body, f, re) {
  const before = structuredClone(f.c),
    s = f.c.session,
    bag = s.inventory.items,
    state = s.state,
    loot = s.groundLoot?.items,
    collected = s.collected;
  assert.throws(() => run(body, f), re);
  assert.deepEqual(f.c, before);
  assert.deepEqual(s, before.session);
  assert.deepEqual(bag, before.session.inventory.items);
  assert.deepEqual(state, before.session.state);
  assert.deepEqual(loot, before.session.groundLoot?.items);
  assert.deepEqual(collected, before.session.collected);
}
test('GetPlayerSprite returns the shown signed Integer appearance (override, else guild uniform, else the stored look) without enforcing setter bounds', () => {
  for (const sprite of [-32768, -1, 0, 1, 255, 643, 644, 32767]) {
    const f = fixture();
    f.c.session.sprite = sprite;
    const before = structuredClone(f.c);
    assert.equal(run('Main = GetPlayerSprite(p)', f).value, sprite);
    assert.deepEqual(f.c, before);
  }
  const f = fixture();
  assert.equal(run('SetPlayerSprite(p,17)\nMain = GetPlayerSprite(p)', f).value, 17);
  assert.equal(f.c.session.spriteOverride, 17);
  delete f.c.session.spriteOverride;
  for (const p of [0, 81]) assert.equal(run(`Main = GetPlayerSprite(${p})`, f).value, 0);
  rollback('Main = GetPlayerSprite(2)', f, /authority/);
  for (const sprite of [undefined, null, -32769, 32768, 1.5, '255', true]) {
    f.c.session.sprite = sprite;
    rollback('Main = GetPlayerSprite(p)', f, /sprite.*context/i);
  }
});
