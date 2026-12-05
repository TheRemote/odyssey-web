// Adds the two missing blocks at the south-east of Calindori (map 1, tiles 72,216 to
// 95,227: blocks 6,18 and 7,18) to a server's inspector edit of map 1, in the style of the
// blocks around them: snow with Calindori's trees and decorations at the same density, the
// shore and water of map 1627 along the bottom, and map 435's mountain cliff carried down
// the east side to a rock face at the water. The Calindori zones and spawn areas above
// (1623 and 435) are extended over them. With the server stopped:
//   node tools/calindori_south.mjs SAVE-content.json
// It does nothing if the blocks already exist.
import {readFileSync, writeFileSync} from 'node:fs';

const SNOW = 1530,
  WATER = 770,
  SHORE = 1537,
  ROCK = 718,
  FACE_TOP = 725,
  FACE_BOTTOM = 720,
  TREE = 16,
  WALL = 1;
// Trunk (Ground 2, Tree attribute) -> treetop on the tile above (Foreground 1).
const TREES = [
  [1555, 1548],
  [1547, 1540],
  [1541, 1534],
  [1546, 1539],
];
// Small snow decorations (Ground 2) and how often the blocks around use each.
const DECOR = [
  [1523, 67],
  [1270, 30],
  [1529, 30],
  [1531, 29],
  [792, 28],
  [827, 26],
  [805, 15],
  [1524, 10],
  [1522, 10],
  [1535, 9],
  [1554, 8],
];
const DECOR_TOTAL = DECOR.reduce((n, [, w]) => n + w, 0);

function rng(seed) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x80000000;
  };
}
const tile = (g = SNOW) => [g, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

export function buildBlock(cx, {cliff = null, seed}) {
  const r = rng(seed),
    tiles = Array.from({length: 144}, () => tile());
  const at = (x, y) => tiles[y * 12 + x];
  const snowCols = cliff ? 7 : 12;
  // Shore and water (map 1627's rows 9-11).
  for (let x = 0; x < 12; x++) {
    at(x, 9)[0] = WATER;
    at(x, 9)[1] = SHORE;
    at(x, 10)[0] = WATER;
    at(x, 11)[0] = WATER;
  }
  // Mountain: map 435's cliff columns 7-11 (rows 1-9), shifted one tile west so they meet
  // its last row; rock face where it reaches the water.
  if (cliff) {
    for (let y = 0; y < 9; y++)
      for (let x = 6; x < 12; x++) {
        const src = cliff.tiles[(y + 1) * 12 + Math.min(11, x + 1)],
          t = at(x, y);
        if (x === 11) {
          t.splice(0, 12, ...tile(ROCK));
          t[6] = WALL;
          continue;
        }
        t.splice(0, 12, ...src.slice(0, 12));
        t[6] = src[6];
      }
    for (let x = 7; x < 12; x++) {
      const a = at(x, 9),
        b = at(x, 10);
      a.splice(0, 12, ...tile(FACE_TOP));
      a[6] = WALL;
      b.splice(0, 12, ...tile(FACE_BOTTOM));
      b[6] = WALL;
    }
  }
  // Trees (about one tile in eight) and small decorations (about one in three), never on
  // the top row (a treetop would land in the block above) or next to another trunk.
  for (let y = 1; y < 9; y++)
    for (let x = 0; x < snowCols; x++) {
      const t = at(x, y);
      if (t[0] !== SNOW || t[1] || t[2] || t[4]) continue;
      const roll = r();
      if (
        roll < 0.125 &&
        !at(x, y - 1)[4] &&
        at(x, y - 1)[0] === SNOW &&
        !(x > 0 && at(x - 1, y)[6] === TREE)
      ) {
        const [trunk, top] = TREES[Math.floor(r() * TREES.length)];
        t[1] = trunk;
        t[6] = TREE;
        at(x, y - 1)[4] = top;
      } else if (roll < 0.45) {
        let w = r() * DECOR_TOTAL;
        for (const [d, n] of DECOR) {
          if ((w -= n) < 0) {
            t[1] = d;
            break;
          }
        }
      }
    }
  // Row 0 gets only decorations (it borders the finished blocks above).
  for (let x = 0; x < snowCols; x++) {
    const t = at(x, 0);
    if (t[0] === SNOW && !t[1] && !t[4] && r() < 0.3) {
      let w = r() * DECOR_TOTAL;
      for (const [d, n] of DECOR) {
        if ((w -= n) < 0) {
          t[1] = d;
          break;
        }
      }
    }
  }
  return {x: cx, y: 18, source: 0, tiles};
}

export function addCalindoriSouth(map) {
  if (map?.id !== 1) return 0;
  // Scenery squares (tools/fill_voids.mjs: no source, every tile a wall) give way to the blocks.
  const isFill = c => c.source === 0 && c.tiles.every(t => t[6] === 1);
  const spot = c => c.y === 18 && (c.x === 6 || c.x === 7);
  if (map.chunks.some(c => spot(c) && !isFill(c))) return 0;
  map.chunks = map.chunks.filter(c => !(spot(c) && isFill(c)));
  if (map.zones)
    map.zones = map.zones.filter(z => !(z.id > 40000 && z.y1 === 216 && (z.x1 === 72 || z.x1 === 84)));
  const cliff = map.chunks.find(c => c.x === 7 && c.y === 17);
  if (!cliff) return 0;
  map.chunks.push(buildBlock(6, {seed: 6018}), buildBlock(7, {cliff, seed: 7018}));
  for (const list of [map.zones, map.spawns])
    for (const z of list ?? []) if ((z.id === 1623 || z.id === 435) && z.y2 === 215) z.y2 = 227;
  return 2;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: node tools/calindori_south.mjs SAVE-content.json');
    process.exit(2);
  }
  const data = JSON.parse(readFileSync(file, 'utf8')),
    n = addCalindoriSouth(data.maps?.['1']);
  if (n) writeFileSync(file, JSON.stringify(data) + '\n');
  console.log(
    n
      ? 'added the two Calindori blocks at 72,216-95,227'
      : 'nothing to do (no map 1 edit, or the blocks exist)',
  );
}
