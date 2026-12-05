// /inspector world flags: World.Flag(0–255) (modScript.bas GetFlag/SetFlag),
// viewed by staff, edited at access 2+, live for scripts and saved with the world.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {start, player} from '../helpers/live-world.mjs';
import {sessionPath, sessionHeaders} from '../helpers/http.mjs';

const get = (api, route) =>
  fetch(api.origin + sessionPath(route), {headers: sessionHeaders(route)}).then(async r => ({
    status: r.status,
    data: await r.json(),
  }));
const CRLF = lines => lines.join('\r\n');

test('staff see every world flag with the scripts that read and set it; only access 2 may change one', async t => {
  const api = await start(t);
  const watcher = await player(t, api, 'Flag Watcher');
  watcher.session.access = 1;
  const r = await get(api, `/api/inspector/flags?sessionId=${watcher.id}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.flags.length, 256);
  assert.ok(
    r.data.flags.every((v, i) => v === 0 || i === 70 || i === 71),
    'all clear but the daylight (70, 71: the world clock)',
  );
  assert.equal(r.data.editable, false);
  const names = list => (list ?? []).map(n => n.toLowerCase());
  assert.ok(names(r.data.reads[10]).includes('ctfbluescore'), JSON.stringify(r.data.reads[10]));
  assert.ok(names(r.data.writes[10]).includes('ctf'));
  assert.ok(
    names(r.data.computed).includes('command3'),
    'scripts with computed flag numbers are listed separately',
  );
  assert.equal(
    (await api.post('/api/inspector/flag-set', {sessionId: watcher.id, index: 10, value: 3})).status,
    403,
  );
  const nobody = await player(t, api, 'Not Staff');
  assert.equal((await get(api, `/api/inspector/flags?sessionId=${nobody.id}`)).status, 403);
});

test('a God edits a world flag: scripts see it at once, 0 clears it, bad input is refused, and it survives a restart', async t => {
  const saveFile = path.join(mkdtempSync(path.join(tmpdir(), 'inspector-flags-')), 'save.json');
  let api = await start(t, {saveFile});
  const gm = await player(t, api, 'Flag God');
  gm.session.access = 2;
  const set = (index, value) => api.post('/api/inspector/flag-set', {sessionId: gm.id, index, value});
  const r = await set(200, 77);
  assert.equal(r.status, 200);
  assert.equal(r.data.value, 77);
  assert.equal(api.internals.combatEngine.scriptFlags[200], 77);
  assert.equal(
    (
      await api.post('/api/inspector/script-save', {
        sessionId: gm.id,
        name: 'FLAGREAD',
        source: CRLF([
          'Sub Main(Player As Long)',
          '  PlayerMessage(Player, Str(GetFlag(200)), White)',
          'End Sub',
        ]),
      })
    ).status,
    200,
  );
  assert.deepEqual(
    api.internals.combatEngine.runHook(gm.session, 'FLAGREAD', []).notices.map(n => n.text),
    ['77'],
    'GetFlag sees the edit',
  );
  await set(5, -12);
  assert.deepEqual(
    (await get(api, `/api/inspector/flags?sessionId=${gm.id}`)).data.flags.slice(0, 6),
    [0, 0, 0, 0, 0, -12],
  );
  for (const [index, value] of [
    [256, 1],
    [-1, 1],
    [1, 2147483648],
    [1, 1.5],
    ['1', 1],
  ])
    assert.equal((await set(index, value)).status, 400, `${index}=${value}`);
  await api.stop();
  api = await start(t, {saveFile});
  assert.equal(api.internals.combatEngine.scriptFlags[200], 77, 'saved with the world');
  const back = await player(t, api, 'Flag God', {username: gm.username, register: false});
  back.session.access = 2;
  await api.post('/api/inspector/flag-set', {sessionId: back.id, index: 200, value: 0});
  assert.equal(Object.hasOwn(api.internals.combatEngine.scriptFlags, 200), false, '0 clears the flag');
});
