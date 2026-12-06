#!/usr/bin/env node
// Map fixes across the world (docs/map-editing-rules.md): find what looks wrong, propose a fix
// per area, and apply only the areas approved.
//
//   node tools/map_fix.mjs scan  <dir> [--maps 1,203]   proposals from <dir>/sessions-content.json
//   node tools/map_fix.mjs apply <dir> --ids 3,7,12      apply those proposals to that content
//
// <dir> holds a copy of the live content (tools/map_fix_live.sh pull). scan writes
// <dir>/proposals.json and prints a summary; apply edits <dir>/sessions-content.json through the
// server's own content store (the same checks as the inspector), so it can be installed as is.
//
// Every proposal needs approval by number after looking at tools/map_fix_preview.py's report: in
// trials only some proposals of each kind were improvements (see docs/map-editing-rules.md).
//
// What it looks for:
//   edge   land beside water (ground 10) with no water-edge piece: the piece by the rules (bg1)
//   hole   a tile with no graphic at all, amid drawn tiles: the ground most common around it
//   blink  a scenery piece on bg2 (an animation frame) with nothing on bg1: moved to bg1 - for
//          review only (some are animations on purpose); never applied by --ids all
//   neck   land one tile wide between water on both sides: reported, not fixed (needs reshaping)
import fs from 'node:fs';
import path from 'node:path';
import {createServer} from '../server.mjs';
import {packMap} from '../public/world-map.mjs';

const [mode, dirArg, ...rest] = process.argv.slice(2);
if (!['scan', 'apply'].includes(mode) || !dirArg) {
  console.error('usage: map_fix.mjs scan|apply <dir> [--maps 1,2] [--ids 1,2|all]');
  process.exit(2);
}
const dir = path.resolve(dirArg);
const opt = name => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : null;
};
const WATER = 10;
// The water-edge pieces (bg1 on the land tile), by where the water is.
const INNER = {NW: 555, NE: 556, SW: 562, SE: 563},
  SIDE = {S: 3, E: 9, W: 11, N: 17},
  OUTER = {SE: 2, SW: 4, NE: 16, NW: 18};
const EDGE_PIECES = new Set([...Object.values(INNER), ...Object.values(SIDE), ...Object.values(OUTER)]);

const server = await createServer({
  joinGame: false,
  saveFile: path.join(dir, 'sessions.json'),
  exposeInternals: true,
});
const {maps, saveContent} = server.internals;

const index = m => new Map(m.tiles.map(t => [`${t.x},${t.y}`, t]));
const drawn = t => !!(t.ground || t.ground2 || t.bg1 || t.bg2 || t.fg1 || t.fg2);

