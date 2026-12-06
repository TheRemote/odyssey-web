// Getting around (web-port conveniences, not in the original client): an overview image of the
// current map, the corner minimap and the full world map drawn from it, a compass toward the
// quest waypoint, and the paths click-to-walk follows.

/* ------------------------------------------------------------------ tile colours */
// The average colour of a tile picture: ground tiles are opaque; overlay tiles (black is see-
// through) give their colour and how much of the tile they cover.
// Tile pictures shrunk to 8×8 pixels (RGBA; black is see-through on the overlay layers), for
// the minimap and map pictures.
const BLOCK_PX = 8;
export class TileColors {
  constructor(tiles, overlays) {
    this.tiles = tiles;
    this.overlays = overlays;
    this.cache = new Map();
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = BLOCK_PX;
    this.ctx = this.canvas.getContext('2d', {willReadFrequently: true});
  }
  block(sheet, v, overlay) {
    const key = `${overlay ? 'o' : 'g'}${v}`;
    if (this.cache.has(key)) return this.cache.get(key);
    let out = null;
    try {
      const x = this.ctx;
      x.clearRect(0, 0, BLOCK_PX, BLOCK_PX);
      x.imageSmoothingEnabled = true;
      x.imageSmoothingQuality = 'high';
      x.drawImage(sheet, ((v - 1) % 7) * 32, Math.floor((v - 1) / 7) * 32, 32, 32, 0, 0, BLOCK_PX, BLOCK_PX);
      out = x.getImageData(0, 0, BLOCK_PX, BLOCK_PX).data.slice();
    } catch {
      out = null;
    }
    this.cache.set(key, out);
    return out;
  }
  ground(v) {
    return v > 0 ? this.block(this.tiles, v, false) : null;
  }
  overlay(v) {
    return v > 0 ? this.block(this.overlays, v, true) : null;
  }
}

// The map in small: each tile is its art shrunk to ppt×ppt pixels (8; 4 or 2 for larger maps,
// to keep the picture's memory reasonable), the layers over the ground mixed in by how much
// they cover. canvas.ppt says the size.
export function buildOverview(map, colors) {
  const n = map.width * map.height,
    ppt = n > 200000 ? 2 : n > 90000 ? 4 : 8,
    W = map.width * ppt,
    H = map.height * ppt;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  c.ppt = ppt;
  const x = c.getContext('2d'),
    img = x.createImageData(W, H),
    d = img.data,
    step = BLOCK_PX / ppt;
  for (const t of map.tiles) {
    if (!t) continue;
    const g = colors.ground(t.ground),
      layers = [t.ground2, t.bg1, t.bg2, t.fg1, t.fg2].map(v => colors.overlay(v)).filter(Boolean);
    for (let py = 0; py < ppt; py++)
      for (let px = 0; px < ppt; px++) {
        const si = (py * step * BLOCK_PX + px * step) * 4;
        let r = g?.[si] ?? 0,
          gr = g?.[si + 1] ?? 0,
          b = g?.[si + 2] ?? 0;
        for (const o of layers) {
          const a = o[si + 3] / 255;
          if (!a) continue;
          r += (o[si] - r) * a;
          gr += (o[si + 1] - gr) * a;
          b += (o[si + 2] - b) * a;
        }
        const i = ((t.y * ppt + py) * W + t.x * ppt + px) * 4;
        d[i] = r;
        d[i + 1] = gr;
        d[i + 2] = b;
        d[i + 3] = 255;
      }
  }
  x.putImageData(img, 0, 0);
  return c;
}

