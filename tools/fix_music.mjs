// Silent zones that look like mistakes get the music around them:
//   - a zone with no music (0) beside a zone of the same name that has music, or whose
//     neighbours (three or more, sharing an edge) all play the same track, gets that track;
//   - a map with no music that walks (a map edge) into a map of the same name with music gets it.
// A zone's music is its own, else that of the zones below it ("inherit"). Only the music of the
// silent zone is set; whole-map base zones are not judged by their neighbours.
//
//   node tools/fix_music.mjs --save <sessions.json> [--apply]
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
  console.error('Usage: node tools/fix_music.mjs --save <sessions.json> [--apply]');
  process.exit(2);
}

const server = await createServer({joinGame: false, exposeInternals: true, saveFile});
const {maps} = server.internals;
const records = new Map();
for (const [id] of maps) {
  const r = server.internals.packMap(id);
  if (r?.zones?.length) records.set(id, r);
}
const effective = (zones, i) => {
  const z = zones[i];
  if (z.music !== null && z.music !== undefined) return z.music;
  const cx = Math.floor((z.x1 + z.x2) / 2),
    cy = Math.floor((z.y1 + z.y2) / 2);
  for (let j = i - 1; j >= 0; j--) {
    const y = zones[j];
    if (y.x1 <= cx && cx <= y.x2 && y.y1 <= cy && cy <= y.y2 && y.music !== null && y.music !== undefined)
      return y.music;
  }
  return 0;
};
const plan = new Map(); // mapId -> [{zone, music, why}]
const add = (mapId, zone, music, why) => {
  (plan.get(mapId) ?? plan.set(mapId, []).get(mapId)).push({zone, music, why});
};
for (const [id, r] of records) {
  const zones = r.zones,
    E = zones.map((_, i) => effective(zones, i));
  zones.forEach((z, i) => {
    if (E[i] !== 0 || (z.x2 - z.x1 + 1) * (z.y2 - z.y1 + 1) >= r.width * r.height) return;
    const nb = zones
      .map((y, j) => ({y, m: E[j], j}))
      .filter(
        ({y, j}) =>
          j !== i &&
          !(y.x1 <= z.x2 && y.x2 >= z.x1 && y.y1 <= z.y2 && y.y2 >= z.y1) &&
          ((y.x1 <= z.x2 + 1 && y.x2 >= z.x1 - 1 && y.y1 <= z.y2 && y.y2 >= z.y1) ||
            (y.y1 <= z.y2 + 1 && y.y2 >= z.y1 - 1 && y.x1 <= z.x2 && y.x2 >= z.x1)),
      );
    const same = nb.find(({y, m}) => m > 0 && y.name === z.name);
    if (same) {
      add(id, z, same.m, `a zone of the same name plays ${same.m}`);
      return;
    }
    const tracks = new Set(nb.map(n => n.m));
    if (nb.length >= 3 && tracks.size === 1 && nb[0].m > 0)
      add(id, z, nb[0].m, `all ${nb.length} neighbours play ${nb[0].m}`);
  });
}
for (const [id, r] of records) {
  if (effective(r.zones, 0) !== 0) continue;
  for (const e of r.edges ?? []) {
    const to = records.get(e.to?.map);
    if (to && to.name === r.name && effective(to.zones, 0) > 0) {
      add(
        id,
        r.zones[0],
        effective(to.zones, 0),
        `walks into map ${to.id} of the same name, which plays ${effective(to.zones, 0)}`,
      );
      break;
    }
  }
}
let total = 0,
  failures = 0;
for (const [id, list] of plan) {
  const r = records.get(id);
  for (const {zone, music, why} of list) {
    console.log(`map ${id} (${r.name}): zone ${zone.id} "${zone.name}" -> music ${music} (${why})`);
    zone.music = music;
    total++;
  }
  if (apply) {
    const edit = {
      id,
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
      server.internals.saveContent('maps', id, edit);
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
