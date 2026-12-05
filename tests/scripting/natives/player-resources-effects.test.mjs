// Synthetic conformance contexts for next 25 natives by script count
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../../game/scripting/runtime.mjs';
import {scriptRuntime} from '../../../game/scripting/library.mjs';
import {Affixes} from '../../../game/items/affixes.mjs';
import {FloatTexts} from '../../../public/float-text.mjs';
const load = p => JSON.parse(readFileSync(p));
const corpus = load('data/game/scripts.json'),
  catalog = load('data/game/catalog.json'),
  monsterCatalog = load('data/game/monsters.json');
const affixes = new Affixes(load('data/game/extended-catalog.json'));
function fixture() {
  const map = {
    id: 119,
    name: 'Native conformance map',
    flags: 0,
    tiles: Array.from({length: 144}, (_, n) => ({
      x: n % 12,
      y: Math.floor(n / 12),
      att: 0,
      att2: 0,
      attData: [0, 0, 0, 0],
    })),
  };
  const c = {
    playerId: 1,
    mapId: 119,
    parameters: [1, 0, 0, 0, 0, 0],
    randomValues: [0.5, 0.3, 0.7],
    runtimeTimers: Array(20).fill(null),
    now: 1000,
    session: {
      state: {
        mapId: 119,
        x: 5,
        y: 5,
        direction: 1,
        hp: 20,
        maxHp: 20,
        mana: 10,
        maxMana: 10,
        energy: 10,
        maxEnergy: 10,
        level: 5,
        experience: 0,
        strength: 10,
        endurance: 10,
        intelligence: 10,
        concentration: 10,
        constitution: 10,
        wisdom: 10,
        agility: 10,
      },
      inventory: {
        level: 1,
        items: [
          {slot: 1, objectId: 48, value: 0, quantity: 1, durability: null, equipped: false},
          {slot: 2, objectId: 1, value: 100, quantity: 1, durability: 100, equipped: true, suffix: 2},
        ],
      },
      combat: {
        mapId: 119,
        monsters: [
          {
            index: 2,
            instanceId: '119:1',
            monsterId: 2,
            x: 4,
            y: 6,
            direction: 3,
            hp: 1,
            target: false,
            moveTimer: 0,
            attackTimer: 0,
          },
        ],
      },
    },
  };
  return {
    c,
    map,
    registry: createGameRegistry(catalog, {maps: new Map([[119, map]]), affixes, monsterCatalog}),
  };
}
function run(body, f = fixture()) {
  return new ScriptRuntime(
    {
      ...corpus,
      rows: [{name: 'test-next25', source: `Function Main(p As Long) As Long\n${body}\nEnd Function`}],
    },
    f.registry,
  ).execute('test-next25', f.c);
}
function fails(body, f, pattern) {
  const before = structuredClone(f.c);
  assert.throws(() => run(body, f), pattern);
  assert.deepEqual(f.c, before);
}

test('StrCat concatenates strings with MBSC semantics', () => {
  const f = fixture();
  const r = run('StrCat("Hello"," World")', f);
  assert.equal(r.trace.find(t => t.name === 'StrCat').args.join(''), 'Hello World');
  assert.equal(
    run('StrCat(StrCat("A","B"),"C")', f)
      .trace.filter(t => t.name === 'StrCat')
      .at(-1)
      .args.join(''),
    'ABC',
  );
  fails('StrCat("A","B","C")', f, /arity/);
  assert.equal(
    run('StrCat("", "")', f)
      .trace.find(t => t.name === 'StrCat')
      .args.join(''),
    '',
  );
  fails('StrCat(123,"x")', f, /type/i);
});

test('GetPlayerX reads authoritative X from session state', () => {
  const f = fixture();
  assert.equal(run('Main = GetPlayerX(p)', f).value, 5);
  f.c.session.state.x = 11;
  assert.equal(run('Main = GetPlayerX(p)', f).value, 11);
  const rollback = fixture();
  fails('Main = GetPlayerX(2)', rollback, /authority/);
});

test('GetPlayerY reads authoritative Y from session state', () => {
  const f = fixture();
  assert.equal(run('Main = GetPlayerY(p)', f).value, 5);
  f.c.session.state.y = 0;
  assert.equal(run('Main = GetPlayerY(p)', f).value, 0);
  const rollback = fixture();
  fails('Main = GetPlayerY(2)', rollback, /authority/);
});

test('Timer schedules script with bounded seconds and returns zero', () => {
  const f = fixture();
  const r = run('Main = Timer(p,5,"testscript")', f);
  assert.equal(r.value, 0);
  assert.ok(f.c.runtimeTimers.some(t => t && t.name === 'testscript' && t.due === 6000));
  fails('Main = Timer(2,5,"x")', f, /authority/);
  assert.equal(run('Main = Timer(p,-1,"x")', f).value, 0);
  assert.equal(run('Main = Timer(p,86401,"x")', f).value, 0);
});

