// Hooks that were missing or partial: GUILDJOIN / GUILDLEAVE / GUILDINVITE (modProcess.bas Case
// 31/32/34: Stop cancels the action), MAPSAY<map> (Case 6: Stop keeps the line from being said
// aloud), and the player's pending Timer scripts, which run when they leave the game
// (modServer.bas CloseSocket 1708-1714), before PARTGAME. Plus script functions no original
// script calls, checked against their original bodies.
import test from 'node:test';
import assert from 'node:assert/strict';
import {start, player, settle} from '../helpers/live-world.mjs';

const fn = (stop, message) =>
  `Function Main(Player As Long) As Long\r\nPlayerMessage(Player, "${message}", 15)\r\nMain = ${stop ? 'Stop' : 'Continue'}\r\nEnd Function`;
async function setup(t, options = {}) {
  const api = await start(t, options);
  const gm = await player(t, api, 'Builder');
  api.internals.sessions.get(gm.id).access = 4;
  const save = async (name, source) => {
    const r = await api.post('/api/inspector/script-save', {sessionId: gm.id, name, source});
    assert.equal(r.status, 200, `${name}: ${JSON.stringify(r.data)}`);
  };
  return {api, save};
}

test('GUILDINVITE, GUILDJOIN and GUILDLEAVE: Stop cancels the action, Continue lets it happen', async t => {
  const {api, save} = await setup(t),
    gs = api.internals.guildService;
  Object.assign(gs.rules, {joinLevel: 1, joinPrice: 0, newLevel: 1, newPrice: 0});
  const lord = await player(t, api, 'Lordly'),
    b = await player(t, api, 'Bravo'),
    c = await player(t, api, 'Charlie'),
    v = await player(t, api, 'Victor');
  const guild = gs.store.create({id: 1, name: 'Testers', sprite: 0, bank: 0}).guild;
  guild.members = {0: {name: lord.session.name, rank: 3}};
  Object.assign(lord.session, {guild: 1, guildRank: 3, guildSlot: 0});
  for (const [i, m] of [
    [1, b],
    [2, c],
  ]) {
    guild.members[i] = {name: m.session.name, rank: 0};
    Object.assign(m.session, {guild: guild.id, guildRank: 0, guildSlot: i});
  }
  const act = (who, action, extra = {}) => api.post('/api/guild', {sessionId: who.id, action, ...extra});

  await save('GUILDINVITE', fn(true, 'invite stopped'));
  await act(lord, 'invite', {target: 'Victor'});
  assert.equal(gs.invites.has(v.session.id), false, 'Stop: no invitation');
  await save('GUILDINVITE', fn(false, 'invite allowed'));
  await act(lord, 'invite', {target: 'Victor'});
  assert.equal(gs.invites.get(v.session.id), guild.id, 'Continue: invited');

  // Joining needs gold in the bag even at no cost (FindInvObject(ObjMoney) > 0, Case 31).
  api.internals.commit(v.id, () => {
    v.session.inventory.items.push({
      slot: 20,
      objectId: gs.rules.money,
      quantity: 10,
      value: 10,
      equipped: false,
      durability: null,
    });
    return {ok: true};
  });
  await save('GUILDJOIN', fn(true, 'join stopped'));
  await act(v, 'join');
  assert.equal(v.session.guild ?? 0, 0, 'Stop: not a member');
  await save('GUILDJOIN', fn(false, 'join allowed'));
  await act(v, 'join');
  assert.equal(v.session.guild, guild.id, 'Continue: joined');

  await save('GUILDLEAVE', fn(true, 'leave stopped'));
  await act(v, 'leave');
  assert.equal(v.session.guild, guild.id, 'Stop: still a member');
  await save('GUILDLEAVE', fn(false, 'leave allowed'));
  await act(v, 'leave');
  assert.equal(v.session.guild, 0, 'Continue: left');
  await settle(200);
  for (const text of ['invite stopped', 'join stopped', 'leave stopped', 'leave allowed'])
    assert.ok([...lord.notices(), ...v.notices()].includes(text), `${text} shown`);
});

test('MAPSAY<map>: Stop keeps the line from being said aloud; Continue lets it through', async t => {
  const {api, save} = await setup(t);
  const a = await player(t, api, 'Speaker'),
    b = await player(t, api, 'Listener');
  api.internals.commit(b.id, () => {
    Object.assign(b.session.state, {
      mapId: a.session.state.mapId,
      x: a.session.state.x + 1,
      y: a.session.state.y,
    });
    return {ok: true};
  });
  await settle(150);
  const heard = () => b.events.filter(e => JSON.stringify(e).includes('quiet please')).length;
  await save(`MAPSAY${a.session.state.mapId}`, fn(true, 'hush'));
  assert.equal(
    (await api.post('/api/chat', {sessionId: a.id, channel: 'say', text: 'quiet please'})).status,
    200,
  );
  await settle(200);
  assert.equal(heard(), 0, 'Stop: nobody hears it');
  assert.ok(a.notices().includes('hush'));
  await save(`MAPSAY${a.session.state.mapId}`, fn(false, 'go on'));
  a.session.lastChat = 0;
  await api.post('/api/chat', {sessionId: a.id, channel: 'say', text: 'quiet please'});
  await settle(200);
  assert.ok(heard() > 0, 'Continue: heard');
});

