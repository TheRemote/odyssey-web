// Fires, torches, braziers and the like with no light source (attribute 19) near them get one,
// like the lit ones: on the fire's own tile when it is plain floor or a wall (a wall stays a wall:
// the light's wall bit, AttData(2) bit 1), otherwise on plain floor beside it. Its strength and
// darkness (AttData 0 and 1) are those most used with that fire graphic elsewhere. A fire with a
// light within two tiles is left alone, and one light serves a fire of several tiles.
//
//   node tools/light_fires.mjs --save <sessions.json> [--apply]
// Without --apply it only prints the plan. Run it with the game server stopped.
import {createServer} from '../server.mjs';

const args = process.argv.slice(2),
  flag = n => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : null;
  };
const saveFile = flag('--save'),
  apply = args.includes('--apply');
if (!saveFile) {
  console.error('Usage: node tools/light_fires.mjs --save <sessions.json> [--apply]');
  process.exit(2);
}

// Fire graphics (either animation frame): floor and wall torches, campfires, braziers, candles,
// fireplaces, flames and the blue magic flames/orbs (all seen with lights on the maps).
const FIRES = new Set([
  256, 257, 112, 119, 136, 137, 138, 139, 197, 204, 209, 210, 1225, 1226, 153, 894, 893, 152, 1175, 1176,
  1230, 1231, 300, 123, 627, 620, 716, 709, 202, 203, 870, 871, 1087, 135, 134,
  // Found by their flame colours, never lit anywhere: flame walls, campfires, wall lanterns, a candle altar, lava.
  333,
  334, 963, 964, 1272, 1273, 1274, 1275, 1276, 1227, 1173,
]);
const LAYERS = [2, 3, 4, 5]; // background 1/2, foreground 1/2 (packed tile indexes)
const fireOf = t => LAYERS.map(i => t[i]).find(v => FIRES.has(v)) ?? 0;

const server = await createServer({joinGame: false, exposeInternals: true, saveFile});
const {maps} = server.internals;
const records = [];
for (const [mapId] of maps) {
  const r = server.internals.packMap(mapId);
  if (r?.chunks?.length) records.push(r);
}
// The light each fire graphic usually has: the most common (AttData 0, AttData 1) on or beside it.
const usual = new Map();
for (const r of records) {
  const T = new Map();
  for (const c of r.chunks)
    c.tiles.forEach((t, i) => T.set(`${c.x * 12 + (i % 12)},${c.y * 12 + Math.floor(i / 12)}`, t));
  for (const [k, t] of T) {
    if (t[6] !== 19) continue;
    const [x, y] = k.split(',').map(Number);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const u = T.get(`${x + dx},${y + dy}`),
          f = u && fireOf(u);
        if (f) {
          const m = usual.get(f) ?? usual.set(f, new Map()).get(f),
            key = `${t[7]},${t[8]}`;
          m.set(key, (m.get(key) ?? 0) + 1);
        }
      }
  }
}
const lightFor = f => {
  const m = usual.get(f) ?? usual.get(f + 1) ?? usual.get(f - 1);
  if (!m) return [100, 0];
  return [...m]
    .sort((a, b) => b[1] - a[1])[0][0]
    .split(',')
    .map(Number);
};
let total = 0,
  skipped = 0,
  failures = 0;
for (const r of records) {
  const T = new Map(),
    C = new Map();
  for (const c of r.chunks)
    c.tiles.forEach((t, i) => {
      const k = `${c.x * 12 + (i % 12)},${c.y * 12 + Math.floor(i / 12)}`;
      T.set(k, t);
      C.set(k, c);
    });
  const lit = (x, y) => {
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) if (T.get(`${x + dx},${y + dy}`)?.[6] === 19) return true;
    return false;
  };
  const changed = new Map();
  let n = 0;
  for (const [k, t] of [...T].sort(([a], [b]) => {
    const [ax, ay] = a.split(',').map(Number),
      [bx, by] = b.split(',').map(Number);
    return ay - by || ax - bx;
  })) {
    const f = fireOf(t);
    if (!f) continue;
    const [x, y] = k.split(',').map(Number);
    if (lit(x, y)) continue;
    const [strength, dark] = lightFor(f);
    // Its own tile if plain or a wall; else plain floor beside it (below first, as wall torches).
    let at = null,
      wall = 0;
    if (t[6] === 0 || t[6] === 1) {
      at = k;
      wall = t[6] === 1 ? 1 : 0;
    } else
      for (const [dx, dy] of [
        [0, 1],
        [1, 0],
        [-1, 0],
        [0, -1],
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
        [0, 2],
        [2, 0],
        [-2, 0],
        [0, -2],
      ]) {
        const u = T.get(`${x + dx},${y + dy}`);
        if (u && u[6] === 0 && u[11] === 0) {
          at = `${x + dx},${y + dy}`;
          break;
        }
      }
    // No floor near (a fire on a warp among walls): a wall beside it carries the light, still a wall.
    if (!at)
      for (const [dx, dy] of [
        [0, 1],
        [1, 0],
        [-1, 0],
        [0, -1],
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ]) {
        const u = T.get(`${x + dx},${y + dy}`);
        if (u && u[6] === 1) {
          at = `${x + dx},${y + dy}`;
          wall = 1;
          break;
        }
      }
    if (!at) {
      skipped++;
      console.log(`map ${r.id} (${r.name}): fire ${f} at (${x}, ${y}) has no plain tile for a light; left`);
      continue;
    }
    const u = T.get(at);
    u[6] = 19;
    u[7] = strength;
    u[8] = dark;
    u[9] = wall;
    u[10] = 0;
    changed.set(`${C.get(at).x},${C.get(at).y}`, C.get(at));
    n++;
  }
  if (!n) continue;
  total += n;
  console.log(`map ${r.id} (${r.name}): ${n} light(s)`);
  if (apply) {
    const edit = {
      id: r.id,
      name: r.name,
      width: r.width,
      height: r.height,
      zones: r.zones,
      npcs: r.npcs,
      spawns: r.spawns,
      edges: r.edges,
      chunks: [...changed.values()],
    };
    try {
      server.internals.saveContent('maps', r.id, edit);
    } catch (error) {
      console.log(`  NOT saved: ${error.message}`);
      failures++;
    }
  }
}
console.log(
  `${total} light(s) in all; ${skipped} fire(s) with no place for one.`,
  apply ? (failures ? `${failures} map(s) failed.` : 'Done.') : 'Dry run: nothing saved (add --apply).',
);
process.exit(failures ? 1 : 0);
