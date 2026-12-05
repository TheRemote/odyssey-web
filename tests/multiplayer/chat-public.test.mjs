import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from '../../server.mjs';
import {reduceWorldEvents} from '../../public/world-protocol.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {breakSave, readSave, savedText} from '../helpers/save-files.mjs';

async function start(t, saveFile = null) {
  const server = await createServer({devJump: true, saveFile, random: () => 0.99, joinGame: false});
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    server.closeAllConnections();
    await new Promise(r => server.close(r));
  };
  t.after(close);
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = async (route, data) => {
    const r = await fetch(origin + route, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(data),
    });
    return {status: r.status, data: await r.json()};
  };
  const state = async id => {
    const r = await fetch(`${origin}/api/state`, {headers: {'X-Session-Id': id}});
    assert.equal(r.status, 200);
    return r.json();
  };
  return {origin, post, state, close};
}
async function player(api, username, name, mapId) {
  assert.equal(
    (await api.post('/api/account', {action: 'register', username, password: 'testpassword'})).status,
    201,
  );
  const login = await api.post('/api/account', {action: 'login', username, password: 'testpassword'});
  assert.equal(login.status, 200);
  const id = login.data.sessionId;
  for (const [route, data] of [
    ['character', {classId: 1}],
    ['appearance', {gender: 0}],
    ['identity', {name}],
    ['jump', {mapId}],
  ]) {
    const r = await api.post('/api/' + route, {sessionId: id, ...data});
    assert.equal(r.status, 200);
    assert.equal(r.data.ok, true);
  }
  return id;
}
async function stream(t, api, id) {
  const controller = new AbortController();
  t.after(() => controller.abort());
  const response = await fetch(`${api.origin}/api/events`, {
    headers: {'X-Session-Id': id},
    signal: controller.signal,
  });
  assert.equal(response.status, 200);
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let buffer = '',
    state = {};
  return {
    get state() {
      return state;
    },
    async expectNoChat(ms = 250) {
      const timer = setTimeout(() => controller.abort(), ms);
      try {
        for (;;) {
          await this.next();
          assert.equal(state.mapChat?.length ?? 0, 0, 'off-map chat leak');
        }
      } catch (error) {
        if (error.name !== 'AbortError') throw error;
      } finally {
        clearTimeout(timer);
      }
    },
    async next(timeout = 2000) {
      const timer = setTimeout(() => controller.abort(), timeout);
      try {
        for (;;) {
          const end = buffer.indexOf('\n\n');
          if (end >= 0) {
            const block = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const line = block.split('\n').find(v => v.startsWith('data: '));
            if (!line) continue;
            const p = JSON.parse(line.slice(6));
            if (!p.snapshot && !p.events) continue;
            state = p.snapshot ?? reduceWorldEvents(state, p.events);
            return p;
          }
          const {value, done} = await reader.read();
          assert.equal(done, false);
          buffer += decoder.decode(value, {stream: true});
        }
      } finally {
        clearTimeout(timer);
      }
    },
    async until(test) {
      for (let i = 0; i < 40; i++) {
        const packet = await this.next();
        if (test(state)) return {packet, state};
      }
      assert.fail('Public message was not delivered');
    },
  };
}

test('public chat rejects forged routing, unsupported text and unavailable sessions', async t => {
  const api = await start(t),
    a = await player(api, 'BoundsAccountA', 'Bounds Red', 1),
    b = await player(api, 'BoundsAccountB', 'Bounds Blue', 1),
    sa = await stream(t, api, a);
  await sa.next();
  for (const request of [
    {channel: 'yell', text: ''},
    {channel: 'emote', text: 'x'.repeat(513)},
    {channel: 'emote', text: 'tab\t'},
    {channel: 'yell', text: 'é'},
    {channel: 'emote', text: 'hi', mapIds: [54]},
    {channel: 'emote', text: 'hi', sender: {name: 'fake'}},
  ])
    assert.equal((await api.post('/api/chat', {sessionId: a, ...request})).status, 400);
  // Valid 'say' channel should now work
  const validSay = await api.post('/api/chat', {sessionId: a, channel: 'say', text: 'hi'});
  assert.equal(validSay.status, 200);
  assert.equal(
    (await api.post('/api/chat', {sessionId: 'unknown', channel: 'emote', text: 'hi'})).status,
    404,
  );
  assert.equal(
    (await api.post('/api/chat', {sessionId: b, channel: 'emote', text: 'hi'})).status,
    409,
    'an HTTP token without a connected live slot cannot speak',
  );
});

