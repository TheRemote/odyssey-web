// Map fixes (docs/map-editing-rules.md): what looks wrong across the world's maps, as proposals
// per area - the shared part of tools/map_fix.mjs and the inspector's Map fixes tab.
//
//   edge   a tile on an edge (beside another ground) drawn unlike the same situation everywhere
//          else - its pieces (ground2, bg1) missing or odd: the pieces the rest use. Learned from
//          the maps, so each tileset keeps its own edge set (ice, sand, rock, water).
//   gap    a 12x12 block never filled (black) beside drawn tiles: the nearest tile's ground
//   under  a shore piece over water ground (blue bleeding through its corner): the land's ground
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
    // gap: a 12x12 block of the map never filled (black), beside drawn tiles: each of its tiles
    // takes the ground and blocking of the nearest drawn tile (then the edge pass edges it).
    for (let cy = 0; cy < m.height / 12; cy++)
      for (let cx = 0; cx < m.width / 12; cx++) {
        if (T.has(`${cx * 12},${cy * 12}`)) continue;
        const near = new Map(),
          q = [];
        for (let i = 0; i < 12; i++)
          for (const [x, y] of [
            [cx * 12 + i, cy * 12 - 1],
            [cx * 12 + i, cy * 12 + 12],
            [cx * 12 - 1, cy * 12 + i],
            [cx * 12 + 12, cy * 12 + i],
          ]) {
            const n = T.get(`${x},${y}`);
            if (n && n.ground) q.push([x, y, n]);
          }
        if (!q.length) continue;
        const inside = (x, y) => x >= cx * 12 && x < cx * 12 + 12 && y >= cy * 12 && y < cy * 12 + 12;
        for (let i = 0; i < q.length; i++) {
          const [x, y, src] = q[i];
          for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ]) {
            const k = `${x + dx},${y + dy}`;
            if (!inside(x + dx, y + dy) || near.has(k)) continue;
            near.set(k, src);
            q.push([x + dx, y + dy, src]);
          }
        }
        for (const [k, src] of near) {
          const [x, y] = k.split(',').map(Number);
          found.push({
            map: id,
            kind: 'gap',
            x,
            y,
            changes: [
              {field: 'ground', from: 0, to: src.ground},
              ...(src.att === 1 ? [{field: 'att', from: 0, to: 1}] : []),
            ],
            create: true,
          });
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
  const areas = [];
  for (const f of found) {
    let a = areas.find(
      a =>
        a.map === f.map &&
        a.kind === f.kind &&
        a.tiles.some(p => Math.abs(p.x - f.x) <= 3 && Math.abs(p.y - f.y) <= 3),
    );
    if (!a) areas.push((a = {map: f.map, kind: f.kind, tiles: []}));
    a.tiles.push({x: f.x, y: f.y, changes: f.changes, ...(f.create ? {create: true} : {})});
  }
  const order = {gap: 0, under: 1, hole: 2, edge: 3, blink: 4};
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
      fixable: true,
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
