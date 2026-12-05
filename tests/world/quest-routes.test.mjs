// The whole-quest waypoint (game/quests/quests.mjs QuestRoutes) and the written guides
// (game/quests/guide.mjs, /quests, /api/quest-guide): the way ends where the quest is completed,
// fetches a key before its door, steps on the lever that opens a gate, uses script warps only
// where there is no plain way, and is written out step by step.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, existsSync, readFileSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createServer} from '../../server.mjs';
import {QuestRoutes} from '../../game/quests/quests.mjs';
import {buildGuide, noteText, compass} from '../../game/quests/guide.mjs';
import {player as livePlayer, settle} from '../helpers/live-world.mjs';
import {sessionPath, sessionHeaders} from '../helpers/http.mjs';

const grid = (id, f, {w = 12, h = 12, zones = [], spawns = [], npcs = []} = {}) => ({
  id,
  name: `Map ${id}`,
  width: w,
  height: h,
  edges: [],
  zones,
  spawns,
  npcs,
  tiles: Array.from({length: w * h}, (_, i) => ({
    x: i % w,
    y: Math.floor(i / w),
    att: 0,
    att2: 0,
    attData: [0, 0, 0, 0],
    ...f(i % w, Math.floor(i / w)),
  })),
});
const rows = entries => new Map(Object.entries(entries).map(([name, source]) => [name, {name, source}]));
const names = {
  map: id => `Map ${id}`,
  object: id => ({50: 'Brass Key', 60: 'Old Book'})[id] ?? `object ${id}`,
  monster: id => `Monster ${id}`,
  npc: id => `NPC ${id}`,
  zone: () => '',
  monstersAt: () => [],
};
const lookups = {objects: id => ({name: names.object(id)}), monsters: () => null, npcs: () => []};

test('the way ends where the quest is completed: a CompleteQuest tile, or a zone whose JOINZONE completes it', () => {
  const a = grid(1, (x, y) =>
    x === 2 && y === 2 ? {att: 23, attData: [4, 0, 0, 0]} : x === 9 && y === 9 ? {att: 11} : {},
  );
  const r = new QuestRoutes(new Map([[1, a]]), lookups);
  assert.deepEqual(
    r.route({mapId: 1, x: 0, y: 0}, 4).at(-1),
    [1, 2, 2],
    'no scripts yet: the Quest tile (the entrance marker)',
  );
  r.setScripts(() => rows({MAP1_9_9: 'Sub Main(Player As Long)\nCompleteQuest(Player, 4)\nEnd Sub'}));
  assert.deepEqual(
    r.route({mapId: 1, x: 0, y: 0}, 4).at(-1),
    [1, 9, 9],
    'the tile whose script completes it',
  );
  const b = grid(2, () => ({}), {zones: [{id: 77, name: 'Hoard', x1: 6, y1: 6, x2: 11, y2: 11}]});
  const z = new QuestRoutes(new Map([[2, b]]), lookups);
  z.setScripts(() => rows({JOINZONE77: 'Sub Main(Player As Long)\nCompleteQuest(Player, 5)\nEnd Sub'}));
  const d = z.detail({mapId: 2, x: 0, y: 0}, 5);
  assert.deepEqual(d.path.at(-1), [2, 6, 6], 'the nearest tile of the zone');
  assert.equal(d.end.kind, 'zone');
});

test('a key door: the way first picks up its key, then opens the door', () => {
  // A wall down column 6 with a key door at (6,5); the Brass Key (object 50) lies at (1,10).
  const a = grid(1, (x, y) =>
    x === 6
      ? y === 5
        ? {att: 3, attData: [50, 0, 0, 0]}
        : {att: 1}
      : x === 1 && y === 10
        ? {att: 7, attData: [50, 0, 0, 0]}
        : x === 10 && y === 5
          ? {att: 11}
          : {},
  );
  const r = new QuestRoutes(new Map([[1, a]]), lookups);
  r.setScripts(() => rows({MAP1_10_5: 'Sub Main(Player As Long)\nCompleteQuest(Player, 1)\nEnd Sub'}));
  const d = r.detail({mapId: 1, x: 2, y: 2}, 1);
  const kinds = d.notes.map(n => n.kind);
  assert.deepEqual(kinds, ['key', 'door']);
  assert.deepEqual(d.notes[0].at, [1, 1, 10]);
  assert.deepEqual(d.notes[1].at, [1, 6, 5]);
  assert.ok(
    d.path.findIndex(([, x, y]) => x === 1 && y === 10) < d.path.findIndex(([, x, y]) => x === 6 && y === 5),
    'key before door',
  );
  assert.equal(noteText(d.notes[0], names), 'Pick up the Brass Key at (1, 10).');
  assert.equal(noteText(d.notes[1], names), 'Use the Brass Key on the door at (6, 5).');
  // A player who already carries the key goes straight to the door.
  assert.deepEqual(
    r.detail({mapId: 1, x: 2, y: 2}, 1, {keys: [50]}).notes.map(n => n.kind),
    ['door'],
  );
});

