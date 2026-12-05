// The live tick runs every map with players under one commit; when one map's frame
// fails, the tick is re-run map by map so only that map's players are faulted.
import test from 'node:test';
import assert from 'node:assert/strict';
import {start, player, settle, at} from '../helpers/live-world.mjs';

test('a failing map frame faults only its own players; the other maps still advance', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Faulty'),
    b = await player(t, api, 'Fine');
  const {commit, combatEngine, sessions} = api.internals;
  commit(a.id, () => {
    Object.assign(a.session.state, at(7, 5, 5));
    return {ok: true};
  }); // Potion Shop
  commit(b.id, () => {
    Object.assign(b.session.state, at(3, 5, 5));
    return {ok: true};
  }); // Lord Bob's House
  assert.notEqual(a.session.state.mapId, b.session.state.mapId);
  await settle(300);
  const frame = combatEngine.advanceFrame.bind(combatEngine);
  let calls = 0;
  combatEngine.advanceFrame = (list, tick) => {
    calls++;
    if (list.some(s => s === sessions.get(a.id))) throw new Error('test: broken map frame');
    return frame(list, tick);
  };
  const before = sessions.get(b.id).combat?.lastTick ?? 0;
  await settle(400);
  combatEngine.advanceFrame = frame;
  const failed = p => JSON.stringify(p.events).includes('progress was not committed');
  assert.ok(calls > 2, 'ticks ran');
  assert.ok(failed(a), "the failing map's player is told the update failed");
  assert.ok(!failed(b), "the other map's player is not");
  assert.ok((sessions.get(b.id).combat?.lastTick ?? 0) > before, "the other map's frame still committed");
});
