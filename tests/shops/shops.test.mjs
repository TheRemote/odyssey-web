import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const root = new URL('../../', import.meta.url);
const catalog = JSON.parse(readFileSync(new URL('data/game/catalog.json', root)));
const npcs = () => JSON.parse(readFileSync(new URL('data/game/npcs.json', root)));
const load = id =>
  JSON.parse(readFileSync(new URL(`data/source/game/maps/map_${String(id).padStart(4, '0')}.json`, root)));

test('describe uses actual map NPC and returns detached offers with explicit unsupported reasons', async () => {
  const {Shops} = await import('../../game/npcs/shops.mjs');
  const shops = new Shops(npcs(), catalog);
  assert.equal(shops.describe(load(1)), null);
  const shop = shops.describe(load(4));
  assert.equal(shop.npc.id, 1);
  assert.equal(shop.npc.name, 'Garad');
  assert.equal(shop.offers[2].giveQuantity, 1);
  assert.equal(shop.offers[2].takeQuantity, 3000);
  assert.equal(typeof shop.offers[0].supported, 'boolean');
  // One view shared by every player's update: frozen, so no caller can change it for the others.
  assert.throws(() => {
    shop.npc.name = 'changed';
  }, TypeError);
  assert.throws(() => {
    shop.offers[0].takeQuantity = 0;
  }, TypeError);
  assert.equal(shops.describe(load(4)), shop, 'made once');
  assert.equal(shops.describe(load(4)).npc.name, 'Garad');
  assert.equal(shops.describe(load(4)).offers[0].takeQuantity, 1000);
});

test('real Banker Tyler exchange costs 100 coins, works map-wide and initializes a single physical item', async () => {
  const {Shops} = await import('../../game/npcs/shops.mjs');
  const shops = new Shops(npcs(), catalog),
    map = load(5);
  // Test-only funded bag; the playable game never grants starters.
  const session = {
    state: {mapId: 5, x: 0, y: 11, hp: 100},
    inventory: {
      level: 1,
      capacity: 20,
      items: [{slot: 3, objectId: 6, quantity: 105, value: 105, equipped: false, durability: null}],
    },
  };
  const before = structuredClone(session);
  const result = shops.trade(session, map, 0);
  assert.equal(result.ok, true);
  assert.equal(session.inventory.items.find(i => i.objectId === 6).quantity, 5);
  assert.deepEqual(
    session.inventory.items.find(i => i.objectId === 66),
    {slot: 1, objectId: 66, quantity: 1, value: 0, durability: null, equipped: false},
  );
  assert.deepEqual(session.state, before.state);
  const after = structuredClone(session);
  assert.equal(shops.trade(session, map, 0).ok, false);
  assert.deepEqual(session, after);
});

test('rejections are atomic for forged index, remote/dead player and unsupported source semantics', async () => {
  const {Shops} = await import('../../game/npcs/shops.mjs');
  const base = {
    state: {mapId: 5, x: 5, y: 5, hp: 100},
    inventory: {
      level: 1,
      items: [{slot: 1, objectId: 6, quantity: 10000, value: 10000, equipped: false, durability: null}],
    },
  };
  const reject = (shops, session, index, map = load(5), pattern) => {
    const before = structuredClone(session);
    const r = shops.trade(session, map, index);
    assert.equal(r.ok, false);
    if (pattern) assert.match(r.message, pattern);
    assert.deepEqual(session, before);
  };
  const shops = new Shops(npcs(), catalog);
  for (const index of [-1, 10, 0.5, '0', null, {}, NaN]) reject(shops, structuredClone(base), index);
  reject(shops, {...structuredClone(base), state: {...base.state, mapId: 4}}, 0);
  reject(shops, {...structuredClone(base), state: {...base.state, hp: 0}}, 0);
  reject(shops, {...structuredClone(base), state: {...base.state, x: 12}}, 0);
  for (const change of [{giveObjectId: 99999}, {takeValue: 0}, {giveObjectId: 6, giveValue: 0}]) {
    const nc = npcs();
    Object.assign(nc.npcs.find(n => n.id === 8).offers[0], change);
    reject(new Shops(nc, catalog), structuredClone(base), 0, load(5), /script|unknown|quantity/i);
  }
  // modProcess.bas Case 53 has no class or level check: restricted items can still be bought.
  for (const change of [{classRestrictionMask: 1}, {levelRequired: 2}]) {
    const oc = structuredClone(catalog);
    Object.assign(
      oc.objects.find(o => o.id === 66),
      change,
    );
    assert.equal(new Shops(npcs(), oc).trade(structuredClone(base), load(5), 0).ok, true);
  }
});

