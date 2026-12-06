// Map fixes (docs/map-editing-rules.md): what looks wrong across the world's maps, as proposals
// per area - the shared part of tools/map_fix.mjs and the inspector's Map fixes tab.
//
//   edge   a tile on an edge (beside another ground) drawn unlike the same situation everywhere
//          else - its pieces (ground2, bg1) missing or odd: the pieces the rest use. Learned from
//          the maps, so each tileset keeps its own edge set (ice, sand, rock, water).
//   gap    a 12x12 block never filled (black) beside drawn tiles: the nearest tile's ground
//   under  a shore piece over water ground (blue bleeding through its corner): the land's ground
//   stair  a shore drawn as a staircase (a corner piece repeating diagonally): reported only
//   hole   a small pocket of tiles with no graphic at all, inside drawn tiles: the ground around it
//   blink  a scenery piece alone on bg2 (an animation frame): moved to bg1
//
// Every proposal is for review: in trials many of each kind were not improvements (black squares
// on purpose, floors flashing on purpose), so nothing is applied without a look.
import {readFileSync} from 'node:fs';
const WATER = 10;
// The shore pieces: water with a bank facing the land (docs/map-editing-rules.md).
const SHORE = new Set([2, 3, 4, 9, 11, 16, 17, 18, 555, 556, 562, 563]);
// Tile graphics drawn on black (measured from assets/tiles_rsc.png): meant as overlays.
// (and how much of each one's outer edge is black: an object on black has black around it, a hole
// - a cave mouth, a pit - is black in the middle, framed by ground)
const BLACK_DATA = JSON.parse(readFileSync(new URL('./black-tiles.json', import.meta.url), 'utf8'));
const BLACK = new Map(Object.entries(BLACK_DATA.black).map(([k, v]) => [Number(k), v]));
const BLACK_BORDER = new Map(Object.entries(BLACK_DATA.border).map(([k, v]) => [Number(k), v]));
// Pieces that are mostly water (water-blue across 30%+ of the graphic, whichever set they belong
// to - channel and junction pieces too): a tile carrying one is water, not land.
const BLUE = new Map(Object.entries(BLACK_DATA.blue).map(([k, v]) => [Number(k), v]));
// (its ground too, at 60%+: a pond drawn with another water graphic as ground - City of Crendale)
const watery = n =>
  !!n &&
  ((BLUE.get(n.ground) ?? 0) >= 0.6 || [n.ground2, n.bg1, n.fg1, n.fg2].some(v => (BLUE.get(v) ?? 0) >= 0.3));
const index = m => {
  const T = new Map(m.tiles.map(t => [`${t.x},${t.y}`, t]));
  T.w = m.width;
  T.h = m.height;
  return T;
};
const drawn = t => !!(t.ground || t.ground2 || t.bg1 || t.bg2 || t.fg1 || t.fg2);

// maps: Map(id -> runtime map). only: a Set of map ids to look at (null: all). Returns proposals
// [{id, key, map, mapName, kind, fixable, review, box, center, tiles: [{x, y, changes}]}].
// What the scan learns from the whole world (how each situation is drawn, ground families, which
// pieces are edges...): about half its time, and the same after a one-map edit - so it can be kept
// (learned) and only the edited maps scanned again.
export function learnWorld(maps) {
  // How each edge situation is drawn across the world: for a tile on a boundary (a neighbour of
  // another ground), its ground and its 8 neighbours' grounds, and the pieces it carries
  // (ground2, bg1). Each tileset has its own set (ice shores use 790 / 758 on ground2, rock shores
  // 3 / 9 / 11 / 17 on bg1): learning them from the maps follows whichever the place uses.
  const ROUND = [
    [0, -1],
    [1, -1],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
  ];
  const situation = (T, t, sides = false) => {
    let edge = false;
    const around = ROUND.map(([dx, dy], i) => {
      if (sides && i % 2) return '-';
      let n = T.get(`${t.x + dx},${t.y + dy}`);
      // off the map's edge: what is drawn carries on, so mirror the tile across it
      if (!n && T.w) {
        const ox = t.x + dx < 0 || t.x + dx >= T.w,
          oy = t.y + dy < 0 || t.y + dy >= T.h;
        if (ox || oy) n = T.get(`${t.x + (ox ? -dx : dx)},${t.y + (oy ? -dy : dy)}`);
      }
      if (!n) return '?';
      if (n.ground === t.ground) return 's';
      edge = true;
      return n.ground;
    });
    return edge && !around.includes('?') ? `${sides ? 4 : 8}:${t.ground}|${around.join(',')}` : null;
  };
  const drawnAs = new Map();
  for (const [, m] of maps) {
    const T = index(m);
    for (const t of m.tiles) {
      if (t.bg2) continue;
      for (const k of [situation(T, t), situation(T, t, true)]) {
        if (!k) continue;
        const c = drawnAs.get(k) ?? new Map(),
          v = `${t.ground2},${t.bg1}`;
        c.set(v, (c.get(v) ?? 0) + 1);
        drawnAs.set(k, c);
      }
    }
  }
  // Which lands meet water with the shore set (water drawn with a bank): of the water tiles beside
  // a land, how many carry a shore piece. Grass and sand are; cliffs and ice are not (their own
  // pieces), so a shore is only drawn this way against lands the world draws it so.
  const banks = new Map();
  for (const [, m] of maps) {
    const T = index(m);
    for (const t of m.tiles) {
      const wet = t.ground === WATER || SHORE.has(t.bg1) || SHORE.has(t.ground2);
      if (!wet) continue;
      const lands = new Set();
      for (const [dx, dy] of [
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ]) {
        const n = T.get(`${t.x + dx},${t.y + dy}`);
        if (n && n.ground && n.ground !== WATER && !SHORE.has(n.bg1) && !SHORE.has(n.ground2))
          lands.add(n.ground);
      }
      for (const l of lands) {
        const e = banks.get(l) ?? {edged: 0, n: 0};
        e.n++;
        if (SHORE.has(t.bg1) || SHORE.has(t.ground2)) e.edged++;
        banks.set(l, e);
      }
    }
  }
  const banked = g => {
    const e = banks.get(g);
    return !!e && e.n >= 20 && e.edged >= 0.5 * e.n;
  };
  // Which tiles the world repeats along each axis (the same tile beside itself): a cliff edge over
  // water stacks up and down a face; a shore's rounded end is never set beside itself.
  const tileKey = t => `${t.ground},${t.ground2},${t.bg1},${t.bg2},${t.fg1},${t.fg2},${t.att}`;
  const repeats = {h: new Map(), v: new Map()},
    seenKey = new Map();
  for (const [, m] of maps) {
    const T = index(m);
    for (const t of m.tiles) {
      if (!t.ground) continue;
      const k = tileKey(t);
      seenKey.set(k, (seenKey.get(k) ?? 0) + 1);
      const r = T.get(`${t.x + 1},${t.y}`),
        d = T.get(`${t.x},${t.y + 1}`);
      if (r && tileKey(r) === k) repeats.h.set(k, (repeats.h.get(k) ?? 0) + 1);
      if (d && tileKey(d) === k) repeats.v.set(k, (repeats.v.get(k) ?? 0) + 1);
    }
  }
  // Ground families: texture variants of one ground (the grass 569/576/580/581..., the rock
  // 718/719) lie side by side everywhere with nothing between them; different grounds meet rarely
  // without an edge piece. Pairs that touch bare often (for how common they are) are one family.
  const bareTouch = new Map(),
    bareTotal = new Map();
  for (const [, m] of maps) {
    const T = index(m);
    for (const t of m.tiles) {
      if (!t.ground || t.ground2 || t.bg1 || t.bg2) continue;
      for (const n of [T.get(`${t.x + 1},${t.y}`), T.get(`${t.x},${t.y + 1}`)]) {
        if (!n || !n.ground || n.ground2 || n.bg1 || n.bg2) continue;
        bareTotal.set(t.ground, (bareTotal.get(t.ground) ?? 0) + 1);
        bareTotal.set(n.ground, (bareTotal.get(n.ground) ?? 0) + 1);
        if (n.ground === t.ground) continue;
        const k = t.ground < n.ground ? `${t.ground},${n.ground}` : `${n.ground},${t.ground}`;
        bareTouch.set(k, (bareTouch.get(k) ?? 0) + 1);
      }
    }
  }
  const parent = new Map();
  const root = g => {
    while (parent.has(g) && parent.get(g) !== g) g = parent.get(g);
    return g;
  };
  for (const [k, n] of bareTouch) {
    const [a, b] = k.split(',').map(Number);
    if (n >= 20 && n >= 0.02 * Math.min(bareTotal.get(a), bareTotal.get(b))) parent.set(root(a), root(b));
  }
  const family = g => root(g);
  // Wall and edge pieces (on tiles at a ground boundary at least 70% of the time - not decorations):
  // corners are learned from the pieces on the neighbours (a wall face above, a wall top beside).
  const pieceUse = new Map(),
    pieceEdge = new Map();
  for (const [, m] of maps) {
    const T = index(m);
    for (const t of m.tiles) {
      const ps = [t.ground2, t.bg1, t.fg1].filter(v => v > 0);
      if (!ps.length) continue;
      const boundary = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => {
        const n = T.get(`${t.x + dx},${t.y + dy}`);
        return n && n.ground !== t.ground;
      });
      for (const v of ps) {
        pieceUse.set(v, (pieceUse.get(v) ?? 0) + 1);
        if (boundary) pieceEdge.set(v, (pieceEdge.get(v) ?? 0) + 1);
      }
    }
  }
  const edgePiece = v =>
    v > 0 && (pieceUse.get(v) ?? 0) >= 20 && (pieceEdge.get(v) ?? 0) >= 0.7 * pieceUse.get(v);
  // keys: the tile's ground family and each pair of its sides that carry edge pieces
  const pieceKeys = (T, t) => {
    const sides = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ].map(([dx, dy]) => {
      const n = T.get(`${t.x + dx},${t.y + dy}`);
      if (!n) return null;
      const ps = [n.ground2, n.bg1, n.fg1].filter(edgePiece).sort((a, b) => a - b);
      return ps.length ? `${family(n.ground)}:${ps.join('+')}` : '-';
    });
    if (sides.includes(null)) return [];
    const keys = [];
    for (let i = 0; i < 4; i++)
      for (let j = i + 1; j < 4; j++)
        if (sides[i] !== '-' && sides[j] !== '-')
          keys.push(`p:${family(t.ground)}|${i}=${sides[i]}|${j}=${sides[j]}`);
    return keys;
  };
  const byPieces = new Map();
  for (const [, m] of maps) {
    const T = index(m);
    for (const t of m.tiles) {
      if (t.bg2) continue;
      for (const k of pieceKeys(T, t)) {
        const c = byPieces.get(k) ?? new Map(),
          v = `${t.ground2},${t.bg1}`;
        c.set(v, (c.get(v) ?? 0) + 1);
        byPieces.set(k, c);
      }
    }
  }
  // the pieces a tile's neighbours' pieces call for: 4+ examples, 60% agreeing, a piece
  const byPiecesWant = k => {
    const c = k && byPieces.get(k);
    if (!c) return null;
    const n = [...c.values()].reduce((a, b) => a + b, 0),
      [v, top] = [...c].sort((a, b) => b[1] - a[1])[0];
    if (n < 4 || top < 0.6 * n || v === '0,0') return null;
    return v.split(',').map(Number);
  };
  // A water-bank piece only where water touches the tile (sand variants beside rock called for
  // shore pieces on dry beaches).
  const shoreOk = (T, t, piece) =>
    !SHORE.has(piece) ||
    ROUND.some(([dx, dy]) => {
      const n = T.get(`${t.x + dx},${t.y + dy}`);
      return n && (n.ground === WATER || SHORE.has(n.bg1) || SHORE.has(n.ground2));
    });
  const repeatable = (t, axis) => {
    const k = tileKey(t),
      n = repeats[axis].get(k) ?? 0;
    return n >= 4 && n >= 0.25 * (seenKey.get(k) ?? 1);
  };
  // The pieces a situation clearly calls for (6+ alike, 60%+ agreeing, some piece), or null.
  // consensusOr: for the exact situation, undefined (try the 4 sides) when too few to tell.
  const consensusOr = k => {
    const c = drawnAs.get(k);
    let n = 0;
    for (const v of c.values()) n += v;
    return n < 6 ? undefined : consensus(k);
  };
  const consensus = k => {
    if (!k) return null;
    const c = drawnAs.get(k);
    if (!c) return null;
    let n = 0,
      best = null;
    for (const [v, count] of c) {
      n += count;
      if (!best || count > best[1]) best = [v, count];
    }
    if (n < 6 || best[1] < 0.6 * n || best[0] === '0,0') return null;
    return {n, pieces: best[0].split(',').map(Number), rarity: v => (c.get(v) ?? 0) / n};
  };
  // Where bg1 pieces are used alone (scenery) vs. bg2 values in real two-frame animations.
  const bg1Alone = new Map(),
    animated = new Map();
  for (const [, m] of maps)
    for (const t of m.tiles) {
      if (t.bg1 && !t.bg2) bg1Alone.set(t.bg1, (bg1Alone.get(t.bg1) ?? 0) + 1);
      if (t.bg1 && t.bg2) animated.set(t.bg2, (animated.get(t.bg2) ?? 0) + 1);
    }

  return {
    ROUND,
    situation,
    drawnAs,
    banks,
    banked,
    tileKey,
    repeats,
    seenKey,
    bareTouch,
    bareTotal,
    parent,
    root,
    family,
    pieceUse,
    pieceEdge,
    edgePiece,
    pieceKeys,
    byPieces,
    byPiecesWant,
    shoreOk,
    repeatable,
    consensusOr,
    consensus,
    bg1Alone,
    animated,
  };
}