/* ------------------------------------------------------------------ landmarks and fog */
// Landmarks: an NPC's first service as a letter, a quest entrance as "!".
const SERVICE = {
  shop: ['$', '#ffd34d'],
  trade: ['T', '#c79bff'],
  bank: ['B', '#d9a066'],
  repair: ['R', '#c0c0c0'],
};
function glyph(x, cx, cy, text, color, size = 10) {
  x.save();
  x.font = `bold ${size}px Verdana, sans-serif`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillStyle = '#000';
  x.beginPath();
  x.arc(cx, cy, size * 0.62, 0, Math.PI * 2);
  x.fill();
  x.strokeStyle = color;
  x.lineWidth = 1;
  x.stroke();
  x.fillStyle = color;
  x.fillText(text, cx, cy + 0.5);
  x.restore();
}
// layers: which kinds to show (the map window's toggles); an NPC shows its first shown service.
function drawLandmarks(x, landmarks, px, py, size, layers = null) {
  const on = k => !layers || layers[k] !== false;
  // (A mark for what lies behind a warp, n.via, is a little smaller.)
  // The rarer service is shown first (bank, repair, shop, trade); hover tells them all.
  const ORDER = ['bank', 'repair', 'shop', 'trade'];
  for (const n of landmarks?.npcs ?? []) {
    const have = new Set((n.services ?? []).map(v => (v === 'sell' ? 'shop' : v))),
      k = ORDER.find(v => have.has(v) && on(v)),
      s = k && SERVICE[k];
    if (s) glyph(x, px(n.x), py(n.y), s[0], s[1], n.via ? size * 0.85 : size);
  }
  if (on('quest')) for (const q of landmarks?.quests ?? []) glyph(x, px(q.x), py(q.y), '!', '#ff9a3c', size);
}
// Unexplored 12×12 blocks (explored: a Set of "bx,by") are greyed out: drawn as one small image
// (a pixel a block) stretched over the blocks, so no seams show between them at any scale.
const fogCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
// (The image is rebuilt only when the blocks shown or the explored set change, not each frame.)
const fogCanvases = new Map();
function drawFog(x, map, explored, bx0, by0, bx1, by1, rect) {
  if (!explored || !fogCanvas) return;
  bx0 = Math.max(0, bx0);
  by0 = Math.max(0, by0);
  bx1 = Math.min(Math.ceil(map.width / 12) - 1, bx1);
  by1 = Math.min(Math.ceil(map.height / 12) - 1, by1);
  const w = bx1 - bx0 + 1,
    h = by1 - by0 + 1;
  if (w <= 0 || h <= 0) return;
  const slot = `${w}x${h}`,
    key = `${map.id}:${bx0},${by0}:${explored.size}`;
  let c = fogCanvases.get(slot);
  if (!c) {
    c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    fogCanvases.set(slot, c);
    if (fogCanvases.size > 8) fogCanvases.delete(fogCanvases.keys().next().value);
  }
  if (c.key !== key) {
    c.key = key;
    const f = c.getContext('2d'),
      img = f.createImageData(w, h);
    for (let by = by0; by <= by1; by++)
      for (let bx = bx0; bx <= bx1; bx++)
        if (!explored.has(`${bx},${by}`)) {
          const i = ((by - by0) * w + (bx - bx0)) * 4;
          img.data[i] = 5;
          img.data[i + 1] = 6;
          img.data[i + 2] = 10;
          img.data[i + 3] = 228;
        }
    f.putImageData(img, 0, 0);
  }
  const fog = c;
  const [x0, y0, bw, bh] = rect(bx0, by0);
  x.save();
  x.imageSmoothingEnabled = false;
  x.drawImage(fog, 0, 0, w, h, x0, y0, w * bw, h * bh);
  x.restore();
}

/* ------------------------------------------------------------------ markers */
const MARK = {
  self: '#ffffff',
  party: '#7dff6a',
  player: '#e8d8b0',
  monster: '#ff5a4f',
  npc: '#ffe066',
  route: '#ffd64d',
};
function dot(x, cx, cy, r, color) {
  x.fillStyle = '#000';
  x.fillRect(cx - r - 1, cy - r - 1, r * 2 + 2, r * 2 + 2);
  x.fillStyle = color;
  x.fillRect(cx - r, cy - r, r * 2, r * 2);
}

