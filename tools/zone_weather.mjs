// Weather climates for zones by their names (the inspector's "Weather override", Flags2 bits 3-6):
//   misty climate  (10): swamps, marshes, bogs, haunted places, graveyards, cemeteries, crypts
//   snowy climate   (8): ice, icy, snow(y), frost, winter, frozen, glacier/glacial, tundra
//   desert climate  (9): deserts, sands, dunes, pyramids, oases, wastes
// Only outdoor zones (not indoors or always dark, where no weather is drawn, nor named as rooms or
// buildings) with no override of
// their own are set; nothing else on the zone changes. An inherited Flags2 (null) becomes the
// override alone.
//
//   node tools/zone_weather.mjs --save <sessions.json> [--apply]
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
  console.error('Usage: node tools/zone_weather.mjs --save <sessions.json> [--apply]');
  process.exit(2);
}
const CLIMATES = [
  [10, 'misty', /\b(swamps?|marsh(es)?|bogs?|haunted|graveyards?|graves?|cemetery|cemeteries|crypts?)\b/i],
  [8, 'snowy', /\b(ice|icy|snow|snowy|frost|frosty|winter|frozen|glaciers?|glacial|tundra)\b/i],
  [9, 'desert', /\b(deserts?|sands?|dunes?|pyramids?|oasis|oases|wastes)\b/i],
];

// Names of buildings and rooms (often not flagged indoors): no weather inside.
const BUILDING = /\b(room|rooms|house|cabin|shack|hall|lobby|inn|shop|wizard|keep|tower|castle)\b/i;
const server = await createServer({joinGame: false, exposeInternals: true, saveFile});
const {maps} = server.internals;
let total = 0,
  failures = 0;
for (const [mapId] of maps) {
  const r = server.internals.packMap(mapId);
  if (!r?.zones?.length) continue;
  let n = 0;
  for (const z of r.zones) {
    const hit = CLIMATES.find(([, , re]) => re.test(z.name ?? ''));
    if (!hit || BUILDING.test(z.name ?? '')) continue;
    if ((z.flags ?? 0) & 6 || ((z.flags2 ?? 0) >> 3) & 15) continue; // indoors/dark, or its own override already
    z.flags2 = ((z.flags2 ?? 0) & ~(15 << 3)) | (hit[0] << 3);
    n++;
    console.log(`map ${mapId} (${r.name}): zone ${z.id} "${z.name}" -> ${hit[1]} climate`);
  }
  if (!n) continue;
  total += n;
  if (apply) {
    const edit = {
      id: mapId,
      name: r.name,
      width: r.width,
      height: r.height,
      zones: r.zones,
      npcs: r.npcs,
      spawns: r.spawns,
      edges: r.edges,
      chunks: [],
    };
    try {
      server.internals.saveContent('maps', mapId, edit);
    } catch (error) {
      console.log(`  NOT saved: ${error.message}`);
      failures++;
    }
  }
}
console.log(
  `${total} zone(s).`,
  apply ? (failures ? `${failures} map(s) failed.` : 'Done.') : 'Dry run: nothing saved (add --apply).',
);
process.exit(failures ? 1 : 0);
