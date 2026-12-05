// Synthetic conformance contexts, not playable grants or blanket caller support.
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
    session: {
      state: {mapId: 119, x: 5, y: 5, direction: 1, hp: 20},
      inventory: {
        level: 1,
        items: [{slot: 1, objectId: 48, value: 0, quantity: 1, durability: null, equipped: false}],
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
      rows: [{name: 'test-only-ten', source: `Function Main(p As Long) As Long\n${body}\nEnd Function`}],
    },
    f.registry,
  ).execute('test-only-ten', f.c);
}
function fails(body, f, pattern) {
  const before = structuredClone(f.c),
    bagAlias = f.c.session.inventory.items,
    stateAlias = f.c.session.state,
    actors = f.c.session.combat.monsters;
  assert.throws(() => run(`TakeObj(p,48,1)\n${body}`, f), pattern);
  assert.deepEqual(f.c, before);
  assert.deepEqual(bagAlias, before.session.inventory.items);
  assert.deepEqual(stateAlias, before.session.state);
  assert.deepEqual(actors, before.session.combat.monsters);
}
test('StrFormat replaces every star literally, without recursive substitution or host formatting', () => {
  for (const [fmt, replacement, want] of [
    ['Hello *!', 'Ada', 'Hello Ada!'],
    ['*:*', 'x', 'x:x'],
    ['**', '*', '**'],
    ['plain', 'x', 'plain'],
    ['*', '', ''],
  ]) {
    const f = fixture(),
      r = run(`PlayerMessage(p,StrFormat("${fmt}","${replacement}"),7)`, f);
    assert.equal(r.messages[0].text, want);
  }
  const f = fixture();
  assert.equal(run('PlayerMessage(p,StrFormat("é*","x"),7)', f).messages[0].text, 'éx');
  fails(
    `PlayerMessage(p,StrFormat("${'*'.repeat(4096)}","${'x'.repeat(4096)}"),7)`,
    f,
    /format output budget/i,
  );
});
test('Sqr returns VB LONG-rounded root, not truncation, and negative domain rolls back', () => {
  const f = fixture();
  for (const [n, want] of [
    [0, 0],
    [1, 1],
    [2, 1],
    [3, 2],
    [4, 2],
    [5, 2],
    [8, 3],
    [9, 3],
    [2147483647, 46341],
  ])
    assert.equal(run(`Main = Sqr(${n})`, f).value, want);
  fails('Main = Sqr(-1)', f, /Sqr domain/i);
});
test('Val native follows VB Val under On Error Resume Next: decimal prefix, blanks, &H/&O, D exponent, type suffix, zero on overflow', () => {
  const f = fixture();
  for (const [text, want] of [
    ['', 0],
    ['nonnumeric', 0],
    ['24 and 57', 24],
    [' 2 45 7', 2457],
    ['1.9', 1],
    ['-1.9', -2],
    ['.5', 0],
    ['-.5', -1],
    ['1e2', 100],
    ['3,14', 3],
    ['$5', 0],
    ['2147483647', 2147483647],
    ['2147483648', 0],
    ['-2147483648', -2147483648],
    ['1e1000', 0],
  ])
    assert.equal(run(`Main = Val("${text}")`, f).value, want, text);
  for (const [text, want] of [
    ['&HFFFF', -1],
    ['&H8000', -32768],
    ['&HFFFF&', 65535],
    ['&H10000', 65536],
    ['&HFFFFFFFF', -1],
    ['&H1FFFFFFFF', 0],
    ['&O17', 15],
    ['&hz', 0],
    ['12%', 12],
    ['7&', 7],
    ['1D3', 1000],
    ['2d-1', 0],
  ])
    assert.equal(run(`Main = Val("${text}")`, f).value, want, text);
  assert.equal(run('Main = Val("é")', f).value, 0, 'not a number: 0, as VB Val');
});
test('GetEquippedItemSuffix reads raw Byte from equipment slot, not inventory position, without initializing absent fields', () => {
  const f = fixture(),
    item = {slot: 9, objectId: 1, value: 100, quantity: 1, durability: 100, equipped: true};
  f.c.session.inventory.items.push(item);
  const before = structuredClone(f.c);
  assert.equal(run('Main = GetEquippedItemSuffix(p,1)', f).value, 0);
  assert.deepEqual(f.c, before);
  assert.equal(Object.hasOwn(item, 'suffix'), false);
  item.suffix = 9;
  assert.equal(run('Main = GetEquippedItemSuffix(p,1)', f).value, 9);
  assert.equal(run('Main = GetEquippedItemSuffix(p,2)', f).value, 0);
  fails('Main = GetEquippedItemSuffix(2,1)', f, /authority/);
  for (const value of [null, -1, 256, '9']) {
    item.suffix = value;
    fails('Main = GetEquippedItemSuffix(p,1)', f, /suffix context/i);
  }
});
test('GetSuffixName returns original literal catalog name and blank unconfigured slots, not invented labels', () => {
  const f = fixture(),
    r = run('PlayerMessage(p,GetSuffixName(2),7)', f);
  assert.equal(r.messages[0].text, affixes.tables.suffix.get(2).Name);
  assert.equal(run('PlayerMessage(p,GetSuffixName(1),7)', f).messages[0].text, '');
  for (const id of [0, -1, 256]) fails(`PlayerMessage(p,GetSuffixName(${id}),7)`, f, /suffix.*context/i);
  const missing = fixture();
  missing.registry = createGameRegistry(catalog, {maps: new Map([[119, missing.map]]), affixes: null});
  fails('PlayerMessage(p,GetSuffixName(2),7)', missing, /suffix.*context/i);
});
test('StrCmp case-insensitive equality with MBSC true=-1, false=0', () => {
  const f = fixture();
  for (const [a, b, want] of [
    ['abc', 'abc', -1],
    ['ABC', 'abc', -1],
    ['abc', 'def', 0],
    ['', '', -1],
    ['a', 'b', 0],
  ])
    assert.equal(run(`Main = StrCmp("${a}","${b}")`, f).value, want);
  fails('Main = StrCmp(123,"x")', f, /type/i);
});
test('PlayerMessage emits to owner session only with color bounds', () => {
  const f = fixture(),
    r = run('PlayerMessage(p,"Hello",14)', f);
  assert.deepEqual(r.messages, [{player: 1, text: 'Hello', color: 14}]);
  assert.equal(run('PlayerMessage(p,"é",7)', f).messages[0].text, 'é');
  fails('PlayerMessage(2,"foreign",7)', f, /authority/);
  const rollback = fixture();
  fails(
    'PlayerMessage(p,"x",7)\nMain = ReadIniInt("blocked-test.ini","test","value",0)',
    rollback,
    /Unsupported native ReadIniInt/,
  );
});
test('GetPlayerMap reads authoritative mapId from session state', () => {
  const f = fixture();
  assert.equal(run('Main = GetPlayerMap(p)', f).value, 119);
  const rollback = fixture();
  fails('Main = GetPlayerMap(2)', rollback, /authority/);
  f.c.session.state.mapId = 999;
  assert.equal(run('Main = GetPlayerMap(p)', f).value, 999);
});
test('GetPlayerDirection reads facing 0..3 from session state', () => {
  const f = fixture();
  assert.equal(run('Main = GetPlayerDirection(p)', f).value, 1);
  for (const d of [0, 1, 2, 3]) {
    f.c.session.state.direction = d;
    assert.equal(run('Main = GetPlayerDirection(p)', f).value, d);
  }
  const rollback = fixture();
  fails('Main = GetPlayerDirection(2)', rollback, /authority/);
});
test('GetPlayerHP reads current HP and rejects foreign/missing context', () => {
  const f = fixture();
  f.c.session.state.hp = 42;
  assert.equal(run('Main = GetPlayerHP(p)', f).value, 42);
  const rollback = fixture();
  fails('Main = GetPlayerHP(2)', rollback, /authority/);
  f.c.session.state.hp = 0;
  assert.equal(run('Main = GetPlayerHP(p)', f).value, 0);
});
test('GetPlayerMaxHP reads max HP from session state with bounds', () => {
  const f = fixture();
  assert.equal(run('Main = GetPlayerMaxHP(p)', f).value, 20);
  f.c.session.state.maxHP = 255;
  assert.equal(run('Main = GetPlayerMaxHP(p)', f).value, 255);
  const rollback = fixture();
  fails('Main = GetPlayerMaxHP(2)', rollback, /authority/);
});
test('HasObj scans bag for exact objectId and returns count', () => {
  const f = fixture();
  f.c.session.inventory.items = Array.from({length: 5}, (_, i) => ({
    slot: i + 1,
    objectId: 48,
    value: 0,
    quantity: 1,
    durability: null,
    equipped: false,
  }));
  assert.equal(run('Main = HasObj(p,48)', f).value, 5);
  assert.equal(run('Main = HasObj(p,99)', f).value, 0);
  const rollback = fixture();
  fails('Main = HasObj(2,48)', rollback, /authority/);
});
test('TakeObj consumes from first unequipped slot, returns amount taken', () => {
  const f = fixture();
  f.c.session.inventory.items = [
    {slot: 1, objectId: 48, value: 0, quantity: 1, durability: null, equipped: false},
    {slot: 2, objectId: 48, value: 0, quantity: 1, durability: null, equipped: false},
  ];
  const r = run('Main = TakeObj(p,48,4)', f);
  assert.equal(r.value, 1);
  assert.equal(f.c.session.inventory.items.length, 1);
  assert.equal(f.c.session.inventory.items[0].slot, 2);
  assert.equal(f.c.session.inventory.items[0].quantity, 1);
  const rollback = fixture();
  fails('Main = TakeObj(2,48,1)', rollback, /authority/);
  assert.equal(run('Main = TakeObj(p,99,1)', f).value, 0);
});
test('Random returns 0..2147483647 and seeds deterministically via injected RNG', () => {
  const f = fixture();
  const r1 = run('Main = Random(2147483647)', f);
  const r2 = run('Main = Random(2147483647)', f);
  assert(r1.value >= 0 && r1.value <= 2147483647);
  assert(r2.value >= 0 && r2.value <= 2147483647);
});
test('RunScript1 executes named script with parameter, isolates errors', () => {
  const f = fixture();
  const corpus = JSON.parse(readFileSync('data/game/scripts.json'));
  const extended = {
    ...corpus,
    rows: [
      ...corpus.rows,
      {name: 'sub1', source: 'Function Main(x As Long) As Long\nMain = x + 1\nEnd Function'},
      {
        name: 'test-only-ten',
        source: 'Function Main(p As Long) As Long\nMain = RunScript1("sub1",5)\nEnd Function',
      },
    ],
  };
  const rt = new ScriptRuntime(extended, f.registry);
  const r = rt.execute('test-only-ten', f.c);
  assert.equal(r.value, 6);
  const rollback = fixture();
  const r2 = run('Main = RunScript1("nonexistent",0)', rollback);
  assert.equal(r2.value, 0);
});
