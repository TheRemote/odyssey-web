// Banks where water or lava meets land with a hard straight seam, from the map makers' own pieces
// (learnt from how they edge these elsewhere):
//   water: the water tile's ground becomes the land beside it and it gets a water piece whose
//          bank faces that land (the bank's see-through side shows ground, not water) - land to the north 3,
//          south 17, east 11, west 9; land on two sides 2 (north+west), 4 (north+east),
//          16 (south+west), 18 (south+east); where a bank turns (land only at a diagonal) the
//          corner pieces 563 (north-west), 562 (north-east), 556 (south-west), 555 (south-east).
//   rock:  floor or water (--base) beside rock (--land): the map makers' rock edges (crest,
//          overhang, sides, corners), on the floor/water tile.
//   kerb:  lava beside stone floor gets the map makers' low stone kerb on that side: north 271,
//          east 243, south 502, west 244 (background 1; a second side in foreground 1).
//   grass: a road or dirt tile (--base) beside grass (--land) gets the grass edge on that side,
//          the map makers' own: north 40, east 32, south 26, west 34 (two sides: both, in ground 2
//          and background 1); grass only at a diagonal: north-east 39, north-west 41,
//          south-east 25, south-west 27.
//   sand:  a grass tile (--base) beside sand (--land) gets the map makers' sand edge in its
//          background: north 37, east 29, south 23, west 31; two sides 371 (NE), 370 (NW),
//          377 (SW), 378 (SE); only a diagonal 36 (NE), 22 (SE), 38 (NW), 24 (SW).
//   crest: water with rock (--land) just south gets the mountain crest the map makers use on
//          every rock edge (1:84,113): background 1 711, foreground 1 710/711/712.
//   lava:  the lava tile gets the dark dirt bank on the side facing the land - north 1080,
//          east 1072, south 1066, west 1074 (two sides: both, in its two overlay layers).
//          (The inner corner pieces 1079/1081 left dark speckles in the lava: not used.)
// (The Outdoor marker, attribute 22 in the second slot, is only a lighting flag: allowed.)
// Only overlays are added (ground and attributes stay, so nothing changes in play), only on water
// or lava tiles with a free overlay layer (planks, fishing spot pieces and earlier edges keep
// theirs), and only against the land grounds given (--land), inside --rect if given.
//
//   node tools/terrain_edges.mjs --save <sessions.json> --map M --kind water|lava --land 718,42
//        [--rect x1,y1,x2,y2] [--apply]
// Without --apply it only prints the plan. Run it with the game server stopped.
import {readFileSync} from 'node:fs';
import {createServer} from '../server.mjs';

const args = process.argv.slice(2),
  flag = n => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : null;
  };
const saveFile = flag('--save'),
  mapId = Number(flag('--map')),
  kind = flag('--kind'),
  apply = args.includes('--apply');
const land = new Set((flag('--land') ?? '').split(',').filter(Boolean).map(Number));
const rect = flag('--rect')?.split(',').map(Number) ?? null;
const baseArg = (flag('--base') ?? '').split(',').filter(Boolean).map(Number);
// --clear x,y[;x,y]: take a water piece off those tiles first (a corner piece laid on walkable
// land where the shore already turns, which made a square pool in the beach).
const clearAt = (flag('--clear') ?? '')
  .split(';')
  .filter(Boolean)
  .map(p => p.split(',').map(Number));
if (
  !saveFile ||
  !Number.isInteger(mapId) ||
  !['water', 'lava', 'crest', 'rock', 'kerb', 'grass', 'sand'].includes(kind) ||
  !land.size ||
  [...land].some(v => !Number.isInteger(v)) ||
  (rect && (rect.length !== 4 || rect.some(v => !Number.isInteger(v))))
) {
  console.error(
    'Usage: node tools/terrain_edges.mjs --save <sessions.json> --map M --kind water|lava|crest|rock|kerb|grass|sand --land g1,g2 [--base g1,g2] [--rect x1,y1,x2,y2] [--apply]',
  );
  process.exit(2);
}