// The minimap: 48×48 tiles around the player, 2 px each, in a corner of the game view.
// centre: the player's drawn position in tiles (fractional while walking), so the minimap glides.
export function drawMinimap(
  x,
  overview,
  {
    map,
    state,
    centre,
    players,
    monsters,
    npcs,
    route,
    party = new Set(),
    landmarks = null,
    explored = null,
    at = {x: 384 - 100, y: 4},
    size = 96,
    tiles = 48,
    // A minimap wider than tall (its panel): the same scale, more tiles across.
    width = size,
    height = size,
  },
) {
  if (!overview) return;
  // A very small map (its longer side under 60% of the tiles shown) is drawn closer so it fills
  // about 85% of the minimap; the player's zoom setting is untouched, so a big map is as set.
  const longest = Math.max(map.width, map.height);
  if (longest < tiles * 0.6) tiles = Math.max(8, longest / 0.85);
  const c = centre ?? state,
    across = (tiles * width) / height;
  // A map narrower (or shorter) than the minimap is centred in it, not drawn in its corner.
  const axis = (len, v, n) => (len <= n ? (len - n) / 2 : Math.max(0, Math.min(len - n, v + 0.5 - n / 2)));
  const sx = axis(map.width, c.x, across),
    sy = axis(map.height, c.y, tiles);
  const scale = height / tiles,
    px = tx => at.x + (tx - sx) * scale + scale / 2,
    py = ty => at.y + (ty - sy) * scale + scale / 2;
  x.save();
  x.fillStyle = '#000';
  x.fillRect(at.x, at.y, width, height);
  x.beginPath();
  x.rect(at.x, at.y, width, height);
  x.clip();
  // From the whole tile before the view's edge, offset by the fraction: smooth, never blurred.
  const k = overview.ppt ?? 1,
    tx0 = Math.max(0, Math.floor(sx)),
    ty0 = Math.max(0, Math.floor(sy)),
    w = Math.min(Math.ceil(across) + 2, map.width - tx0),
    hgt = Math.min(Math.ceil(tiles) + 2, map.height - ty0);
  // Shrunk: smoothed (no shimmer); enlarged: crisp pixels.
  x.imageSmoothingEnabled = scale < k;
  x.imageSmoothingQuality = 'high';
  x.drawImage(
    overview,
    tx0 * k,
    ty0 * k,
    w * k,
    hgt * k,
    at.x + (tx0 - sx) * scale,
    at.y + (ty0 - sy) * scale,
    w * scale,
    hgt * scale,
  );
  drawFog(
    x,
    map,
    explored,
    Math.max(0, Math.floor(sx / 12)),
    Math.max(0, Math.floor(sy / 12)),
    Math.floor((sx + across) / 12),
    Math.floor((sy + tiles) / 12),
    (bx, by) => [at.x + (bx * 12 - sx) * scale, at.y + (by * 12 - sy) * scale, 12 * scale, 12 * scale],
  );
  for (const [m, tx, ty] of route ?? [])
    if (m === map.id) {
      x.fillStyle = MARK.route;
      x.fillRect(px(tx) - 0.5, py(ty) - 0.5, 1.5, 1.5);
    }
  for (const n of npcs ?? []) dot(x, px(n.x), py(n.y), 1.5, MARK.npc);
  drawLandmarks(x, landmarks, px, py, 9);
  for (const m of monsters ?? []) dot(x, px(m.x), py(m.y), 1, MARK.monster);
  for (const p of players ?? [])
    if (!p.dead) dot(x, px(p.x), py(p.y), 1.5, party.has(p.id) ? MARK.party : MARK.player);
  dot(x, px(c.x), py(c.y), 2, MARK.self);
  x.restore();
  // Turns a point on the minimap back into a tile (click to walk).
  return {
    tile: (cx, cy) => ({x: Math.floor(sx + (cx - at.x) / scale), y: Math.floor(sy + (cy - at.y) / scale)}),
  };
}

// The whole current map scaled into a canvas, with the same markers and the waypoint route.
// Returns the transform so a click can be turned back into a tile.
// size: the canvas's size in CSS pixels (its context already scaled to them); layers: which
// kinds of marks to show.
// view: {zoom, cx, cy}: times closer than the whole map, centred on tile (cx, cy).
export function drawWorldMap(
  canvas,
  overview,
  {
    map,
    state,
    players,
    monsters,
    npcs,
    route,
    target,
    party = new Set(),
    landmarks = null,
    explored = null,
    layers = null,
    size = null,
    view = null,
  },
) {
  const x = canvas.getContext('2d'),
    W = size?.w ?? canvas.width,
    H = size?.h ?? canvas.height,
    on = k => !layers || layers[k] !== false;
  x.fillStyle = '#05060a';
  x.fillRect(0, 0, W, H);
  if (!overview) return null;
  const fit = Math.min(W / map.width, H / map.height),
    scale = fit * (view?.zoom ?? 1);
  // Centred on the view's tile, kept so the map does not slide away from the frame.
  const place = (len, size, c) =>
    len * scale <= size
      ? (size - len * scale) / 2
      : Math.max(size - len * scale, Math.min(0, size / 2 - c * scale));
  const ox = place(map.width, W, view?.cx ?? map.width / 2),
    oy = place(map.height, H, view?.cy ?? map.height / 2);
  x.imageSmoothingEnabled = scale < (overview.ppt ?? 1);
  x.imageSmoothingQuality = 'high';
  x.drawImage(overview, 0, 0, overview.width, overview.height, ox, oy, map.width * scale, map.height * scale);
  const px = tx => ox + (tx + 0.5) * scale,
    py = ty => oy + (ty + 0.5) * scale,
    r = Math.max(1.5, scale * 0.6);
  drawFog(x, map, explored, 0, 0, Math.ceil(map.width / 12), Math.ceil(map.height / 12), (bx, by) => [
    ox + bx * 12 * scale,
    oy + by * 12 * scale,
    12 * scale,
    12 * scale,
  ]);
  if (on('route')) {
    x.fillStyle = MARK.route;
    for (const [m, tx, ty] of route ?? []) if (m === map.id) x.fillRect(px(tx) - r / 2, py(ty) - r / 2, r, r);
  }
  if (on('npcs')) for (const n of npcs ?? []) dot(x, px(n.x), py(n.y), r, MARK.npc);
  if (on('monsters')) for (const m of monsters ?? []) dot(x, px(m.x), py(m.y), r * 0.8, MARK.monster);
  for (const p of players ?? [])
    if (!p.dead && on(party.has(p.id) ? 'party' : 'players'))
      dot(x, px(p.x), py(p.y), r, party.has(p.id) ? MARK.party : MARK.player);
  if (target && on('route')) {
    x.strokeStyle = '#000';
    x.lineWidth = 4;
    x.beginPath();
    x.arc(px(target.x), py(target.y), r * 3, 0, Math.PI * 2);
    x.stroke();
    x.strokeStyle = MARK.route;
    x.lineWidth = 2;
    x.stroke();
  }
  drawLandmarks(x, landmarks, px, py, 10, layers);
  dot(x, px(state.x), py(state.y), r * 1.3, MARK.self);
  return {
    scale,
    ox,
    oy,
    W,
    H,
    tile: (cx, cy) => ({x: Math.floor((cx - ox) / scale), y: Math.floor((cy - oy) / scale)}),
    point: (cx, cy) => ({x: (cx - ox) / scale, y: (cy - oy) / scale}),
  };
}

