// Indoor maps:
//  1. Zones named as rooms or buildings (room, house, cabin, shop, hall, vault, basement,
//     chamber, office…) that are not flagged Indoors (zone Flags bit 1) get the flag, on maps of
//     their own (not the merged Overworld, where buildings are seen from outside).
//  2. In indoor zones the outside of the building follows the day like Garad's Fine Arms: grass
//     (and path tiles 33/1098 touching it) gets the Outdoor attribute (22) in its second slot
//     (where that slot is free), which the lighting reads as outdoor light. Left out: always-dark
//     zones, zones named as inside (indoor, inside, cave, underground, basement, cellar, dungeon),
//     and zones mostly of grass (60%+) not named as buildings (an outdoor area flagged indoors,
//     listed for a person to decide); a shop or house with a big yard is still marked.
//
//   node tools/indoor_fix.mjs --save <sessions.json> [--apply]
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
  console.error('Usage: node tools/indoor_fix.mjs --save <sessions.json> [--apply]');
  process.exit(2);
}
const BUILDING =
  /\b(room|rooms|house|cabin|shack|hall|lobby|inn|shop|shoppe|store|tavern|cellar|basement|chamber|bedroom|kitchen|library|study|office|vault|attic|hut|cottage|smithy|armou?ry|bank|temple|church|chapel)\b/i;
const INSIDE = /\b(indoor|indoors|inside|cave|caves|cavern|underground|basement|cellar|dungeon)\b/i;
const GRASS = g => g >= 568 && g <= 595,
  PATH = new Set([33, 1098]);
const WORLD = 1;

const server = await createServer({joinGame: false, exposeInternals: true, saveFile});
const {maps} = server.internals;
let flagged = 0,
  marked = 0,
  failures = 0;
const outdoorish = [];
for (const [id] of maps) {
  const r = server.internals.packMap(id);
  if (!r?.zones?.length || !r.chunks?.length) continue;
  const T = new Map(),
    C = new Map();
  for (const c of r.chunks)
    c.tiles.forEach((t, i) => {
      const k = `${c.x * 12 + (i % 12)},${c.y * 12 + Math.floor(i / 12)}`;
      T.set(k, t);
      C.set(k, c);
    });
  let zoneChanged = false;
  if (id !== WORLD)
    for (const z of r.zones) {
      if (z.flags === null || z.flags & 6 || !BUILDING.test(z.name ?? '')) continue;
      z.flags |= 2;
      zoneChanged = true;
      flagged++;
      console.log(`map ${id} (${r.name}): zone ${z.id} "${z.name}" flagged Indoors`);
    }
  // The zone that decides a tile's flags: the topmost one setting them.
  const zoneAt = (x, y) => {
    let found = null;
    for (const z of r.zones)
      if (z.x1 <= x && x <= z.x2 && z.y1 <= y && y <= z.y2 && z.flags !== null && z.flags !== undefined)
        found = z;
    return found;
  };
  const share = new Map();
  const changed = new Map();
  let n = 0;
  const candidate = k => {
    const [x, y] = k.split(',').map(Number),
      z = zoneAt(x, y);
    if (!z || !(z.flags & 2) || z.flags & 4 || INSIDE.test(z.name ?? '')) return null;
    if (!share.has(z)) {
      let g = 0,
        a = 0;
      for (let yy = z.y1; yy <= z.y2; yy++)
        for (let xx = z.x1; xx <= z.x2; xx++) {
          const t = T.get(`${xx},${yy}`);
          if (t) {
            a++;
            if (GRASS(t[0])) g++;
          }
        }
      share.set(z, a ? g / a : 0);
    }
    return share.get(z) >= 0.6 && !BUILDING.test(z.name ?? '') ? (outdoorish.push(`${id}:${z.id}`), null) : z;
  };
  const mark = (k, t) => {
    t[11] = 22;
    changed.set(`${C.get(k).x},${C.get(k).y}`, C.get(k));
    n++;
  };
  for (const [k, t] of T) if (GRASS(t[0]) && t[11] === 0 && t[6] !== 22 && candidate(k)) mark(k, t);
  // Paths touching marked grass (the walk around the building).
  for (const [k, t] of T) {
    if (!PATH.has(t[0]) || t[11] !== 0 || t[6] === 22 || !candidate(k)) continue;
    const [x, y] = k.split(',').map(Number);
    if (
      [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => T.get(`${x + dx},${y + dy}`)?.[11] === 22)
    )
      mark(k, t);
  }
  if (n) {
    marked += n;
    console.log(`map ${id} (${r.name}): ${n} outside tile(s) marked Outdoor`);
  }
  if (apply && (n || zoneChanged)) {
    const edit = {
      id,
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
      server.internals.saveContent('maps', id, edit);
    } catch (error) {
      console.log(`  NOT saved: ${error.message}`);
      failures++;
    }
  }
}
const odd = [...new Set(outdoorish)];
if (odd.length)
  console.log(
    `Mostly grass but flagged Indoors (left alone; maybe meant to be outdoors): ${odd
      .map(k => {
        const [m, z] = k.split(':').map(Number);
        const r = server.internals.packMap(m);
        return `${r.name} / ${r.zones.find(x => x.id === z)?.name}`;
      })
      .join('; ')}`,
  );
console.log(
  `${flagged} zone(s) flagged Indoors; ${marked} tile(s) marked Outdoor.`,
  apply ? (failures ? `${failures} map(s) failed.` : 'Done.') : 'Dry run: nothing saved (add --apply).',
);
process.exit(failures ? 1 : 0);
