// Quests (game/quests/quests.mjs): edited in the inspector, located by Quest tiles
// (attribute 23), a waypoint route across maps, and CompleteQuest from scripts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createServer} from '../../server.mjs';
import {QuestRoutes, validateQuest, validProgress} from '../../game/quests/quests.mjs';
import {start as startLive, player as livePlayer, settle} from '../helpers/live-world.mjs';
import {sessionPath, sessionHeaders} from '../helpers/http.mjs';

async function start(t, saveFile) {
  const server = await createServer({joinGame: false, saveFile, exposeInternals: true});
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const stop = () =>
    new Promise(r => {
      server.closeAllConnections();
      server.close(r);
    });
  t.after(stop);
  const call = async (route, body) => {
    const r = await fetch(
      origin + sessionPath(route),
      body
        ? {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}
        : {headers: sessionHeaders(route)},
    );
    return {status: r.status, data: await r.json().catch(() => null)};
  };
  return {origin, call, internals: server.internals, stop};
}
async function account(api, access = 0) {
  const username = `q${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
  await api.call('/api/account', {action: 'register', username, password: 'pw-secret'});
  const id = (await api.call('/api/account', {action: 'login', username, password: 'pw-secret'})).data
    .sessionId;
  api.internals.sessions.get(id).access = access;
  return id;
}

test('quest records and progress validate', () => {
  assert.deepEqual(
    validateQuest({id: 4, name: ' Rats ', description: 'Line one\r\nLine two', minLevel: 5, pk: true}, 4),
    {id: 4, name: 'Rats', description: 'Line one\nLine two', minLevel: 5, pk: true},
  );
  assert.throws(() => validateQuest({id: 4, name: '', description: '', minLevel: 5, pk: true}, 4), /Name/);
  assert.throws(() => validateQuest({id: 4, name: 'A', description: '', minLevel: 0, pk: true}, 4), /level/);
  assert.throws(() => validateQuest({id: 4, name: 'A', description: '', minLevel: 1, pk: 'no'}, 4), /PK/);
  assert.throws(
    () => validateQuest({id: 4, name: 'A', description: '', minLevel: 1, pk: false, extra: 1}, 4),
    /fields/,
  );
  assert.ok(validProgress(undefined));
  assert.ok(validProgress({completed: [1, 2], waypoint: 3}));
  assert.ok(!validProgress({completed: [1, 1], waypoint: 0}));
  assert.ok(!validProgress({completed: [], waypoint: -1}));
});

test('the route follows walking, map edges and warps, and avoids walls', () => {
  const tiles = (w, h, f) =>
    Array.from({length: w * h}, (_, i) => ({
      x: i % w,
      y: Math.floor(i / w),
      att: 0,
      att2: 0,
      attData: [0, 0, 0, 0],
      ...f(i % w, Math.floor(i / w)),
    }));
  const a = {
    id: 1,
    width: 12,
    height: 12,
    tiles: tiles(12, 12, (x, y) =>
      x === 5 && y < 11 ? {att: 1} : x === 11 && y === 0 ? {att: 2, attData: [0, 2, 3, 3]} : {},
    ),
    edges: [],
  };
  const b = {
    id: 2,
    width: 12,
    height: 12,
    tiles: tiles(12, 12, (x, y) => (x === 8 && y === 8 ? {att: 23, attData: [7, 0, 0, 0]} : {})),
    edges: [],
  };
  const maps = new Map([
    [1, a],
    [2, b],
  ]);
  const r = new QuestRoutes(maps);
  assert.deepEqual(r.targets.get(7), [{mapId: 2, x: 8, y: 8}]);
  const path = r.route({mapId: 1, x: 0, y: 0}, 7);
  assert.ok(
    path.every(([m, x, y]) => !(m === 1 && x === 5 && y < 11)),
    'never through the wall',
  );
  const warp = path.findIndex(([m, x, y]) => m === 1 && x === 11 && y === 0);
  assert.ok(warp >= 0, 'steps on the warp');
  assert.deepEqual(path[warp + 1], [2, 3, 3], 'then continues from its destination');
  assert.deepEqual(path.at(-1), [2, 8, 8]);
  assert.deepEqual(r.route({mapId: 2, x: 8, y: 8}, 7), [], 'already there');
  assert.equal(r.route({mapId: 1, x: 0, y: 0}, 99), null, 'a quest with no Quest tile');
});

test('a Quest attribute in the second slot (sharing a No monster tile) is a waypoint too', () => {
  const tiles = Array.from({length: 144}, (_, i) => ({
    x: i % 12,
    y: Math.floor(i / 12),
    att: 0,
    att2: 0,
    attData: [0, 0, 0, 0],
  }));
  Object.assign(tiles[3 * 12 + 4], {att: 10, att2: 23, attData: [9, 0, 0, 0]});
  const r = new QuestRoutes(new Map([[1, {id: 1, width: 12, height: 12, tiles, edges: []}]]));
  assert.deepEqual(r.targets.get(9), [{mapId: 1, x: 4, y: 3}]);
  assert.deepEqual(r.route({mapId: 1, x: 4, y: 5}, 9).at(-1), [1, 4, 3]);
});

test('quests: edited in the inspector, waypoint route, CompleteQuest, saved progress', async t => {
  const dir = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'quests-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const saveFile = path.join(dir, 'sessions.json');
  let api = await start(t, saveFile);
  const gm = await account(api, 2),
    player = await account(api, 0);
  assert.equal((await api.call('/api/inspector/new', {sessionId: player, kind: 'quests'})).status, 403);
  const {
    data: {record},
  } = await api.call('/api/inspector/new', {sessionId: gm, kind: 'quests'});
  Object.assign(record, {name: "Lord Bob's Errand", description: 'Visit Lord Bob.', minLevel: 3, pk: false});
  assert.equal(
    (await api.call('/api/inspector/save', {sessionId: gm, kind: 'quests', id: record.id, record})).status,
    200,
  );
  // Its Quest tile: inside Lord Bob's House (map 3), reached by a warp from Crendale.
  const m = (await api.call(`/api/inspector/map?sessionId=${gm}&id=3`)).data.map,
    c = m.chunks[0],
    t2 = c.tiles[5 * 12 + 5];
  t2[6] = 23;
  t2[7] = record.id & 255;
  t2[8] = record.id >> 8;
  t2[9] = 0;
  t2[10] = 0;
  const saved = await api.call('/api/inspector/save', {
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
  // A connected player: waypoint, route and a script that completes the quest.
  const live = api.internals.sessions.get(player);
  const pc = await livePlayer(t, {origin: api.origin, post: api.call, internals: api.internals}, 'Errand');
  const s = pc.session;
  api.internals.commit(pc.id, () => {
    Object.assign(s.state, {mapId: 1, x: 110, y: 92});
    return {ok: true};
  });
  let list = (await api.call(`/api/quests?sessionId=${pc.id}`)).data;
  assert.deepEqual(
    list.quests.map(q => [q.id, q.name, q.minLevel, q.pk, q.completed, q.located]),
    [[record.id, "Lord Bob's Errand", 3, false, false, true]],
  );
  assert.equal(
    (await api.call('/api/quests', {sessionId: pc.id, waypoint: 999})).status,
    400,
    'no such quest',
  );
  assert.equal((await api.call('/api/quests', {sessionId: pc.id, waypoint: record.id})).status, 200);
  list = (await api.call(`/api/quests?sessionId=${pc.id}&route=1`)).data;
  assert.equal(list.waypoint, record.id);
  const route = list.route.path;
  assert.ok(route.length > 3);
  assert.deepEqual(route.at(-1), [3, 5, 5], 'ends on the Quest tile');
  assert.ok(
    route.some(([m]) => m === 1) && route.some(([m]) => m === 3),
    'crosses from Crendale into the house',
  );
  assert.equal(
    (
      await api.call('/api/inspector/script-save', {
        sessionId: gm,
        name: 'QUESTTEST',
        source: `Sub Main(Player As Long)\n  If QuestCompleted(Player, ${record.id}) = 0 Then CompleteQuest(Player, ${record.id})\nEnd Sub`,
      })
    ).status,
    200,
  );
  let notices = [];
  api.internals.commit(pc.id, () => {
    const r = api.internals.combatEngine.runHook(s, 'QUESTTEST', []);
    assert.equal(r.error, undefined);
    notices = r.notices;
    return {ok: true};
  });
  await settle(200);
  list = (await api.call(`/api/quests?sessionId=${pc.id}`)).data;
  assert.equal(list.quests[0].completed, true);
  assert.equal(list.waypoint, 0, 'the waypoint to it is cleared');
  assert.deepEqual(notices, [{text: "Quest complete: Lord Bob's Errand!", color: 14}]);
  // Running it again does nothing (QuestCompleted is now -1).
  api.internals.commit(pc.id, () => {
    api.internals.combatEngine.runHook(s, 'QUESTTEST', []);
    return {ok: true};
  });
  assert.deepEqual(s.quests.completed, [record.id]);
  // Restart: the quest and the progress are kept.
  await api.stop();
  api = await start(t, saveFile);
  const again = await account(api, 0);
  const kept = [...api.internals.sessions.values()].find(x => x.quests?.completed?.includes(record.id));
  assert.ok(kept, 'progress saved');
  assert.equal((await api.call(`/api/quests?sessionId=${again}`)).data.quests[0].name, "Lord Bob's Errand");
});