test('Str converts number to string with VB semantics', () => {
  const f = fixture();
  assert.equal(run('Str(42)', f).trace.find(t => t.name === 'Str').args[0], 42);
  assert.equal(run('Str(-5)', f).trace.find(t => t.name === 'Str').args[0], -5);
  assert.equal(run('Str(0)', f).trace.find(t => t.name === 'Str').args[0], 0);
});

test('CreatePlayerFloatText emits real map/tile/color/text output', () => {
  const f = fixture(),
    r = run('CreatePlayerFloatText(p,"+5",14)', f);
  assert.deepEqual(r.floatTexts, [{mapId: 119, x: 5, y: 5, text: '+5', color: 14}]);
  assert.equal(run('CreatePlayerFloatText(p,"é",7)', f).floatTexts[0].text, 'é');
  fails('CreatePlayerFloatText(2,"x",7)', f, /authority/);
  fails('CreatePlayerFloatText(p,"x",-1)', f, /float text color/i);
});

test('SetPlayerHP mutates HP with clamp and rolls back on failure', () => {
  const f = fixture();
  f.c.session.state.hp = 5;
  const r = run('Main = SetPlayerHP(p,15)', f);
  assert.equal(r.value, 0);
  assert.equal(f.c.session.state.hp, 15);
  f.c.session.state.hp = 1;
  assert.equal(run('Main = SetPlayerHP(p,255)', f).value, 0);
  assert.equal(f.c.session.state.hp, 255);
  assert.equal(run('Main = SetPlayerHP(p,0)', f).value, 0);
  assert.equal(f.c.session.state.hp, 1);
  const rollback = fixture();
  fails('Main = SetPlayerHP(2,10)', rollback, /authority/);
  fails('Main = SetPlayerHP(p,10)\nMain = ReadIniInt("x","x","x",0)', rollback, /Unsupported native/);
});

test('ResetMap clears map combat and ground state', () => {
  const f = fixture();
  f.c.session.combat.monsters = [
    {
      index: 0,
      instanceId: '119:1',
      monsterId: 2,
      x: 5,
      y: 5,
      direction: 0,
      hp: 10,
      target: false,
      moveTimer: 0,
      attackTimer: 0,
    },
  ];
  f.c.session.groundLoot = {items: [{mapId: 119, slot: 0, x: 5, y: 5, objectId: 48, value: 0, quantity: 1}]};
  const r = run('Main = ResetMap(119)', f);
  assert.equal(r.value, 0);
  assert.deepEqual(f.c.session.combat.monsters, []);
  assert.deepEqual(f.c.session.groundLoot.items, []);
  fails('Main = ResetMap(0)', f, /map.*context/i);
});

test('SetPlayerMana mutates mana with clamp', () => {
  const f = fixture();
  f.c.session.state.mana = 5;
  const r = run('Main = SetPlayerMana(p,15)', f);
  assert.equal(r.value, 0);
  assert.equal(f.c.session.state.mana, 15);
  assert.equal(run('Main = SetPlayerMana(p,0)', f).value, 0);
  assert.equal(f.c.session.state.mana, 0);
  const rollback = fixture();
  fails('Main = SetPlayerMana(2,10)', rollback, /authority/);
});

test('GetPlayerMana reads mana from session state', () => {
  const f = fixture();
  f.c.session.state.mana = 7;
  assert.equal(run('Main = GetPlayerMana(p)', f).value, 7);
  f.c.session.state.mana = 0;
  assert.equal(run('Main = GetPlayerMana(p)', f).value, 0);
  const rollback = fixture();
  fails('Main = GetPlayerMana(2)', rollback, /authority/);
});

test('GetPlayerInvObject reads objectId from bag slot', () => {
  const f = fixture();
  assert.equal(run('Main = GetPlayerInvObject(p,1)', f).value, 48);
  assert.equal(run('Main = GetPlayerInvObject(p,2)', f).value, 0);
  assert.equal(run('Main = GetPlayerInvObject(p,3)', f).value, 0);
  assert.equal(run('Main = GetPlayerInvObject(p,-1)', f).value, 0);
  assert.equal(run('Main = GetPlayerInvObject(p,21)', f).value, 0);
  const rollback = fixture();
  fails('Main = GetPlayerInvObject(2,1)', rollback, /authority/);
});

test('CreateCharacterEffect emits visual effect on player', () => {
  const f = fixture(),
    r = run('CreateCharacterEffect(119,p,5,10,20,1,0)', f);
  assert.deepEqual(r.floatTexts, [
    {mapId: 119, x: 5, y: 5, text: '', color: 5, type: 'character', effect: 20},
  ]);
  fails('Main = CreateCharacterEffect(120,p,1,1,1,1,0)', f, /map.*context/i);
  fails('Main = CreateCharacterEffect(119,2,1,1,1,1,0)', f, /authority/);
});

