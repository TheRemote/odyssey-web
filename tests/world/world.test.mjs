import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';

const {World} = await import('../../game/world/movement.mjs');
const {expandMap} = await import('../../game/world/map.mjs');
const blank = (id = 1) => ({
  id,
  width: 12,
  height: 12,
  exits: {},
  boot: {map: 1, x: 5, y: 5},
  death: {map: 0, x: 0, y: 0},
  tiles: Array.from({length: 144}, (_, i) => ({
    x: i % 12,
    y: Math.floor(i / 12),
    att: 0,
    att2: 0,
    attData: [0, 0, 0, 0],
  })),
});
const tile = (map, x, y) => map.tiles.find(t => t.x === x && t.y === y);
const engine = (...maps) => new World(new Map(maps.map(m => [m.id, m])));

test('both attribute layers block walls/key doors and primary lights use the exact blocking bit', () => {
  for (const layer of ['att', 'att2'])
    for (const att of [1, 3, 13, 14, 15, 16]) {
      const m = blank();
      tile(m, 5, 4)[layer] = att;
      const w = engine(m),
        s = w.createState();
      assert.equal(w.move(s, 'up').ok, false, `${layer}=${att}`);
      assert.deepEqual([s.x, s.y, s.direction], [5, 5, 0]);
    }
  for (const [att, slot] of [
    [19, 2],
    [20, 3],
  ])
    for (const bits of [0, 1, 2, 3]) {
      const m = blank();
      Object.assign(tile(m, 5, 4), {att});
      tile(m, 5, 4).attData[slot] = bits;
      const w = engine(m);
      assert.equal(w.move(w.createState(), 'up').ok, !(bits & 1));
    }
});

test('safe starts reject hazards, missing maps, coordinates, and sealed maps', () => {
  const m = blank();
  tile(m, 5, 5).att = 1;
  const w = engine(m);
  assert.notDeepEqual([w.createState().x, w.createState().y], [5, 5]);
  assert.deepEqual([w.createState(1, -1, 99).x, w.createState(1, -1, 99).y], [0, 0]);
  assert.throws(() => w.createState(999), /map/i);
  for (const t of m.tiles) t.att = 9;
  assert.throws(() => w.createState(), /safe/i);
  for (const att of [2, 4, 17, 19, 20]) {
    const m = blank();
    tile(m, 5, 5).att = att;
    tile(m, 5, 5).attData = [255, 0, 1, 1];
    const s = engine(m).createState();
    assert.notDeepEqual([s.x, s.y], [5, 5], `unsafe start ${att}`);
  }
});

test('directional walls honor all eight independent enter/leave bits', () => {
  for (const [name, dx, dy, enter, leave] of [
    ['up', 0, -1, 3, 1],
    ['down', 0, 1, 0, 2],
    ['left', -1, 0, 6, 4],
    ['right', 1, 0, 5, 7],
  ]) {
    for (const side of ['enter', 'leave'])
      for (let bit = 0; bit < 8; bit++) {
        const m = blank(),
          w = engine(m),
          s = w.createState();
        Object.assign(tile(m, side === 'enter' ? 5 + dx : 5, side === 'enter' ? 5 + dy : 5), {
          att: 17,
          attData: [1 << bit, 0, 0, 0],
        });
        assert.equal(
          w.move(s, name).ok,
          bit !== (side === 'enter' ? enter : leave),
          `${name} ${side} bit ${bit}`,
        );
      }
  }
});

test('exits preserve the parallel coordinate, wrap edges, and never teleport to missing targets', () => {
  for (const [name, x, y, tx, ty] of [
    ['up', 7, 0, 7, 11],
    ['down', 7, 11, 7, 0],
    ['left', 0, 7, 11, 7],
    ['right', 11, 7, 0, 7],
  ]) {
    const m = blank(),
      target = blank(2);
    m.exits[name] = 2;
    // VB Exit Map doesn't run destination IsVacant or trigger destination tile events.
    tile(target, tx, ty).att = 1;
    const w = engine(m, target),
      s = w.createState(1, x, y);
    assert.equal(w.move(s, name).event, 'exit');
    assert.deepEqual([s.mapId, s.x, s.y], [2, tx, ty]);
    for (const id of [0, 999]) {
      m.exits[name] = id;
      const s = w.createState(1, x, y);
      assert.equal(w.move(s, name).ok, false);
      assert.deepEqual([s.mapId, s.x, s.y], [1, x, y]);
    }
  }
});

