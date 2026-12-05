// A noisy checker of two grounds (single tiles of sand dotted through grass and the reverse) made
// into coherent patches: each tile takes the ground most of its eight neighbours have, a few
// passes over. Only plain scenery is touched: ground in --grounds, no overlay in any layer, a
// wall (attribute 1) with nothing in the second slot, inside --rect. Edges come after
// (tools/terrain_edges.mjs).
//
//   node tools/smooth_ground.mjs --save <sessions.json> --map M --rect x1,y1,x2,y2 --grounds 30,33
//        [--passes 2] [--apply]
// Without --apply it only prints the plan. Run it with the game server stopped.
import {createServer} from '../server.mjs';

const args = process.argv.slice(2),
  flag = n => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : null;
  };
const saveFile = flag('--save'),
  mapId = Number(flag('--map')),
  apply = args.includes('--apply'),
  passes = Number(flag('--passes') ?? 2);
const rect = flag('--rect')?.split(',').map(Number),
  grounds = (flag('--grounds') ?? '').split(',').filter(Boolean).map(Number);
if (
  !saveFile ||
  !Number.isInteger(mapId) ||
  !rect ||
  rect.length !== 4 ||
  rect.some(v => !Number.isInteger(v)) ||
  grounds.length < 2 ||
  !Number.isInteger(passes) ||
  passes < 1 ||
  passes > 5
) {
  console.error(
    'Usage: node tools/smooth_ground.mjs --save <sessions.json> --map M --rect x1,y1,x2,y2 --grounds g1,g2 [--passes 2] [--apply]',
  );
  process.exit(2);
}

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
const G = new Set(grounds),
  changed = new Map();
let total = 0;
const plain = t => !!t && G.has(t[0]) && ![1, 2, 3, 4, 5].some(i => t[i]) && t[6] === 1 && !t[11];
for (let p = 0; p < passes; p++) {
  const next = [];
  for (let y = rect[1]; y <= rect[3]; y++)
    for (let x = rect[0]; x <= rect[2]; x++) {
      const t = T.get(`${x},${y}`);
      if (!plain(t)) continue;
      const n = new Map();
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const u = T.get(`${x + dx},${y + dy}`);
          if (u && G.has(u[0])) n.set(u[0], (n.get(u[0]) ?? 0) + 1);
        }
      const [best, count] = [...n].sort((a, b) => b[1] - a[1])[0] ?? [t[0], 0];
      // a clear majority (5 of 8) of another ground: take it
      if (best !== t[0] && count >= 5) next.push([x, y, best]);
    }
  for (const [x, y, g] of next) {
    const k = `${x},${y}`;
    T.get(k)[0] = g;
    changed.set(`${C.get(k).x},${C.get(k).y}`, C.get(k));
    total++;
  }
  if (!next.length) break;
}
console.log(
  `map ${mapId} (${r.name}): ${total} tile(s) smoothed in ${rect.join(',')}; ${changed.size} chunk(s) changed.`,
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
