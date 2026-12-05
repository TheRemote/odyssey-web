// Server/modConstants.bas MaxMaps = 3000 and modArrays.bas Map(1 To 3000): every
// map number exists. A number with no saved record is a blank map (no name, tiles,
// NPC, music or monsters; attribute 0 everywhere), and players can be warped there
// like any other map, as in the original.
//
// World merge (docs/world-merge.md): original maps that were stitched into a bigger
// map (`retired`, from data/game/legacy.json) are no longer maps of their own.
//
// Iteration, size and the map index cover the stored maps only; blank maps are made
// on demand and kept aside. Storing a map (an inspector edit) replaces its blank;
// deleting one makes the number blank again.
import {MAX_MAPS, blankMap} from './map.mjs';
export {MAX_MAPS};

export class MapTable extends Map {
  constructor(entries, {retired = new Map()} = {}) {
    super(entries);
    this.blanks = new Map();
    this.retired = retired;
  }
  valid(id) {
    return Number.isInteger(id) && id >= 1 && id <= MAX_MAPS && (super.has(id) || !this.retired.has(id));
  }
  // A saved map record (not a blank).
  stored(id) {
    return super.has(id);
  }
  has(id) {
    return super.has(id) || this.valid(id);
  }
  get(id) {
    if (super.has(id)) return super.get(id);
    if (!this.valid(id)) return undefined;
    if (!this.blanks.has(id)) this.blanks.set(id, blankMap(id));
    return this.blanks.get(id);
  }
  set(id, map) {
    this.blanks?.delete(id);
    return super.set(id, map);
  }
  // Where an original map number went: {map, x, y} of its block, or null.
  retiredTo(id) {
    return this.retired.get(id) ?? null;
  }
}
