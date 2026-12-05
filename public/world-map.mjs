// World maps (docs/world-merge.md): the original 12x12 maps stitched into larger maps.
// Stored and sent to clients compactly (12x12 chunks of packed tiles); the server
// expands them into tile objects with world coordinates and indexes them here.
//   zones   rectangles with name, music, flags, flags2, boot; the topmost zone that
//           defines a property wins (null inherits from the zones below)
//   npcs    NPC placements: talk/trade within `radius` (Chebyshev) tiles; nearest wins
//   spawns  areas: monster spawns, 21 monster slots, 80 ground-item slots, door
//           capacity and map reset are per area (default: one per original map, whose
//           number is the area id, unique across the world)
//   edges   strips along a block side: walking off it warps (`to`) or is blocked
export const CHUNK = 12;
export const MAX_MAPS = 3000;
export const MONSTER_SLOTS = 21,
  OBJECT_SLOTS = 80;
export const DIRECTIONS = Object.freeze(['up', 'down', 'left', 'right']);
const STEP = {up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0]};

export const unpackTile = (p, x, y) => ({
  ground: p[0],
  ground2: p[1],
  bg1: p[2],
  bg2: p[3],
  fg1: p[4],
  fg2: p[5],
  x,
  y,
  att: p[6],
  attData: [p[7], p[8], p[9], p[10]],
  att2: p[11],
});
export const packTile = t => [t.ground, t.ground2, t.bg1, t.bg2, t.fg1, t.fg2, t.att, ...t.attData, t.att2];
const blankTile = (x, y) => ({
  ground: 0,
  ground2: 0,
  bg1: 0,
  bg2: 0,
  fg1: 0,
  fg2: 0,
  x,
  y,
  att: 0,
  attData: [0, 0, 0, 0],
  att2: 0,
});

// Stored/transport form -> runtime map (tiles as objects with world x/y).
export function expandMap(raw) {
  const {chunks, ...rest} = raw,
    tiles = [];
  for (const c of chunks)
    c.tiles.forEach((p, i) =>
      tiles.push(unpackTile(p, c.x * CHUNK + (i % CHUNK), c.y * CHUNK + Math.floor(i / CHUNK))),
    );
  return {
    ...structuredClone(rest),
    sources: chunks.map(c => ({x: c.x, y: c.y, source: c.source ?? 0})),
    tiles,
  };
}
// Runtime map -> stored/transport form.
export function packMap(map) {
  const {tiles, sources, ...rest} = map,
    by = new Map();
  for (const t of tiles) {
    const key = `${Math.floor(t.x / CHUNK)},${Math.floor(t.y / CHUNK)}`;
    if (!by.has(key)) by.set(key, Array(CHUNK * CHUNK).fill(null));
    by.get(key)[(t.y % CHUNK) * CHUNK + (t.x % CHUNK)] = packTile(t);
  }
  const source = new Map((sources ?? []).map(s => [`${s.x},${s.y}`, s.source]));
  const chunks = [...by].map(([key, list]) => {
    const [x, y] = key.split(',').map(Number);
    return {
      x,
      y,
      source: source.get(key) ?? 0,
      tiles: list.map(
        (p, i) => p ?? packTile(blankTile(x * CHUNK + (i % CHUNK), y * CHUNK + Math.floor(i / CHUNK))),
      ),
    };
  });
  chunks.sort((a, b) => a.y - b.y || a.x - b.x);
  return {...rest, chunks};
}

// A number with no stored map is a blank 12x12 map (the original's Map(1 To 3000)).
export function blankMap(id) {
  return {
    id,
    name: '',
    version: 0,
    width: CHUNK,
    height: CHUNK,
    grid: [[0]],
    sources: [{x: 0, y: 0, source: 0}],
    zones: [
      {id, name: '', x1: 0, y1: 0, x2: CHUNK - 1, y2: CHUNK - 1, music: 0, flags: 0, flags2: 0, boot: null},
    ],
    npcs: [],
    spawns: [
      {
        id,
        x1: 0,
        y1: 0,
        x2: CHUNK - 1,
        y2: CHUNK - 1,
        monsters: Array.from({length: 10}, () => ({monster: 0, rate: 0})),
        flags: 0,
        flags2: 0,
      },
    ],
    edges: [],
    tiles: Array.from({length: CHUNK * CHUNK}, (_, i) => blankTile(i % CHUNK, Math.floor(i / CHUNK))),
  };
}