test("a player's pending Timer scripts run as they leave the game, before PARTGAME", async t => {
  // joinGame: the live server runs JOINGAME/PARTGAME (tests usually leave them off).
  const {api, save} = await setup(t, {reconnectGrace: 100, joinGame: true});
  await save(
    'LATERSCRIPT',
    'Sub Main(Player As Long)\r\nSetFlag(201, GetFlag(201) + 1)\r\nSetFlag(202, GetFlag(203) + 10)\r\nEnd Sub',
  );
  await save('PARTGAME', 'Sub Main(Player As Long)\r\nSetFlag(203, 1)\r\nEnd Sub');
  await save(
    'SETTIMER',
    'Sub Main(Player As Long)\r\nTimer(Player, 3600, "LATERSCRIPT")\r\nTimer(Player, 3600, "LATERSCRIPT")\r\nEnd Sub',
  );
  const pc = await player(t, api, 'Leaver');
  const out = api.internals.combatEngine.runHook(pc.session, 'SETTIMER', []);
  assert.equal(out.error, undefined, out.error);
  assert.equal(api.internals.combatEngine.scriptFlags[201] ?? 0, 0, 'not due for an hour');
  pc.disconnect();
  await settle(400);
  for (let i = 0; i < 40 && (api.internals.combatEngine.scriptFlags[203] ?? 0) === 0; i++) await settle(250);
  assert.equal(api.internals.combatEngine.scriptFlags[201], 2, 'both timers ran on leaving');
  assert.equal(api.internals.combatEngine.scriptFlags[202], 10, 'before PARTGAME');
  assert.equal(api.internals.combatEngine.scriptFlags[203], 1, 'then PARTGAME');
});

test('script functions no original script calls behave as their original bodies', async t => {
  const {api, save} = await setup(t);
  const pc = await player(t, api, 'Tester');
  const run = async (body, setup) => {
    await save('CHECKFN', `Sub Main(Player As Long)\r\n${body}\r\nEnd Sub`);
    if (setup)
      api.internals.commit(pc.id, () => {
        setup(pc.session);
        return {ok: true};
      });
    const r = api.internals.combatEngine.runHook(pc.session, 'CHECKFN', []);
    assert.equal(r.error, undefined, r.error);
    return r.notices.map(n => n.text);
  };
  const world = api.internals.combatEngine.characters?.config?.world ?? {};
  // GetPlayerBase<Stat> = the world stat, as GetPlayer<Stat>; SetPlayer<Stat> changes nothing.
  let said = await run(
    'SetPlayerStrength(Player, 99)\r\nPlayerMessage(Player, StrCat(Str(GetPlayerStrength(Player)), StrCat(" ", Str(GetPlayerBaseStrength(Player)))), 15)',
  );
  assert.deepEqual(said, [`${world.StatStrength} ${world.StatStrength}`]);
  // GivePlayerEliteExp adds experience like GivePlayerExp.
  const before = pc.session.character.experience;
  await run('GivePlayerEliteExp(Player, 100)');
  assert.equal(pc.session.character.experience, before + 100);
  // DisplayObjDur tells the player how worn the item is.
  said = await run('DisplayObjDur(Player, 1)', s => {
    s.inventory.items = [
      {slot: 1, objectId: 230, quantity: 1, value: 1275, durability: 1275, equipped: false},
    ];
  });
  assert.deepEqual(said, ['Your Guardian Plate is at 50% durability.']);
  said = await run('DisplayObjDur(Player, 2)');
  assert.deepEqual(said, ['This is an invalid object or no object.']);
  // SetPlayerMaxHP brings the current HP down with it (a save can't hold HP above max HP).
  await run('SetPlayerMaxHP(Player, 5)', s => {
    s.state.hp = s.state.maxHp;
  });
  assert.equal(pc.session.state.maxHp, 5);
  assert.equal(pc.session.state.hp, 5);
  // GetPlayerArmor: the damage left after armour, 0 outside 1-255.
  said = await run(
    'PlayerMessage(Player, StrCat(Str(GetPlayerArmor(Player, 0)), StrCat(" ", Str(GetPlayerMagicArmor(Player, 40)))), 15)',
  );
  assert.match(said[0], /^0 \d+$/);
  // GetPlayerGuildRank: 0 for a player never in a guild.
  said = await run('PlayerMessage(Player, Str(GetPlayerGuildRank(Player)), 15)', s => {
    delete s.guildRank;
  });
  assert.deepEqual(said, ['0']);
});
