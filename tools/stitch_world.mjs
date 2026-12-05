// Builds the stitched world (docs/world-merge.md) from the original-format data in
// data/source/game/ into data/game/, with the hand-written inputs in data/world/.
// Deterministic: the same inputs always give byte-identical outputs.
//   node tools/stitch_world.mjs           write data/game/
//   node tools/stitch_world.mjs --check   fail if data/game/ differs from a fresh build
import {convertShop} from './shop_display_objects.mjs';
import {clearStrayRocks} from './stray_rocks.mjs';
import {fillVoids, FILL_ZONES} from './fill_voids.mjs';
import {readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {convertScripts} from './world/convert-scripts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CHUNK = 12;
export const DIRS = Object.freeze({up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0]});
export const OPPOSITE = Object.freeze({up: 'down', down: 'up', left: 'right', right: 'left'});
// Compact tile: [ground, ground2, bg1, bg2, fg1, fg2, att, attData0..3, att2].
export const TILE_FIELDS = Object.freeze([
  'ground',
  'ground2',
  'bg1',
  'bg2',
  'fg1',
  'fg2',
  'att',
  'd0',
  'd1',
  'd2',
  'd3',
  'att2',
]);
export const packTile = t => [t.ground, t.ground2, t.bg1, t.bg2, t.fg1, t.fg2, t.att, ...t.attData, t.att2];

const readJson = file => JSON.parse(readFileSync(file, 'utf8'));
const sha = text => createHash('sha256').update(text).digest('hex');

// Original maps that claim the same square as a later, finished version of themselves:
// 358, 438 and 439 (Calindori, black east of the mountains) are 384, 395 and 396 (the
// same mountains plus the Shadecall swamp, its monsters and its exit into the bog). The
// finished maps take their place; every exit to an old one leads to its replacement, and
// the old numbers keep the same position in legacy.json (old warps and scripts land there).
export const SUPERSEDED = new Map([
  [358, 384],
  [438, 395],
  [439, 396],
]);
// Blocks the original never had, added so a world map fits together. The Crags (world map
// 500): Small Clearing 516 belongs east of 513 and above 518 (both join it both ways), but
// that square went to The Lost City 503 (below 506), so 516 was split off and reached
// through edges, as was Under the Water Fall 540 (east of 518, where 505 sat). A passage
// block between 508 and 506 (a copy of 506, the same straight cave passage, joining both)
// shifts The Crags' eastern part one column east: 516 and 540 then take their own squares.
//
// The Lost City 525 joins 503's west side, with the Hellish Cemetery (707, then 708) above
// it, so that column takes the square west of 503 and the cemetery sits on the passage's
// row: the cave passage runs from 508 through the passage block, through the cemetery
// (its west and east walls opened at the passage's floor rows) into 506.
export const FILLERS = [{id: 2990, copyOf: 506, name: 'The Crags', between: [508, 'right', 707]}];
// Extra two-way joins: [map, side, map on that side].
export const JOINS = [[707, 'right', 506]];
// Walls opened (edge overlays, gravestones and wall attributes removed): map -> [[x, rows]].
export const OPENINGS = new Map([
  [
    707,
    [
      [0, [4, 5, 6, 7]],
      [11, [4, 5, 6, 7]],
    ],
  ],
]);
// Exits the layout must not join seamlessly (they stay edges).
export const APART = new Set();
const KEEP_ATTS = new Set([0, 1, 5, 6, 9, 10, 13, 14, 15, 16, 17, 19, 20, 22]); // no warps, doors, scripts or objects
export function supersede(maps) {
  for (const old of SUPERSEDED.keys()) maps.delete(old);
  for (const m of maps.values())
    if (m.exits)
      for (const [dir, to] of Object.entries(m.exits))
        if (SUPERSEDED.has(to)) m.exits[dir] = SUPERSEDED.get(to);
  for (const f of FILLERS) {
    const from = maps.get(f.copyOf),
      [a, dir, b] = f.between;
    if (!from || maps.has(f.id)) continue;
    const back = OPPOSITE[dir],
      tiles = structuredClone(from.tiles).map(t =>
        KEEP_ATTS.has(t.att) ? t : {...t, att: 0, attData: [0, 0, 0, 0]},
      );
    maps.set(f.id, {
      ...structuredClone(from),
      id: f.id,
      name: f.name,
      npc: 0,
      monsterSpawns: Array.from({length: 10}, () => ({monster: 0, rate: 0})),
      tiles,
      exits: {up: 0, down: 0, [back]: a, [dir]: b},
    });
    maps.get(a).exits[dir] = f.id;
    maps.get(b).exits[back] = f.id;
  }
  for (const [a, dir, b] of JOINS) {
    if (maps.has(a) && maps.has(b)) {
      maps.get(a).exits[dir] = b;
      maps.get(b).exits[OPPOSITE[dir]] = a;
    }
  }
  for (const [id, cols] of OPENINGS) {
    const m = maps.get(id);
    if (!m) continue;
    for (const [x, rows] of cols)
      for (const y of rows) {
        const t = m.tiles.find(t => t.x === x && t.y === y);
        if (t) Object.assign(t, {bg1: 0, bg2: 0, fg1: 0, fg2: 0, att: 0, attData: [0, 0, 0, 0]});
      }
  }
  return maps;
}
export function loadOriginalMaps(dir = path.join(ROOT, 'data/source/game/maps')) {
  const maps = new Map();
  for (const row of readJson(path.join(dir, 'index.json')))
    maps.set(row.id, readJson(path.join(dir, `map_${String(row.id).padStart(4, '0')}.json`)));
  return maps;
}

