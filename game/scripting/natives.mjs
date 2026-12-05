// Source-backed bounded native expansion. No FS/network/process script powers.
import {validFlags} from './flags.mjs';
import {giveObject} from '../items/inventory.mjs';
import {
  readSkill,
  setSkillLevel,
  giveSkillExp,
  readMagic,
  setMagicLevel,
  giveMagicExp,
} from '../players/skills.mjs';
import {tileAt as worldTile, inBounds, zoneAt, areaAt, monsterIndex, objectIndex} from '../world/map.mjs';
export function registerExpansion(
  bindings,
  {
    maps = null,
    objects,
    affixes = null,
    characters = null,
    monsterCatalog = null,
    bank = null,
    ground = null,
    guilds = null,
    magicName = () => '',
  } = {},
) {
  const add = (name, fn) => {
    const k = name.toUpperCase();
    if (!bindings.has(k)) bindings.set(k, fn);
  };
  const authority = (c, p) => {
    if (!Number.isInteger(p) || p < 1 || p !== c.playerId)
      throw new Error('Player authority/context unavailable');
  };
  const readMap = id => {
    const map = maps?.get(id);
    if (!map || map.id !== id || typeof map.name !== 'string' || !Array.isArray(map.tiles))
      throw new Error('Invalid/missing map capability context');
    return map;
  };
  // World maps (docs/world-merge.md): positions are inside the map's size; warp tiles
  // hold world coordinates, so AttData values may exceed a byte.
  const validXY = (x, y, id) =>
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    y >= 0 &&
    (id === undefined || inBounds(readMap(id), x, y));
  const VOID = Object.freeze({att: 1, att2: 0, attData: Object.freeze([0, 0, 0, 0])}); // an empty grid square of a world map: impassable
  const tileAt = (id, x, y) => {
    const tile = worldTile(readMap(id), x, y) ?? (inBounds(readMap(id), x, y) ? VOID : undefined);
    if (
      !tile ||
      ![tile.att, tile.att2].every(v => Number.isInteger(v) && v >= 0 && v <= 255) ||
      !Array.isArray(tile.attData) ||
      tile.attData.length !== 4 ||
      tile.attData.some(v => !Number.isInteger(v) || v < 0 || v > 65535)
    )
      throw new Error('Invalid tile context');
    return tile;
  };
  // An open door slot (Map.Door, shared by every player) clears the tile's primary
  // attribute; c.openDoors lists the "map:x:y" keys open right now.
  const effectiveTile = (id, x, y, c) => {
    const tile = tileAt(id, x, y);
    return tile.att > 0 && c.openDoors?.includes(`${id}:${x}:${y}`) ? {...tile, att: 0} : tile;
  };
  const monsterDefs = new Map((monsterCatalog?.monsters ?? []).map(m => [m.id, m]));
  const liveActors = (c, id) => {
    readMap(id);
    const combat = c.session?.combat;
    if (
      !monsterCatalog ||
      c.mapId !== id ||
      combat?.mapId !== id ||
      !Array.isArray(combat.monsters) ||
      combat.monsters.length > 10
    )
      throw new Error('Missing live actor map context');
    const seen = new Set(),
      instances = new Set();
    for (const m of combat.monsters) {
      const def = monsterDefs.get(m?.monsterId);
      if (
        !def ||
        !Number.isInteger(m.index) ||
        m.index < 0 ||
        m.index > 9 ||
        seen.has(m.index) ||
        typeof m.instanceId !== 'string' ||
        !m.instanceId ||
        instances.has(m.instanceId) ||
        !validXY(m.x, m.y, id) ||
        !Number.isInteger(m.direction) ||
        m.direction < 0 ||
        m.direction > 3 ||
        !Number.isInteger(m.hp) ||
        m.hp < 1 ||
        m.hp > def.hp
      )
        throw new Error('Invalid live actor context');
      seen.add(m.index);
      instances.add(m.instanceId);
    }
    return combat.monsters;
  };
  const monsterAt = (c, id, index) => liveActors(c, id).find(m => m.index === index);
  const bag = c => {
    const items = c.session?.inventory?.items;
    if (
      !Array.isArray(items) ||
      items.length > 25 ||
      new Set(items.map(i => i?.slot)).size !== items.length ||
      items.some(
        i =>
          !Number.isInteger(i?.slot) ||
          i.slot < 1 ||
          i.slot > 25 ||
          typeof i.equipped !== 'boolean' ||
          !objects.has(i.objectId),
      )
    )
      throw new Error('Invalid inventory context');
    return items;
  };
  const equippedAt = (c, slot) => {
    if (slot < 1 || slot > 5) return undefined;
    const equipment = new Map();
    for (const item of bag(c).filter(i => i.equipped)) {
      // modProcess.bas 1370-1379: a projectile weapon (10) is worn in the weapon slot (1) and its
      // ammunition (11) in slot 6, which the script natives (slots 1-5) never read.
      const type = objects.get(item.objectId).type,
        index = type === 8 ? 5 : type === 10 ? 1 : type === 11 ? 6 : type;
      if (![1, 2, 3, 4, 8, 10, 11].includes(type) || equipment.has(index))
        throw new Error('Unsupported/ambiguous equipment context');
      equipment.set(index, item);
    }
    return equipment.get(slot);
  };
  const characterEngine = c => {
    const s = c.session,
      state = s?.state;
    if (
      !characters ||
      !s?.character ||
      !characters.validate(s.character) ||
      !state ||
      state.mapId !== c.mapId ||
      !validXY(state.x, state.y, c.mapId) ||
      !Number.isInteger(state.direction) ||
      state.direction < 0 ||
      state.direction > 3
    )
      throw new Error('Missing/invalid character capability context');
    bag(c);
    if (
      ['hp', 'mana', 'energy'].some(k => !Number.isInteger(state[k]) || state[k] < 0 || state[k] > 255) ||
      ['maxHp', 'maxMana', 'maxEnergy'].some(
        k => !Number.isInteger(state[k]) || state[k] < 1 || state[k] > 255,
      ) ||
      !characters.combatEquipmentSupported(s)
    )
      throw new Error('Unsupported character stats/equipment context');
    return characters;
  };
  // Windows-1252 text (ASCII, Latin-1 and its 27 extra letters), as the original's ANSI strings.
  const CP1252_EXTRA =
    '\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178';
  const ansiText = (text, limit = 4096) => {
    if (
      typeof text !== 'string' ||
      text.length > limit ||
      text.includes('\0') ||
      ![...text].every(ch => ch <= '\xff' || CP1252_EXTRA.includes(ch))
    )
      throw new Error('Unsupported ANSI context or text bounds');
    return text;
  };
  const messageRecipient = (c, id = c.mapId) => {
    authority(c, c.playerId);
    if (c.session?.state?.mapId !== id || c.mapId !== id)
      throw new Error('Unsupported remote/missing map message context');
    readMap(id);
    return c.playerId;
  };

  const playingOwner = c => {
    if (
      !Number.isInteger(c.playerId) ||
      c.playerId < 1 ||
      !c.session?.state ||
      c.session.state.mapId !== c.mapId ||
      !validXY(c.session.state.x, c.session.state.y, c.mapId)
    )
      throw new Error('Missing playing owner context');
    readMap(c.mapId);
    return c.playerId;
  };
  const flagTable = (c, field, max) => {
    if (!c.session || !validFlags(c.session[field], max))
      throw new Error('Invalid/missing ' + field + ' flag context');
    return c.session[field];
  };
  const writeFlag = (c, field, max, index, value) => {
    const table = flagTable(c, field, max);
    if (value === 0) {
      if (table) {
        delete table[index];
        if (Object.keys(table).length === 0) delete c.session[field];
      }
    } else (table ?? (c.session[field] = {}))[index] = value;
  };

  // modScript.bas:1755-1789 GetMapIsFriendly / PK / Arena: map flag bits 0, 6 and 7, True (-1)
  // when set. (ExamineBit gives a Byte 255 for a set bit, and "= True" converts True to that
  // Byte type, 255, so the test holds.) A script's map number is an original map: after the
  // world merge its flags are on the zone with that number (a map kept whole has it as its own
  // zone). A number with no such zone answers False, as an out-of-range map did.
  const mapFlags = id => {
    if (!Number.isInteger(id) || id < 1 || id > 3000 || !maps) return 0;
    const whole = maps.get?.(id);
    if (whole && !whole.zones) return whole.flags ?? 0; // original-format map
    const own = whole?.zones?.find(z => z.id === id);
    if (own) return own.flags ?? 0;
    for (const [, map] of maps) for (const z of map.zones ?? []) if (z.id === id) return z.flags ?? 0;
    return 0;
  };
  // On a merged world map, "this map" is the zone the player stands in: GetPlayerMap gives the
  // world map's number, whose own zone (the original map 1, say) is elsewhere ("You must be on a
  // friendly map" on a friendly map).
  const flagsFor = (id, c) => {
    const st = c?.session?.state,
      map = st && st.mapId === id ? maps?.get?.(id) : null;
    if (map?.zones) {
      const z = zoneAt(map, st.x, st.y);
      if (z) return z.flags ?? 0;
    }
    return mapFlags(id);
  };
  // modScript.bas:1020-1025 / slot100 -> modServer.bas:239-262 GainExp.
  // GivePlayerExp → GainExp gives nothing at level 80; GivePlayerEliteExp → GainEliteExp is the
  // same but stops at World.MaxLevel instead (modServer.bas 239-262 / GainEliteExp).
  const grantExp =
    elite =>
    ([p, amount], c, vm) => {
      authority(c, p);
      if (amount > 50000) return 0;
      const engine = characterEngine(c),
        s = c.session,
        level = s.inventory?.level,
        maxLevel = engine.config.world.MaxLevel;
      if (
        !Number.isInteger(level) ||
        level < 1 ||
        level > 80 ||
        !Number.isInteger(maxLevel) ||
        maxLevel < 1 ||
        maxLevel > 80
      )
        throw new Error('Invalid experience level context');
      if (elite ? level >= maxLevel : level >= 80) return 0;
      messageRecipient(c);
      // Experience is always granted; past 20 floating numbers in one script (/level gives
      // dozens) the rest just aren't shown.
      // A negative amount takes experience away (GainExp adds it as given); the original's Long could
      // go below zero, a saved character's experience can't, so it stops at 0. Never levels down.
      s.character.experience = Math.max(0, Math.min(2147483647, s.character.experience + amount));
      if (vm.floatTexts.length < 20)
        vm.floatTexts.push({mapId: c.mapId, x: s.state.x, y: s.state.y, text: String(amount), color: 13});
      if (s.character.experience >= Math.floor(1000 * level ** 1.3) && level < maxLevel) {
        s.inventory.level++;
        s.character.experience = 0;
        engine.apply(s);
      }
      return 0;
    };
  // include71 -> modScript.bas:612-616; source Boolean success is -1.
  const guildSprite = id => {
    const g = guilds?.get(id);
    // An unused guild record has Sprite 0 (minigame team guilds such as 30/31 rely on this).
    if (!g || g.sprite == null) return 0;
    if (!Number.isInteger(g.sprite) || g.sprite < 0 || g.sprite > 643)
      throw new Error('Missing/invalid guild sprite context');
    return g.sprite;
  };
  const baseSprite = c => {
    const id = c.session?.character?.classId,
      gender = c.session?.gender;
    if (!Number.isInteger(id) || id < 1 || id > 4 || ![0, 1].includes(gender))
      throw new Error('Missing class/gender appearance context');
    return id * 2 + gender - 1;
  };
  // World-merge natives (docs/world-merge.md); the live world installs roster-wide
  // versions (game/combat/combat.mjs). Here: the players this context can see.
  const rosterOf = c => {
    const list = Object.entries(c.players ?? {}).map(([p, s]) => [Number(p), s]);
    if (c.session && !list.some(([, s]) => s === c.session)) list.push([c.playerId, c.session]);
    return list;
  };
  const inRect = (s, id, x1, y1, x2, y2) =>
    s?.state?.mapId === id && s.state.x >= x1 && s.state.x <= x2 && s.state.y >= y1 && s.state.y <= y2;
  const say = (vm, player, text, color) => {
    ansiText(text);
    if (vm.messages.length >= 100) return;
    vm.messages.push({player, text, color: ((color % 16) + 16) % 16});
  };
  const near = (a, b) =>
    a &&
    b &&
    a.state.mapId === b.state.mapId &&
    Math.abs(a.state.x - b.state.x) <= 12 &&
    Math.abs(a.state.y - b.state.y) <= 12;
  const zone = (id, x, y) => {
    const map = maps?.get(id);
    return map && inBounds(map, x, y) ? zoneAt(map, x, y) : null;
  };
  const areaOf = (id, x, y) => {
    const map = maps?.get(id);
    return map && inBounds(map, x, y) ? areaAt(map, x, y) : null;
  };
  // GetTime (header slot 49; the original server left the slot empty): the server's millisecond
  // tick like its getTime, since start, wrapped to a positive Long.
  const started = Date.now();
  // BINDINGS

  // The natives by theme (below); each gets the helpers above that it uses.
  const env = {
    add,
    affixes,
    ansiText,
    areaOf,
    authority,
    bag,
    bank,
    baseSprite,
    bindings,
    characterEngine,
    characters,
    effectiveTile,
    equippedAt,
    flagTable,
    flagsFor,
    grantExp,
    guildSprite,
    guilds,
    inRect,
    liveActors,
    magicName,
    mapFlags,
    maps,
    monsterAt,
    monsterDefs,
    near,
    objects,
    playingOwner,
    readMap,
    rosterOf,
    say,
    started,
    tileAt,
    validXY,
    writeFlag,
    zone,
  };
  registerWorldNatives(env);
  registerMonsterNatives(env);
  registerItemNatives(env);
  registerPlayerStatNatives(env);
  registerTextNatives(env);
  registerPlayerIdentityNatives(env);
  registerPlayerActionNatives(env);
}

