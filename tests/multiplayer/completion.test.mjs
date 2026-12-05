// Features found missing in the completion audit: clicking a tile (frmMain
// picViewport_MouseDown + MAPCLICK), guild stats reset (opcode 102), account
// deletion (opcode 4), the ban editor (opcode 58), SetPlayerIsDead (cleric
// resurrection through CLICKPLAYER), and who may see a player's HP (SendHPUpdate).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {start, player, settle, at} from '../helpers/live-world.mjs';

const CRLF = lines => lines.join('\r\n');
const lines = r => (r.notices ?? []).map(n => n.text);

test('clicking a tile describes it as the original did, and attribute-12 tiles run MAPCLICK', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Looker'),
    b = await player(t, api, 'Stander');
  a.session.access = 2;
  const {commit, combatEngine: engine, maps} = api.internals;
  commit(a.id, () => {
    Object.assign(a.session.state, {...at(2, 4, 4)});
    return {ok: true};
  });
  commit(b.id, () => {
    Object.assign(b.session.state, {...at(2, 6, 6)});
    return {ok: true};
  });
  const xy = (x, y) => {
    const p = at(2, x, y);
    return {x: p.x, y: p.y};
  }; // old map 2 positions in world coordinates
  await api.post('/api/click', {sessionId: a.id, ...xy(6, 6)});
  await settle();
  assert.ok(a.notices().includes('You see Stander!'), a.notices().join('|'));
  await api.post('/api/click', {sessionId: a.id, ...xy(1, 9)});
  await settle();
  assert.ok(a.notices().includes('You see nothing special.'));
  // Ground objects: money shows its amount, a weapon its condition.
  const spot = at(2, 3, 3),
    area = engine.services.mapSlots.at(spot.mapId, spot.x, spot.y); // ground items are per area
  engine.shared.ground.place(area, {objectId: 6, value: 25, prefix: 0, suffix: 0}, spot.x, spot.y);
  engine.shared.ground.place(area, {objectId: 14, value: 780, prefix: 0, suffix: 0}, spot.x, spot.y);
  await api.post('/api/click', {sessionId: a.id, ...xy(3, 3)});
  await settle();
  const name = n => api.internals.catalog.objects.find(o => o.id === n).name;
  assert.ok(a.notices().includes(`You see 25 ${name(6)}!`), a.notices().join('|'));
  assert.ok(
    a.notices().includes(`You see a ${name(14)}!  Condition: Excellent (100%)`),
    a.notices().join('|'),
  );
  // Off the map, out of sight (more than a screen away) and malformed clicks are refused.
  for (const body of [{x: -1, y: 0}, xy(-20, 0), {x: '1', y: 2}, {x: 1, y: 2, extra: 1}])
    assert.equal(
      (await api.post('/api/click', {sessionId: a.id, ...body})).status,
      400,
      JSON.stringify(body),
    );
  // Map 1541 has the only attribute-12 tiles; a staff-written MAPCLICK script runs there.
  const tile = maps.get(at(1541).mapId).tiles.find(t => t.att === 12 || t.att2 === 12);
  const script = `MAPCLICK${at(1541).mapId}_${tile.x}_${tile.y}`;
  assert.equal(
    (
      await api.post('/api/inspector/script-save', {
        sessionId: a.id,
        name: script,
        source: CRLF(['Sub Main(Player As Long)', '  PlayerMessage(Player, "Clicked!", White)', 'End Sub']),
      })
    ).status,
    200,
  );
  commit(a.id, () => {
    Object.assign(a.session.state, {mapId: at(1541).mapId, x: tile.x === 0 ? 1 : 0, y: tile.y});
    return {ok: true};
  });
  assert.equal((await api.post('/api/click', {sessionId: a.id, x: tile.x, y: tile.y})).status, 200);
  await settle();
  assert.ok(a.notices().includes('Clicked!'), a.notices().join('|'));
});

