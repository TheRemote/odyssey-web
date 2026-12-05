// NPCs painted into the map: a character picture in one of the overlay layers of the NPC's
// tile (tiles 230, 239, 358, 229, 57, 304, 359, 876 and the bard 228+227). Those pictures are
// now sprites 645-653 (assets/sprites_rsc.png); this takes the picture out of the layer and puts
// a Display sprite (attribute 18) there instead, standing on its tile (pose byte +128: the
// figures were drawn to fill a tile), facing down. The NPC's name then sits over its figure
// like any sprite NPC's. The tile keeps blocking: a Wall moves to attribute 2.
//
//   node tools/npc_tiles.mjs --save <sessions.json> [--apply]
// Without --apply it only prints the plan. Running it again changes nothing. Run it with the
// game server stopped (a running server would write over these content edits).
import {createServer} from '../server.mjs';
import {readFileSync} from 'node:fs';
import {tileAt} from '../game/world/map.mjs';

const args = process.argv.slice(2),
  flag = n => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : null;
  };
const saveFile = flag('--save'),
  apply = args.includes('--apply');
if (!saveFile) {
  console.error('Usage: node tools/npc_tiles.mjs --save <sessions.json> [--apply]');
  process.exit(2);
}

// Character tile(s) -> sprite. The bard is two layers (228 under 227) in one picture.
const SPRITES = [
  [[228, 227], 653],
  [[230], 645],
  [[239], 646],
  [[358], 647],
  [[229], 648],
  [[57], 649],
  [[304], 650],
  [[359], 651],
  [[876], 652],
];
const CHARACTER = new Set(SPRITES.flatMap(([tiles]) => tiles));
const LAYERS = [
  ['ground2', 1],
  ['bg1', 2],
  ['bg2', 3],
  ['fg1', 4],
  ['fg2', 5],
]; // packed tile index

const server = await createServer({joinGame: false, exposeInternals: true, saveFile});
const {maps} = server.internals;
const npcs = new Map(
  JSON.parse(readFileSync(new URL('../data/game/npcs.json', import.meta.url), 'utf8')).npcs.map(n => [
    n.id,
    n,
  ]),
);
let changedMaps = 0,
  problems = 0;
for (const [mapId, map] of maps) {
  const placed = (map.npcs ?? []).filter(n => {
    const t = tileAt(map, n.x, n.y);
    return t && t.att !== 18 && LAYERS.some(([k]) => CHARACTER.has(t[k]));
  });
  if (!placed.length) continue;
  const record = server.internals.packMap(mapId),
    changed = new Map();
  for (const n of placed) {
    const t = tileAt(map, n.x, n.y),
      name = npcs.get(n.npc)?.name ?? `NPC ${n.npc}`;
    const present = LAYERS.filter(([k]) => CHARACTER.has(t[k])).map(([k]) => t[k]);
    const match =
      SPRITES.find(([tiles]) => tiles.every(v => present.includes(v))) ??
      SPRITES.find(([tiles]) => tiles.some(v => present.includes(v)));
    if (![0, 1, 6, 10].includes(t.att) || ![0, 1].includes(t.att2)) {
      console.log(
        `map ${mapId}: ${name} at (${n.x}, ${n.y}) has attributes ${t.att}/${t.att2}; left as it is`,
      );
      problems++;
      continue;
    }
    const key = `${Math.floor(n.x / 12)},${Math.floor(n.y / 12)}`,
      c = record.chunks.find(c => `${c.x},${c.y}` === key),
      p = c.tiles[(n.y % 12) * 12 + (n.x % 12)];
    for (const [, i] of LAYERS) if (CHARACTER.has(p[i])) p[i] = 0;
    const sprite = match[1];
    p[6] = 18;
    p[7] = sprite & 255;
    p[8] = sprite >> 8;
    p[9] = 1;
    p[10] = 128;
    p[11] = 1; // facing down, on its tile; attribute 2: Wall
    changed.set(key, c);
    console.log(
      `map ${mapId} (${map.name}): ${name} at (${n.x}, ${n.y}): tile ${present.join('+')} → sprite ${sprite}`,
    );
  }
  if (!changed.size) continue;
  changedMaps++;
  if (apply) {
    try {
      const {applied} = server.internals.saveContent('maps', mapId, {
        id: mapId,
        name: record.name,
        width: record.width,
        height: record.height,
        zones: record.zones,
        npcs: record.npcs,
        spawns: record.spawns,
        edges: record.edges,
        chunks: [...changed.values()],
      });
      console.log(`  saved map ${mapId} (${applied})`);
    } catch (error) {
      console.log(`  map ${mapId} NOT saved: ${error.message}`);
      problems++;
    }
  }
}
console.log(
  `${changedMaps} map(s) ${apply ? 'changed' : 'to change'}${problems ? `, ${problems} problem(s)` : ''}.${apply ? '' : ' Dry run: nothing saved (add --apply).'}`,
);
process.exit(problems ? 1 : 0);