test('a lever gate: the way steps on the tile whose script opens the wall, then goes through', () => {
  const a = grid(1, (x, y) =>
    x === 6 ? {att: 1} : x === 3 && y === 9 ? {att: 11} : x === 10 && y === 2 ? {att: 11} : {},
  );
  const r = new QuestRoutes(new Map([[1, a]]), lookups);
  r.setScripts(() =>
    rows({
      MAP1_3_9: 'Sub Main(Player As Long)\nOpenDoor(1, 6, 4)\nEnd Sub',
      MAP1_10_2: 'Sub Main(Player As Long)\nCompleteQuest(Player, 2)\nEnd Sub',
    }),
  );
  const d = r.detail({mapId: 1, x: 1, y: 1}, 2);
  assert.ok(d, 'a way through the opened gate');
  const lever = d.notes.find(n => n.kind === 'key' && n.opens);
  assert.deepEqual(lever.at, [1, 3, 9]);
  assert.ok(
    d.path.some(([, x, y]) => x === 6 && y === 4),
    'through the gate it opened',
  );
  assert.equal(
    noteText({...lever, targets: [lever.target]}, names),
    'Step onto (3, 9) to open the way at (6, 4).',
  );
});

test('a script warp is used where there is no plain way, not as a shortcut', () => {
  // The quest's end is on map 2. A warp tile leads there at the far side; a script tile next to
  // the start also warps there, but the walk is short enough that the warp tile wins.
  const a = grid(1, (x, y) =>
    x === 4 && y === 0 ? {att: 2, attData: [0, 2, 0, 0]} : x === 1 && y === 0 ? {att: 11} : {},
  );
  const b = grid(2, (x, y) => (x === 3 && y === 3 ? {att: 11} : {}));
  const r = new QuestRoutes(
    new Map([
      [1, a],
      [2, b],
    ]),
    lookups,
  );
  r.setScripts(() =>
    rows({
      MAP1_1_0:
        'Sub Main(Player As Long)\nIf GetPlayerLevel(Player) >= 30 Then PlayerWarp(Player, 2, 2, 2)\nEnd Sub',
      MAP2_3_3: 'Sub Main(Player As Long)\nCompleteQuest(Player, 3)\nEnd Sub',
    }),
  );
  const d = r.detail({mapId: 1, x: 0, y: 0}, 3);
  assert.ok(
    d.notes.some(n => n.kind === 'warp'),
    'the warp tile',
  );
  assert.ok(!d.notes.some(n => n.kind === 'script'), 'not the script shortcut');
  // With the warp tile gone the script is the only way, and its level check is told.
  a.tiles[4].att = 1;
  r.index(1);
  const e = r.detail({mapId: 1, x: 0, y: 0}, 3),
    step = e.notes.find(n => n.kind === 'script');
  assert.ok(step);
  assert.match(noteText(step, names), /takes you to Map 2 \(it needs level 30 or higher\)/);
});

