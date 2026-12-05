// Quest rewards and item sources (worked out from the content and cached), and the inspector's
// content edits: originals, validation, saving and applying an edit to the running game.
import path from 'node:path';
import {Bounties} from '../game/players/bounties.mjs';
import {KINDS, blankWorldMap, validateWorldMap, sameShape} from '../game/editor/content.mjs';
import {ROOT} from './common.mjs';
import {objectsIn, questRewards} from '../game/quests/rewards.mjs';
import {readFileSync} from 'node:fs';
import {tileAt, inBounds, packMap, expandMap} from '../game/world/map.mjs';
import {validateQuest} from '../game/quests/quests.mjs';

// Called once by createServer (server.mjs).
export function setupContent(ctx) {
  const self = {ctx};
  const {
    bankEngine,
    catalog,
    characterConfig,
    charactersEngine,
    combatEngine,
    contentEdits,
    contentKey,
    contentList,
    contentStore,
    extendedCatalog,
    groundItems,
    guideCache,
    guideChanged,
    guideKey,
    guildService,
    halls,
    index,
    inventoryEngine,
    keys,
    mapHash,
    mapTexts,
    mapVersions,
    maps,
    monsterCatalog,
    npcCatalog,
    perf,
    presentHooks,
    questRoutes,
    quests,
    repairs,
    scriptRuntime,
    shops,
    spells,
  } = ctx;
  self.bounties = new Bounties({monsters: monsterCatalog.monsters, wild: wildMonsters(self)});
  // When each kind of monster was last defeated by anyone (the monster book; in memory).
  self.lastKilled = new Map();
  self.originals = new Map();
  return {
    applyContent: (kind, id, record) => applyContent(self, kind, id, record),
    bounties: self.bounties,
    inspectorContent: staff => inspectorContent(self, staff),
    itemSources: id => itemSources(self, id),
    lastKilled: self.lastKilled,
    originalRecord: (kind, id) => originalRecord(self, kind, id),
    rewardsFor: () => rewardsFor(self),
    saveContent: (kind, id, data) => saveContent(self, kind, id, data),
    scriptSource: name => scriptSource(self, name),
  };
}

// ctx.rewardCache: each quest's rewards (rewardsFor below); cleared when content changes.
// Where each object comes from (the item tooltips' "Where to find"): lying on a map (Object
// tiles), dropped by monsters, sold or traded by NPCs, handed out by a map's scripts, caught
// fishing or mined. Built on first use (ctx.itemSourceCache); edits to content or scripts clear it.
// Bounties (game/players/bounties.mjs): from the monsters with a natural spawn somewhere.
function wildMonsters(self) {
  const {maps} = self.ctx;

  const w = new Set();
  for (const [, m] of maps)
    for (const a of m.spawns ?? []) for (const sl of a.monsters ?? []) if (sl.monster > 0) w.add(sl.monster);
  return w;
}