export function scanMaps(maps, {only = null, learned = null} = {}) {
  const {
    ROUND,
    situation,
    drawnAs,
    banked,
    family,
    edgePiece,
    pieceKeys,
    byPiecesWant,
    shoreOk,
    repeatable,
    consensusOr,
    consensus,
    bg1Alone,
    animated,
  } = learned ?? learnWorld(maps);
  const found = [];
  for (const [id, m] of maps) {
    if (only && !only.has(id)) continue;
    if (!m.tiles?.length) continue;
    const T = index(m);
    // gap: a region of 12x12 blocks never filled (black), beside drawn tiles - all of its
    // connected blocks, not only the first layer. Its tiles take the plain ground (no pieces) the
    // drawn tiles around it mostly have, with their blocking; then the edge pass, worked out on
    // the filled region, puts on the pieces the same situations have elsewhere, so the walls'
    // and shores' edging continues along it.
    {
      const BW = m.width / 12,
        BH = m.height / 12,
        blank = (bx, by) => bx >= 0 && by >= 0 && bx < BW && by < BH && !T.has(`${bx * 12},${by * 12}`),
        seenBlock = new Set();
      // A map drawn with black void between its rooms (dungeons: a quarter or more of their drawn
      // tiles are void) means its blank blocks too: filling them made slabs of floor and stray walls.
      const voidShare = m.tiles.filter(t => !t.ground).length / Math.max(1, m.tiles.length);
      // Regions to fill: 12x12 blocks never filled (joined), and on these maps any blank stretch of
      // drawn tiles bigger than a hole (black void cut into the sea at the Overworld's edge, (0-15,
      // 60-71)).
      const regions = [];
      for (let by = 0; by < BH && voidShare < 0.1; by++)
        for (let bx = 0; bx < BW; bx++) {
          if (!blank(bx, by) || seenBlock.has(`${bx},${by}`)) continue;
          const blocks = [[bx, by]];
          seenBlock.add(`${bx},${by}`);
          for (let i = 0; i < blocks.length; i++)
            for (const [dx, dy] of [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ]) {
              const nx = blocks[i][0] + dx,
                ny = blocks[i][1] + dy;
              if (blank(nx, ny) && !seenBlock.has(`${nx},${ny}`)) {
                seenBlock.add(`${nx},${ny}`);
                blocks.push([nx, ny]);
              }
            }
          const cells = [];
          for (const [cx, cy] of blocks)
            for (let j = 0; j < 12; j++) for (let i = 0; i < 12; i++) cells.push([cx * 12 + i, cy * 12 + j]);
          regions.push({bx, by, cells});
        }
      if (voidShare < 0.1) {
        const empty = t => t && !t.ground && !t.ground2 && !t.bg1 && !t.bg2 && !t.fg1 && !t.fg2,
          seenTile = new Set();
        for (const t of m.tiles) {
          if (!empty(t) || seenTile.has(`${t.x},${t.y}`)) continue;
          const cells = [[t.x, t.y]];
          seenTile.add(`${t.x},${t.y}`);
          for (let i = 0; i < cells.length; i++)
            for (const [dx, dy] of [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ]) {
              const k = `${cells[i][0] + dx},${cells[i][1] + dy}`;
              if (!seenTile.has(k) && empty(T.get(k))) {
                seenTile.add(k);
                cells.push([cells[i][0] + dx, cells[i][1] + dy]);
              }
            }
          // (100+ tiles: the small black strips inside buildings and catacombs are drawn so)
          if (cells.length >= 100) regions.push({bx: `t${t.x}`, by: t.y, cells});
        }
      }
      for (const {bx, by, cells} of regions) {
        {
          // The plain tiles bordering the region: what it is filled with.
          const base = new Map(),
            inRegion = new Set(cells.map(([x, y]) => `${x},${y}`));
          for (const [cx, cy] of cells)
            for (const [x, y] of [
              [cx + 1, cy],
              [cx - 1, cy],
              [cx, cy + 1],
              [cx, cy - 1],
            ]) {
              if (inRegion.has(`${x},${y}`)) continue;
              const n = T.get(`${x},${y}`);
              if (!n || !n.ground || n.ground2 || n.bg1 || n.bg2) continue;
              const k = `${n.ground},${n.att}`;
              base.set(k, (base.get(k) ?? 0) + 1);
            }
          const top = [...base].sort((p, q) => q[1] - p[1])[0]?.[0];
          if (!top) continue;
          const [ground, att] = top.split(',').map(Number);
          // Continue what the border draws, straight across (never along a diagonal: there are no
          // natural staircases).
          const V = new Map(T);
          const filled = cells;
          const plain = {ground, ground2: 0, bg1: 0, bg2: 0, fg1: 0, fg2: 0, att};
          // Fill by extrusion, never by growth (growing from every side at once met in staircases):
          // every tile copies the drawn tile straight across from the nearest side whose
          //     border changes along it (lines cross that side: a shore, a wall, a river), else from
          //     the nearest side - so each line keeps its direction. Decorations (trees, on fg
          //     alone) are not copied.
          const todo = new Set(filled.map(([x, y]) => `${x},${y}`));
          // (what makes a line: ground, blocking, edge pieces - not decorations like trees)
          const look = q =>
            q ? `${family(q.ground)},${q.ground2},${SHORE.has(q.bg1) ? q.bg1 : 0},${q.att}` : '';
          // alike: the same tile but for its ground's texture variant
          const alike = (p, q) =>
            look(p) === look(q) && p.bg1 === q.bg1 && p.bg2 === q.bg2 && p.fg1 === q.fg1 && p.fg2 === q.fg2;
          // Each side: does its border (the drawn tiles just outside) change along it?
          const borderOf = (x, y, dx, dy) => {
            // walk from the tile toward a side until a drawn tile: [tile, distance]
            // (only a tile that repeats behind it: the end of a shore, a lone tree is not stretched
            // into a row; failing that, its plain ground)
            for (let k = 1; k <= 200; k++) {
              const q = T.get(`${x + k * dx},${y + k * dy}`);
              if (q && q.ground) {
                if (repeatable(q, dx ? 'h' : 'v')) return [q, k, true];
                // An edge piece whose bank faces across the way (land beside it, not behind it: a
                // cliff hanging over the water) carries on straight; a rounded end does not.
                // (never a water-bank piece: shores carry on by their straight pieces, and their
                // rounded ends are not stretched - that rule copied a corner down a whole coast)
                if ((q.ground2 || q.bg1 || q.fg1) && !SHORE.has(q.bg1) && !SHORE.has(q.ground2)) {
                  const other = n => n && n.ground && family(n.ground) !== family(q.ground);
                  const behind = T.get(`${x + (k + 1) * dx},${y + (k + 1) * dy}`),
                    sides = [-1, 1].map(sgn =>
                      T.get(`${x + k * dx + (dy ? sgn : 0)},${y + k * dy + (dx ? sgn : 0)}`),
                    );
                  if (behind && !other(behind) && sides.filter(other).length === 1) return [q, k, true];
                }
                for (let j = 0; j < 3; j++) {
                  const p0 = T.get(`${x + (k + j) * dx},${y + (k + j) * dy}`),
                    p1 = T.get(`${x + (k + j + 1) * dx},${y + (k + j + 1) * dy}`);
                  // (not decorations: a tree is drawn over the player)
                  if (p0 && p1 && alike(p0, p1) && !p0.fg1 && !p0.fg2) return [p0, k];
                }
                return [{...q, ground2: 0, bg1: 0, bg2: 0, fg1: 0, fg2: 0}, k];
              }
              if (x + k * dx < 0 || y + k * dy < 0 || x + k * dx >= m.width || y + k * dy >= m.height)
                return null;
            }
            return null;
          };
          // Which sides lines cross: a border tile that differs from its neighbour along the side
          // and repeats behind itself (a shore, a wall's face; random texture variants do not
          // repeat, decorations are not counted).
          // (for lines, a shore is a shore whichever piece: its rounded end is still the line)
          const lineLook = q =>
            q ? `${family(q.ground)},${q.ground2},${SHORE.has(q.bg1) ? 'S' : 0},${q.att}` : '';
          const sideLines = {};
          for (const [dx, dy] of [
            [-1, 0],
            [1, 0],
            [0, -1],
            [0, 1],
          ]) {
            let lines = 0;
            for (const [x, y] of filled) {
              const bx = x - dx * -1,
                by = y - dy * -1;
              if (todo.has(`${bx},${by}`) || !T.get(`${bx},${by}`)) continue; // the region's own edge only
              const q = T.get(`${bx},${by}`),
                behind = T.get(`${bx + dx},${by + dy}`);
              if (!q.ground || !behind || lineLook(behind) !== lineLook(q)) continue;
              if (
                [-1, 1].some(sgn => {
                  const n = T.get(`${bx + (dy ? sgn : 0)},${by + (dx ? sgn : 0)}`);
                  return (
                    n &&
                    n.ground &&
                    lineLook(n) !== lineLook(q) &&
                    lineLook(T.get(`${bx + (dy ? sgn : 0) + dx},${by + (dx ? sgn : 0) + dy}`)) === lineLook(n)
                  );
                })
              )
                lines++;
            }
            let border = 0;
            for (const [x, y] of filled) {
              const k = `${x - dx * -1},${y - dy * -1}`;
              if (!todo.has(k) && T.get(k)?.ground) border++;
            }
            sideLines[`${dx},${dy}`] = {lines, border};
          }
          // One side for the whole region: the one lines cross most (else the longest drawn
          // border). Every tile continues straight from it; another side only where it has nothing
          // drawn. (Each tile taking its nearest side switched sides along a diagonal: staircases.)
          const [mainSide] = Object.entries(sideLines).sort(
            (a, b) => b[1].lines - a[1].lines || b[1].border - a[1].border,
          )[0];
          for (const key of todo) {
            const [x, y] = key.split(',').map(Number);
            let best = null;
            for (const [dx, dy] of [
              [-1, 0],
              [1, 0],
              [0, -1],
              [0, 1],
            ]) {
              const r = borderOf(x, y, dx, dy);
              if (!r) continue;
              const score = (`${dx},${dy}` === mainSide ? 0 : 1000) + r[1];
              if (!best || score < best.score) best = {q: r[0], keep: r[2], score};
            }
            const q = best?.q;
            V.set(
              key,
              q
                ? {...q, fg1: best.keep || q.ground2 || q.bg1 ? q.fg1 : 0, fg2: 0, bg2: 0, x, y}
                : {...plain, x, y},
            );
          }
          // Finishing: water in the fill beside land the world banks gets its shore piece (by where
          // the land is: side, outer corner, inner corner) over the land's ground; then a filled
          // tile on a boundary with nothing on it gets the pieces the world gives that situation.
          {
            const isLand = (x, y) => {
              const n = V.get(`${x},${y}`);
              return n && n.ground && n.ground !== WATER && !SHORE.has(n.bg1) && !SHORE.has(n.ground2)
                ? n.ground
                : 0;
            };
            const pieceAt = (x, y) => {
              const N = isLand(x, y - 1),
                E = isLand(x + 1, y),
                S = isLand(x, y + 1),
                W = isLand(x - 1, y);
              const NE = isLand(x + 1, y - 1),
                SE = isLand(x + 1, y + 1),
                SW = isLand(x - 1, y + 1),
                NW = isLand(x - 1, y - 1);
              let piece = 0;
              if (N && W) piece = 2;
              else if (N && E) piece = 4;
              else if (S && W) piece = 16;
              else if (S && E) piece = 18;
              else if (N) piece = 3;
              else if (S) piece = 17;
              else if (W) piece = 9;
              else if (E) piece = 11;
              else if (SE) piece = 555;
              else if (SW) piece = 556;
              else if (NE) piece = 562;
              else if (NW) piece = 563;
              return [piece, N || E || S || W || SE || SW || NE || NW];
            };
            const plan = [];
            for (const [x, y] of filled) {
              const t = V.get(`${x},${y}`);
              if (t.ground !== WATER || t.ground2 || t.bg1 || t.bg2 || t.fg1) continue;
              const [piece, land] = pieceAt(x, y);
              if (piece && banked(land)) plan.push([x, y, piece, land]);
            }
            for (const [x, y, piece, land] of plan)
              V.set(`${x},${y}`, {...V.get(`${x},${y}`), bg1: piece, ground: land});
            // A drawn shore's end piece beside the fill (a rounded end where the shore was cut off)
            // becomes the piece the continued shore needs there.
            const inFill = new Set(filled.map(([x, y]) => `${x},${y}`));
            for (const [x, y] of filled)
              for (const [dx, dy] of [
                [1, 0],
                [-1, 0],
                [0, 1],
                [0, -1],
              ]) {
                const key = `${x + dx},${y + dy}`,
                  t = T.get(key);
                if (inFill.has(key) || !t || !SHORE.has(t.bg1) || t.ground2 || t.bg2) continue;
                const [piece] = pieceAt(x + dx, y + dy);
                if (piece && piece !== t.bg1 && SHORE.has(piece)) {
                  V.set(key, {...t, bg1: piece});
                  inFill.add(key);
                  found.push({
                    map: id,
                    kind: 'gap',
                    x: t.x,
                    y: t.y,
                    changes: [{field: 'bg1', from: t.bg1, to: piece}],
                    region: `${bx},${by}`,
                  });
                }
              }
          }
          for (const [x, y] of filled) {
            const t = V.get(`${x},${y}`);
            // (not beside a tile that already has pieces: a continued line's own edge is there, and
            // a second one beside it doubled the edge)
            const pieced = ROUND.some(([dx, dy]) => {
              const n = V.get(`${x + dx},${y + dy}`);
              return n && (n.ground2 || n.bg1 || n.fg1);
            });
            if (!t.ground2 && !t.bg1 && !t.bg2 && !pieced) {
              const k8 = situation(V, t),
                want =
                  (k8 && (drawnAs.get(k8)?.size ? consensusOr(k8) : null)) ??
                  consensus(situation(V, t, true));
              if (want) V.set(`${x},${y}`, {...t, ground2: want.pieces[0], bg1: want.pieces[1]});
            }
          }
          for (const [x, y] of filled) {
            const t = V.get(`${x},${y}`);
            if (t.ground !== WATER || !(SHORE.has(t.bg1) || SHORE.has(t.ground2))) continue;
            const land = new Map();
            for (const [dx, dy] of ROUND) {
              const n = V.get(`${x + dx},${y + dy}`);
              if (n && n.ground && n.ground !== WATER) land.set(n.ground, (land.get(n.ground) ?? 0) + 1);
            }
            const g = [...land].sort((a, b) => b[1] - a[1])[0]?.[0];
            if (g) V.set(`${x},${y}`, {...t, ground: g});
          }
          for (const [x, y] of filled) {
            const t = V.get(`${x},${y}`),
              changes = [];
            for (const f of ['ground', 'ground2', 'bg1', 'bg2', 'fg1', 'fg2', 'att'])
              if (t[f]) changes.push({field: f, from: 0, to: t[f]});
            found.push({
              map: id,
              kind: 'gap',
              x,
              y,
              changes,
              create: !T.has(`${x},${y}`),
              region: `${bx},${by}`,
            });
          }
        }
      }
    }
    // Blank groups (4-connected): a pocket is at most 6 tiles and does not touch the map's edge.
    const group = new Map();
    const pocket = (x, y) => {
      const k = `${x},${y}`;
      if (!group.has(k)) {
        const seen = [k],
          q = [[x, y]];
        let edge = false;
        for (let i = 0; i < q.length && seen.length <= 7; i++) {
          const [cx, cy] = q[i];
          if (cx === 0 || cy === 0 || cx === m.width - 1 || cy === m.height - 1) edge = true;
          for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ]) {
            const n = T.get(`${cx + dx},${cy + dy}`),
              nk = `${cx + dx},${cy + dy}`;
            if (!n) edge = true;
            else if (!drawn(n) && !seen.includes(nk)) {
              seen.push(nk);
              q.push([cx + dx, cy + dy]);
            }
          }
        }
        const ok = !edge && seen.length <= 6;
        for (const s of seen) group.set(s, ok);
      }
      return group.get(k);
    };
    for (const t of m.tiles) {
      const {x, y} = t;
      // edge: drawn unlike the same situation everywhere else (a missing or odd piece), given what
      // the rest use - never taking a piece away, never on an animated tile
      // Only where both overlay slots are empty: swapping a piece for another variant changed
      // nothing visible in trials, or broke a shore that was drawn its own way.
      // (and not where fg1 already draws the edge, over the player: the castles' walls)
      if (!t.bg2 && !t.ground2 && !t.bg1 && !t.fg1) {
        // The exact situation (8 neighbours) if it is common enough, else the 4 sides alone.
        const k8 = situation(T, t),
          want = (k8 && (drawnAs.get(k8)?.size ? consensusOr(k8) : null)) ?? consensus(situation(T, t, true));
        if (
          want &&
          want.rarity(`${t.ground2},${t.bg1}`) <= 0.3 &&
          shoreOk(T, t, want.pieces[1]) &&
          shoreOk(T, t, want.pieces[0]) &&
          // (other pieces only on the black void: on floors and grass the ground layout guessed
          // carpets and grass edges no one wanted)
          want.pieces.every(v => !v || SHORE.has(v) || (edgePiece(v) && t.ground === 0))
        ) {
          const changes = [];
          if (want.pieces[0] !== t.ground2)
            changes.push({field: 'ground2', from: t.ground2, to: want.pieces[0]});
          if (want.pieces[1] !== t.bg1) changes.push({field: 'bg1', from: t.bg1, to: want.pieces[1]});
          if (changes.length) found.push({map: id, kind: 'edge', x, y, changes});
        }
      }
      // rogue: stray pieces (the Overworld at (199, 165), (215-216, 168), (223, 168), by the user):
      //  - water or a shore piece on fg1 / fg2 (drawn over the player): taken off;
      //  - a shore piece used as ground (its black parts show): the piece its neighbours call for
      //    over the land's ground, or plain water;
      //  - a side piece whose land side is not land (an 11 facing a shoreline): the piece its
      //    neighbours call for.
      {
        const changes = [];
        // (a lone tile or a pair: big stretches of water on fg are drawn so on purpose - wading)
        const wet = n => n && [n.fg1, n.fg2].some(v => v === WATER || SHORE.has(v));
        let patch = 0;
        if (wet(t)) {
          const seen = new Set([`${x},${y}`]),
            q = [[x, y]];
          while (q.length && seen.size <= 3) {
            const [px, py] = q.pop();
            for (const [dx, dy] of [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ]) {
              const k = `${px + dx},${py + dy}`;
              if (!seen.has(k) && wet(T.get(k))) {
                seen.add(k);
                q.push([px + dx, py + dy]);
              }
            }
          }
          patch = seen.size;
        }
        const fgMoves = [];
        if (patch && patch <= 2)
          for (const f of ['fg1', 'fg2']) {
            if (t[f] === WATER) changes.push({field: f, from: t[f], to: 0});
            // (a shore piece on fg is the right piece on the wrong layer: moved down, not removed -
            // Bridge of Doom (11, 21))
            else if (SHORE.has(t[f])) fgMoves.push(f);
          }
        const land = (dx, dy) => {
          const n = T.get(`${x + dx},${y + dy}`);
          return n &&
            n.ground &&
            n.ground !== WATER &&
            !SHORE.has(n.ground) &&
            // (a shore piece on any layer - one on fg is still the shore: Bridge of Doom (11, 21) -
            // or any other water piece: Below Crendale Keep's channel junction (31, 18))
            ![n.bg1, n.ground2, n.fg1, n.fg2].some(v => SHORE.has(v)) &&
            !watery(n)
            ? n.ground
            : 0;
        };
        const want = () => {
          const N = land(0, -1),
            E = land(1, 0),
            S = land(0, 1),
            W = land(-1, 0),
            NE = land(1, -1),
            SE = land(1, 1),
            SW = land(-1, 1),
            NW = land(-1, -1);
          // (land on opposite sides: a channel one tile wide - no single piece; left alone)
          if ((N && S) || (E && W)) return null;
          const piece =
            N && W
              ? 2
              : N && E
                ? 4
                : S && W
                  ? 16
                  : S && E
                    ? 18
                    : N
                      ? 3
                      : S
                        ? 17
                        : W
                          ? 9
                          : E
                            ? 11
                            : SE
                              ? 555
                              : SW
                                ? 556
                                : NE
                                  ? 562
                                  : NW
                                    ? 563
                                    : 0;
          return [piece, N || E || S || W || SE || SW || NE || NW];
        };
        const SIDE = {3: [0, -1], 17: [0, 1], 9: [-1, 0], 11: [1, 0]};
        // A shore piece on fg moves down - as the piece the land around it calls for (Bridge of Doom
        // (11, 21): its 3 had land east too, so it becomes 4), else as it is.
        for (const f of fgMoves) {
          const to = !t.bg1 ? 'bg1' : !t.ground2 ? 'ground2' : null;
          if (!to || changes.some(c => c.field === to)) continue;
          const w = want();
          const piece = w && [2, 3, 4, 9, 11, 16, 17, 18].includes(w[0]) ? w[0] : t[f];
          changes.push({field: f, from: t[f], to: 0}, {field: to, from: 0, to: piece});
        }
        // With land beside it (a pool's ring drawn with its pieces as ground, The Fishing Vault): the
        // drawn piece moves to bg1 over the land's ground, whatever the run. With no land beside it,
        // left alone (a channel drawn so, The Virtually Impossible Task (2, 0-11), is deliberate).
        // (a decoration on ground2 moves up to bg1, the piece goes under it on ground2)
        // (not where the piece banks on land off the map's edge: nothing to judge it by - Hallowed
        // Souls' pool against the map's left edge was right)
        const BANK_DIRS = {
          2: [
            [0, -1],
            [-1, 0],
          ],
          3: [[0, -1]],
          4: [
            [0, -1],
            [1, 0],
          ],
          9: [[-1, 0]],
          11: [[1, 0]],
          16: [
            [0, 1],
            [-1, 0],
          ],
          17: [[0, 1]],
          18: [
            [0, 1],
            [1, 0],
          ],
          555: [[1, 1]],
          556: [[-1, 1]],
          562: [[1, -1]],
          563: [[-1, -1]],
        };
        const offMap = (BANK_DIRS[t.ground] ?? []).some(
          ([dx, dy]) => x + dx < 0 || y + dy < 0 || x + dx >= m.width || y + dy >= m.height,
        );
        // (with a rail or decoration on bg1, the piece goes under it on ground2: City of Crendale
        // (10, 4), a bridge's end)
        const w = SHORE.has(t.ground) && !(t.bg1 && t.ground2) && !offMap ? want() : null;
        // the ground: the land on the side the piece banks toward (the grass, not the bridge's planks)
        const bankLand = () => {
          for (const [dx, dy] of BANK_DIRS[t.ground] ?? []) if (land(dx, dy)) return land(dx, dy);
          return w[1];
        };
        if (w && w[1] && t.bg1)
          changes.push(
            {field: 'ground', from: t.ground, to: bankLand()},
            {field: 'ground2', from: 0, to: t.ground},
          );
        else if (w && w[1] && t.ground2)
          changes.push(
            {field: 'ground', from: t.ground, to: bankLand()},
            {field: 'ground2', from: t.ground2, to: t.ground},
            {field: 'bg1', from: 0, to: t.ground2},
          );
        else if (w && w[1])
          changes.push(
            {field: 'ground', from: t.ground, to: bankLand()},
            {field: 'bg1', from: 0, to: t.ground},
          );
        else if (!w)
          for (const f of ['bg1', 'ground2']) {
            const v = t[f];
            // A side piece with land on a second side at a right angle too (and water opposite
            // both): the outer corner (The Crags (36, 81): an 11 with land below it is an 18).
            if (SIDE[v] && land(...SIDE[v])) {
              const [sx, sy] = SIDE[v],
                perp = sx
                  ? [
                      [0, -1],
                      [0, 1],
                    ]
                  : [
                      [-1, 0],
                      [1, 0],
                    ],
                OUTER = {'0,-1|-1,0': 2, '0,-1|1,0': 4, '0,1|-1,0': 16, '0,1|1,0': 18};
              // (and the same ground as the land the piece already faces: a bridge's planks are not
              // the bank)
              const own = family(land(sx, sy));
              const sides = perp.filter(
                ([px, py]) =>
                  land(px, py) &&
                  family(land(px, py)) === own &&
                  // a bank, not a bridge: land five tiles back (a bridge, however wide, has water just
                  // past it - Assault Point's stone bridge)
                  [2, 3, 4, 5].every(k => land(k * px, k * py)) &&
                  // (nor land with something hanging over its edge on fg - a bridge's rail with the
                  // water passing under it: Troll Shoppe (7, 10))
                  !T.get(`${x + px},${y + py}`)?.fg1,
              );
              if (sides.length !== 1 || land(-sx, -sy) || land(-sides[0][0], -sides[0][1])) continue;
              const [vy, hx] = sx ? [sides[0], [sx, sy]] : [[sx, sy], sides[0]];
              const corner = OUTER[`${vy[0]},${vy[1]}|${hx[0]},${hx[1]}`];
              if (corner) {
                changes.push({field: f, from: v, to: corner});
                // Land touching only at the diagonal opposite the corner (the water turns there too:
                // Below the Wishing Well (4, 33)) - its inner corner stacked on the other slot.
                const INNER = {2: [1, 1, 555], 4: [-1, 1, 556], 16: [1, -1, 562], 18: [-1, -1, 563]};
                const [ix, iy, inner] = INNER[corner];
                const other = f === 'ground2' ? 'bg1' : 'ground2';
                if (land(ix, iy) && !land(ix, 0) && !land(0, iy) && !t[other])
                  changes.push({field: other, from: 0, to: inner});
                break;
              }
              continue;
            }
            if (!SIDE[v]) continue;
            // (only where it faces another shore's side piece at a right angle - two shores meeting,
            // which share an inner corner: a side piece facing water in general was often drawn
            // so on purpose, and replacing it broke ponds and waterfalls into blocks)
            const facing = T.get(`${x + SIDE[v][0]},${y + SIDE[v][1]}`),
              fp =
                facing &&
                (SHORE.has(facing.bg1) ? facing.bg1 : SHORE.has(facing.ground2) ? facing.ground2 : 0),
              perpendicular = SIDE[fp] && (SIDE[fp][0] === 0) !== (SIDE[v][0] === 0);
            if (!perpendicular) continue;
            const w = want();
            if (!w || ![555, 556, 562, 563].includes(w[0]) || w[0] === v) continue;
            // (onto bg1 if it is free: a piece on ground2 was under something else on bg1)
            if (f === 'ground2' && !t.bg1)
              changes.push({field: 'ground2', from: v, to: 0}, {field: 'bg1', from: 0, to: w[0]});
            else changes.push({field: f, from: v, to: w[0]});
            break;
          }
        if (changes.length) found.push({map: id, kind: 'rogue', x, y, changes});
      }
      // black: an object drawn on black used as a tile's ground (a rock, a barrel, a dead tree on
      // Ancient Isle Guild Hall (7-8, 6-8)): its black shows. Moved onto an overlay slot (where
      // black is clear) over the ground around it. Only amid ordinary ground (3+ sides).
      // under: a shore piece (water drawn with a bank) over water ground. Its clear parts are the
      // land's side, so the ground under it is the land's: water there bleeds blue through the
      // corner (the user's rule; rock shores were drawn so, many beaches were not).
      if (!t.bg2 && t.ground === WATER && (SHORE.has(t.bg1) || SHORE.has(t.ground2))) {
        const land = new Map();
        for (const [dx, dy] of ROUND) {
          const n = T.get(`${x + dx},${y + dy}`);
          if (n && n.ground && n.ground !== WATER) land.set(n.ground, (land.get(n.ground) ?? 0) + 1);
        }
        const g = [...land].sort((a, b) => b[1] - a[1])[0]?.[0];
        if (g) found.push({map: id, kind: 'under', x, y, changes: [{field: 'ground', from: WATER, to: g}]});
      }
      // stair: a shore drawn as a staircase - the same corner piece repeating diagonally - a
      // problem to reshape by hand, not a pattern to copy (reported only)
      {
        const cp = SHORE.has(t.bg1) ? t.bg1 : SHORE.has(t.ground2) ? t.ground2 : 0;
        if ([2, 4, 16, 18].includes(cp))
          for (const [dx, dy] of [
            [1, 1],
            [1, -1],
          ]) {
            const prev = T.get(`${x - dx},${y - dy}`),
              pp = prev && (SHORE.has(prev.bg1) ? prev.bg1 : SHORE.has(prev.ground2) ? prev.ground2 : 0);
            if (pp === cp) continue; // counted from the run's start
            let k = 1;
            for (;;) {
              const n = T.get(`${x + k * dx},${y + k * dy}`);
              if (!n || (SHORE.has(n.bg1) ? n.bg1 : SHORE.has(n.ground2) ? n.ground2 : 0) !== cp) break;
              k++;
            }
            if (k >= 4)
              for (let i = 0; i < k; i++)
                found.push({map: id, kind: 'stair', x: x + i * dx, y: y + i * dy, changes: []});
          }
      }
      // hole: a small pocket of blank tiles inside drawn ones (blank reaching the map's edge, or a
      // big blank area, is the dark outside a room or a void by design)
      if (!drawn(t) && pocket(x, y)) {
        const around = [];
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const n = T.get(`${x + dx},${y + dy}`);
            if (n) around.push(n);
          }
        {
          const c = new Map();
          for (const n of around) if (n.ground) c.set(n.ground, (c.get(n.ground) ?? 0) + 1);
          const g = [...c].sort((a, b) => b[1] - a[1])[0]?.[0];
          if (g) found.push({map: id, kind: 'hole', x, y, changes: [{field: 'ground', from: 0, to: g}]});
        }
      }
      // blink: a scenery piece alone on the animation frame
      if (
        t.bg2 &&
        !t.bg1 &&
        (bg1Alone.get(t.bg2) ?? 0) >= 10 &&
        (animated.get(t.bg2) ?? 0) * 4 < (bg1Alone.get(t.bg2) ?? 0)
      )
        found.push({
          map: id,
          kind: 'blink',
          x,
          y,
          changes: [
            {field: 'bg1', from: 0, to: t.bg2},
            {field: 'bg2', from: t.bg2, to: 0},
          ],
        });
    }
    // Objects on black: an object drawn on black used as a tile's ground (a rock, a barrel, a dead
    // tree on Ancient Isle Guild Hall (7-8, 6-8)): its black shows. Moved onto an overlay slot (where
    // black is clear) over the ground around it - amid ordinary ground (2+ sides, the rest more
    // objects or the map's edge). Repeated with the fixes so far in place, so a whole row comes up
    // at once (Tal von Ubel: one tile at a time, each only after the last was applied).
    {
      const W = index(m),
        done = new Set();
      for (let round = 0, added = true; added && round < 50; round++) {
        added = false;
        for (const t0 of m.tiles) {
          const {x, y} = t0;
          if (done.has(`${x},${y}`)) continue;
          const t = W.get(`${x},${y}`);
          const black = BLACK.get(t.ground) ?? 0;
          if (!(black >= 0.3 && black < 0.95 && (BLACK_BORDER.get(t.ground) ?? 0) >= 0.7 && !t.bg2)) continue;
          const around = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ].map(([dx, dy]) => [x + dx, y + dy, W.get(`${x + dx},${y + dy}`)]);
          const ordinary = around
            .map(a => a[2])
            .filter(n => n && n.ground && !BLACK.has(n.ground) && n.ground !== WATER);
          const company = around.filter(
            ([ax, ay, n]) =>
              ax < 0 ||
              ay < 0 ||
              ax >= m.width ||
              ay >= m.height ||
              (n && (BLACK_BORDER.get(n.ground) ?? 0) >= 0.7),
          ).length;
          const slot = !t.bg1 ? 'bg1' : !t.ground2 ? 'ground2' : null;
          if (!(ordinary.length >= 2 && ordinary.length + company >= 3 && slot)) continue;
          const c = new Map();
          for (const n of ordinary) c.set(n.ground, (c.get(n.ground) ?? 0) + 1);
          const g = [...c].sort((p, q) => q[1] - p[1])[0][0];
          found.push({
            map: id,
            kind: 'black',
            x,
            y,
            changes: [
              {field: 'ground', from: t0.ground, to: g},
              {field: slot, from: 0, to: t0.ground},
            ],
          });
          W.set(`${x},${y}`, {...t, ground: g, [slot]: t0.ground});
          done.add(`${x},${y}`);
          added = true;
        }
      }
    }
    // Edges continue what is drawn: keep a straight piece only if the same piece runs beside it
    // (drawn, or proposed beside it) along its line - a shore's side piece along the shore, a
    // wall's piece along the wall; a corner piece (shore corners) only between two pieces.
    {
      const mine = found.filter(f => f.map === id && f.kind === 'edge');
      const pieceOf = f => f.changes.find(c => c.field === 'bg1')?.to ?? f.changes[0].to;
      const at = new Map(mine.map(f => [`${f.x},${f.y}`, pieceOf(f)]));
      const has = (x, y, v) =>
        at.get(`${x},${y}`) === v ||
        [T.get(`${x},${y}`)?.bg1, T.get(`${x},${y}`)?.fg1, T.get(`${x},${y}`)?.ground2].includes(v);
      const pieced = (x, y) => {
        const n = T.get(`${x},${y}`);
        return (
          at.has(`${x},${y}`) ||
          (n && (SHORE.has(n.bg1) || SHORE.has(n.ground2) || edgePiece(n.bg1) || edgePiece(n.fg1)))
        );
      };
      const drop = new Set();
      for (const f of mine) {
        const v = pieceOf(f);
        const along = [3, 17].includes(v)
          ? [
              [1, 0],
              [-1, 0],
            ]
          : [9, 11].includes(v)
            ? [
                [0, 1],
                [0, -1],
              ]
            : SHORE.has(v)
              ? null
              : [
                  [1, 0],
                  [-1, 0],
                  [0, 1],
                  [0, -1],
                ];
        const ok = along
          ? along.some(([dx, dy]) => has(f.x + dx, f.y + dy, v))
          : [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ].filter(([dx, dy]) => pieced(f.x + dx, f.y + dy)).length >= 2;
        // (not a second wall beside a drawn one: a run of proposals along one axis next to the same
        // piece drawn across the other - wall tops stacked on wall tops, Glacial Dungeon)
        const drawnSame = (dx, dy) =>
          [T.get(`${f.x + dx},${f.y + dy}`)].some(n => n && [n.bg1, n.fg1, n.ground2].includes(v));
        const runH = at.get(`${f.x - 1},${f.y}`) === v || at.get(`${f.x + 1},${f.y}`) === v,
          runV = at.get(`${f.x},${f.y - 1}`) === v || at.get(`${f.x},${f.y + 1}`) === v,
          drawnH = drawnSame(-1, 0) || drawnSame(1, 0),
          drawnV = drawnSame(0, -1) || drawnSame(0, 1);
        if (!SHORE.has(v) && ((runH && drawnV) || (runV && drawnH))) drop.add(f);
        // (a lone tile only to close a gap of one in a drawn line: alone it stuck out as a stub)
        const hole = (drawnSame(-1, 0) && drawnSame(1, 0)) || (drawnSame(0, -1) && drawnSame(0, 1));
        if (!SHORE.has(v) && !runH && !runV && !hole) drop.add(f);
        if (!ok) drop.add(f);
      }
      // Only wall runs along the void, three or more long (like the Glacial Dungeon wall at
      // (28-35, 36)): every shorter or water-bank edge proposal shown was noise or wrong - blocks in
      // the void, pieces on a dock, a pool cut into a beach (gap fills handle shores).
      const kept = mine.filter(f => !drop.has(f));
      const keptAt = new Map(kept.map(f => [`${f.x},${f.y}`, pieceOf(f)])),
        runs = [];
      for (const f of kept) {
        const v = pieceOf(f);
        if (SHORE.has(v)) {
          drop.add(f);
          continue;
        }
        let n = 1;
        for (const [dx, dy] of [
          [1, 0],
          [0, 1],
        ]) {
          let run = 1;
          for (let k = 1; keptAt.get(`${f.x + k * dx},${f.y + k * dy}`) === v; k++) run++;
          for (let k = 1; keptAt.get(`${f.x - k * dx},${f.y - k * dy}`) === v; k++) run++;
          n = Math.max(n, run);
        }
        if (n < 3) drop.add(f);
        runs.push(f);
      }
      // ...and a run must join something at an end: a drawn edge piece, or the map's edge (a run
      // ending in the open was a block hanging in the void, or a shadow no one could see).
      const groups = new Map();
      for (const f of runs) {
        if (drop.has(f)) continue;
        const v = pieceOf(f),
          horiz = keptAt.get(`${f.x - 1},${f.y}`) === v || keptAt.get(`${f.x + 1},${f.y}`) === v;
        const [dx, dy] = horiz ? [1, 0] : [0, 1];
        let a = 0;
        while (keptAt.get(`${f.x - (a + 1) * dx},${f.y - (a + 1) * dy}`) === v) a++;
        const sx = f.x - a * dx,
          sy = f.y - a * dy,
          k = `${sx},${sy},${horiz}`;
        if (!groups.has(k)) {
          let len = 1;
          while (keptAt.get(`${sx + len * dx},${sy + len * dy}`) === v) len++;
          const joins = (x, y) => {
            if (x < 0 || y < 0 || x >= m.width || y >= m.height) return true;
            const n = T.get(`${x},${y}`);
            return !!n && [n.ground2, n.bg1, n.fg1].some(edgePiece);
          };
          groups.set(k, joins(sx - dx, sy - dy) || joins(sx + len * dx, sy + len * dy));
        }
        if (!groups.get(k)) drop.add(f);
      }
      for (let i = found.length - 1; i >= 0; i--) if (drop.has(found[i])) found.splice(i, 1);
    }
    // Unedged water in a shore that is edged around it (Below the Wishing Well: the pool's banks
    // stopped at the bridge, a corner left plain): a water tile beside land, next to a tile with a
    // shore piece, gets the piece the land around it calls for - on bg1, or under a bridge or
    // decoration on ground2 - over the land's ground. Land on opposite sides (no single piece) is
    // left alone.
    {
      const at = (x, y) => T.get(`${x},${y}`);
      // (water's texture variants are water: they drew lines across open water)
      const isLand = n =>
        n &&
        n.ground &&
        family(n.ground) !== family(WATER) &&
        ![n.ground2, n.bg1, n.fg1].some(v => v && family(v) === family(WATER)) &&
        // (land with a cliff's or wall's trim on it meets the water with that trim, not a bank)
        ![n.ground2, n.bg1, n.fg1].some(edgePiece) &&
        !watery(n) &&
        !SHORE.has(n.ground) &&
        !SHORE.has(n.bg1) &&
        !SHORE.has(n.ground2)
          ? n.ground
          : 0;
      const shored = n => n && (SHORE.has(n.bg1) || SHORE.has(n.ground2) || SHORE.has(n.ground));
      for (const t of m.tiles) {
        if (family(t.ground) !== family(WATER) || t.ground2 || t.bg2 || t.fg1 || (t.bg1 && SHORE.has(t.bg1)))
          continue;
        const L = (dx, dy) => isLand(at(t.x + dx, t.y + dy));
        const N = L(0, -1),
          E = L(1, 0),
          S = L(0, 1),
          W = L(-1, 0);
        // Land only at one diagonal, between two drawn shore tiles: the inner corner (Gate to
        // Babylon (0, 22): the connector between two shores meeting).
        if (!(N || E || S || W)) {
          if (t.bg1) continue;
          const INNERS = [
            [1, 1, 555],
            [-1, 1, 556],
            [1, -1, 562],
            [-1, -1, 563],
          ].filter(([dx, dy]) => L(dx, dy));
          if (INNERS.length === 1) {
            const [dx, dy, inner] = INNERS[0];
            if (shored(at(t.x + dx, t.y)) && shored(at(t.x, t.y + dy)))
              found.push({
                map: id,
                kind: 'edge',
                x: t.x,
                y: t.y,
                changes: [
                  {field: 'ground', from: t.ground, to: L(dx, dy)},
                  {field: 'bg1', from: 0, to: inner},
                ],
              });
          }
          continue;
        }
        if ((N && S) || (E && W)) continue;
        // (the shore is edged within two tiles: under a bridge the nearest piece is past its planks)
        // The shore nearby (within two tiles), and the grounds it banks onto (the ground under its
        // pieces): water meeting a wall directly, with the shore beside it banking on floor or grass,
        // takes no bank (Below Crendale Keep, Down the Well, the Overworld's harbour wall).
        const bankGrounds = new Set();
        for (let dy = -3; dy <= 3; dy++)
          for (let dx = -3; dx <= 3; dx++) {
            const n = at(t.x + dx, t.y + dy);
            if (shored(n) && n.ground && family(n.ground) !== family(WATER))
              bankGrounds.add(family(n.ground));
          }
        let near = false;
        for (let dy = -2; dy <= 2 && !near; dy++)
          for (let dx = -2; dx <= 2 && !near; dx++) near = shored(at(t.x + dx, t.y + dy));
        if (!near) continue;
        if (![N, E, S, W].filter(Boolean).every(g => bankGrounds.has(family(g)))) continue;
        // (a wall's or cliff's trim already drawn on it: the water meets the wall that way)
        if (edgePiece(t.bg1)) continue;
        // plain water only between two drawn shore pieces (a corner left out); under a bridge, the
        // shore within two tiles is enough
        if (
          !t.bg1 &&
          [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ].filter(([dx, dy]) => shored(at(t.x + dx, t.y + dy))).length < 2
        )
          continue;
        const piece = N && W ? 2 : N && E ? 4 : S && W ? 16 : S && E ? 18 : N ? 3 : S ? 17 : W ? 9 : 11;
        const g = N || E || S || W;
        const slot = t.bg1 ? 'ground2' : 'bg1';
        found.push({
          map: id,
          kind: 'edge',
          x: t.x,
          y: t.y,
          changes: [
            {field: 'ground', from: t.ground, to: g},
            {field: slot, from: 0, to: piece},
          ],
        });
      }
    }
    // Missing connectors: a shore tile whose piece leaves a land diagonal uncovered - land at a corner
    // the piece's banks do not reach, with water (or shore) on both sides of it - gets that inner
    // corner stacked in its free slot (Below the Wishing Well (8, 28): a 16 touching the wall at its
    // north-east). Only where the land there is the ground the shore already banks onto.
    {
      const at = (x, y) => T.get(`${x},${y}`);
      const COVERS = {
        2: [
          [0, -1],
          [-1, 0],
        ],
        3: [[0, -1]],
        4: [
          [0, -1],
          [1, 0],
        ],
        9: [[-1, 0]],
        11: [[1, 0]],
        16: [
          [0, 1],
          [-1, 0],
        ],
        17: [[0, 1]],
        18: [
          [0, 1],
          [1, 0],
        ],
      };
      const INNER = {'1,1': 555, '-1,1': 556, '1,-1': 562, '-1,-1': 563};
      const solid = n =>
        n &&
        n.ground &&
        family(n.ground) !== family(WATER) &&
        ![n.bg1, n.ground2, n.fg1, n.fg2].some(v => SHORE.has(v)) &&
        !SHORE.has(n.ground) &&
        !watery(n) &&
        ![n.ground2, n.bg1, n.fg1].some(edgePiece);
      for (const t of m.tiles) {
        const slot = SHORE.has(t.bg1) ? 'bg1' : SHORE.has(t.ground2) ? 'ground2' : null;
        if (!slot || t.bg2 || t.fg1) continue;
        const v = t[slot],
          free = slot === 'bg1' ? (!t.ground2 ? 'ground2' : null) : !t.bg1 ? 'bg1' : null;
        if (!COVERS[v] || !free) continue;
        const banks = COVERS[v];
        // the piece is right where it is: its bank sides are land
        if (!banks.every(([dx, dy]) => solid(at(t.x + dx, t.y + dy)))) continue;
        const bankGround = family(at(t.x + banks[0][0], t.y + banks[0][1]).ground);
        const missing = [
          [1, 1],
          [-1, 1],
          [1, -1],
          [-1, -1],
        ].filter(([dx, dy]) => {
          // a diagonal the piece's banks do not touch
          if (banks.some(([bx, by]) => bx === dx || by === dy)) return false;
          const d = at(t.x + dx, t.y + dy);
          return (
            solid(d) &&
            family(d.ground) === bankGround &&
            !solid(at(t.x + dx, t.y)) &&
            !solid(at(t.x, t.y + dy))
          );
        });
        if (missing.length !== 1) continue;
        const [dx, dy] = missing[0];
        found.push({
          map: id,
          kind: 'edge',
          x: t.x,
          y: t.y,
          changes: [{field: free, from: 0, to: INNER[`${dx},${dy}`]}],
        });
      }
    }
    // Mountain edge gaps: rock edges are drawn on the tile beside the rock - fg1 741 where the rock
    // is to the west (its right side), 711 where it is to the south (its top), bg1 732 where it is
    // to the north (its foot), fg1 740 on water with the rock to the east (learned: the world draws
    // these 60-80% of the time). A bare tile in a row whose neighbours along the rock carry that
    // edge is a gap in it (The Overworld's lava edge at (132, 124-128), a cave's missing trim).
    {
      const ROCK = new Set([718, 719, 720, 723, 724, 725, 726]);
      const at = (x, y) => T.get(`${x},${y}`);
      const plainRock = n => n && ROCK.has(n.ground) && !n.bg1 && !n.fg1 && !n.ground2;
      const bare = n =>
        n && n.ground && !ROCK.has(n.ground) && !n.ground2 && !n.bg1 && !n.bg2 && !n.fg1 && !n.fg2;
      // [rock side dx, dy, field, piece, only on water]
      const EDGES = [
        [-1, 0, 'fg1', 741, false],
        [0, 1, 'fg1', 711, false],
        [0, -1, 'bg1', 732, false],
        [1, 0, 'fg1', 740, true],
      ];
      const carries = (n, v) => n && [n.ground2, n.bg1, n.fg1].includes(v);
      for (const t of m.tiles) {
        if (!bare(t)) continue;
        for (const [rx, ry, field, piece, water] of EDGES) {
          if (water !== (t.ground === WATER)) continue;
          if (!plainRock(at(t.x + rx, t.y + ry))) continue;
          // along the rock's side: the tiles either way that also have rock on that side
          const along = rx
            ? [
                [0, -1],
                [0, 1],
              ]
            : [
                [-1, 0],
                [1, 0],
              ];
          const drawn = along.some(([ax, ay]) => {
            const n = at(t.x + ax, t.y + ay);
            return carries(n, piece) && plainRock(at(t.x + ax + rx, t.y + ay + ry));
          });
          if (!drawn) continue;
          found.push({map: id, kind: 'rock', x: t.x, y: t.y, changes: [{field, from: 0, to: piece}]});
          break;
        }
      }
    }
    // A corner piece stacked on the same piece in the direction it banks (Gate to Babylon (1, 21)
    // over (1, 22), both 4): the lower one's bank says the upper tile is land - so the upper piece
    // is stray, where its own bank sides are land and its other sides water. It becomes land.
    {
      const at = (x, y) => T.get(`${x},${y}`);
      const piece = n =>
        n ? (SHORE.has(n.bg1) ? ['bg1', n.bg1] : SHORE.has(n.ground2) ? ['ground2', n.ground2] : null) : null;
      const BANKS = {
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
      };
      const solid = n => n && n.ground && family(n.ground) !== family(WATER) && !piece(n) && !watery(n);
      for (const t of m.tiles) {
        const pb = piece(t);
        if (!pb || !BANKS[pb[1]] || family(t.ground) === family(WATER)) continue;
        const banks = BANKS[pb[1]];
        // the tile on one of its bank sides carries the same piece, banking back toward it
        const stacked = banks.some(([dx, dy]) => {
          const b = piece(at(t.x - dx, t.y - dy));
          return b && b[1] === pb[1];
        });
        if (!stacked) continue;
        if (!banks.every(([dx, dy]) => solid(at(t.x + dx, t.y + dy)))) continue;
        found.push({map: id, kind: 'rogue', x: t.x, y: t.y, changes: [{field: pb[0], from: pb[1], to: 0}]});
      }
    }
    // Two shore defects drawn the same way everywhere (Southern Island, by the user):
    //  - an inner corner where two drawn shores meet: water with nothing on it, land only at one
    //    diagonal, the side pieces of both shores beside it -> the inner-corner piece over the land;
    //  - a shore broken by a bridge or decoration: water with a non-shore piece on bg1 between two of
    //    the same side piece along the shore's line -> that piece on ground2, under it, over the land.
    {
      const at = (x, y) => T.get(`${x},${y}`);
      const isLand = n =>
        n && n.ground && n.ground !== WATER && !SHORE.has(n.bg1) && !SHORE.has(n.ground2) && !watery(n);
      const side = n => (n ? (SHORE.has(n.bg1) ? n.bg1 : SHORE.has(n.ground2) ? n.ground2 : 0) : 0);
      // the land's ground under the shore at the bridge's ends
      const SIDE_STRAIGHT_LAND = (a, b) => (a.ground !== WATER ? a.ground : b.ground);
      // diagonal: [dx, dy, piece, the piece on the vertical neighbour's row, on the horizontal one's column]
      const CORNERS = [
        [1, 1, 555, 17, 11],
        [-1, 1, 556, 17, 9],
        [1, -1, 562, 3, 11],
        [-1, -1, 563, 3, 9],
      ];
      for (const t of m.tiles) {
        if (t.ground !== WATER) continue;
        if (!t.ground2 && !t.bg1 && !t.bg2 && !t.fg1) {
          if (ROUND.some(([dx, dy], i) => i % 2 === 0 && isLand(at(t.x + dx, t.y + dy)))) continue;
          for (const [dx, dy, piece, h, v] of CORNERS) {
            const d = at(t.x + dx, t.y + dy);
            if (!isLand(d)) continue;
            if (
              ROUND.some(
                ([ex, ey], i) => i % 2 === 1 && (ex !== dx || ey !== dy) && isLand(at(t.x + ex, t.y + ey)),
              )
            )
              continue;
            // the shore along the row (land below/above) beside it, the one down the column beside it
            if (side(at(t.x + dx, t.y)) === h && side(at(t.x, t.y + dy)) === v)
              found.push({
                map: id,
                kind: 'edge',
                x: t.x,
                y: t.y,
                changes: [
                  {field: 'ground', from: t.ground, to: d.ground},
                  {field: 'bg1', from: 0, to: piece},
                ],
              });
          }
        } else if (t.bg1 && !SHORE.has(t.bg1) && !t.ground2) {
          for (const [dx, dy, pieces] of [
            [1, 0, [3, 17]],
            [0, 1, [9, 11]],
          ]) {
            // (past the rest of the bridge: water with non-shore pieces, up to 4 tiles each way)
            const past = sgn => {
              for (let k = 1; k <= 4; k++) {
                const n = at(t.x + sgn * k * dx, t.y + sgn * k * dy);
                if (!n || n.ground !== WATER || !n.bg1 || SHORE.has(n.bg1) || n.ground2) return n;
              }
              return null;
            };
            const a = past(-1),
              b = past(1);
            // the side both ends bank on (a corner piece at an end banks on two sides: the shore
            // turning just past the bridge, Below Crendale Keep (41, 53))
            const BANKS = {
              3: [2, 3, 4, 562, 563],
              17: [16, 17, 18, 555, 556],
              9: [2, 9, 16, 556, 563],
              11: [4, 11, 18, 555, 562],
            };
            // (and the bridge's own bank side is land: a bridge running along open water is not
            // on the shore)
            const LAND_SIDE = {3: [0, -1], 17: [0, 1], 9: [-1, 0], 11: [1, 0]};
            const p = pieces.find(q => {
              if (!BANKS[q].includes(side(a)) || !BANKS[q].includes(side(b))) return false;
              const n = at(t.x + LAND_SIDE[q][0], t.y + LAND_SIDE[q][1]);
              return n && n.ground && n.ground !== WATER && !side(n);
            });
            if (!p) continue;
            found.push({
              map: id,
              kind: 'edge',
              x: t.x,
              y: t.y,
              changes: [
                {field: 'ground', from: t.ground, to: SIDE_STRAIGHT_LAND(a, b)},
                {field: 'ground2', from: 0, to: p},
              ],
            });
            break;
          }
        }
      }
    }
    // Corners: with the edges above in place, a bare tile whose neighbours' pieces call for a piece
    // (a wall face above and a wall top beside: the corner joining them) gets it.
    {
      const W = index(m);
      const proposed = new Set();
      for (const f of found)
        if (f.map === id && f.kind === 'edge') {
          proposed.add(`${f.x},${f.y}`);
          const t = {...W.get(`${f.x},${f.y}`)};
          for (const c of f.changes) t[c.field] = c.to;
          W.set(`${f.x},${f.y}`, t);
        }
      for (const t of m.tiles) {
        const w = W.get(`${t.x},${t.y}`);
        if (w !== t || t.bg2 || t.ground2 || t.bg1 || t.fg1) continue;
        // (only the corner joining a proposed edge to what is drawn)
        if (!ROUND.some(([dx, dy], i) => i % 2 === 0 && proposed.has(`${t.x + dx},${t.y + dy}`))) continue;
        const keys = pieceKeys(W, t);
        // (a corner: exactly two sides with pieces)
        const want = keys.length === 1 ? byPiecesWant(keys[0]) : null;
        if (!want || !shoreOk(W, t, want[1])) continue;
        const changes = [];
        if (want[0]) changes.push({field: 'ground2', from: 0, to: want[0]});
        if (want[1]) changes.push({field: 'bg1', from: 0, to: want[1]});
        if (changes.length) found.push({map: id, kind: 'edge', x: t.x, y: t.y, changes});
      }
    }
  }
  // One finding per tile and kind (two rules can name the same tile; applying both would fail)
  {
    const seen = new Set();
    for (let i = 0; i < found.length; i++) {
      const k = `${found[i].map},${found[i].kind},${found[i].x},${found[i].y}`;
      if (seen.has(k)) found.splice(i--, 1);
      else seen.add(k);
    }
  }
  // Areas: findings of one kind on one map within 3 tiles of each other.
  // Areas: a gap region is one; other findings of one kind on one map within 3 tiles of each other.
  const areas = [],
    byRegion = new Map();
  for (const f of found) {
    let a;
    if (f.region) {
      const k = `${f.map}:${f.region}`;
      a = byRegion.get(k);
      if (!a) byRegion.set(k, (a = {map: f.map, kind: f.kind, tiles: []})) && areas.push(a);
    } else {
      a = areas.find(
        a =>
          a.map === f.map &&
          a.kind === f.kind &&
          a.tiles.some(p => Math.abs(p.x - f.x) <= 3 && Math.abs(p.y - f.y) <= 3),
      );
      if (!a) areas.push((a = {map: f.map, kind: f.kind, tiles: []}));
    }
    a.tiles.push({x: f.x, y: f.y, changes: f.changes, ...(f.create ? {create: true} : {})});
  }
  areas.sort(byKind);
  const proposals = areas.map((a, i) => {
    const xs = a.tiles.map(p => p.x),
      ys = a.tiles.map(p => p.y);
    return {
      id: i + 1,
      map: a.map,
      mapName: maps.get(a.map)?.name ?? '',
      kind: a.kind,
      // Nothing is applied without a look at its before/after: a blink may be a real animation, a
      // hole a black square on purpose (chessboards, mazes), an edge may eat into a beach. Only by
      // explicit number, never by --ids all.
      fixable: a.kind !== 'stair',
      review: true,
      box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      center: [
        Math.round((Math.min(...xs) + Math.max(...xs)) / 2),
        Math.round((Math.min(...ys) + Math.max(...ys)) / 2),
      ],
      tiles: a.tiles,
    };
  });
  return proposals.map(p => ({...p, key: `${p.map}:${p.kind}:${p.box.join(',')}`}));
}

