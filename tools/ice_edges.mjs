// One frozen lake made to look frozen: the ice field (ground 770) holding a given tile, where it
// meets deep water, gets a rim in its own colour instead of a straight seam, and its open ice gets a
// sparse scatter of cracks and ice chunks.
//   - An ice tile with water beside it gets the rim piece for that side in its free overlay layer
//     (ground 2, else background 1), in the ice's own grey-blue: top 758, right 790, left 791 (none
//     at the bottom); a tile with water on two sides gets both.
//   - First the coastline is made ragged: along the edge 2 in 10 water tiles freeze (a bump) and
//     1 in 10 edge ice tiles thaw (a notch), and half the staircase's inner corners freeze (all by
//     a fixed hash). The lake is all wall tiles, so this changes nothing in play.
//   - Inner corners get the map makers' connector: 798 (water at the north-west diagonal only),
//     797 (north-east), closing the gap where a side rim meets a top rim.
//   - About 7% of the open ice (no overlay, no attribute) gets a crack (773-775) or an ice chunk
//     (792), placed by a fixed hash so a rerun makes the same choices.
// Only tiles with free overlay layers and no attribute other than a plain wall are changed (warps,
// scripts, fishing spots are left alone; overlays don't change what blocks). Nothing outside the ice field and the water touching it changes.
//
//   node tools/ice_edges.mjs --save <sessions.json> --map 1 --at 88,175 [--apply]
// Without --apply it only prints the plan. Run it with the game server stopped.
import {createServer} from '../server.mjs';

const args = process.argv.slice(2),
  flag = n => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : null;
  };
const saveFile = flag('--save'),
  mapId = Number(flag('--map')),
  [ax, ay] = (flag('--at') ?? '').split(',').map(Number),
  apply = args.includes('--apply'),
  recolour = args.includes('--recolour');
if (!saveFile || !Number.isInteger(mapId) || !Number.isInteger(ax) || !Number.isInteger(ay)) {
  console.error(
    'Usage: node tools/ice_edges.mjs --save <sessions.json> --map M --at X,Y [--recolour] [--apply]',
  );
  process.exit(2);
}

// Rim pieces in the ice's own grey-blue (the map makers' 758 edge, as at 1:69:169): top 758, right
// 790, left 791; there is no dull bottom piece, so ice with water to its south has no rim.
const ICE = 770,
  WATER = new Set([10]),
  RIM = {up: 758, right: 790, left: 791},
  SPECKS = [773, 774, 775, 792];
// The bright frost pieces an earlier run of this tool placed, and what replaces them (0: none).
const BRIGHT = new Map([
  [778, 758],
  [793, 790],
  [795, 791],
  [780, 0],
]);
const hash = (x, y, k) => {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(k | 0, 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return h >>> 0;
};

const server = await createServer({joinGame: false, exposeInternals: true, saveFile});
const r = server.internals.packMap(mapId);
if (!r) {
  console.error(`map ${mapId}: not found`);
  process.exit(1);
}
const T = new Map(),
  C = new Map();
for (const c of r.chunks)
  c.tiles.forEach((t, i) => {
    const k = `${c.x * 12 + (i % 12)},${c.y * 12 + Math.floor(i / 12)}`;
    T.set(k, t);
    C.set(k, c);
  });
const at = (x, y) => T.get(`${x},${y}`);
if (at(ax, ay)?.[0] !== ICE) {
  console.error(`(${ax}, ${ay}) is not ice (ground ${at(ax, ay)?.[0]})`);
  process.exit(1);
}
// The ice field: ice tiles connected to the start (4-way).
const field = new Set([`${ax},${ay}`]),
  queue = [[ax, ay]];
while (queue.length) {
  const [x, y] = queue.pop();
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const k = `${x + dx},${y + dy}`;
    if (!field.has(k) && at(x + dx, y + dy)?.[0] === ICE) {
      field.add(k);
      queue.push([x + dx, y + dy]);
    }
  }
}
const water = (x, y) => {
  const t = at(x, y);
  return !!t && WATER.has(t[0]) && !t[1] && !t[2];
};
// Free overlay layer (1 ground 2, 2 background 1) of a plain tile, or -1.
const plain = t => t && [0, 1].includes(t[6]) && t[11] === 0; // plain ground or a plain wall (this lake is a wall)
const wall = t => !!t && t[6] === 1 && t[11] === 0;
const free = t => (!plain(t) ? -1 : t[1] === 0 ? 1 : t[2] === 0 ? 2 : -1);
const changed = new Map();
let rims = 0,
  bumps = 0,
  notches = 0,
  corners = 0,
  specks = 0;
const set = (x, y, layer, v) => {
  const k = `${x},${y}`;
  at(x, y)[layer] = v;
  changed.set(`${C.get(k).x},${C.get(k).y}`, C.get(k));
};
const DIRS = [
  ['up', 0, -1],
  ['right', 1, 0],
  ['down', 0, 1],
  ['left', -1, 0],
];
// Edges already edged (by the map makers, or an earlier run) are left as they are: only bare edges
// are reshaped and rimmed. --recolour swaps bright frost pieces in the field for the matching
// grey-blue ones (for a field an early run of this tool did; map makers' own bright pieces, as
// the glacier bands west of the snow village, are otherwise kept).
let recoloured = 0;
const RIMSET = new Set([...Object.values(RIM), 797, 798, ...BRIGHT.keys(), 783, 784]);
const rimmed = t => !!t && (RIMSET.has(t[1]) || RIMSET.has(t[2]));
if (recolour)
  for (const k of field) {
    const [x, y] = k.split(',').map(Number),
      t = at(x, y);
    for (const L of [1, 2])
      if (BRIGHT.has(t[L])) {
        set(x, y, L, BRIGHT.get(t[L]));
        recoloured++;
      }
    if (!t[1] && t[2]) {
      set(x, y, 1, t[2]);
      set(x, y, 2, 0);
    }
  }
