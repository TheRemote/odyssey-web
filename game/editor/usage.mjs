// Where an object or a monster is used, for the inspector's object and monster pages:
// map tiles (map objects, display objects, key doors), monster spawn areas, NPC trades,
// monster loot, other objects, and scripts that name it with a literal number.
import {zoneAt} from '../world/map.mjs';

const OBJECT_ATTS = new Map([
  [7, 'Map object'],
  [21, 'Display object'],
  [3, 'Key door'],
]);
// Script natives whose argument is an object or monster number (not a map slot index).
const OBJECT_CALLS = [
  [/\b(GiveObj|TakeObj|HasObj|SpawnObject)\s*\(\s*[^,()]*(?:\([^()]*\))?[^,()]*,\s*(\d+)\s*[,)]/gi],
  [/\b(GetObjectName|GetObjectData|GetObjectType)\s*\(\s*(\d+)\s*[,)]/gi],
];
const MONSTER_CALLS = [[/\b(SpawnMonster)\s*\(\s*[^,()]*(?:\([^()]*\))?[^,()]*,\s*(\d+)\s*[,)]/gi]];
const MAX_TILES = 12;

const zoneName = (map, x, y) => {
  try {
    return zoneAt(map, x, y)?.name || '';
  } catch {
    return '';
  }
};

function scriptUses(rows, id, patterns) {
  const out = [];
  for (const [name, row] of rows) {
    const source = row?.source;
    if (typeof source !== 'string') continue;
    const lines = [];
    for (const [re] of patterns) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(source))) {
        if (Number(m[2]) !== id) continue;
        const line = source.slice(0, m.index).split('\n').length;
        lines.push({line, call: m[1]});
      }
    }
    if (lines.length)
      out.push({
        kind: 'script',
        name: row.name ?? name,
        lines: lines.sort((a, b) => a.line - b.line).slice(0, 10),
        count: lines.length,
      });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// maps: the live map table (world maps with the inspector's edits); rows: live script rows.
export function objectUsage(id, {maps, npcs, monsters, objects, rows}) {
  const places = new Map(); // map:area:att -> entry
  for (const [mapId, map] of maps) {
    for (const t of map.tiles ?? []) {
      if (!t || !OBJECT_ATTS.has(t.att)) continue;
      if (t.attData[0] + t.attData[1] * 256 !== id) continue;
      const area = zoneName(map, t.x, t.y),
        key = `${mapId}:${area}:${t.att}`;
      const e = places.get(key) ?? {
        kind: 'map',
        map: mapId,
        mapName: map.name ?? '',
        area,
        as: OBJECT_ATTS.get(t.att),
        count: 0,
        at: [],
      };
      e.count++;
      if (e.at.length < MAX_TILES) e.at.push([t.x, t.y]);
      places.set(key, e);
    }
  }
  const trades = [];
  for (const n of npcs)
    for (const o of n.offers ?? []) {
      if (o.giveObjectId === id) trades.push({kind: 'npc', id: n.id, name: n.name, as: 'sells'});
      if (o.takeObjectId === id)
        trades.push({kind: 'npc', id: n.id, name: n.name, as: 'takes it in exchange (price or trade item)'});
    }
  const loot = monsters
    .filter(m => (m.loot ?? []).some(l => l.objectId === id))
    .map(m => ({kind: 'loot', id: m.id, name: m.name}));
  const refs = objects
    .filter(o => o.id !== id && o.type === 10 && (o.data ?? []).slice(1).includes(id))
    .map(o => ({kind: 'object', id: o.id, name: o.name}));
  const uniq = new Map(trades.map(t => [`${t.id}:${t.as}`, t]));
  return [...places.values(), ...uniq.values(), ...loot, ...refs, ...scriptUses(rows, id, OBJECT_CALLS)];
}

export function monsterUsage(id, {maps, rows}) {
  const out = [];
  for (const [mapId, map] of maps)
    for (const a of map.spawns ?? []) {
      const slots = (a.monsters ?? []).filter(s => s.monster === id).length;
      if (!slots) continue;
      out.push({
        kind: 'spawn',
        map: mapId,
        mapName: map.name ?? '',
        area: zoneName(map, a.x1, a.y1),
        slots,
        at: [[Math.floor((a.x1 + a.x2) / 2), Math.floor((a.y1 + a.y2) / 2)]],
      });
    }
  return [...out, ...scriptUses(rows, id, MONSTER_CALLS)];
}

// NPCs are placed on maps ({npc, x, y, radius}); no script native takes an NPC number
// (NPCSay/NPCTell speak for the NPC of the map), so placements are the whole story.
export function npcUsage(id, {maps}) {
  const out = [];
  for (const [mapId, map] of maps)
    for (const n of map.npcs ?? []) {
      if (n.npc !== id) continue;
      out.push({
        kind: 'place',
        map: mapId,
        mapName: map.name ?? '',
        area: zoneName(map, n.x, n.y),
        at: [[n.x, n.y]],
        radius: n.radius,
      });
    }
  return out;
}
