// Parties are a game system (game/parties/parties.mjs): no player flags, no scripts.
import test from 'node:test';
import {Parties} from '../../game/parties/parties.mjs';
import assert from 'node:assert/strict';
import {start, player, settle} from '../helpers/live-world.mjs';
import {MonsterSimulation} from '../../game/monsters/simulation.mjs';

const slot = (api, p) => api.internals.liveRuntime.slot(p.session);
const party = (api, p) => api.post('/api/party', {sessionId: p.id, action: 'who'});

test('invite, join, the party list, chat, lead and leave', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Alder'),
    b = await player(t, api, 'Birch'),
    c = await player(t, api, 'Cedar');
  // Inviting starts a party; the invited player sees the invitation.
  let r = await api.post('/api/party', {sessionId: a.id, action: 'invite', playerId: slot(api, b)});
  assert.equal(r.data.ok, true);
  await settle(150);
  assert.ok(a.notices().includes('You have created a Party!'));
  assert.ok(b.notices().some(n => n.startsWith('Alder has invited you to their Party.')));
  let snap = await fetch(`${api.origin}/api/state`, {headers: {'X-Session-Id': b.id}}).then(r => r.json());
  assert.deepEqual(snap.party, {members: [], invite: {from: 'Alder'}});
  // /party join (the typed command) joins it.
  r = await api.post('/api/command', {sessionId: b.id, command: '/party join'});
  assert.equal(r.data.ok, true);
  await settle(150);
  assert.ok(a.notices().includes('Birch has joined your Party.'));
  snap = await fetch(`${api.origin}/api/state`, {headers: {'X-Session-Id': a.id}}).then(r => r.json());
  assert.deepEqual(
    snap.party.members.map(m => m.name),
    ['Alder', 'Birch'],
  );
  assert.equal(snap.party.leader, slot(api, a));
  assert.ok(snap.party.members.every(m => m.maxHp > 0 && m.map));
  // No player flags: the scripts' 201-203 are not used.
  for (const p of [a, b]) for (const f of [201, 202, 203]) assert.equal(p.session.flags?.[f], undefined);
  // Party chat reaches members only.
  await api.post('/api/command', {sessionId: b.id, command: '/party chat hello all'});
  await settle(150);
  assert.ok(a.notices().includes('Birch -> Party: hello all'));
  assert.ok(!c.notices().some(n => n.includes('hello all')));
  // Only the leader invites; the leader can pass the lead.
  r = await api.post('/api/party', {sessionId: b.id, action: 'invite', playerId: slot(api, c)});
  assert.equal(r.data.ok, false);
  r = await api.post('/api/party', {sessionId: a.id, action: 'leader', playerId: slot(api, b)});
  assert.equal(r.data.ok, true);
  snap = await fetch(`${api.origin}/api/state`, {headers: {'X-Session-Id': a.id}}).then(r => r.json());
  assert.equal(snap.party.leader, slot(api, b));
  // Two left: one leaving ends the party.
  r = await api.post('/api/party', {sessionId: b.id, action: 'leave'});
  assert.equal(r.data.ok, true);
  await settle(150);
  assert.ok(a.notices().includes('Your Party has disbanded.'));
  snap = await fetch(`${api.origin}/api/state`, {headers: {'X-Session-Id': a.id}}).then(r => r.json());
  assert.equal(snap.party, null);
  assert.equal((await party(api, a)).data.ok, false);
});

test("a kill's experience is split among the members near the killer, with a group bonus", async t => {
  const api = await start(t);
  const a = await player(t, api, 'Hunter'),
    b = await player(t, api, 'Helper'),
    c = await player(t, api, 'Far');
  await api.post('/api/party', {sessionId: a.id, action: 'invite', playerId: slot(api, b)});
  await api.post('/api/party', {sessionId: b.id, action: 'join'});
  await api.post('/api/party', {sessionId: a.id, action: 'invite', playerId: slot(api, c)});
  await api.post('/api/party', {sessionId: c.id, action: 'join'});
  api.internals.commit(c.id, () => {
    c.session.state.mapId = a.session.state.mapId === 1 ? 2 : 1;
    return {ok: true};
  });
  api.internals.commit(b.id, () => {
    Object.assign(b.session.state, {
      mapId: a.session.state.mapId,
      x: a.session.state.x,
      y: a.session.state.y,
    });
    return {ok: true};
  });
  const {parties} = api.internals,
    split = parties.splitKill(a.session, {experience: 300, flags: 0});
  assert.equal(split.mine, 165, 'two near: 300 +10% = 330, half each');
  assert.deepEqual(
    split.others.map(o => [o.session.name, o.amount]),
    [['Helper', 165]],
    'the member on another map has no share',
  );
  const before = [b, c].map(p => p.session.character.experience);
  api.internals.commit(a.id, () => {
    MonsterSimulation.onKill(a.session, {experience: 300, flags: 0});
    return {ok: true};
  });
  await settle(200);
  assert.equal(b.session.character.experience, before[0] + 165);
  assert.equal(c.session.character.experience, before[1]);
  assert.ok(b.notices().includes("+165 experience, shared (Hunter's kill)"), JSON.stringify(b.notices()));
  // Too far away (over 20 tiles) on the same map: no share; alone, the killer keeps it all.
  api.internals.commit(b.id, () => {
    b.session.state.x = a.session.state.x + 25;
    return {ok: true};
  });
  assert.deepEqual(parties.splitKill(a.session, {experience: 300, flags: 0}), {mine: 300, others: []});
  // A member at the level cap takes no share.
  api.internals.commit(b.id, () => {
    b.session.state.x = a.session.state.x;
    b.session.inventory.level = 80;
    return {ok: true};
  });
  assert.equal(parties.splitKill(a.session, {experience: 300, flags: 0}).mine, 300);
});

test('the group bonus stops at +50%', () => {
  const p = new Parties({players: () => ({}), slot: () => null, mapName: () => ''});
  const mk = n => ({
    name: n,
    state: {mapId: 1, x: 5, y: 5, hp: 10},
    character: {experience: 0},
    inventory: {level: 1},
  });
  const all = Array.from({length: 8}, (_, i) => mk('P' + i));
  p.of = () => ({});
  p.members = () => all;
  const split = p.splitKill(all[0], {experience: 800, flags: 0});
  assert.equal(split.mine, 150, '8 near: 800 x 1.5 = 1200, 150 each');
  assert.equal(split.others.length, 7);
});