test('the written guide: steps cut at each warp and key, a sentence each, and the end', () => {
  const a = grid(1, (x, y) =>
    x === 6
      ? y === 5
        ? {att: 3, attData: [50, 0, 0, 0]}
        : {att: 1}
      : x === 1 && y === 10
        ? {att: 7, attData: [50, 0, 0, 0]}
        : x === 11 && y === 5
          ? {att: 2, attData: [0, 2, 5, 5]}
          : {},
  );
  const b = grid(2, (x, y) => (x === 5 && y === 1 ? {att: 11} : {}));
  const r = new QuestRoutes(
    new Map([
      [1, a],
      [2, b],
    ]),
    lookups,
  );
  r.setScripts(() => rows({MAP2_5_1: 'Sub Main(Player As Long)\nCompleteQuest(Player, 6)\nEnd Sub'}));
  const start = {mapId: 1, x: 2, y: 2},
    d = r.detail(start, 6),
    steps = buildGuide(d, start, names, {startName: 'the start'});
  assert.match(steps[0].text, /^From the start, walk .*Pick up the Brass Key at \(1, 10\)\.$/);
  assert.ok(steps.some(s => /Use the Brass Key on the door at \(6, 5\)\./.test(s.text)));
  assert.ok(steps.some(s => /Step onto the warp at \(11, 5\) to go to Map 2\./.test(s.text)));
  assert.match(
    steps.at(-1).text,
    /Step onto the tile at \(5, 1\) to claim the reward and complete the quest\.$/,
  );
  assert.equal(steps.at(-1).mapId, 2);
  assert.ok(steps.at(-1).marks.some(m => m.kind === 'goal'));
  for (const s of steps)
    assert.ok(s.points.length >= 1 && s.points.every(([x, y]) => Number.isInteger(x) && Number.isInteger(y)));
  assert.equal(compass(1, -1), 'north-east');
  assert.equal(compass(-3, 0), 'west');
});