test('source durability is not payment quantity: real Quarterstaff pickup sells for 800 then bank sells a ring', async () => {
  const {Shops} = await import('../../game/npcs/shops.mjs');
  const {SharedGroundItems} = await import('../../game/items/ground.mjs');
  const {Affixes} = await import('../../game/items/affixes.mjs');
  const shops = new Shops(npcs(), catalog),
    ground = new SharedGroundItems(catalog, {
      affixes: new Affixes(JSON.parse(readFileSync(new URL('data/game/extended-catalog.json', root)))),
    });
  const s = {
    state: {mapId: 206, x: 7, y: 4, hp: 100, maxHp: 100},
    inventory: {items: [], level: 1, capacity: 20},
  };
  const pickup = ground.list(load(206)).find(i => i.x === 7 && i.y === 4);
  assert.equal(ground.pickup(s, load(206), pickup.key).ok, true);
  assert.equal(s.inventory.items[0].quantity, 1);
  assert.ok(s.inventory.items[0].durability > 1);
  s.state.mapId = 4;
  assert.equal(shops.trade(s, load(4), 6).ok, true);
  assert.equal(s.inventory.items[0].objectId, 6);
  assert.equal(s.inventory.items[0].quantity, 800);
  s.state.mapId = 5;
  assert.equal(shops.trade(s, load(5), 0).ok, true);
  assert.equal(s.inventory.items.find(i => i.objectId === 6).quantity, 700);
  const ring = s.inventory.items.find(i => i.objectId === 66);
  // Original 'Sapphire ring' is type 0, not ring equipment type 8.
  assert.equal(ring.quantity, 1);
  assert.equal(ring.value, 0);
  assert.equal(ring.durability, null);
});

// Synthetic offers below are isolated test fixtures, never exported or playable.
const fixtureOffer = (change = {}) => ({
  index: 0,
  giveObjectId: 1,
  giveValue: 99,
  takeObjectId: 6,
  takeValue: 5,
  requiresScripts: false,
  ...change,
});
const fixtureShops = async offer => {
  const {Shops} = await import('../../game/npcs/shops.mjs');
  return new Shops({npcs: [{id: 999, name: 'TEST ONLY', offers: [offer]}]}, catalog);
};
const fixtureSession = items => ({state: {mapId: 999, x: 0, y: 0, hp: 100}, inventory: {level: 100, items}});
const coin = (value, slot = 1) => ({
  slot,
  objectId: 6,
  quantity: value,
  value,
  durability: null,
  equipped: false,
});

test('physical reward ignores GiveValue and initializes weapon durability, full bag stays full before payment', async () => {
  const shops = await fixtureShops(fixtureOffer()),
    map = {id: 999, npc: 999};
  const s = fixtureSession([coin(5)]);
  assert.equal(shops.trade(s, map, 0).ok, true);
  assert.deepEqual(s.inventory.items, [
    {slot: 2, objectId: 1, quantity: 1, value: 100, durability: 100, equipped: false},
  ]);
  const full = fixtureSession([
    coin(5),
    ...Array.from({length: 19}, (_, i) => ({
      slot: i + 2,
      objectId: 1,
      quantity: 1,
      value: 100,
      durability: 100,
      equipped: false,
    })),
  ]);
  const before = structuredClone(full);
  assert.equal(shops.trade(full, map, 0).ok, false);
  assert.deepEqual(full, before);
});

test('invalid inventory values, equipped payment and overflow never mutate; a same-object exchange nets out', async () => {
  const map = {id: 999, npc: 999},
    shops = await fixtureShops(fixtureOffer());
  for (const payment of [
    {...coin(5), equipped: true},
    {...coin(5), value: NaN},
    {...coin(5), quantity: 100, value: 1},
    {...coin(5), value: 5.5},
    coin(2147483648),
  ]) {
    const s = fixtureSession([payment]),
      before = structuredClone(s);
    assert.equal(shops.trade(s, map, 0).ok, false);
    assert.deepEqual(s, before);
  }
  const reverse = await fixtureShops(
    fixtureOffer({giveObjectId: 6, giveValue: 10, takeObjectId: 1, takeValue: 999}),
  );
  const s = fixtureSession([
    coin(2147483640),
    {slot: 2, objectId: 1, quantity: 1, value: 100, durability: 100, equipped: false},
  ]);
  const before = structuredClone(s);
  assert.equal(reverse.trade(s, map, 0).ok, false);
  assert.deepEqual(s, before);
  const same = await fixtureShops(fixtureOffer({giveObjectId: 6, giveValue: 5}));
  // Original: Inv(G).Value -= TakeValue, then the same slot gets GiveValue back.
  const sameSession = fixtureSession([coin(5)]);
  assert.equal(same.trade(sameSession, map, 0).ok, true);
  assert.equal(sameSession.inventory.items.find(i => i.objectId === 6).value, 5);
});

