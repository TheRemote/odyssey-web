import test from 'node:test';
import assert from 'node:assert/strict';
import {MapChat} from '../../game/chat/public.mjs';
import {PrivateTells} from '../../game/chat/tells.mjs';
import {LiveServer} from '../../game/live/live-server.mjs';
const actor = () => ({
  name: 'Red Fox',
  character: {classId: 1},
  flags: {},
  state: {mapId: 1, hp: 20, mana: 0},
});
const map = {id: 1, exits: {up: 2, down: 1, left: 2, right: 0}};

test('a yell reaches everyone within twice the sight range, once each (the original reached the neighbouring maps)', () => {
  const here = {mapId: 1, x: 50, y: 50, hp: 20, mana: 0},
    a = {...actor(), state: {...here}},
    near = {...actor(), name: 'Blue Fox', state: {...here, x: here.x + 24}},
    far = {...actor(), name: 'Far Fox', state: {...here, x: here.x + 25}};
  const records = {a, near, far},
    packets = {a: [], near: [], far: []};
  const view = id => ({worldEpoch: 'test', state: records[id].state, players: [], combat: {monsters: []}});
  const live = new LiveServer({
    session: id => records[id],
    view,
    onError: error => {
      throw error;
    },
  });
  for (const [i, id] of ['a', 'near', 'far'].entries())
    live.clients.set(id, {
      slot: i + 1,
      streams: new Set([
        {
          sequence: 0,
          last: structuredClone(view(id)),
          res: {write: value => packets[id].push(JSON.parse(value.split('data: ')[1]))},
        },
      ]),
    });
  const result = new MapChat().send(a, {channel: 'yell', text: 'Hello'}, live.players(), map, 10000);
  live.publish('a', result);
  const chats = id => packets[id].flatMap(p => p.events).filter(e => e.type === 'chat.public');
  assert.deepEqual(
    chats('a').map(e => e.message.direction),
    ['outgoing'],
  );
  assert.deepEqual(
    chats('near').map(e => e.message.direction),
    ['incoming'],
    '24 tiles away',
  );
  assert.equal(chats('far').length, 0, '25 tiles away is out of range');
});

test('say/tell/emote/yell share one FloodTimer; overflowing it autosquelches for everyone to see (modProcess.bas)', () => {
  const chat = new MapChat(),
    s = actor(),
    peer = {...actor(), name: 'Blue Fox'},
    players = {1: s, 2: peer},
    request = {channel: 'yell', text: 'Hello'};
  for (let i = 0; i < 5; i++) assert.equal(chat.send(s, request, players, map, 10000).ok, true);
  assert.equal(s.tellFloodAt, 16000, 'yell costs 1200 ms');
  const squelched = chat.send(s, {...request, channel: 'emote'}, players, map, 10000);
  assert.equal(squelched.ok, false);
  assert.equal(s.flags[41], 5, 'Flag(41)=5; the jailtimer script counts it down');
  assert.deepEqual(squelched.notices, [{text: 'Red Fox has been autosquelched!', color: 15}]);
  assert.deepEqual(squelched.deliveries, [{player: 2, text: 'Red Fox has been autosquelched!', color: 15}]);
  assert.deepEqual(new PrivateTells().send(s, {target: 'Blue Fox', text: 'hello'}, players, 10000).notices, [
    {text: 'Nobody hears your pitiful cries.', color: 7},
  ]);
  const edge = actor();
  for (let i = 0; i < 5; i++) chat.send(edge, {channel: 'emote', text: 'Hi'}, {1: edge}, map, 10000);
  assert.equal(
    chat.send(edge, {channel: 'emote', text: 'Hi'}, {1: edge}, map, 10000).ok,
    true,
    'exactly 5000 ms ahead is accepted; only >5000 squelches',
  );
  const staff = actor();
  staff.access = 1;
  for (let i = 0; i < 10; i++) assert.equal(chat.send(staff, request, {1: staff}, map, 10000).ok, true);
  assert.equal(staff.tellFloodAt, undefined, 'staff are never charged');
});

test('public chat honors source mute/death/name/connection checks without charging mana', () => {
  const chat = new MapChat();
  for (const key of [40, 41]) {
    const s = actor();
    s.flags[key] = 1;
    assert.equal(chat.send(s, {channel: 'emote', text: 'Hi'}, {1: s}, map).ok, false);
    assert.equal(s.tellFloodAt, undefined);
  }
  const s = actor();
  for (const field of ['death', 'name', 'character']) {
    const value = s[field];
    s[field] = field === 'death' ? {} : null;
    assert.equal(chat.send(s, {channel: 'emote', text: 'Hi'}, {1: s}, map).ok, false);
    s[field] = value;
  }
  assert.equal(chat.send(s, {channel: 'emote', text: 'Hi'}, {}, map).ok, false);
  assert.equal(s.state.mana, 0);
});

test('bounded public chat input preserves accepted bytes and rejects unsupported channels/encoding', () => {
  const chat = new MapChat(),
    s = actor();
  for (const channel of ['emote', 'yell']) {
    for (const text of ['', 'x'.repeat(513), 'tab\t', 'line\n', '\0', 'é'])
      assert.equal(chat.valid({channel, text}), false);
    for (const text of [' ', ' x ', 'x'.repeat(512), '<script>alert(1)</script>']) {
      const r = chat.send(s, {channel, text}, {1: s}, map, 10000);
      assert.equal(chat.valid({channel, text}), true);
      if (r.ok) assert.equal(r.chat.text, text);
    }
  }
  for (const channel of ['say', 'broadcast', 'guild', '', null])
    assert.equal(chat.valid({channel, text: 'Hi'}), false);
});
