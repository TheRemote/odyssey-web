// Shared ground items engine: map-scoped loot visible to all players on the same map.
// Original behavior: modServer.bas NewMapObject/FreeMapObj, modProcess.bas opcode8/opcode9.
import {GroundItems} from './ground-rules.mjs';
import {tileAt, inArea} from '../world/map.mjs';
// World merge: `map` is an area (game/world/map.mjs areas()): its id keys the state and
// its 80 slots; items carry world coordinates and their world map (map.mapId).
const worldId = map => map.mapId ?? map.id;
const inside = (map, x, y) =>
  Number.isInteger(x) &&
  Number.isInteger(y) &&
  (map.world ? inArea(map, x, y) : x >= 0 && y >= 0 && x < (map.width ?? 12) && y < (map.height ?? 12));
const itemTileCache = new WeakMap();

export class SharedGroundItems {
  constructor(
    catalog,
    {now = Date.now, rng = Math.random, resetTime = 300000, hooks = null, affixes = null, world = null} = {},
  ) {
    this.ground = new GroundItems(catalog, {now, rng, resetTime, hooks, affixes});
    this.maps = new Map(); // mapId -> {nextId, items[], version}
    this.now = now;
    this.rng = rng;
    this.resetTime = resetTime;
    this.hooks = hooks;
    this.affixes = affixes;
    this.world = world;
    if (this.world)
      this.world.onEvent(e => {
        if (e.type === 'map.reset' && this.maps.has(e.mapId)) {
          this.maps.delete(e.mapId);
        }
      });
  }
  // modServer.bas ResetMap: drop dropped items except on Att 5 (keep) tiles, and
  // let the map's own objects (Att 7) respawn.
  resetMap(map) {
    const state = this.maps.get(map.id);
    if (state) SharedGroundItems.resetState(state, map);
  }
  // In place: script contexts hold references to these state objects and sync them back.
  static resetState(state, map) {
    const keep = new Set(map.tiles.filter(t => t.att === 5 || t.att2 === 5).map(t => `${t.x}:${t.y}`));
    const items = state.items.filter(
      i => keep.has(`${i.x}:${i.y}`) || i.expiresAt === Number.MAX_SAFE_INTEGER,
    );
    state.remnants ??= {};
    for (const i of state.items) if (!items.includes(i)) state.remnants[i.slot] = {x: i.x, y: i.y};
    state.items = items;
    state.removed = [];
    delete state.staticSlots;
    delete state.values;
    state.version = (state.version ?? 0) + 1;
  }
  _getMap(mapId) {
    let map = this.maps.get(mapId);
    if (!map) {
      map = {nextId: 1, items: [], version: 0};
      this.maps.set(mapId, map);
    }
    return map;
  }
  _prepare(map) {
    const state = this._getMap(map.id);
    if (state.removed === undefined) state.removed = [];
    if (state.remnants === undefined) state.remnants = {};
    this._cleanExpired(state);
    if (state.staticSlots === undefined) {
      state.staticSlots = {};
      const used = new Set(state.items.map(i => i.slot));
      for (const tile of map.tiles.filter(t => t?.att === 7).sort((a, b) => a.y - b.y || a.x - b.x)) {
        if (!this.ground.objects.has(tile.attData[1] * 256 + tile.attData[0])) continue;
        const slot = Array.from({length: 80}, (_, i) => i).find(i => !used.has(i));
        if (slot === undefined) break;
        state.staticSlots[`${map.id}:${tile.x}:${tile.y}`] = slot;
        used.add(slot);
      }
    }
    return state;
  }
  _occupied(state) {
    return new Set([
      ...state.items.map(i => i.slot),
      ...Object.entries(state.staticSlots)
        .filter(([key]) => !state.removed.includes(key))
        .map(([, slot]) => slot),
    ]);
  }
  _erase(state, item) {
    if (item.mapGround) {
      if (!state.removed.includes(item.key)) state.removed.push(item.key);
    } else state.items = state.items.filter(i => i.id !== (item.id ?? Number(item.key.split(':').at(-1))));
    state.remnants[item.slot] = {x: item.x, y: item.y};
  }
  _cleanExpired(map) {
    const now = this.now();
    let changed = false;
    for (let i = map.items.length - 1; i >= 0; i--) {
      if (map.items[i].expiresAt <= now) {
        const item = map.items[i];
        (map.remnants ??= {})[item.slot] = {x: item.x, y: item.y};
        map.items.splice(i, 1);
        changed = true;
      }
    }
    return changed;
  }
  _emitVersion(mapId) {
    const map = this.maps.get(mapId);
    if (map) map.version++;
  }
  // Stackable items (gold, gems, ammunition: types 6 and 11) dropped where a pile of the same
  // item already lies join it, instead of making a second pile of a different amount. Plain
  // piles only (no prefix or suffix, not a map's own object); the pile keeps the later expiry.
  _stackOnto(map, state, objectId, x, y, amount, expiresAt) {
    const pile = state.items.find(
      i =>
        i.objectId === objectId &&
        i.x === x &&
        i.y === y &&
        !Object.hasOwn(i, 'prefix') &&
        !Object.hasOwn(i, 'suffix'),
    );
    if (!pile || pile.value + amount > 0x77ffffff) return null;
    pile.value += amount;
    pile.expiresAt = Math.max(pile.expiresAt, expiresAt);
    this._emitVersion(map.id);
    return pile;
  }
  drop(map, {objectId, value, x, y}) {
    const reject = message => ({ok: false, message});
    const obj = this.ground.objects.get(objectId);
    if (!obj || ([1, 2, 3, 4, 8].includes(obj.type) && !this.affixes))
      return reject('Unsupported gear/affix loot roll suppressed (no reroll).');
    if (
      !Number.isInteger(map.id) ||
      map.id < 1 ||
      !Array.isArray(map.tiles) ||
      !inside(map, x, y) ||
      !Number.isInteger(value) ||
      value > 2147483647
    )
      return reject('Invalid loot.');
    const mapState = this._prepare(map);
    this._cleanExpired(mapState);
    const occupied = this._occupied(mapState);
    const slot = Array.from({length: 80}, (_, i) => i).find(i => !occupied.has(i));
    if (slot === undefined) return reject('Ground is full; loot cannot be created.');
    if (mapState.nextId >= 2147483647) return reject('Loot identity limit reached.');
    const tile = tileAt(map, x, y);
    const expiresAt =
      tile?.att === 5 || tile?.att2 === 5
        ? Number.MAX_SAFE_INTEGER
        : this.now() + this.resetTime + Math.floor(this.rng() * 60000) - 30000;
    if ([6, 11].includes(obj.type)) {
      const pile = this._stackOnto(map, mapState, objectId, x, y, Math.max(1, value), expiresAt);
      if (pile) return {ok: true, item: pile, message: `Dropped ${Math.max(1, value)} ${obj.name}.`};
    }
    const gear = [1, 2, 3, 4, 8].includes(obj.type),
      mods = gear ? this.affixes.roll(this.rng) : {};
    if (gear && !this.affixes.valid(mods, obj))
      return reject('Unsupported source modifier roll; no replacement or reroll.');
    const normalized = gear
      ? obj.data[obj.type === 8 ? 1 : 0] * 10
      : [6, 11].includes(obj.type)
        ? Math.max(1, value)
        : 0;
    const dropped = {
      id: mapState.nextId++,
      mapId: worldId(map),
      slot,
      objectId,
      value: normalized,
      x,
      y,
      expiresAt,
      ...mods,
    };
    mapState.items.push(dropped);
    this._emitVersion(map.id);
    return {ok: true, item: dropped, message: `Dropped ${Math.max(1, value)} ${obj.name}.`};
  }
  // modServer.bas PlayerDied: an item falls where its owner died, keeping its
  // value and prefix/suffix, with TimeStamp 1 (never expires, survives ResetMap).
  place(map, item, x, y) {
    const mapState = this._prepare(map);
    this._cleanExpired(mapState);
    const occupied = this._occupied(mapState),
      slot = Array.from({length: 80}, (_, i) => i).find(i => !occupied.has(i));
    if (slot === undefined || mapState.nextId >= 2147483647) return false;
    mapState.items.push({
      id: mapState.nextId++,
      mapId: worldId(map),
      slot,
      objectId: item.objectId,
      value: item.value,
      x,
      y,
      expiresAt: Number.MAX_SAFE_INTEGER,
      ...(item.prefix !== undefined ? {prefix: item.prefix} : {}),
      ...(item.suffix !== undefined ? {suffix: item.suffix} : {}),
    });
    this._emitVersion(map.id);
    return true;
  }
  playerDrop(session, map, request) {
    const reject = message => ({ok: false, event: 'blocked', message});
    const p = session.state;
    let bag = session.inventory?.items;
    if (
      !p ||
      p.hp <= 0 ||
      session.death ||
      !map ||
      p.mapId !== worldId(map) ||
      !inside(map, p.x, p.y) ||
      !Array.isArray(bag) ||
      !Number.isInteger(request?.slot) ||
      request.slot < 1 ||
      request.slot > 20
    )
      return reject('Invalid living drop context.');
    let item = bag.find(i => i.slot === request.slot);
    const o = this.ground.objects.get(item?.objectId);
    if (!o || item.equipped) return reject('Unequip the owned item before dropping it.');
    const stack = [6, 11].includes(o.type),
      gear = [1, 2, 3, 4, 8].includes(o.type);
    if (
      !Number.isSafeInteger(item.value) ||
      item.value < (stack || gear ? 1 : 0) ||
      item.value > 2147483647 ||
      item.quantity !== (stack ? item.value : 1) ||
      (gear ? item.durability !== item.value || item.value > 2550 : item.durability !== null) ||
      (!stack && !gear && item.value !== 0) ||
      (this.affixes && !this.affixes.valid(item, o))
    )
      return reject('Malformed item.');
    if (
      Object.hasOwn(request, 'amount') &&
      (!stack || !Number.isInteger(request.amount) || request.amount < 1 || request.amount > 0x77ffffff)
    )
      return reject('Only positive native-bounded stack quantities can be selected.');
    const amount = stack ? Math.min(item.value, request.amount ?? item.value) : 1;
    if (stack && amount > 0x77ffffff)
      return reject('Stack exceeds native drop packet bounds; choose a smaller amount.');
    const hook = this.hooks?.run(`DROPOBJ${o.id}`, {mapId: worldId(map), session});
    if (!hook?.ok) return reject(hook?.message ?? 'Drop hook policy required.');
    // The script may have changed the bag; continue with the live records.
    bag = session.inventory.items;
    item = bag.find(i => i.slot === request.slot && i.objectId === o.id);
    if (!item) return {ok: true, event: 'drop', message: hook.message || ''};
    const mapState = this._prepare(map);
    this._cleanExpired(mapState);
    const tile = tileAt(map, p.x, p.y);
    const expiresAt =
      tile?.att === 5 || tile?.att2 === 5
        ? Number.MAX_SAFE_INTEGER
        : this.now() + this.resetTime + Math.floor(this.rng() * 60000) - 30000;
    // A stack joins the same item's pile on this tile (see _stackOnto).
    const pile =
      stack && !Object.hasOwn(item, 'prefix') && !Object.hasOwn(item, 'suffix')
        ? this._stackOnto(map, mapState, o.id, p.x, p.y, amount, expiresAt)
        : null;
    if (pile) {
      if (amount < item.value) {
        item.value -= amount;
        item.quantity = item.value;
      } else bag.splice(bag.indexOf(item), 1);
      return {ok: true, item: pile, event: 'drop', message: `Dropped ${amount} ${o.name}.`};
    }
    const occupied = this._occupied(mapState);
    const slot = Array.from({length: 80}, (_, i) => i).find(i => !occupied.has(i));
    if (slot === undefined || mapState.nextId >= 2147483647)
      return reject('Ground capacity or identity limit reached.');
    const dropped = {
      id: mapState.nextId++,
      mapId: worldId(map),
      slot,
      objectId: o.id,
      value: stack ? amount : item.value,
      x: p.x,
      y: p.y,
      expiresAt,
      ...(Object.hasOwn(item, 'prefix') ? {prefix: item.prefix} : {}),
      ...(Object.hasOwn(item, 'suffix') ? {suffix: item.suffix} : {}),
    };
    mapState.items.push(dropped);
    if (stack && amount < item.value) {
      item.value -= amount;
      item.quantity = item.value;
    } else bag.splice(bag.indexOf(item), 1);
    this._emitVersion(map.id);
    return {ok: true, item: dropped, event: 'drop', message: `Dropped ${stack ? amount : 1} ${o.name}.`};
  }
  list(map) {
    const mapState = this._prepare(map);
    this._cleanExpired(mapState);
    const items = [];
    // (the map's item tiles, found once per map: every view scanned every tile of every area)
    let itemTiles = itemTileCache.get(map.tiles);
    if (!itemTiles) itemTileCache.set(map.tiles, (itemTiles = map.tiles.filter(t => t && t.att === 7)));
    for (const tile of itemTiles) {
      const [lo, hi, a, b] = tile.attData ?? [0, 0, 0, 0],
        object = this.ground.objects.get(hi * 256 + lo);
      if (!object) continue;
      const key = `${map.id}:${tile.x}:${tile.y}`;
      let value = 0;
      if (Number.isSafeInteger(mapState.values?.[key]))
        value = mapState.values[key]; // SetMapObjVal
      else if ([1, 2, 3, 4].includes(object.type)) value = object.data[0] * 10;
      else if (object.type === 8) value = object.data[1] * 10;
      else if ([6, 11].includes(object.type)) value = Math.max(1, a * 256 + b);
      if (!Object.hasOwn(mapState.staticSlots, key) || mapState.removed.includes(key)) continue;
      items.push({
        key,
        slot: mapState.staticSlots[key],
        objectId: object.id,
        x: tile.x,
        y: tile.y,
        value,
        mapId: worldId(map),
        mapGround: true,
      });
      if (items.length === 80) break;
    }
    for (const item of mapState.items) {
      items.push({
        key: `loot:${map.id}:${item.id}`,
        slot: item.slot,
        objectId: item.objectId,
        x: item.x,
        y: item.y,
        value: item.value,
        mapId: worldId(map),
        ...(Object.hasOwn(item, 'prefix') ? {prefix: item.prefix} : {}),
        ...(Object.hasOwn(item, 'suffix') ? {suffix: item.suffix} : {}),
        mapGround: false,
      });
    }
    return items;
  }
  slot(map, index) {
    const item = this.list(map).find(i => i.slot === index);
    if (item) return item;
    const empty = this.maps.get(map.id).remnants[index] ?? {x: 0, y: 0};
    return {...empty, objectId: 0, value: 0, prefix: 0, suffix: 0};
  }
  // modScript.bas SetMapObjVal: set the Value of the object lying in that slot (nothing when the
  // slot is empty). Kept inside what a ground item can hold: a stack's amount (1+), equipment's
  // durability (1-2550); other objects carry no value, so only 0 fits. Returns whether it changed.
  setValue(map, index, value) {
    const item = this.list(map).find(i => i.slot === index);
    if (!item || !Number.isSafeInteger(value)) return false;
    const o = this.ground.objects.get(item.objectId);
    if (!o) return false;
    const stack = [6, 11].includes(o.type),
      gear = [1, 2, 3, 4, 8].includes(o.type);
    if (stack ? value < 1 || value > 2147483647 : gear ? value < 1 || value > 2550 : value !== 0)
      return false;
    // list() gives copies: a map's own object keeps its new value as an override (cleared when
    // the map resets); a dropped one is changed where it is kept.
    const state = this._prepare(map);
    if (item.mapGround) (state.values ??= {})[item.key] = value;
    else {
      const kept = state.items.find(i => i.slot === item.slot);
      if (!kept) return false;
      kept.value = value;
      if (Object.hasOwn(kept, 'quantity')) kept.quantity = stack ? value : 1;
    }
    this._emitVersion(map.id);
    return true;
  }
  destroy(map, index) {
    const item = this.list(map).find(i => i.slot === index);
    if (item) {
      this._erase(this.maps.get(map.id), item);
      this._emitVersion(map.id);
    }
    return 0;
  }
  pickup(session, map, key) {
    const items = this.list(map);
    const item = items.find(i => i.key === key);
    if (
      !item ||
      session.state.mapId !== worldId(map) ||
      session.state.x !== item.x ||
      session.state.y !== item.y ||
      session.state.hp <= 0
    ) {
      return {ok: false, message: 'Stand on the object to pick it up.'};
    }
    const object = this.ground.objects.get(item.objectId);
    let scriptMessage = '';
    if (this.hooks) {
      const hook = this.hooks.run(`GETOBJ${object.id}`, {mapId: worldId(map), session, value: item.value});
      if (!hook.ok) return {...hook, ok: hook.notices ? true : false, event: 'pickup'};
      scriptMessage = hook.message;
    }
    const bag = session.inventory.items;
    const stackable = [6, 11].includes(object.type);
    const stack = stackable && bag.find(i => i.objectId === item.objectId && !i.equipped);
    if (stack) {
      if (!Number.isSafeInteger(stack.value + item.value) || stack.value + item.value > 2147483647)
        return {ok: false, message: 'Item stack is too large.'};
      stack.value += item.value;
      stack.quantity = stack.value;
    } else {
      const slot = Array.from({length: 20}, (_, i) => i + 1).find(n => !bag.some(i => i.slot === n));
      if (!slot) return {ok: false, message: 'Your inventory is full!'};
      bag.push({
        slot,
        objectId: item.objectId,
        quantity: stackable ? item.value : 1,
        equipped: false,
        value: item.value,
        durability: [1, 2, 3, 4, 8].includes(object.type) ? item.value : null,
        ...(Object.hasOwn(item, 'prefix') ? {prefix: item.prefix} : {}),
        ...(Object.hasOwn(item, 'suffix') ? {suffix: item.suffix} : {}),
      });
    }
    const mapState = this._prepare(map);
    this._erase(mapState, item);
    if (item.mapGround) {
      session.collected ??= [];
      session.collected.push(key);
    }
    this._emitVersion(map.id);
    return {
      ok: true,
      message: `${scriptMessage ? scriptMessage + ' ' : ''}Picked up ${object.name}.`,
      event: 'pickup',
    };
  }
  getVersion(mapId) {
    const map = this.maps.get(mapId);
    return map?.version ?? 0;
  }
  serialize(mapId) {
    const map = this.maps.get(mapId);
    if (!map) return null;
    return {
      nextId: map.nextId,
      items: map.items.map(i => ({...i})),
      version: map.version,
      ...Object.fromEntries(
        ['staticSlots', 'removed', 'remnants', 'values']
          .filter(key => Object.hasOwn(map, key))
          .map(key => [key, structuredClone(map[key])]),
      ),
    };
  }
  deserialize(mapId, data) {
    if (!data) return;
    const map = this._getMap(mapId);
    map.nextId = data.nextId;
    map.items = data.items ?? [];
    map.version = data.version ?? 0;
    for (const key of ['staticSlots', 'removed', 'remnants', 'values']) {
      if (Object.hasOwn(data, key)) map[key] = structuredClone(data[key]);
      else delete map[key];
    }
  }
  serializeAll() {
    const out = {};
    for (const mapId of this.maps.keys()) out[mapId] = this.serialize(mapId);
    return out;
  }
}
