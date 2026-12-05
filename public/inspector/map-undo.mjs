// The inspector: map undo (inspector.mjs wires the page).
import {draw, sizeSpace} from './map-drawing.mjs';
import {ed} from '../inspector.mjs';
import {renderSide} from './map-forms.mjs';
import {selectedRegion} from './map-state.mjs';
import {ui} from './state.mjs';

function metaJSON() {
  return JSON.stringify({
    name: ui.draft.name,
    width: ui.draft.width,
    height: ui.draft.height,
    zones: ui.draft.zones,
    npcs: ui.draft.npcs,
    spawns: ui.draft.spawns,
    edges: ui.draft.edges,
  });
}

function beginUndo() {
  const entry = {chunks: new Map(), meta: null};
  ed.undo.push(entry);
  if (ed.undo.length > 100) ed.undo.shift();
  ed.redo = [];
  return entry;
}

function rememberChunk(entry, k) {
  if (entry && !entry.chunks.has(k)) {
    const c = ed.chunks.get(k);
    entry.chunks.set(k, c ? JSON.stringify(c) : null);
  }
}

function snapshotMeta() {
  const e = beginUndo();
  e.meta = metaJSON();
}

function applyUndo(from, to) {
  const e = from.pop();
  if (!e) return;
  const back = {chunks: new Map(), meta: e.meta ? metaJSON() : null};
  for (const [k, saved] of e.chunks) {
    const c = ed.chunks.get(k);
    back.chunks.set(k, c ? JSON.stringify(c) : null);
    if (saved) ed.chunks.set(k, JSON.parse(saved));
    else ed.chunks.delete(k);
    markChunk(k);
  }
  if (e.meta) {
    Object.assign(ui.draft, JSON.parse(e.meta));
    if (ed.sel && !selectedRegion()) ed.sel = null;
    renderSide();
  }
  to.push(back);
  sizeSpace();
  draw();
}

function markChunk(k) {
  ed.dirty.add(k);
  if (ed.chunks.has(k)) ed.removed.delete(k);
  else ed.removed.add(k);
  ed.cache.delete(k);
}

export {applyUndo, beginUndo, markChunk, metaJSON, rememberChunk, snapshotMeta};