const BASE = baseArg.length
  ? new Set(baseArg)
  : ['lava', 'kerb'].includes(kind)
    ? new Set([182, 1173])
    : new Set([10]);
const SIDE =
  kind === 'sand'
    ? {N: 37, E: 29, S: 23, W: 31}
    : kind === 'grass'
      ? {N: 40, E: 32, S: 26, W: 34}
      : kind === 'water'
        ? {N: 3, S: 17, E: 11, W: 9}
        : kind === 'kerb'
          ? {N: 271, E: 243, S: 502, W: 244}
          : {N: 1080, E: 1072, S: 1066, W: 1074};
const CORNER2 =
  kind === 'water'
    ? {NW: 2, NE: 4, SW: 16, SE: 18}
    : kind === 'sand'
      ? {NE: 371, NW: 370, SW: 377, SE: 378}
      : null; // two sides, one piece
// Inner corners (land only at a diagonal, where a bank turns): the map makers' corner pieces for
// water - north-west 563, north-east 562, south-west 556, south-east 555. (For lava the diagonal
// pieces left speckles: sides only.)
const INNER =
  kind === 'sand'
    ? {NE: 36, SE: 22, NW: 38, SW: 24}
    : kind === 'water'
      ? {NW: 563, NE: 562, SW: 556, SE: 555}
      : kind === 'grass'
        ? {NE: 39, NW: 41, SE: 25, SW: 27}
        : null;

const server = await createServer({joinGame: false, exposeInternals: true, saveFile});
const r = server.internals.packMap(mapId);
if (!r) {
  console.error(`map ${mapId}: not found`);
  process.exit(1);
}
const T = new Map(),
  C = new Map();
for (const c of r.chunks)
  c.tiles.forEach((t, i) => {
    const k = `${c.x * 12 + (i % 12)},${c.y * 12 + Math.floor(i / 12)}`;
    T.set(k, t);
    C.set(k, c);
  });
const at = (x, y) => T.get(`${x},${y}`);
// (a tile showing a water piece over land ground is still water, not land)
// (a tile showing any water piece, in any layer, is water, not land)
const WET = new Set([
  ...Array.from({length: 21}, (_, i) => i + 1),
  28,
  ...Array.from({length: 14}, (_, i) => i + 554),
]);
const isLand = (x, y) => {
  const t = at(x, y);
  return !!t && land.has(t[0]) && ![1, 2, 3, 4, 5].some(i => WET.has(t[i]));
}; // any layer (water is sometimes painted in the foreground)
const inRect = (x, y) => !rect || (x >= rect[0] && x <= rect[2] && y >= rect[1] && y <= rect[3]);
const changed = new Map();
let tiles = 0,
  pieces = 0,
  grounded = 0,
  undone = 0;
