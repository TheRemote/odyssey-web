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
const WATER = 10;
// The shore pieces: water with a bank facing the land (docs/map-editing-rules.md).
const SHORE = new Set([2, 3, 4, 9, 11, 16, 17, 18, 555, 556, 562, 563]);
const index = m => new Map(m.tiles.map(t => [`${t.x},${t.y}`, t]));
const drawn = t => !!(t.ground || t.ground2 || t.bg1 || t.bg2 || t.fg1 || t.fg2);

// maps: Map(id -> runtime map). only: a Set of map ids to look at (null: all). Returns proposals
// [{id, key, map, mapName, kind, fixable, review, box, center, tiles: [{x, y, changes}]}].
export function scanMaps(maps, {only = null} = {}) {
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
      const n = T.get(`${t.x + dx},${t.y + dy}`);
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
      for (let by = 0; by < BH; by++)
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
          // The plain tiles bordering the region: what it is filled with.
          const base = new Map();
          for (const [cx, cy] of blocks)
            for (let i = -1; i <= 12; i++)
              for (const [x, y] of [
                [cx * 12 + i, cy * 12 - 1],
                [cx * 12 + i, cy * 12 + 12],
                [cx * 12 - 1, cy * 12 + i],
                [cx * 12 + 12, cy * 12 + i],
              ]) {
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
          const filled = [];
          for (const [cx, cy] of blocks)
            for (let j = 0; j < 12; j++) for (let i = 0; i < 12; i++) filled.push([cx * 12 + i, cy * 12 + j]);
          const plain = {ground, ground2: 0, bg1: 0, bg2: 0, fg1: 0, fg2: 0, att};
          const same = (p, q) =>
            p.ground === q.ground &&
            p.ground2 === q.ground2 &&
            p.bg1 === q.bg1 &&
            p.bg2 === q.bg2 &&
            p.fg1 === q.fg1 &&
            p.fg2 === q.fg2 &&
            p.att === q.att;
          // Fill by extrusion, never by growth (growing from every side at once met in staircases):
          // every tile copies the drawn tile straight across from the nearest side whose
          //     border changes along it (lines cross that side: a shore, a wall, a river), else from
          //     the nearest side - so each line keeps its direction. Decorations (trees, on fg
          //     alone) are not copied.
          const todo = new Set(filled.map(([x, y]) => `${x},${y}`));
          // (what makes a line: ground, blocking, edge pieces - not decorations like trees)
          const look = q => (q ? `${q.ground},${q.ground2},${SHORE.has(q.bg1) ? q.bg1 : 0},${q.att}` : '');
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
                if (q.ground2 || q.bg1 || q.fg1) {
                  const other = n => n && n.ground && n.ground !== q.ground;
                  const behind = T.get(`${x + (k + 1) * dx},${y + (k + 1) * dy}`),
                    sides = [-1, 1].map(sgn =>
                      T.get(`${x + k * dx + (dy ? sgn : 0)},${y + k * dy + (dx ? sgn : 0)}`),
                    );
                  if (behind && !other(behind) && sides.filter(other).length === 1) return [q, k, true];
                }
                for (let j = 0; j < 3; j++) {
                  const p0 = T.get(`${x + (k + j) * dx},${y + (k + j) * dy}`),
                    p1 = T.get(`${x + (k + j + 1) * dx},${y + (k + j + 1) * dy}`);
                  if (p0 && p1 && same(p0, p1)) return [p0, k];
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
              if (!q.ground || !behind || look(behind) !== look(q)) continue;
              if (
                [-1, 1].some(sgn => {
                  const n = T.get(`${bx + (dy ? sgn : 0)},${by + (dx ? sgn : 0)}`);
                  return (
                    n &&
                    n.ground &&
                    look(n) !== look(q) &&
                    look(T.get(`${bx + (dy ? sgn : 0) + dx},${by + (dx ? sgn : 0) + dy}`)) === look(n)
                  );
                })
              )
                lines++;
            }
            sideLines[`${dx},${dy}`] = lines > 0;
          }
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
              const score = (sideLines[`${dx},${dy}`] ? 0 : 1000) + r[1];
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
            const plan = [];
            for (const [x, y] of filled) {
              const t = V.get(`${x},${y}`);
              if (t.ground !== WATER || t.ground2 || t.bg1 || t.bg2 || t.fg1) continue;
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
              const land = N || E || S || W || SE || SW || NE || NW;
              if (piece && banked(land)) plan.push([x, y, piece, land]);
            }
            for (const [x, y, piece, land] of plan)
              V.set(`${x},${y}`, {...V.get(`${x},${y}`), bg1: piece, ground: land});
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
            found.push({map: id, kind: 'gap', x, y, changes, create: true, region: `${bx},${by}`});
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
      if (!t.bg2 && !t.ground2 && !t.bg1) {
        // The exact situation (8 neighbours) if it is common enough, else the 4 sides alone.
        const k8 = situation(T, t),
          want = (k8 && (drawnAs.get(k8)?.size ? consensusOr(k8) : null)) ?? consensus(situation(T, t, true));
        if (want && want.rarity(`${t.ground2},${t.bg1}`) <= 0.3) {
          const changes = [];
          if (want.pieces[0] !== t.ground2)
            changes.push({field: 'ground2', from: t.ground2, to: want.pieces[0]});
          if (want.pieces[1] !== t.bg1) changes.push({field: 'bg1', from: t.bg1, to: want.pieces[1]});
          if (changes.length) found.push({map: id, kind: 'edge', x, y, changes});
        }
      }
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
  const order = {gap: 0, under: 1, stair: 2, hole: 3, edge: 4, blink: 5};
  areas.sort((a, b) => order[a.kind] - order[b.kind] || b.tiles.length - a.tiles.length || a.map - b.map);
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