test('guides on the site: /quests pages, the public guide API, and the in-game route to the quest end', async t => {
  const dir = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'guides-'));
  const server = await createServer({
    joinGame: false,
    saveFile: path.join(dir, 'sessions.json'),
    exposeInternals: true,
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(
    () =>
      new Promise(r => {
        server.closeAllConnections();
        server.close(r);
      }),
  );
  const origin = `http://127.0.0.1:${server.address().port}`;
  const call = async (route, body) => {
    const r = await fetch(
      origin + sessionPath(route),
      body
        ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}
        : {headers: sessionHeaders(route)},
    );
    return {status: r.status, data: await r.json().catch(() => null)};
  };
  const user = `g${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
  await call('/api/account', {action: 'register', username: user, password: 'pw-secret'});
  const gm = (await call('/api/account', {action: 'login', username: user, password: 'pw-secret'})).data
    .sessionId;
  server.internals.sessions.get(gm).access = 2;
  const {
    data: {record},
  } = await call('/api/inspector/new', {sessionId: gm, kind: 'quests'});
  Object.assign(record, {name: "Lord Bob's Errand", description: 'Visit Lord Bob.', minLevel: 3, pk: false});
  assert.equal(
    (await call('/api/inspector/save', {sessionId: gm, kind: 'quests', id: record.id, record})).status,
    200,
  );
  // Its end: a tile in Lord Bob's House (map 3) whose script completes it.
  assert.equal(
    (
      await call('/api/inspector/script-save', {
        sessionId: gm,
        name: 'MAP3_5_5',
        source: `Sub Main(Player As Long)\nCompleteQuest(Player, ${record.id})\nEnd Sub`,
      })
    ).status,
    200,
  );
  const m = (await call(`/api/inspector/map?sessionId=${gm}&id=3`)).data.map,
    c = m.chunks[0];
  c.tiles[5 * 12 + 5][6] = 11;
  const saved = await call('/api/inspector/save', {
    sessionId: gm,
    kind: 'maps',
    id: 3,
    record: {
      id: 3,
      name: m.name,
      width: m.width,
      height: m.height,
      zones: m.zones,
      npcs: m.npcs,
      spawns: m.spawns,
      edges: m.edges,
      chunks: [c],
    },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  for (const page of ['/quests', '/quests/', `/quests/${record.id}`])
    assert.equal((await fetch(origin + page)).status, 200, page);
  assert.match(await (await fetch(origin + '/quests')).text(), /quests\.mjs/);
  assert.equal((await fetch(origin + '/quests/abc')).status, 404);
  const list = (await call('/api/quest-guides')).data.quests;
  assert.deepEqual(
    list.map(q => [q.id, q.name, q.located]),
    [[record.id, "Lord Bob's Errand", true]],
  );
  const guide = (await call(`/api/quest-guide?id=${record.id}`)).data;
  assert.equal(guide.found, true);
  assert.equal(guide.partial, false);
  assert.equal(guide.raw, undefined, 'the raw way stays on the server');
  assert.match(guide.steps[0].text, /^From the centre of Crendale, walk/);
  assert.ok(guide.steps.some(s => /Step onto the warp at .* to go to Lord Bob's House\./.test(s.text)));
  assert.match(
    guide.steps.at(-1).text,
    /Step onto the tile at \(5, 5\) to claim the reward and complete the quest\.$/,
  );
  assert.ok(Object.keys(guide.maps).includes('3'), 'map versions for the pictures');
  assert.equal((await call('/api/quest-guide?id=999')).status, 404);
  // The inspector's "Reachable from" for Lord Bob's House: on foot from Crendale, by its warps.
  let reach;
  do {
    reach = await call(`/api/inspector/reach?sessionId=${gm}&id=3`);
  } while (reach.status === 202);
  assert.equal(reach.status, 200);
  assert.equal(reach.data.status, 1);
  assert.equal(reach.data.chain.at(-1).to[0], 3);
  assert.ok(reach.data.ways.some(w => w.kind === 'warp' && w.map === 1 && w.level === 1));
  assert.ok([401, 403, 404].includes((await call(`/api/inspector/reach?id=3`)).status), 'staff only');
  // In the game the waypoint now leads to the quest's end (the reward tile), with its notes.
  const pc = await livePlayer(t, {origin, post: call, internals: server.internals}, 'Guided');
  server.internals.commit(pc.id, () => {
    Object.assign(pc.session.state, {mapId: 1, x: 110, y: 92});
    return {ok: true};
  });
  await settle(100);
  assert.equal((await call('/api/quests', {sessionId: pc.id, waypoint: record.id})).status, 200);
  const route = (await call(`/api/quests?sessionId=${pc.id}&route=1`)).data.route;
  assert.deepEqual(route.path.at(-1), [3, 5, 5]);
  assert.ok(route.notes.some(n => n.kind === 'warp' && /Lord Bob's House/.test(n.text)));
  // The live stream tells the client at once when the waypoint or completed quests change
  // (the Quests panel refreshes from it), not only on the next sign-in.
  await settle(200);
  const updates = () => pc.events.filter(e => e.type === 'questState.update');
  assert.ok(
    updates().some(e => e.set?.some(f => f.path.at(-1) === 'waypoint' && f.value === record.id)),
    'waypoint change streamed',
  );
  server.internals.commit(pc.id, () => {
    Object.assign(pc.session.state, {mapId: 3, x: 5, y: 6});
    return {ok: true};
  });
  await settle(100);
  pc.session.lastMove = 0;
  assert.equal((await call('/api/move', {sessionId: pc.id, direction: 'up'})).status, 200);
  await settle(300);
  assert.deepEqual(pc.session.quests.completed, [record.id], 'stepping on the reward tile completes it');
  assert.ok(
    updates().some(e => e.set?.some(f => f.path.at(-1) === 'completed' && f.value === 1)),
    'completion streamed',
  );
});

test('guides are kept on disk: a restart with nothing changed uses them; a change makes them again', async t => {
  const dir = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'guides-kept-'));
  const saveFile = path.join(dir, 'sessions.json');
  const start = async () => {
    const server = await createServer({joinGame: false, saveFile, exposeInternals: true});
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const call = async (route, body) => {
      const r = await fetch(
        origin + sessionPath(route),
        body
          ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}
          : {headers: sessionHeaders(route)},
      );
      return {status: r.status, data: await r.json().catch(() => null)};
    };
    const stop = () =>
      new Promise(r => {
        server.closeAllConnections();
        server.close(r);
      });
    return {server, call, stop};
  };
  let {server, call, stop} = await start();
  const user = `k${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
  await call('/api/account', {action: 'register', username: user, password: 'pw-secret'});
  const gm = (await call('/api/account', {action: 'login', username: user, password: 'pw-secret'})).data
    .sessionId;
  server.internals.sessions.get(gm).access = 2;
  const {
    data: {record},
  } = await call('/api/inspector/new', {sessionId: gm, kind: 'quests'});
  Object.assign(record, {name: 'Kept Errand', description: 'Visit Lord Bob.', minLevel: 3, pk: false});
  assert.equal(
    (await call('/api/inspector/save', {sessionId: gm, kind: 'quests', id: record.id, record})).status,
    200,
  );
  assert.equal(
    (
      await call('/api/inspector/script-save', {
        sessionId: gm,
        name: 'MAP3_5_5',
        source: `Sub Main(Player As Long)\nCompleteQuest(Player, ${record.id})\nEnd Sub`,
      })
    ).status,
    200,
  );
  const m = (await call(`/api/inspector/map?sessionId=${gm}&id=3`)).data.map,
    c = m.chunks[0];
  c.tiles[5 * 12 + 5][6] = 11;
  const mapRecord = {
    id: 3,
    name: m.name,
    width: m.width,
    height: m.height,
    zones: m.zones,
    npcs: m.npcs,
    spawns: m.spawns,
    edges: m.edges,
    chunks: [c],
  };
  assert.equal(
    (await call('/api/inspector/save', {sessionId: gm, kind: 'maps', id: 3, record: mapRecord})).status,
    200,
  );
  const first = (await call(`/api/quest-guide?id=${record.id}`)).data;
  assert.equal(first.found, true);
  assert.equal(server.internals.guidesKept, 0);
  await stop();
  assert.ok(existsSync(path.join(dir, 'sessions-guides.json')), 'written when the server closes');
  // Restart, nothing changed: the guide from disk, the same as before.
  ({server, call, stop} = await start());
  assert.equal(server.internals.guidesKept, 1);
  assert.deepEqual((await call(`/api/quest-guide?id=${record.id}`)).data, first);
  await stop();
  // A change made while it was down (the quest's text): made again, not taken from disk.
  const contentFile = path.join(dir, 'sessions-content.json'),
    content = JSON.parse(readFileSync(contentFile, 'utf8'));
  content.quests[record.id].description = 'Visit Lord Bob soon.';
  writeFileSync(contentFile, JSON.stringify(content));
  ({server, call, stop} = await start());
  t.after(stop);
  assert.equal(server.internals.guidesKept, 0);
  const again = (await call(`/api/quest-guide?id=${record.id}`)).data;
  assert.equal(again.quest.description, 'Visit Lord Bob soon.');
  assert.deepEqual(again.steps, first.steps);
});

