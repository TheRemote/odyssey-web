// Undo overlay pieces added since a backup: on the maps given, a tile layer (background 1 /
// foreground 1 by default) that was empty in the backup and now holds one of the listed pieces
// goes back to empty. Nothing else changes. For taking back an edging pass that went wrong.
//
//   node tools/restore_layers.mjs --save <sessions.json> --backup <backup sessions-content.json>
//        --pieces 710,711,... [--layers 2,4] [--keep-on g1,g2] --map M [--map M2 ...] [--apply]
// Without --apply it only prints the plan. Run it with the game server stopped.
import {readFileSync} from 'node:fs';
import {createServer} from '../server.mjs';
const args = process.argv.slice(2),
  flag = n => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : null;
  };
const saveFile = flag('--save'),
  backupFile = flag('--backup'),
  apply = args.includes('--apply');
const pieces = new Set((flag('--pieces') ?? '').split(',').filter(Boolean).map(Number));
const layers = (flag('--layers') ?? '2,4').split(',').map(Number);
const keepOn = new Set((flag('--keep-on') ?? '').split(',').filter(Boolean).map(Number)); // grounds whose pieces stay
const mapIds = args.flatMap((a, i) => (a === '--map' ? [Number(args[i + 1])] : []));
if (!saveFile || !backupFile || !pieces.size || !mapIds.length) {
  console.error(
    'Usage: node tools/restore_layers.mjs --save S --backup B --pieces p1,p2 [--layers 2,4] --map M ... [--apply]',
  );
  process.exit(2);
}
const backup = JSON.parse(readFileSync(backupFile, 'utf8')).maps ?? {};
const server = await createServer({joinGame: false, exposeInternals: true, saveFile});
let total = 0,
  failures = 0;
for (const mapId of mapIds) {
  const r = server.internals.packMap(mapId),
    b = backup[String(mapId)];
  if (!r || !b?.chunks) {
    console.log(`map ${mapId}: no ${!r ? 'map' : 'backup of it'}`);
    continue;
  }
  const B = new Map();
  for (const c of b.chunks)
    c.tiles.forEach((t, i) => B.set(`${c.x * 12 + (i % 12)},${c.y * 12 + Math.floor(i / 12)}`, t));
  const changed = new Map();
  let n = 0;
  for (const c of r.chunks)
    c.tiles.forEach((t, i) => {
      const k = `${c.x * 12 + (i % 12)},${c.y * 12 + Math.floor(i / 12)}`,
        o = B.get(k);
      if (!o || keepOn.has(t[0])) return;
      for (const L of layers)
        if (pieces.has(t[L]) && o[L] === 0) {
          t[L] = 0;
          changed.set(`${c.x},${c.y}`, c);
          n++;
        }
    });
  if (!n) continue;
  total += n;
  console.log(`map ${mapId} (${r.name}): ${n} piece(s) taken back`);
  if (apply) {
    try {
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
    } catch (e) {
      console.log(`  NOT saved: ${e.message}`);
      failures++;
    }
  }
}
console.log(
  `${total} piece(s).`,
  apply ? (failures ? `${failures} map(s) failed.` : 'Done.') : 'Dry run: nothing saved (add --apply).',
);
process.exit(failures ? 1 : 0);
