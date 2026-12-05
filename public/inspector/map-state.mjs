// The inspector: world map editor (frmMain map edit + frmMapAtt + frmMapProperties, world maps) (inspector.mjs wires the page).
import {ed} from './base.mjs';
import {ui} from './state.mjs';

const SLOT = {ground: 0, ground2: 1, bg1: 2, bg2: 3, fg1: 4, fg2: 5, att: 6, att2: 11};

const MODES = [
  ['tiles', 'Tiles'],
  ['zones', 'Zones'],
  ['spawns', 'Spawn areas'],
  ['npcs', 'NPCs'],
  ['edges', 'Edges'],
  ['map', 'Map'],
];

const ZOOMS = [2, 1.5, 1, 0.5, 0.25, 0.125, 0.0625];

const key = (cx, cy) => `${cx},${cy}`;

const blankPacked = () => Array.from({length: 144}, () => Array(12).fill(0));

function packedAt(x, y) {
  const c = ed.chunks.get(key(Math.floor(x / 12), Math.floor(y / 12)));
  return c ? c.tiles[(y % 12) * 12 + (x % 12)] : null;
}

const inMap = (x, y) => x >= 0 && y >= 0 && x < ui.draft.width && y < ui.draft.height;

const regionList = mode =>
  mode === 'zones'
    ? ui.draft.zones
    : mode === 'spawns'
      ? ui.draft.spawns
      : mode === 'npcs'
        ? ui.draft.npcs
        : mode === 'edges'
          ? ui.draft.edges
          : null;

const selectedRegion = () => ed.sel && regionList(ed.sel.mode)?.[ed.sel.index];

export {MODES, SLOT, ZOOMS, blankPacked, inMap, key, packedAt, regionList, selectedRegion};
