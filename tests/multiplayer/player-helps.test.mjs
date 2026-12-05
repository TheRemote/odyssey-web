// Item sources, settings kept on the server, the monster book, party loot turns and the staff
// dashboard (web-port additions).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {start, player, settle} from '../helpers/live-world.mjs';
import {MonsterSimulation} from '../../game/monsters/simulation.mjs';

const get = (api, p, route) =>
  fetch(`${api.origin}${route}`, {headers: {'X-Session-Id': p.id}}).then(async r => ({
    status: r.status,
    data: await r.json(),
  }));

test('where an item comes from: monsters that drop it, NPCs that sell it', async t => {
  const api = await start(t);
  const pc = await player(t, api, 'Seeker');
  const monsters = JSON.parse(
    await fs.readFile(new URL('../../data/game/monsters.json', import.meta.url), 'utf8'),
  ).monsters;
  const ok = l => l.objectId > 6,
    m = monsters.find(m => (m.loot ?? []).some(ok)),
    drop = m.loot.find(ok).objectId;
  const r = await get(api, pc, `/api/item-sources?id=${drop}`);
  assert.equal(r.status, 200);
  assert.ok(
    r.data.sources.some(s => s.kind === 'drop' && s.text.includes(m.name)),
    JSON.stringify(r.data),
  );
  assert.equal((await get(api, pc, '/api/item-sources?id=0')).status, 400);
});

test('settings are kept with the character on the server, in their own file', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'prefs-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const file = path.join(dir, 'save.json'),
    api = await start(t, {saveFile: file});
  const pc = await player(t, api, 'Keeper');
  assert.deepEqual((await get(api, pc, '/api/prefs')).data, {data: null, at: 0});
  const blob = JSON.stringify({prefs: {zoom: 2}, explored: {1: '0,0;1,0'}});
  assert.equal((await api.post('/api/prefs', {sessionId: pc.id, data: blob})).status, 200);
  assert.equal((await api.post('/api/prefs', {sessionId: pc.id, data: 'not json'})).status, 400);
  const back = (await get(api, pc, '/api/prefs')).data;
  assert.equal(back.data, blob);
  assert.ok(back.at > 0);
  // One file per character in save-prefs/ (written two seconds after the change).
  await settle(2500);
  const files = await fs.readdir(path.join(dir, 'save-prefs'));
  assert.equal(files.length, 1);
  const saved = JSON.parse(await fs.readFile(path.join(dir, 'save-prefs', files[0]), 'utf8'));
  assert.equal(saved.data, blob);
  assert.equal(saved.key, `${pc.session.accountUsername}:${pc.session.name}`);
  assert.equal(pc.session.clientPrefs, undefined, 'not in the saved session');
});

test('the monster book counts kills and tells drops after ten', async t => {
  const api = await start(t);
  const pc = await player(t, api, 'Hunter');
  const def = JSON.parse(
    await fs.readFile(new URL('../../data/game/monsters.json', import.meta.url), 'utf8'),
  ).monsters.find(m => (m.loot ?? []).some(l => l.objectId > 0));
  api.internals.commit(pc.id, () => {
    for (let i = 0; i < 3; i++) MonsterSimulation.onKill(pc.session, {...def, experience: 0});
    return {ok: true};
  });
  let book = (await get(api, pc, '/api/bestiary')).data.monsters.find(m => m.id === def.id);
  assert.equal(book.kills, 3);
  assert.equal(book.drops, null, 'drops hidden before 10 kills');
  assert.ok(Number.isInteger(book.danger));
  api.internals.commit(pc.id, () => {
    for (let i = 0; i < 7; i++) MonsterSimulation.onKill(pc.session, {...def, experience: 0});
    return {ok: true};
  });
  book = (await get(api, pc, '/api/bestiary')).data.monsters.find(m => m.id === def.id);
  assert.equal(book.kills, 10);
  assert.ok(Array.isArray(book.drops) && book.drops.length > 0);
});

test("party loot taking turns holds a kill's drop for the next member", async t => {
  const api = await start(t);
  const a = await player(t, api, 'Lead'),
    b = await player(t, api, 'Mate');
  const slot = p => api.internals.liveRuntime.slot(p.session);
  await api.post('/api/party', {sessionId: a.id, action: 'invite', playerId: slot(b)});
  await api.post('/api/party', {sessionId: b.id, action: 'join'});
  assert.equal(
    (await api.post('/api/party', {sessionId: b.id, action: 'loot', text: 'turns'})).data.ok,
    false,
    'only the leader',
  );
  assert.equal(
    (await api.post('/api/party', {sessionId: a.id, action: 'loot', text: 'turns'})).data.ok,
    true,
  );
  api.internals.commit(a.id, () => {
    MonsterSimulation.onKill(a.session, {id: 1, experience: 0}, {lootKey: 'loot:1:999'});
    return {ok: true};
  });
  // The first turn is the first member (the leader); the next kill goes to the other.
  api.internals.commit(a.id, () => {
    MonsterSimulation.onKill(a.session, {id: 1, experience: 0}, {lootKey: 'loot:1:1000'});
    return {ok: true};
  });
  const {parties} = api.internals;
  assert.equal(parties.heldFrom(a.session, 'loot:1:999'), null, "the first drop is the leader's own");
  assert.match(parties.heldFrom(a.session, 'loot:1:1000') ?? '', /belongs to Mate/);
  assert.equal(parties.heldFrom(b.session, 'loot:1:1000'), null, 'Mate may take it');
  assert.equal((await api.post('/api/pickup', {sessionId: a.id, key: 'loot:1:1000'})).data.ok, false);
});

test('the staff dashboard lists who is online; backups need access 2', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dash-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const api = await start(t, {saveFile: path.join(dir, 'save.json')});
  const gm = await player(t, api, 'Overseer'),
    _pc = await player(t, api, 'Visitor'); // a player who is not staff
  assert.equal((await get(api, gm, '/api/inspector/dashboard')).status, 403);
  gm.session.access = 1;
  const d = (await get(api, gm, '/api/inspector/dashboard')).data;
  assert.ok(d.online.some(p => p.name === 'Visitor'));
  assert.ok(Array.isArray(d.errors) && Array.isArray(d.deaths));
  assert.equal((await api.post('/api/inspector/backup', {sessionId: gm.id})).status, 403);
  gm.session.access = 2;
  const b = await api.post('/api/inspector/backup', {sessionId: gm.id});
  assert.equal(b.status, 200, JSON.stringify(b.data));
  const made = await fs.readdir(path.join(dir, 'backups'));
  assert.equal(made.length, 1);
  assert.ok((await fs.readdir(path.join(dir, 'backups', made[0]))).includes('save.json'));
});
