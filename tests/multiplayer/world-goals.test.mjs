// Bounties, the guild vault, guild goals and ranking, world events and the monster book's
// respawn times, through the live server (web-port additions).
import test from 'node:test';
import assert from 'node:assert/strict';
import {start, player, settle, at} from '../helpers/live-world.mjs';
import {MonsterSimulation} from '../../game/monsters/simulation.mjs';

const get = (api, p, route) =>
  fetch(`${api.origin}${route}`, {headers: {'X-Session-Id': p.id}}).then(async r => ({
    status: r.status,
    data: await r.json(),
  }));

test('a bounty counts kills and is claimed once for gold and experience', async t => {
  const api = await start(t);
  const pc = await player(t, api, 'Bounty Hunter');
  const {bounties} = (await get(api, pc, '/api/bounties')).data;
  assert.equal(bounties.length, 4);
  const b = bounties[0],
    def = {id: b.monster.id, experience: 0, flags: 0};
  assert.equal(
    (await api.post('/api/bounties', {sessionId: pc.id, action: 'claim', key: b.key})).data.ok,
    false,
    'not finished',
  );
  api.internals.commit(pc.id, () => {
    for (let i = 0; i < b.count; i++) MonsterSimulation.onKill(pc.session, def);
    return {ok: true};
  });
  await settle(150);
  const gold = () =>
      pc.session.inventory.items.filter(i => i.objectId === 6).reduce((n, i) => n + i.value, 0),
    before = gold(),
    xp = pc.session.character.experience,
    level = pc.session.inventory.level;
  const r = await api.post('/api/bounties', {sessionId: pc.id, action: 'claim', key: b.key});
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  assert.equal(gold(), before + b.reward.gold);
  assert.ok(pc.session.character.experience > xp || pc.session.inventory.level > level, 'experience given');
  assert.equal(
    (await api.post('/api/bounties', {sessionId: pc.id, action: 'claim', key: b.key})).data.ok,
    false,
    'once',
  );
  assert.equal(
    (await api.post('/api/bounties', {sessionId: pc.id, action: 'claim', key: 'nonsense'})).data.ok,
    false,
  );
});

test('the guild vault: members put items in at a bank; only veterans and up take them out', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Vault Lord'),
    m = await player(t, api, 'Vault Member');
  const guilds = api.internals.combatEngine.shared.guilds;
  api.internals.commit(a.id, () => {
    guilds.create({id: 9, name: 'Keepers', sprite: 0, bank: 0});
    const g = guilds.get(9);
    g.members = {1: {name: 'Vault Lord', rank: 2}, 2: {name: 'Vault Member', rank: 0}};
    for (const p of [a, m]) {
      p.session.guild = 9;
      Object.assign(p.session.state, at(5, 5, 5));
    }
    m.session.inventory.items = [
      {slot: 1, objectId: 30, quantity: 1, value: 0, equipped: false, durability: null},
    ];
    return {ok: true};
  });
  const r = await api.post('/api/bank', {sessionId: m.id, action: 'guildDeposit', slot: 1});
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  assert.equal(guilds.get(9).vault.length, 1);
  assert.equal(m.session.inventory.items.length, 0);
  const slot = guilds.get(9).vault[0].slot;
  assert.equal(
    (await api.post('/api/bank', {sessionId: m.id, action: 'guildWithdraw', slot})).data.ok,
    false,
    'a plain member may not take',
  );
  const snap = await fetch(`${api.origin}/api/state`, {headers: {'X-Session-Id': a.id}}).then(r => r.json());
  assert.equal(snap.bank?.guild?.items.length, 1, 'the bank window shows the vault');
  assert.equal(snap.bank.guild.canWithdraw, true);
  assert.equal((await api.post('/api/bank', {sessionId: a.id, action: 'guildWithdraw', slot})).data.ok, true);
  assert.ok(a.session.inventory.items.some(i => i.objectId === 30));
  assert.equal(guilds.get(9).vault.length, 0);
});

test('guild kills count toward the weekly goal; the ranking lists guilds', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Goal Getter');
  const guilds = api.internals.combatEngine.shared.guilds;
  api.internals.commit(a.id, () => {
    guilds.create({id: 4, name: 'Hunters', sprite: 0, bank: 0});
    guilds.get(4).members = {1: {name: 'Goal Getter', rank: 3}};
    a.session.guild = 4;
    return {ok: true};
  });
  api.internals.commit(a.id, () => {
    for (let i = 0; i < 750; i++) MonsterSimulation.onKill(a.session, {id: 1, experience: 0, flags: 0});
    return {ok: true};
  });
  await settle(150);
  assert.equal(guilds.get(4).bank, 750 * 25);
  assert.ok(
    a.notices().some(n => /weekly goal/.test(n)),
    JSON.stringify(a.notices().slice(-3)),
  );
  const r = (await get(api, a, '/api/guild-ranking')).data;
  assert.equal(r.ranking[0].name, 'Hunters');
  assert.equal(r.mine.kills, 750);
  assert.equal(r.mine.done, true);
});

