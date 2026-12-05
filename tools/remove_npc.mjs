// Take NPCs out of the world: every placement of them on every map is removed, the figure tile
// the NPC tools put where each stood (attribute 18, walled) goes back to the map's original
// tile, and each NPC's record is cleared to an empty slot (no name, no services, no offers), as
// the original editor left an unused NPC number. Nothing else on the maps changes.
//
//   node tools/remove_npc.mjs --save <sessions.json> --npc 183,184 [--apply]
// Without --apply it only prints the plan. Run it with the game server stopped (a running server
// would write over these content edits), then give the save files back to the service's user.
import {createServer} from '../server.mjs';
import {readFileSync, existsSync} from 'node:fs';

const args = process.argv.slice(2),
  flag = n => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : null;
  };
const saveFile = flag('--save'),
  ids = new Set(
    String(flag('--npc') ?? '')
      .split(',')
      .map(Number)
      .filter(n => Number.isInteger(n) && n > 0),
  ),
  apply = args.includes('--apply');
if (!saveFile || !ids.size) {
  console.error('Usage: node tools/remove_npc.mjs --save <sessions.json> --npc <id>[,<id>…] [--apply]');
  process.exit(2);
}

const server = await createServer({joinGame: false, exposeInternals: true, saveFile});
const {maps} = server.internals;
const npcs = new Map(
  JSON.parse(readFileSync(new URL('../data/game/npcs.json', import.meta.url), 'utf8')).npcs.map(n => [
    n.id,
    n,
  ]),
);
// The original tile at (x, y) of a map, from the exported game data (null if none).
const originalTile = (mapId, x, y) => {
  const file = new URL(`../data/game/maps/map_${String(mapId).padStart(4, '0')}.json`, import.meta.url);
  if (!existsSync(file)) return null;
  const raw = JSON.parse(readFileSync(file, 'utf8')),
    c = (raw.chunks ?? []).find(c => c.x === Math.floor(x / 12) && c.y === Math.floor(y / 12));
  return c ? c.tiles[(y % 12) * 12 + (x % 12)] : null;
};
let failures = 0,
  removed = 0;
for (const [mapId] of maps) {
  const record = server.internals.packMap(mapId);
  if (!record?.npcs?.some(n => ids.has(n.npc))) continue;
  const changed = new Map();
  for (const n of record.npcs.filter(n => ids.has(n.npc))) {
    const c = record.chunks.find(c => c.x === Math.floor(n.x / 12) && c.y === Math.floor(n.y / 12)),
      i = (n.y % 12) * 12 + (n.x % 12),
      t = c?.tiles[i];
    let note = '';
    if (t && t[6] === 18) {
      const o = originalTile(mapId, n.x, n.y);
      if (o && o[6] !== 18) {
        c.tiles[i] = [...o];
        note = 'figure tile restored to the original';
      } else {
        for (let k = 6; k < 12; k++) t[k] = 0;
        note = 'figure tile cleared';
      }
      changed.set(`${c.x},${c.y}`, c);
    }
    console.log(
      `map ${mapId} (${record.name}): ${npcs.get(n.npc)?.name ?? `NPC ${n.npc}`} at (${n.x}, ${n.y}) removed${note ? `; ${note}` : ''}`,
    );
    removed++;
  }
  record.npcs = record.npcs.filter(n => !ids.has(n.npc));
  const edit = {
    id: mapId,
    name: record.name,
    width: record.width,
    height: record.height,
    zones: record.zones,
    npcs: record.npcs,
    spawns: record.spawns,
    edges: record.edges,
    chunks: [...changed.values()],
  };
  if (apply) {
    try {
      const {applied} = server.internals.saveContent('maps', mapId, edit);
      console.log(`  saved map ${mapId} (${applied})`);
    } catch (error) {
      console.log(`  map ${mapId} NOT saved: ${error.message}`);
      failures++;
    }
  }
}
for (const id of ids) {
  const before = npcs.get(id);
  if (!before) {
    console.log(`NPC ${id}: not found`);
    failures++;
    continue;
  }
  const blank = {
    ...structuredClone(before),
    name: '',
    greeting: '',
    farewell: '',
    sayings: before.sayings.map(() => ''),
    flags: 0,
    offers: [],
  };
  console.log(`NPC ${id} (${before.name}): cleared to an empty slot`);
  if (apply) {
    try {
      server.internals.saveContent('npcs', id, blank);
    } catch (error) {
      console.log(`  NPC ${id} NOT saved: ${error.message}`);
      failures++;
    }
  }
}
console.log(
  `${removed} placement(s).`,
  apply
    ? failures
      ? `Done with ${failures} problem(s).`
      : 'Done.'
    : 'Dry run: nothing saved (add --apply).',
);
process.exit(failures ? 1 : 0);
