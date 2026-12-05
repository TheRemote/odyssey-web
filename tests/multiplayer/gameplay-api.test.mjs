// Core gameplay through the live server's HTTP + event-stream API: persistence
// across restarts, durable rollback, bank, shops (with their original GETOBJ
// scripts), running, spells, equipment, and death drops.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdtempSync, chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {start, player, settle, at} from '../helpers/live-world.mjs';
import {breakSave, readSave, savedText} from '../helpers/save-files.mjs';

const tempSave = () => path.join(mkdtempSync(path.join(tmpdir(), 'odyssey-live-')), 'sessions.json');
const gold = value => ({slot: 1, objectId: 6, quantity: value, value, durability: null, equipped: false});
// A clear row of tiles inside an original map's block (origin: its world corner).
const openLane = (map, length, o = {x: 0, y: 0}) => {
  for (let y = o.y + 1; y < o.y + 11; y++)
    for (let x = o.x; x + length < o.x + 12; x++)
      if (
        [...Array(length + 1).keys()].every(d => {
          const t = map.tiles.find(t => t.x === x + d && t.y === y);
          return t && !t.att && !t.att2;
        })
      )
        return {x, y};
  return null;
};

test("a player's position, bag, bank and flags survive a server restart", async t => {
  const saveFile = tempSave();
  const api = await start(t, {saveFile});
  const a = await player(t, api, 'Keeper');
  Object.assign(a.session.state, {...at(5, 5, 5)});
  a.session.inventory.items = [gold(900)];
  a.session.flags = {12: 3};
  assert.equal(
    (await api.post('/api/bank', {sessionId: a.id, action: 'depositMoney', amount: 400})).data.ok,
    true,
  );
  await api.stop();
  const again = await start(t, {saveFile});
  const b = await player(t, again, 'Keeper', {username: a.username, register: false});
  assert.deepEqual([b.session.state.mapId, b.session.state.x, b.session.state.y], [5, 5, 5]);
  assert.equal(b.session.inventory.items.find(i => i.objectId === 6).value, 500);
  assert.equal(b.session.bank.balance, 400);
  assert.deepEqual(b.session.flags, {12: 3});
});

test('a failed save rolls the whole action back in memory', async t => {
  const saveFile = tempSave();
  const api = await start(t, {saveFile});
  const a = await player(t, api, 'Careful');
  Object.assign(a.session.state, {...at(5, 5, 5)});
  a.session.inventory.items = [gold(100)];
  await api.post('/api/bank', {sessionId: a.id, action: 'depositMoney', amount: 10});
  const before = structuredClone(a.session.inventory.items);
  const restore = breakSave(saveFile);
  t.after(() => {
    try {
      restore();
    } catch {}
  });
  const r = await api.post('/api/bank', {sessionId: a.id, action: 'depositMoney', amount: 50});
  assert.equal(r.status, 500);
  const now = api.internals.sessions.get(a.id);
  assert.deepEqual(now.inventory.items, before, 'gold is back in the bag');
  assert.equal(now.bank.balance, 10);
  restore();
});

test('shop trades run the original GETOBJ script: Granny Korgins refuses a sixth ration item', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Shopper');
  Object.assign(a.session.state, {...at(7, 5, 5)});
  a.session.inventory.items = [gold(3000)];
  assert.equal((await api.post('/api/trade', {sessionId: a.id, offerIndex: 0})).data.ok, true);
  const potions = () => a.session.inventory.items.filter(i => i.objectId === 39).length;
  assert.equal(potions(), 1);
  assert.equal(a.session.inventory.items.find(i => i.objectId === 6).value, 2500);
  // RATION counts carried ration items and stops the purchase at five (its message says three).
  for (let n = 0; n < 4; n++) await api.post('/api/trade', {sessionId: a.id, offerIndex: 0});
  assert.equal(potions(), 5);
  const refused = await api.post('/api/trade', {sessionId: a.id, offerIndex: 0});
  await settle();
  assert.equal(refused.data.ok, false);
  assert.equal(potions(), 5);
  assert.equal(a.session.inventory.items.find(i => i.objectId === 6).value, 500, 'no payment taken');
  assert.ok(
    a.notices().includes('You can not carry more than three ration items.'),
    JSON.stringify(a.notices()),
  );
});