test('clicking an NPC within its radius opens its menu; too far away it only says so', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Shopper');
  const {commit} = api.internals;
  // Original map 7 (Potion Shop) is a room of its own; its NPC stands at (5, 5) with radius 6.
  commit(a.id, () => {
    Object.assign(a.session.state, {...at(7, 5, 8)});
    return {ok: true};
  });
  const npc = at(7, 5, 5),
    near = await api.post('/api/click', {sessionId: a.id, x: npc.x, y: npc.y});
  assert.equal(near.status, 200);
  assert.equal(near.data.event, 'npc');
  assert.deepEqual(
    near.data.npcMenu,
    {
      id: 7,
      name: 'Granny Korgins',
      greeting: 'Welcome to my lab of alchemy, young one.',
      talk: 5,
      shop: true,
      bank: false,
      repair: false,
      sell: false,
    },
    'the menu rides on the ack',
  );
  await settle();
  assert.ok(
    a.notices().some(n => n.startsWith('Granny Korgins says')),
    a.notices().join('|'),
  );
  // On the overworld, a placement's radius limits who can trade.
  const map = api.internals.maps.get(1),
    placement = map.npcs[0];
  commit(a.id, () => {
    Object.assign(a.session.state, {mapId: 1, x: placement.x, y: placement.y + placement.radius + 1});
    return {ok: true};
  });
  const far = await api.post('/api/click', {sessionId: a.id, x: placement.x, y: placement.y});
  assert.equal(far.status, 200);
  assert.equal(far.data.npcMenu, undefined);
  await settle();
  assert.ok(
    a.notices().some(n => n.endsWith('is too far away.')),
    a.notices().join('|'),
  );
});

test('SetPlayerIsDead: a cleric resurrects a fallen player in place through CLICKPLAYER', async t => {
  const api = await start(t);
  const healer = await player(t, api, 'Healer', {classId: 2}),
    fallen = await player(t, api, 'Fallen');
  const {commit, combatEngine: engine, maps} = api.internals;
  commit(healer.id, () => {
    Object.assign(healer.session.state, {...at(2, 4, 4)});
    healer.session.flags = {90: 1};
    healer.session.inventory.items.push({
      slot: 5,
      objectId: 411,
      value: 0,
      quantity: 1,
      durability: null,
      equipped: false,
      prefix: 0,
      suffix: 0,
    });
    return {ok: true};
  });
  commit(fallen.id, () => {
    Object.assign(fallen.session.state, {...at(2, 5, 4)});
    return {ok: true};
  });
  commit(fallen.id, () => engine.killPlayer(fallen.session, maps.get(at(2).mapId), null));
  assert.ok(fallen.session.death);
  await api.post('/api/look', {
    sessionId: healer.id,
    playerId: api.internals.liveRuntime.slot(fallen.session),
  });
  await settle();
  assert.equal(fallen.session.death, undefined, 'alive again');
  assert.ok(fallen.session.state.hp > 0);
  assert.deepEqual(
    [fallen.session.state.mapId, fallen.session.state.x],
    [at(2, 5, 4).mapId, at(2, 5, 4).x],
    'where they fell, no respawn warp',
  );
  assert.ok(!healer.session.inventory.items.some(i => i.objectId === 411), 'the Living Essence is used');
  assert.ok(fallen.notices().includes('Fallen has been resurrected by Healer'));
});

test('guild founders reset the guild kill and death totals', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Founder');
  const guilds = api.internals.combatEngine.shared.guilds;
  assert.equal(
    (await api.post('/api/guild', {sessionId: a.id, action: 'resetStats'})).data.ok,
    false,
    'not in a guild',
  );
  // Make a guild directly (founding needs level 50 and a fortune).
  guilds.guilds.set(7, {
    id: 7,
    name: 'Testers',
    bank: 0,
    kills: 9,
    deaths: 4,
    members: {0: {name: 'Founder', rank: 3}},
    declarations: [],
  });
  a.session.guild = 7;
  a.session.guildRank = 3;
  await api.post('/api/guild', {sessionId: a.id, action: 'resetStats'});
  assert.deepEqual([guilds.guilds.get(7).kills, guilds.guilds.get(7).deaths], [0, 0]);
  // Lords may clear the guild uniform (opcode 101).
  guilds.guilds.get(7).sprite = 200;
  await api.post('/api/guild', {sessionId: a.id, action: 'clearSprite'});
  assert.equal(guilds.guilds.get(7).sprite, 0);
});