// A monster's usual return after a kill, in seconds: its quickest natural spawn slot tries every
// half second with a 1-in-rate chance while someone is in its area (MapTimer), so about
// rate/2 seconds. null: only scripts and events bring it.
function itemSources(self, id) {
  const {bankEngine, inventoryEngine, maps, monsterCatalog, npcCatalog, scriptRuntime} = self.ctx;

  if (!self.ctx.itemSourceCache) {
    const idx = new Map(),
      add = (o, kind, text) => {
        if (!o) return;
        const l = idx.get(o) ?? idx.set(o, []).get(o);
        if (!l.some(x => x.text === text)) l.push({kind, text});
      };
    for (const [mid, m] of maps) {
      const counts = new Map();
      for (const t of m.tiles ?? [])
        if (t && (t.att === 7 || t.att2 === 7)) {
          const o = t.attData[0] + t.attData[1] * 256;
          counts.set(o, (counts.get(o) ?? 0) + 1);
        }
      for (const [o, n] of counts)
        add(o, 'floor', `lies in ${m.name || `map ${mid}`}${n > 1 ? ` (${n})` : ''}`);
    }
    for (const mon of monsterCatalog.monsters)
      for (const l of mon.loot ?? [])
        if (l.objectId > 0)
          add(l.objectId, 'drop', `dropped by ${/^[aeiou]/i.test(mon.name) ? 'an' : 'a'} ${mon.name}`);
    const npcMaps = new Map();
    for (const [mid, m] of maps)
      for (const n of m.npcs ?? []) if (!npcMaps.has(n.npc)) npcMaps.set(n.npc, m.name);
    for (const d of npcCatalog.npcs)
      for (const o of d.offers ?? [])
        if (o.giveObjectId > 0) {
          const pay = inventoryEngine.objects.get(o.takeObjectId);
          const gives = inventoryEngine.objects.get(o.giveObjectId);
          add(
            o.giveObjectId,
            'npc',
            `${o.giveObjectId === bankEngine.money ? 'paid by' : o.takeObjectId === bankEngine.money ? 'sold by' : 'traded by'} ${d.name}${npcMaps.get(d.id) ? ` (${npcMaps.get(d.id)})` : ''}${o.giveObjectId === bankEngine.money ? ' for items' : ''}`,
          );
        }
    for (const [name, row] of scriptRuntime.rows) {
      const src = row.source ?? '';
      const objs = objectsIn(src);
      if (!objs.length) continue;
      const m = /^(?:MAP|MAPCLICK)(\d+)_/i.exec(name),
        where = m ? maps.get(Number(m[1]))?.name : null;
      const text = /FISH/i.test(name)
        ? 'caught fishing (rarely)'
        : /MINE|ORE/i.test(name)
          ? 'found mining'
          : where
            ? `given in ${where}`
            : null;
      if (text) for (const [o] of objs) add(o, 'script', text);
    }
    self.ctx.itemSourceCache = idx;
  }
  return self.ctx.itemSourceCache.get(id) ?? [];
}

// The guide's worked-out way for a quest (once ready), or null.
function guideRaw(self, id) {
  const {guideCache, guideKey} = self.ctx;

  const e = guideCache.get(id);
  return e?.key === guideKey(id) ? (e.ready?.raw ?? null) : null;
}

