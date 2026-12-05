// Unchanged original hooks wired into live gameplay: JOINGAME, tile scripts,
// generic spells, the COMMAND script and player-slot authority beyond slot 1.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from '../../server.mjs';
import {at} from '../helpers/live-world.mjs'; // original map positions in world coordinates

async function start(t, options = {}) {
  const server = await createServer({random: () => 0.9, exposeInternals: true, ...options});
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(
    () =>
      new Promise(r => {
        server.closeAllConnections();
        server.close(r);
      }),
  );
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = async (route, body) => {
    const r = await fetch(origin + route, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(body),
    });
    return {status: r.status, data: await r.json()};
  };
  return {origin, post, internals: server.internals};
}
async function player(t, api, name, {classId = 1} = {}) {
  const username = `t${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
  await api.post('/api/account', {action: 'register', username, password: 'pw-secret'});
  const id = (await api.post('/api/account', {action: 'login', username, password: 'pw-secret'})).data
    .sessionId;
  await api.post('/api/character', {sessionId: id, classId});
  await api.post('/api/appearance', {sessionId: id, gender: 0});
  await api.post('/api/identity', {sessionId: id, name});
  const controller = new AbortController();
  t.after(() => controller.abort());
  const response = await fetch(`${api.origin}/api/events`, {
    headers: {'X-Session-Id': id},
    signal: controller.signal,
  });
  const reader = response.body.getReader(),
    decoder = new TextDecoder(),
    events = [];
  let buffer = '';
  (async () => {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) return;
      buffer += decoder.decode(value);
      let i;
      while ((i = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        const line = block.split('\n').find(l => l.startsWith('data: '));
        if (line) events.push(...(JSON.parse(line.slice(6)).events ?? []));
      }
    }
  })().catch(() => {});
  await new Promise(r => setTimeout(r, 250));
  const session = api.internals.sessions.get(id);
  const notices = () =>
    events
      .flatMap(e => (e.type === 'notice' ? [e.notice] : e.type === 'command.result' ? (e.notices ?? []) : []))
      .map(n => n.text);
  return {id, session, events, notices};
}
const settle = () => new Promise(r => setTimeout(r, 200));

test('JOINGAME runs on login: a new character starts on the original welcome map with its message', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Newcomer');
  assert.equal(a.session.state.mapId, 677, 'level<10 players are warped to "Welcome to Odyssey Classic!"');
  assert.deepEqual([a.session.state.x, a.session.state.y], [2, 2]);
  assert.ok(
    a.notices().some(n => n.startsWith('Welcome to Odyssey!')),
    JSON.stringify(a.notices()),
  );
});

test('stepping onto a script tile runs MAP<map>_<x>_<y>, for players beyond slot 1', async t => {
  const api = await start(t, {joinGame: false});
  await player(t, api, 'Slot One');
  const b = await player(t, api, 'Slot Two');
  assert.equal(api.internals.liveRuntime.slot(b.session), 2);
  // MAP603_4_2: PlayerWarp(Player, 603, 2, 2). Walk onto (4,2) from (5,2).
  Object.assign(b.session.state, {...at(603, 5, 2), direction: 2});
  const r = await api.post('/api/move', {sessionId: b.id, direction: 'left'});
  assert.equal(r.data.ok, true);
  await settle();
  assert.deepEqual(
    [b.session.state.mapId, b.session.state.x, b.session.state.y],
    Object.values(at(603, 2, 2)),
  );
});

test('spells run their unchanged spell<n> script: Void Bolt spends 3 mana and launches its projectile', async t => {
  const api = await start(t, {joinGame: false});
  const m = await player(t, api, 'Caster', {classId: 2});
  m.session.inventory.level = 14;
  api.internals.combatEngine.characters?.apply?.(m.session);
  Object.assign(m.session.state, {...at(56, 5, 5), direction: 1, mana: 20});
  const r = await api.post('/api/cast', {sessionId: m.id, spellId: 119});
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  assert.equal(m.session.state.mana, 17);
  assert.equal(m.session.projectile?.type, 18, 'Effect 18 from the script');
  const again = await api.post('/api/cast', {sessionId: m.id, spellId: 119});
  assert.equal(again.data.ok, false, '450 ms cast timer');
});

test('unknown slash commands reach the original COMMAND script', async t => {
  const api = await start(t, {joinGame: false});
  const a = await player(t, api, 'Partier');
  // (/party is the party system's now, not the script's; /rules is still the script's.)
  const r = await api.post('/api/command', {sessionId: a.id, command: '/rules'});
  assert.equal(r.status, 200);
  await settle();
  assert.ok(a.notices().includes('The Rules of Odyssey'), JSON.stringify(a.notices()));
  // COMMAND chains to Command2/Command3, which decide unknown words themselves.
  const other = await api.post('/api/command', {sessionId: a.id, command: '/definitelynotacommand'});
  assert.equal(other.status, 200);
  assert.equal(other.data.type, 'ack');
});

test('PvP follows Attack Player: guildless players cannot fight on normal maps, PK maps allow it and a kill makes the killer a criminal', async t => {
  const api = await start(t, {joinGame: false});
  const a = await player(t, api, 'Attacker'),
    b = await player(t, api, 'Defender');
  const slotB = api.internals.liveRuntime.slot(b.session);
  const place = old => {
    Object.assign(a.session.state, {...at(old, 5, 5), direction: 3});
    Object.assign(b.session.state, at(old, 6, 5));
    a.session.combat.pvpReadyAt = 0;
  };
  place(1);
  let r = await api.post('/api/combat', {sessionId: a.id, action: 'attackPlayer', playerId: slotB});
  assert.equal(r.data.ok, false, 'Crendale is a friendly map');
  place(12);
  r = await api.post('/api/combat', {sessionId: a.id, action: 'attackPlayer', playerId: slotB});
  assert.equal(r.data.ok, false, 'both players need guilds outside PK maps');
  // PLAYERDIE protects level ≤ 20 victims ("angel of mercy"), which also spares the killer's record.
  place(33);
  b.session.state.hp = 1;
  b.session.inventory.level = 25;
  r = await api.post('/api/combat', {sessionId: a.id, action: 'attackPlayer', playerId: slotB});
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  await settle();
  assert.equal(b.session.state.hp > 0 ? 'alive' : 'dead', 'dead');
  assert.equal(a.session.status, 1, 'killing a non-criminal marks the killer');
});

test('projectile weapons fire their equipped ammunition (Case 72): one arrow per shot, 850 ms apart', async t => {
  const api = await start(t, {joinGame: false});
  const a = await player(t, api, 'Archer');
  Object.assign(a.session.state, {...at(33, 5, 5), direction: 1});
  a.session.inventory.items = [
    {slot: 1, objectId: 30, quantity: 1, value: 70, durability: 70, equipped: true},
    {slot: 2, objectId: 71, quantity: 3, value: 3, durability: null, equipped: true},
  ];
  const r = await api.post('/api/combat', {sessionId: a.id, action: 'shoot'});
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  assert.equal(a.session.inventory.items.find(i => i.objectId === 71).value, 2);
  assert.equal(a.session.projectile.type, 1, 'Arrows Data(2) = projectile type 1');
  assert.equal(a.session.projectile.magic, false);
  assert.equal(
    (await api.post('/api/combat', {sessionId: a.id, action: 'shoot'})).data.ok,
    false,
    'shoot timer',
  );
});

test('projectiles stop at players: arrows hurt through armour, magic has no range limit, guild members shoot past guildless players', async t => {
  const api = await start(t, {joinGame: false});
  const a = await player(t, api, 'Bowman'),
    b = await player(t, api, 'Target Dummy');
  const slotB = api.internals.liveRuntime.slot(b.session),
    engine = api.internals.combatEngine;
  // A row of map 33 with open ground from x=2 to x=6 (no walls, no directional blocks).
  const o = at(33),
    pk = api.internals.maps.get(o.mapId),
    open = (x, y) => {
      const t = pk.tiles.find(t => t.x === o.x + x && t.y === o.y + y);
      return t && !t.att && !t.att2;
    };
  const lane = [...Array(12).keys()].find(y => [2, 3, 4, 5, 6].every(x => open(x, y)));
  assert.ok(lane !== undefined, 'map 33 has an open row');
  Object.assign(a.session.state, {...at(33, 2, lane), direction: 3});
  Object.assign(b.session.state, at(33, 6, lane));
  b.session.state.hp = b.session.state.maxHp = 60;
  a.session.inventory.items = [
    {slot: 1, objectId: 30, quantity: 1, value: 70, durability: 70, equipped: true},
    {slot: 2, objectId: 71, quantity: 3, value: 3, durability: null, equipped: true},
  ];
  assert.equal((await api.post('/api/combat', {sessionId: a.id, action: 'shoot'})).data.ok, true);
  await new Promise(r => setTimeout(r, 900));
  assert.ok(b.session.state.hp < 60, `the arrow hit the player in its path (hp ${b.session.state.hp})`);
  assert.equal(a.session.projectile, undefined, 'the arrow stopped at the player');
  // MagicAttackPlayer (modCombat.bas): no LagHitDistance limit, unlike melee AttackPlayer.
  const map = api.internals.maps.get(at(33).mapId),
    hp = b.session.state.hp;
  const hit = engine.projectileHitPlayer(a.session, map, slotB, 10, true);
  assert.equal(hit.ok, true, JSON.stringify(hit));
  assert.ok(b.session.state.hp < hp);
  // Client pttProject: a guild member's shot passes through guildless players on normal maps.
  const spot = at(12, 6, lane),
    town = api.internals.maps.get(spot.mapId);
  Object.assign(b.session.state, spot);
  Object.assign(a.session.state, at(12, 2, lane));
  a.session.guild = 5;
  b.session.guild = 0;
  assert.equal(engine.projectileBlocker(a.session, town, spot.x, spot.y), null);
  a.session.guild = 0;
  assert.equal(
    engine.projectileBlocker(a.session, town, spot.x, spot.y),
    slotB,
    'guildless shooters are blocked by anyone',
  );
});

test('live monster natives read any map and return the target player slot', async t => {
  const api = await start(t, {joinGame: false});
  const a = await player(t, api, 'Hunter One');
  const engine = api.internals.combatEngine,
    registry = engine.scripts.runtime.registry,
    c = engine.context(a.session);
  c.monsterMaps[713] = {
    monsters: [{index: 0, monsterId: 5, x: 3, y: 4, hp: 20, target: 7, targetIsMonster: false}],
  };
  assert.equal(registry.get('GETMONSTERTARGET')([713, 0], c), 7);
  assert.equal(registry.get('GETMONSTERTARGET')([713, 1], c), 0, 'empty slot');
  registry.get('SETMONSTERTARGET')([713, 0, 2], c);
  assert.equal(c.monsterMaps[713].monsters[0].target, 2);
  assert.equal(registry.get('GETMONSTERX')([713, 0], c), 3);
  assert.equal(registry.get('GETMONSTERTYPE')([713, 0], c), 5);
  assert.equal(registry.get('GETMONSTERHP')([999, 0], c), 0, 'a map nobody is on reads as empty');
});

test('remaining /god commands: float, savewarp/warploc, nextmap, setmy*, setguildsprite, disband and resetmap', async t => {
  const api = await start(t, {joinGame: false});
  const g = await player(t, api, 'Old Gamemaster'),
    b = await player(t, api, 'Bystander');
  const god = text => api.post('/api/god', {sessionId: g.id, text}).then(r => r.data);
  g.session.access = 2;
  Object.assign(g.session.state, at(12, 4, 4));
  Object.assign(b.session.state, at(12, 6, 6));
  const spot = at(12, 3, 3); // FLOAT takes world coordinates on the staff member's map
  assert.equal((await god(`float 12 ${spot.x} ${spot.y} hello`)).ok, false, 'float needs access 3');
  const me = await god('floatme 12 hi there');
  assert.equal(me.ok, true);
  g.session.access = 3;
  assert.equal((await god(`float 12 ${spot.x} ${spot.y} hello`)).ok, true);
  await settle();
  assert.ok(
    b.events.some(e => e.type === 'float.text' && e.event.text === 'hello' && e.event.x === spot.x),
    'map players see the float text',
  );
  assert.equal((await god('savewarp Home')).ok, true);
  Object.assign(g.session.state, at(1, 5, 5));
  assert.equal((await god('warpl home')).ok, true, 'WARPL abbreviation');
  assert.deepEqual(
    [g.session.state.mapId, g.session.state.x, g.session.state.y],
    Object.values(at(12, 4, 4)),
  );
  // NEXTMAP/PREVMAP step through map numbers that are maps (merged originals are skipped).
  const here = g.session.state.mapId;
  assert.equal((await god('nextmap')).ok, true);
  const next = g.session.state.mapId;
  assert.ok(next > here && api.internals.maps.has(next));
  assert.equal((await god('prevmap')).ok, true);
  assert.equal(g.session.state.mapId, here);
  assert.equal((await god('setmystatus 3')).ok, true);
  assert.equal(g.session.status, 3);
  g.session.access = 2;
  assert.equal((await god('setname Bystander Renamed')).ok, false, 'SETNAME needs access 3');
  assert.equal((await god('setmyname Newer Name')).ok, true, 'SETMYNAME needs only 2');
  assert.equal(g.session.name, 'Newer Name');
  api.internals.combatEngine.shared.guilds.guilds.set(9, {
    id: 9,
    name: 'Testers',
    sprite: 0,
    bank: 0,
    members: {},
    declarations: [],
  });
  assert.equal((await god('setguildsprite Testers 40')).ok, true);
  assert.equal(api.internals.combatEngine.shared.guilds.guilds.get(9).sprite, 40);
  assert.equal((await god('remove Testers')).ok, true, 'REMOVE alias of DISBAND');
  assert.equal(api.internals.combatEngine.shared.guilds.guilds.has(9), false);
  assert.equal((await god('resetmap')).ok, true);
  g.session.access = 1;
  assert.equal((await god('resetmap')).ok, false, 'RESETMAP needs access 2');
});

test('/who lists everyone online, /guild balance and motd report from the guild record, and script sprites show to everyone', async t => {
  const api = await start(t, {joinGame: false});
  const a = await player(t, api, 'Lookout'),
    b = await player(t, api, 'Far Away');
  Object.assign(b.session.state, at(3, 5, 5));
  Object.assign(a.session.state, at(12, 5, 5));
  const who = await api.post('/api/info', {sessionId: a.id, topic: 'who'});
  assert.deepEqual(who.data.names, ['Far Away'], 'players on other maps are listed too');
  b.session.status = 25;
  assert.deepEqual(
    (await api.post('/api/info', {sessionId: a.id, topic: 'who'})).data.names,
    [],
    'status 25 is hidden',
  );
  const guilds = api.internals.combatEngine.shared.guilds.guilds;
  guilds.set(4, {
    id: 4,
    name: 'Watchers',
    sprite: 0,
    bank: 500,
    members: {0: {name: 'Lookout'}},
    declarations: [],
  });
  a.session.guild = 4;
  a.session.guildRank = 3;
  assert.equal((await api.post('/api/guild', {sessionId: a.id, action: 'balance'})).data.ok, true);
  assert.equal((await api.post('/api/guild', {sessionId: a.id, action: 'viewMotd'})).data.ok, true);
  await settle();
  assert.ok(
    a
      .notices()
      .some(n => /^Your guild has 500 gold in the bank\. {2}Your guild upkeep is \d+ per day\.$/.test(n)),
    JSON.stringify(a.notices()),
  );
  assert.ok(a.notices().some(n => /does not currently have a message of the day/.test(n)));
  // SetPlayerSprite(p, n) costumes win over the uniform; SetPlayerSprite(p, 0) restores it.
  const engine = api.internals.combatEngine,
    registry = engine.scripts.runtime.registry,
    c = engine.context(a.session);
  registry.get('SETPLAYERSPRITE')([c.playerId, 77], c);
  assert.equal(a.session.spriteOverride, 77);
  Object.assign(b.session.state, at(12, 6, 5));
  b.session.status = 0;
  const seen = api.internals.liveRuntime.peers(b.session).find(p => p.name === 'Lookout');
  assert.equal(seen.sprite, 77);
  registry.get('SETPLAYERSPRITE')([c.playerId, 0], c);
  assert.equal(a.session.spriteOverride, undefined);
});

test('map resets clear the shared ground and doors players see (script ResetMap and /god resetmap)', async t => {
  const api = await start(t, {joinGame: false});
  const g = await player(t, api, 'Map Keeper');
  g.session.access = 2;
  // Old map 12 is an area of the overworld (docs/world-merge.md): ground items, doors and
  // resets are per area; /god resetmap resets the staff member's area.
  const o = at(12),
    engine = api.internals.combatEngine;
  Object.assign(g.session.state, at(12, 5, 5));
  const map = engine.services.mapSlots.at(o.mapId, o.x + 5, o.y + 5);
  const open = map.tiles.find(t => !t.att && !t.att2),
    keep = map.tiles.find(t => t.att === 5 || t.att2 === 5);
  const dropped = () =>
    engine.shared.ground.list(map).filter(i => !i.mapGround && i.x === open.x && i.y === open.y);
  assert.equal(engine.shared.ground.drop(map, {objectId: 27, value: 1, x: open.x, y: open.y}).ok, true);
  assert.equal(dropped().length, 1);
  engine.shared.doors.openOrdinaryDoor(o.mapId, o.x + 1, o.y + 1, Date.now());
  assert.equal((await api.post('/api/god', {sessionId: g.id, text: 'resetmap'})).data.ok, true);
  assert.equal(dropped().length, 0, '/god resetmap removes dropped items');
  assert.equal(engine.shared.doors.listOpen(o.mapId).length, 0, 'and closes doors');
  // Script ResetMapArea (a converted ResetMap(12)) from another player's context resets the same shared state.
  assert.equal(engine.shared.ground.drop(map, {objectId: 27, value: 1, x: open.x, y: open.y}).ok, true);
  const c = engine.context(g.session);
  engine.scripts.runtime.registry.get('RESETMAPAREA')([o.mapId, o.x, o.y, o.x + 11, o.y + 11], c);
  engine.sync(c);
  assert.equal(dropped().length, 0, 'script ResetMap removes dropped items');
  if (keep) {
    assert.equal(engine.shared.ground.drop(map, {objectId: 27, value: 1, x: keep.x, y: keep.y}).ok, true);
    await api.post('/api/god', {sessionId: g.id, text: 'resetmap'});
    assert.ok(
      engine.shared.ground.list(map).some(i => i.x === keep.x && i.y === keep.y && !i.mapGround),
      'items on Att 5 tiles stay',
    );
  }
});

test('live tile, guild hall, PvP check and player effect natives use shared state', async t => {
  const api = await start(t, {joinGame: false});
  const a = await player(t, api, 'Door Watcher'),
    b = await player(t, api, 'Second Party');
  const engine = api.internals.combatEngine,
    reg = engine.scripts.runtime.registry;
  const slotA = api.internals.liveRuntime.slot(a.session),
    slotB = api.internals.liveRuntime.slot(b.session);
  // A door another player opened reads as Att 0 for everyone.
  const [mapId, door] = [...api.internals.maps]
    .map(([id, m]) => [id, m.tiles.find(t => t.att === 2)])
    .find(([, d]) => d);
  const c = engine.context(a.session);
  assert.equal(reg.get('GETTILEATT')([mapId, door.x, door.y], c), 2);
  engine.shared.doors.openOrdinaryDoor(mapId, door.x, door.y, Date.now());
  assert.equal(reg.get('GETTILEATT')([mapId, door.x, door.y], engine.context(a.session)), 0);
  engine.shared.guilds.guilds.set(6, {
    id: 6,
    name: 'Hallers',
    sprite: 0,
    bank: 0,
    hall: 3,
    members: {},
    declarations: [],
  });
  assert.equal(reg.get('GETGUILDHALL')([6], c), 3);
  assert.equal(reg.get('GETGUILDHALL')([7], c), 0);
  Object.assign(a.session.state, at(33, 5, 5));
  Object.assign(b.session.state, at(33, 6, 5));
  assert.equal(reg.get('CANATTACKPLAYER')([slotA, slotB], engine.context(a.session)), -1, 'PK map');
  Object.assign(a.session.state, at(12, 5, 5));
  Object.assign(b.session.state, at(12, 6, 5));
  assert.equal(
    reg.get('CANATTACKPLAYER')([slotA, slotB], engine.context(a.session)),
    0,
    'guildless on a normal map',
  );
  const fx = engine.context(a.session);
  reg.get('CREATEPLAYEREFFECT')([at(12).mapId, slotA, slotB, 3, 40, 8, 0], fx);
  assert.equal(fx.visualEffects.at(-1).kind, 'player');
  assert.equal(fx.visualEffects.at(-1).player, slotB);
});

test('staff commands need access; bans refuse login until they expire', async t => {
  const api = await start(t, {joinGame: false, admins: {}});
  const a = await player(t, api, 'Plain User');
  assert.equal((await api.post('/api/god', {sessionId: a.id, text: 'global hi'})).data.ok, false);
  a.session.access = 1;
  const b = await player(t, api, 'Troublemaker');
  const g = await api.post('/api/god', {sessionId: a.id, text: 'global hello world'});
  assert.equal(g.data.ok, true);
  await settle();
  assert.ok(b.notices().includes('Server Message: [Plain User] hello world'));
  assert.equal(
    (await api.post('/api/god', {sessionId: a.id, text: 'motd new rules'})).data.ok,
    false,
    'motd needs access 3',
  );
  const ban = await api.post('/api/god', {sessionId: a.id, text: 'ban Troublemaker 2 spamming'});
  assert.equal(ban.data.ok, true);
  const username = b.session.user;
  const login = await api.post('/api/account', {action: 'login', username, password: 'pw-secret'});
  assert.equal(login.status, 403);
  assert.match(login.data.error, /banned.*spamming/);
});