test('reach: which maps the main world leads to, on foot or past something locked, and every way into each', () => {
  // Map 1: a warp at (3,3) to map 2; a wall down column 6 with a key door at (6,5) and a
  // warp at (9,9) behind it to map 3. Map 2 walks off its right edge into map 4. Map 5 has a
  // warp to map 3 but nothing leads to map 5.
  const a = grid(1, (x, y) =>
    x === 3 && y === 3
      ? {att: 2, attData: [0, 2, 1, 1]}
      : x === 6
        ? y === 5
          ? {att: 3, attData: [50, 0, 0, 0]}
          : {att: 1}
        : x === 9 && y === 9
          ? {att: 2, attData: [0, 3, 2, 2]}
          : {},
  );
  const b = grid(2, () => ({}));
  b.edges = [{dir: 'right', x: 11, y: 0, length: 12, to: {map: 4, x: 0, y: 0}}];
  const c = grid(3, () => ({})),
    d = grid(4, () => ({})),
    e = grid(5, (x, y) => (x === 1 && y === 1 ? {att: 2, attData: [0, 3, 5, 5]} : {}));
  const r = new QuestRoutes(
    new Map([
      [1, a],
      [2, b],
      [3, c],
      [4, d],
      [5, e],
    ]),
    lookups,
  );
  r.setScripts(() => rows({}));
  const run = r.reach({mapId: 1, x: 0, y: 0});
  let s = run.next();
  while (!s.done) s = run.next();
  const {level, first, links} = s.value;
  assert.equal(level.get(2), 1);
  assert.equal(level.get(4), 1, 'through map 2’s edge');
  assert.equal(level.get(3), 2, 'only past the key door');
  assert.equal(level.get(5), undefined, 'nothing leads to map 5');
  assert.deepEqual(first.get(4), {kind: 'edge', from: [2, 11, 1], to: [4, 0, 1]});
  assert.deepEqual(first.get(2).from, [1, 3, 3]);
  const into3 = links
    .get(3)
    .map(l => [l.kind, l.from, l.level])
    .sort();
  assert.deepEqual(into3, [
    ['warp', [1, 9, 9], 2],
    ['warp', [5, 1, 1], 0],
  ]);
  assert.deepEqual(
    links.get(4).map(l => [l.kind, l.dir, l.level]),
    [['edge', 'right', 1]],
  );
});

