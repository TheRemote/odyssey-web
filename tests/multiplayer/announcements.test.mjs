// Original server-wide announcements: joined/left game (packets 6/7), deaths
// (52/53/45/61/62/110), "Your X breaks!" (57). Texts from DirectXClient/modProcess.bas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {SourceLife} from '../../game/players/life.mjs';
import {start, player, settle, at} from '../helpers/live-world.mjs';

const CRLF = lines => lines.join('\r\n');
const seen = (p, text) => p.notices().includes(text);

test('joining and leaving the game is announced to everyone else; a new character is hailed', async t => {
  const api = await start(t, {reconnectGrace: 100});
  const a = await player(t, api, 'Old Timer');
  const b = await player(t, api, 'New Blood');
  await settle();
  assert.ok(seen(a, 'All hail New Blood, a new adventurer in this land!'), a.notices().join('|'));
  assert.ok(!seen(b, 'All hail New Blood, a new adventurer in this land!'), 'not to yourself');
  assert.equal(b.session.status, 2, 'status 2 while new');
  b.disconnect();
  await settle(400);
  assert.ok(seen(a, 'New Blood has left the game!'));
  assert.equal(b.session.status, 0, 'status 2 ends with the session');
  const again = await player(t, api, 'New Blood', {username: b.username, register: false});
  await settle();
  assert.ok(seen(a, 'New Blood has joined the game!'));
  // Logging out (evicted, not a closed socket) also leaves the game.
  await api.post('/api/account', {action: 'logout', sessionId: again.id});
  await settle();
  assert.equal(a.notices().filter(n => n === 'New Blood has left the game!').length, 2);
  // Hidden staff (status 25) come and go silently.
  const ghost = await player(t, api, 'Quiet One');
  await settle();
  ghost.session.status = 25;
  ghost.disconnect();
  await settle(400);
  assert.ok(!seen(a, 'Quiet One has left the game!'));
});

test('death announcements: monster, player (murder and justice) and damage tile', () => {
  const life = new SourceLife({});
  life.monsterName = id => ({56: 'Rat'})[id];
  const players = {
    1: {name: 'Ann', status: 0, state: {...at(2, 3, 4)}},
    2: {name: 'Bob', status: 1, state: {...at(2, 5, 5)}},
  };
  const run = (p, opts) => {
    const c = {playerId: 1, players, session: players[1]};
    life.announceDeath(c, p, opts);
    return c;
  };
  let c = run(1, {monsterId: 56});
  assert.deepEqual(c.messages, [{player: 1, text: 'The Rat has killed you!', color: 12}]);
  // The death sound reaches everyone who can see the victim (the original: the victim's map).
  assert.deepEqual(c.broadcasts, [
    {map: null, text: 'Ann has been killed by a Rat!', color: 12, except: [1]},
    {map: null, near: at(2, 3, 4), sound: 8, except: [1]},
  ]);
  assert.deepEqual(c.floatTexts, [{...at(2, 3, 4), color: 12, text: 'Dead!'}]);
  c = run(1, {killer: 2}); // Ann was not a murderer
  assert.deepEqual(
    c.messages.map(m => [m.player, m.text]),
    [
      [1, 'Bob has murdered you in cold blood!'],
      [2, 'You have murdered Ann in cold blood!'],
    ],
  );
  assert.equal(c.broadcasts.find(b => b.text).text, 'Bob has murdered Ann in cold blood!');
  assert.deepEqual(c.broadcasts.find(b => b.text).except, [1, 2]);
  c = run(2, {killer: 1}); // Bob was a murderer (status 1)
  assert.deepEqual(
    c.messages.map(m => m.text),
    ['Ann has put you to justice!', 'You have put the evil murderer Bob to justice!'],
  );
  assert.equal(c.broadcasts.find(b => b.text).text, 'Ann has put Bob to justice!');
  c = run(1, {});
  assert.deepEqual(
    c.messages.map(m => m.text),
    ['You have died!'],
  );
  assert.equal(c.broadcasts[0].text, 'Ann has died!');
});

