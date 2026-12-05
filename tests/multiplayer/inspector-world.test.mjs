// /inspector World options: the original server's frmOptions (Data row), viewed by
// staff, edited at access 3+, applied live and kept in the content overlay.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdtempSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {start, player, settle} from '../helpers/live-world.mjs';
import {sessionPath, sessionHeaders} from '../helpers/http.mjs';

const get = (api, route) =>
  fetch(api.origin + sessionPath(route), {headers: sessionHeaders(route)}).then(async r => ({
    status: r.status,
    data: await r.json(),
  }));
const defaults = JSON.parse(
  readFileSync(new URL('../../data/game/world-options.json', import.meta.url), 'utf8'),
).options;

test('world options are the original Data row; staff view them and only access 3 changes them', async t => {
  const api = await start(t);
  const viewer = await player(t, api, 'Options Viewer');
  viewer.session.access = 2;
  const r = await get(api, `/api/inspector/world?sessionId=${viewer.id}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.options, defaults);
  assert.equal(r.data.editable, false);
  assert.ok(
    r.data.fields.some(f => f.key === 'StartLocationMessage4') &&
      r.data.fields.length === Object.keys(defaults).length,
    'every option has a field',
  );
  assert.equal(
    defaults.MOTD,
    'Classic is currently in testing.  Lots of things need to be fixed before a release!',
  );
  assert.equal(
    (await api.post('/api/inspector/world-save', {sessionId: viewer.id, options: defaults})).status,
    403,
  );
});

test('saving applies at once: stats for everyone online, money, skills, guilds, death time and the MOTD; bad values are refused', async t => {
  const api = await start(t);
  const admin = await player(t, api, 'World Admin'),
    other = await player(t, api, 'Bystander');
  admin.session.access = 3;
  const save = options => api.post('/api/inspector/world-save', {sessionId: admin.id, options});
  const hp = other.session.state.maxHp;
  const next = {
    ...defaults,
    StatConstitution: defaults.StatConstitution + 10,
    DeathTime: 9,
    ObjMoney: 153,
    ObjLargeFish: 152,
    GuildJoinLevel: 12,
    MOTD: 'Welcome, adventurer!',
  };
  const r = await save(next);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(other.session.state.maxHp, hp + 10, 'CalculateStats for everyone online');
  const {combatEngine, skills} = api.internals;
  assert.equal(combatEngine.services.life.worldConfig.deathTime, 9);
  assert.equal(skills.rewards().largeFish, 152);
  assert.equal(
    (await api.post('/api/info', {sessionId: other.id, topic: 'motd'})).data.motd,
    'Welcome, adventurer!',
  );
  // The money object is used for gold everywhere (here: the bank view and guild joining).
  assert.equal(api.internals.bank.money, 153);
  assert.equal(api.internals.guildService.rules.money, 153);
  assert.equal(api.internals.guildService.rules.joinLevel, 12);
  const bad = await save({...next, ObjMoney: 14, MaxLevel: 0, Oops: 1});
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.data.errors.map(e => e.key).sort(), ['MaxLevel', 'Oops']);
  assert.equal(
    (await save({...next, ObjMoney: 14})).data.errors[0].key,
    'ObjMoney',
    'the money object must be a Money-type object',
  );
  const reverted = await api.post('/api/inspector/world-revert', {sessionId: admin.id});
  assert.deepEqual(reverted.data.options, defaults);
  assert.equal(other.session.state.maxHp, hp);
});

test('lowering the maximum level lowers higher players, online and saved; options survive a restart', async t => {
  const saveFile = path.join(mkdtempSync(path.join(tmpdir(), 'inspector-world-')), 'save.json');
  let api = await start(t, {saveFile});
  const admin = await player(t, api, 'Level Keeper'),
    veteran = await player(t, api, 'Veteran');
  admin.session.access = 3;
  api.internals.commit(veteran.id, () => {
    veteran.session.inventory.level = 60;
    return {ok: true};
  });
  const r = await api.post('/api/inspector/world-save', {
    sessionId: admin.id,
    options: {...defaults, MaxLevel: 50, MOTD: ''},
  });
  assert.equal(r.status, 200);
  assert.equal(veteran.session.inventory.level, 50);
  await api.stop();
  api = await start(t, {saveFile});
  const w = await player(t, api, 'Level Keeper', {username: admin.username, register: false});
  const view = await get(api, `/api/inspector/world?sessionId=${w.id}`);
  assert.equal(view.status, 403, 'access comes from the account, which is not staff here');
  w.session.access = 3;
  const after = await get(api, `/api/inspector/world?sessionId=${w.id}`);
  assert.equal(after.data.options.MaxLevel, 50);
  assert.equal(after.data.options.MOTD, '');
  assert.deepEqual(after.data.edited.sort(), ['MOTD', 'MaxLevel']);
});

test('new characters start at start location 0 with the starting objects; the dead wake with the start location message', async t => {
  const api = await start(t);
  const admin = await player(t, api, 'Outfitter');
  admin.session.access = 3;
  await api.post('/api/inspector/world-save', {
    sessionId: admin.id,
    options: {...defaults, StartingObj1: 14, StartingObj2: 6, StartingObjVal2: 500, DeathTime: 1},
  });
  const fresh = await player(t, api, 'Greenhorn');
  assert.deepEqual(
    [fresh.session.state.mapId, fresh.session.state.x, fresh.session.state.y],
    [defaults.StartLocationMap0, defaults.StartLocationX0, defaults.StartLocationY0],
  );
  const bag = fresh.session.inventory.items;
  assert.deepEqual(
    bag
      .filter(i => i.slot <= 2)
      .map(i => [i.slot, i.objectId, i.value])
      .sort(),
    [
      [1, 14, 780],
      [2, 6, 500],
    ],
  );
  // A level 1 player always wakes at start location 2 and is told so (frmMain PlayerTimer);
  // the original PLAYERRESURRECT script then sends players under level 10 to map 677.
  const {commit, combatEngine, maps} = api.internals;
  commit(fresh.id, () => combatEngine.killPlayer(fresh.session, maps.get(fresh.session.state.mapId), null));
  await settle(3500);
  assert.equal(fresh.session.death, undefined);
  assert.equal(fresh.session.state.mapId, 677);
  assert.ok(fresh.notices().includes(defaults.StartLocationMessage2), fresh.notices().join('|'));
});