const set = (x, y, layer, v) => {
  const k = `${x},${y}`;
  at(x, y)[layer] = v;
  changed.set(`${C.get(k).x},${C.get(k).y}`, C.get(k));
  pieces++;
};
for (const [cx, cy] of clearAt) {
  const t = T.get(`${cx},${cy}`);
  if (t)
    for (const L of [1, 2])
      if ([2, 4, 16, 18, 3, 17, 9, 11].includes(t[L])) {
        set(cx, cy, L, 0);
        undone++;
        pieces--;
      }
}
const WATER_PIECES = new Set([3, 17, 11, 9, 2, 4, 16, 18, 563, 562, 556, 555]);
// The land a water piece's bank lies on (its see-through side shows the ground beneath): the water
// tile's ground becomes that land, the piece stays above it (still water for the shimmer; the
// tile's attributes are unchanged). Also mends water tiles given a piece over bare water.
const landBeside = (x, y, piece) => {
  const dirs =
    {
      3: [[0, -1]],
      17: [[0, 1]],
      11: [[1, 0]],
      9: [[-1, 0]],
      2: [
        [0, -1],
        [-1, 0],
      ],
      4: [
        [0, -1],
        [1, 0],
      ],
      16: [
        [0, 1],
        [-1, 0],
      ],
      18: [
        [0, 1],
        [1, 0],
      ],
      563: [[-1, -1]],
      562: [[1, -1]],
      556: [[-1, 1]],
      555: [[1, 1]],
    }[piece] ?? [];
  for (const [dx, dy] of dirs) if (isLand(x + dx, y + dy)) return at(x + dx, y + dy)[0];
  return null;
};
// Repair: a water tile this tool gave land ground and a bank (its ground was water in the
// original map, data/game/maps) whose bank does not face real land after all goes back to plain
// water (an earlier run took the map makers' own water-over-floor for land).
let reverted = 0;
if (kind === 'water') {
  let original = null;
  try {
    const o = JSON.parse(
      readFileSync(
        new URL(`../data/game/maps/map_${String(mapId).padStart(4, '0')}.json`, import.meta.url),
        'utf8',
      ),
    );
    original = new Map();
    for (const c of o.chunks ?? [])
      c.tiles.forEach((t, i) => original.set(`${c.x * 12 + (i % 12)},${c.y * 12 + Math.floor(i / 12)}`, t));
  } catch {}
  if (original)
    for (const [k, t] of T) {
      const [x, y] = k.split(',').map(Number),
        o = original.get(k);
      if (!inRect(x, y) || !o || !BASE.has(o[0]) || o[1] || BASE.has(t[0]) || !WATER_PIECES.has(t[1]) || t[2])
        continue;
      if (landBeside(x, y, t[1]) === null) {
        set(x, y, 0, o[0]);
        set(x, y, 1, 0);
        pieces -= 2;
        reverted++;
      }
    }
}
if (kind === 'water')
  for (const [k, t] of T) {
    const [x, y] = k.split(',').map(Number);
    if (!inRect(x, y) || !BASE.has(t[0]) || !WATER_PIECES.has(t[1]) || t[2]) continue;
    const g = landBeside(x, y, t[1]);
    if (g !== null) {
      set(x, y, 0, g);
      grounded++;
      pieces--;
    }
  }
// The mountain crest (as the map makers edge rock everywhere, e.g. 1:84,113): water with rock just
// south gets the crest in background 1 (711) and its top in foreground 1 (710/711/712 along the
// row); an earlier shore piece there is taken off.
if (kind === 'crest') {
  const TOPS = [711, 711, 712, 710];
  for (const [k, t] of T) {
    const [x, y] = k.split(',').map(Number);
    if (
      !inRect(x, y) ||
      !BASE.has(t[0]) ||
      ![0, 1].includes(t[6]) ||
      (t[11] && t[11] !== 22) ||
      !isLand(x, y + 1)
    )
      continue;
    if (WATER_PIECES.has(t[1]) && !t[2]) {
      set(x, y, 1, 0);
      undone++;
      pieces--;
    }
    if (t[1] || t[2] || t[4]) continue;
    set(x, y, 2, 711);
    set(x, y, 4, TOPS[((x * 7) ^ (y * 13)) % TOPS.length]);
    tiles++;
  }
}
// The piece a water tile at (x, y) wants for the land around it: one side, two sides (corner),
// or only a diagonal (where a bank turns); null for none or an odd shape.
const wantAt = (x, y) => {
  const N = isLand(x, y - 1),
    S = isLand(x, y + 1),
    E = isLand(x + 1, y),
    W = isLand(x - 1, y),
    n = [N, S, E, W].filter(Boolean).length;
  if (n === 1) return SIDE[N ? 'N' : S ? 'S' : E ? 'E' : 'W'];
  if (n === 2 && !(N && S) && !(E && W)) return CORNER2?.[(N ? 'N' : 'S') + (W ? 'W' : 'E')] ?? null;
  if (n === 0 && INNER) {
    const d = [
      ['NE', 1, -1],
      ['NW', -1, -1],
      ['SE', 1, 1],
      ['SW', -1, 1],
    ].filter(([, dx, dy]) => isLand(x + dx, y + dy));
    return d.length === 1 ? INNER[d[0][0]] : null;
  }
  return null;
};
// Reconcile: a bank tile (land ground, a water piece in one layer) whose piece doesn't match the
// land around it - a straight bank where it should turn a corner - gets the matching piece
// (the map makers' own banks too, where they missed a corner).
let reconciled = 0;
// (opt-in, --reconcile: it judges land only from --land, so a bank facing a road or a wall not
// listed would be 'corrected' wrongly)
if (kind === 'water' && args.includes('--reconcile'))
  for (const [k, t] of T) {
    const [x, y] = k.split(',').map(Number);
    if (!inRect(x, y) || !land.has(t[0]) || ![0, 1].includes(t[6]) || (t[11] && t[11] !== 22)) continue;
    const L = WATER_PIECES.has(t[1]) && !WET.has(t[2]) ? 1 : WATER_PIECES.has(t[2]) && !WET.has(t[1]) ? 2 : 0;
    if (!L) continue;
    const q = wantAt(x, y);
    if (q !== null && q !== t[L]) {
      set(x, y, L, q);
      reconciled++;
    }
  }