test('accounts cannot be deleted from the game', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Long Lived');
  const r = await api.post('/api/account', {action: 'delete', sessionId: a.id, password: 'pw-secret'});
  assert.equal(r.status, 400);
  assert.ok(api.internals.sharedAccounts.accounts.has(a.username));
  assert.ok(api.internals.sessions.has(a.id));
});

test('/god editban sets or lifts an account ban, online or not', async t => {
  const api = await start(t);
  const gm = await player(t, api, 'Warden'),
    target = await player(t, api, 'Troublemaker');
  gm.session.access = 1;
  const r = await api.post('/api/god', {sessionId: gm.id, text: `editban ${target.username} 3 spamming`});
  assert.equal(r.status, 200);
  await settle();
  const acc = api.internals.sharedAccounts.accounts.get(target.username);
  assert.equal(acc.ban.reason, 'spamming');
  assert.ok(acc.ban.until > Date.now() + 2.9 * 86400000);
  assert.equal(api.internals.liveRuntime.clients.has(target.id), false, 'a banned player is removed');
  await api.post('/api/god', {sessionId: gm.id, text: `editban ${target.username} 0`});
  assert.equal(acc.ban, undefined, '0 days lifts the ban');
});

test("HP bars: guildmates, allies and staff see an injured guild member's HP", async t => {
  const api = await start(t);
  const a = await player(t, api, 'Viewer'),
    b = await player(t, api, 'Hurt'),
    gm = await player(t, api, 'Overseer');
  const {commit, combatEngine: engine, liveRuntime} = api.internals;
  for (const p of [a, b, gm])
    commit(p.id, () => {
      Object.assign(p.session.state, {mapId: 2, x: 2 + [a, b, gm].indexOf(p), y: 2});
      return {ok: true};
    });
  b.session.state.hp = 5;
  const seen = viewer => liveRuntime.peers(viewer.session).find(p => p.name === 'Hurt');
  assert.equal(seen(a).hp, undefined, 'not in a guild: nobody sees it');
  engine.shared.guilds.guilds.set(3, {id: 3, name: 'Red', members: {}, declarations: [{guild: 4, type: 0}]});
  engine.shared.guilds.guilds.set(4, {id: 4, name: 'Blue', members: {}, declarations: []});
  b.session.guild = 3;
  gm.session.access = 1;
  assert.equal(seen(a).hp, undefined, 'a guildless viewer does not');
  assert.equal(seen(gm).hp, 5, 'staff do');
  a.session.guild = 4;
  assert.equal(seen(a).hp, 5, 'an allied guild does (Red declared alliance with Blue)');
  a.session.guild = 3;
  assert.deepEqual([seen(a).hp, seen(a).maxHp], [5, b.session.state.maxHp], 'a guildmate does');
});

test('every map number 1–3000 exists: scripts and staff warp onto blank maps as in the original', async t => {
  const api = await start(t);
  const gm = await player(t, api, 'Explorer');
  gm.session.access = 2;
  const {maps, combatEngine: engine} = api.internals;
  assert.equal(maps.stored(1988), false);
  assert.equal(maps.has(1988), true);
  assert.equal(maps.has(3001), false);
  const blank = maps.get(1988);
  assert.equal(blank.name, '');
  assert.equal(blank.tiles.length, 144);
  assert.ok(blank.tiles.every(t => t.att === 0 && t.ground === 0));
  assert.deepEqual(blank.edges, [], 'no edge warps');
  assert.deepEqual([blank.width, blank.height], [12, 12]);
  assert.equal([...maps.keys()].includes(1988), false, 'blank maps are not listed');
  // The original MAP1988_5_5-style warps: a script warp lands on the blank map.
  const source = CRLF([
    'Sub Main(Player As Long)',
    '  PlayerWarp(Player, 1988, 5, 6)',
    '  PlayerMessage(Player, GetMapName(GetPlayerMap(Player)), White)',
    'End Sub',
  ]);
  assert.equal(
    (await api.post('/api/inspector/script-save', {sessionId: gm.id, name: 'BLANKWARP', source})).status,
    200,
  );
  const r = engine.runHook(gm.session, 'BLANKWARP', []);
  assert.equal(r.error, undefined, r.error);
  assert.deepEqual([gm.session.state.mapId, gm.session.state.x, gm.session.state.y], [1988, 5, 6]);
  assert.deepEqual(
    r.notices.map(n => n.text),
    [''],
    'a blank map has no name',
  );
  // The map data and state are served like any map; walking off an edge with no exit stays put.
  const state = await fetch(`${api.origin}/api/state`, {headers: {'X-Session-Id': gm.id}}).then(r =>
    r.json(),
  );
  assert.equal(state.mapRef.id, 1988);
  const map = await fetch(
    `${api.origin}/api/map?id=1988&version=${encodeURIComponent(state.mapRef.version)}`,
  );
  assert.equal(map.status, 200);
  assert.equal((await api.post('/api/move', {sessionId: gm.id, direction: 'down'})).status, 200);
  assert.equal(gm.session.state.y, 7);
  // Staff warps and /god nextmap (CMap + 1, no skipping) reach blank maps too.
  assert.equal((await api.post('/api/god', {sessionId: gm.id, text: 'warp 2999 1 1'})).status, 200);
  assert.equal(gm.session.state.mapId, 2999);
  await api.post('/api/god', {sessionId: gm.id, text: 'nextmap'});
  assert.equal(gm.session.state.mapId, 3000);
});

