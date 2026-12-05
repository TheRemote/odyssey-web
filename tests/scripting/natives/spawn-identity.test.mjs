// Test-only owned contexts, not live grants or multiplayer authorization.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../../game/scripting/runtime.mjs';
import {GroundItems} from '../../../game/items/ground-rules.mjs';
import {scriptRuntime} from '../../../game/scripting/library.mjs';
const load = p => JSON.parse(readFileSync(p)),
  catalog = load('data/game/catalog.json'),
  monsterCatalog = load('data/game/monsters.json');
function fixture() {
  const map = load('data/source/game/maps/map_0020.json');
  const c = {
    playerId: 1,
    mapId: 20,
    parameters: [1, 0, 0, 0, 0, 0],
    now: 1000,
    randomValues: [0.75, 0.5, 0.25],
    session: {
      state: {mapId: 20, x: 5, y: 5, hp: 20},
      character: {classId: 1},
      gender: 0,
      guild: 0,
      inventory: {items: []},
      combat: {mapId: 20, serial: 0, monsters: []},
    },
  };
  return {
    c,
    map,
    options: {
      maps: new Map([[20, map]]),
      monsterCatalog,
      ground: new GroundItems(catalog, {resetTime: 300000, now: () => 1000}),
      guilds: new Map([
        [42, {sprite: 17}],
        [43, {sprite: 0}],
      ]),
    },
  };
}
function run(body, f) {
  return new ScriptRuntime(
    {
      ...load('data/game/scripts.json'),
      rows: [{name: 'synthetic', source: `Function Main(p As Long) As Long\n${body}\nEnd Function`}],
    },
    createGameRegistry(catalog, f.options),
  ).execute('synthetic', f.c);
}
function rollback(body, f, re) {
  const before = structuredClone(f.c),
    s = f.c.session;
  assert.throws(() => run(body, f), re);
  assert.deepEqual(f.c, before);
  assert.deepEqual(s, before.session);
}
test('SpawnMonster allocates first live slot with source HP, direction and timers; rolls back on later failure', () => {
  const f = fixture();
  assert.equal(run('Main = SpawnMonster(20,248,5,5)', f).value, 1);
  const m = f.c.session.combat.monsters[0];
  assert.equal(m.index, 0);
  assert.equal(m.monsterId, 248);
  assert.equal(m.hp, monsterCatalog.monsters.find(m => m.id === 248).hp);
  assert.equal(m.direction, 3);
  assert.equal(m.target, false);
  assert.equal(m.moveTimer, 0);
  assert.equal(m.attackTimer, 0);
  assert.equal(run('Main = GetMonsterType(20,0)', f).value, 248);
  assert.equal(run('Main = SpawnMonster(0,248,5,5)', f).value, 0);
  rollback('SpawnMonster(20,248,4,4)\nMain = ReadIniInt("x","x","x",0)', f, /Unsupported native/);
});
test('SetPlayerSprite shows explicit sprites through the override and 0 restores the guild uniform or class/gender look, with atomic rollback', () => {
  const f = fixture();
  const shown = () => run('Main = GetPlayerSprite(p)', f).value;
  run('SetPlayerSprite(p,0)', f);
  assert.equal(f.c.session.sprite, 1, 'class 1, gender 0');
  run('SetPlayerSprite(p,643)', f);
  assert.equal(f.c.session.spriteOverride, 643);
  assert.equal(f.c.session.sprite, 1, 'the stored class look is kept');
  assert.equal(shown(), 643);
  run('SetPlayerSprite(p,644)', f);
  assert.equal(shown(), 643, 'out of range is ignored');
  run('SetPlayerSprite(p,0)', f);
  assert.equal(f.c.session.spriteOverride, undefined);
  assert.equal(f.c.session.sprite, 1);
  f.c.session.gender = 1;
  run('SetPlayerSprite(p,0)', f);
  assert.equal(f.c.session.sprite, 2);
  f.c.session.guild = 42;
  run('SetPlayerSprite(p,0)', f);
  assert.equal(shown(), 17, 'guild uniform');
  assert.equal(f.c.session.sprite, 2);
  f.c.session.guild = 44;
  run('SetPlayerSprite(p,0)', f);
  assert.equal(shown(), 2, 'unused guild 44 has Sprite 0: class/gender look');
  rollback('SetPlayerSprite(p,5)\nMain = ReadIniInt("x","x","x",0)', f, /Unsupported native/);
});
test('SetPlayerGuild changes membership and shows the guild uniform, preserving source leave/no-sprite quirks', () => {
  const f = fixture();
  const shown = () => run('Main = GetPlayerSprite(p)', f).value;
  run('SetPlayerSprite(p,0)', f);
  const look = f.c.session.sprite;
  run('SetPlayerGuild(p,42)', f);
  assert.equal(run('Main = GetPlayerGuild(p)', f).value, 42);
  assert.equal(shown(), 17);
  assert.equal(f.c.session.sprite, look, 'the stored look is kept');
  run('SetPlayerGuild(p,0)', f);
  assert.equal(f.c.session.guild, 0);
  assert.equal(shown(), look, 'leaving takes the uniform off');
  run('SetPlayerGuild(p,256)', f);
  assert.equal(f.c.session.guild, 0);
  run('SetPlayerGuild(p,44)', f);
  assert.equal(f.c.session.guild, 44);
  assert.equal(shown(), look, 'unused guild: Sprite 0 leaves the look unchanged');
  run('SetPlayerGuild(p,0)', f);
  rollback('SetPlayerGuild(p,42)\nMain = ReadIniInt("x","x","x",0)', f, /Unsupported native/);
});
test('GetPlayerAccess reads trusted Byte access and rejects missing or malformed owner context', () => {
  const f = fixture();
  f.c.session.access = 0;
  assert.equal(run('Main = GetPlayerAccess(p)', f).value, 0);
  f.c.session.access = 255;
  assert.equal(run('Main = GetPlayerAccess(p)', f).value, 255);
  assert.equal(run('Main = GetPlayerAccess(81)', f).value, 0);
  rollback('Main = GetPlayerAccess(2)', f, /authority/);
  delete f.c.session.access;
  rollback('Main = GetPlayerAccess(p)', f, /access.*context/i);
  f.c.session.access = 256;
  rollback('Main = GetPlayerAccess(p)', f, /access.*context/i);
});