test('GetPlayerLevel reads level from session state', () => {
  const f = fixture();
  f.c.session.inventory.level = 42;
  assert.equal(run('Main = GetPlayerLevel(p)', f).value, 42);
  const f2 = fixture();
  assert.equal(run('Main = GetPlayerLevel(p)', f2).value, 1);
  const rollback = fixture();
  fails('Main = GetPlayerLevel(2)', rollback, /authority/);
});

test('Divide performs MBSC signed integer division', () => {
  const f = fixture();
  assert.equal(run('Main = Divide(10,3)', f).value, 3);
  assert.equal(run('Main = Divide(-10,3)', f).value, -3);
  assert.equal(run('Main = Divide(10,-3)', f).value, -3);
  assert.equal(run('Main = Divide(-10,-3)', f).value, 3);
  assert.equal(run('Main = Divide(10,0)', f).value, 0);
});

test('SetItemSuffix mutates suffix on bag item', () => {
  const f = fixture();
  f.c.session.inventory.items.push({
    slot: 3,
    objectId: 1,
    value: 100,
    quantity: 1,
    durability: 100,
    equipped: false,
    suffix: 0,
  });
  const r = run('Main = SetItemSuffix(p,3,5)', f);
  assert.equal(r.value, 0);
  assert.equal(f.c.session.inventory.items.find(i => i.slot === 3).suffix, 5);
  const rollback = fixture();
  fails('Main = SetItemSuffix(2,1,5)', rollback, /authority/);
  assert.equal(run('Main = SetItemSuffix(p,99,5)', f).value, 0);
});

test('Abs returns absolute value with LONG_MIN overflow check', () => {
  const f = fixture();
  assert.equal(run('Main = Abs(5)', f).value, 5);
  assert.equal(run('Main = Abs(-5)', f).value, 5);
  assert.equal(run('Main = Abs(0)', f).value, 0);
  assert.throws(() => run('Main = Abs(-2147483648)', f), /Abs LONG overflow/);
  fails('Main = Abs("x")', f, /type/i);
});

test('GetPlayerEnergy reads energy from session state', () => {
  const f = fixture();
  f.c.session.state.energy = 8;
  assert.equal(run('Main = GetPlayerEnergy(p)', f).value, 8);
  const rollback = fixture();
  fails('Main = GetPlayerEnergy(2)', rollback, /authority/);
});

test('GetPlayerEquipped reads equipped item objectId from slot', () => {
  const f = fixture();
  assert.equal(run('Main = GetPlayerEquipped(p,1)', f).value, 1);
  assert.equal(run('Main = GetPlayerEquipped(p,2)', f).value, 0);
  assert.equal(run('Main = GetPlayerEquipped(p,3)', f).value, 0);
  assert.equal(run('Main = GetPlayerEquipped(p,0)', f).value, 0);
  assert.equal(run('Main = GetPlayerEquipped(p,7)', f).value, 0);
  const rollback = fixture();
  fails('Main = GetPlayerEquipped(2,1)', rollback, /authority/);
});

test('SetPlayerEnergy mutates energy with clamp', () => {
  const f = fixture();
  f.c.session.state.energy = 5;
  const r = run('Main = SetPlayerEnergy(p,15)', f);
  assert.equal(r.value, 0);
  assert.equal(f.c.session.state.energy, 15);
  assert.equal(run('Main = SetPlayerEnergy(p,0)', f).value, 0);
  assert.equal(f.c.session.state.energy, 0);
  const rollback = fixture();
  fails('Main = SetPlayerEnergy(2,10)', rollback, /authority/);
});

test('GetPlayerMaxEnergy reads max energy from session state', () => {
  const f = fixture();
  assert.equal(run('Main = GetPlayerMaxEnergy(p)', f).value, 10);
  f.c.session.state.maxEnergy = 100;
  assert.equal(run('Main = GetPlayerMaxEnergy(p)', f).value, 100);
  const rollback = fixture();
  fails('Main = GetPlayerMaxEnergy(2)', rollback, /authority/);
});

test('GetPlayerMaxMana reads max mana from session state', () => {
  const f = fixture();
  assert.equal(run('Main = GetPlayerMaxMana(p)', f).value, 10);
  f.c.session.state.maxMana = 50;
  assert.equal(run('Main = GetPlayerMaxMana(p)', f).value, 50);
  const rollback = fixture();
  fails('Main = GetPlayerMaxMana(2)', rollback, /authority/);
});

test('GetPlayerEndurance reads endurance from session state', () => {
  const f = fixture();
  f.c.session.state.endurance = 15;
  assert.equal(run('Main = GetPlayerEndurance(p)', f).value, 15);
  const rollback = fixture();
  fails('Main = GetPlayerEndurance(2)', rollback, /authority/);
});

test('GetPlayerStrength reads strength from session state', () => {
  const f = fixture();
  f.c.session.state.strength = 12;
  assert.equal(run('Main = GetPlayerStrength(p)', f).value, 12);
  const rollback = fixture();
  fails('Main = GetPlayerStrength(2)', rollback, /authority/);
});