test('warps decode a big-endian map ID and reject unavailable or invalid targets atomically', () => {
  const m = blank(),
    target = blank(320);
  const warp = tile(m, 5, 4);
  Object.assign(warp, {att: 2, attData: [1, 64, 8, 9]});
  const w = engine(m, target),
    s = w.createState();
  assert.equal(w.move(s, 'up').event, 'warp');
  assert.deepEqual([s.mapId, s.x, s.y], [320, 8, 9]);
  for (const data of [
    [9, 9, 8, 9],
    [1, 64, 12, 9],
    [1, 64, 8, 255],
    [0, 0, 0, 0],
  ]) {
    warp.attData = data;
    const s = w.createState();
    assert.equal(w.move(s, 'up').ok, false);
    assert.deepEqual([s.mapId, s.x, s.y], [1, 5, 5]);
  }
});

test('ordinary primary doors open a shared ten-second slot every player walks through, never mutating the map', () => {
  const m = blank();
  tile(m, 5, 4).att = 4;
  const before = JSON.stringify(m),
    w = engine(m),
    a = w.createState(),
    b = w.createState();
  assert.equal(w.move(a, 'up').event, 'door');
  assert.deepEqual([a.x, a.y], [5, 4]);
  assert.deepEqual(
    w.doors.listOpen(1).map(d => d.key),
    ['1:5:4'],
  );
  assert.equal(JSON.stringify(m), before);
  b.x = 5;
  b.y = 5;
  assert.equal(w.move(b, 'up').event, 'move', 'the open door is open for everyone');
});

test('damage subtracts AttData(0) only on entry and lethal hits immediately respawn (approximation)', () => {
  const m = blank(),
    target = blank(2);
  m.death = {map: 2, x: 8, y: 9};
  Object.assign(tile(m, 5, 4), {att: 9, attData: [10, 0, 0, 0]});
  const w = engine(m, target),
    s = w.createState();
  assert.equal(w.move(s, 'up').event, 'damage');
  assert.equal(s.hp, 90);
  w.move(s, 'down');
  s.hp = 10;
  assert.equal(w.move(s, 'up').event, 'death');
  assert.deepEqual([s.mapId, s.x, s.y, s.hp], [2, 8, 9, 100]);
});

test('respawn safely falls back from missing death map to boot then map 1', () => {
  const m = blank(2),
    home = blank(1);
  m.death.map = 999;
  m.boot = {map: 2, x: 4, y: 4};
  Object.assign(tile(m, 5, 4), {att: 9, attData: [100, 0, 0, 0]});
  const w = engine(m, home),
    s = w.createState(2);
  assert.equal(w.move(s, 'up').event, 'death');
  assert.deepEqual([s.mapId, s.x, s.y, s.hp], [2, 4, 4, 100]);
  m.boot.map = 999;
  Object.assign(s, {mapId: 2, x: 5, y: 5});
  assert.equal(w.move(s, 'up').event, 'death');
  assert.deepEqual([s.mapId, s.x, s.y, s.hp], [1, 5, 5, 100]);
});

test('no safe respawn leaves zero HP rather than inventing a destination', () => {
  const m = blank(),
    w = engine(m),
    s = w.createState();
  for (const t of m.tiles) {
    t.att = 9;
    t.attData[0] = 100;
  }
  assert.equal(w.move(s, 'up').event, 'death');
  assert.equal(s.hp, 0);
  const before = structuredClone(s);
  assert.equal(w.move(s, 'down').ok, false);
  assert.deepEqual(s, before);
});

const actualMaps = () => {
  const dir = new URL('../../data/source/game/maps/', import.meta.url);
  return new Map(
    readdirSync(dir)
      .filter(name => /^map_\d+\.json$/.test(name))
      .map(name => {
        const map = JSON.parse(readFileSync(new URL(name, dir), 'utf8'));
        return [map.id, map];
      }),
  );
};

test('original Crendale wall, house warp, high-byte armoury warp and east exit regressions', () => {
  const maps = actualMaps(),
    w = new World(maps);
  assert.equal(maps.get(1).name, 'City of Crendale');
  const start = w.createState();
  assert.equal(w.move(start, 'right').ok, false); // (6,5) Att=1
  assert.deepEqual([start.x, start.y], [5, 5]);
  const house = w.createState(1, 3, 4);
  assert.equal(w.move(house, 'up').event, 'warp'); // [0,3,7,10]
  assert.deepEqual([house.mapId, house.x, house.y], [3, 7, 10]);
  const armoury = w.createState(1, 7, 4);
  assert.equal(w.move(armoury, 'up').event, 'warp'); // [1,64,5,9]
  assert.deepEqual([armoury.mapId, armoury.x, armoury.y], [320, 5, 9]);
  const east = w.createState(1, 11, 5);
  assert.equal(w.move(east, 'right').event, 'exit');
  assert.deepEqual([east.mapId, east.x, east.y], [2, 0, 5]);
});

