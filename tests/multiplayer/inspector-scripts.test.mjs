// /inspector script editing (original EDITSCRIPT / opcode 59–60): access 2+,
// compile check before saving, live effect, persistence, revert and delete.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdtempSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {start, player} from '../helpers/live-world.mjs';
import {checkScript} from '../../game/scripting/check.mjs';
import {sessionPath, sessionHeaders} from '../helpers/http.mjs';

const CRLF = lines => lines.join('\r\n');
const get = (api, route) =>
  fetch(api.origin + sessionPath(route), {headers: sessionHeaders(route)}).then(async r => ({
    status: r.status,
    data: await r.json(),
  }));

test('the script check reports syntax and compile errors with their line and column', async t => {
  const api = await start(t);
  const rt = api.internals.combatEngine.scripts.runtime;
  const opts = {natives: rt.natives, constants: rt.constants, available: new Set(rt.registry.keys())};
  const check = source => checkScript(CRLF(source), opts);
  assert.deepEqual(
    check(['Sub Main(Player As Long)', '  PlayerMessage(Player, "Hello", White)', 'End Sub']),
    {ok: true, errors: []},
  );
  const syntax = check(['Sub Main(Player As Long)', '  If Player = 1', '  End If', 'End Sub']);
  assert.equal(syntax.ok, false);
  assert.equal(syntax.errors[0].line, 2);
  assert.match(syntax.errors[0].message, /Expected THEN/i);
  const many = check([
    'Sub Main(Player As Long)',
    '  Dim A As Long',
    '  B = 2',
    '  PlayerMesage(Player, "x", 7)',
    '  PlayerMessage(Player, "x")',
    '  GoTo Nowhere',
    'End Sub',
  ]);
  assert.deepEqual(
    many.errors.map(e => [e.line, e.message]),
    [
      [3, 'B is not declared (add Dim B As Long).'],
      [4, 'Unknown function PlayerMesage.'],
      [5, 'PlayerMessage takes 3 argument(s) (Player, Message, MsgColor), not 2.'],
      [6, 'GoTo Nowhere: no such label in Main.'],
    ],
  );
  assert.match(check(['Sub Helper()', 'End Sub']).errors[0].message, /Sub Main/);
  assert.match(check(['Sub Main()', '  Dim A As Integer', 'End Sub']).errors[0].message, /type INTEGER/i);
});

test('access 1 can read and check scripts; saving needs access 2', async t => {
  const api = await start(t);
  const gm = await player(t, api, 'Watcher');
  gm.session.access = 1;
  const r = await get(api, `/api/inspector/script?sessionId=${gm.id}&name=USEOBJ1`);
  assert.equal(r.status, 200);
  assert.equal(r.data.edited, false);
  assert.equal(r.data.original, true);
  assert.match(r.data.source, /\r\n/);
  assert.equal(
    (
      await api.post('/api/inspector/script-check', {
        sessionId: gm.id,
        name: 'USEOBJ1',
        source: r.data.source,
      })
    ).data.ok,
    true,
  );
  const save = await api.post('/api/inspector/script-save', {
    sessionId: gm.id,
    name: 'USEOBJ1',
    source: r.data.source,
  });
  assert.equal(save.status, 403);
});

test('a script that fails the check is not saved; a valid one runs immediately, survives a restart, and reverts', async t => {
  const saveFile = path.join(mkdtempSync(path.join(tmpdir(), 'inspector-scripts-')), 'save.json');
  let api = await start(t, {saveFile});
  const gm = await player(t, api, 'Script God');
  gm.session.access = 2;
  const engine = api.internals.combatEngine,
    original = engine.scripts.runtime.rows.get('ZONESAY3').source;
  const bad = await api.post('/api/inspector/script-save', {
    sessionId: gm.id,
    name: 'ZONESAY3',
    source: CRLF([
      'Function Main(Player As Long, Message As String) As Long',
      '  PlayerMessage(Player, "x")',
      'End Function',
    ]),
  });
  assert.equal(bad.status, 400);
  assert.equal(bad.data.errors[0].line, 2);
  assert.equal(engine.scripts.runtime.rows.get('ZONESAY3').source, original, 'nothing changed');
  const source = CRLF([
    'Function Main(Player As Long, Message As String) As Long',
    '  PlayerMessage(Player, StrCat("Edited: ", Message), Yellow)',
    '  Main = Continue',
    'End Function',
    '',
  ]);
  const saved = await api.post('/api/inspector/script-save', {sessionId: gm.id, name: 'zonesay3', source});
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.name, 'ZONESAY3');
  assert.equal(saved.data.edited, true);
  const run = engine.runHook(gm.session, 'ZONESAY3', ['hello']);
  assert.deepEqual(
    run.notices.map(n => n.text),
    ['Edited: hello'],
    'the edited script runs at once',
  );
  const stored = JSON.parse(readFileSync(saveFile.replace(/\.json$/, '-content.json'), 'utf8'));
  assert.equal(stored.scripts.ZONESAY3.source, source);
  await api.stop();
  api = await start(t, {saveFile});
  const back = await player(t, api, 'Script God', {username: gm.username, register: false});
  back.session.access = 2;
  assert.equal(
    api.internals.combatEngine.scripts.runtime.rows.get('ZONESAY3').source,
    source,
    'loaded from the content overlay',
  );
  const listed = await get(api, `/api/inspector/content?sessionId=${back.id}`);
  assert.ok(listed.data.edited.scripts.includes('ZONESAY3'));
  const reverted = await api.post('/api/inspector/script-revert', {sessionId: back.id, name: 'ZONESAY3'});
  assert.equal(reverted.status, 200);
  assert.equal(reverted.data.edited, false);
  assert.equal(api.internals.combatEngine.scripts.runtime.rows.get('ZONESAY3').source, original);
});

