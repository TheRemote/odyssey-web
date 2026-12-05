// The inspector: map regions (inspector.mjs wires the page).
import {draw} from './map-drawing.mjs';
import {ed} from '../inspector.mjs';
import {regionList, selectedRegion} from './map-state.mjs';
import {renderSide} from './map-forms.mjs';
import {snapshotMeta} from './map-undo.mjs';
import {ui} from './state.mjs';

function regionsAt(mode, x, y) {
  const list = regionList(mode),
    hits = [];
  list.forEach((r, i) => {
    if (
      mode === 'npcs'
        ? r.x === x && r.y === y
        : mode === 'edges'
          ? (e => {
              const v = e.dir === 'left' || e.dir === 'right';
              return v
                ? x === e.x && y >= e.y && y < e.y + e.length
                : y === e.y && x >= e.x && x < e.x + e.length;
            })(r)
          : x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2
    )
      hits.push(i);
  });
  if (mode === 'npcs' && !hits.length) {
    let best = -1,
      bd = Infinity;
    list.forEach((n, i) => {
      const d = Math.max(Math.abs(n.x - x), Math.abs(n.y - y));
      if (d <= n.radius && d < bd) {
        bd = d;
        best = i;
      }
    });
    if (best >= 0) hits.push(best);
  }
  return mode === 'zones' ? hits.reverse() : hits; // topmost zone first
}

function select(mode, index) {
  ed.sel = index === null || index < 0 ? null : {mode, index};
  renderSide();
  draw();
}

function regionDown(e, x, y) {
  const mode = ed.mode,
    r = selectedRegion();
  if (e.shiftKey) {
    ed.drag = {kind: 'new', from: [x, y], rect: {x1: x, y1: y, x2: x, y2: y}};
    draw();
    return;
  }
  if (r && ed.sel.mode === mode) {
    if (mode === 'zones' || mode === 'spawns') {
      const inside = x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2;
      if (inside) {
        const sides = {l: x === r.x1, r: x === r.x2, t: y === r.y1, b: y === r.y2};
        const resize =
          (sides.l || sides.r || sides.t || sides.b) && (r.x2 > r.x1 || r.y2 > r.y1) && !e.altKey;
        snapshotMeta();
        ed.drag = {kind: resize ? 'resize' : 'move', sides, from: [x, y], start: {...r}};
        return;
      }
    } else if (
      (mode === 'npcs' && r.x === x && r.y === y) ||
      (mode === 'edges' && regionsAt('edges', x, y).includes(ed.sel.index))
    ) {
      snapshotMeta();
      ed.drag = {kind: 'move', from: [x, y], start: {...r}};
      return;
    }
  }
  const hits = regionsAt(mode, x, y),
    k = `${mode}:${x},${y}`;
  ed.pick.n = ed.pick.key === k ? ed.pick.n + 1 : 0;
  ed.pick.key = k;
  select(mode, hits.length ? hits[ed.pick.n % hits.length] : null);
}

function regionMove(x, y) {
  const d = ed.drag,
    r = selectedRegion();
  if (!d) return;
  if (d.kind === 'new') {
    const [fx, fy] = d.from;
    d.rect = {
      x1: Math.max(0, Math.min(fx, x)),
      y1: Math.max(0, Math.min(fy, y)),
      x2: Math.min(ui.draft.width - 1, Math.max(fx, x)),
      y2: Math.min(ui.draft.height - 1, Math.max(fy, y)),
    };
    draw();
    return;
  }
  if (!r) return;
  const dx = x - d.from[0],
    dy = y - d.from[1],
    s = d.start;
  if (ed.mode === 'npcs' || ed.mode === 'edges') {
    r.x = Math.max(0, Math.min(ui.draft.width - 1, s.x + dx));
    r.y = Math.max(0, Math.min(ui.draft.height - 1, s.y + dy));
  } else if (d.kind === 'move') {
    const w = s.x2 - s.x1,
      hh = s.y2 - s.y1;
    r.x1 = Math.max(0, Math.min(ui.draft.width - 1 - w, s.x1 + dx));
    r.y1 = Math.max(0, Math.min(ui.draft.height - 1 - hh, s.y1 + dy));
    r.x2 = r.x1 + w;
    r.y2 = r.y1 + hh;
  } else {
    const c = (v, max) => Math.max(0, Math.min(max, v));
    if (d.sides.l) r.x1 = Math.min(c(s.x1 + dx, ui.draft.width - 1), r.x2);
    if (d.sides.r) r.x2 = Math.max(c(s.x2 + dx, ui.draft.width - 1), r.x1);
    if (d.sides.t) r.y1 = Math.min(c(s.y1 + dy, ui.draft.height - 1), r.y2);
    if (d.sides.b) r.y2 = Math.max(c(s.y2 + dy, ui.draft.height - 1), r.y1);
  }
  draw();
}

function regionUp() {
  const d = ed.drag;
  ed.drag = null;
  if (!d) return;
  if (d.kind === 'new') {
    const r = d.rect;
    snapshotMeta();
    if (ed.mode === 'zones') {
      const id = nextId('zone');
      ui.draft.zones.push({id, name: `Zone ${id}`, ...r, music: null, flags: null, flags2: null, boot: null});
      select('zones', ui.draft.zones.length - 1);
    } else if (ed.mode === 'spawns') {
      const id = nextId('area');
      ui.draft.spawns.push({
        id,
        ...r,
        monsters: Array.from({length: 10}, () => ({monster: 0, rate: 0})),
        flags: 0,
        flags2: 0,
      });
      select('spawns', ui.draft.spawns.length - 1);
    } else if (ed.mode === 'npcs') {
      const id = Math.max(0, ...ui.draft.npcs.map(n => n.id)) + 1;
      ui.draft.npcs.push({
        id,
        npc: ui.content.npcs[0]?.id ?? 1,
        x: r.x1,
        y: r.y1,
        radius: Math.max(1, r.x2 - r.x1, r.y2 - r.y1),
      });
      select('npcs', ui.draft.npcs.length - 1);
    } else if (ed.mode === 'edges') {
      const horizontal = r.x2 - r.x1 >= r.y2 - r.y1,
        x = r.x1,
        y = r.y1,
        length = horizontal ? r.x2 - r.x1 + 1 : r.y2 - r.y1 + 1;
      const dir = horizontal
        ? y === ui.draft.height - 1
          ? 'down'
          : 'up'
        : x === ui.draft.width - 1
          ? 'right'
          : 'left';
      ui.draft.edges.push({x, y, dir, length, block: true});
      select('edges', ui.draft.edges.length - 1);
    }
    return;
  }
  renderSide();
}

function nextId(kind) {
  const used = new Set(kind === 'zone' ? ui.draft.zones.map(z => z.id) : ui.draft.spawns.map(a => a.id));
  let n = ed.free[kind];
  while (used.has(n)) n++;
  ed.free[kind] = n + 1;
  return n;
}

function removeSelected() {
  const list = regionList(ed.sel?.mode);
  if (!list || !selectedRegion()) return;
  snapshotMeta();
  list.splice(ed.sel.index, 1);
  select(ed.sel.mode, null);
}

function reorder(delta) {
  const list = regionList(ed.sel?.mode),
    i = ed.sel?.index,
    j = i + delta;
  if (!list || j < 0 || j >= list.length) return;
  snapshotMeta();
  [list[i], list[j]] = [list[j], list[i]];
  select(ed.sel.mode, j);
}

export {regionDown, regionMove, regionUp, removeSelected, reorder, select};
