// Web-port helps for new players: the death summary's cause and wake place, each monster's
// danger for the viewer, the map's landmarks, and the login screen's welcome.
import test from 'node:test';
import assert from 'node:assert/strict';
import {start, player, settle} from '../helpers/live-world.mjs';

test('a death records what killed you and where you will wake', async t => {
  const api = await start(t);
  const pc = await player(t, api, 'Faller');
  const {combatEngine, maps} = api.internals;
  api.internals.commit(pc.id, () =>
    combatEngine.killPlayer(pc.session, maps.get(pc.session.state.mapId), null),
  );
  await settle(100);
  const d = pc.session.death;
  assert.ok(d, 'dead');
  assert.deepEqual(d.cause, {kind: 'place'});
  assert.equal(typeof d.wake, 'string');
  assert.ok(d.wake.length > 0);
  assert.equal(pc.session.deathCause, undefined, 'the pending cause is not kept on the session');
});

test('monsters in view carry a danger rating from 0 to 4', async t => {
  const api = await start(t);
  const pc = await player(t, api, 'Watcher');
  const {combatEngine, maps} = api.internals;
  api.internals.commit(pc.id, () => {
    Object.assign(pc.session.state, {mapId: 1, x: 125, y: 95});
    return {ok: true};
  });
  const view = combatEngine.describe(pc.session, maps.get(1));
  for (const m of view.monsters)
    assert.ok(Number.isInteger(m.danger) && m.danger >= 0 && m.danger <= 4, JSON.stringify(m));
});

test("the map's landmarks and the login welcome", async t => {
  const api = await start(t);
  const pc = await player(t, api, 'Explorer');
  api.internals.commit(pc.id, () => {
    Object.assign(pc.session.state, {mapId: 1, x: 125, y: 89});
    return {ok: true};
  });
  const l = await fetch(`${api.origin}/api/landmarks`, {headers: {'X-Session-Id': pc.id}}).then(r =>
    r.json(),
  );
  assert.equal(l.mapId, 1);
  assert.ok(
    l.npcs.some(n => n.services.includes('shop')),
    'a shop in Crendale',
  );
  assert.equal(new Set(l.quests.map(q => q.quest)).size, l.quests.length, 'one mark per quest');
  const w = await fetch(`${api.origin}/api/welcome`).then(r => r.json());
  assert.ok(Number.isInteger(w.online));
  assert.ok(Array.isArray(w.news));
});