test('new scripts become live hooks, and saving an empty script deletes it', async t => {
  const api = await start(t);
  const gm = await player(t, api, 'Builder');
  gm.session.access = 4;
  const engine = api.internals.combatEngine;
  const source = CRLF([
    'Sub Main(Player As Long)',
    '  PlayerMessage(Player, "A brand new hook.", White)',
    'End Sub',
  ]);
  assert.equal(
    (await api.post('/api/inspector/script-save', {sessionId: gm.id, name: 'MAP1_3_3', source})).status,
    200,
  );
  assert.deepEqual(
    engine.runHook(gm.session, 'MAP1_3_3', []).notices.map(n => n.text),
    ['A brand new hook.'],
  );
  assert.ok((await get(api, `/api/inspector/content?sessionId=${gm.id}`)).data.scripts.includes('MAP1_3_3'));
  const removed = await api.post('/api/inspector/script-save', {
    sessionId: gm.id,
    name: 'MAP1_3_3',
    source: '',
  });
  assert.equal(removed.data.exists, false);
  assert.equal(engine.scripts.runtime.rows.has('MAP1_3_3'), false);
  // Deleting an original script hides it (as the original did) until reverted.
  assert.equal(
    (await api.post('/api/inspector/script-save', {sessionId: gm.id, name: 'USEOBJ1', source: ''})).data
      .exists,
    false,
  );
  assert.equal(engine.runHook(gm.session, 'USEOBJ1', []).present, false);
  assert.equal(
    (await api.post('/api/inspector/script-revert', {sessionId: gm.id, name: 'USEOBJ1'})).data.exists,
    true,
  );
  assert.equal(engine.runHook(gm.session, 'USEOBJ1', []).present, true);
  for (const name of ['', 'bad name', 'X'.repeat(26)])
    assert.equal(
      (await api.post('/api/inspector/script-save', {sessionId: gm.id, name, source})).status,
      400,
      name,
    );
});

test("the script search finds text in every script's lines, edits included, for staff only", async t => {
  const api = await start(t);
  const gm = await player(t, api, 'Searcher');
  gm.session.access = 2;
  const search = (who, text) =>
    get(api, `/api/inspector/script-search?sessionId=${who}&text=${encodeURIComponent(text)}`);
  // The death message on the ToF run: monster 104 (Touch of Frost) kills with this script.
  const fank = await search(gm.id, 'touch of FANK');
  assert.equal(fank.status, 200);
  assert.deepEqual(
    fank.data.matches.find(m => m.name === 'MONSTERKILL104'),
    {
      name: 'MONSTERKILL104',
      line: 5,
      text: 'PlayerMessage(Player, "You have been killed by a Touch of Fank!", BrightRed)',
    },
  );
  // An edit is searched as it is now.
  const source = (await get(api, `/api/inspector/script?sessionId=${gm.id}&name=USEOBJ1`)).data.source;
  const saved = await api.post('/api/inspector/script-save', {
    sessionId: gm.id,
    name: 'USEOBJ1',
    source: source.replace(/\r\n/, "\r\n' a searchable marker zqxj\r\n"),
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.deepEqual(
    (await search(gm.id, 'ZQXJ')).data.matches.map(m => [m.name, m.line]),
    [['USEOBJ1', 2]],
  );
  assert.equal((await search(gm.id, 'x')).status, 400, 'too short');
  const nobody = await player(t, api, 'Nobody');
  assert.equal((await search(nobody.id, 'Fank')).status, 403, 'staff only');
});