// Rock edges (the map makers' own, on the floor or water tile beside the rock; learnt from how
// they edge rock everywhere): rock south 711 crest (foreground; 710/712 along the row), north the
// overhang 732 (background), east 740, west 741 (foreground); two sides: east+south 710,
// south+west 712, north+east 732+740, north+west 732+744; only a diagonal: north-east 743,
// north-west 751 (background), south-east 740, south-west 741 (foreground).
// --unbank (with rock): a water bank this tool laid earlier (the tile was water in the original
// map) whose bank faces rock - a floor tile carrying rock overlays, or rock ground - goes back to
// the original water tile first; the rock edges below then go on it.
if (kind === 'rock' && args.includes('--unbank')) {
  const ROCKY = new Set([
    710, 711, 712, 717, 718, 719, 720, 723, 724, 725, 726, 733, 734, 732, 767, 768, 740, 741, 744, 748, 751,
    743,
  ]);
  const FACE = {
    3: [[0, -1]],
    17: [[0, 1]],
    11: [[1, 0]],
    9: [[-1, 0]],
    2: [
      [0, -1],
      [-1, 0],
    ],
    4: [
      [0, -1],
      [1, 0],
    ],
    16: [
      [0, 1],
      [-1, 0],
    ],
    18: [
      [0, 1],
      [1, 0],
    ],
    563: [[-1, -1]],
    562: [[1, -1]],
    556: [[-1, 1]],
    555: [[1, 1]],
  };
  let original = null;
  try {
    const o = JSON.parse(
      readFileSync(
        new URL(`../data/game/maps/map_${String(mapId).padStart(4, '0')}.json`, import.meta.url),
        'utf8',
      ),
    );
    original = new Map();
    for (const c of o.chunks ?? [])
      c.tiles.forEach((t, i) => original.set(`${c.x * 12 + (i % 12)},${c.y * 12 + Math.floor(i / 12)}`, t));
  } catch {}
  const rocky = u => !!u && (land.has(u[0]) || [1, 2, 3, 4, 5].some(i => ROCKY.has(u[i])));
  const back = [];
  if (original)
    for (const [k, t] of T) {
      const [x, y] = k.split(',').map(Number),
        o = original.get(k);
      if (!inRect(x, y) || !o || !BASE.has(o[0]) || BASE.has(t[0]) || !FACE[t[1]]) continue;
      if (FACE[t[1]].some(([dx, dy]) => rocky(at(x + dx, y + dy)))) back.push([x, y, o]);
    }
  for (const [x, y, o] of back) {
    for (let L = 0; L <= 5; L++) if (at(x, y)[L] !== o[L]) set(x, y, L, o[L]);
    undone++;
  }
}
if (kind === 'rock') {
  const CREST = [711, 711, 712, 710];
  for (const [k, t] of T) {
    const [x, y] = k.split(',').map(Number);
    if (
      !inRect(x, y) ||
      !BASE.has(t[0]) ||
      t[2] ||
      t[3] ||
      t[4] ||
      t[5] ||
      ![0, 1].includes(t[6]) ||
      (t[11] && t[11] !== 22)
    )
      continue;
    // rock: rock ground, or a floor tile drawn as rock (a rock body or crest piece over it)
    const ROCKISH = new Set([710, 711, 712, 717, 718, 719, 720, 723, 724, 725, 726, 733, 734]);
    const r = (dx, dy) => {
        const u = at(x + dx, y + dy);
        return isLand(x + dx, y + dy) || (!!u && !BASE.has(u[0]) && [2, 4].some(i => ROCKISH.has(u[i])));
      },
      N = r(0, -1),
      E = r(1, 0),
      S = r(0, 1),
      Wd = r(-1, 0),
      key = [N && 'N', E && 'E', S && 'S', Wd && 'W'].filter(Boolean).join('');
    let bg = 0,
      fg = 0;
    switch (key) {
      case 'S':
        fg = CREST[((x * 7) ^ (y * 13)) % CREST.length];
        break;
      case 'N':
        bg = 732;
        break;
      case 'E':
        fg = 740;
        break;
      case 'W':
        fg = 741;
        break;
      case 'ES':
        fg = 710;
        break;
      case 'SW':
        fg = 712;
        break;
      case 'NE':
        bg = 732;
        fg = 740;
        break;
      case 'NW':
        bg = 732;
        fg = 744;
        break;
      case '': {
        const d = [
          ['NE', 1, -1],
          ['NW', -1, -1],
          ['SE', 1, 1],
          ['SW', -1, 1],
        ].filter(([, dx, dy]) => r(dx, dy));
        if (d.length === 1)
          ({
            NE: () => {
              bg = 743;
            },
            NW: () => {
              bg = 751;
            },
            SE: () => {
              fg = 740;
            },
            SW: () => {
              fg = 741;
            },
          })[d[0][0]]();
        break;
      }
    }
    if (!bg && !fg) continue;
    if (bg) set(x, y, 2, bg);
    if (fg) set(x, y, 4, fg);
    tiles++;
  }
}
if (kind !== 'crest' && kind !== 'rock')
  for (const [k, t] of T) {
    const [x, y] = k.split(',').map(Number);
    // a plain water/lava tile (no attribute other than a wall or none; none in the second slot) with
    // both overlay layers free
    if (!inRect(x, y) || !BASE.has(t[0]) || t[1] || t[2] || ![0, 1].includes(t[6]) || (t[11] && t[11] !== 22))
      continue;
    const N = isLand(x, y - 1),
      S = isLand(x, y + 1),
      E = isLand(x + 1, y),
      W = isLand(x - 1, y);
    const sides = [N && 'N', S && 'S', E && 'E', W && 'W'].filter(Boolean);
    let want = [];
    if (sides.length === 1) want = [SIDE[sides[0]]];
    else if (sides.length === 2 && !(N && S) && !(E && W)) {
      const key = (N ? 'N' : 'S') + (W ? 'W' : 'E');
      want = CORNER2 ? [CORNER2[key]] : [SIDE[key[0]], SIDE[key[1]]];
    } else if (sides.length === 0 && INNER) {
      const diag = [
        ['NE', 1, -1],
        ['NW', -1, -1],
        ['SE', 1, 1],
        ['SW', -1, 1],
      ].filter(([, dx, dy]) => isLand(x + dx, y + dy));
      if (diag.length === 1) want = [INNER[diag[0][0]]];
    }
    if (!want.length) continue;
    if (kind === 'water') {
      const g = landBeside(x, y, want[0]);
      if (g === null) continue;
      set(x, y, 0, g);
      set(x, y, 1, want[0]);
      pieces--;
    } else if (kind === 'kerb') want.forEach((v, i) => set(x, y, i ? 4 : 2, v));
    else if (kind === 'sand') set(x, y, 2, want[0]);
    else want.forEach((v, i) => set(x, y, 1 + i, v));
    tiles++;
  }
console.log(
  `map ${mapId} (${r.name}): ${kind} against ground ${[...land].join('/')}${rect ? ` in ${rect.join(',')}` : ''}: ${tiles} tile(s), ${pieces} piece(s), ${grounded} bank(s) given ground beneath, ${undone} shore piece(s) taken off, ${reverted} wrong bank(s) undone, ${reconciled} bank(s) given the right corner; ${changed.size} chunk(s) changed.`,
);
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