// Maps, tiles, zones, areas, messages to an area, the clock.
function registerWorldNatives({
  add,
  ansiText,
  areaOf,
  authority,
  effectiveTile,
  flagsFor,
  inRect,
  liveActors,
  mapFlags,
  maps,
  near,
  readMap,
  rosterOf,
  say,
  started,
  tileAt,
  validXY,
  zone,
}) {
  // HELPERS
  // modScript.bas:1723-1729 / include slot173.
  add('GetMapName', ([id]) => {
    const moved = maps?.retiredTo?.(id);
    if (moved) {
      const w = maps.get(moved.map);
      return w?.zones?.find(z => z.id === id)?.name ?? '';
    }
    return readMap(id).name;
  });
  // modScript.bas:52-62, slots95/170. Never mutate shared decoded maps.
  add('GetTileAtt', ([id, x, y], c) => (validXY(x, y, id) ? effectiveTile(id, x, y, c).att : 0));
  add('GetTileAtt2', ([id, x, y]) => (validXY(x, y, id) ? tileAt(id, x, y).att2 : 0));
  add('GetMapIsFriendly', ([id], c) => (flagsFor(id, c) & 1 ? -1 : 0));
  add('GetMapIsPK', ([id], c) => (flagsFor(id, c) & 64 ? -1 : 0));
  // modScript.bas:170-174 -> modServer.bas:3388-3465 (PRIMARY layer only).
  add('GetTileNoDirectionalWalls', ([id, x, y, d]) => {
    if (!validXY(x, y, id) || d < 0 || d > 3) return 0;
    const [dx, dy, enter, leave] = [
        [0, -1, 3, 1],
        [0, 1, 0, 2],
        [-1, 0, 6, 4],
        [1, 0, 5, 7],
      ][d],
      from = tileAt(id, x, y);
    if (from.att === 17 && from.attData[0] & (1 << leave)) return 0;
    if (validXY(x + dx, y + dy, id)) {
      const to = tileAt(id, x + dx, y + dy);
      if (to.att === 17 && to.attData[0] & (1 << enter)) return 0;
    }
    return -1;
  });
  // modScript.bas:64-68 -> modServer.bas:353-416, nonguild single-player slice.
  add('GetTileIsVacant', ([id, x, y], c) => {
    if (!validXY(x, y, id)) return 0;
    const monsters = liveActors(c, id),
      state = c.session?.state;
    if (!state) throw new Error('Unsupported player occupancy context');
    const t = effectiveTile(id, x, y, c),
      walls = [1, 2, 3, 13, 14, 15, 16];
    if (
      walls.includes(t.att) ||
      walls.includes(t.att2) ||
      (t.att === 19 && t.attData[2] & 1) ||
      (t.att === 20 && t.attData[3] & 1)
    )
      return 0;
    // Every living player on that map occupies their tile (multiplayer roster when present).
    const players = c.players ? Object.values(c.players) : [c.session];
    return players.some(
      p => p?.state?.mapId === id && p.state.hp > 0 && p.state.x === x && p.state.y === y,
    ) || monsters.some(m => m.x === x && m.y === y)
      ? 0
      : -1;
  });
  // GetPlayerStamina registered by the frozen world-stat binder in script-runtime.mjs.
  // modScript.bas:1731-1753 / slots189-191. Raw stored fields, no warp performed.
  add('GetBootLocationMap', ([id]) => {
    const m = readMap(id),
      value = (m.zones ? m.zones[0]?.boot : m.boot)?.map ?? 0;
    if (!Number.isInteger(value) || value < 0 || value > 65535)
      throw new Error('Invalid boot location context');
    return value;
  });
  // modScript.bas:1731-1753 / slots189-191. Raw stored fields, no warp performed.
  add('GetBootLocationX', ([id]) => {
    const m = readMap(id),
      value = (m.zones ? m.zones[0]?.boot : m.boot)?.x ?? 0;
    if (!Number.isInteger(value) || value < 0 || value > 65535)
      throw new Error('Invalid boot location context');
    return value;
  });
  // modScript.bas:1731-1753 / slots189-191. Raw stored fields, no warp performed.
  add('GetBootLocationY', ([id]) => {
    const m = readMap(id),
      value = (m.zones ? m.zones[0]?.boot : m.boot)?.y ?? 0;
    if (!Number.isInteger(value) || value < 0 || value > 65535)
      throw new Error('Invalid boot location context');
    return value;
  });
  // modScript.bas:1104-1112 -> SendToMap tile-effect broadcast (client visual, out of scope in the
  // single-player port). Source gates the map index (1..MaxMaps=3000) and clamps X/Y to 0..11.
  // In the port, tile effects are recorded for client rendering via floatTexts.
  add('CreateTileEffect', ([id, x, y, sprite, speed, totalFrames, loopCount, endSound], c, vm) => {
    if (id < 1 || id > 3000) return 0;
    if (!validXY(x, y, c.mapId)) return 0;
    if (
      !Number.isInteger(sprite) ||
      !Number.isInteger(speed) ||
      !Number.isInteger(totalFrames) ||
      !Number.isInteger(loopCount) ||
      !Number.isInteger(endSound)
    )
      return 0;
    if (vm.floatTexts.length >= 20) return 0;
    vm.floatTexts.push({
      mapId: id,
      x,
      y,
      text: '',
      color: sprite,
      type: 'tile-effect',
      speed,
      totalFrames,
      loopCount,
      endSound,
    });
    return 0;
  });
  add('PlayerInArea', ([p, id, x1, y1, x2, y2], c) =>
    inRect(rosterOf(c).find(([n]) => n === p)?.[1], id, x1, y1, x2, y2) ? -1 : 0,
  );
  add('MapAreaMessage', ([id, x1, y1, x2, y2, text, color], c, vm) => {
    for (const [p, s] of rosterOf(c)) if (inRect(s, id, x1, y1, x2, y2)) say(vm, p, text, color);
    return 0;
  });
  add('MapAreaMessageAllBut', ([id, x1, y1, x2, y2, but, text, color], c, vm) => {
    for (const [p, s] of rosterOf(c)) if (p !== but && inRect(s, id, x1, y1, x2, y2)) say(vm, p, text, color);
    return 0;
  });
  add('NearbyMessage', ([q, text, color], c, vm) => {
    const from = rosterOf(c).find(([n]) => n === q)?.[1];
    for (const [p, s] of rosterOf(c)) if (near(from, s)) say(vm, p, text, color);
    return 0;
  });
  add('NearbyMessageAllBut', ([q, but, text, color], c, vm) => {
    const from = rosterOf(c).find(([n]) => n === q)?.[1];
    for (const [p, s] of rosterOf(c)) if (p !== but && near(from, s)) say(vm, p, text, color);
    return 0;
  });
  add('GetZoneName', ([id, x, y]) => zone(id, x, y)?.name ?? '');
  add('GetZoneIsFriendly', ([id, x, y]) => (zone(id, x, y)?.flags & 1 ? -1 : 0));
  add('GetZoneIsPK', ([id, x, y]) => (zone(id, x, y)?.flags & 64 ? -1 : 0));
  add('GetZoneIsArena', ([id, x, y]) => (zone(id, x, y)?.flags & 128 ? -1 : 0));
  add('GetMapWidth', ([id]) => maps?.get(id)?.width ?? (maps?.get(id) ? 12 : 0));
  add('GetMapHeight', ([id]) => maps?.get(id)?.height ?? (maps?.get(id) ? 12 : 0));
  add('ResetMapArea', () => 0);
  add('GetPlayerArea', ([p], c) => {
    const s = rosterOf(c).find(([n]) => n === p)?.[1];
    return s ? (areaOf(s.state.mapId, s.state.x, s.state.y)?.id ?? 0) : 0;
  });
  add('ResetMap', ([id], c) => {
    if (id < 1 || id > 3000) throw new Error('Invalid/missing map capability context');
    if (c.session.combat?.mapId === id) c.session.combat.monsters = [];
    if (c.session.groundLoot?.items)
      c.session.groundLoot.items = c.session.groundLoot.items.filter(i => i.mapId !== id);
    return 0;
  });
  add('CreateMapStaticText', ([map, x, y, message, color], c, vm) => {
    if (map < 1 || map > 3000 || !maps?.get(map)) throw new Error('Map context');
    if (!validXY(x, y, map)) throw new Error('Map context');
    ansiText(message);
    if (!Number.isInteger(color) || color < 0 || color > 31) throw new Error('Float text color');
    if (vm.floatTexts.length < 100)
      vm.floatTexts.push({mapId: map, x, y, text: message, color, type: 'static'});
    return 0;
  });
  add('GetMapIsArena', ([id]) => (mapFlags(id) & 128 ? -1 : 0));
  add('GetTime', () => (Date.now() - started) % 2147483647);
  add('NPCTell', ([p, message], c, vm) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    say(vm, c.playerId, ansiText(message), 14);
    return 0;
  });
}

