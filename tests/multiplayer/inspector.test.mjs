// /inspector staff editors: access control, validation, live application and
// the persisted overlay that leaves the exported game data untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, readFileSync, existsSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createServer} from '../../server.mjs';
import {tileAt, zoneAt} from '../../game/world/map.mjs';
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
async function staff(api, access = 1) {
  const username = `s${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
  await api.call('/api/account', {action: 'register', username, password: 'pw-secret'});
  const id = (await api.call('/api/account', {action: 'login', username, password: 'pw-secret'})).data
    .sessionId;
  api.internals.sessions.get(id).access = access;
  return id;
}
const dir = t => {
  const d = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'inspector-'));
  t.after(() => rmSync(d, {recursive: true, force: true}));
  return d;
};

test('the inspector page is served and its API refuses non-staff accounts', async t => {
  const api = await start(t, null);
  const page = await fetch(api.origin + '/inspector');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Odyssey Inspector/);
  const player = await staff(api, 0);
  const r = await api.call(`/api/inspector/content?sessionId=${player}`);
  assert.equal(r.status, 403);
  const gm = await staff(api, 1),
    ok = await api.call(`/api/inspector/content?sessionId=${gm}`);
  assert.equal(ok.status, 200);
  assert.ok(ok.data.objects.length > 500);
  assert.ok(ok.data.maps.length >= 700, 'the stitched world maps (docs/world-merge.md)');
  assert.ok(ok.data.scripts.includes('MAP603_4_2'));
  const script = await api.call(`/api/inspector/script?sessionId=${gm}&name=MAP603_4_2`);
  assert.match(script.data.source, /PlayerWarp/);
});

test('map edits validate, apply live with a new content version, persist as an overlay and revert', async t => {
  const d = dir(t),
    saveFile = path.join(d, 'save.json');
  let api = await start(t, saveFile);
  const gm = await staff(api);
  const {
    data: {map},
  } = await api.call(`/api/inspector/map?sessionId=${gm}&id=1`);
  assert.equal(map.width, 264, 'the overworld, compact (12x12 chunks of packed tiles)');
  assert.ok(Array.isArray(map.chunks[0].tiles[0]));
  const merged = await api.call(`/api/inspector/map?sessionId=${gm}&id=2`);
  assert.equal(merged.status, 404);
  assert.match(merged.data.error, /merged into map 1/);
  // An edit sends the map's regions and only the chunks that changed.
  const edit = ({chunks = [], ...patch} = {}) => ({
    id: 1,
    name: map.name,
    width: map.width,
    height: map.height,
    zones: structuredClone(map.zones),
    npcs: structuredClone(map.npcs),
    spawns: structuredClone(map.spawns),
    edges: structuredClone(map.edges),
    chunks,
    ...patch,
  });
  const home = map.chunks.find(c => c.source === 1),
    bad = structuredClone(home);
  bad.tiles[0][6] = 999;
  assert.equal(
    (
      await api.call('/api/inspector/save', {
        sessionId: gm,
        kind: 'maps',
        id: 1,
        record: edit({chunks: [bad]}),
      })
    ).status,
    400,
    'attribute out of range',
  );
  const otherArea = (await api.call(`/api/inspector/map?sessionId=${gm}&id=500`)).data.map.spawns[0].id;
  const clash = edit();
  clash.spawns[0].id = otherArea;
  const refused = await api.call('/api/inspector/save', {sessionId: gm, kind: 'maps', id: 1, record: clash});
  assert.equal(refused.status, 400);
  assert.match(refused.data.error, /another area has that id/);
  const changed = structuredClone(home);
  changed.tiles[13][6] = 1;
  const record = edit({name: 'Crendale Edited', chunks: [changed]});
  const zone = record.zones.find(z => z.id === 1);
  zone.name = 'Crendale Square';
  zone.flags = 1;
  record.zones.push({
    id: 3001,
    name: 'Fountain',
    x1: home.x * 12 + 5,
    y1: home.y * 12 + 5,
    x2: home.x * 12 + 6,
    y2: home.y * 12 + 6,
    music: 12,
    flags: null,
    flags2: null,
    boot: null,
  });
  const saved = await api.call('/api/inspector/save', {sessionId: gm, kind: 'maps', id: 1, record});
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.applied, 'live');
  const live = () => api.internals.maps.get(1);
  assert.equal(live().name, 'Crendale Edited', 'the running world uses the edit');
  assert.equal(tileAt(live(), home.x * 12 + 1, home.y * 12 + 1).att, 1);
  assert.equal(
    tileAt(live(), home.x * 12 + 2, home.y * 12 + 1).att,
    home.tiles[14][6],
    'other tiles are unchanged',
  );
  assert.equal(live().chunks, undefined);
  assert.equal(live().sources.length, map.chunks.length, 'unchanged chunks are kept');
  const fountain = zoneAt(live(), home.x * 12 + 5, home.y * 12 + 5);
  assert.deepEqual(
    [fountain.name, fountain.music, fountain.flags],
    ['Fountain', 12, 1],
    'the top zone wins where it defines a property; the rest is inherited',
  );
  assert.equal(zoneAt(live(), home.x * 12, home.y * 12).name, 'Crendale Square');
  const overlayFile = saveFile.replace(/\.json$/, '-content.json');
  assert.ok(existsSync(overlayFile));
  assert.equal(JSON.parse(readFileSync(overlayFile, 'utf8')).maps['1'].name, 'Crendale Edited');
  assert.equal(
    JSON.parse(readFileSync(new URL('../../data/game/maps/map_0001.json', import.meta.url), 'utf8')).name,
    'City of Crendale',
    'exported data untouched',
  );
  // A restart loads the overlay.
  await api.stop();
  api = await start(t, saveFile);
  assert.equal(live().name, 'Crendale Edited');
  assert.equal(zoneAt(live(), home.x * 12 + 5, home.y * 12 + 5).name, 'Fountain');
  const gm2 = await staff(api);
  const reverted = await api.call('/api/inspector/revert', {sessionId: gm2, kind: 'maps', id: 1});
  assert.equal(reverted.status, 200);
  assert.equal(live().name, 'City of Crendale');
  assert.equal(zoneAt(live(), home.x * 12 + 5, home.y * 12 + 5).name, 'City of Crendale');
});

test('new maps can be created and object edits reach the live engines', async t => {
  const api = await start(t, null);
  const gm = await staff(api);
  const {
    data: {record},
  } = await api.call('/api/inspector/new', {sessionId: gm, kind: 'maps'});
  assert.ok(!api.internals.maps.stored(record.id), 'a blank number, not yet a stored map');
  record.name = 'Workshop';
  record.edges.push({x: 0, y: 0, dir: 'up', length: 12, to: {map: 1, x: 108, y: 95}});
  // Growing the map: a second block to the right.
  record.width = 24;
  record.chunks.push({
    x: 1,
    y: 0,
    source: 0,
    tiles: Array.from({length: 144}, () => [5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  });
  record.zones[0].x2 = 23;
  const saved = await api.call('/api/inspector/save', {sessionId: gm, kind: 'maps', id: record.id, record});
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  const made = api.internals.maps.get(record.id);
  assert.equal(made.name, 'Workshop');
  assert.equal(made.width, 24);
  assert.equal(tileAt(made, 20, 3).ground, 5);
  assert.equal(zoneAt(made, 20, 3).name, `New map ${record.id}`);
  assert.ok(
    (await (await fetch(api.origin + '/api/maps')).json()).some(m => m.id === record.id),
    'new map is listed for players',
  );
  const removed = await api.call('/api/inspector/revert', {sessionId: gm, kind: 'maps', id: record.id});
  assert.equal(removed.status, 200);
  assert.ok(!api.internals.maps.stored(record.id), 'reverting a new map makes its number blank again');
  const {data: content} = await api.call(`/api/inspector/content?sessionId=${gm}`);
  const dagger = structuredClone(content.objects.find(o => o.id === 1));
  dagger.name = 'Trusty Dagger';
  dagger.sellPrice = 25;
  const extra = {...dagger, surprise: 1};
  // As in the original, access 1 saves maps but objects need access 2 (Save Object).
  assert.equal(
    (await api.call('/api/inspector/save', {sessionId: gm, kind: 'objects', id: 1, record: dagger})).status,
    403,
    'access 1 cannot save objects',
  );
  assert.equal(
    (await api.call('/api/inspector/revert', {sessionId: gm, kind: 'objects', id: 1})).status,
    403,
  );
  api.internals.sessions.get(gm).access = 2;
  assert.equal(
    (await api.call('/api/inspector/save', {sessionId: gm, kind: 'objects', id: 1, record: extra})).status,
    400,
    'records keep their original shape',
  );
  assert.equal(
    (await api.call('/api/inspector/save', {sessionId: gm, kind: 'objects', id: 1, record: dagger})).status,
    200,
  );
  assert.equal(api.internals.catalog.objects.find(o => o.id === 1).name, 'Trusty Dagger');
  assert.equal(api.internals.combatEngine.characters.objects.get(1).sellPrice, 25);
  assert.equal(
    (await (await fetch(api.origin + '/api/catalog')).json()).objects.find(o => o.id === 1).name,
    'Trusty Dagger',
  );
});

test('deleting a map takes it out of the quest guides, also where a guide only sent players there for a key', async t => {
  const api = await start(t, path.join(dir(t), 'sessions.json'));
  const gm = await staff(api, 2);
  // The Norax quest (number 2, as on the live server; its end is in the maps).
  for (;;) {
    const {record} = (await api.call('/api/inspector/new', {sessionId: gm, kind: 'quests'})).data;
    if (record.id > 2) break;
    Object.assign(record, {name: `Quest ${record.id}`, description: 'A quest.', minLevel: 1, pk: false});
    await api.call('/api/inspector/save', {sessionId: gm, kind: 'quests', id: record.id, record});
    if (record.id === 2) break;
  }
  // Its end: a Quest tile just past the hammer door, in Gates of Kair-Norax (map 931, (18, 31)).
  const m = (await api.call(`/api/inspector/map?sessionId=${gm}&id=931`)).data.map,
    c = m.chunks.find(k => k.x === 1 && k.y === 2),
    q = c.tiles[(31 - 24) * 12 + (18 - 12)];
  q[6] = 23;
  q[7] = 2;
  q[8] = q[9] = q[10] = 0;
  // As on the live server: no Lost Miners (they drop the hammer) in Lava Gorge.
  const spawns = m.spawns.filter(sp => !sp.monsters.some(e => e?.monster === 87));
  const {zones, npcs, edges, name, width, height} = m;
  const saved = await api.call('/api/inspector/save', {
    sessionId: gm,
    kind: 'maps',
    id: 931,
    record: {id: 931, name, width, height, zones, npcs, spawns, edges, chunks: m.chunks},
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  const hammer = async () => {
    const r = await fetch(api.origin + '/api/quest-guide?id=2');
    const guide = await r.json();
    if (!guide.steps) throw new Error(JSON.stringify(guide).slice(0, 300));
    console.log(
      'GUIDE',
      guide.found,
      guide.steps.length,
      JSON.stringify(guide.needs),
      guide.steps.map(s => s.mapName).join('>'),
    );
    return guide.steps.find(s => s.text.includes('Sledge Hammer'))?.text ?? '';
  };
  // The Norax quest's hammer door: Hurdi Ari on NEW TUT (map 555) trades the hammer. The way
  // never crosses that map, so the guide did not depend on it.
  assert.match(await hammer(), /NEW TUT/);
  const r = await api.call('/api/inspector/delete', {sessionId: gm, kind: 'maps', id: 555});
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.doesNotMatch(await hammer(), /NEW TUT/);
});

test('deleting a map blanks its number, persists, and reverting restores the original', async t => {
  const saveFile = path.join(dir(t), 'sessions.json');
  let api = await start(t, saveFile);
  const gm = await staff(api);
  assert.equal(api.internals.maps.get(3).name, "Lord Bob's House");
  assert.equal(
    (await api.call('/api/inspector/delete', {sessionId: gm, kind: 'maps', id: 3, extra: 1})).status,
    400,
  );
  assert.equal(
    (await api.call('/api/inspector/delete', {sessionId: await staff(api, 0), kind: 'maps', id: 3})).status,
    403,
    'staff only',
  );
  const r = await api.call('/api/inspector/delete', {sessionId: gm, kind: 'maps', id: 3});
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(!api.internals.maps.stored(3), 'the number is a blank map');
  assert.equal(api.internals.maps.get(3).name, '');
  let content = (await api.call(`/api/inspector/content?sessionId=${gm}`)).data;
  assert.ok(!content.maps.some(m => m.id === 3), 'not in the map list');
  assert.deepEqual(content.deletedMaps, [{id: 3, name: "Lord Bob's House"}]);
  assert.ok(
    !(await (await fetch(api.origin + '/api/maps')).json()).some(m => m.id === 3),
    'not listed for players',
  );
  const opened = await api.call(`/api/inspector/map?sessionId=${gm}&id=3`);
  assert.deepEqual(opened.data.deleted, {name: "Lord Bob's House"});
  const fresh = await api.call('/api/inspector/new', {sessionId: gm, kind: 'maps'});
  assert.notEqual(fresh.data.record.id, 3, 'a new map never takes a deleted number');
  // A restart keeps it deleted.
  await api.stop();
  api = await start(t, saveFile);
  const gm2 = await staff(api);
  assert.ok(!api.internals.maps.stored(3));
  const back = await api.call('/api/inspector/revert', {sessionId: gm2, kind: 'maps', id: 3});
  assert.equal(back.status, 200);
  assert.equal(api.internals.maps.get(3).name, "Lord Bob's House");
  assert.ok(api.internals.maps.stored(3));
  content = (await api.call(`/api/inspector/content?sessionId=${gm2}`)).data;
  assert.ok(content.maps.some(m => m.id === 3));
  assert.deepEqual(content.deletedMaps, []);
  // A map made in the inspector has no original to come back to: it is removed with revert.
  const {
    data: {record},
  } = await api.call('/api/inspector/new', {sessionId: gm2, kind: 'maps'});
  await api.call('/api/inspector/save', {sessionId: gm2, kind: 'maps', id: record.id, record});
  assert.equal(
    (await api.call('/api/inspector/delete', {sessionId: gm2, kind: 'maps', id: record.id})).status,
    400,
  );
});
