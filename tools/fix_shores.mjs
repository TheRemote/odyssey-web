// Shorelines where land meets water with no shore tile: each such land tile gets the shore
// piece (background layer) that the finished shorelines use, chosen by which of its neighbours
// stay land, so straight edges, diagonal coasts and corners join up:
//   edges 3 (beach on top), 17 (bottom), 9 (left), 11 (right); outer corners 2, 4, 16, 18;
//   inner corners 555 (land to the bottom-right), 556 (bottom-left), 562 (top-right), 563 (top-left);
//   5 (a one-tile north-south channel), 10 (a tile with water all round).
// Only land of the given kinds next to plain water (ground 10, no overlay) with no overlay of
// its own is touched; anything that fits no piece stays as it is (listed). Attributes are not
// changed. Default kinds: grass and sand.
//
//   node tools/fix_shores.mjs --save <sessions.json> [--kinds grass,sand,rock] [--apply]
// Without --apply it only prints the plan. Run it with the game server stopped.
import {createServer} from '../server.mjs';

const args = process.argv.slice(2),
  flag = n => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : null;
  };
const saveFile = flag('--save'),
  apply = args.includes('--apply'),
  kinds = new Set(String(flag('--kinds') ?? 'grass,sand').split(','));
if (!saveFile) {
  console.error(
    'Usage: node tools/fix_shores.mjs --save <sessions.json> [--kinds grass,sand,rock] [--apply]',
  );
  process.exit(2);
}

// Water ground tiles (blue-dominant tiles of the sheet) and the shore pieces.
const WATER = new Set([10, 17, 142, 555, 556, 562, 563, 763, 765, 770, 772, 786, 787, 794]);
const SHORE = new Set([1, 2, 3, 4, 5, 9, 10, 11, 12, 16, 17, 18, 19, 555, 556, 562, 563]);
const kindOf = g =>
  g >= 568 && g <= 595
    ? 'grass'
    : [30, 1397, 1404].includes(g)
      ? 'sand'
      : [718, 154, 42, 35].includes(g)
        ? 'rock'
        : null;
const SIDE = {N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0]},
  DIAG = {'1,1': 555, '-1,1': 556, '1,-1': 562, '-1,-1': 563};
const PIECE = {N: 3, S: 17, W: 9, E: 11, NW: 2, NE: 4, SW: 16, SE: 18};

const server = await createServer({joinGame: false, exposeInternals: true, saveFile});
const {maps} = server.internals;
let total = 0,
  left = 0,
  failures = 0;
for (const [mapId] of maps) {
  const record = server.internals.packMap(mapId);
  if (!record?.chunks?.length) continue;
  const T = new Map(),
    at = (x, y) => T.get(`${x},${y}`);
  for (const c of record.chunks)
    c.tiles.forEach((t, i) =>
      T.set(`${c.x * 12 + (i % 12)},${c.y * 12 + Math.floor(i / 12)}`, {
        t,
        c,
        x: c.x * 12 + (i % 12),
        y: c.y * 12 + Math.floor(i / 12),
      }),
    );
  const plain = (x, y) => {
    const e = at(x, y);
    return e && e.t[0] === 10 && !e.t[1] && !e.t[2];
  };
  let cand = new Set();
  for (const [k, {t, x, y}] of T) {
    if (!kinds.has(kindOf(t[0])) || t[1] || t[2] || t[3]) continue;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++)
        if ((dx || dy) && plain(x + dx, y + dy)) {
          cand.add(k);
          dy = dx = 2;
        }
  }
  if (!cand.size) continue;
  const wet = (x, y) => {
    const k = `${x},${y}`;
    if (cand.has(k)) return true;
    const e = at(x, y);
    return !!e && (WATER.has(e.t[0]) || SHORE.has(e.t[1]) || SHORE.has(e.t[2]));
  };
  const choose = (x, y) => {
    const beach = Object.keys(SIDE)
      .filter(d => !wet(x + SIDE[d][0], y + SIDE[d][1]))
      .sort((a, b) => 'NSEW'.indexOf(a) - 'NSEW'.indexOf(b))
      .join('');
    const dry = Object.keys(DIAG).filter(k => {
      const [dx, dy] = k.split(',').map(Number);
      return !wet(x + dx, y + dy);
    });
    if (PIECE[beach]) {
      // The diagonals on its water side must be water too.
      const need = Object.keys(DIAG).filter(k => {
        const [dx, dy] = k.split(',').map(Number);
        return !beach
          .split('')
          .some(d => (SIDE[d][0] && SIDE[d][0] === dx) || (SIDE[d][1] && SIDE[d][1] === dy));
      });
      return need.every(k => !dry.includes(k)) ? PIECE[beach] : null;
    }
    if (beach === 'EW') return 5;
    if (!beach) return dry.length === 1 ? DIAG[dry[0]] : dry.length === 0 ? 10 : null;
    return null;
  };
  // Anything that fits no piece stays land; its neighbours' pieces are worked out again.
  for (;;) {
    const bad = [...cand].filter(k => {
      const [x, y] = k.split(',').map(Number);
      return choose(x, y) === null;
    });
    if (!bad.length) break;
    for (const k of bad) {
      cand.delete(k);
      left++;
    }
  }
  const changed = new Map();
  let n = 0;
  for (const k of cand) {
    const e = T.get(k),
      piece = choose(e.x, e.y);
    e.t[2] = piece;
    changed.set(`${e.c.x},${e.c.y}`, e.c);
    n++;
  }
  if (!n) continue;
  total += n;
  console.log(`map ${mapId} (${record.name}): ${n} shore tile(s)`);
  if (apply) {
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
    try {
      const {applied} = server.internals.saveContent('maps', mapId, edit);
      console.log(`  saved (${applied})`);
    } catch (error) {
      console.log(`  NOT saved: ${error.message}`);
      failures++;
    }
  }
}
console.log(
  `${total} tile(s) in all; ${left} left as they are (they fit no piece).`,
  apply ? (failures ? `${failures} map(s) failed.` : 'Done.') : 'Dry run: nothing saved (add --apply).',
);
process.exit(failures ? 1 : 0);