// Monsters: reading them, spawning, damage and their attacks.
function registerMonsterNatives({
  add,
  areaOf,
  authority,
  bindings,
  liveActors,
  monsterAt,
  monsterDefs,
  playingOwner,
  readMap,
  validXY,
}) {
  // modScript.bas actor getter: original slot, no invented empty-slot remnants.
  add('GetMonsterType', ([id, index], c) =>
    index < 0 || index > 20 ? 0 : (monsterAt(c, id, index)?.monsterId ?? 0),
  );
  // modScript.bas actor getter: original slot, no invented empty-slot remnants.
  add('GetMonsterX', ([id, index], c) => {
    if (index < 0 || index > 20) return 0;
    const monster = monsterAt(c, id, index);
    if (!monster) throw new Error('Unavailable empty monster x context');
    return monster.x;
  });
  // modScript.bas actor getter: original slot, no invented empty-slot remnants.
  add('GetMonsterY', ([id, index], c) => {
    if (index < 0 || index > 20) return 0;
    const monster = monsterAt(c, id, index);
    if (!monster) throw new Error('Unavailable empty monster y context');
    return monster.y;
  });
  // modScript.bas actor getter: original slot, no invented empty-slot remnants.
  add('GetMonsterHP', ([id, index], c) => {
    if (index < 0 || index > 20) return 0;
    const monster = monsterAt(c, id, index);
    if (!monster) throw new Error('Unavailable empty monster hp context');
    return monster.hp;
  });
  // modScript.bas:313-317 / slot125.
  add('GetMonsterDirection', ([id, index], c) => {
    if (index < 0 || index > 20) return 0;
    const monster = monsterAt(c, id, index);
    if (!monster) throw new Error('Unavailable empty monster direction context');
    return monster.direction;
  });
  // modScript.bas:167-177 / slot64. Predicate only; full attack handler has other gates.
  add('CanAttackMonster', ([p, index], c) => {
    authority(c, p);
    if (index < 0 || index > 20) return 0;
    playingOwner(c);
    const map = readMap(c.mapId),
      monster = monsterAt(c, c.mapId, index),
      s = c.session.state;
    return !(zoneAt(map, s.x, s.y).flags & 32) && monster ? -1 : 0;
  });
  // modScript.bas:595-610 / slot194: no kill hooks, loot or XP.
  add('DespawnMonster', ([id, index], c) => {
    if (index < 0 || index > 20) return 0;
    const actors = liveActors(c, id),
      monster = actors.find(m => m.index === index);
    if (!monster) return 0;
    actors.splice(actors.indexOf(monster), 1);
    return 1;
  });
  // modScript.bas:290-300 / slot177. Header SUB, server FUNCTION default0.
  add('SetMonsterHP', ([id, index, hp], c) => {
    if (index < 0 || index > 20 || hp < 1 || hp > 32000) return 0;
    const monster = monsterAt(c, id, index);
    if (!monster) return 0;
    monster.hp = Math.min(hp, monsterDefs.get(monster.monsterId).hp);
    return 0;
  });
  // include98 -> modScript.bas:575-593, modServer.bas:1552-1564.
  add('SpawnMonster', ([id, type, x, y], c) => {
    if (id < 1 || id > 3000 || type < 1 || type > 1000 || !Number.isInteger(x) || !Number.isInteger(y))
      return 0;
    readMap(id);
    if (!validXY(x, y, id)) return 0; // an unloaded map fails closed
    const actors = liveActors(c, id),
      def = monsterDefs.get(type);
    if (!def) throw new Error('Missing monster definition context');
    const index = Array.from({length: 21}, (_, i) => i).find(i => !actors.some(m => m.index === i));
    if (index === undefined) return 0;
    if (index > 9) throw new Error('Monster slots beyond bounded actor capacity unsupported');
    const s = c.session.combat;
    if (!Number.isSafeInteger(s.serial) || s.serial < 0 || s.serial >= Number.MAX_SAFE_INTEGER)
      throw new Error('Invalid actor serial context');
    const at = c.randomIndex ?? 0,
      r = c.randomValues?.[at];
    if (!Number.isFinite(r) || r < 0 || r >= 1) throw new Error('Deterministic RNG context required');
    c.randomIndex = at + 1;
    actors.push({
      index,
      instanceId: `${id}:${++s.serial}`,
      monsterId: type,
      x,
      y,
      direction: Math.floor(r * 4),
      hp: def.hp,
      target: false,
      moveTimer: 0,
      attackTimer: 0,
    });
    return 1;
  });
  add('AttackMonster', ([p, monsterIndex, damage], c) => {
    if (p < 1 || p > 80 || monsterIndex < 0 || monsterIndex > 9 || damage < 0 || damage > 255) return 0;
    authority(c, p);
    playingOwner(c);
    const actors = liveActors(c, c.mapId);
    if (monsterIndex >= actors.length) return 0;
    const def = monsterDefs.get(actors[monsterIndex].monsterId);
    if (!def) return 0;
    let dmg = damage - def.armor;
    if (dmg < 0) dmg = 0;
    if (dmg > 255) dmg = 255;
    actors[monsterIndex].hp = Math.max(1, actors[monsterIndex].hp - dmg);
    actors[monsterIndex].target = p;
    const hookName = 'ATTACKMONSTER' + actors[monsterIndex].monsterId;
    const hook = bindings.get(hookName);
    if (hook) hook(c);
    return 0;
  });
  add('GetMonsterBase', ([id, x, y]) => {
    const a = areaOf(id, x, y);
    return a ? monsterIndex(a, 0) : 0;
  });
  add('MagicAttackMonster', ([attacker, attackee, damage], c) => {
    if (attacker < 0 || attacker > 9 || attackee < 0 || attackee > 9 || damage < 0 || damage > 255)
      throw new Error('Magic attack context');
    const actors = liveActors(c, c.mapId);
    if (attacker >= actors.length || attackee >= actors.length) throw new Error('Magic attack context');
    const def = monsterDefs.get(actors[attackee].monsterId);
    if (!def) return 0;
    let dmg = damage - (def.magicDefense ?? 0);
    if (dmg < 0) dmg = 0;
    if (dmg > 255) dmg = 255;
    actors[attackee].hp = Math.max(1, actors[attackee].hp - dmg);
    actors[attackee].target = c.playerId;
    return 0;
  });
  add('MonsterMagicAttackPlayer', ([map, monster, player, damage], c) => {
    if (
      map < 1 ||
      map > 3000 ||
      monster < 0 ||
      monster > 9 ||
      player < 1 ||
      player > 80 ||
      damage < 0 ||
      damage > 255
    )
      throw new Error('Monster magic attack context');
    if (c.mapId !== map) throw new Error('Monster magic attack context');
    const actors = liveActors(c, c.mapId);
    if (monster >= actors.length) throw new Error('Monster magic attack context');
    let dmg = damage;
    if (dmg < 0) dmg = 0;
    if (dmg > 255) dmg = 255;
    c.session.state.hp = Math.max(0, c.session.state.hp - dmg);
    return 0;
  });
  add('CreateMonsterEffect', ([map, player, monster, sprite, speed, totalFrames, endSound], c, vm) => {
    if (map < 1 || map > 3000 || player < 1 || player > 80 || monster < 0 || monster > 9)
      throw new Error('Monster effect context');
    const actors = liveActors(c, c.mapId);
    if (monster >= actors.length) throw new Error('Monster effect context');
    if (
      !Number.isInteger(sprite) ||
      !Number.isInteger(speed) ||
      !Number.isInteger(totalFrames) ||
      !Number.isInteger(endSound)
    )
      return 0;
    vm.floatTexts.push({
      mapId: c.mapId,
      x: actors[monster].x,
      y: actors[monster].y,
      text: '',
      color: sprite,
      type: 'monster-effect',
      target: monster,
    });
    return 0;
  });
  add('MonsterAttackPlayer', ([map, monster, player, damage], c) => {
    if (
      map < 1 ||
      map > 3000 ||
      monster < 0 ||
      monster > 9 ||
      player < 1 ||
      player > 80 ||
      damage < 0 ||
      damage > 255
    )
      throw new Error('Monster attack context');
    if (c.mapId !== map) throw new Error('Monster attack context');
    const actors = liveActors(c, c.mapId);
    if (monster >= actors.length) throw new Error('Monster attack context');
    let dmg = damage;
    if (dmg < 0) dmg = 0;
    if (dmg > 255) dmg = 255;
    c.session.state.hp = Math.max(0, c.session.state.hp - dmg);
    return 0;
  });
}

