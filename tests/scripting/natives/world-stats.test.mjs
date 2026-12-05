// Synthetic Byte/world-capability tests; no invented saved character stats.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../../game/scripting/runtime.mjs';
import {scriptRuntime} from '../../../game/scripting/library.mjs';
const corpus = JSON.parse(readFileSync('data/game/scripts.json'));
const catalog = JSON.parse(readFileSync('data/game/catalog.json'));
const world = JSON.parse(readFileSync('data/game/character-config.json')).world;
const context = () => ({
  playerId: 1,
  parameters: [1, 0, 0, 0, 0, 0],
  session: {
    stats: {endurance: 99, intelligence: 99, concentration: 99, wisdom: 99, constitution: 99},
    inventory: {
      level: 1,
      items: [{slot: 1, objectId: 48, value: 0, quantity: 1, durability: null, equipped: false}],
    },
  },
});
function run(name, c, registry, consume = false) {
  return new ScriptRuntime(
    {
      ...corpus,
      rows: [
        {
          name: 'test-only-world-stat',
          source: `Function Main(p As Long) As Long\n${consume ? 'TakeObj(p, 48, 1)\n' : ''}Main = ${name}(p)\nEnd Function`,
        },
      ],
    },
    registry,
  ).execute('test-only-world-stat', c);
}
function checkWorldStat(name, field) {
  test(`${name} reads the live world Byte (editable World options) with authority, bounds and alias-safe rollback`, () => {
    for (const value of [0, 1, 255]) {
      const config = {...world, [field]: 99},
        registry = createGameRegistry(catalog, {world: config});
      config[field] = value;
      const c = context(),
        before = structuredClone(c);
      assert.equal(run(name, c, registry).value, value);
      assert.deepEqual(c, before);
    }
    const configured = context(),
      beforeConfigured = structuredClone(configured);
    assert.equal(run(name, configured, scriptRuntime.registry).value, world[field]);
    assert.deepEqual(configured, beforeConfigured);
    for (const config of [
      null,
      {},
      {[field]: undefined},
      {[field]: null},
      {[field]: -1},
      {[field]: 256},
      {[field]: 1.5},
      {[field]: '8'},
      {[field]: true},
    ]) {
      const c = context(),
        before = structuredClone(c),
        bagAlias = c.session.inventory.items;
      assert.throws(
        () => run(name, c, createGameRegistry(catalog, {world: config}), true),
        /world stat context/i,
      );
      assert.deepEqual(c, before);
      assert.deepEqual(bagAlias, before.session.inventory.items);
    }
    const c = context();
    c.parameters[0] = 2;
    const before = structuredClone(c);
    assert.throws(() => run(name, c, createGameRegistry(catalog, {world})), /authority/);
    assert.deepEqual(c, before);
  });
}
checkWorldStat('GetPlayerEndurance', 'StatEndurance');
checkWorldStat('GetPlayerIntelligence', 'StatIntelligence');
checkWorldStat('GetPlayerConcentration', 'StatConcentration');
checkWorldStat('GetPlayerWisdom', 'StatWisdom');
checkWorldStat('GetPlayerConstitution', 'StatConstitution');
// Original map 231 is the corner block of world map 93 (docs/world-merge.md): map231_9_7 is MAP93_9_7.
test('unchanged crevice source performs a real cross-map miss warp and a same-map success warp, then stops', () => {
  const miss = context();
  miss.mapId = 93;
  miss.randomValues = [0.1];
  miss.randomIndex = 0;
  miss.session.state = {
    mapId: 93,
    x: 9,
    y: 7,
    direction: 2,
    hp: 30,
    maxHp: 40,
    mana: 15,
    maxMana: 30,
    energy: 20,
    maxEnergy: 25,
  };
  const m = scriptRuntime.execute('MAP93_9_7', miss);
  assert.equal(m.value, 1);
  assert.equal(miss.session.state.mapId, 232);
  assert.equal(miss.session.state.x, 6);
  assert.equal(miss.session.state.y, 10);
  assert.equal(miss.session.state.hp, 1);
  assert.equal(miss.session.state.energy, 1);
  assert.ok(m.messages.some(x => x.text.startsWith('You attempt to jump the crevice but miss')));
  const win = context();
  win.mapId = 93;
  win.randomValues = [0.9];
  win.randomIndex = 0;
  win.session.state = {
    mapId: 93,
    x: 9,
    y: 7,
    direction: 2,
    hp: 30,
    maxHp: 40,
    mana: 15,
    maxMana: 30,
    energy: 20,
    maxEnergy: 25,
  };
  const w = scriptRuntime.execute('MAP93_9_7', win);
  assert.equal(w.value, 1);
  assert.equal(win.session.state.mapId, 93);
  assert.equal(win.session.state.x, 7);
  assert.equal(win.session.state.y, 7);
  assert.equal(win.session.state.hp, 30);
  assert.equal(win.session.state.energy, 20);
  assert.ok(w.messages.some(x => x.text.startsWith('You attempt to jump the crevice and make it across')));
});
