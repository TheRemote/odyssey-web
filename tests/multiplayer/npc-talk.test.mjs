// NPCs greet a player who comes within their range, once, then not again for a while however
// often the player steps in and out; Talk has the NPC in range say its say lines in order.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {start, player, settle} from '../helpers/live-world.mjs';

const npcs = JSON.parse(readFileSync(new URL('../../data/game/npcs.json', import.meta.url), 'utf8')).npcs;
const shylock = npcs.find(n => n.id === 169),
  lines = shylock.sayings.filter(t => t.trim());
const SPOT = {mapId: 1, x: 173, y: 113}; // Shylock's place in Crendale, radius 6

test('an NPC greets you when you come within its range, and not again when you step out and back', async t => {
  const api = await start(t);
  const pc = await player(t, api, 'Visitor');
  pc.session.access = 1;
  api.internals.commit(pc.id, () => {
    Object.assign(pc.session.state, {mapId: 1, x: SPOT.x - 7, y: SPOT.y, direction: 3});
    pc.session.lastMove = 0;
    return {ok: true};
  });
  await settle(100);
  const step = async dir => {
    pc.session.lastMove = 0;
    await api.post('/api/move', {sessionId: pc.id, direction: dir, free: true});
    await settle(120);
  };
  const greeted = () => pc.notices().filter(n => n === `Shylock says, "${shylock.greeting}"`).length;
  await step('right');
  assert.equal(greeted(), 1, 'greeted on coming within range');
  await step('right');
  assert.equal(greeted(), 1, 'once while in range');
  await step('left');
  await step('left');
  await step('right');
  await step('right');
  assert.equal(greeted(), 1, 'stepping out and back in does not repeat it');
});

test("Talk says the NPC's say lines one after another, then starts again", async t => {
  const api = await start(t);
  const pc = await player(t, api, 'Listener');
  api.internals.commit(pc.id, () => {
    Object.assign(pc.session.state, {...SPOT, x: SPOT.x + 1});
    return {ok: true};
  });
  await settle(100);
  const heard = [];
  for (let i = 0; i < lines.length + 1; i++) {
    const r = await api.post('/api/npc', {sessionId: pc.id, action: 'talk'});
    assert.equal(r.status, 200);
    heard.push(r.data.npcLine?.text);
  }
  assert.deepEqual(heard, [...lines, lines[0]]);
  await settle(150);
  assert.ok(pc.notices().includes(`Shylock says, "${lines[1]}"`), 'said in chat to the player');
  // Away from any NPC there is nobody to talk to.
  api.internals.commit(pc.id, () => {
    Object.assign(pc.session.state, {mapId: 1, x: SPOT.x + 20, y: SPOT.y});
    return {ok: true};
  });
  const r = await api.post('/api/npc', {sessionId: pc.id, action: 'talk'});
  assert.equal(r.data.ok, false);
  // The click menu says how many lines there are, for the Talk button.
  api.internals.commit(pc.id, () => {
    Object.assign(pc.session.state, {...SPOT, x: SPOT.x + 1});
    return {ok: true};
  });
  const click = await api.post('/api/click', {sessionId: pc.id, x: SPOT.x, y: SPOT.y});
  assert.equal(click.data.npcMenu?.talk, lines.length);
  assert.equal(click.data.npcMenu?.greeting, shylock.greeting);
});