// Objects, prefixes and suffixes, bags and banks.
function registerItemNatives({
  add,
  affixes,
  areaOf,
  authority,
  bag,
  bank,
  characterEngine,
  equippedAt,
  objects,
  say,
}) {
  // modScript.bas:1039-1045 / slot100 -> modServer.bas:239-262.
  add('GetObjectData', ([id, col]) => {
    if (col < 0 || col > 3) return 0;
    const object = objects.get(id),
      value = object?.data?.[col];
    if (!object || !Number.isInteger(value) || value < 0 || value > 255)
      throw new Error('Invalid object data capability context');
    return value;
  });
  // modScript.bas:1441-1445 / slot135. Complete exported table, blank unconfigured slots.
  add('GetPrefixName', ([id]) => {
    if (!affixes?.tables?.prefix || id < 1 || id > 255)
      throw new Error('Missing/invalid prefix catalog context');
    const row = affixes.tables.prefix.get(id);
    if (!row) return '';
    if (typeof row.Name !== 'string') throw new Error('Invalid prefix name context');
    return row.Name;
  });
  // modScript.bas:1427-1439 / slot134, equipment indices1..5.
  add('GetEquippedItemPrefix', ([p, slot], c) => {
    authority(c, p);
    const item = equippedAt(c, slot);
    if (!item) return 0;
    const value = item.prefix ?? 0;
    if (!Number.isInteger(value) || value < 0 || value > 255)
      throw new Error('Invalid equipped prefix context');
    return value;
  });
  // modScript.bas:1384-1396 / slot131: bag-only, no stat recalculation.
  add('SetItemPrefix', ([p, slot, prefix], c) => {
    authority(c, p);
    const item = bag(c).find(i => i.slot === slot && !i.equipped);
    if (!item) return 0;
    const object = objects.get(item.objectId);
    if (![1, 2, 3, 4, 7, 8, 10].includes(object.type)) return 0;
    if (prefix < 0 || prefix > 255) throw new Error('Item prefix Byte overflow');
    if (prefix !== 0 && (!affixes || !affixes.valid({...item, prefix}, object)))
      throw new Error('Unsupported prefix modifier context');
    item.prefix = prefix;
    return 0;
  });
  // modScript.bas:1412-1425 / slot133; real CalculateStats after assignment.
  add('SetEquippedItemPrefix', ([p, slot, prefix], c) => {
    authority(c, p);
    const item = equippedAt(c, slot);
    if (!item) return 0;
    if (prefix < 0 || prefix > 255) throw new Error('Equipped prefix Byte overflow');
    const engine = characterEngine(c),
      object = objects.get(item.objectId);
    if (!affixes || !affixes.valid({...item, prefix}, object))
      throw new Error('Unsupported equipped prefix modifier context');
    item.prefix = prefix;
    engine.apply(c.session);
    return 0;
  });
  // modScript.bas:1277-1290 / slot129; real modifiers and recalculation.
  add('SetEquippedItemSuffix', ([p, slot, suffix], c) => {
    authority(c, p);
    const item = equippedAt(c, slot);
    if (!item) return 0;
    if (suffix < 0 || suffix > 255) throw new Error('Equipped suffix Byte overflow');
    const engine = characterEngine(c),
      object = objects.get(item.objectId);
    if (!affixes || !affixes.valid({...item, suffix}, object))
      throw new Error('Unsupported equipped suffix modifier context');
    item.suffix = suffix;
    engine.apply(c.session);
    return 0;
  });
  // include130 -> modScript.bas:1292-1304, original equipped slots1..5.
  add('GetEquippedItemSuffix', ([p, slot], c) => {
    authority(c, p);
    const item = equippedAt(c, slot);
    if (!item) return 0;
    const value = item.suffix === undefined ? 0 : item.suffix;
    if (!Number.isInteger(value) || value < 0 || value > 255)
      throw new Error('Invalid equipped suffix context');
    return value;
  });
  // include136 -> modScript.bas:1447-1451. Complete exported table includes implicit empty slots.
  add('GetSuffixName', ([id]) => {
    if (!affixes?.tables?.suffix || id < 1 || id > 255)
      throw new Error('Missing/invalid suffix catalog context');
    const row = affixes.tables.suffix.get(id);
    if (!row) return '';
    if (typeof row.Name !== 'string') throw new Error('Invalid suffix name context');
    return row.Name;
  });
  // modScript.bas:1398-1410 slot132, Inv not EquippedObject.
  add('GetItemPrefix', ([p, slot], c) => {
    authority(c, p);
    const item = bag(c).find(i => i.slot === slot && !i.equipped);
    if (!item || ![1, 2, 3, 4, 7, 8, 10].includes(objects.get(item.objectId).type)) return 0;
    const value = item.prefix === undefined ? 0 : item.prefix;
    if (!Number.isInteger(value) || value < 0 || value > 255) throw new Error('Invalid bag prefix context');
    return value;
  });
  // modScript.bas:1263-1275 slot128.
  add('GetItemSuffix', ([p, slot], c) => {
    authority(c, p);
    const item = bag(c).find(i => i.slot === slot && !i.equipped);
    if (!item || ![1, 2, 3, 4, 7, 8, 10].includes(objects.get(item.objectId).type)) return 0;
    const value = item.suffix === undefined ? 0 : item.suffix;
    if (!Number.isInteger(value) || value < 0 || value > 255) throw new Error('Invalid bag suffix context');
    return value;
  });
  // modScript.bas:1081-1085 slot107. Port duplicated fields must remain consistent.
  add('SetInvObjectVal', ([p, slot, value], c) => {
    authority(c, p);
    const item = bag(c).find(i => i.slot === slot && !i.equipped);
    if (!item) return 0;
    const type = objects.get(item.objectId).type,
      items = bag(c);
    // A money/ammo stack cannot hold 0 or less here: it is used up. Other values below 0 are ignored.
    if ([6, 11].includes(type)) {
      if (value <= 0) {
        items.splice(items.indexOf(item), 1);
        return 0;
      }
      item.quantity = value;
    } else if (value < 0) return 0;
    else if ([1, 2, 3, 4, 8].includes(type)) item.durability = value;
    item.value = value;
    return 0;
  });
  // modScript.bas:928-936 slot91. Native trusted script mutation, not a client banking route.
  add('SetPlayerBank', ([p, value], c) => {
    // The original stores any Long; a saved balance can't be below 0, so a negative one is 0.
    authority(c, p);
    if (!bank) throw new Error('Missing bank capability context');
    value = Math.max(0, value);
    if (!c.session) throw new Error('Missing bank session context');
    const state = c.session.bank === undefined ? bank.createState() : c.session.bank;
    if (!bank.validate(state)) throw new Error('Invalid bank state context');
    state.balance = value;
    c.session.bank = state;
    return 0;
  });
  // include48 -> modScript.bas:387-434. Original FUNCTION never assigns GiveObj: return0 even on grant.
  add('GiveObj', ([p, id, amount], c) => {
    authority(c, p);
    const items = bag(c);
    if (!objects.get(id)) return 0; // modScript.bas:389: an object outside 1-MaxObjects gives nothing
    if (!bank || c.session.inventory.capacity !== 20 || !bank.validItems(items, 20))
      throw new Error('Invalid GiveObj inventory capability context');
    giveObject(items, id, objects.get(id), amount);
    return 0;
  });
  add('GetObjectBase', ([id, x, y]) => {
    const a = areaOf(id, x, y);
    return a ? objectIndex(a, 0) : 0;
  });
  // modScript.bas DisplayObjDur: tells the player how worn the equipment in a bag slot is.
  add('DisplayObjDur', ([p, invSlot], c, vm) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    const item = invSlot >= 1 && invSlot <= 20 ? bag(c).find(i => i.slot === invSlot && !i.equipped) : null,
      object = item && objects.get(item.objectId);
    if (!object || ![1, 2, 3, 4, 8].includes(object.type)) {
      say(vm, c.playerId, 'This is an invalid object or no object.', 2);
      return 0;
    }
    // Percent = Value / (Data(0) * 10), Int(Percent * 100), at most 100 (a Data(0) of 0 reads as whole).
    const full = object.data[0] * 10,
      percent = full > 0 ? Math.min(100, Math.floor((item.value / full) * 100)) : 100;
    if (percent <= 5) say(vm, c.playerId, `Your ${object.name} is about to break!`, 2);
    else say(vm, c.playerId, `Your ${object.name} is at ${percent}% durability.`, 14);
    return 0;
  });
}