// The order proposals are listed in: by kind, then the biggest first, then by map.
const KIND_ORDER = {gap: 0, rogue: 1, black: 2, rock: 3, under: 4, stair: 5, hole: 6, edge: 7, blink: 8};
const byKind = (a, b) =>
  KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.tiles.length - a.tiles.length || a.map - b.map;
// Proposals scanned map by map (some kept from earlier scans), in that order and numbered again.
export function sortProposals(list) {
  return [...list].sort(byKind).map((p, i) => ({...p, id: i + 1}));
}

// A copy of the map with the proposal's changes made, or null if a tile no longer is as scanned.
export function applyProposal(map, proposal) {
  const m = structuredClone(map),
    T = index(m);
  for (const s of proposal.tiles) {
    let t = T.get(`${s.x},${s.y}`);
    if (!t && s.create) {
      t = {
        ground: 0,
        ground2: 0,
        bg1: 0,
        bg2: 0,
        fg1: 0,
        fg2: 0,
        x: s.x,
        y: s.y,
        att: 0,
        attData: [0, 0, 0, 0],
        att2: 0,
      };
      m.tiles.push(t);
      T.set(`${s.x},${s.y}`, t);
    } else if (!t || s.create) return null;
    if (!s.changes.every(c => t[c.field] === c.from)) return null;
    for (const c of s.changes) t[c.field] = c.to;
  }
  return m;
}
