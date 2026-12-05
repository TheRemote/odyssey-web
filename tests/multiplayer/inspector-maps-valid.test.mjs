// Every built world map can be saved in the map editor unchanged: the editor validates a
// whole map on save, so a built map that fails validation cannot be edited at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import {start, player} from '../helpers/live-world.mjs';

test('every world map passes the editor validation as built', async t => {
  const api = await start(t);
  const gm = await player(t, api, 'Gm');
  gm.session.access = 2;
  const index = await (await fetch(`${api.origin}/api/maps`)).json();
  const failures = [];
  for (const {id} of index) {
    const m = (
      await (
        await fetch(`${api.origin}/api/inspector/map?id=${id}`, {headers: {'X-Session-Id': gm.id}})
      ).json()
    ).map;
    const r = await api.post('/api/inspector/save', {
      sessionId: gm.id,
      kind: 'maps',
      id,
      record: {
        id,
        name: m.name,
        width: m.width,
        height: m.height,
        zones: m.zones,
        npcs: m.npcs,
        spawns: m.spawns,
        edges: m.edges,
        chunks: [],
      },
    });
    if (r.status !== 200) failures.push(`${id} ${m.name}: ${r.data?.error ?? r.status}`);
  }
  assert.deepEqual(failures, []);
});
