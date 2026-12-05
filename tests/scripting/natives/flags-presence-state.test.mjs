// Synthetic fixtures; persisted flags tested separately against real save/server code.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../../game/scripting/runtime.mjs';
import {scriptRuntime} from '../../../game/scripting/library.mjs';
import {Bank} from '../../../game/npcs/bank.mjs';
import {Affixes} from '../../../game/items/affixes.mjs';
import {World} from '../../../game/world/movement.mjs';
import {Keys} from '../../../game/items/keys.mjs';
const load = p => JSON.parse(readFileSync(p));
const corpus = load('data/game/scripts.json'),
  catalog = load('data/game/catalog.json'),
  config = load('data/game/character-config.json');
const affixes = new Affixes(load('data/game/extended-catalog.json')),
  bank = new Bank(load('data/game/npcs.json'), catalog, affixes);
function fixture() {
  const map = {
    id: 119,
    name: 'Native fixture',
    flags: 0,
    boot: {map: 677, x: 2, y: 2},
    tiles: Array.from({length: 144}, (_, n) => ({
      x: n % 12,
      y: Math.floor(n / 12),
      att: 0,
      att2: 0,
      attData: [0, 0, 0, 0],
    })),
  };
  const maps = new Map([
    [119, map],
    [1, load('data/source/game/maps/map_0001.json')],
    [677, load('data/source/game/maps/map_0677.json')],
  ]);
  const c = {
    playerId: 1,
    mapId: 119,
    now: 1000,
    parameters: [1, 0, 0, 0, 0, 0],
    session: {
      state: {
        mapId: 119,
        x: 5,
        y: 5,
        direction: 1,
        hp: 20,
        maxHp: 51,
        mana: 10,
        maxMana: 35,
        energy: 10,
        maxEnergy: 41,
      },
      character: {classId: 1, experience: 0},
      inventory: {
        capacity: 20,
        level: 1,
        items: [{slot: 1, objectId: 48, value: 0, quantity: 1, durability: null, equipped: false}],
      },
    },
  };
  return {c, map, maps, registry: createGameRegistry(catalog, {maps, world: config.world, affixes, bank})};
}
function run(body, f = fixture()) {
  return new ScriptRuntime(
    {
      ...corpus,
      rows: [
        {name: 'test-only-twenty-state', source: `Function Main(p As Long) As Long\n${body}\nEnd Function`},
      ],
    },
    f.registry,
  ).execute('test-only-twenty-state', f.c);
}
function fails(body, f, pattern) {
  const before = structuredClone(f.c),
    state = f.c.session.state,
    bag = f.c.session.inventory.items;
  assert.throws(() => run(`TakeObj(p,48,1)\n${body}`, f), pattern);
  assert.deepEqual(f.c, before);
  assert.deepEqual(state, before.session.state);
  assert.deepEqual(bag, before.session.inventory.items);
}
test('GetMaxUsers exposes source capacity80 with parenthesized and bare zero-argument syntax', () => {
  const f = fixture(),
    before = structuredClone(f.c);
  assert.equal(run('Main = GetMaxUsers()', f).value, 80);
  assert.equal(run('Main = GetMaxUsers', f).value, 80);
  assert.deepEqual(f.c, before);
});
test('IsPlaying reports actual isolated-world owner and genuinely unoccupied slots, including dead playing owner', () => {
  const f = fixture();
  assert.equal(run('Main = IsPlaying(1)', f).value, -1);
  for (const id of [0, 2, 80, 81]) assert.equal(run(`Main = IsPlaying(${id})`, f).value, 0);
  f.c.session.state.hp = 0;
  assert.equal(run('Main = IsPlaying(1)', f).value, -1);
  delete f.c.session.state;
  fails('Main = IsPlaying(1)', f, /playing.*context/i);
});
test('GetPlayerFlag reads sparse original0..1000 and never initializes old saves', () => {
  const f = fixture(),
    before = structuredClone(f.c);
  assert.equal(run('Main = GetPlayerFlag(p,0)', f).value, 0);
  assert.deepEqual(f.c, before);
  f.c.session.flags = {0: 7, 1000: 2147483647};
  assert.equal(run('Main = GetPlayerFlag(p,0)', f).value, 7);
  assert.equal(run('Main = GetPlayerFlag(p,1000)', f).value, 2147483647);
  assert.equal(run('Main = GetPlayerFlag(p,1001)', f).value, 0);
  fails('Main = GetPlayerFlag(2,0)', f, /authority/);
  for (const flags of [null, [], {'01': 3}, {1001: 1}, {0: -1}, {0: true}]) {
    f.c.session.flags = flags;
    fails('Main = GetPlayerFlag(p,0)', f, /flag.*context/i);
  }
});
test('SetPlayerFlag writes actual durable player flags, clamps negatives and rolls back aliases', () => {
  const f = fixture();
  run('SetPlayerFlag(p,1000,27)', f);
  assert.deepEqual(f.c.session.flags, {1000: 27});
  assert.equal(run('Main = GetPlayerFlag(p,1000)', f).value, 27);
  const old = fixture();
  run('SetPlayerFlag(p,5,0)', old);
  assert.equal(Object.hasOwn(old.c.session, 'flags'), false);
  run('SetPlayerFlag(p,1000,-7)', f);
  assert.equal(Object.hasOwn(f.c.session, 'flags'), false);
  fails(
    'SetPlayerFlag(p,1,5)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    f,
    /Unsupported native ReadIniInt/,
  );
  const other = fixture();
  assert.equal(run('Main = GetPlayerFlag(p,1)', other).value, 0);
  fails('SetPlayerFlag(2,1,5)', f, /authority/);
});
test('GetItemPrefix reads supported raw bag Byte and excludes equipment', () => {
  const f = fixture();
  f.c.session.inventory.items.push(
    {slot: 2, objectId: 1, value: 100, quantity: 1, durability: 100, equipped: false, prefix: 111},
    {slot: 3, objectId: 1, value: 100, quantity: 1, durability: 100, equipped: true, prefix: 112},
  );
  assert.equal(run('Main = GetItemPrefix(p,2)', f).value, 111);
  assert.equal(run('Main = GetItemPrefix(p,3)', f).value, 0);
  assert.equal(run('Main = GetItemPrefix(p,1)', f).value, 0);
  f.c.session.inventory.items[1].prefix = null;
  fails('Main = GetItemPrefix(p,2)', f, /prefix.*context/i);
  fails('Main = GetItemPrefix(2,2)', fixture(), /authority/);
});
test('GetItemSuffix reads bag Byte and excludes equipped and nonmodifier object types', () => {
  const f = fixture();
  f.c.session.inventory.items.push(
    {slot: 2, objectId: 1, value: 100, quantity: 1, durability: 100, equipped: false, suffix: 9},
    {slot: 3, objectId: 1, value: 100, quantity: 1, durability: 100, equipped: true, suffix: 10},
  );
  assert.equal(run('Main = GetItemSuffix(p,2)', f).value, 9);
  assert.equal(run('Main = GetItemSuffix(p,3)', f).value, 0);
  assert.equal(run('Main = GetItemSuffix(p,1)', f).value, 0);
  f.c.session.inventory.items[1].suffix = null;
  fails('Main = GetItemSuffix(p,2)', f, /suffix.*context/i);
});
test('SetInvObjectVal mutates genuine raw bag value and synchronizes quantity or durability without granting items', () => {
  const f = fixture();
  f.c.session.inventory.items.push(
    {slot: 2, objectId: 1, value: 100, quantity: 1, durability: 100, equipped: false},
    {slot: 3, objectId: 407, value: 5, quantity: 5, durability: null, equipped: false},
  );
  run('SetInvObjectVal(p,2,57)', f);
  assert.equal(f.c.session.inventory.items[1].value, 57);
  assert.equal(f.c.session.inventory.items[1].durability, 57);
  assert.equal(f.c.session.inventory.items[1].quantity, 1);
  run('SetInvObjectVal(p,3,2)', f);
  assert.equal(f.c.session.inventory.items[2].value, 2);
  assert.equal(f.c.session.inventory.items[2].quantity, 2);
  run('SetInvObjectVal(p,2,-1)', f);
  assert.equal(f.c.session.inventory.items[1].value, 57, 'a negative value is ignored');
  run('SetInvObjectVal(p,3,0)', f);
  assert.equal(
    f.c.session.inventory.items.some(i => i.slot === 3),
    false,
    'an emptied stack is used up',
  );
  fails(
    'SetInvObjectVal(p,2,9)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    f,
    /Unsupported native ReadIniInt/,
  );
  const before = structuredClone(f.c);
  run('SetInvObjectVal(p,20,10)', f);
  assert.deepEqual(f.c, before);
});
test('SetPlayerBank updates real balance and preserves bank items, validates old-save initialization and rollback', () => {
  const f = fixture();
  run('SetPlayerBank(p,500)', f);
  assert.deepEqual(f.c.session.bank, {balance: 500, items: [], capacity: 30});
  f.c.session.bank.items = [
    {slot: 1, objectId: 48, value: 0, quantity: 1, durability: null, equipped: false},
  ];
  run('SetPlayerBank(p,2147483647)', f);
  assert.equal(f.c.session.bank.balance, 2147483647);
  assert.equal(f.c.session.bank.items.length, 1);
  run('SetPlayerBank(p,-1)', f);
  assert.equal(f.c.session.bank.balance, 0, 'a saved balance cannot go below 0');
  fails('SetPlayerBank(2,1)', f, /authority/);
  fails(
    'SetPlayerBank(p,9)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    f,
    /Unsupported native ReadIniInt/,
  );
  f.c.session.bank = null;
  fails('SetPlayerBank(p,9)', f, /bank.*context/i);
});
// The Byte clamp of the original; the current value is brought down only when it would be above
// the new maximum (a save can't hold more than the maximum), and is otherwise untouched.
test('SetPlayerMaxHP keeps the source Byte clamp and brings the current value down to it', () => {
  const f = fixture();
  for (const [value, want] of [
    [-1, 1],
    [999, 255],
    [42, 42],
  ]) {
    const before = structuredClone(f.c.session.state);
    run(`SetPlayerMaxHP(p,${value})`, f);
    assert.equal(f.c.session.state.maxHp, want);
    before.hp = Math.min(before.hp, want);
    delete before.maxHp;
    const after = structuredClone(f.c.session.state);
    delete after.maxHp;
    assert.deepEqual(after, before);
  }
  fails(
    'SetPlayerMaxHP(p,9)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    f,
    /Unsupported native ReadIniInt/,
  );
  fails('SetPlayerMaxHP(2,9)', f, /authority/);
});
// The Byte clamp of the original; the current value is brought down only when it would be above
// the new maximum (a save can't hold more than the maximum), and is otherwise untouched.
test('SetPlayerMaxEnergy keeps the source Byte clamp and brings the current value down to it', () => {
  const f = fixture();
  for (const [value, want] of [
    [-1, 1],
    [999, 255],
    [42, 42],
  ]) {
    const before = structuredClone(f.c.session.state);
    run(`SetPlayerMaxEnergy(p,${value})`, f);
    assert.equal(f.c.session.state.maxEnergy, want);
    before.energy = Math.min(before.energy, want);
    delete before.maxEnergy;
    const after = structuredClone(f.c.session.state);
    delete after.maxEnergy;
    assert.deepEqual(after, before);
  }
  fails(
    'SetPlayerMaxEnergy(p,9)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    f,
    /Unsupported native ReadIniInt/,
  );
  fails('SetPlayerMaxEnergy(2,9)', f, /authority/);
});
// The Byte clamp of the original; the current value is brought down only when it would be above
// the new maximum (a save can't hold more than the maximum), and is otherwise untouched.
test('SetPlayerMaxMana keeps the source Byte clamp and brings the current value down to it', () => {
  const f = fixture();
  for (const [value, want] of [
    [-1, 1],
    [999, 255],
    [42, 42],
  ]) {
    const before = structuredClone(f.c.session.state);
    run(`SetPlayerMaxMana(p,${value})`, f);
    assert.equal(f.c.session.state.maxMana, want);
    before.mana = Math.min(before.mana, want);
    delete before.maxMana;
    const after = structuredClone(f.c.session.state);
    delete after.maxMana;
    assert.deepEqual(after, before);
  }
  fails(
    'SetPlayerMaxMana(p,9)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    f,
    /Unsupported native ReadIniInt/,
  );
  fails('SetPlayerMaxMana(2,9)', f, /authority/);
});
test('GetPlayerStamina reads the live world Byte, including zero, not player stats', () => {
  const f = fixture();
  assert.equal(run('Main = GetPlayerStamina(p)', f).value, config.world.StatStamina);
  for (const value of [0, 255]) {
    const world = {StatStamina: 99};
    f.registry = createGameRegistry(catalog, {world});
    world.StatStamina = value;
    assert.equal(run('Main = GetPlayerStamina(p)', f).value, value);
  }
  f.registry = createGameRegistry(catalog, {world: {StatStamina: 256}});
  fails('Main = GetPlayerStamina(p)', f, /world stat context/i);
  f.registry = scriptRuntime.registry;
  assert.equal(run('Main = GetPlayerStamina(p)', f).value, config.world.StatStamina);
});
test('GetBootLocationMap returns raw decoded boot field without inventing a reachable warp destination', () => {
  const f = fixture(),
    value = f.map.boot.map;
  assert.equal(run('Main = GetBootLocationMap(119)', f).value, value);
  f.map.boot.map = 0;
  assert.equal(run('Main = GetBootLocationMap(119)', f).value, 0);
  f.map.boot.map = 65535;
  assert.equal(run('Main = GetBootLocationMap(119)', f).value, 65535);
  f.map.boot.map = '2';
  fails('Main = GetBootLocationMap(119)', f, /boot.*context/i);
  fails('Main = GetBootLocationMap(999)', fixture(), /map.*context/i);
});
test('GetBootLocationX returns raw decoded boot field without inventing a reachable warp destination', () => {
  const f = fixture(),
    value = f.map.boot.x;
  assert.equal(run('Main = GetBootLocationX(119)', f).value, value);
  f.map.boot.x = 0;
  assert.equal(run('Main = GetBootLocationX(119)', f).value, 0);
  f.map.boot.x = 255;
  assert.equal(run('Main = GetBootLocationX(119)', f).value, 255);
  f.map.boot.x = '2';
  fails('Main = GetBootLocationX(119)', f, /boot.*context/i);
  fails('Main = GetBootLocationX(999)', fixture(), /map.*context/i);
});
test('GetBootLocationY returns raw decoded boot field without inventing a reachable warp destination', () => {
  const f = fixture(),
    value = f.map.boot.y;
  assert.equal(run('Main = GetBootLocationY(119)', f).value, value);
  f.map.boot.y = 0;
  assert.equal(run('Main = GetBootLocationY(119)', f).value, 0);
  f.map.boot.y = 255;
  assert.equal(run('Main = GetBootLocationY(119)', f).value, 255);
  f.map.boot.y = '2';
  fails('Main = GetBootLocationY(119)', f, /boot.*context/i);
  fails('Main = GetBootLocationY(999)', fixture(), /map.*context/i);
});
test('unchanged cooldown and debuff4 perform actual flag mutations and recalculation', () => {
  const cooldown = fixture().c;
  cooldown.session.flags = {23: 1, 7: 9};
  scriptRuntime.execute('cooldown', cooldown);
  assert.deepEqual(cooldown.session.flags, {7: 9});
  const debuff = fixture().c;
  debuff.session.flags = {123: 7, 7: 9};
  debuff.session.stats = {physicalAttack: 999};
  const r = scriptRuntime.execute('debuff4', debuff);
  assert.deepEqual(debuff.session.flags, {7: 9});
  assert.match(r.messages[0].text, /normal strength/);
  assert.equal(debuff.session.stats.physicalAttack, config.world.StatStrength);
  const before = structuredClone(debuff),
    again = scriptRuntime.execute('debuff4', debuff);
  assert.deepEqual(again.messages, []);
  assert.deepEqual(debuff, before);
});
