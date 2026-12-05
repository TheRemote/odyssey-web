// The inspector deletes an NPC: its record and its placements on every map, kept after a restart.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {start, player} from '../helpers/live-world.mjs';

test('deleting an NPC removes it and its placements, and stays deleted after a restart', async t => {
  const saveFile = path.join(mkdtempSync(path.join(os.tmpdir(), 'npcdel-')), 'save.json');
  let api = await start(t, {saveFile});
  let gm = await player(t, api, 'Npc Remover');
  gm.session.access = 2;
  const {maps} = api.internals;
  let target = null;
  for (const [mid, m] of maps) {
    const n = (m.npcs ?? [])[0];
    if (n) {
      target = {mid, npc: n.npc};
      break;
    }
  }
  assert.ok(target, 'some map places an NPC');
  const get = async () =>
    (await fetch(`${api.origin}/api/inspector/content`, {headers: {'X-Session-Id': gm.id}})).json();
  assert.ok((await get()).npcs.some(n => n.id === target.npc));
  const r = await api.post('/api/inspector/delete', {sessionId: gm.id, kind: 'npcs', id: target.npc});
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(!(await get()).npcs.some(n => n.id === target.npc), 'gone from the inspector');
  assert.ok(
    ![...maps.values()].some(m => (m.npcs ?? []).some(n => n.npc === target.npc)),
    'taken off every map',
  );
  await api.stop();
  api = await start(t, {saveFile});
  gm = await player(t, api, 'Npc Remover', {username: gm.username, register: false});
  gm.session.access = 2;
  assert.ok(
    !(
      await (await fetch(`${api.origin}/api/inspector/content`, {headers: {'X-Session-Id': gm.id}})).json()
    ).npcs.some(n => n.id === target.npc),
    'still deleted after a restart',
  );
  assert.ok(
    ![...api.internals.maps.values()].some(m => (m.npcs ?? []).some(n => n.npc === target.npc)),
    'still off the maps',
  );
});
