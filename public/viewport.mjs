// How far players see (docs/world-merge.md), shared by the client and the server. The canvas
// shows VIEW x VIEW tiles, its camera centred on the player and clamped to the map.
const VIEW = 12;
// How far (in tiles, each axis) a player can see: the camera is at most VIEW-1 tiles
// from the player when it is clamped at an edge, plus one tile of slack while scrolling.
export const SIGHT = VIEW;

// Whether a viewer at (vx, vy) can see the tile (x, y) on the same map.
export const inSight = (vx, vy, x, y) => Math.abs(x - vx) <= SIGHT && Math.abs(y - vy) <= SIGHT;