// Caches keyed by the map object: an edited map is a new object, so caches never go stale.
const cache = new WeakMap();
function cached(map, key, build) {
  let c = cache.get(map);
  if (!c) cache.set(map, (c = {}));
  return (c[key] ??= build());
}
const worldOf = m => m?.world ?? m; // an area object carries its world map
// A map in the original 12x12 format (no width/zones/spawns/edges; tests, old tools)
// behaves as one block: its flags are its zone, it is one area, its exits are edges.
const W = m => m.width ?? CHUNK,
  H = m => m.height ?? CHUNK;

export const inBounds = (map, x, y) =>
  Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < W(map) && y < H(map);
export function tileAt(map, x, y) {
  map = worldOf(map);
  if (!map || !inBounds(map, x, y)) return undefined;
  const index = cached(map, 'tiles', () => {
    const a = new Array(W(map) * H(map));
    for (const t of map.tiles) a[t.y * W(map) + t.x] = t;
    return a;
  });
  return index[y * W(map) + x];
}

const ZONE_PROPS = ['name', 'music', 'flags', 'flags2', 'boot'];
// The zone properties at a tile: {name, music, flags, flags2, boot, ids}.
export function zoneAt(map, x, y) {
  map = worldOf(map);
  if (!map || !inBounds(map, x, y)) return {name: '', music: 0, flags: 0, flags2: 0, boot: null, ids: []};
  if (!map.zones)
    return {
      name: map.name ?? '',
      music: map.midi ?? 0,
      flags: map.flags ?? 0,
      flags2: map.flags2 ?? 0,
      boot: map.boot?.map > 0 ? {...map.boot} : null,
      ids: [map.id],
    };
  const {grid, resolved} = cached(map, 'zones', () => {
    // Each tile's stack of zones gets a combination id, built zone by zone from numbers
    // (combination, zone index) -> combination, without a text key per tile.
    const grid = new Int32Array(map.width * map.height),
      next = new Map(),
      stacks = [[]];
    map.zones.forEach((z, i) => {
      for (let yy = Math.max(0, z.y1); yy <= Math.min(map.height - 1, z.y2); yy++)
        for (let xx = Math.max(0, z.x1); xx <= Math.min(map.width - 1, z.x2); xx++) {
          const at = yy * map.width + xx,
            k = grid[at] * 65536 + i;
          let id = next.get(k);
          if (id === undefined) {
            id = stacks.push([...stacks[grid[at]], i]) - 1;
            next.set(k, id);
          }
          grid[at] = id;
        }
    });
    const resolved = stacks.map(ids => {
      const props = {name: '', music: 0, flags: 0, flags2: 0, boot: null};
      for (const p of ZONE_PROPS)
        for (const z of ids.map(n => map.zones[n]).reverse())
          if (z[p] !== null && z[p] !== undefined) {
            props[p] = z[p];
            break;
          }
      return {...props, ids: ids.map(n => map.zones[n].id)};
    });
    return {grid, resolved};
  });
  return resolved[grid[y * map.width + x]];
}

