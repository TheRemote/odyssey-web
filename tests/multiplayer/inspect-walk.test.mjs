// Clicking a player opens an inspect window: the look answers with their class, level, guild and
// equipped items (the text goes to the window, not chat). Click to walk asks the server for the
// way (the quest guides' router), which crosses doors and warps on long walks.
import test from 'node:test';
import assert from 'node:assert/strict';
import {start, player, settle} from '../helpers/live-world.mjs';

const OBJECT = 1; // Rusty Dagger, a weapon

test('looking at a player gives what they wear, and nothing in chat', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Looker'),
    b = await player(t, api, 'Wearer');
  api.internals.commit(b.id, () => {
    b.session.inventory.items.push({
      slot: 21,
      objectId: OBJECT,
      quantity: 1,
      equipped: true,
      value: 100,
      durability: 100,
    });
    Object.assign(b.session.state, {...a.session.state, x: a.session.state.x + 1});
    return {ok: true};
  });
  await settle(100);
  const before = a.notices().length;
  const r = await api.post('/api/look', {
    sessionId: a.id,
    playerId: api.internals.liveRuntime.slot(b.session),
  });
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  const i = r.data.inspection;
  assert.equal(i.name, 'Wearer');
  assert.ok(i.level >= 1);
  assert.ok(i.className);
  assert.deepEqual(
    i.equipment.map(e => e.objectId),
    [OBJECT],
  );
  await settle(150);
  assert.ok(
    !a
      .notices()
      .slice(before)
      .some(n => n.includes('Description')),
    'the description is in the window, not chat',
  );
});

test("click to walk: a way inside Crendale, and to the desert through the Dragon's Mouth caves", async t => {
  const api = await start(t);
  const pc = await player(t, api, 'Walker');
  api.internals.commit(pc.id, () => {
    Object.assign(pc.session.state, {mapId: 1, x: 125, y: 89});
    return {ok: true};
  });
  const near = await fetch(`${api.origin}/api/walk-route?x=125&y=93`, {
    headers: {'X-Session-Id': pc.id},
  }).then(r => r.json());
  assert.ok(Array.isArray(near.path) && near.path.length > 0);
  assert.deepEqual(near.path.at(-1), [1, 125, 93]);
  // The Draconis Wastes: through the Dragon's Mouth caves; never through a guild hall's
  // rooms (Desert Winds, Ice Mountain: their key doors want an object that is no key).
  await settle(1100); // one walk route a second per player
  const far = await fetch(`${api.origin}/api/walk-route?x=66&y=54`, {headers: {'X-Session-Id': pc.id}}).then(
    r => r.json(),
  );
  assert.ok(Array.isArray(far.path), JSON.stringify(far).slice(0, 200));
  assert.deepEqual(far.path.at(-1), [1, 66, 54]);
  assert.ok(!far.path.some(([m]) => [645, 646, 1400].includes(m)), 'no way through a guild hall');
  await settle(1100);
  const bad = await fetch(`${api.origin}/api/walk-route?x=-1&y=5`, {headers: {'X-Session-Id': pc.id}});
  assert.equal(bad.status, 400);
});

test('click to walk: one route at a time per player, at most one a second', async t => {
  const api = await start(t);
  const pc = await player(t, api, 'Clicker');
  api.internals.commit(pc.id, () => {
    Object.assign(pc.session.state, {mapId: 1, x: 125, y: 89});
    return {ok: true};
  });
  const ask = () => fetch(`${api.origin}/api/walk-route?x=125&y=93`, {headers: {'X-Session-Id': pc.id}});
  assert.equal((await ask()).status, 200);
  assert.equal((await ask()).status, 429);
  await settle(1100);
  assert.equal((await ask()).status, 200);
});