test('type 8 uses data[1] durability, ammo uses quantities, existing reward stack permits a full bag', async () => {
  const map = {id: 999, npc: 999};
  const ringShop = await fixtureShops(fixtureOffer({giveObjectId: 104}));
  const ringSession = fixtureSession([coin(5)]);
  assert.equal(ringShop.trade(ringSession, map, 0).ok, true);
  assert.deepEqual(ringSession.inventory.items, [
    {slot: 2, objectId: 104, quantity: 1, value: 500, durability: 500, equipped: false},
  ]);
  const ammo = catalog.objects.find(o => o.type === 11 && !o.classRestrictionMask && o.levelRequired <= 100);
  const ammoShop = await fixtureShops(fixtureOffer({giveObjectId: ammo.id, giveValue: 12}));
  const s = fixtureSession([coin(10)]);
  assert.equal(ammoShop.trade(s, map, 0).ok, true);
  assert.equal(s.inventory.items.find(i => i.objectId === ammo.id).quantity, 12);
  assert.equal(s.inventory.items.find(i => i.objectId === ammo.id).durability, null);
  const sell = await fixtureShops(
    fixtureOffer({giveObjectId: 6, giveValue: 10, takeObjectId: 1, takeValue: 1000}),
  );
  const full = fixtureSession([
    coin(5),
    ...Array.from({length: 19}, (_, i) => ({
      slot: i + 2,
      objectId: 1,
      quantity: 1,
      value: 100,
      durability: 100,
      equipped: false,
    })),
  ]);
  assert.equal(sell.trade(full, map, 0).ok, true);
  assert.equal(full.inventory.items[0].quantity, 15);
  assert.equal(full.inventory.items.length, 19);
  assert.equal(
    full.inventory.items.some(i => i.slot === 2),
    false,
  );
});

test('NPC export maps real headerless CSV with sanitized source-defined quantities', () => {
  const exported = JSON.parse(
    execFileSync('python', ['tools/export_npcs.py', '--stdout'], {cwd: root, encoding: 'utf8'}),
  );
  assert.equal(exported.npcs.length, 196);
  const garad = exported.npcs.find(n => n.id === 1);
  assert.equal(garad.name, 'Garad');
  assert.equal(garad.offers[2].giveValue, 0);
  assert.equal(garad.offers[2].giveQuantity, 1); // physical value is NOT quantity
  assert.equal(garad.offers[2].takeQuantity, 3000);
  assert.equal(exported.npcs.flatMap(n => n.offers).length, 421);
  assert.deepEqual(exported, JSON.parse(readFileSync(new URL('data/game/npcs.json', root))));
  for (const n of exported.npcs) {
    assert.deepEqual(
      Object.keys(n).sort(),
      ['farewell', 'flags', 'greeting', 'id', 'name', 'offers', 'sayings'].sort(),
    );
    for (const o of n.offers) assert.equal(typeof o.requiresScripts, 'boolean');
  }
});

test('the shared shop view is made again when the NPC or an object it trades is edited', async () => {
  const {Shops} = await import('../../game/npcs/shops.mjs');
  const shops = new Shops(npcs(), catalog);
  const before = shops.describe(load(4)),
    id = before.offers[0].giveObjectId;
  shops.objects.set(id, {...shops.objects.get(id), name: 'Renamed thing'});
  const after = shops.describe(load(4));
  assert.notEqual(after, before);
  assert.equal(after.offers[0].giveName, 'Renamed thing');
  const npc = shops.npcs.get(after.npc.id);
  shops.npcs.set(npc.id, {...npc, name: 'Garad the Second'});
  assert.equal(shops.describe(load(4)).npc.name, 'Garad the Second');
});