// (and over the water, where earlier ridges were)
if (recolour)
  for (const k of field) {
    const [x, y] = k.split(',').map(Number);
    for (const [, dx, dy] of DIRS) {
      const w = at(x + dx, y + dy);
      if (w && WATER.has(w[0]))
        for (const L of [1, 2])
          if (BRIGHT.has(w[L])) {
            set(x + dx, y + dy, L, 0);
            recoloured++;
          }
    }
  }
// A ragged coastline: along the edge some water tiles freeze (a bump) and some edge ice thaws (a
// notch), and about half the staircase's inner corners (water with ice on two sides) freeze.
// Both kinds of tile here are walls, so nothing changes in play. Ground only; overlays follow.
const reshape = [];
for (const k of [...field]) {
  const [x, y] = k.split(',').map(Number);
  if (rimmed(at(x, y))) continue;
  // (only sides a rim piece exists for: water to the south stays as it is)
  for (const [dir, dx, dy] of DIRS) {
    if (!water(x + dx, y + dy) || !RIM[dir]) continue;
    const h = hash(x + dx, y + dy, 3) % 10;
    // Only where both tiles are plain walls (scenery): never ice you can't walk on beside ice you
    // can, nor water you can walk across.
    if (!wall(at(x, y)) || !wall(at(x + dx, y + dy))) continue;
    if (h < 2) reshape.push([x + dx, y + dy, ICE]);
    else if (h === 2 && DIRS.filter(([, ex, ey]) => water(x + ex, y + ey)).length === 1)
      reshape.push([x, y, 10]);
  }
}
for (const [x, y, g] of reshape) {
  const k = `${x},${y}`;
  if (g === ICE && !field.has(k)) {
    set(x, y, 0, ICE);
    field.add(k);
    bumps++;
  } else if (g !== ICE && field.has(k)) {
    set(x, y, 0, 10);
    field.delete(k);
    notches++;
  }
}
for (const k of [...field]) {
  const [x, y] = k.split(',').map(Number);
  if (rimmed(at(x, y))) continue;
  for (const [cx, cy] of [
    [1, -1],
    [-1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    // the water tile diagonal-adjacent whose two shared neighbours are both ice: an inner corner
    const tx = x + cx,
      ty = y + cy;
    if (
      !water(tx, ty) ||
      !field.has(`${tx},${y}`) ||
      !field.has(`${x},${ty}`) ||
      rimmed(at(tx, y)) ||
      rimmed(at(x, ty))
    )
      continue;
    if (hash(tx, ty, 4) % 2 === 0 && wall(at(tx, ty)) && wall(at(tx, y)) && wall(at(x, ty))) {
      set(tx, ty, 0, ICE);
      field.add(`${tx},${ty}`);
      corners++;
    }
  }
}
for (const k of field) {
  const [x, y] = k.split(',').map(Number),
    t = at(x, y);
  for (const [dir, dx, dy] of DIRS) {
    if (!water(x + dx, y + dy) || !RIM[dir] || t[1] === RIM[dir] || t[2] === RIM[dir]) continue;
    const layer = free(t);
    if (layer < 0) break;
    set(x, y, layer, RIM[dir]);
    rims++;
  }
}
// Corner connectors (the map makers' own, as on map 1503): an ice tile with ice to its north and
// west but water at its north-west diagonal gets 798, the piece that closes the gap where a side
// rim meets a top rim; north and east with water to the north-east, 797.
let joins = 0;
for (const k of field) {
  const [x, y] = k.split(',').map(Number),
    t = at(x, y);
  for (const [v, dx] of [
    [798, -1],
    [797, 1],
  ]) {
    if (
      !field.has(`${x},${y - 1}`) ||
      !field.has(`${x + dx},${y}`) ||
      !water(x + dx, y - 1) ||
      t[1] === v ||
      t[2] === v
    )
      continue;
    const layer = free(t);
    if (layer < 0) break;
    set(x, y, layer, v);
    joins++;
  }
}
// Cracks and chunks on open ice (not next to the rim, so edges stay clean).
for (const k of field) {
  const [x, y] = k.split(',').map(Number),
    t = at(x, y);
  if (
    !plain(t) ||
    t[1] ||
    t[2] ||
    [...DIRS.map(([, dx, dy]) => [dx, dy]), [-1, -1], [1, -1]].some(([dx, dy]) => water(x + dx, y + dy))
  )
    continue;
  const h = hash(x, y, 2);
  if (h % 100 >= 7) continue;
  set(x, y, 1, SPECKS[(h >>> 8) % SPECKS.length]);
  specks++;
}
console.log(
  `map ${mapId} (${r.name}): ice field of ${field.size} tiles at (${ax}, ${ay}); ${bumps} bump(s), ${notches} notch(es), ${corners} corner(s) filled, ${rims} rim piece(s), ${joins} corner join(s), ${specks} crack(s)/chunk(s), ${recoloured} earlier piece(s) recoloured; ${changed.size} chunk(s) changed.`,
);
if (apply && changed.size) {
  server.internals.saveContent('maps', mapId, {
    id: mapId,
    name: r.name,
    width: r.width,
    height: r.height,
    zones: r.zones,
    npcs: r.npcs,
    spawns: r.spawns,
    edges: r.edges,
    chunks: [...changed.values()],
  });
  console.log('Saved.');
} else if (!apply) console.log('Dry run: nothing saved (add --apply).');
process.exit(0);