// Players' stats: HP, mana, energy, attributes, skill and magic levels, experience.
function registerPlayerStatNatives({add, authority, characterEngine, grantExp, magicName}) {
  // include slot160 -> native modServer.bas:2397-2875. The script hook at2840 is COMMENTED OUT.
  add('CalculateStats', ([p], c) => {
    authority(c, p);
    characterEngine(c).apply(c.session);
    return 0;
  });
  // modScript.bas:1099-1103 / slot126 -> audited modCombat.bas PlayerDamage.
  add('GetPlayerDamage', ([p], c) => {
    authority(c, p);
    const engine = characterEngine(c);
    if (c.session.state.hp < 1) throw new Error('Dead player damage context unavailable');
    return engine.playerDamage(c.session);
  });
  // modScript.bas:1453-1487 slots137/138/139 set the maximum; the current value is brought down to
  // it (the original left it above, which a save here can't hold: HP above max HP is refused).
  add('SetPlayerMaxHP', ([p, value], c) => {
    authority(c, p);
    const state = c.session?.state;
    if (!state || !Number.isInteger(state.maxHp) || state.maxHp < 1 || state.maxHp > 255)
      throw new Error('Invalid maximum vital context');
    state.maxHp = Math.min(255, Math.max(1, value));
    state.hp = Math.min(state.hp, state.maxHp);
    return 0;
  });
  // modScript.bas:1453-1487 slots137/138/139: maximum only, not current vital.
  add('SetPlayerMaxEnergy', ([p, value], c) => {
    authority(c, p);
    const state = c.session?.state;
    if (!state || !Number.isInteger(state.maxEnergy) || state.maxEnergy < 1 || state.maxEnergy > 255)
      throw new Error('Invalid maximum vital context');
    state.maxEnergy = Math.min(255, Math.max(1, value));
    state.energy = Math.min(state.energy, state.maxEnergy);
    return 0;
  });
  // modScript.bas:1453-1487 slots137/138/139: maximum only, not current vital.
  add('SetPlayerMaxMana', ([p, value], c) => {
    authority(c, p);
    const state = c.session?.state;
    if (!state || !Number.isInteger(state.maxMana) || state.maxMana < 1 || state.maxMana > 255)
      throw new Error('Invalid maximum vital context');
    state.maxMana = Math.min(255, Math.max(1, value));
    state.mana = Math.min(state.mana, state.maxMana);
    return 0;
  });
  add('GivePlayerExp', grantExp(false));
  add('GivePlayerEliteExp', grantExp(true));
  add('GetPlayerHP', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return c.session?.state?.hp ?? 0;
  });
  add('GetPlayerMaxHP', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return c.session?.state?.maxHp ?? 20;
  });
  add('SetPlayerHP', ([p, value], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    if (!c.session?.state || !Number.isInteger(c.session.state.hp)) throw new Error('Missing vital context');
    c.session.state.hp = Math.min(255, Math.max(1, value));
    return 0;
  });
  add('SetPlayerMana', ([p, value], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    if (!c.session?.state || !Number.isInteger(c.session.state.mana))
      throw new Error('Missing vital context');
    c.session.state.mana = Math.min(255, Math.max(0, value));
    return 0;
  });
  add('GetPlayerMana', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return c.session?.state?.mana ?? 0;
  });
  add('GetPlayerEnergy', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return c.session?.state?.energy ?? 0;
  });
  add('SetPlayerEnergy', ([p, value], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    if (!c.session?.state || !Number.isInteger(c.session.state.energy))
      throw new Error('Missing vital context');
    c.session.state.energy = Math.min(255, Math.max(0, value));
    return 0;
  });
  add('GetPlayerMaxEnergy', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return c.session?.state?.maxEnergy ?? 10;
  });
  add('GetPlayerMaxMana', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return c.session?.state?.maxMana ?? 10;
  });
  add('GetPlayerEndurance', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return c.session?.state?.endurance ?? 0;
  });
  add('GetPlayerConcentration', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return c.session?.state?.concentration ?? 0;
  });
  add('GetPlayerWisdom', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return c.session?.state?.wisdom ?? 0;
  });
  add('GetPlayerConstitution', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return c.session?.state?.constitution ?? 0;
  });
  // modScript.bas SetPlayerAgility: the original's body is empty (and the two share swapped
  // table slots 154/155): it changes nothing.
  add('SetPlayerAgility', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return 0;
  });
  // modScript.bas SetPlayerConcentration: the original's body is empty; it changes nothing.
  add('SetPlayerConcentration', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return 0;
  });
  // modScript.bas SetPlayerConstitution: the original's body is empty; it changes nothing.
  add('SetPlayerConstitution', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return 0;
  });
  // modScript.bas SetPlayerEndurance: the original's body is empty; it changes nothing.
  add('SetPlayerEndurance', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return 0;
  });
  // modScript.bas SetPlayerIntelligence: the original's body is empty (and the two share swapped
  // table slots 154/155): it changes nothing.
  add('SetPlayerIntelligence', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return 0;
  });
  add('SetPlayerSkillLevel', ([p, skill, level], c, vm) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    // modScript.bas SetPlayerSkillLevel: level 0-255, experience reset, level-up line.
    const notice = setSkillLevel(c.session, skill, level);
    if (notice) vm.messages.push({player: c.playerId, ...notice});
    return 0;
  });
  // modScript.bas SetPlayerStrength: the original's body is empty; it changes nothing.
  add('SetPlayerStrength', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return 0;
  });
  // modScript.bas GetPlayerMagicLevel: spells 1-255.
  add('GetPlayerMagicLevel', ([p, magic], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return readMagic(c.session, magic)?.level ?? 0;
  });
  add('GetPlayerSkillLevel', ([p, skill], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return readSkill(c.session, skill)?.level ?? 0;
  });
  // modScript.bas GivePlayerMagicExp: experience toward the next magic level.
  add('GivePlayerMagicExp', ([p, magic, exp], c, vm) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    const notice = giveMagicExp(c.session, magic, exp, magicName(magic));
    if (notice) vm.messages.push({player: c.playerId, ...notice});
    return 0;
  });
  // modScript.bas GivePlayerSkillExp: below level 255, add experience; reaching
  // Int(5*Level^1.3) raises the level and resets experience.
  add('GivePlayerSkillExp', ([p, skill, exp], c, vm) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    const notice = giveSkillExp(c.session, skill, exp);
    if (notice) vm.messages.push({player: c.playerId, ...notice});
    return 0;
  });
  // modScript.bas SetPlayerMagicLevel: level 0-255, experience reset.
  add('SetPlayerMagicLevel', ([p, magic, level], c, vm) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    const notice = setMagicLevel(c.session, magic, level, magicName(magic));
    if (notice) vm.messages.push({player: c.playerId, ...notice});
    return 0;
  });
  // modScript.bas SetPlayerStamina: the original's body is empty; it changes nothing.
  add('SetPlayerStamina', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return 0;
  });
  // modScript.bas SetPlayerWisdom: the original's body is empty; it changes nothing.
  add('SetPlayerWisdom', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return 0;
  });
}