if (mode === 'scan') {
  const only = opt('maps') ? new Set(opt('maps').split(',').map(Number)) : null;
  // Grounds that carry their own shore (a sand-beach tile): beside water they are mostly left
  // without a piece across the world, so the lack of one there is not a fault.
  const shore = new Map();
  for (const [, m] of maps) {
    const T = index(m);
    for (const t of m.tiles) {
      if (t.ground === WATER || !t.ground) continue;
      const wet = [
        [0, 1],
        [1, 0],
        [0, -1],
        [-1, 0],
      ].some(([dx, dy]) => T.get(`${t.x + dx},${t.y + dy}`)?.ground === WATER);
      if (!wet) continue;
      const e = shore.get(t.ground) ?? {edged: 0, bare: 0};
      if (EDGE_PIECES.has(t.bg1) || t.ground2) e.edged++;
      else e.bare++;
      shore.set(t.ground, e);
    }
  }
  // Edges are proposed only on grounds that, beside water, usually do get an edge piece across the
  // world (rock, earth): built things (bridges, walls, docks, swamp grass) meet water as they are.
  const edgedGround = g => {
    const e = shore.get(g);
    return !!e && e.edged >= 20 && e.edged >= 2 * e.bare;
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
    // Water, and water whose own overlay already draws the bank (a shore drawn from the water's
    // side, like 711 along Calindori): beside that, a piece on the land would cut a channel in.
    const wet = (x, y) => T.get(`${x},${y}`)?.ground === WATER;
    const banked = (x, y) => {
      const n = T.get(`${x},${y}`);
      return n?.ground === WATER && !!(n.bg1 || n.fg1 || n.ground2);
    };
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
      // edge / neck
      if (t.ground !== WATER && t.ground && !t.ground2 && !t.bg1 && !t.bg2 && edgedGround(t.ground)) {
        if (
          [
            [0, -1],
            [1, 0],
            [0, 1],
            [-1, 0],
          ].some(([dx, dy]) => banked(x + dx, y + dy))
        )
          continue;
        const N = wet(x, y - 1),
          E = wet(x + 1, y),
          S = wet(x, y + 1),
          W = wet(x - 1, y);
        if ((N && S) || (E && W)) {
          found.push({map: id, kind: 'neck', x, y, changes: []});
          continue;
        }
        let piece = 0;
        if (N && W) piece = INNER.NW;
        else if (N && E) piece = INNER.NE;
        else if (S && W) piece = INNER.SW;
        else if (S && E) piece = INNER.SE;
        else if (S) piece = SIDE.S;
        else if (E) piece = SIDE.E;
        else if (W) piece = SIDE.W;
        else if (N) piece = SIDE.N;
        else if (wet(x + 1, y + 1)) piece = OUTER.SE;
        else if (wet(x - 1, y + 1)) piece = OUTER.SW;
        else if (wet(x + 1, y - 1)) piece = OUTER.NE;
        else if (wet(x - 1, y - 1)) piece = OUTER.NW;
        if (piece) found.push({map: id, kind: 'edge', x, y, changes: [{field: 'bg1', from: 0, to: piece}]});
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
    a.tiles.push({x: f.x, y: f.y, changes: f.changes});
  }
  const order = {hole: 0, edge: 1, blink: 2, neck: 3};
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
      fixable: a.kind !== 'neck',
      review: true,
      box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      center: [
        Math.round((Math.min(...xs) + Math.max(...xs)) / 2),
        Math.round((Math.min(...ys) + Math.max(...ys)) / 2),
      ],
      tiles: a.tiles,
    };
  });
  fs.writeFileSync(path.join(dir, 'proposals.json'), JSON.stringify(proposals, null, 1));
  const count = k => proposals.filter(p => p.kind === k);
  for (const k of ['hole', 'edge', 'blink', 'neck'])
    console.log(
      `${k.padEnd(5)} ${String(count(k).length).padStart(4)} areas, ${count(k).reduce((n, p) => n + p.tiles.length, 0)} tiles`,
    );
  console.log(`wrote ${path.join(dir, 'proposals.json')}`);
}

if (mode === 'apply') {
  const proposals = JSON.parse(fs.readFileSync(path.join(dir, 'proposals.json'), 'utf8'));
  const ids = opt('ids');
  if (!ids) throw new Error('--ids required (numbers from proposals.json, or "all")');
  const chosen = proposals.filter(
    p => p.fixable && (ids === 'all' ? !p.review : ids.split(',').map(Number).includes(p.id)),
  );
  const byMap = new Map();
  for (const p of chosen) byMap.set(p.map, [...(byMap.get(p.map) ?? []), p]);
  let tiles = 0;
  for (const [id, list] of byMap) {
    const m = structuredClone(maps.get(id)),
      T = index(m);
    for (const p of list)
      for (const s of p.tiles) {
        const t = T.get(`${s.x},${s.y}`);
        // Only where the tile is still as scanned (the map may have changed since).
        if (!s.changes.every(c => t[c.field] === c.from)) {
          console.log(`skipped ${id} ${s.x},${s.y} (changed since the scan)`);
          continue;
        }
        for (const c of s.changes) t[c.field] = c.to;
        tiles++;
      }
    console.log(`map ${id}: ${list.length} areas`, saveContent('maps', id, packMap(m)).applied);
  }
  console.log(`applied ${chosen.length} areas, ${tiles} tiles`);
  await new Promise(r => setTimeout(r, 2500));
}
process.exit(0);
