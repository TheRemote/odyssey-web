// Reports of players and bugs (a web-port addition), reviewed in the inspector.
import test from 'node:test';
import assert from 'node:assert/strict';
import {start, player} from '../helpers/live-world.mjs';

test('players report players and bugs; staff list them and set their status', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Reporter'),
    gm = await player(t, api, 'Keeper');
  const send = b => api.post('/api/report', {sessionId: a.id, ...b});
  assert.equal(
    (await send({kind: 'player', target: 'Reporter', text: 'myself again'})).data.ok,
    false,
    'not yourself',
  );
  assert.equal(
    (await send({kind: 'player', target: '', text: 'someone did a thing'})).data.ok,
    false,
    'a name is needed',
  );
  assert.equal((await send({kind: 'bug', text: 'hi'})).data.ok, false, 'too short');
  assert.notEqual(
    (await send({kind: 'player', target: 'Keeper', text: 'Keeper is botting at the well'})).data.ok,
    false,
  );
  assert.notEqual((await send({kind: 'bug', text: 'The door in Crendale does not open'})).data.ok, false);
  const get = () => fetch(`${api.origin}/api/inspector/reports`, {headers: {'X-Session-Id': gm.id}});
  assert.equal((await get()).status, 403, 'staff only');
  gm.session.access = 1;
  const d = await (await get()).json();
  assert.equal(d.open, 2);
  assert.equal(d.reports[0].kind, 'bug');
  assert.equal(d.reports[1].target, 'Keeper');
  assert.equal(d.reports[1].by.name, 'Reporter');
  const r = await api.post('/api/inspector/reports', {
    sessionId: gm.id,
    id: d.reports[1].id,
    status: 'resolved',
    note: 'Warned.',
  });
  assert.equal(r.status, 200);
  assert.equal(r.data.open, 1);
  for (let i = 0; i < 3; i++) await send({kind: 'bug', text: `another bug report ${i}`});
  assert.equal((await send({kind: 'bug', text: 'one too many reports'})).data.ok, false, '5 an hour');
});
