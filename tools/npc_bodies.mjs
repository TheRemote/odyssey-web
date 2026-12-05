// NPCs whose body was a live monster (the original drew no NPC: map makers put a monster of the
// same name on the NPC's spot, which wanders, can be attacked, or hasn't spawned, leaving the
// name floating). This puts a Display sprite tile (attribute 18) with that monster's sprite
// where the NPC stands, walls the tile (attribute 2: Wall) so players don't walk through the
// NPC, and empties the spawn slots that made the body. A spot on a wall or another attribute
// moves the NPC (and its sprite) to the nearest plain floor tile.
//
//   node tools/npc_bodies.mjs --save <sessions.json> [--apply]
// Without --apply it only prints the plan. Running it again changes nothing (an NPC already on
// its sprite tile is left alone). Run it with the game server stopped: a running
// server keeps its own copy of the content edits and would write over these.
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
  console.error('Usage: node tools/npc_bodies.mjs --save <sessions.json> [--apply]');
  process.exit(2);
}

// [map, NPC number]: the NPCs whose body is a same-named monster that doesn't attack, and the
// Sanguine Fiend (chosen although its monster attacks).
const SWAPS = [
  [192, 24],
  [323, 19],
  [350, 28],
  [427, 14],
  [469, 116],
  [500, 30],
  [550, 29],
  [551, 49],
  [552, 63],
  [580, 72],
  [598, 189],
  [638, 161],
  [850, 142],
  [911, 200],
  [918, 58],
  [922, 64],
  [1113, 72],
  [1234, 42],
  [1238, 44],
  [1315, 84],
  [1316, 86],
  [1403, 72],
  [1550, 110],
  [1, 81],
  [1, 114],
  [823, 51],
  [931, 17],
];
// Archangel Lorae's body is an Angel, the Amazon Dealer's an Amazon. One slot is the body; other
// monsters of the name nearby are guards or passers-by and stay, except for the Sanguine Fiend,
// whose two fiends both stood in as the NPC.
const BODY_NAMES = {142: ['angel'], 64: ['amazon']},
  ALL_SLOTS = new Set([81]);

const server = await createServer({joinGame: false, exposeInternals: true, saveFile});
const {maps} = server.internals;
const npcs = new Map(
  JSON.parse(readFileSync(new URL('../data/game/npcs.json', import.meta.url), 'utf8')).npcs.map(n => [
    n.id,
    n,
  ]),
);
const monsters = new Map(
  JSON.parse(readFileSync(new URL('../data/game/monsters.json', import.meta.url), 'utf8')).monsters.map(m => [
    m.id,
    m,
  ]),
);
const norm = t =>
  String(t ?? '')
    .toLowerCase()
    .trim();
const byMap = new Map();
for (const [m, n] of SWAPS) (byMap.get(m) ?? byMap.set(m, []).get(m)).push(n);

let failures = 0;
for (const [mapId, npcIds] of byMap) {
  const map = maps.get(mapId);
  if (!map) {
    console.log(`map ${mapId}: not found, skipped`);
    failures++;
    continue;
  }
  const record = server.internals.packMap(mapId),
    changed = new Map(),
    taken = new Set((record.npcs ?? []).map(n => `${n.x},${n.y}`));
  const packed = (x, y) => {
    const key = `${Math.floor(x / 12)},${Math.floor(y / 12)}`,
      c = record.chunks.find(c => `${c.x},${c.y}` === key);
    return c ? {c, i: (y % 12) * 12 + (x % 12)} : null;
  };
  // A tile the sprite can take: no attribute, or only No attack (6) / No monster (10), which a
  // walled NPC tile doesn't need.
  const plain = (x, y) => {
    const t = tileAt(map, x, y);
    return t && [0, 6, 10].includes(t.att) && [0, 6, 10].includes(t.att2) && !taken.has(`${x},${y}`);
  };
  for (const npcId of npcIds) {
    const npc = npcs.get(npcId),
      placement = record.npcs.find(n => n.npc === npcId);
    if (!npc || !placement) {
      console.log(`map ${mapId}: NPC ${npcId} not placed here, skipped`);
      failures++;
      continue;
    }
    // Already done (a run before this one): the NPC stands on its sprite tile.
    if (tileAt(map, placement.x, placement.y)?.att === 18) {
      console.log(`map ${mapId}: ${npc.name} already has its sprite at (${placement.x}, ${placement.y})`);
      continue;
    }
    const names = BODY_NAMES[npcId] ?? [norm(npc.name)];
    // The body: spawn slots within 3 tiles of the NPC holding a monster of that name.
    const slots = [];
    for (const area of record.spawns ?? []) {
      const d =
        Math.max(0, area.x1 - placement.x, placement.x - area.x2) +
        Math.max(0, area.y1 - placement.y, placement.y - area.y2);
      if (d > 3) continue;
      area.monsters.forEach((s, i) => {
        const m = monsters.get(s.monster);
        if (m && names.includes(norm(m.name))) slots.push({area, i, m});
      });
    }
    if (slots.length > 1 && !ALL_SLOTS.has(npcId)) slots.splice(1);
    if (!slots.length) {
      console.log(`map ${mapId}: ${npc.name} has no monster body nearby, skipped`);
      failures++;
      continue;
    }
    // Where the sprite goes: the NPC's tile, or the nearest plain floor tile.
    let spot = null;
    taken.delete(`${placement.x},${placement.y}`);
    for (let r = 0; r <= 6 && !spot; r++)
      for (let dy = -r; dy <= r && !spot; dy++)
        for (let dx = -r; dx <= r && !spot; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = placement.x + dx,
            y = placement.y + dy;
          if (plain(x, y)) spot = {x, y};
        }
    if (!spot) {
      console.log(`map ${mapId}: no floor near ${npc.name}, skipped`);
      failures++;
      continue;
    }
    const sprite = slots[0].m.sprite,
      p = packed(spot.x, spot.y);
    const t = p.c.tiles[p.i];
    t[6] = 18;
    t[7] = sprite & 255;
    t[8] = sprite >> 8;
    t[9] = 1;
    t[10] = 0;
    t[11] = 1; // facing down, frame 0; attribute 2: Wall
    changed.set(`${p.c.x},${p.c.y}`, p.c);
    const moved = spot.x !== placement.x || spot.y !== placement.y;
    Object.assign(placement, spot);
    taken.add(`${spot.x},${spot.y}`);
    for (const {area, i} of slots) area.monsters[i] = {...area.monsters[i], monster: 0};
    console.log(
      `map ${mapId} (${map.name}): ${npc.name} → sprite ${sprite} at (${spot.x}, ${spot.y})${moved ? ' (moved off a wall/attribute)' : ''}; removed ${slots.map(s => `${s.m.name} from area ${s.area.id} slot ${s.i}`).join(', ')}`,
    );
  }
  if (!changed.size) continue;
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
console.log(
  apply
    ? failures
      ? `Done with ${failures} problem(s).`
      : 'Done.'
    : 'Dry run: nothing saved (add --apply).',
);
process.exit(failures ? 1 : 0);
