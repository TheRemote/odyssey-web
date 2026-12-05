// Read-only original two-buffer tile animation.
// modOdyssey.bas:1386-1391,1784-1787,2240-2244; modMap.bas:231-289.
import {SOURCE_FRAME_MS} from './animation.mjs';
const HALF_CYCLE = 10 * SOURCE_FRAME_MS;
export function mapAnimationFrame(now) {
  if (!Number.isFinite(now)) throw new RangeError('Map animation time must be finite.');
  return Math.floor(Math.max(0, now) / HALF_CYCLE) % 2;
}
export function tileAnimationLayers(tile, frame) {
  if (frame !== 0 && frame !== 1) throw new RangeError('Map animation frame must be0 or1.');
  return {
    background: frame === 1 && tile.bg2 > 0 ? 'bg2' : 'bg1',
    foreground: frame === 1 && tile.fg2 > 0 ? 'fg2' : 'fg1',
  };
}