test('every original map has a safe start and dangling original exits cannot teleport', () => {
  const maps = actualMaps(),
    w = new World(maps);
  assert.equal(maps.size, 1520);
  let dangling = 0;
  for (const [id, m] of maps) {
    const before = JSON.stringify(m);
    const s = w.createState(id);
    const t = tile(m, s.x, s.y);
    assert.ok(t, `map ${id} start exists`);
    assert.ok(![1, 2, 3, 4, 8, 9, 11, 13, 14, 15, 16, 17].includes(t.att));
    assert.ok(![1, 3, 4, 11, 13, 14, 15, 16].includes(t.att2));
    for (const [name, target] of Object.entries(m.exits)) {
      if (!target || maps.has(target)) continue;
      dangling++;
      const edge = {
        ...s,
        x: name === 'left' ? 0 : name === 'right' ? 11 : 5,
        y: name === 'up' ? 0 : name === 'down' ? 11 : 5,
      };
      const {x, y} = edge;
      assert.equal(w.move(edge, name).ok, false, `map ${id} ${name} -> ${target}`);
      assert.deepEqual([edge.mapId, edge.x, edge.y], [id, x, y]);
    }
    // Exercising moves must not alter the shared original decoded map.
    for (const direction of ['up', 'down', 'left', 'right']) w.move({...s}, direction);
    assert.equal(JSON.stringify(m), before);
  }
  assert.equal(dangling, 37);
});

test('creates the specified initial state and moves with VB direction numbers', () => {
  const world = engine(blank());
  const s = world.createState();
  assert.deepEqual(s, {mapId: 1, x: 5, y: 5, direction: 1, hp: 100, maxHp: 100});
  for (const [name, direction, x, y] of [
    ['up', 0, 5, 4],
    ['left', 2, 4, 4],
    ['down', 1, 4, 5],
    ['right', 3, 5, 5],
  ]) {
    const result = world.move(s, name);
    assert.equal(result.ok, true);
    assert.equal(typeof result.message, 'string');
    assert.equal(typeof result.event, 'string');
    assert.deepEqual([s.direction, s.x, s.y], [direction, x, y]);
  }
  const before = structuredClone(s);
  assert.equal(world.move(s, 'diagonal').ok, false);
  assert.deepEqual(s, before);
});

test('the fallback respawn is original map 1 (5, 5): its world position on the stitched map 1', () => {
  const map1 = expandMap(
    JSON.parse(readFileSync(new URL('../../data/game/maps/map_0001.json', import.meta.url), 'utf8')),
  );
  const legacy = JSON.parse(
    readFileSync(new URL('../../data/game/legacy.json', import.meta.url), 'utf8'),
  ).maps;
  // A zone without a boot location (a new zone in the map editor) falls back to Crendale.
  const room = blank(3001);
  room.zones = [
    {id: 3001, name: 'Room', x1: 0, y1: 0, x2: 11, y2: 11, music: 0, flags: 0, flags2: 0, boot: null},
  ];
  room.death = {map: 0, x: 0, y: 0};
  const w = engine(map1, room),
    s = {mapId: 3001, x: 5, y: 5, direction: 0, hp: 0, maxHp: 10};
  assert.equal(w.respawn(s, room), true);
  const home = {mapId: legacy[1].map, x: legacy[1].x + 5, y: legacy[1].y + 5};
  assert.ok(
    s.mapId === home.mapId && Math.abs(s.x - home.x) <= 2 && Math.abs(s.y - home.y) <= 2,
    `respawned at ${s.mapId}:${s.x},${s.y}, expected near ${home.x},${home.y}`,
  );
});

test('a damage tile hurts a walking player but not staff moving freely (a plain step for them)', async t => {
  const {start, player} = await import('../helpers/live-world.mjs');
  const api = await start(t);
  const walker = await player(t, api, 'Walker'),
    gm = await player(t, api, 'Freemover');
  gm.session.access = 4;
  // Map 1 (137, 139) -> (138, 139): a damage tile (6) in Tal von Ubel.
  for (const p of [walker, gm])
    api.internals.commit(p.id, () => {
      Object.assign(p.session.state, {mapId: 1, x: 137, y: 139, hp: 50});
      return {ok: true};
    });
  const step = (p, free) =>
    api.post('/api/move', {sessionId: p.id, direction: 'right', ...(free ? {free} : {})});
  const hurt = await step(walker, false);
  assert.equal(walker.session.state.x, 138);
  assert.equal(walker.session.state.hp, 44, `took 6 damage (${JSON.stringify(hurt.data).slice(0, 120)})`);
  await step(gm, true);
  assert.equal(gm.session.state.x, 138);
  assert.equal(gm.session.state.hp, 50, 'staff moving freely take no damage');
});
