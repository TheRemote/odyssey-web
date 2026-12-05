// Web-port conveniences on the server: rearranging the bag and the bank vault by slot, and the
// seconds left before resurrection sent with a death (the death screen counts down).
import test from 'node:test';
import assert from 'node:assert/strict';
import {start, player, settle, at} from '../helpers/live-world.mjs';

test('the bag rearranges: an item moves to an empty slot or swaps with another', async t => {
  const api = await start(t);
  const pc = await player(t, api, 'Sorter');
  api.internals.commit(pc.id, () => {
    pc.session.inventory.items = [
      {slot: 1, objectId: 6, quantity: 50, value: 50, equipped: false, durability: null},
      {slot: 2, objectId: 30, quantity: 1, value: 0, equipped: false, durability: null},
    ];
    return {ok: true};
  });
  const move = (slot, to) => api.post('/api/inventory', {sessionId: pc.id, action: 'move', slot, to});
  assert.equal((await move(1, 7)).status, 200);
  await settle(50);
  assert.deepEqual(
    pc.session.inventory.items.map(i => [i.objectId, i.slot]).sort((a, b) => a[0] - b[0]),
    [
      [6, 7],
      [30, 2],
    ],
  );
  await move(7, 2);
  await settle(50);
  assert.deepEqual(
    pc.session.inventory.items.map(i => [i.objectId, i.slot]).sort((a, b) => a[0] - b[0]),
    [
      [6, 2],
      [30, 7],
    ],
    'swapped',
  );
  assert.equal((await move(2, 21)).status, 400, 'equipment slots are not bag slots');
  assert.equal((await move(3, 3)).status, 400);
});

test('the bank vault rearranges at a bank: swap two stored items or move one to an empty slot', async t => {
  const api = await start(t);
  const pc = await player(t, api, 'Saver');
  const bank = at(5, 5, 5);
  api.internals.commit(pc.id, () => {
    Object.assign(pc.session.state, bank);
    pc.session.bank = {
      balance: 0,
      capacity: 30,
      items: [
        {slot: 1, objectId: 6, quantity: 5, value: 5, equipped: false, durability: null},
        {slot: 2, objectId: 30, quantity: 1, value: 0, equipped: false, durability: null},
      ],
    };
    return {ok: true};
  });
  const move = (slot, to) => api.post('/api/bank', {sessionId: pc.id, action: 'moveItem', slot, to});
  const r = await move(1, 2);
  assert.equal(r.status, 200);
  await settle(50);
  assert.deepEqual(
    pc.session.bank.items.map(i => [i.objectId, i.slot]).sort((a, b) => a[0] - b[0]),
    [
      [6, 2],
      [30, 1],
    ],
  );
  await move(1, 30);
  await settle(50);
  assert.ok(pc.session.bank.items.some(i => i.objectId === 30 && i.slot === 30));
  assert.equal((await move(1, 31)).status, 400);
  // Away from a bank nothing moves.
  api.internals.commit(pc.id, () => {
    Object.assign(pc.session.state, at(3, 5, 5));
    return {ok: true};
  });
  await move(2, 3);
  await settle(50);
  assert.ok(pc.session.bank.items.some(i => i.objectId === 6 && i.slot === 2));
});

test('a death is sent with the whole seconds left before resurrection', async t => {
  const api = await start(t);
  const pc = await player(t, api, 'Fallen');
  api.internals.commit(pc.id, () => {
    pc.session.death = {respawnAt: Date.now() + 5400, sourceHp: 10};
    pc.session.state.hp = 0;
    return {ok: true};
  });
  await settle(300);
  const r = await fetch(`${api.origin}/api/state`, {headers: {'X-Session-Id': pc.id}});
  const state = await r.json();
  assert.ok([5, 6].includes(state.death?.seconds), JSON.stringify(state.death));
});