// Place maps on grids through two-way exits. The lowest-numbered waiting map is
// placed first, so when two maps claim one grid square the original (lower) number
// wins; the loser starts its own area later and is reached through edge warps.
export function layout(maps) {
  const target = (id, dir) => {
    const t = maps.get(id)?.exits?.[dir] ?? 0;
    return maps.has(t) ? t : 0;
  };
  const joined = (id, dir) => {
    if (APART.has(`${id}:${dir}`)) return 0;
    const b = target(id, dir);
    return b && b !== id && target(b, OPPOSITE[dir]) === id ? b : 0;
  };
  const placed = new Map(),
    areas = [];
  for (const start of [...maps.keys()].sort((a, b) => a - b)) {
    if (placed.has(start)) continue;
    const cells = new Map(),
      occupied = new Map(),
      waiting = [[start, 0, 0]];
    while (waiting.length) {
      waiting.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
      const [id, cx, cy] = waiting.shift(),
        key = `${cx},${cy}`;
      if (placed.has(id) || occupied.has(key)) continue;
      placed.set(id, true);
      occupied.set(key, id);
      cells.set(id, [cx, cy]);
      for (const dir of Object.keys(DIRS)) {
        const b = joined(id, dir);
        if (b && !placed.has(b)) waiting.push([b, cx + DIRS[dir][0], cy + DIRS[dir][1]]);
      }
    }
    const xs = [...cells.values()].map(c => c[0]),
      ys = [...cells.values()].map(c => c[1]),
      minX = Math.min(...xs),
      minY = Math.min(...ys);
    const id = Math.min(...cells.keys());
    areas.push({
      id,
      cols: Math.max(...xs) - minX + 1,
      rows: Math.max(...ys) - minY + 1,
      cells: new Map([...cells].sort((a, b) => a[0] - b[0]).map(([m, [x, y]]) => [m, [x - minX, y - minY]])),
    });
  }
  const legacy = {};
  for (const area of areas)
    for (const [m, [cx, cy]] of area.cells) legacy[m] = {map: area.id, x: cx * CHUNK, y: cy * CHUNK};
  return {areas: areas.sort((a, b) => a.id - b.id), legacy, target, joined};
}

// Original (map, x, y) -> world {map, x, y}; null when the map does not exist.
export function legacyPoint(legacy, map, x, y) {
  const at = legacy[map];
  return at ? {map: at.map, x: at.x + x, y: at.y + y} : null;
}

