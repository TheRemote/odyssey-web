// Add an NPC to the world: a new NPC record (the first unused number) placed at a tile of a
// map. Run tools/npc_figures.mjs afterwards to give it a figure (a painted character picture on
// or near its tile becomes its sprite) so its name is drawn and it can be clicked.
//
//   node tools/add_npc.mjs --save <sessions.json> --map 1 --x 135 --y 88 --name Lumberjack
//        [--greeting TEXT] [--farewell TEXT] [--apply]
// Without --apply it only prints the plan. Running it again with the same name and place changes
// nothing. Run it with the game server stopped.
import {createServer} from '../server.mjs';
import {readFileSync} from 'node:fs';

const args = process.argv.slice(2),
  flag = n => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : null;
  };
const saveFile = flag('--save'),
  mapId = Number(flag('--map')),
  x = Number(flag('--x')),
  y = Number(flag('--y')),
  name = flag('--name'),
  apply = args.includes('--apply');
const greeting = flag('--greeting') ?? '',
  farewell = flag('--farewell') ?? '';
if (!saveFile || !Number.isInteger(mapId) || !Number.isInteger(x) || !Number.isInteger(y) || !name) {
  console.error(
    'Usage: node tools/add_npc.mjs --save <sessions.json> --map M --x X --y Y --name NAME [--greeting T] [--farewell T] [--apply]',
  );
  process.exit(2);
}

const server = await createServer({joinGame: false, exposeInternals: true, saveFile});
const {maps} = server.internals,
  map = maps.get(mapId);
if (!map) {
  console.error(`map ${mapId}: not found`);
  process.exit(1);
}
const content = JSON.parse(readFileSync(saveFile.replace(/\.json$/, '-content.json'), 'utf8'));
const base = JSON.parse(readFileSync(new URL('../data/game/npcs.json', import.meta.url), 'utf8')).npcs;
const records = new Map(base.map(n => [n.id, n]));
for (const [k, v] of Object.entries(content.npcs ?? {})) records.set(Number(k), v);
const record = server.internals.packMap(mapId);
// Already there: an NPC of this name placed on this tile.
const here = (record.npcs ?? []).find(n => n.x === x && n.y === y && records.get(n.npc)?.name === name);
if (here) {
  console.log(`map ${mapId}: ${name} is already at (${x}, ${y}) (NPC ${here.npc}); nothing to do.`);
  process.exit(0);
}
let id = 1;
while (records.has(id)) id++; // the first number never used (a cleared slot keeps its history)
const template = base[0];
const npc = {
  ...structuredClone(template),
  id,
  name,
  greeting,
  farewell,
  sayings: template.sayings.map(() => ''),
  flags: 0,
  offers: [],
};
// Placement numbers are unique across every map.
let placement = 0;
for (const [m] of maps)
  for (const n of server.internals.packMap(m)?.npcs ?? []) placement = Math.max(placement, n.id);
record.npcs = [...(record.npcs ?? []), {id: placement + 1, npc: id, x, y, radius: 6}];
console.log(
  `NPC ${id} "${name}" placed on map ${mapId} (${map.name}) at (${x}, ${y}) as placement ${placement + 1}.`,
);
if (apply) {
  server.internals.saveContent('npcs', id, npc);
  const edit = {
    id: mapId,
    name: record.name,
    width: record.width,
    height: record.height,
    zones: record.zones,
    npcs: record.npcs,
    spawns: record.spawns,
    edges: record.edges,
    chunks: [],
  };
  const {applied} = server.internals.saveContent('maps', mapId, edit);
  console.log(`  saved (${applied}). Now run tools/npc_figures.mjs --apply for its figure.`);
} else console.log('Dry run: nothing saved (add --apply).');
process.exit(0);