// Strings and numbers: StrFormat, Sqr, Val.
function registerTextNatives({add, ansiText}) {
  // include3 -> modScript.bas:631-647: '*' replacement, not printf/Format.
  add('StrFormat', ([format, replacement]) => {
    ansiText(format);
    ansiText(replacement);
    const stars = format.split('*').length - 1,
      length = format.length - stars + stars * replacement.length;
    if (length > 65536) throw new Error('StrFormat output budget exceeded');
    return format.split('*').join(replacement);
  });
  // include59 -> modScript.bas:319-321 GetSqr; nonnegative LONG roots have no exact .5 ties.
  add('Sqr', ([value]) => {
    if (value < 0) throw new Error('Sqr domain error');
    return Math.round(Math.sqrt(value));
  });
  // include94 -> modScript.bas:1014-1018 StrVal = Int(Val(...)) under On Error Resume Next,
  // so it never fails a script. VB Val: blanks are ignored; &H/&O read hex/octal (up to
  // 16 bits an Integer, so &HFFFF = -1, unless suffixed &); E or D exponents; a type
  // suffix (% & ! # @) ends the number; an overflow gives 0.
  add('Val', ([text]) => {
    ansiText(text);
    const s = text.replace(/[ \t\r\n]/g, '');
    let value;
    const radix = /^&([hHoO])/.exec(s);
    if (radix) {
      const hex = radix[1].toLowerCase() === 'h',
        digits = s.slice(2).match(hex ? /^[0-9a-fA-F]*/ : /^[0-7]*/)[0];
      if (!digits) return 0;
      const n = parseInt(digits, hex ? 16 : 8),
        long = s.charAt(2 + digits.length) === '&';
      if (!long && n <= 0xffff) value = n > 0x7fff ? n - 0x10000 : n;
      else if (n <= 0xffffffff) value = n > 0x7fffffff ? n - 0x100000000 : n;
      else return 0;
    } else {
      const match = s.match(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eEdD][+-]?\d+)?/);
      if (!match) return 0;
      value = Number(match[0].replace(/[dD]/, 'e'));
    }
    value = Math.floor(value);
    return !Number.isFinite(value) || value < -2147483648 || value > 2147483647 ? 0 : value === 0 ? 0 : value;
  });
}