// Trees across block seams. Each original map was edited on its own: a trunk on its top
// row had its treetop on the bottom row of the map above, which the original editor's
// Trees button (frmMain lblEditMode Case 10) filled with a generic top (56 or 497)
// whatever the trunk below. Stitched together, such a trunk gets the top that matches
// it (the Trees button's trunk/top pairs); an empty tile above gets one. Trees inside
// a block, and treetops over empty space, are left as the original maps had them.
export const TREE_PAIRS = new Map([
  [63, 56],
  [504, 497],
  [693, 686],
  [1505, 1498],
  [1499, 1492],
  [659, 652],
  [673, 666],
  [691, 684],
  [1302, 1295],
  [692, 685],
]);
const TREE_TOPS = new Set(TREE_PAIRS.values());
export function matchSeamTrees(chunks) {
  const at = new Map(chunks.map(c => [`${c.x},${c.y}`, c]));
  let fixed = 0;
  for (const c of chunks) {
    const above = at.get(`${c.x},${c.y - 1}`);
    if (!above) continue;
    for (let x = 0; x < CHUNK; x++) {
      const trunk = c.tiles[x][2],
        top = above.tiles[(CHUNK - 1) * CHUNK + x];
      if (!TREE_PAIRS.has(trunk)) continue;
      if (top[4] === TREE_PAIRS.get(trunk)) continue;
      if (top[4] === 0 || TREE_TOPS.has(top[4])) {
        top[4] = TREE_PAIRS.get(trunk);
        fixed++;
      }
    }
  }
  return fixed;
}
let fillZone = FILL_ZONES; // zone ids for the filled squares, in build order
function buildMap(area, maps, legacy, target) {
  const grid = Array.from({length: area.rows}, () => Array(area.cols).fill(0));
  for (const [m, [cx, cy]] of area.cells) grid[cy][cx] = m;
  const chunks = [],
    zones = [],
    npcs = [],
    spawns = [],
    edges = [];
  for (const [m, [cx, cy]] of [...area.cells].sort((a, b) => a[0] - b[0])) {
    const src = maps.get(m),
      ox = cx * CHUNK,
      oy = cy * CHUNK;
    const tiles = Array.from({length: CHUNK * CHUNK}, (_, i) => {
      const t = src.tiles.find(t => t.x === i % CHUNK && t.y === Math.floor(i / CHUNK)) ?? {
        ground: 0,
        ground2: 0,
        bg1: 0,
        bg2: 0,
        fg1: 0,
        fg2: 0,
        att: 0,
        attData: [0, 0, 0, 0],
        att2: 0,
      };
      const packed = packTile(t);
      // Warp (2): AttData = map hi, map lo, x, y -> the world position.
      if (t.att === 2) {
        const to = legacyPoint(legacy, t.attData[0] * 256 + t.attData[1], t.attData[2], t.attData[3]);
        if (to) packed.splice(7, 4, to.map >> 8, to.map & 255, to.x, to.y);
      }
      // Touch plate (8): AttData 0/1 = the door's x, y on the same map.
      if (t.att === 8) {
        packed[7] = t.attData[0] + ox;
        packed[8] = t.attData[1] + oy;
      }
      return packed;
    });
    chunks.push({x: cx, y: cy, source: m, tiles});
    const rect = {x1: ox, y1: oy, x2: ox + CHUNK - 1, y2: oy + CHUNK - 1};
    const boot = src.boot?.map > 0 ? legacyPoint(legacy, src.boot.map, src.boot.x, src.boot.y) : null;
    zones.push({
      id: m,
      name: src.name ?? '',
      ...rect,
      music: src.midi ?? 0,
      flags: src.flags ?? 0,
      flags2: src.flags2 ?? 0,
      boot,
    });
    if (src.npc > 0) npcs.push({id: m, npc: src.npc, x: ox + 5, y: oy + 5, radius: 6});
    spawns.push({
      id: m,
      ...rect,
      monsters: structuredClone(src.monsterSpawns ?? []),
      flags: (src.flags ?? 0) & (8 | 16),
      flags2: (src.flags2 ?? 0) & 4,
    });
    for (const dir of Object.keys(DIRS)) {
      const [dx, dy] = DIRS[dir],
        nx = cx + dx,
        ny = cy + dy,
        neighbour = grid[ny]?.[nx] ?? 0,
        to = target(m, dir);
      if (neighbour && to === neighbour) continue; // seamless
      const vertical = dir === 'left' || dir === 'right';
      const x = dir === 'right' ? ox + CHUNK - 1 : ox,
        y = dir === 'down' ? oy + CHUNK - 1 : oy;
      if (to) {
        const t = legacy[to],
          tx = t.x + (dir === 'left' ? CHUNK - 1 : 0),
          ty = t.y + (dir === 'up' ? CHUNK - 1 : 0);
        edges.push({
          x,
          y,
          dir,
          length: CHUNK,
          to: {map: t.map, x: vertical ? tx : t.x, y: vertical ? t.y : ty},
        });
      } else if (neighbour) edges.push({x, y, dir, length: CHUNK, block: true});
    }
  }
  const first = maps.get(area.id);
  clearStrayRocks({chunks}); // Calindori's floods of rocks and barrels (tools/stray_rocks.mjs)
  matchSeamTrees(chunks);
  const map = {
    id: area.id,
    name: first.name ?? '',
    version: 1,
    width: area.cols * CHUNK,
    height: area.rows * CHUNK,
    grid,
    chunks,
    zones,
    npcs,
    spawns,
    edges,
  };
  convertShop(map); // shop stock shown with display objects (tools/shop_display_objects.mjs)
  fillVoids(map, {zoneId: () => ++fillZone}); // scenery in the black squares next to the blocks (tools/fill_voids.mjs)
  return map;
}

