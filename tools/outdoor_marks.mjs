// The outdoor parts of indoor zones follow the day (the Outdoor attribute, 22, in a tile's second
// attribute slot; tools/indoor_fix.mjs marked only grass and two path tiles). Here the outdoor
// ground is followed from what is clearly outside - a tile beside an outdoor zone or a tile
// already marked - (never through walls) across natural ground (grass, dirt, sand, snow, roads, water and its
// shores), plus one ring of rock or cave floor where that ground meets it. Building floors
// (wood, carpet, stone slabs) stop it, so a building's rooms stay indoors; it never crosses a
// whole cave. Left out, as in indoor_fix: always-dark zones and zones named as inside (cave,
// underground, cellar, dungeon...). Only tiles with a free second attribute slot are marked.
//
//   node tools/outdoor_marks.mjs --save <sessions.json> [--map M ...] [--apply]
// Without --map: every map. Without --apply it only prints the plan. Run with the server stopped.
import {createServer} from '../server.mjs';

const args = process.argv.slice(2),
  flag = n => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : null;
  };
const saveFile = flag('--save'),
  apply = args.includes('--apply');
const only = args.flatMap((a, i) => (a === '--map' ? [Number(args[i + 1])] : []));
if (!saveFile) {
  console.error('Usage: node tools/outdoor_marks.mjs --save <sessions.json> [--map M ...] [--apply]');
  process.exit(2);
}
const INSIDE =
  /\b(indoor|indoors|inside|cave|caves|cavern|underground|basement|cellar|dungeon|mine|mines|crypt|tomb|tombs)\b/i;
const BUILDING =
  /\b(room|rooms|house|cabin|shack|hall|lobby|inn|shop|shoppe|store|tavern|chamber|bedroom|kitchen|library|study|office|vault|attic|hut|cottage|smithy|armou?ry|bank|temple|church|chapel|castle|keep|fort|tower|guild)\b/i;
const range = (a, b) => Array.from({length: b - a + 1}, (_, i) => a + i);
const GRASS = new Set(range(568, 595));
const NATURAL = new Set([
  ...GRASS,
  1738,
  33,
  1098,
  30,
  1394,
  1395,
  1396,
  1397,
  1401,
  1402,
  1404,
  672,
  665,
  42,
  770,
  10,
  ...range(1, 21),
  28,
  ...range(554, 567),
]);
const EDGE = new Set([154, 0, 717, 718, 719, 720, 723, 724, 725, 726, 733, 734]);
const OUTDOOR = 22;

const server = await createServer({joinGame: false, exposeInternals: true, saveFile});
const {maps} = server.internals;
let total = 0,
  failures = 0;
for (const [id] of maps) {
  if (only.length && !only.includes(id)) continue;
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
  const zoneAt = (x, y) => {
    let f = null;
    for (const z of r.zones)
      if (z.x1 <= x && x <= z.x2 && z.y1 <= y && y <= z.y2 && z.flags !== null && z.flags !== undefined)
        f = z;
    return f;
  };
  // A zone mostly of natural ground (60%+) not named as a building is likely an outdoor area
  // flagged indoors by mistake: left for a person to decide (listed), as indoor_fix does.
  const share = new Map(),
    odd = new Set();
  const natural = z => {
    if (!share.has(z)) {
      let a = 0,
        g = 0;
      for (let y = z.y1; y <= z.y2; y++)
        for (let x = z.x1; x <= z.x2; x++) {
          const t = T.get(`${x},${y}`);
          if (t) {
            a++;
            if (NATURAL.has(t[0])) g++;
          }
        }
      share.set(z, a ? g / a : 0);
    }
    return share.get(z);
  };
  const indoor = (x, y) => {
    const z = zoneAt(x, y);
    if (!z || !(z.flags & 2) || z.flags & 4 || INSIDE.test(z.name ?? '')) return false;
    if (natural(z) >= 0.6 && !BUILDING.test(z.name ?? '')) {
      odd.add(z.name ?? `zone ${z.id}`);
      return false;
    }
    return true;
  };
  const outdoorZone = (x, y) => {
    const z = zoneAt(x, y);
    return !z || !(z.flags & 6);
  };
  const marked = t => t[11] === OUTDOOR || t[6] === OUTDOOR;
  // Grass inside a zone named as a hut or house is its floor (Chief's Hut): not a start.
  const enclosed = (x, y) => /\b(hut|house|cabin|shack|cottage|room)\b/i.test(zoneAt(x, y)?.name ?? '');
  const seen = new Set(),
    queue = [];
  for (const [k, t] of T) {
    const [x, y] = k.split(',').map(Number);
    if (!indoor(x, y) || !NATURAL.has(t[0])) continue;
    if (t[6] === 1) continue; // walls stop it (a grass-floored hut stays indoors)
    if (
      (GRASS.has(t[0]) && !enclosed(x, y)) ||
      marked(t) ||
      [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => T.has(`${x + dx},${y + dy}`) && outdoorZone(x + dx, y + dy))
    ) {
      seen.add(k);
      queue.push(k);
    }
  }
  while (queue.length) {
    const [x, y] = queue.pop().split(',').map(Number);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const n = `${x + dx},${y + dy}`,
        u = T.get(n);
      if (!u || seen.has(n) || u[6] === 1 || !indoor(x + dx, y + dy) || !NATURAL.has(u[0])) continue;
      seen.add(n);
      queue.push(n);
    }
  }
  // one ring of rock / cave floor / bare ground beside it (cliffs and dark ground at the edges)
  for (const k of [...seen]) {
    const [x, y] = k.split(',').map(Number);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const n = `${x + dx},${y + dy}`,
        u = T.get(n);
      if (u && !seen.has(n) && indoor(x + dx, y + dy) && EDGE.has(u[0])) seen.add(n);
    }
  }
  const changed = new Map();
  let n = 0;
  for (const k of seen) {
    const t = T.get(k);
    if (marked(t) || t[11] !== 0) continue;
    t[11] = OUTDOOR;
    changed.set(`${C.get(k).x},${C.get(k).y}`, C.get(k));
    n++;
  }
  if (odd.size)
    console.log(
      `map ${id} (${r.name}): left alone (mostly outdoor ground, flagged indoors): ${[...odd].join('; ')}`,
    );
  if (!n) continue;
  total += n;
  console.log(`map ${id} (${r.name}): ${n} outdoor tile(s) marked`);
  if (apply) {
    try {
      server.internals.saveContent('maps', id, {
        id,
        name: r.name,
        width: r.width,
        height: r.height,
        zones: r.zones,
        npcs: r.npcs,
        spawns: r.spawns,
        edges: r.edges,
        chunks: [...changed.values()],
      });
    } catch (error) {
      console.log(`  NOT saved: ${error.message}`);
      failures++;
    }
  }
}
console.log(
  `${total} tile(s).`,
  apply ? (failures ? `${failures} map(s) failed.` : 'Done.') : 'Dry run: nothing saved (add --apply).',
);
process.exit(failures ? 1 : 0);
