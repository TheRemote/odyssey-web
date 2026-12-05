import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from '../../server.mjs';
import {WorldConnection} from '../../public/world-connection.mjs';

test('every live gameplay endpoint acknowledges a commit and the event consumer reconstructs authoritative owned views', async t => {
  const server = await createServer({devJump: true, random: () => 0.99});
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`,
    controller = new AbortController();
  t.after(() => {
    controller.abort();
    server.closeAllConnections();
    return new Promise(r => server.close(r));
  });
  const post = async (path, data, status = 200) => {
    const r = await fetch(origin + path, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(data),
    });
    assert.equal(r.status, status, path);
    return r.json();
  };
  const username = `t${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
  await post('/api/account', {action: 'register', username, password: 'password123'}, 201);
  const {sessionId} = await post('/api/account', {action: 'login', username, password: 'password123'}),
    packets = [];
  let accepted = null,
    failure = null;
  const client = new WorldConnection({
    loadMap: async ref => (await fetch(origin + `/api/map?id=${ref.id}&version=${ref.version}`)).json(),
    accept: s => {
      accepted = s;
    },
    ackTimeout: 2000,
  });
  const response = await fetch(origin + `/api/events`, {
    headers: {'X-Session-Id': sessionId},
    signal: controller.signal,
  });
  assert.equal(response.status, 200);
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let buffer = '';
  const reading = (async () => {
    try {
      for (;;) {
        const {done, value} = await reader.read();
        if (done) return;
        buffer += decoder.decode(value, {stream: true});
        let end;
        while ((end = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const data = block.split('\n').find(l => l.startsWith('data: '));
          if (data) {
            const packet = JSON.parse(data.slice(6));
            packets.push(packet);
            await client.event(packet);
          }
        }
      }
    } catch (error) {
      if (error.name !== 'AbortError') failure = error;
    }
  })();
  for (let n = 0; n < 100 && !accepted; n++) await new Promise(r => setTimeout(r, 5));
  assert.ok(accepted);
  const requests = [
    ['character', {classId: 2}],
    ['identity', {name: 'Stream Mage'}],
    ['appearance', {gender: 0}],
    ['jump', {mapId: 5}],
    ['command', {command: '/bank'}],
    ['bank', {action: 'withdrawMoney', amount: 1}],
    ['inventory', {action: 'equip', slot: 1}],
    ['pickup', {key: 'missing'}],
    ['trade', {offerIndex: 0}],
    ['repair', {}],
    ['cast', {spellId: 117}],
    ['combat', {action: 'attack', instanceId: '00000000-0000-0000-0000-000000000000:1'}],
    ['move', {direction: 'down'}],
  ];
  for (const [name, data] of requests) {
    const ack = await post(`/api/${name}`, {sessionId, ...data});
    assert.deepEqual(
      Object.keys(ack).sort(),
      ['commandId', 'event', 'ok', 'revision', 'type', 'worldEpoch'],
      name,
    );
    assert.ok(Buffer.byteLength(JSON.stringify(ack)) < 220, name);
    const result = await client.ack(ack);
    assert.equal(result.id, ack.commandId, name);
    assert.equal(client.revision >= ack.revision, true, name);
    if (name === 'jump') {
      assert.equal(accepted.bank.items.length, 0);
      assert.equal(accepted.map.id, 5);
      const bank = await (await fetch(origin + `/api/bank`, {headers: {'X-Session-Id': sessionId}})).json();
      assert.deepEqual(Object.keys(bank), ['bank']);
      const shop = await (await fetch(origin + `/api/shop`, {headers: {'X-Session-Id': sessionId}})).json();
      assert.deepEqual(Object.keys(shop), ['shop']);
    }
  }
  // Steps faster than the pace allowance (a few may run ahead) are refused; the refusal still completes.
  let refused = null;
  for (let i = 0; i < 8 && !refused; i++) {
    const r = await client.ack(await post('/api/move', {sessionId, direction: i % 2 ? 'up' : 'down'}));
    if (r.event === 'cooldown') refused = r;
  }
  assert.equal(refused?.event, 'cooldown', 'unchanged command must still complete');
  await client.ack(await post('/api/jump', {sessionId, mapId: 119}));
  assert.equal(accepted.bank, null, 'leaving bank must clear its private view');
  const actual = await (await fetch(origin + `/api/state`, {headers: {'X-Session-Id': sessionId}})).json();
  for (const key of [
    'inventory',
    'bank',
    'identity',
    'character',
    'appearance',
    'ordinaryDoors',
    'unlockedDoors',
  ])
    assert.deepEqual(accepted[key], actual[key], key);
  for (const key of ['mapId', 'x', 'y', 'direction'])
    assert.equal(accepted.state[key], actual.state[key], key);
  assert.equal(
    packets.filter(p => p.snapshot).length,
    1,
    'routine commands never trigger full synchronization',
  );
  for (const p of packets.filter(p => p.events)) {
    assert.deepEqual(Object.keys(p).sort(), ['events', 'revision', 'sequence']);
    assert.equal(JSON.stringify(p).includes('"tiles"'), false);
  }
  assert.ok(packets.some(p => p.events?.some(e => e.type === 'player.resources')));
  assert.ok(packets.some(p => p.events?.some(e => e.type === 'projectile.enter')));
  controller.abort();
  await reading;
  if (failure) throw failure;
});
