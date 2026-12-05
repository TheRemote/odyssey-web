// Gameplay POSTs: /api/sell, /api/quests (waypoint), /api/pickup, /api/inventory.
// Called from gameRoutes (server/routes/game.mjs).
import {HttpError} from '../../common.mjs';
import {NEXT} from '../../context.mjs';
import {progressOf} from '../../../game/quests/quests.mjs';

// NEXT if the request is none of these.
export async function itemRoutes(ctx, l) {
  const {data, execute, reply, session, url} = l;
  const {
    catalog,
    charactersEngine,
    combatEngine,
    inventoryEngine,
    logItem,
    maps,
    parties,
    placeOf,
    quests,
    shops,
    testGrants,
    useObject,
  } = ctx;
  if (url.pathname === '/api/sell') return handleSell(ctx, {data, execute, reply, session});
  if (url.pathname === '/api/quests') return handleQuests(ctx, {data, execute, reply, session});
  if (url.pathname === '/api/pickup') return handlePickup(ctx, {data, execute, reply, session});
  if (url.pathname === '/api/inventory') return handleInventory(ctx, {data, execute, reply, session});
  return NEXT;
}

// /api/sell
function handleSell(ctx, {data, execute, reply, session}) {
  const {placeOf, shops} = ctx;
  if (
    Object.keys(data).some(k => !['sessionId', 'slot', 'mode'].includes(k)) ||
    !Number.isInteger(data.slot) ||
    data.slot < 1 ||
    data.slot > 20 ||
    !['one', 'all'].includes(data.mode ?? 'one')
  )
    throw new HttpError(400, 'Invalid sale request.');
  return reply(execute(() => shops.sell(session, placeOf(session), data.slot, data.mode ?? 'one')));
}

// /api/quests
function handleQuests(ctx, {data, execute, reply, session}) {
  const {quests} = ctx;
  if (
    Object.keys(data).some(k => !['sessionId', 'waypoint'].includes(k)) ||
    !Number.isInteger(data.waypoint) ||
    data.waypoint < 0 ||
    data.waypoint > 65535
  )
    throw new HttpError(400, 'Invalid quest request.');
  if (data.waypoint && !quests.some(q => q.id === data.waypoint)) throw new HttpError(400, 'No such quest.');
  return reply(
    execute(() => {
      progressOf(session).waypoint = data.waypoint;
      return {ok: true, event: 'quest'};
    }),
  );
}

// /api/pickup
function handlePickup(ctx, {data, execute, reply, session}) {
  const {combatEngine, logItem, parties} = ctx;
  if (typeof data.key !== 'string' || data.key.length > 64)
    throw new HttpError(400, 'Invalid ground object key.');
  // Ground items belong to the area under the player (docs/world-merge.md).
  const map = combatEngine.services.mapSlots.of(session);
  if (!map) throw new HttpError(400, 'Nothing to pick up here.');
  const ground = combatEngine.shared.ground;
  // Party loot taking turns: another member's for a while.
  const held = parties.heldFrom(session, data.key);
  if (held) return reply({ok: false, event: 'blocked', message: held});
  const before = ground.list(map).find(i => i.key === data.key)?.objectId;
  const result = execute(() => ground.pickup(session, map, data.key));
  if (result?.ok !== false && before) logItem(session, before, 'picked up');
  return reply(result);
}

// /api/inventory
function handleInventory(ctx, {data, execute, reply, session}) {
  const {catalog, charactersEngine, combatEngine, inventoryEngine, logItem, maps, testGrants, useObject} =
    ctx;
  if (session.state.hp <= 0) throw new HttpError(400, 'Await resurrection before using equipment or items.');
  // Rearranging the bag (a web-port convenience): swap two bag slots, or move into an empty one.
  if (data.action === 'move') {
    if (![data.slot, data.to].every(n => Number.isInteger(n) && n >= 1 && n <= 20) || data.slot === data.to)
      throw new HttpError(400, 'Invalid inventory slots.');
    return reply(
      execute(() => {
        const items = session.inventory.items,
          a = items.find(i => i.slot === data.slot),
          b = items.find(i => i.slot === data.to);
        if (!a) return {ok: false, event: 'blocked', message: ''};
        a.slot = data.to;
        if (b) b.slot = data.slot;
        return {ok: true, event: 'inventory', message: ''};
      }),
    );
  }
  if (
    !['equip', 'unequip', 'use', 'drop', ...(testGrants ? ['give'] : [])].includes(data.action) ||
    !Number.isInteger(data.slot) ||
    data.slot < 1 ||
    data.slot > (data.action === 'unequip' ? 25 : 20)
  )
    throw new HttpError(400, 'Invalid inventory action or slot.');
  if (
    data.action === 'drop' &&
    Object.keys(data).some(k => !['sessionId', 'action', 'slot', 'amount'].includes(k))
  )
    throw new HttpError(400, 'Unexpected drop authority.');
  if (
    data.action === 'give' &&
    (!Number.isInteger(data.objectId) ||
      data.objectId < 1 ||
      data.objectId > 1000 ||
      !Number.isInteger(data.quantity) ||
      data.quantity < 1 ||
      data.quantity > 255)
  )
    throw new HttpError(400, 'Invalid give parameters.');
  const map = maps.get(session.state.mapId);
  const ground = combatEngine.shared.ground;
  const dropping =
    data.action === 'drop' ? session.inventory.items.find(i => i.slot === data.slot)?.objectId : null;
  const result = execute(() => {
    if (data.action === 'drop') {
      const r = ground.playerDrop(session, combatEngine.services.mapSlots.of(session) ?? map, {
        slot: data.slot,
        ...(Object.hasOwn(data, 'amount') ? {amount: data.amount} : {}),
      });
      if (r?.ok !== false && dropping) logItem(session, dropping, 'dropped');
      return r;
    }
    if (data.action === 'give') {
      const obj = catalog.objects.find(o => o.id === data.objectId);
      if (!obj) throw new HttpError(400, 'Unknown object.');
      const slot = data.slot;
      if (session.inventory.items.some(i => i.slot === slot)) throw new HttpError(400, 'Slot occupied.');
      session.inventory.items.push({
        slot,
        objectId: data.objectId,
        quantity: data.quantity,
        value: obj.sellPrice ?? 0,
        durability:
          obj.type === 1 || obj.type === 2 || obj.type === 3 || obj.type === 4 || obj.type === 8
            ? obj.data[0]
            : null,
        equipped: false,
      });
      return {ok: true, event: 'give', message: 'Item added to inventory.'};
    }
    if (data.action === 'use') return useObject(session, data.slot);
    // Equipping is "Use Object" in the original (modProcess.bas Case 10): USEOBJ first.
    const item = session.inventory.items.find(i => i.slot === data.slot);
    if (
      data.action === 'equip' &&
      [1, 2, 3, 4, 8, 10, 11].includes(catalog.objects.find(o => o.id === item?.objectId)?.type)
    )
      return useObject(session, data.slot);
    const result = inventoryEngine.action(
      session.inventory,
      {action: data.action, slot: data.slot},
      session.character,
      session.state,
    );
    if (result.ok && session.character) charactersEngine.apply(session);
    return result;
  });
  return reply(result);
}