test('sprite changes never corrupt the saved class look: uniforms, costumes on other players and /god setclass (soak regression)', async t => {
  const saveFile = path.join(mkdtempSync(path.join(tmpdir(), 'sprites-')), 'save.json');
  let api = await start(t, {saveFile});
  const a = await player(t, api, 'Uniformed'),
    b = await player(t, api, 'Costumed');
  const {combatEngine: engine} = api.internals;
  engine.shared.guilds.guilds.set(9, {
    id: 9,
    name: 'Greens',
    bank: 0,
    sprite: 200,
    members: {0: {name: 'Uniformed', rank: 3}},
    declarations: [],
  });
  a.session.guild = 9;
  a.session.guildRank = 3;
  const base = a.session.sprite;
  // The original Sprite script (run on every respawn) puts non-staff guild members in the uniform.
  assert.equal(engine.runHook(a.session, 'Sprite', []).error, undefined);
  a.session.access = 4;
  assert.equal(a.session.sprite, base, 'the saved sprite stays the class look');
  assert.equal(a.session.spriteOverride, undefined, 'a member simply wears the live uniform');
  assert.equal(api.internals.liveRuntime.peers(b.session).find(p => p.name === 'Uniformed').sprite, 200);
  const state = await fetch(`${api.origin}/api/state`, {headers: {'X-Session-Id': a.id}});
  assert.equal(state.status, 200, 'the player view still works');
  // A script can dress another player; GetPlayerSprite reports what is shown.
  const slotB = api.internals.liveRuntime.slot(b.session);
  assert.equal(
    (
      await api.post('/api/inspector/script-save', {
        sessionId: a.id,
        name: 'DRESSUP',
        source: CRLF([
          'Sub Main(Player As Long)',
          `  SetPlayerSprite(${slotB}, 250)`,
          `  PlayerMessage(Player, Str(GetPlayerSprite(${slotB})), White)`,
          'End Sub',
        ]),
      })
    ).status,
    200,
  );
  assert.deepEqual(
    engine.runHook(a.session, 'DRESSUP', []).notices.map(n => n.text),
    ['250'],
  );
  assert.equal(b.session.spriteOverride, 250);
  assert.equal(api.internals.liveRuntime.peers(a.session).find(p => p.id === slotB).sprite, 250);
  // /god setclass: new class look, full HP, still a valid save.
  b.session.state.hp = 1;
  assert.equal((await api.post('/api/god', {sessionId: a.id, text: 'setclass Costumed 3'})).status, 200);
  assert.equal(b.session.sprite, 3 * 2 + b.session.gender - 1);
  assert.equal(b.session.spriteOverride, undefined);
  assert.equal(b.session.state.hp, b.session.state.maxHp);
  await api.post('/api/account', {action: 'logout', sessionId: a.id});
  await api.post('/api/account', {action: 'logout', sessionId: b.id});
  await api.stop();
  api = await start(t, {saveFile});
  const back = await player(t, api, 'Uniformed', {username: a.username, register: false});
  assert.equal(back.session.spriteOverride, undefined);
  // The uniform follows the guild: clearing it (opcode 101) takes it off members at once.
  const watcher = await player(t, api, 'Onlooker');
  assert.equal(
    api.internals.liveRuntime.peers(watcher.session).find(p => p.name === 'Uniformed').sprite,
    200,
  );
  api.internals.combatEngine.shared.guilds.guilds.get(9).sprite = 0;
  assert.equal(
    api.internals.liveRuntime.peers(watcher.session).find(p => p.name === 'Uniformed').sprite,
    base,
  );
});