test('live: a monster kill and a damage-tile death reach the victim and everyone else', async t => {
  const api = await start(t);
  const victim = await player(t, api, 'Unlucky'),
    watcher = await player(t, api, 'Watcher');
  victim.session.access = 2;
  const engine = api.internals.combatEngine;
  // A single room (Lord Bob's House), so monster slots 0-20 are this map's (on a merged map
  // they would be another area's; docs/world-merge.md).
  api.internals.commit(victim.id, () => {
    Object.assign(victim.session.state, {...at(3, 5, 5)});
    return {ok: true};
  });
  // A spawned monster strikes; the first blow kills (MonsterAttackPlayer, script-driven).
  const source = CRLF([
    'Sub Main(Player As Long)',
    '  Dim A As Long',
    '  A = SpawnMonster(GetPlayerMap(Player), 56, 6, 5)',
    '  For A = 0 To 20',
    '    MonsterAttackPlayer(GetPlayerMap(Player), A, Player, 255)',
    '  Next A',
    'End Sub',
  ]);
  assert.equal(
    (await api.post('/api/inspector/script-save', {sessionId: victim.id, name: 'KILLTEST', source})).status,
    200,
  );
  victim.session.state.hp = 1;
  api.internals.commit(victim.id, () => {
    const r = engine.runHook(victim.session, 'KILLTEST', []);
    return {ok: true, event: 'test', notices: r.notices, deliveries: r.deliveries, floatTexts: r.floatTexts};
  });
  await settle();
  assert.ok(victim.session.death, 'the victim died');
  const names = new Set(victim.session.combat.monsters.map(m => engine.monsters.get(m.monsterId).name));
  const line = victim.notices().find(n => /^The .* has killed you!$/.test(n));
  assert.ok(line, victim.notices().join('|'));
  const name = line.slice(4, -' has killed you!'.length);
  assert.ok(names.has(name), name);
  assert.ok(seen(watcher, `Unlucky has been killed by a ${name}!`), watcher.notices().join('|'));

  // Damage tile: map 90, a 10-damage tile above (3,3).
  const other = await player(t, api, 'Clumsy');
  api.internals.commit(other.id, () => {
    Object.assign(other.session.state, {...at(90, 3, 3), hp: 5});
    return {ok: true};
  });
  await settle();
  assert.equal((await api.post('/api/move', {sessionId: other.id, direction: 'up'})).status, 200);
  await settle();
  assert.ok(other.session.death, 'the step was lethal');
  assert.ok(seen(other, 'You have died!'));
  assert.ok(seen(watcher, 'Clumsy has died!'));
});

test('live: a worn-out weapon breaks with "Your <object> breaks!"', async t => {
  const api = await start(t);
  const p = await player(t, api, 'Worn Out');
  p.session.access = 2;
  api.internals.commit(p.id, () => {
    p.session.inventory.items.push({
      slot: 21,
      objectId: 14,
      value: 1,
      quantity: 1,
      durability: 1,
      equipped: true,
      prefix: 0,
      suffix: 0,
    });
    return {ok: true};
  });
  const source = CRLF([
    'Sub Main(Player As Long)',
    '  Dim A As Long',
    '  A = GetPlayerDamage(Player)',
    'End Sub',
  ]);
  assert.equal(
    (await api.post('/api/inspector/script-save', {sessionId: p.id, name: 'WEARTEST', source})).status,
    200,
  );
  const r = api.internals.combatEngine.runHook(p.session, 'WEARTEST', []);
  assert.equal(r.error, undefined);
  assert.deepEqual(
    r.notices.map(n => [n.text, n.color]),
    [['Your Kitchen Knife breaks!', 14]],
  );
  assert.ok(!p.session.inventory.items.some(i => i.objectId === 14));
});

test('logging in again while online leaves the game properly; a wrong password changes nothing', async t => {
  const api = await start(t);
  const watcher = await player(t, api, 'Onlooker'),
    a = await player(t, api, 'Twice');
  await settle();
  const before = watcher.notices().length;
  assert.equal(
    (await api.post('/api/account', {action: 'login', username: a.username, password: 'wrong'})).status,
    401,
  );
  await settle();
  assert.equal(watcher.notices().length, before, 'a failed login does not touch the online player');
  assert.ok(api.internals.liveRuntime.clients.has(a.id));
  const again = await player(t, api, 'Twice', {username: a.username, register: false});
  await settle();
  assert.ok(watcher.notices().includes('Twice has left the game!'));
  assert.ok(watcher.notices().includes('Twice has joined the game!'));
  assert.equal(api.internals.liveRuntime.clients.has(a.id), false);
  assert.equal(again.session.name, 'Twice');
});

test('a reconnect within the grace period keeps the player in the game: no leave/join, no JOINGAME warp', async t => {
  const api = await start(t, {joinGame: true, reconnectGrace: 1500});
  const watcher = await player(t, api, 'Watcher'),
    a = await player(t, api, 'Flaky');
  await settle();
  api.internals.commit(a.id, () => {
    Object.assign(a.session.state, {...at(2, 5, 5)});
    return {ok: true};
  });
  const slot = api.internals.liveRuntime.slot(a.session),
    before = watcher.notices().length;
  a.disconnect();
  await settle(300);
  const controller = new AbortController();
  t.after(() => controller.abort());
  const again = await fetch(`${api.origin}/api/events`, {
    headers: {'X-Session-Id': a.id},
    signal: controller.signal,
  });
  assert.equal(again.status, 200);
  await settle(400);
  assert.equal(api.internals.liveRuntime.slot(a.session), slot, 'same slot');
  assert.deepEqual(watcher.notices().slice(before), [], 'no left/joined announcements');
  assert.equal(
    a.session.state.mapId,
    at(2, 5, 5).mapId,
    'JOINGAME did not run again (it would send a new player to map 677)',
  );
  // A real disconnect still leaves once the grace period is over.
  controller.abort();
  await settle(2000);
  assert.ok(watcher.notices().includes('Flaky has left the game!'));
});

test('failed sign-ins are throttled per account; a correct password afterwards still works once the minute is over', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Guarded');
  const login = password => api.post('/api/account', {action: 'login', username: a.username, password});
  for (let i = 0; i < 5; i++) assert.equal((await login('wrong' + i)).status, 401);
  assert.equal((await login('pw-secret')).status, 429, 'locked for a minute, even with the right password');
  assert.equal(
    (await api.post('/api/account', {action: 'login', username: 'someoneelse', password: 'x'})).status,
    401,
    'other accounts are unaffected',
  );
});