// Areas as the monster simulation, ground items and doors see them.
export function areas(map) {
  map = worldOf(map);
  const spawns = map.spawns ?? [
    {
      id: map.id,
      x1: 0,
      y1: 0,
      x2: W(map) - 1,
      y2: H(map) - 1,
      monsters: map.monsterSpawns ?? [],
      flags: (map.flags ?? 0) & (8 | 16),
      flags2: (map.flags2 ?? 0) & 4,
    },
  ];
  return cached(map, 'areas', () =>
    spawns.map((s, ordinal) => ({
      id: s.id,
      mapId: map.id,
      ordinal,
      x1: s.x1,
      y1: s.y1,
      x2: s.x2,
      y2: s.y2,
      monsterSpawns: s.monsters,
      flags: s.flags ?? 0,
      flags2: s.flags2 ?? 0,
      world: map,
      get width() {
        return this.x2 - this.x1 + 1;
      },
      get height() {
        return this.y2 - this.y1 + 1;
      },
      // The world tiles inside the area (ground objects, resets).
      get tiles() {
        return cached(this, 'tiles', () =>
          map.tiles.filter(t => t.x >= this.x1 && t.x <= this.x2 && t.y >= this.y1 && t.y <= this.y2),
        );
      },
    })),
  );
}
export function areaAt(map, x, y) {
  map = worldOf(map);
  if (!map || !inBounds(map, x, y)) return null;
  const list = areas(map);
  const grid = cached(map, 'areaGrid', () => {
    const g = new Int32Array(W(map) * H(map)).fill(-1);
    for (let i = list.length - 1; i >= 0; i--) {
      const a = list[i];
      for (let yy = Math.max(0, a.y1); yy <= Math.min(H(map) - 1, a.y2); yy++)
        for (let xx = Math.max(0, a.x1); xx <= Math.min(W(map) - 1, a.x2); xx++) g[yy * W(map) + xx] = i;
    }
    return g;
  });
  const i = grid[y * W(map) + x];
  return i < 0 ? null : list[i];
}
export const inArea = (a, x, y) =>
  a.x1 === undefined ? inBounds(a, x, y) : x >= a.x1 && x <= a.x2 && y >= a.y1 && y <= a.y2;
// Script monster/object index <-> area slot (single rooms: area ordinal 0, unchanged).
export const monsterIndex = (area, slot) => area.ordinal * MONSTER_SLOTS + slot;
export const objectIndex = (area, slot) => area.ordinal * OBJECT_SLOTS + slot;
export function monsterSlot(map, index) {
  if (!Number.isInteger(index) || index < 0) return null;
  const a = areas(map)[Math.floor(index / MONSTER_SLOTS)];
  return a ? {area: a, slot: index % MONSTER_SLOTS} : null;
}
export function objectSlot(map, index) {
  if (!Number.isInteger(index) || index < 0) return null;
  const a = areas(map)[Math.floor(index / OBJECT_SLOTS)];
  return a ? {area: a, slot: index % OBJECT_SLOTS} : null;
}

// The NPC a player at (x, y) talks to: the nearest placement whose radius reaches them.
export function npcNear(map, x, y) {
  map = worldOf(map);
  let best = null,
    bestD = Infinity;
  if (map && !map.npcs) return map.npc > 0 ? {id: map.id, npc: map.npc, x, y, radius: CHUNK} : null;
  for (const n of map?.npcs ?? []) {
    const d = Math.max(Math.abs(n.x - x), Math.abs(n.y - y));
    if (
      d <= n.radius &&
      (d < bestD || (d === bestD && Math.hypot(n.x - x, n.y - y) < Math.hypot(best.x - x, best.y - y)))
    ) {
      best = n;
      bestD = d;
    }
  }
  return best;
}

// The edge strip a player at (x, y) walks into when stepping `dir`, if any.
export function edgeAt(map, x, y, dir) {
  map = worldOf(map);
  if (map && !map.edges) {
    // original format: an exit off the block's side, keeping the other axis
    const to = map.exits?.[dir],
      [nx, ny] = step(x, y, dir);
    return to > 0 && !inBounds(map, nx, ny)
      ? {to: {map: to, x: (nx + CHUNK) % CHUNK, y: (ny + CHUNK) % CHUNK}}
      : null;
  }
  const index = cached(map, 'edges', () => {
    const m = new Map();
    for (const e of map.edges ?? []) {
      const vertical = e.dir === 'left' || e.dir === 'right';
      for (let i = 0; i < e.length; i++) {
        const tx = e.x + (vertical ? 0 : i),
          ty = e.y + (vertical ? i : 0);
        m.set(
          `${tx},${ty},${e.dir}`,
          e.block
            ? {block: true}
            : {to: {map: e.to.map, x: e.to.x + (vertical ? 0 : i), y: e.to.y + (vertical ? i : 0)}},
        );
      }
    }
    return m;
  });
  return index.get(`${x},${y},${dir}`) ?? null;
}
export const step = (x, y, dir) => [x + STEP[dir][0], y + STEP[dir][1]];
