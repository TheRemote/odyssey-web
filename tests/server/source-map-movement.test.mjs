import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {start, player, at} from '../helpers/live-world.mjs';

// Regression: on map 2, movement after JOINMAP2 (its original ASCII static-text
// hook) must commit normally, also after a restart, instead of failing with 500.
test('map 2 movement around the original JOINMAP2 static-text hook commits before and after a restart', async t => {
  const saveFile = path.join(mkdtempSync(path.join(tmpdir(), 'source-map-movement-')), 'save.json');
  let api = await start(t, {saveFile});
  const a = await player(t, api, 'Map Two Walker');
  api.internals.commit(a.id, () => {
    Object.assign(a.session.state, {...at(2, 2, 11)});
    return {ok: true};
  });
  for (const [direction, y] of [
    ['up', 10],
    ['down', 11],
  ]) {
    await api.stop();
    api = await start(t, {saveFile});
    const p = await player(t, api, 'Map Two Walker', {username: a.username, register: false});
    assert.equal(p.session.state.mapId, at(2).mapId);
    const before = structuredClone(p.session.inventory);
    const moved = await api.post('/api/move', {sessionId: p.id, direction});
    assert.equal(moved.status, 200);
    assert.equal(moved.data.ok, true);
    assert.equal(moved.data.event, 'move');
    assert.deepEqual(
      [p.session.state.mapId, p.session.state.x, p.session.state.y],
      Object.values(at(2, 2, y)),
    );
    assert.deepEqual(p.session.inventory, before);
    await new Promise(r => setTimeout(r, 150));
  }
});