function rewardsFor(self) {
  const {inventoryEngine, maps, questRoutes, quests, scriptRuntime} = self.ctx;

  const key = `${scriptRuntime.rows.size}:${self.ctx.questsVersion}:${quests.filter(q => guideRaw(self, q.id)).length}`;
  if (self.ctx.rewardCache?.key !== key) {
    // A script that sends the player into a quest's end map (a treasure room's door, a class's
    // reward room) is one of its endings too: what it gives counts.
    const endMaps = new Map();
    for (const q of quests) for (const g of questRoutes.goals.get(q.id) ?? []) endMaps.set(g.mapId, q.id);
    const sources = [...scriptRuntime.rows].map(([n, r]) => {
      const src = r.source ?? '';
      if (/CompleteQuest/i.test(src)) return [n, src];
      const own = Number(/^MAP(?:CLICK)?(\d+)_/i.exec(n)?.[1] ?? 0); // (a warp within the end map itself is no way in)
      const into = [...src.matchAll(/PlayerWarp\s*\(\s*\w+\s*,\s*(\d+)\s*,/gi)]
        .map(m => Number(m[1]))
        .filter(m => m !== own)
        .map(m => endMaps.get(m))
        .find(Boolean);
      return [
        n,
        into && /GivePlayer\w*Exp|GiveObj|SpawnObject/i.test(src)
          ? `CompleteQuest(Player, ${into})\n${src}`
          : src,
      ];
    });
    const value = questRewards(sources, id => inventoryEngine.objects.get(id));
    // Objects lying about (Object tiles) and handed out by other scripts:
    //  - in the treasure room: Object tiles within 4 tiles of the tile that ends the quest,
    //    or inside the zone that ends it;
    //  - along the way: Object tiles within 3 tiles of the guide's way (once worked out), the
    //    rest of a small end map, and objects other script tiles on the end maps hand out.
    const objectAt = t =>
      t && (t.att === 7 || t.att2 === 7)
        ? inventoryEngine.objects.get(t.attData[0] + t.attData[1] * 256)
        : null;
    const found = [];
    // Hub maps (on three or more quests' ways: the towns, the Armory): what lies there is no
    // one quest's.
    const hubs = new Map();
    for (const q of quests)
      for (const m of new Set((guideRaw(self, q.id)?.path ?? []).map(p => p[0])))
        hubs.set(m, (hubs.get(m) ?? 0) + 1);
    for (const q of quests) {
      const goals = questRoutes.goals.get(q.id) ?? [];
      if (!goals.length) continue;
      const treasure = new Map(),
        along = new Map(),
        seen = new Set(),
        spots = new Map(),
        add = (into, o, key) => {
          if (!o || seen.has(key)) return;
          seen.add(key);
          if (into === along) (spots.get(o.id) ?? spots.set(o.id, new Set()).get(o.id)).add(key);
          if (![...into.values()].includes(o.name)) into.set(o.id, o.name);
        };
      for (const g of goals) {
        const map = maps.get(g.mapId);
        if (!map) continue;
        if (g.kind === 'zone') {
          add(treasure, objectAt(tileAt(map, g.x, g.y)), `${g.mapId}:${g.x}:${g.y}`);
          continue;
        }
        for (let y = g.y - 4; y <= g.y + 4; y++)
          for (let x = g.x - 4; x <= g.x + 4; x++)
            if (inBounds(map, x, y)) add(treasure, objectAt(tileAt(map, x, y)), `${g.mapId}:${x}:${y}`);
      }
      const path = guideRaw(self, q.id)?.path ?? [];
      for (const [m, px, py] of path) {
        const map = maps.get(m);
        if (!map || (hubs.get(m) ?? 0) >= 3) continue;
        for (let y = py - 3; y <= py + 3; y++)
          for (let x = px - 3; x <= px + 3; x++)
            if (inBounds(map, x, y)) add(along, objectAt(tileAt(map, x, y)), `${m}:${x}:${y}`);
      }
      // (On the quest's own end map: its own, whatever other ways pass.)
      const own = new Set();
      for (const id of new Set(goals.map(g => g.mapId))) {
        const map = maps.get(id);
        if (!map || map.width * map.height > 64 * 64) continue;
        for (const t of map.tiles ?? []) {
          const o = t && objectAt(t);
          if (o) {
            own.add(o.name);
            add(along, o, `${id}:${t.x}:${t.y}`);
          }
        }
      }
      const ends = new Set(goals.map(g => g.mapId));
      for (const [name, row] of scriptRuntime.rows) {
        const m = /^MAP(\d+)_\d+_\d+$/i.exec(name);
        const src = row.source ?? '';
        if (!m || !ends.has(Number(m[1])) || /CompleteQuest/i.test(src)) continue;
        for (const [id] of objectsIn(src)) {
          const o = inventoryEngine.objects.get(id);
          if (o && o.type !== 6 && ![...along.values()].includes(o.name)) along.set(id, o.name);
        }
      }
      found.push([q, treasure, along, own, spots]);
    }
    // Objects along many quests' ways are the towns' and starting areas' (flowers, the
    // starting kit), not this quest's: left out when on four or more ways.
    for (const [q, treasure, along, own, spots] of found) {
      const r = value.get(q.id) ?? {objects: [], text: []},
        given = new Set(r.objects.map(o => o.name));
      for (const [id, n] of treasure) if (given.has(n)) treasure.delete(id);
      for (const [id, n] of along) if (given.has(n) || [...treasure.values()].includes(n)) along.delete(id);
      if (!treasure.size && !along.size) continue;
      const objects = [...r.objects];
      for (const [id, name] of [...treasure, ...along])
        if (!objects.some(o => o.id === id)) objects.push({id, name, min: 1, max: 1});
      // All of them are the quest's rewards, one list: what the scripts give, then what lies in
      // the treasure room and along the way (names not repeated).
      const named = new Set(r.text ?? []);
      value.set(q.id, {
        ...r,
        objects,
        text: [
          ...(r.text ?? []),
          ...[...treasure.values(), ...along.values()].filter(n => !named.has(n) && named.add(n)),
        ],
      });
    }
    self.ctx.rewardCache = {key, value};
  }
  return self.ctx.rewardCache.value;
}

function scriptSource(self, name) {
  const {scriptRuntime} = self.ctx;

  return scriptRuntime.rows.get(name.toUpperCase())?.source ?? null;
}

function inspectorContent(self, staff) {
  const {
    catalog,
    characterConfig,
    contentEdits,
    extendedCatalog,
    halls,
    index,
    monsterCatalog,
    npcCatalog,
    presentHooks,
    questRoutes,
    quests,
  } = self.ctx;

  return {
    access: staff.access,
    objects: catalog.objects,
    monsters: monsterCatalog.monsters,
    npcs: npcCatalog.npcs,
    magic: extendedCatalog.tables.Magic,
    prefix: extendedCatalog.tables.Prefix,
    suffix: extendedCatalog.tables.Suffix,
    halls,
    quests: quests.map(q => ({...q, located: questRoutes.targets.get(q.id) ?? []})),
    maps: index,
    classes: characterConfig.classes.map(c => ({id: c.id, name: c.name})),
    edited: {
      ...Object.fromEntries(KINDS.map(k => [k, Object.keys(contentEdits[k]).map(Number)])),
      scripts: Object.keys(contentEdits.scripts),
    },
    deletedMaps: Object.entries(contentEdits.maps)
      .filter(([, e]) => e?.deleted === true)
      .map(([id, e]) => ({id: Number(id), name: e.name ?? ''})),
    scripts: [...presentHooks].sort(),
    scriptEditAccess: 2,
    tileCount: tileCount(self),
  };
}

function tileCount(self) {
  return (31904 / 32) * 7;
}

function originalRecord(self, kind, id) {
  const {contentKey} = self.ctx;

  if (kind === 'maps') {
    const file = path.join(ROOT, `data/game/maps/map_${String(id).padStart(4, '0')}.json`);
    try {
      return JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      return null;
    }
  }
  if (!self.originals.has(kind)) {
    const load = f => JSON.parse(readFileSync(path.join(ROOT, f), 'utf8'));
    self.originals.set(
      kind,
      {
        objects: () => load('data/game/catalog.json').objects,
        monsters: () => load('data/game/monsters.json').monsters,
        npcs: () => load('data/game/npcs.json').npcs,
        magic: () => load('data/game/extended-catalog.json').tables.Magic,
        prefix: () => load('data/game/extended-catalog.json').tables.Prefix,
        suffix: () => load('data/game/extended-catalog.json').tables.Suffix,
        halls: () => load('data/game/halls.json'),
      }[kind](),
    );
  }
  if (kind === 'quests')
    return structuredClone(
      JSON.parse(readFileSync(path.join(ROOT, 'data/game/quests.json'), 'utf8')).find(r => r.id === id) ??
        null,
    );
  return structuredClone(self.originals.get(kind)?.find(r => r[contentKey(kind)] === id) ?? null);
}

// A map edit from the inspector: the map's name, size, zones, NPC placements, spawn
// areas and edges, and only the 12x12 chunks that changed (`chunks`) or were removed
// (`removed`: [[x, y], ...]). It is merged over the current map and validated whole.
function mergeMapEdit(self, edit, id) {
  const {maps, monsterCatalog, npcCatalog} = self.ctx;

  if (!edit || typeof edit !== 'object' || Array.isArray(edit)) throw new Error('Map data required.');
  if (!maps.valid(id))
    throw new Error(
      maps.retiredTo(id) ? `Map ${id} was merged into map ${maps.retiredTo(id).map}.` : 'No such map.',
    );
  const base = maps.stored(id) ? packMap(maps.get(id)) : blankWorldMap(id);
  const chunks = new Map(base.chunks.map(c => [`${c.x},${c.y}`, c]));
  if (
    edit.removed !== undefined &&
    (!Array.isArray(edit.removed) ||
      edit.removed.length > 10000 ||
      edit.removed.some(r => !Array.isArray(r) || r.length !== 2))
  )
    throw new Error('Removed chunks: a list of [x, y] pairs.');
  for (const [x, y] of edit.removed ?? []) chunks.delete(`${x},${y}`);
  if (!Array.isArray(edit.chunks)) throw new Error('Chunks: a list of changed chunks required.');
  for (const c of edit.chunks) chunks.set(`${c?.x},${c?.y}`, c);
  const width = edit.width ?? base.width,
    height = edit.height ?? base.height;
  const merged = {
    id: edit.id,
    name: edit.name,
    version: base.version ?? 0,
    width,
    height,
    chunks: [...chunks.values()].filter(
      c => !(Number.isInteger(c?.x) && Number.isInteger(c?.y)) || (c.x * 12 < width && c.y * 12 < height),
    ),
    zones: edit.zones,
    npcs: edit.npcs,
    spawns: edit.spawns,
    edges: edit.edges,
  };
  // Zone and area ids are unique across the world (hooks, saves and monster state use them).
  const taken = {zones: new Set(), areas: new Set()};
  for (const [n, m] of maps)
    if (n !== id) {
      for (const z of m.zones ?? []) taken.zones.add(z.id);
      for (const a of m.spawns ?? []) taken.areas.add(a.id);
    }
  return validateWorldMap(merged, id, {
    tileCount: tileCount(self),
    npcIds: new Set(npcCatalog.npcs.map(n => n.id)),
    monsterIds: new Set(monsterCatalog.monsters.map(m => m.id)),
    knownMonsters: new Set(base.spawns.flatMap(a => a.monsters.map(s => s.monster))),
    taken,
    retired: n => maps.retired.has(n),
  });
}

function validateRecord(self, kind, id, record) {
  const {contentKey, contentList} = self.ctx;

  if (kind === 'maps') return mergeMapEdit(self, record, id);
  if (kind === 'quests') return validateQuest(record, id);
  const list = contentList(kind),
    key = contentKey(kind);
  const template = list.find(r => r[key] === id) ?? list[0];
  sameShape(record, template, kind.replace(/s$/, ''));
  if (record[key] !== id) throw new Error('Record id mismatch.');
  if (kind === 'halls' && !(record.name.length <= 15)) throw new Error('Hall names are up to 15 characters.');
  return structuredClone(record);
}

// Validate, store and apply one content record (the inspector's Save; maintenance tools reach
// it through internals.saveContent). A record that fails validation throws with .invalid set.
function saveContent(self, kind, id, data) {
  const {contentEdits, contentStore, monsterCatalog} = self.ctx;

  self.ctx.rewardCache = null;
  self.ctx.itemSourceCache = null;
  self.ctx.monsterHomes = null;
  self.ctx.monsterRates = null;
  self.bounties.setMonsters(monsterCatalog.monsters, wildMonsters(self)); // scripts or objects may change what quests give, where items come from
  let record;
  try {
    record = validateRecord(self, kind, id, data);
  } catch (error) {
    error.invalid = true;
    throw error;
  }
  const before = structuredClone(contentEdits[kind][id]);
  contentEdits[kind][id] = record;
  try {
    contentStore.save();
  } catch (error) {
    if (before === undefined) delete contentEdits[kind][id];
    else contentEdits[kind][id] = before;
    throw error;
  }
  return {record, applied: applyContent(self, kind, id, record)};
}

// Apply a saved record to the running world where engines can take it safely.
function applyContent(self, kind, id, record) {
  const {
    bankEngine,
    charactersEngine,
    combatEngine,
    contentKey,
    contentList,
    groundItems,
    guideChanged,
    guildService,
    index,
    inventoryEngine,
    keys,
    mapHash,
    mapTexts,
    mapVersions,
    maps,
    perf,
    questRoutes,
    quests,
    repairs,
    shops,
    spells,
  } = self.ctx;

  const key = contentKey(kind),
    list = contentList(kind);
  if (kind === 'maps') {
    // A new map object: the world-map caches (tile index, zones, areas) are per object.
    maps.set(id, expandMap(record));
    const entry = {
      id,
      name: record.name,
      width: record.width,
      height: record.height,
      sources: record.chunks.map(c => c.source ?? 0),
      sha256: record.sha256 ?? null,
    };
    const at = index.findIndex(e => e.id === id);
    if (at >= 0) index[at] = entry;
    else {
      index.push(entry);
      index.sort((a, b) => a.id - b.id);
    }
    mapTexts.delete(mapVersions.get(id));
    mapVersions.set(id, mapHash(maps.get(id)));
    self.ctx.mapEdits++;
    perf.timed(`quest index of map ${id}`, () => questRoutes.index(id));
    guideChanged(id);
    if (self.ctx.liveRuntime) {
      self.ctx.liveRuntime.revision++;
      self.ctx.liveRuntime.publish();
    }
    return 'live';
  }
  if (kind === 'quests') {
    const at = quests.findIndex(q => q.id === id);
    if (record === null) {
      if (at >= 0) quests.splice(at, 1);
    } else if (at >= 0) quests[at] = structuredClone(record);
    else {
      quests.push(structuredClone(record));
      quests.sort((a, b) => a.id - b.id);
    }
    self.ctx.questsVersion++;
    guideChanged();
    if (self.ctx.liveRuntime) {
      self.ctx.liveRuntime.revision++;
      self.ctx.liveRuntime.publish();
    }
    return 'live';
  }
  // A deleted NPC (record null): out of the list and every engine's copy.
  if (kind === 'npcs') self.ctx.mapEdits++; // the minimap's NPC marks are worked out again
  if (kind === 'npcs' && record === null) {
    const at = list.findIndex(r => r[key] === id);
    if (at >= 0) list.splice(at, 1);
    for (const e of new Set([inventoryEngine, bankEngine, shops, keys, repairs, charactersEngine]))
      if (e?.npcs instanceof Map) e.npcs.delete(id);
    guideChanged();
    return 'live';
  }
  const at = list.findIndex(r => r[key] === id);
  if (at >= 0) list[at] = structuredClone(record);
  else list.push(structuredClone(record));
  const engines = new Set([
    inventoryEngine,
    bankEngine,
    shops,
    keys,
    repairs,
    charactersEngine,
    groundItems,
    combatEngine.characters,
    combatEngine.ground,
    combatEngine.sharedGround.ground,
  ]);
  // Objects, NPCs and monsters are keys, traders, drops and names in the guides.
  if (kind === 'objects' || kind === 'npcs' || kind === 'monsters') guideChanged();
  if (kind === 'objects') {
    for (const e of engines) if (e.objects instanceof Map) e.objects.set(id, structuredClone(record));
    return 'live';
  }
  if (kind === 'npcs') {
    for (const e of engines) if (e.npcs instanceof Map) e.npcs.set(id, structuredClone(record));
    return 'live';
  }
  if (kind === 'monsters') {
    combatEngine.simulation?.definitions?.set(id, structuredClone(record));
    combatEngine.monsters?.set?.(id, structuredClone(record));
    return 'live';
  }
  if (kind === 'magic') {
    const i = spells.definitions.findIndex(d => d.Number === id);
    if (i >= 0) spells.definitions[i] = structuredClone(record);
    else spells.definitions.push(structuredClone(record));
    return 'live';
  }
  if (kind === 'halls') {
    if (guildService && record.name) guildService.halls.set(id, structuredClone(record));
    return 'live';
  }
  return 'restart';
}
