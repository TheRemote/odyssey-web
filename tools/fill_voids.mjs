// Fills the black squares a scrolling camera shows next to a stitched world map's blocks
// (the original showed one 12x12 map at a time, so these were never on screen). Each missing
// 12x12 square next to a block continues that block's edge outward: the first row repeats
// the neighbour's edge tiles, then comes that edge's own terrain (its most common ground
// tile at the seam, with its variants), so water, rock, sand, grass or snow carries on and
// nothing from inside the block (buildings, roads) is copied. Only the ground layers and the
// neighbour's kinds of tree (at its density) are used, never objects or buildings, and every
// filled tile is a wall (scenery, never walkable).
// Black inside an original map (it was visible in the original too) is left alone.
//
// tools/stitch_world.mjs applies it when it builds data/game; for a server's inspector map
// edits (which replace whole maps), with the server stopped:
//   node tools/fill_voids.mjs SAVE-content.json [--refill]   (--refill redoes earlier fills)
import {readFileSync, writeFileSync} from 'node:fs';

const C = 12,
  WALL = 1;
const blank = () => [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

// Each filled square also gets a zone with the neighbouring block's name, music and flags
// (indoors, dark, weather), so its lighting matches; zone ids come from zoneId(x, y) (40001
// upward in the build; a server's map edit reuses the built map's ids for the same squares).
export const FILL_ZONES = 40000;
const zoneProps = (zones, x, y) => {
  const out = {name: '', music: 0, flags: 0, flags2: 0};
  for (const z of zones ?? [])
    if (x >= z.x1 && x <= z.x2 && y >= z.y1 && y <= z.y2)
      for (const k of Object.keys(out)) if (z[k] !== null && z[k] !== undefined) out[k] = z[k];
  return out;
};

// Packed tiles: [ground, ground2, bg1, bg2, fg1, fg2, att, d0-d3, att2].
export function fillVoids(map, {zoneId = null} = {}) {
  const W = map.width / C,
    H = map.height / C;
  if (!Number.isInteger(W) || !Number.isInteger(H) || W * H <= 1) return 0;
  const at = new Map(map.chunks.map(c => [`${c.x},${c.y}`, c]));
  const real = (x, y) => {
    const c = at.get(`${x},${y}`);
    return c && !c.fill ? c : null;
  };
  let added = 0;
  for (let cy = 0; cy < H; cy++)
    for (let cx = 0; cx < W; cx++) {
      if (at.has(`${cx},${cy}`)) continue;
      const sides = [
        ['left', real(cx - 1, cy)],
        ['right', real(cx + 1, cy)],
        ['up', real(cx, cy - 1)],
        ['down', real(cx, cy + 1)],
      ].filter(([, c]) => c);
      const corners = [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ]
        .map(([dx, dy]) => [dx, dy, real(cx + dx, cy + dy)])
        .filter(([, , c]) => c);
      if (!sides.length && !corners.length) continue;
      const hash = (a, b, k) => {
        let h = (cx * 73856093) ^ (cy * 19349663) ^ (a * 83492791) ^ (b * 2654435761) ^ (k * 97);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return (h ^ (h >>> 16)) >>> 0;
      };
      // A side's terrain: the most common ground tile in its row/column at the seam (what
      // carries on outward), with that edge's variants of it (tile numbers within 12, at least half as common: the sheet keeps a
      // terrain's variants together), weighted by how often they occur.
      const band = (side, c) => {
        const out = [];
        for (let d = 0; d < 1; d++)
          for (let k = 0; k < C; k++) {
            const t =
              side === 'left'
                ? c.tiles[k * C + (C - 1 - d)]
                : side === 'right'
                  ? c.tiles[k * C + d]
                  : side === 'up'
                    ? c.tiles[(C - 1 - d) * C + k]
                    : c.tiles[d * C + k];
            if (t[0]) out.push(t[0]);
          }
        return out;
      };
      const terrain = list => {
        const n = new Map();
        for (const v of list) n.set(v, (n.get(v) ?? 0) + 1);
        const [top] = [...n].sort((a, b) => b[1] - a[1])[0] ?? [0];
        const vars = [...n].filter(([v, k]) => Math.abs(v - top) <= 12 && k * 2 >= (n.get(top) ?? 0));
        const total = vars.reduce((a, [, k]) => a + k, 0);
        return {vars, total};
      };
      const pick = (tr, a, b) => {
        if (!tr.total) return 0;
        let r = hash(a, b, 5) % tr.total;
        for (const [v, k] of tr.vars) {
          if ((r -= k) < 0) return v;
        }
        return tr.vars[0][0];
      };
      const terrains = new Map(sides.map(([side, c]) => [side, terrain(band(side, c))]));
      const tiles = Array.from({length: C * C}, (_, i) => {
        const x = i % C,
          y = Math.floor(i / C);
        let src = null;
        if (sides.length) {
          // The nearest seam. Next to it, the neighbour's edge tile repeated (the join stays
          // continuous); further out, that edge's terrain.
          let best = Infinity,
            side = null,
            c = null;
          for (const [s2, c2] of sides) {
            const d = s2 === 'left' ? x : s2 === 'right' ? C - 1 - x : s2 === 'up' ? y : C - 1 - y;
            if (d < best) {
              best = d;
              side = s2;
              c = c2;
            }
          }
          if (best < 1)
            src =
              side === 'left' || side === 'right'
                ? c.tiles[y * C + (C - 1 - x)]
                : c.tiles[(C - 1 - y) * C + x];
          else src = [pick(terrains.get(side), x, y), 0];
        } else {
          // Only a corner touches: that block's corner terrain.
          const [dx, dy, c] = corners[0],
            list = [];
          for (let yy = 0; yy < 3; yy++)
            for (let xx = 0; xx < 3; xx++) {
              const t = c.tiles[(dy < 0 ? C - 1 - yy : yy) * C + (dx < 0 ? C - 1 - xx : xx)];
              if (t[0]) list.push(t[0]);
            }
          src = [pick(terrain(list), x, y), 0];
        }
        const t = blank();
        t[0] = src[0];
        t[1] = src[1];
        t[6] = WALL;
        return t;
      });
      // Trees: the neighbour's own (a trunk with the Tree attribute and its top drawn on the tile
      // above), planted at the same density on the filled terrain, away from the seam row.
      const [, near] = sides[0] ?? [null, corners[0]?.[2]];
      // Trees grow only on the ground most of the neighbour's trees stand on (and its variants
      // within 12 tile numbers that carry at least a quarter of them): never on water or rock,
      // even where an odd tree stands at the water's edge.
      const kinds = [],
        soilCount = new Map();
      let trunks = 0;
      if (near)
        for (let y = 1; y < C; y++)
          for (let x = 0; x < C; x++) {
            const t = near.tiles[y * C + x],
              top = near.tiles[(y - 1) * C + x];
            if (t[6] === 16 && top[4]) {
              trunks++;
              kinds.push([t[1], t[2], t[3], top[4]]);
              soilCount.set(t[0], (soilCount.get(t[0]) ?? 0) + 1);
            }
          }
      const [mainSoil, mainCount] = [...soilCount].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
      const soil = new Set(
        [...soilCount]
          .filter(([g, k]) => g === mainSoil || (Math.abs(g - mainSoil) <= 12 && k * 4 >= mainCount))
          .map(([g]) => g),
      );
      const fertile = g => [...soil].some(s => Math.abs(s - g) <= 12);
      const density = trunks / (C * C);
      if (kinds.length && density > 0.03)
        for (let y = 2; y < C; y++)
          for (let x = 0; x < C; x++) {
            const t = tiles[y * C + x],
              above = tiles[(y - 1) * C + x];
            if (
              hash(x, y, 7) % 1000 >= density * 1000 ||
              !t[0] ||
              t[1] ||
              t[2] ||
              above[4] ||
              !fertile(t[0]) ||
              !fertile(above[0])
            )
              continue;
            if (
              [
                [0, 1],
                [0, -1],
                [1, 0],
                [-1, 0],
              ].some(([dx, dy]) => {
                const n = tiles[(y + dy) * C + x + dx];
                return n && n[2] && x + dx >= 0 && x + dx < C;
              })
            )
              continue; // not touching another trunk
            const [g2, b1, b2, top] = kinds[hash(x, y, 8) % kinds.length];
            t[1] = g2;
            t[2] = b1;
            t[3] = b2;
            above[4] = top;
          }
      // Keep the fill only where it has ground (a neighbour's black stays black).
      if (!tiles.some(t => t[0])) continue;
      const chunk = {x: cx, y: cy, source: 0, fill: true, tiles};
      map.chunks.push(chunk);
      at.set(`${cx},${cy}`, chunk);
      added++;
      const id = zoneId?.(cx, cy);
      if (id && map.zones) {
        const [side, c] = sides[0] ?? [null, corners[0][2]];
        const sx = c.x * C + (side === 'left' ? C - 1 : side === 'right' ? 0 : 5),
          sy = c.y * C + (side === 'up' ? C - 1 : side === 'down' ? 0 : 5);
        map.zones.push({
          id,
          ...zoneProps(map.zones, sx, sy),
          x1: cx * C,
          y1: cy * C,
          x2: cx * C + C - 1,
          y2: cy * C + C - 1,
          boot: null,
        });
      }
    }
  // `fill` is a build-time marker only.
  for (const c of map.chunks) delete c.fill;
  return added;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2];
  if (!file) {
    console.error('usage: node tools/fill_voids.mjs SAVE-content.json [--refill]');
    process.exit(2);
  }
  const data = JSON.parse(readFileSync(file, 'utf8'));
  let total = 0;
  for (const record of Object.values(data.maps ?? {})) {
    if (!Array.isArray(record?.chunks)) continue;
    // Reuse the built map's fill zone ids for the same squares (they can't collide).
    let built = null;
    try {
      built = JSON.parse(
        readFileSync(
          new URL(`../data/game/maps/map_${String(record.id).padStart(4, '0')}.json`, import.meta.url),
          'utf8',
        ),
      );
    } catch {}
    const ids = new Map(
      (built?.zones ?? []).filter(z => z.id > FILL_ZONES).map(z => [`${z.x1 / C},${z.y1 / C}`, z.id]),
    );
    // --refill: replace earlier scenery squares (no source, every tile a wall) and their zones.
    if (process.argv.includes('--refill')) {
      const before = record.chunks.length;
      record.chunks = record.chunks.filter(c => !(c.source === 0 && c.tiles.every(t => t[6] === 1)));
      if (record.zones) record.zones = record.zones.filter(z => z.id <= FILL_ZONES);
      if (before !== record.chunks.length)
        console.log(`map ${record.id}: ${before - record.chunks.length} earlier square(s) removed`);
    }
    const n = fillVoids(record, {zoneId: (x, y) => ids.get(`${x},${y}`)});
    if (n) console.log(`map ${record.id} ${record.name}: ${n} square(s) filled`);
    total += n;
  }
  if (total) writeFileSync(file, JSON.stringify(data) + '\n');
  console.log(`${total} square(s) filled`);
}