test('world events and the monster book: the board, the next event in the view, respawn times', async t => {
  const api = await start(t);
  const pc = await player(t, api, 'Watcher');
  const ev = (await get(api, pc, '/api/world-events')).data;
  assert.ok(ev.events.some(e => e.id === 'carnage'));
  assert.ok(ev.clock);
  const snap = await fetch(`${api.origin}/api/state`, {headers: {'X-Session-Id': pc.id}}).then(r => r.json());
  assert.ok(snap.nextEvent?.name);
  api.internals.commit(pc.id, () => {
    MonsterSimulation.onKill(pc.session, {id: 56, experience: 0, flags: 0});
    return {ok: true};
  });
  const m = (await get(api, pc, '/api/bestiary')).data.monsters.find(x => x.id === 56);
  assert.ok(Number.isInteger(m.respawn) && m.respawn >= 1, 'a wild monster returns on its own');
  assert.ok(m.lastDefeated >= 0);
});

test('banking an object with a DROPOBJ or GETOBJ script runs the script instead of refusing it', async t => {
  const api = await start(t);
  const pc = await player(t, api, 'Script Banker');
  const objects = JSON.parse(
    (await import('node:fs')).readFileSync(new URL('../../data/game/catalog.json', import.meta.url), 'utf8'),
  ).objects;
  const id =
      [252, 253, 288, 342, 365].find(i =>
        [1, 2, 3, 4, 5, 7, 8, 9].includes(objects.find(o => o.id === i)?.type),
      ) ?? 252,
    o = objects.find(x => x.id === id);
  api.internals.commit(pc.id, () => {
    Object.assign(pc.session.state, at(5, 5, 5));
    pc.session.inventory.items = [
      {
        slot: 1,
        objectId: id,
        quantity: 1,
        value: [1, 2, 3, 4, 8].includes(o.type) ? (o.data[o.type === 8 ? 1 : 0] ?? 0) * 10 : 0,
        equipped: false,
        durability: [1, 2, 3, 4, 8].includes(o.type) ? (o.data[o.type === 8 ? 1 : 0] ?? 0) * 10 : null,
      },
    ];
    return {ok: true};
  });
  const r = await api.post('/api/bank', {sessionId: pc.id, action: 'depositItem', slot: 1});
  assert.doesNotMatch(JSON.stringify(r.data), /Unported/, JSON.stringify(r.data));
});

test('an area left empty resets out of sight; one a player can see keeps its monsters as they walk in', async t => {
  const api = await start(t);
  const pc = await player(t, api, 'Area Watcher');
  const ce = api.internals.combatEngine;
  api.internals.commit(pc.id, () => {
    Object.assign(pc.session.state, {mapId: 1, x: 125, y: 89});
    return {ok: true};
  });
  await settle(1500);
  const areas = () => Object.entries(ce.shared.maps);
  // An area in sight with monsters, nobody inside, its reset long due: it is left alone.
  const inSight = new Set(ce.areasInSight(1, 125, 89, 0).map(a => a.id));
  const here = ce.services.mapSlots.of(pc.session)?.id,
    id = [...inSight].find(a => a !== here);
  const watched = [String(id), ce.mapState(ce.context(pc.session, Date.now()), id).state];
  assert.ok(watched[1] && !watched[1].occupants.length, 'an unoccupied area in sight');
  {
    const area = ce.services.mapSlots.get(Number(watched[0]));
    api.internals.commit(pc.id, () => {
      ce.simulation.spawn(area, watched[1], 20, 2, area.x1 + 3, area.y1 + 3);
      return {ok: true};
    });
  }
  assert.ok(watched[1].monsters.length > 0, 'a monster placed there');
  const before = watched[1].monsters.map(m => m.instanceId);
  ce.shared.maps[watched[0]].resetAt = Date.now() - 200000;
  await settle(1500);
  assert.deepEqual(
    ce.shared.maps[watched[0]].monsters.map(m => m.instanceId).filter(id => before.includes(id)).length > 0,
    true,
    'still there while watched',
  );
  // The player warps far away: once out of sight, the overdue area resets.
  api.internals.commit(pc.id, () => {
    Object.assign(pc.session.state, {mapId: 1, x: 20, y: 200});
    return {ok: true};
  });
  await settle(1800);
  const after = ce.shared.maps[watched[0]];
  assert.equal(after.resetAt, 0, 'reset done');
  assert.ok(!after.monsters.some(m => before.includes(m.instanceId)), 'its old monsters are gone');
});

test('the player card: what they wear and their guild, only for players in sight, never hidden staff', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Card Viewer'),
    b = await player(t, api, 'Card Shown');
  const slot = p => api.internals.liveRuntime.slot(p.session);
  api.internals.commit(b.id, () => {
    Object.assign(b.session.state, {...a.session.state, x: a.session.state.x + 2});
    b.session.inventory.items = [
      {slot: 21, objectId: 1, quantity: 1, value: 5, equipped: true, durability: 5},
    ];
    b.session.description = 'A quiet sort.';
    return {ok: true};
  });
  let r = await get(api, a, `/api/player-card?id=${slot(b)}`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.name, 'Card Shown');
  assert.deepEqual(
    r.data.equipment.map(e => e.objectId),
    [1],
  );
  assert.equal(r.data.description, 'A quiet sort.');
  api.internals.commit(b.id, () => {
    b.session.status = 25;
    return {ok: true};
  });
  assert.equal((await get(api, a, `/api/player-card?id=${slot(b)}`)).status, 404, 'hidden staff');
  api.internals.commit(b.id, () => {
    b.session.status = 0;
    b.session.state.x += 40;
    return {ok: true};
  });
  assert.equal((await get(api, a, `/api/player-card?id=${slot(b)}`)).status, 404, 'out of sight');
  assert.equal((await get(api, a, '/api/player-card?id=0')).status, 400);
});
