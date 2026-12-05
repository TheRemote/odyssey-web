// The mountain body and its overhang trim come in three shades of the same picture: light (body
// 720, trim 732), middle (734, 767) and dark (733, 768). Maps mix them up: a pale light trim
// under middle or dark rock, or patches of two shades of body side by side.
//   1. Body: each connected area of these body tiles (4-way) that mixes shades takes the shade
//      most of its tiles have (only the ground layer changes; overlays and attributes stay).
//      Areas of one shade are left alone; --no-body skips this step.
//   2. Trim: every overhang trim (732/767/768, any layer) takes the shade of the body tile
//      directly above it (the rock it hangs from); a trim under other rock is left alone.
//
//   node tools/mountain_shades.mjs --save <sessions.json> --map M [--map M2 ...] [--no-body] [--tops] [--apply]
// Without --apply it only prints the plan. Run it with the game server stopped.
import {createServer} from '../server.mjs';

const args = process.argv.slice(2),
  flag = n => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : null;
  };
const saveFile = flag('--save'),
  apply = args.includes('--apply'),
  body = !args.includes('--no-body'),
  tops = args.includes('--tops');
const mapIds = args.flatMap((a, i) => (a === '--map' ? [Number(args[i + 1])] : []));
if (!saveFile || !mapIds.length || mapIds.some(n => !Number.isInteger(n))) {
  console.error(
    'Usage: node tools/mountain_shades.mjs --save <sessions.json> --map M [--map M2 ...] [--no-body] [--apply]',
  );
  process.exit(2);
}

const BODY = {720: 'light', 734: 'mid', 733: 'dark'},
  BODY_OF = {light: 720, mid: 734, dark: 733};
const TRIM = {732: 'light', 767: 'mid', 768: 'dark'},
  TRIM_OF = {light: 732, mid: 767, dark: 768};
const server = await createServer({joinGame: false, exposeInternals: true, saveFile});
let failures = 0;
for (const mapId of mapIds) {
  const r = server.internals.packMap(mapId);
  if (!r) {
    console.log(`map ${mapId}: not found`);
    continue;
  }
  const T = new Map(),
    C = new Map();
  for (const c of r.chunks)
    c.tiles.forEach((t, i) => {
      const k = `${c.x * 12 + (i % 12)},${c.y * 12 + Math.floor(i / 12)}`;
      T.set(k, t);
      C.set(k, c);
    });
  const changed = new Map();
  let bodies = 0,
    trims = 0,
    areas = 0;
  const set = (k, layer, v) => {
    T.get(k)[layer] = v;
    changed.set(`${C.get(k).x},${C.get(k).y}`, C.get(k));
  };
  if (body) {
    const seen = new Set();
    for (const [k, t] of T) {
      if (seen.has(k) || !BODY[t[0]]) continue;
      const area = [k],
        queue = [k];
      seen.add(k);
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
          if (u && BODY[u[0]] && !seen.has(n)) {
            seen.add(n);
            area.push(n);
            queue.push(n);
          }
        }
      }
      const count = {};
      for (const n of area) count[BODY[T.get(n)[0]]] = (count[BODY[T.get(n)[0]]] ?? 0) + 1;
      if (Object.keys(count).length < 2) continue;
      const main = Object.entries(count).sort((a, b) => b[1] - a[1])[0][0];
      areas++;
      for (const n of area)
        if (BODY[T.get(n)[0]] !== main) {
          set(n, 0, BODY_OF[main]);
          bodies++;
        }
    }
  }
  // --tops: a cliff face (a run of body tiles) set among the plain rock tops (717-726) takes the
  // light shade they are drawn with nearly everywhere (dark cliff faces in light rock stood out).
  if (tops) {
    const TOPS = new Set([717, 718, 719, 723, 724, 725, 726]),
      seen = new Set();
    for (const [k, t] of T) {
      if (seen.has(k) || !BODY[t[0]] || BODY[t[0]] === 'light') continue;
      const run = [k],
        q = [k];
      seen.add(k);
      while (q.length) {
        const [x, y] = q.pop().split(',').map(Number);
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const n = `${x + dx},${y + dy}`,
            u = T.get(n);
          if (u && BODY[u[0]] && BODY[u[0]] !== 'light' && !seen.has(n)) {
            seen.add(n);
            run.push(n);
            q.push(n);
          }
        }
      }
      let touch = 0,
        other = 0;
      for (const n of run) {
        const [x, y] = n.split(',').map(Number);
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const u = T.get(`${x + dx},${y + dy}`);
          if (!u) continue;
          if (TOPS.has(u[0])) touch++;
          else if (u[0] === 720) touch++;
          else if (!BODY[u[0]]) other++;
        }
      }
      if (!touch) continue;
      for (const n of run) {
        set(n, 0, 720);
        bodies++;
      }
      areas++;
    }
  }
  for (const [k, t] of T) {
    const [x, y] = k.split(',').map(Number),
      above = T.get(`${x},${y - 1}`),
      shade = above && BODY[above[0]];
    if (!shade) continue;
    for (let L = 1; L <= 5; L++)
      if (TRIM[t[L]] && TRIM[t[L]] !== shade) {
        set(k, L, TRIM_OF[shade]);
        trims++;
      }
  }
  console.log(
    `map ${mapId} (${r.name}): ${bodies} body tile(s) in ${areas} mixed area(s) evened, ${trims} trim(s) matched; ${changed.size} chunk(s) changed.`,
  );
  if (apply && changed.size) {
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
    } catch (error) {
      console.log(`  NOT saved: ${error.message}`);
      failures++;
    }
  }
}
if (!apply) console.log('Dry run: nothing saved (add --apply).');
process.exit(failures ? 1 : 0);