test('failed public-chat commit publishes nothing and rolls back shared flood debt; text never persists', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'map-chat-rollback-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  const file = path.join(dir, 'save.json'),
    api = await start(t, file);
  const a = await player(api, 'RollbackChatA', 'Rollback Red', 1),
    b = await player(api, 'RollbackChatB', 'Rollback Blue', 1),
    sa = await stream(t, api, a),
    sb = await stream(t, api, b);
  await sa.next();
  await sb.next();
  await new Promise(r => setTimeout(r, 5));
  const restore = breakSave(file);
  const originalError = console.error,
    expectedErrors = [];
  t.mock.method(console, 'error', (...args) => {
    if (args[0]?.code === 'EISDIR') expectedErrors.push(args[0]);
    else originalError(...args);
  });
  const failed = await api.post('/api/chat', {
    sessionId: a,
    channel: 'emote',
    text: 'UNCOMMITTED_PUBLIC_TEXT',
  });
  assert.ok(expectedErrors.length >= 1, 'exercised real filesystem commit failure');
  restore();
  assert.equal(failed.status, 500);
  await sb.expectNoChat();
  // The flood budget wears off with time: on a slow machine the sends themselves take a while, so
  // the squelch is looked for over a few more lines (it must not come before the seventh).
  for (let i = 0; i < 6; i++)
    assert.equal(
      (await api.post('/api/chat', {sessionId: a, channel: 'emote', text: 'COMMITTED_PUBLIC_TEXT'})).data.ok,
      true,
      'failed send must not consume flood budget',
    );
  let squelched = false;
  for (let i = 0; i < 6 && !squelched; i++)
    squelched =
      (await api.post('/api/chat', {sessionId: a, channel: 'yell', text: 'too fast'})).data.event ===
      'blocked';
  assert.ok(squelched, 'continued fast lines autosquelch');
  await sa.until(s => s.mapChat?.some(m => m.text === 'COMMITTED_PUBLIC_TEXT'));
  const saved = savedText(file);
  for (const forbidden of ['UNCOMMITTED_PUBLIC_TEXT', 'COMMITTED_PUBLIC_TEXT', 'tellFloodAt', 'mapChat'])
    assert.equal(saved.includes(forbidden), false);
  assert.deepEqual((await api.state(a)).mapChat, [], 'state snapshots are not a message archive');
});

test('public chat form and its module ship together on the static allowlist', async t => {
  const api = await start(t),
    html = await (await fetch(api.origin + '/')).text();
  assert.match(html, /id="chat-form"/);
  assert.match(html, /id="chat-input"/);
  assert.equal((await fetch(api.origin + '/chat.mjs')).status, 200);
  assert.equal((await fetch(api.origin + '/game/chat/public.mjs')).status, 404);
});