test('a session idle past its 30-day lifetime keeps its progress: it goes to the account on the next start', async t => {
  const saveFile = path.join(mkdtempSync(path.join(tmpdir(), 'idle-')), 'save.json');
  let api = await start(t, {saveFile});
  const a = await player(t, api, 'Wanderer');
  api.internals.commit(a.id, () => {
    a.session.inventory.level = 33;
    Object.assign(a.session.state, {...at(2, 4, 4)});
    a.session.touched = Date.now() - 31 * 24 * 3600 * 1000;
    return {ok: true};
  });
  await api.stop();
  api = await start(t, {saveFile});
  assert.equal(api.internals.sessions.has(a.id), false, 'the old session is gone');
  const back = await player(t, api, 'Wanderer', {username: a.username, register: false});
  assert.equal(back.session.inventory.level, 33);
  assert.equal(back.session.state.mapId, at(2).mapId, 'progress kept');
});

test('BootPlayer (staff COMMAND and CTF scripts) disconnects the player with the reason; access 4 cannot be booted', async t => {
  const api = await start(t, {reconnectGrace: 0});
  const gm = await player(t, api, 'Booter'),
    victim = await player(t, api, 'Booted'),
    watcher = await player(t, api, 'Watcher');
  gm.session.access = 4;
  const slot = api.internals.liveRuntime.slot(victim.session);
  assert.equal(
    (
      await api.post('/api/inspector/script-save', {
        sessionId: gm.id,
        name: 'BOOTTEST',
        source: CRLF([
          'Sub Main(Player As Long)',
          `  BootPlayer(${slot}, "Left Guild in CTF")`,
          '  BootPlayer(Player, "nope")',
          'End Sub',
        ]),
      })
    ).status,
    200,
  );
  const r = api.internals.combatEngine.runHook(gm.session, 'BOOTTEST', []);
  assert.equal(r.error, undefined, r.error);
  api.internals.commit(gm.id, () => ({
    ok: true,
    event: 'test',
    notices: r.notices,
    deliveries: r.deliveries,
  }));
  await settle(400);
  assert.equal(api.internals.liveRuntime.clients.has(victim.id), false, 'disconnected');
  assert.ok(api.internals.liveRuntime.clients.has(gm.id), 'access 4 stays');
  assert.ok(
    watcher.notices().includes('Booted has been booted: Left Guild in CTF'),
    watcher.notices().join('|'),
  );
  assert.ok(watcher.notices().includes('Booted has left the game!'));
});

test('position natives work on blank maps above the highest saved map (2152–3000)', async t => {
  const api = await start(t);
  const gm = await player(t, api, 'Far Walker');
  gm.session.access = 2;
  api.internals.commit(gm.id, () => {
    Object.assign(gm.session.state, {...at(2500, 3, 4)});
    return {ok: true};
  });
  const source = CRLF([
    'Sub Main(Player As Long)',
    '  SetPlayerDirection(Player, 2)',
    '  CreatePlayerFloatText(Player, "Here", White)',
    '  PlayerMessage(Player, Str(GetPlayerMap(Player)), White)',
    'End Sub',
  ]);
  assert.equal(
    (await api.post('/api/inspector/script-save', {sessionId: gm.id, name: 'FARMAP', source})).status,
    200,
  );
  const r = api.internals.combatEngine.runHook(gm.session, 'FARMAP', []);
  assert.equal(r.error, undefined, r.error);
  assert.deepEqual(
    r.notices.map(n => n.text),
    ['2500'],
  );
  assert.equal(gm.session.state.direction, 2);
});
