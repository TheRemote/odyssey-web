// The inspector: world map editor (frmMain map edit + frmMapAtt + frmMapProperties, world maps) (inspector.mjs wires the page).
import {ed} from '../inspector.mjs';
import {ui} from './state.mjs';

// World maps (docs/world-merge.md): the original 12x12 maps stitched into one scrolling
// map. Tiles are kept as 12x12 chunks of packed tiles (public/world-map.mjs packTile);
// zones, NPC placements, spawn areas and edges are rectangles/points over the map.
const LAYERS = [
  ['ground', 'Ground'],
  ['ground2', 'Ground 2'],
  ['bg1', 'Background 1'],
  ['bg2', 'Background 2'],
  ['fg1', 'Foreground 1'],
  ['fg2', 'Foreground 2'],
  ['att', 'Attribute'],
  ['att2', 'Attribute 2'],
];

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

export {LAYERS, MODES, SLOT, ZOOMS, blankPacked, inMap, key, packedAt, regionList, selectedRegion};