// Players: who and where they are, name, sprite, class, status, guild, flags, the roster.
function registerPlayerIdentityNatives({
  add,
  authority,
  baseSprite,
  bindings,
  characterEngine,
  characters,
  flagTable,
  guildSprite,
  guilds,
  playingOwner,
  writeFlag,
}) {
  // modScript.bas:202-204 -> modServer.bas:6, capacity not online count.
  add('GetMaxUsers', () => 80);
  // modScript.bas:478-482, slot61. One authenticated owner per isolated port world.
  add('IsPlaying', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    playingOwner(c);
    return p === c.playerId ? -1 : 0;
  });
  // modScript.bas:787-791, slot77, world per isolated session, not process globals.
  add('GetPlayerFlag', ([p, index], c) => {
    authority(c, p);
    if (index < 0 || index > 1000) return 0;
    return flagTable(c, 'flags', 1000)?.[index] ?? 0;
  });
  // modScript.bas:792-800 slot80: negative VALUE clears rather than wraps.
  add('SetPlayerFlag', ([p, index, value], c) => {
    authority(c, p);
    if (index >= 0 && index <= 1000) writeFlag(c, 'flags', 1000, index, Math.max(0, value));
    return 0;
  });
  // modScript.bas:351-357 -> NewString(Player(Index).Name); empty for absent/out-of-range players.
  add('GetPlayerName', ([p], c) => {
    if (p < 1 || p > 80 || p !== c.playerId) return '';
    const n = c.session?.name;
    return typeof n === 'string' ? n : '';
  });
  // modScript.bas:366-372 -> NewString(Player(Index).User); empty for absent/out-of-range players.
  add('GetPlayerUser', ([p], c) => {
    if (p < 1 || p > 80 || p !== c.playerId) return '';
    const u = c.session?.user;
    return typeof u === 'string' ? u : '';
  });
  // modScript.bas:722-726 -> Player(Index).Guild (Byte index, 0 = none); 0 for absent/out-of-range.
  add('GetPlayerGuild', ([p], c) => {
    if (p < 1 || p > 80 || p !== c.playerId) return 0;
    const g = c.session?.guild;
    return Number.isInteger(g) && g >= 0 && g <= 255 ? g : 0;
  });
  // modScript.bas SetPlayerSprite. The saved sprite stays the class look (see
  // appearance.mjs); a costume, team colour or uniform set by a script is shown
  // through spriteOverride, and 0 goes back to the guild uniform or class look.
  add('SetPlayerSprite', ([p, sprite], c) => {
    if (p < 1 || p > 80 || sprite < 0 || sprite > 643) return 0;
    authority(c, p);
    const s = c.session;
    if (sprite === 0) {
      delete s.spriteOverride;
      if (Number.isInteger(s.character?.classId) && [0, 1].includes(s.gender)) s.sprite = baseSprite(c);
      return 0;
    }
    // A member set to their own guild's uniform simply wears it: no override, so a later
    // change of uniform, or leaving the guild, shows at once (the Sprite script does this).
    const g = s.guild > 0 ? guilds?.get(s.guild) : null,
      name = String(s.name ?? '').toUpperCase();
    const member =
      !!g && !!name && Object.values(g.members ?? {}).some(m => String(m?.name ?? '').toUpperCase() === name);
    if (member && sprite === g.sprite) delete s.spriteOverride;
    else s.spriteOverride = sprite;
    return 0;
  });
  // include76 -> modScript.bas:948-974; rank/roster are not changed here.
  add('SetPlayerGuild', ([p, id], c) => {
    if (p < 1 || p > 80 || id < 0 || id > 255) return 0;
    authority(c, p);
    const s = c.session,
      old = s?.guild ?? 0;
    if (!Number.isInteger(old) || old < 0 || old > 255) throw new Error('Invalid guild membership context');
    if (old === id) return 0;
    // Joining shows the guild's uniform (if any); leaving takes it off again.
    if (id > 0) {
      const sprite = guildSprite(id);
      s.guild = id;
      if (sprite > 0) s.spriteOverride = sprite;
    } else {
      const sprite = old > 0 ? guildSprite(old) : 0;
      if (sprite > 0 && s.spriteOverride === sprite) delete s.spriteOverride;
      s.guild = 0;
    }
    return 0;
  });
  // include5 -> modScript.bas:675-679. Never infer privilege from client values.
  add('GetPlayerAccess', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    const access = c.session?.access;
    if (!Number.isInteger(access) || access < 0 || access > 255)
      throw new Error('Missing/invalid access privilege context');
    return access;
  });
  // include99 -> modScript.bas:938-947. Status is not a stat or sprite.
  add('SetPlayerStatus', ([p, status], c) => {
    if (p < 1 || p > 80 || status < 0 || status > 100) return 0;
    authority(c, p);
    playingOwner(c);
    c.session.status = status;
    return 0;
  });
  // include120 -> modScript.bas:1188-1192 / modArrays GuildRank As Byte.
  add('GetPlayerGuildRank', ([p], c) => {
    // A player never in a guild has no rank stored: the Byte reads 0.
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    const rank = c.session?.guildRank ?? 0;
    if (!Number.isInteger(rank) || rank < 0 || rank > 255)
      throw new Error('Missing/invalid guild rank context');
    return rank;
  });
  // include25 -> modScript.bas:802-806; Status As Integer, not Byte.
  add('GetPlayerStatus', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    const status = c.session?.status;
    if (!Number.isInteger(status) || status < -32768 || status > 32767)
      throw new Error('Missing/invalid status context');
    return status;
  });
  // include167 -> modScript.bas:1642-1655: class, CalculateStats, sprite reset.
  add('SetPlayerClass', ([p, classId], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    playingOwner(c);
    if (!characters || !Array.isArray(characters.config?.classes))
      throw new Error('Missing class configuration capability context');
    if (classId < 1 || classId > characters.config.classes.length) return 0;
    if (!characters.classes.has(classId)) throw new Error('Unrepresented source class context');
    const engine = characterEngine(c),
      s = c.session;
    s.character.classId = classId;
    if (!engine.combatEquipmentSupported(s)) throw new Error('Unsupported class-change equipment context');
    engine.apply(s);
    bindings.get('SETPLAYERSPRITE')([p, 0], c);
    return 0;
  });
  // include9 -> modScript.bas:782-786, Player.Sprite As Integer (modArrays123).
  // The sprite others see: a script/staff override, else the guild uniform, else the class look.
  add('GetPlayerSprite', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    const s = c.session,
      uniform = s?.guild > 0 ? guildSprite(s.guild) : 0,
      sprite = s?.spriteOverride || uniform || s?.sprite;
    if (!Number.isInteger(sprite) || sprite < -32768 || sprite > 32767)
      throw new Error('Missing/invalid sprite context');
    return sprite;
  });
  add('GetPlayerGender', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    const g = c.session?.gender;
    if (!Number.isInteger(g) || g < 0 || g > 255) throw new Error('Missing/invalid gender context');
    return g;
  });
  add('SetPlayerName', ([p, name], c) => {
    if (p < 1 || p > 80) {
      authority(c, p);
      return 0;
    }
    if (typeof name !== 'string') return 0;
    authority(c, p);
    c.session.name = name;
    return 0;
  });
  add('GetPlayerDirection', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    const d = c.session?.state?.direction;
    if (d === undefined) throw new Error('Invalid position context');
    if (!Number.isInteger(d) || d < 0 || d > 3) throw new Error('Missing/invalid direction context');
    return d;
  });
  add('GetPlayerX', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    const x = c.session?.state?.x;
    if (x === undefined) throw new Error('Invalid position context');
    return x;
  });
  add('GetPlayerY', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    const y = c.session?.state?.y;
    if (y === undefined) throw new Error('Invalid position context');
    return y;
  });
  add('GetGuildBank', ([guild], c) => {
    if (guild < 1 || guild > 100) throw new Error('Guild context');
    return 0;
  });
  add('SetGuildBank', ([p, bank], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    if (bank < 0 || bank > 2147483647) return 0;
    return 0;
  });
  add('GetPlayerDesc', ([p], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    return c.session?.name ?? '';
  });
}

