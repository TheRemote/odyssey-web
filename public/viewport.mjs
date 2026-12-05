// The scrolling view (docs/world-merge.md), shared by the client and the server.
// The canvas shows VIEW x VIEW tiles. The camera centres the player's sprite and is
// clamped to the map, so the player only moves off-centre near the map's edges.
export const TILE = 32;
export const VIEW = 12;
// How far (in tiles, each axis) a player can see: the camera is at most VIEW-1 tiles
// from the player when it is clamped at an edge, plus one tile of slack while scrolling.
export const SIGHT = VIEW;

// Camera origin in pixels for a player whose sprite's top-left is at (px, py).
export function camera(width, height, px, py) {
  const clamp = (v, size) =>
    size * TILE <= VIEW * TILE
      ? (size * TILE - VIEW * TILE) / 2
      : Math.max(0, Math.min(size * TILE - VIEW * TILE, v));
  return {
    x: clamp(px + TILE / 2 - (VIEW * TILE) / 2, width),
    y: clamp(py + TILE / 2 - (VIEW * TILE) / 2, height),
  };
}
// Whether a viewer at (vx, vy) can see the tile (x, y) on the same map.
export const inSight = (vx, vy, x, y) => Math.abs(x - vx) <= SIGHT && Math.abs(y - vy) <= SIGHT;