test('emotes reach the players who can see the speaker only, carrying public identity and no mana charge', async t => {
  const api = await start(t),
    a = await player(api, 'ChatAccountA', 'Chat Red', 1),
    b = await player(api, 'ChatAccountB', 'Chat Blue', 1),
    c = await player(api, 'ChatAccountC', 'Chat Green', 8); // the inn: another map
  const sa = await stream(t, api, a),
    sb = await stream(t, api, b),
    sc = await stream(t, api, c);
  await sa.next();
  await sb.next();
  await sc.next();
  const before = await api.state(a),
    sent = await api.post('/api/chat', {sessionId: a, channel: 'emote', text: 'waves to the travelers.'});
  assert.equal(sent.status, 200);
  assert.equal(sent.data.ok, true);
  assert.equal(sent.data.type, 'ack');
  assert.ok(Buffer.byteLength(JSON.stringify(sent.data)) < 220);
  const own = await sa.until(s => s.mapChat?.some(m => m.channel === 'emote')),
    peer = await sb.until(s => s.mapChat?.some(m => m.channel === 'emote'));
  assert.equal(own.state.mapChat.length, 1);
  assert.equal(peer.state.mapChat.length, 1);
  assert.equal(peer.state.mapChat[0].sender.name, 'Chat Red');
  assert.equal((await api.state(a)).state.mana, before.state.mana);
  const wire = JSON.stringify(peer.packet);
  for (const secret of [a, b, 'ChatAccountA', 'ChatAccountB', '"tiles"'])
    assert.equal(wire.includes(secret), false);
  assert.equal(Object.hasOwn(peer.packet, 'snapshot'), false);
  assert.ok(peer.packet.events.some(e => e.type === 'chat.public'));
  await sc.expectNoChat();
});

test('yell reaches a neighbouring block (twice the sight range), but not another map', async t => {
  const api = await start(t),
    a = await player(api, 'YellAccountA', 'Yell Red', 1),
    b = await player(api, 'YellAccountB', 'Yell Blue', 2),
    c = await player(api, 'YellAccountC', 'Yell Green', 8); // the inn: another map
  const sa = await stream(t, api, a),
    sb = await stream(t, api, b),
    sc = await stream(t, api, c);
  await sa.next();
  await sb.next();
  await sc.next();
  const before = await api.state(a),
    sent = await api.post('/api/chat', {sessionId: a, channel: 'yell', text: 'Hello beyond the gate!'});
  assert.equal(sent.status, 200);
  assert.equal(sent.data.ok, true);
  const own = await sa.until(s => s.mapChat?.some(m => m.channel === 'yell')),
    peer = await sb.until(s => s.mapChat?.some(m => m.channel === 'yell'));
  assert.equal(own.state.mapChat[0].direction, 'outgoing');
  assert.equal(peer.state.mapChat[0].direction, 'incoming');
  assert.equal(peer.state.mapChat[0].sender.name, 'Yell Red');
  assert.equal((await api.state(a)).state.mana, before.state.mana);
  await sc.expectNoChat();
});

test('joining the game greets the player with the other players online, before the MOTD', async t => {
  const {start, player, settle} = await import('../helpers/live-world.mjs');
  const api = await start(t);
  const first = await player(t, api, 'Firstcomer');
  await settle(300);
  assert.ok(
    first
      .notices()
      .includes('Welcome to the Odyssey Online Classic!  There are no other users currently online.'),
    first.notices().join('|'),
  );
  const second = await player(t, api, 'Secondcomer');
  await settle(300);
  const notices = second.notices(),
    at = notices.indexOf(
      'Welcome to the Odyssey Online Classic!  There are 1 other players online: Firstcomer',
    );
  assert.ok(at >= 0, notices.join('|'));
  const motd = notices.findIndex(n => n.startsWith('MOTD: '));
  if (motd >= 0) assert.ok(at < motd, 'the greeting comes before the MOTD');
});

test('a refreshed page (resumed session) is greeted again; an automatic reconnect is not', async t => {
  const {start, player, settle} = await import('../helpers/live-world.mjs');
  const api = await start(t);
  const a = await player(t, api, 'Refresher');
  await settle(300);
  const greetings = () =>
    a.events.filter(e => JSON.stringify(e).includes('Welcome to the Odyssey Online Classic!')).length;
  const before = greetings();
  const open = async q => {
    const c = new AbortController();
    t.after(() => c.abort());
    await fetch(`${api.origin}/api/events${q}`, {headers: {'X-Session-Id': a.id}, signal: c.signal});
    await settle(400);
    c.abort();
    await settle(100);
  };
  await open('');
  assert.equal(greetings(), before, 'an automatic reconnect is not greeted');
  await open('?greet=1');
  assert.equal(greetings(), before + 1, 'a page load resuming the session is');
});