test('a warp landed on by a warp: stepping off and back on sets it off (reach and the quest way)', () => {
  // Map 1's warp at (3,3) lands on map 2's warp tile at (1,1), which leads to map 3.
  const a = grid(1, (x, y) => (x === 3 && y === 3 ? {att: 2, attData: [0, 2, 1, 1]} : {}));
  const b = grid(2, (x, y) => (x === 1 && y === 1 ? {att: 2, attData: [0, 3, 0, 0]} : {}));
  const c = grid(3, (x, y) => (x === 5 && y === 5 ? {att: 11} : {}));
  const r = new QuestRoutes(
    new Map([
      [1, a],
      [2, b],
      [3, c],
    ]),
    lookups,
  );
  r.setScripts(() => rows({MAP3_5_5: 'Sub Main(Player As Long)\nCompleteQuest(Player, 9)\nEnd Sub'}));
  const run = r.reach({mapId: 1, x: 0, y: 0});
  let s = run.next();
  while (!s.done) s = run.next();
  assert.equal(s.value.level.get(3), 1);
  const d = r.detail({mapId: 1, x: 0, y: 0}, 9);
  assert.deepEqual(d.path.at(-1), [3, 5, 5]);
  const kinds = d.notes.map(n => n.kind);
  assert.deepEqual(kinds, ['warp', 'retrigger', 'warp']);
  assert.equal(noteText(d.notes[1], names), 'You arrive on a warp tile at (1, 1): step off it and back on.');
});

test('a warp tile a touch plate opens: closed it warps away; the way steps on the plate, then walks over it', () => {
  // Column 6 is warp tiles back to (0,0); the plate at (2,2) opens (6,5). Past it, the end.
  const a = grid(1, (x, y) =>
    x === 6
      ? {att: 2, attData: [0, 1, 0, 0]}
      : x === 2 && y === 2
        ? {att: 8, attData: [6, 5, 0, 0]}
        : x === 10 && y === 5
          ? {att: 2, attData: [0, 2, 1, 1]}
          : {},
  );
  const b = grid(2, (x, y) => (x === 5 && y === 5 ? {att: 11} : {}));
  const r = new QuestRoutes(
    new Map([
      [1, a],
      [2, b],
    ]),
    lookups,
  );
  r.setScripts(() => rows({MAP2_5_5: 'Sub Main(Player As Long)\nCompleteQuest(Player, 3)\nEnd Sub'}));
  const run = r.reach({mapId: 1, x: 0, y: 0});
  let s = run.next();
  while (!s.done) s = run.next();
  assert.equal(s.value.level.get(2), 2, 'past something opened');
  const d = r.detail({mapId: 1, x: 0, y: 0}, 3);
  assert.deepEqual(d.path.at(-1), [2, 5, 5]);
  const plate = d.path.findIndex(([m, x, y]) => m === 1 && x === 2 && y === 2),
    gate = d.path.findIndex(([m, x, y]) => m === 1 && x === 6 && y === 5);
  assert.ok(plate >= 0 && gate > plate, 'the plate first, then over the opened warp tile');
  assert.ok(d.notes.some(n => n.kind === 'key' && n.from === 'plate'));
});

test('a town gate that only holds back injured guild members is no wall for a guide', async () => {
  const {healthRuleOnly} = await import('../../game/quests/quests.mjs');
  assert.equal(
    healthRuleOnly(
      'Sub Main(Player as Long) If GetPlayerGuild(Player) > 0 Then If GetPlayerHP(Player) <> GetPlayerMaxHP(Player) Then PlayerWarp(Player, 1, 124, 97) End If End If End Sub',
    ),
    true,
    'Crendale south gate',
  );
  assert.equal(
    healthRuleOnly(
      'SUB Main(Player AS LONG) If GetPlayerGuild(Player) <> 0 Then IF GETPLAYERHP(PLAYER) <> GETPLAYERMAXHP(PLAYER) THEN PLAYERWARP(PLAYER,1,2,3) End If END IF END SUB',
    ),
    true,
  );
  assert.equal(
    healthRuleOnly(
      'Function Main(Player as Long) AS LONG If GetPlayerGuild(Player) > 0 Then If GetPlayerHP(Player) <> GetPlayerMaxHP(Player) Then PlayerWarp(Player, 1, 2, 3) else if getplayerguild(player) = getflag(5) then PlayerWarp(Player, 1,1,1) end if end if End Function',
    ),
    false,
    'a guild fort gate stays shut',
  );
  assert.equal(
    healthRuleOnly(
      'Sub Main(Player as Long) If GetPlayerGuild(Player) > 0 Then If GetGuildHall(GetPlayerGuild(Player)) = 3 Then OpenDoor(1, 2, 3) End If End If End Sub',
    ),
    false,
    'a guild vault switch',
  );
});