/* ------------------------------------------------------------------ compass */
const WORDS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
export function heading(dx, dy) {
  return !dx && !dy ? 'here' : WORDS[((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8];
}
// Where the route goes on this map: its last point here (the goal, or where it leaves the map).
export function routeTarget(route, mapId) {
  let last = null;
  for (const p of route ?? []) {
    if (p[0] !== mapId) break;
    last = p;
  }
  return last ? {x: last[1], y: last[2]} : null;
}
// An arrow at the edge of the view toward a target off screen, with the steps left; a ring
// over it when it is on screen.
export function drawCompass(x, {cam, state, target, steps, zoom = 1}) {
  if (!target) return;
  const cx = (target.x * 32 + 16 - cam.x) * zoom,
    cy = (target.y * 32 + 16 - cam.y) * zoom,
    label = `${steps} step${steps === 1 ? '' : 's'}`;
  x.save();
  x.font = 'bold 11px Verdana, sans-serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  if (cx >= 0 && cx <= 384 && cy >= 0 && cy <= 384) {
    x.strokeStyle = '#000';
    x.lineWidth = 5;
    x.beginPath();
    x.arc(cx, cy, 13, 0, Math.PI * 2);
    x.stroke();
    x.strokeStyle = MARK.route;
    x.lineWidth = 2.5;
    x.stroke();
  } else {
    const sx = (state.x * 32 + 16 - cam.x) * zoom,
      sy = (state.y * 32 + 16 - cam.y) * zoom,
      a = Math.atan2(cy - sy, cx - sx);
    // The point on the view's edge (inset) along that direction.
    const inset = 22,
      hx = 192 - inset,
      hy = 192 - inset,
      t = Math.min(hx / Math.abs(Math.cos(a) || 1e-9), hy / Math.abs(Math.sin(a) || 1e-9));
    const ex = 192 + Math.cos(a) * t,
      ey = 192 + Math.sin(a) * t;
    x.save();
    x.translate(ex, ey);
    x.rotate(a);
    x.fillStyle = MARK.route;
    x.strokeStyle = '#000';
    x.lineWidth = 2;
    x.beginPath();
    x.moveTo(12, 0);
    x.lineTo(-7, -8);
    x.lineTo(-3, 0);
    x.lineTo(-7, 8);
    x.closePath();
    x.stroke();
    x.fill();
    x.restore();
    const lx = Math.max(30, Math.min(354, ex - Math.cos(a) * 24)),
      ly = Math.max(10, Math.min(374, ey - Math.sin(a) * 18));
    x.lineWidth = 3;
    x.strokeStyle = '#000';
    x.strokeText(label, lx, ly);
    x.fillStyle = MARK.route;
    x.fillText(label, lx, ly);
  }
  x.restore();
}
