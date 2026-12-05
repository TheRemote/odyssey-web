// Give one NPC a figure where it stands: its tile becomes a Display sprite (attribute 18, facing
// down) with the given sprite, and stays a wall (attribute 2 in its second slot), as the other
// NPC tools leave figures. For NPCs the figure tools skip (a live monster stands in as the body),
// e.g. Rusalka in her pond. Its tile's attribute is replaced only if it is plain or a wall.
//
//   node tools/npc_sprite.mjs --save <sessions.json> --map 1 --npc 96 --sprite 42 [--apply]
// Without --apply it only prints the plan. Run it with the game server stopped.
import {createServer} from '../server.mjs';

const args = process.argv.slice(2),
  flag = n => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : null;
  };
const saveFile = flag('--save'),
  mapId = Number(flag('--map')),
  npc = Number(flag('--npc')),
  sprite = Number(flag('--sprite')),
  apply = args.includes('--apply');
if (!saveFile || ![mapId, npc, sprite].every(n => Number.isInteger(n) && n > 0)) {
  console.error(
    'Usage: node tools/npc_sprite.mjs --save <sessions.json> --map M --npc N --sprite S [--apply]',
  );
  process.exit(2);
}

const server = await createServer({joinGame: false, exposeInternals: true, saveFile});
const r = server.internals.packMap(mapId);
if (!r) {
  console.error(`map ${mapId}: not found`);
  process.exit(1);
}
const placements = (r.npcs ?? []).filter(n => n.npc === npc);
if (!placements.length) {
  console.error(`NPC ${npc} is not placed on map ${mapId}`);
  process.exit(1);
}
const changed = new Map();
for (const p of placements) {
  const c = r.chunks.find(c => c.x === Math.floor(p.x / 12) && c.y === Math.floor(p.y / 12)),
    t = c?.tiles[(p.y % 12) * 12 + (p.x % 12)];
  if (!t) {
    console.log(`(${p.x}, ${p.y}): no tile`);
    continue;
  }
  if (t[6] === 18) {
    console.log(`(${p.x}, ${p.y}): already a figure (sprite ${t[7] + t[8] * 256})`);
    continue;
  }
  if (![0, 1].includes(t[6]) || ![0, 1].includes(t[11])) {
    console.log(`(${p.x}, ${p.y}): attribute ${t[6]}/${t[11]} kept; no figure`);
    continue;
  }
  t[6] = 18;
  t[7] = sprite & 255;
  t[8] = sprite >> 8;
  t[9] = 1;
  t[10] = 0;
  t[11] = 1;
  changed.set(`${c.x},${c.y}`, c);
  console.log(`map ${mapId} (${r.name}): NPC ${npc} at (${p.x}, ${p.y}) gets sprite ${sprite} (a wall)`);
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