// Original positions in the other data files -> world positions.
function migrateData(legacy) {
  const src = f => readJson(path.join(ROOT, 'data/source/game', f));
  const at = (map, x, y) => legacyPoint(legacy, map, x, y) ?? {map, x, y};
  const halls = src('halls.json').map(h => {
    const p = at(h.start.map, h.start.x, h.start.y);
    return {...h, start: {map: p.map, x: p.x, y: p.y}};
  });
  const world = src('monster-world.json');
  world.starts = world.starts.map(s => {
    const p = at(s.mapId, s.x, s.y);
    return {...s, mapId: p.map, x: p.x, y: p.y};
  });
  world.halls = world.halls.map(h => {
    const p = at(h.mapId, h.x, h.y);
    return {...h, mapId: p.map, x: p.x, y: p.y};
  });
  const options = src('world-options.json');
  for (let i = 0; `StartLocationMap${i}` in options.options; i++) {
    const o = options.options,
      p = at(o[`StartLocationMap${i}`], o[`StartLocationX${i}`], o[`StartLocationY${i}`]);
    Object.assign(o, {
      [`StartLocationMap${i}`]: p.map,
      [`StartLocationX${i}`]: p.x,
      [`StartLocationY${i}`]: p.y,
    });
  }
  return {'halls.json': halls, 'monster-world.json': world, 'world-options.json': options};
}

export function build() {
  fillZone = FILL_ZONES;
  const maps = supersede(loadOriginalMaps());
  const {areas, legacy, target} = layout(maps);
  for (const [old, now] of SUPERSEDED) legacy[old] = {...legacy[now]};
  const out = new Map(),
    json = v => JSON.stringify(v) + '\n',
    pretty = v => JSON.stringify(v, null, 2) + '\n';
  const index = [],
    worldMaps = areas.map(area => buildMap(area, maps, legacy, target));
  for (const map of worldMaps) {
    const text = json(map);
    out.set(`maps/map_${String(map.id).padStart(4, '0')}.json`, text);
    index.push({
      id: map.id,
      name: map.name,
      width: map.width,
      height: map.height,
      sources: map.chunks.map(c => c.source),
      sha256: sha(text),
    });
  }
  out.set('maps/index.json', pretty(index));
  out.set(
    'legacy.json',
    pretty({
      note: 'Original map -> world map and offset of its 12x12 block (tools/stitch_world.mjs).',
      maps: legacy,
    }),
  );
  for (const [file, value] of Object.entries(migrateData(legacy))) out.set(file, pretty(value));
  const scripts = convertScripts({root: ROOT, legacy, worldMaps});
  for (const [file, text] of scripts.files) out.set(file, text);
  return {out, report: scripts.report, areas, legacy};
}

function main() {
  const check = process.argv.includes('--check');
  const {out, report} = build(),
    dir = path.join(ROOT, 'data/game');
  if (check) {
    const stale = [...out]
      .filter(
        ([f, text]) => !existsSync(path.join(dir, f)) || readFileSync(path.join(dir, f), 'utf8') !== text,
      )
      .map(([f]) => f);
    const extra = existsSync(path.join(dir, 'maps'))
      ? readdirSync(path.join(dir, 'maps'))
          .map(f => `maps/${f}`)
          .filter(f => !out.has(f))
      : [];
    if (stale.length || extra.length) {
      console.error('data/game is stale:', [...stale, ...extra].slice(0, 10).join(' '));
      process.exit(1);
    }
    console.log('data/game matches a fresh stitch.');
    return;
  }
  rmSync(path.join(dir, 'maps'), {recursive: true, force: true});
  mkdirSync(path.join(dir, 'maps'), {recursive: true});
  for (const [f, text] of out) writeFileSync(path.join(dir, f), text);
  console.log(`Wrote ${out.size} files.`);
  console.log(report.summary);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main();