test('selling to a buying NPC pays gold and removes the item', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Seller');
  Object.assign(a.session.state, {...at(5, 5, 5)});
  a.session.inventory.items = [
    {slot: 2, objectId: 113, quantity: 1, value: 0, durability: null, equipped: false},
  ]; // Fruit, sell price 46
  const r = await api.post('/api/sell', {sessionId: a.id, slot: 2});
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  assert.equal(
    a.session.inventory.items.some(i => i.objectId === 113),
    false,
  );
  assert.ok(a.session.inventory.items.find(i => i.objectId === 6)?.value > 0, 'paid in gold');
});

test('running spends one energy per tile and falls back to walking at zero energy', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Runner');
  const home = at(1),
    map = api.internals.maps.get(home.mapId),
    lane = openLane(map, 3, home);
  assert.ok(lane);
  Object.assign(a.session.state, {mapId: home.mapId, x: lane.x, y: lane.y, direction: 3, energy: 1});
  assert.equal(
    (await api.post('/api/move', {sessionId: a.id, direction: 'right', running: true})).data.ok,
    true,
  );
  assert.equal(a.session.state.energy, 0);
  assert.equal(a.session.state.x, lane.x + 1);
  await settle(120);
  assert.equal(
    (await api.post('/api/move', {sessionId: a.id, direction: 'right', running: true})).data.ok,
    true,
  );
  assert.equal(a.session.state.energy, 0, 'no energy left: an ordinary walk');
  assert.equal(a.session.state.x, lane.x + 2);
  assert.equal(
    (await api.post('/api/move', {sessionId: a.id, direction: 'right', running: 'yes'})).status,
    400,
  );
});

test('spells run their original script: Use Health Pot eats the best food and heals', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Hungry');
  a.session.state.hp = 1;
  a.session.inventory.items = [
    {slot: 3, objectId: 41, quantity: 1, value: 0, durability: null, equipped: false},
  ];
  assert.equal((await api.post('/api/cast', {sessionId: a.id, spellId: 255})).data.ok, true);
  assert.equal(a.session.state.hp, Math.min(21, a.session.state.maxHp), 'Candy Apple heals 20');
  assert.equal(a.session.inventory.items.length, 0);
  assert.equal((await api.post('/api/cast', {sessionId: a.id, spellId: 255})).data.event, 'cooldown');
  assert.equal((await api.post('/api/cast', {sessionId: a.id, spellId: 9999})).data.ok, false);
});

test('equipping goes through Use Object: gear moves to the equipped slots', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Fighter');
  const dagger = api.internals.catalog.objects.find(
    o => o.type === 1 && !o.classRestrictionMask && o.levelRequired <= 1,
  );
  a.session.inventory.items = [
    {
      slot: 4,
      objectId: dagger.id,
      quantity: 1,
      value: dagger.data[0] * 10,
      durability: dagger.data[0] * 10,
      equipped: false,
    },
  ];
  assert.equal((await api.post('/api/inventory', {sessionId: a.id, action: 'equip', slot: 4})).data.ok, true);
  const item = a.session.inventory.items.find(i => i.objectId === dagger.id);
  assert.equal(item.equipped, true);
  assert.ok(item.slot > 20, 'equipped gear leaves the bag');
});

test("a dead player's dropped equipment lands on the shared ground for everyone", async t => {
  const api = await start(t);
  const a = await player(t, api, 'Fallen');
  const b = await player(t, api, 'Witness');
  const engine = api.internals.combatEngine,
    map = api.internals.maps.get(at(33).mapId);
  const shield = api.internals.catalog.objects.find(o => o.id === 18); // Heater: droppable (no flag bit 4, no DROPOBJ18)
  a.session.inventory.level = 40;
  engine.characters.apply(a.session);
  a.session.inventory.items = [
    {
      slot: 22,
      objectId: shield.id,
      quantity: 1,
      value: shield.data[0] * 10,
      durability: shield.data[0] * 10,
      equipped: true,
    },
  ];
  Object.assign(a.session.state, {...at(33, 5, 5)});
  Object.assign(b.session.state, {...at(33, 7, 7)});
  const spot = at(33, 5, 5),
    r = engine.killPlayer(a.session, map, {x: spot.x, y: spot.y, direction: 0});
  assert.equal(r.ok, true, JSON.stringify(r));
  const area = engine.services.mapSlots.at(spot.mapId, spot.x, spot.y); // ground items are per area
  const onGround = engine.shared.ground
    .list(area)
    .find(i => i.objectId === shield.id && i.x === spot.x && i.y === spot.y);
  assert.ok(onGround, 'the shield is on the shared map ground');
  assert.equal(
    a.session.inventory.items.some(i => i.objectId === shield.id),
    false,
  );
});