// Players: warps, attacks and projectiles, effects, death.
function registerPlayerActionNatives({
  add,
  authority,
  inRect,
  liveActors,
  playingOwner,
  readMap,
  rosterOf,
  validXY,
}) {
  // modScript.bas:989-1011 -> Partmap/JoinMap/MapWarp. Models the essential state transition
  // (Map/X/Y) + per-map transient reset on cross-map; the network broadcast (MapWarp/SendToMap) and
  // the JOINMAP/PARTMAP script hooks are out of scope (single-player, no recursion).
  add('PlayerWarp', ([p, map, x, y], c) => {
    if (p < 1 || p > 80 || map < 1 || map > 3000 || !Number.isInteger(x) || !Number.isInteger(y)) return 0;
    if (p !== c.playerId) return 0;
    playingOwner(c);
    readMap(map); // an unloaded map fails closed
    if (!validXY(x, y, map)) return 0;
    const s = c.session.state;
    if (s.mapId !== map) {
      s.mapId = map;
      s.x = x;
      s.y = y;
      const se = c.session;
      delete se.combat;
      delete se.projectile;
      delete se.effect;
      delete se.groundLoot;
      delete se.ordinaryDoors;
      delete se.keyDoors;
    } else {
      s.x = x;
      s.y = y;
    }
    return 0;
  });
  add(
    'GetAreaPlayerCount',
    ([id, x1, y1, x2, y2], c) => rosterOf(c).filter(([, s]) => inRect(s, id, x1, y1, x2, y2)).length,
  );
  add('CreateCharacterEffect', ([mapId, p, sprite, speed, totalFrames, loopCount, endSound], c, vm) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    playingOwner(c);
    if (mapId !== c.mapId) throw new Error('Invalid/missing map capability context');
    if (
      !Number.isInteger(sprite) ||
      !Number.isInteger(speed) ||
      !Number.isInteger(totalFrames) ||
      !Number.isInteger(loopCount) ||
      !Number.isInteger(endSound)
    )
      return 0;
    vm.floatTexts.push({
      mapId: c.mapId,
      x: c.session.state.x,
      y: c.session.state.y,
      text: '',
      color: sprite,
      type: 'character',
      effect: totalFrames,
    });
    return 0;
  });
  add('AttackPlayer', ([attacker, attackee, damage], c) => {
    if (attacker < 0 || attacker > 9 || attackee < 1 || attackee > 80 || damage < 0 || damage > 255)
      throw new Error('Attack context');
    const actors = liveActors(c, c.mapId);
    if (attacker >= actors.length) throw new Error('Attack context');
    let dmg = damage;
    if (dmg < 0) dmg = 0;
    if (dmg > 255) dmg = 255;
    c.session.state.hp = Math.max(0, c.session.state.hp - dmg);
    actors[attacker].target = attackee;
    return 0;
  });
  // Projectile requests are launched by the live host after the script commits
  // (DirectXClient CreateProjectile; damage resolves server-side on impact).
  add('CreatePlayerMagicProjectile', ([index, direction, projectileType, damage], c) => {
    if (
      index < 1 ||
      index > 80 ||
      direction < 0 ||
      direction > 3 ||
      projectileType < 1 ||
      projectileType > 255 ||
      damage < 0 ||
      damage > 255
    )
      throw new Error('Projectile context');
    (c.projectileRequests ??= []).push({player: index, direction, type: projectileType, damage, magic: true});
    return 0;
  });
  // modScript.bas SetPlayerIsDead: nonzero = dead for 15 seconds (DeadTick), then
  // the normal respawn; zero = alive again where they stand, no respawn warp,
  // with the HP they had before the killing blow (at least 1).
  add('SetPlayerIsDead', ([p, isDead], c) => {
    if (p < 1 || p > 80) return 0;
    authority(c, p);
    const s = c.session;
    if (isDead !== 0) {
      s.death = {respawnAt: (c.now ?? Date.now()) + 15000, sourceHp: s.death?.sourceHp ?? s.state.hp};
      s.state.hp = 0;
    } else if (s.death) {
      s.state.hp = Math.min(s.state.maxHp, Math.max(1, s.death.sourceHp));
      delete s.death;
    }
    return 0;
  });
  // modScript.bas CreatePlayerProjectile: a player number or direction out of range does nothing;
  // damage is clamped to 0-255; the projectile type is sent as a byte (Chr$ fails past 255).
  add('CreatePlayerProjectile', ([index, direction, projectileType, damage], c) => {
    if (index < 1 || index > 80 || direction < 0 || direction > 3) return 0;
    if (projectileType < 0 || projectileType > 255) throw new Error('Projectile type outside a byte');
    (c.projectileRequests ??= []).push({
      player: index,
      direction,
      type: projectileType,
      damage: Math.max(0, Math.min(255, damage)),
      magic: false,
    });
    return 0;
  });
}
