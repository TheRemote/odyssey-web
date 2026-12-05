// Set exact tile layers on a map: for hand fixes of single tiles (a shore corner piece, say).
// Each --set is x,y:layer=value[,layer=value...]; layers by name or index:
//   ground(0) ground2(1) bg1(2) bg2(3) fg1(4) fg2(5) att(6) d0..d3(7-10) att2(11)
//
//   node tools/set_tiles.mjs --save <sessions.json> --map M --set "109,4:bg1=0" --set "108,3:ground=30,ground2=555" [--apply]
// Without --apply it only prints what would change. Run it with the game server stopped.
import {createServer} from '../server.mjs';
const LAYERS = {
  ground: 0,
  ground2: 1,
  bg1: 2,
  bg2: 3,
  fg1: 4,
  fg2: 5,
  att: 6,
  d0: 7,
  d1: 8,
  d2: 9,
  d3: 10,
  att2: 11,
};
const args = process.argv.slice(2),
  flag = n => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : null;
  };
const saveFile = flag('--save'),
  mapId = Number(flag('--map')),
  apply = args.includes('--apply');
const sets = args
  .flatMap((a, i) => (a === '--set' ? [args[i + 1]] : []))
  .map(text => {
    const m = /^(\d+),(\d+):(.+)$/.exec(text ?? '');
    if (!m) throw new Error(`Bad --set: ${text}`);
    const changes = m[3].split(',').map(p => {
      const [k, v] = p.split('=');
      const layer = LAYERS[k] ?? Number(k);
      if (!(layer >= 0 && layer <= 11) || !Number.isInteger(Number(v)))
        throw new Error(`Bad layer value: ${p}`);
      return [layer, Number(v)];
    });
    return {x: Number(m[1]), y: Number(m[2]), changes};
  });
if (!saveFile || !Number.isInteger(mapId) || !sets.length) {
  console.error('Usage: node tools/set_tiles.mjs --save S --map M --set "x,y:layer=v,..." ... [--apply]');
  process.exit(2);
}
const server = await createServer({joinGame: false, exposeInternals: true, saveFile});
const r = server.internals.packMap(mapId);
if (!r) {
  console.error(`No map ${mapId}.`);
  process.exit(1);
}
const changed = new Map();
for (const {x, y, changes} of sets) {
  const c = r.chunks.find(c => c.x === Math.floor(x / 12) && c.y === Math.floor(y / 12));
  if (!c) {
    console.log(`${x},${y}: off the map`);
    continue;
  }
  const t = c.tiles[(y % 12) * 12 + (x % 12)],
    before = t.slice(0, 12).join('/');
  for (const [layer, v] of changes) t[layer] = v;
  console.log(`${x},${y}: ${before} -> ${t.slice(0, 12).join('/')}`);
  changed.set(`${c.x},${c.y}`, c);
}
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
