import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from '../../server.mjs';
import {Shops} from '../../game/npcs/shops.mjs';
import {SharedGuilds} from '../../game/guilds/state.mjs';
import {GuildService} from '../../game/guilds/guilds.mjs';
import {GuildChatSystem} from '../../game/chat/public.mjs';
import {LiveServer} from '../../game/live/live-server.mjs';

const json = f => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));

async function start(t) {
  const server = await createServer({devJump: true, random: () => 0.9, joinGame: false});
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
  return {origin, post};
}
// A live player with a class, look and name, connected to the event stream.
async function player(t, api, name, mapId) {
  const username = `t${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
  await api.post('/api/account', {action: 'register', username, password: 'pw-secret'});
  const id = (await api.post('/api/account', {action: 'login', username, password: 'pw-secret'})).data
    .sessionId;
  await api.post('/api/character', {sessionId: id, classId: 1});
  await api.post('/api/appearance', {sessionId: id, gender: 0});
  await api.post('/api/identity', {sessionId: id, name});
  if (mapId) await api.post('/api/jump', {sessionId: id, mapId});
  const controller = new AbortController();
  t.after(() => controller.abort());
  const response = await fetch(`${api.origin}/api/events`, {
    headers: {'X-Session-Id': id},
    signal: controller.signal,
  });
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  const events = [];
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
  await new Promise(r => setTimeout(r, 200));
  return {
    id,
    events,
    chats: () => events.filter(e => e.type === 'chat.public').map(e => e.message),
    result: cid => events.find(e => e.type === 'command.result' && e.id === cid),
  };
}
const settle = () => new Promise(r => setTimeout(r, 250));

test('say reaches the speaker and the players who can see them only, with original wording fields', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Alpha One', 3),
    b = await player(t, api, 'Bravo Two', 3),
    c = await player(t, api, 'Charlie Three', 8); // two in Lord Bob's House, one in the inn
  const r = await api.post('/api/chat', {sessionId: a.id, channel: 'say', text: 'hello there'});
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, true);
  await settle();
  assert.deepEqual(
    a.chats().map(m => [m.channel, m.direction, m.text]),
    [['say', 'outgoing', 'hello there']],
  );
  assert.deepEqual(
    b.chats().map(m => [m.channel, m.direction, m.sender.name, m.text]),
    [['say', 'incoming', 'Alpha One', 'hello there']],
  );
  assert.equal(c.chats().length, 0);
});

test('MAPSAY runs the unchanged map script: a Stop result keeps the line private and returns its messages', async t => {
  const api = await start(t);
  // ZONESAY3 (Lord Bob's House; MAPSAY3 in the original): "knight" asks for 50000 gold; a new character cannot pay.
  const a = await player(t, api, 'Quester', 3),
    b = await player(t, api, 'Listener', 3);
  const r = await api.post('/api/chat', {sessionId: a.id, channel: 'say', text: 'knight'});
  assert.equal(r.data.ok, true);
  await settle();
  const result = a.result(r.data.commandId);
  assert.ok(
    result.notices.some(n => n.text === 'You do not have enough gold!'),
    JSON.stringify(result),
  );
  assert.equal(b.chats().length, 0, 'a stopped MAPSAY line is not broadcast');
  assert.equal(a.chats().length, 0);
});

test('broadcast runs the original BROADCAST script, which disables broadcasting while world flag 2 is zero', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Crier', 1),
    b = await player(t, api, 'Far Away', 12);
  const r = await api.post('/api/chat', {sessionId: a.id, channel: 'broadcast', text: 'anyone?'});
  assert.equal(r.data.ok, true);
  await settle();
  assert.ok(a.result(r.data.commandId).notices.some(n => n.text === 'Broadcast is currently disabled.'));
  assert.equal(b.chats().length, 0);
});

test('live fan-out: broadcast reaches every map, guild chat reaches members only', () => {
  const sessions = {
    a: {state: {mapId: 1}, character: {}, name: 'A', guild: 7},
    b: {state: {mapId: 9}, character: {}, name: 'B', guild: 7},
    c: {state: {mapId: 1}, character: {}, name: 'C', guild: 0},
  };
  const written = {};
  const live = new LiveServer({
    view: id => ({state: sessions[id].state, worldEpoch: 'e'}),
    advance() {},
    session: id => sessions[id],
  });
  for (const [id, slot] of [
    ['a', 1],
    ['b', 2],
    ['c', 3],
  ]) {
    written[id] = [];
    live.clients.set(id, {
      slot,
      streams: new Set([
        {
          res: {destroyed: false, writableLength: 0, write: t => written[id].push(t)},
          last: {state: sessions[id].state, worldEpoch: 'e'},
        },
      ]),
    });
  }
  const sent = channel => ({
    chat: {
      channel,
      sender: {id: 'a', name: 'A'},
      text: 'x',
      ...(channel === 'broadcast' ? {global: true} : {guildId: 7}),
    },
  });
  live.publish('a', sent('broadcast'));
  for (const id of ['a', 'b', 'c']) assert.match(written[id].join(''), /"channel":"broadcast"/, id);
  for (const id of ['a', 'b', 'c']) written[id] = [];
  live.publish('a', sent('guild'));
  assert.match(written.a.join(''), /"channel":"guild"/);
  assert.match(written.b.join(''), /"channel":"guild"/);
  assert.doesNotMatch(written.c.join(''), /"channel":"guild"/);
});

test('guild rules follow the original server: levels, prices, invites, ranks and CheckGuild disband', () => {
  const store = new SharedGuilds(),
    guilds = new GuildService(store, {npcNames: ['Garad']});
  const make = (id, name, level, gold) => ({
    id,
    name,
    character: {},
    inventory: {
      level,
      items: gold ? [{slot: 1, objectId: 6, value: gold, quantity: gold, equipped: false}] : [],
    },
    state: {hp: 1},
  });
  const founder = make('f', 'Founder', 50, 999999),
    low = make('l', 'Lowbie', 10, 5000),
    m1 = make('m1', 'Member One', 30, 1000),
    m2 = make('m2', 'Member Two', 30, 2000);
  assert.match(guilds.create(make('x', 'Poor', 50, 10), 'Rich Club', {}).message, /999999 gold/);
  assert.match(guilds.create(low, 'Club', {}).message, /Level 50/);
  assert.match(guilds.create(founder, 'Garad', {}).message, /already used/);
  assert.equal(guilds.create(founder, 'Knights', {}).ok, true);
  assert.equal(founder.guild, 1);
  assert.equal(founder.guildRank, 3);
  assert.equal(founder.inventory.items.length, 0, 'creation spends the whole 999999');
  assert.equal(guilds.join(m1).message, 'You have not been invited to join any guild.');
  assert.equal(guilds.invite(m1, founder).ok, false, 'members without a guild cannot invite');
  assert.equal(guilds.invite(founder, low).ok, true);
  assert.match(guilds.join(low).message, /Level 30/);
  for (const m of [m1, m2]) {
    assert.equal(guilds.invite(founder, m).ok, true);
    assert.equal(guilds.join(m).ok, true);
  }
  assert.equal(m1.inventory.items.length, 0, 'joining costs exactly 1000 gold');
  assert.equal(m2.inventory.items[0].value, 1000);
  assert.equal(guilds.invite(m1, low).ok, false, 'rank 0 members cannot invite');
  assert.equal(guilds.setRank(founder, 1, 2).ok, true);
  assert.equal(guilds.sync(m1), store.get(1));
  assert.equal(m1.guildRank, 2);
  assert.equal(guilds.payBank(m2, 500).ok, true);
  assert.equal(store.get(1).bank, 500);
  assert.equal(guilds.declare(founder, 1, 1).ok, false, 'cannot declare on own guild');
  const chat = new GuildChatSystem().chat(m2, {text: 'hi'});
  assert.equal(chat.chat.guildId, 1);
  assert.equal(chat.chat.members, undefined);
  const left = guilds.leave(m2, [founder, m1, m2]);
  assert.match(left.message, /disbanded/);
  assert.equal(store.get(1), null);
  assert.equal(founder.guild, 0);
  assert.equal(m1.guild, 0);
});

test('selling follows ProcessSellItem: sell flag, prorated durability, stacks and equipped refusal', () => {
  const shops = new Shops(json('../../data/game/npcs.json'), json('../../data/game/catalog.json'));
  const session = items => ({state: {mapId: 326, hp: 10, x: 5, y: 5}, inventory: {items}});
  const tradingPost = {id: 326, npc: 7},
    garad = {id: 4, npc: 1};
  const dagger = (slot, value, equipped = false) => ({
    slot,
    objectId: 1,
    quantity: 1,
    value,
    durability: value,
    equipped,
  });
  assert.equal(
    shops.sell({...session([dagger(1, 100)]), state: {mapId: 4, hp: 10}}, garad, 1).message,
    'You cannot sell items here!',
  );
  const full = session([dagger(1, 100)]);
  assert.equal(shops.sell(full, tradingPost, 1).ok, true);
  assert.deepEqual(
    full.inventory.items.map(i => [i.objectId, i.value]),
    [[6, 10]],
    'full durability sells for the whole SellPrice',
  );
  const worn = session([
    dagger(2, 25),
    {slot: 3, objectId: 6, quantity: 4, value: 4, durability: null, equipped: false},
  ]);
  assert.equal(shops.sell(worn, tradingPost, 2).ok, true);
  assert.equal(
    worn.inventory.items.find(i => i.objectId === 6).value,
    6,
    '25/100 durability → CLng(2.5)=2 gold, added to the existing stack',
  );
  assert.match(shops.sell(session([dagger(1, 100, true)]), tradingPost, 1).message, /unequip/);
  assert.match(shops.sell(session([]), tradingPost, 1).message, /No such object/);
});

test('guild halls, MOTD and the daily upkeep follow the original server', () => {
  const store = new SharedGuilds();
  const hallMap = {id: 251, tiles: [{x: 3, y: 3, att: 8, attData: [4, 4, 1, 0], att2: 0}]};
  const guilds = new GuildService(store, {
    halls: [{id: 1, name: 'Darkcone', price: 280000, upkeep: 20000}],
    maps: new Map([[251, hallMap]]),
  });
  const make = (id, name) => ({
    id,
    name,
    character: {},
    inventory: {
      level: 60,
      items: [{slot: 1, objectId: 6, value: 2000000, quantity: 2000000, equipped: false}],
    },
    state: {hp: 1, mapId: 251},
  });
  const founder = make('f', 'Founder');
  guilds.create(founder, 'Builders', {});
  const members = ['A', 'B', 'C', 'D'].map((n, i) => make(`m${i}`, `Member ${n}`));
  for (const m of members) {
    guilds.invite(founder, m);
    guilds.join(m);
  }
  const guild = store.get(1);
  assert.match(guilds.buyHall(founder).message, /enough money/);
  guild.bank = 300000;
  assert.equal(guilds.buyHall(founder).ok, true);
  assert.equal(guild.hall, 1);
  assert.equal(guild.bank, 20000);
  assert.equal(guilds.describe(founder).hallHere.owner.name, 'Builders');
  assert.equal(guilds.setMotd(members[0], 'hello').ok, false, 'members cannot set the MOTD');
  assert.equal(guilds.setMotd(founder, 'Raid at dusk').ok, true);
  assert.equal(guilds.newDay(100, []).length, 0);
  assert.equal(guild.bank, 0, 'pays 20000 upkeep');
  guilds.newDay(101, []);
  assert.equal(guild.bank, -20000);
  assert.equal(guild.dueDate, 103, 'two days of grace once in debt');
  guilds.newDay(102, []);
  assert.ok(store.get(1), 'still within grace');
  const notes = guilds.newDay(103, [founder]);
  assert.equal(store.get(1), null);
  assert.match(notes[0].text, /failed to pay/);
  assert.equal(founder.guild, 0);
});
