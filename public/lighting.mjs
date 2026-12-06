// Lighting and weather, ported from the original client's odysseydll
// (OdysseyDLL/MainDll.cpp CreateLightMap/UpdateLightMap/ShadeMap, Rain16/Snow16)
// and DirectXClient/modLighting.bas. The light map holds a per-pixel brightness
// 0–255; the frame is multiplied by it (drawn here as a black overlay).
import {tileAt, zoneAt} from './world-map.mjs';
const INDOOR_LIGHT = 40,
  ALWAYS_DARK_LIGHT = 130,
  PLAYER_RADIUS = 80,
  SW = 384,
  SH = 384; // screen size
const R = 2,
  HALF = R >> 1,
  LW = SW / R,
  LH = SH / R; // light-map cells: R x R screen pixels each
const bit = (v, b) => (v & (1 << b)) !== 0;
// World maps (docs/world-merge.md): the light map covers the screen; tiles are found
// through the camera, and light tiles just off screen still light the edge of the view.
// The original darkened a whole map; on a scrolling map each tile takes the darkness
// of its own zone (an indoor or always-dark zone is dark from outside it too), and a
// light adds the darkness level where it stands.
// Ground tiles that give off light (strength in AttData(0) terms): bright lava, ember ground.
// Fire graphics (either animation frame; tools/light_fires.mjs FIRES): torches, campfires,
// braziers, candles, fireplaces, flames, lanterns. Embers rise only from these and lava.
const FIRE_GRAPHICS = new Set([
  256, 257, 112, 119, 136, 137, 138, 139, 197, 204, 153, 894, 893, 152, 1175, 1176, 1230, 1231, 300, 123, 627,
  620, 716, 709, 202, 203, 1087, 135, 134, 333, 334, 963, 964, 1272, 1273, 1274, 1275, 1276, 1227, 1225, 1226,
]);
export const GLOWING_GROUND = new Map([
  [182, 70],
  [1173, 70],
  [1167, 35],
]);
import {glowOf} from './fx.mjs';
export class Lighting {
  constructor() {
    this.map = new Uint8ClampedArray(LW * LH);
    this.canvas = null;
    this.image = null;
    this.key = null;
    this.shown = false;
  }
  // modLighting UpdateLights: indoor/always-dark zones ignore the outdoor level.
  darkness(flags, outdoor) {
    const indoors = bit(flags, 1),
      dark = bit(flags, 2);
    return dark ? ALWAYS_DARK_LIGHT : indoors ? INDOOR_LIGHT : outdoor;
  }
  // ShadePixel: Att 20 (dampening) and Att 22 (outdoor) tiles opt pixels out of the
  // light sources and give them the ambient or outdoor alpha instead. (x, y) is a
  // screen pixel and t the tile under it.
  shade(t, cam, x, y, ambientAlpha, outdoorAlpha) {
    if (!t) return -1;
    let shade = true,
      alpha = ambientAlpha;
    if (t.att === 20) {
      const d = t.attData;
      if (d[1] === 0 && d[2] === 0) shade = false;
      else {
        const fx = t.x * 32 - cam.x,
          fy = t.y * 32 - cam.y;
        if (d[1] > 0) if (bit(d[0], 2) ? x < fx + d[1] : x > fx + d[1]) shade = false;
        if (d[2] > 0) if (bit(d[0], 0) ? y < fy + d[2] : y > fy + d[2]) shade = false;
      }
      if (!shade) alpha = bit(d[3], 1) ? outdoorAlpha : ambientAlpha;
    }
    if (t.att === 22 || t.att2 === 22) {
      shade = false;
      alpha = outdoorAlpha;
    }
    return shade ? -1 : alpha;
  }
  // special(tx, ty): whether the tile can opt pixels out of a light (Att 20/22); the
  // rest take the light as is, without looking the tile up per pixel. lx, ly and
  // radius are screen pixels; the light map is R times coarser (see draw()).
  addLight(target, map, cam, lx, ly, radius, intensity, ambientAt, outdoorAlpha, special = () => true) {
    if (!(intensity > 0 && radius > 0)) return;
    const r = radius * radius,
      ix0 = Math.max(0, Math.floor((lx - radius) / R)),
      iy0 = Math.max(0, Math.floor((ly - radius) / R)),
      ix1 = Math.min(LW - 1, Math.floor((lx + radius) / R)),
      iy1 = Math.min(LH - 1, Math.floor((ly + radius) / R));
    for (let iy = iy0; iy <= iy1; iy++) {
      const y = iy * R + HALF,
        dy = (y - ly) * (y - ly);
      if (dy > r) continue;
      for (let ix = ix0; ix <= ix1; ix++) {
        const x = ix * R + HALF,
          d = (x - lx) * (x - lx) + dy;
        if (d > r) continue;
        const tx = (x + cam.x) >> 5,
          ty = (y + cam.y) >> 5,
          s = special(tx, ty)
            ? this.shade(tileAt(map, tx, ty), cam, x, y, ambientAt(tx, ty), outdoorAlpha)
            : -1,
          i = iy * LW + ix;
        if (s < 0) target[i] = Math.min(255, target[i] + (intensity - Math.floor((d * intensity) / r)));
        else target[i] = s;
      }
    }
  }
  // addLight with each cell's shade already known (cellShade, see draw()): the same result.
  // A light's falloff over the cells around it, made once per radius, strength and offset within
  // a cell (lx, ly are whole pixels; a cell is R pixels): -1 outside the circle. Adding a light is
  // then a table lookup per cell (the distance and division per cell per light per frame were
  // half of the page's work with many players carrying light).
  stamp(radius, intensity, ofx, ofy) {
    const key = `${radius}|${intensity}|${ofx}|${ofy}`;
    this.stamps ??= new Map();
    let s = this.stamps.get(key);
    if (s) return s;
    const r = radius * radius,
      W = Math.floor((2 * radius) / R) + 3,
      v = new Int16Array(W * W).fill(-1);
    for (let ky = 0; ky < W; ky++) {
      const dy = ky * R + ofy,
        dy2 = dy * dy;
      if (dy2 > r) continue;
      for (let kx = 0; kx < W; kx++) {
        const dx = kx * R + ofx,
          d = dx * dx + dy2;
        if (d <= r) v[ky * W + kx] = intensity - Math.floor((d * intensity) / r);
      }
    }
    s = {W, v};
    this.stamps.set(key, s);
    if (this.stamps.size > 400) this.stamps.delete(this.stamps.keys().next().value);
    return s;
  }
  // Which tiles a light at tile (sx, sy) reaches: a straight line from its middle to the tile's
  // middle crosses no wall (attribute 1) on the way; the wall itself is lit (its face). Walls
  // don't move: kept per map.
  sight(map, sx, sy, radius) {
    if (this.sightMap !== map) {
      this.sightMap = map;
      this.sights = new Map();
    }
    const r = Math.ceil(radius / 32) + 1,
      key = `${sx},${sy},${r}`;
    let s = this.sights.get(key);
    if (s) return s;
    const w = 2 * r + 1,
      mask = new Uint8Array(w * w),
      // A wall as movement has it (game/world/movement.mjs blocked): a light or light-dampening
      // tile with its wall flag is one too (a torch set in a wall let a player's light through it).
      wall = (x, y) => {
        const t = tileAt(map, x, y);
        return (
          !!t &&
          (t.att === 1 ||
            (t.att === 19 && (t.attData[2] & 1) !== 0) ||
            (t.att === 20 && (t.attData[3] & 1) !== 0))
        );
      };
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const steps = Math.max(Math.abs(dx), Math.abs(dy)) * 4;
        let clear = true;
        for (let k = 1; k < steps && clear; k++) {
          const x = Math.floor(sx + 0.5 + (dx * k) / steps),
            y = Math.floor(sy + 0.5 + (dy * k) / steps);
          if ((x !== sx || y !== sy) && (x !== sx + dx || y !== sy + dy) && wall(x, y)) clear = false;
        }
        if (clear) mask[(dy + r) * w + dx + r] = 1;
      }
    s = {x0: sx - r, y0: sy - r, w, mask};
    this.sights.set(key, s);
    if (this.sights.size > 2000) this.sights.delete(this.sights.keys().next().value);
    return s;
  }
  addCells(target, cellShade, lx, ly, radius, intensity, seen = null) {
    if (!(intensity > 0 && radius > 0)) return;
    const bx = Math.floor((lx - radius) / R),
      by = Math.floor((ly - radius) / R),
      {W, v} = this.stamp(radius, intensity, bx * R + HALF - lx, by * R + HALF - ly);
    const ix0 = Math.max(0, bx),
      iy0 = Math.max(0, by),
      ix1 = Math.min(LW - 1, bx + W - 1),
      iy1 = Math.min(LH - 1, by + W - 1);
    for (let iy = iy0; iy <= iy1; iy++) {
      const row = iy * LW,
        srow = (iy - by) * W - bx;
      // Seen or not, blended between tile middles: a shadow's edge fades over a tile instead of
      // following the tiles' edges.
      const vy = seen ? (this.camY + iy * R + HALF) / 32 - 0.5 - seen.y0 : 0,
        ty = Math.floor(vy),
        fy = vy - ty;
      for (let ix = ix0; ix <= ix1; ix++) {
        let add = v[srow + ix];
        if (add < 0) continue;
        if (seen) {
          const vx = (this.camX + ix * R + HALF) / 32 - 0.5 - seen.x0,
            tx = Math.floor(vx),
            fx = vx - tx,
            m = (x, y) => (x >= 0 && y >= 0 && x < seen.w && y < seen.w ? seen.mask[y * seen.w + x] : 0),
            f =
              (m(tx, ty) * (1 - fx) + m(tx + 1, ty) * fx) * (1 - fy) +
              (m(tx, ty + 1) * (1 - fx) + m(tx + 1, ty + 1) * fx) * fy;
          if (f <= 0) continue;
          add = Math.round(add * f);
        }
        const i = row + ix,
          s = cellShade[i];
        if (s < 0) {
          const t = target[i] + add;
          target[i] = t > 255 ? 255 : t;
        } else target[i] = s;
      }
    }
  }
  // CreateLightMap + UpdateLightMap + ShadeMap for the current view.
  // lights: [{x,y}] screen centres of players carrying light; flags: the zone's.
  // flags: the darkness flags for a map without zones (the original 12x12 format).
  // The light map is computed at half resolution (each value for a 2x2 pixel square)
  // and scaled up smoothly: light is a soft gradient, and this is a quarter of the work.
  draw(ctx, map, outdoor, lights, cam = {x: 0, y: 0}, flags = map.flags ?? 0) {
    // Same view, lights and light level as the last frame (standing still): reuse it.
    const key = `${outdoor}|${flags}|${cam.x},${cam.y}|${lights.map(l => `${Math.round(l.x)},${Math.round(l.y)}`).join(';')}`;
    if (map === this.lastMap && key === this.key) {
      if (this.shown) this.blit(ctx);
      return;
    }
    this.lastMap = map;
    this.key = key;
    this.shown = false;
    const outdoorAlpha = 255 - outdoor;
    // Tiles in view, plus a margin for light sources (radius up to 255 px).
    const tx0 = Math.floor(cam.x / 32) - 8,
      ty0 = Math.floor(cam.y / 32) - 8,
      tx1 = Math.ceil((cam.x + SW) / 32) + 8,
      ty1 = Math.ceil((cam.y + SH) / 32) + 8,
      cols = tx1 - tx0 + 1;
    // Darkness per tile from its zone (modLighting UpdateLights per zone).
    // The same tiles, light level and map as last frame (the view moved within a tile): the darkness
    // grid, spill included, is the same - kept rather than worked out again every frame.
    // (the whole grid's extent: its width changes with the camera's place within a tile, and a grid
    // of another width read with this one's rows shifted the darkness across the view until the
    // light level next changed - the Study's corner lit up at the map's edge, zoomed in)
    const darkKey = `${tx0},${ty0},${tx1},${ty1},${outdoor},${flags}`;
    let dark;
    if (this.darkCache?.map === map && this.darkCache.key === darkKey) {
      dark = this.darkCache.dark;
    } else {
      dark = new Int16Array(cols * (ty1 - ty0 + 1));
      // Past the map's edge there is nothing to see: those tiles take the darkness of the nearest
      // tile on the map. (They were outdoors, so at night a cave's edge darkened in steps.)
      const inX = tx => Math.max(0, Math.min((map.width ?? 1) - 1, tx)),
        inY = ty => Math.max(0, Math.min((map.height ?? 1) - 1, ty));
      for (let ty = ty0; ty <= ty1; ty++)
        for (let tx = tx0; tx <= tx1; tx++)
          dark[(ty - ty0) * cols + tx - tx0] = this.darkness(
            map.zones ? zoneAt(map, inX(tx), inY(ty)).flags : flags,
            outdoor,
          );
      // A darker zone's darkness spills a few tiles into the lighter one next to it, fading out
      // (a web-port softening: an always-dark zone met its neighbour in a hard line). Inside the
      // dark zone nothing changes.
      let lo = dark[0],
        hi = dark[0];
      for (const v of dark) {
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (hi > lo) {
        const R = 4,
          rows = ty1 - ty0 + 1,
          src = dark.slice();
        for (let y = 0; y < rows; y++)
          for (let x = 0; x < cols; x++) {
            let v = src[y * cols + x];
            for (let dy = -R; dy <= R; dy++) {
              const yy = y + dy;
              if (yy < 0 || yy >= rows) continue;
              for (let dx = -R; dx <= R; dx++) {
                const xx = x + dx;
                if (xx < 0 || xx >= cols) continue;
                const n = src[yy * cols + xx];
                if (n <= v) continue;
                const w = (n * (R + 1 - Math.max(Math.abs(dx), Math.abs(dy)))) / (R + 1);
                if (w > v) v = w;
              }
            }
            dark[y * cols + x] = Math.round(v);
          }
      }
      this.darkCache = {map, key: darkKey, dark};
    }
    const darknessAt = (tx, ty) =>
      tx >= tx0 && tx <= tx1 && ty >= ty0 && ty <= ty1 ? dark[(ty - ty0) * cols + tx - tx0] : outdoor;
    const ambientAt = (tx, ty) => 255 - darknessAt(tx, ty);
    const special = [],
      sources = [],
      opts = new Uint8Array(dark.length);
    let anyDark = false;
    for (let ty = ty0; ty <= ty1; ty++)
      for (let tx = tx0; tx <= tx1; tx++) {
        const visible =
          tx * 32 + 32 > cam.x && tx * 32 < cam.x + SW && ty * 32 + 32 > cam.y && ty * 32 < cam.y + SH;
        if (visible && darknessAt(tx, ty) > 0) anyDark = true;
        const t = tileAt(map, tx, ty);
        if (!t) continue;
        if (t.att === 19) sources.push(t);
        // Glowing ground (a web-port addition): lava lights its surroundings without a light
        // attribute, so damage, wall and warp attributes on lava stay as they are. One light every
        // other tile across a field keeps it cheap.
        else {
          const glow = GLOWING_GROUND.get(t.ground);
          if (glow && (tx & 1) === 0 && (ty & 1) === 0)
            sources.push({x: tx, y: ty, attData: [glow, 0, 0, 0], glowing: true});
        }
        if (t.att === 20 || t.att === 22 || t.att2 === 22) {
          opts[(ty - ty0) * cols + tx - tx0] = 1;
          if (visible) special.push(t);
        }
      }
    // Where the light sources are on screen, and how dark it is there (fx.mjs glows).
    this.glowSources = sources.map(t => {
      const u = t.glowing ? null : tileAt(map, t.x, t.y);
      const fire =
        t.glowing ||
        [
          [0, 0],
          [0, 1],
          [0, -1],
          [1, 0],
          [-1, 0],
        ].some(([dx, dy]) => {
          const v = tileAt(map, t.x + dx, t.y + dy);
          return v && [v.bg1, v.bg2, v.fg1, v.fg2].some(g => FIRE_GRAPHICS.has(g));
        });
      return {
        fire,
        x: t.x * 32 + 16 - cam.x,
        y: t.y * 32 + 16 - cam.y,
        radius: t.attData[0] || 64,
        tx: t.x,
        ty: t.y,
        dark: darknessAt(t.x, t.y),
        color: glowOf(
          t.glowing ? 0 : (t.attData[3] ?? 0),
          u && [u.bg1, u.bg2, u.fg1, u.fg2].some(v => [209, 210, 870, 871].includes(v)) ? 'blue' : 'warm',
        ),
      };
    });
    if (!anyDark && !special.length) return;
    const m = this.map;
    // Light-map cells covering a tile (screen pixels -> cells).
    const cells = t => [
      Math.max(0, Math.floor((t.x * 32 - cam.x) / R)),
      Math.max(0, Math.floor((t.y * 32 - cam.y) / R)),
      Math.min(LW, Math.ceil((t.x * 32 - cam.x + 32) / R)),
      Math.min(LH, Math.ceil((t.y * 32 - cam.y + 32) / R)),
    ];
    // The ambient light, blended between tile centres: a darker zone's edge (and its spill) fades
    // smoothly instead of in steps a tile wide. One level everywhere: a plain fill.
    let level = -1;
    for (const v of dark)
      if (level === -1) level = v;
      else if (v !== level) {
        level = -2;
        break;
      }
    if (level >= 0) m.fill(255 - level);
    else
      for (let y = 0; y < LH; y++) {
        const v = (cam.y + y * R + HALF) / 32 - 0.5,
          ty = Math.floor(v),
          fy = v - ty;
        for (let x = 0; x < LW; x++) {
          const u = (cam.x + x * R + HALF) / 32 - 0.5,
            tx = Math.floor(u),
            fx = u - tx,
            top = ambientAt(tx, ty) * (1 - fx) + ambientAt(tx + 1, ty) * fx,
            bottom = ambientAt(tx, ty + 1) * (1 - fx) + ambientAt(tx + 1, ty + 1) * fx;
          m[y * LW + x] = top * (1 - fy) + bottom * fy;
        }
      }
    for (const t of special) {
      const [x0, y0, x1, y1] = cells(t);
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const s = this.shade(t, cam, x * R + HALF, y * R + HALF, ambientAt(t.x, t.y), outdoorAlpha);
          if (s >= 0) m[y * LW + x] = s;
        }
    }
    // Each cell's answer to a light (-1: it takes the light; else the alpha it keeps), worked
    // out once for this view: lights then add with plain arithmetic (every light looked the tile
    // up and shaded it again per cell - with many players carrying light, most of a frame).
    const cellShade = (this.cellShade ??= new Int16Array(LW * LH));
    cellShade.fill(-1);
    for (const t of special) {
      const [x0, y0, x1, y1] = cells(t);
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++)
          cellShade[y * LW + x] = this.shade(
            t,
            cam,
            x * R + HALF,
            y * R + HALF,
            ambientAt(t.x, t.y),
            outdoorAlpha,
          );
    }
    // Each light reaches only what it can see: walls between it and a tile keep that tile dark.
    this.camX = Math.round(cam.x);
    this.camY = Math.round(cam.y);
    for (const t of sources)
      this.addCells(
        m,
        cellShade,
        t.x * 32 + 16 - cam.x,
        t.y * 32 + 16 - cam.y,
        t.attData[0],
        t.attData[1] || darknessAt(t.x, t.y),
        this.sight(map, t.x, t.y, t.attData[0]),
      );
    // A light carried by someone walking between two tiles: what it can see is blended between
    // the two by how far along the step they are, so shadows slide with them instead of jumping a
    // tile when the step starts.
    for (const l of lights) {
      const radius = l.radius ?? PLAYER_RADIUS,
        u = (Math.round(l.x) + cam.x - 16) / 32,
        v = (Math.round(l.y) + cam.y - 16) / 32,
        ax = Math.floor(u),
        ay = Math.floor(v),
        fx = u - ax,
        fy = v - ay,
        f = fx > 0.001 ? fx : fy > 0.001 ? fy : 0,
        bx = fx > 0.001 ? ax + 1 : ax,
        by = fx > 0.001 ? ay : fy > 0.001 ? ay + 1 : ay,
        strength = darknessAt(Math.round(u), Math.round(v));
      const parts = f
        ? [
            [ax, ay, 1 - f],
            [bx, by, f],
          ]
        : [[ax, ay, 1]];
      for (const [tx, ty, w] of parts) {
        const intensity = Math.round(strength * w);
        if (intensity > 0)
          this.addCells(
            m,
            cellShade,
            Math.round(l.x),
            Math.round(l.y),
            radius,
            intensity,
            this.sight(map, tx, ty, radius),
          );
      }
    }
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.canvas.width = LW;
      this.canvas.height = LH;
      this.image = this.canvas.getContext('2d').createImageData(LW, LH);
    }
    const px = this.image.data;
    let any = false;
    for (let i = 0; i < m.length; i++) {
      const a = 255 - m[i];
      px[i * 4 + 3] = a;
      if (a) any = true;
    }
    if (!any) return;
    this.canvas.getContext('2d').putImageData(this.image, 0, 0);
    this.shown = true;
    this.blit(ctx);
  }
  blit(ctx) {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.canvas, 0, 0, SW, SH);
    ctx.restore();
  }
}
// RGB565 patterns from MainDll.cpp PixRain (10×3) and PixSnow (5×5).
const RAIN = [
  [0, 0, 0],
  [0, 0, 0],
  [0, 17, 12],
  [0, 0, 0],
  [0, 0, 0],
  [0, 24, 18],
  [0, 0, 0],
  [0, 13, 9],
  [0, 15, 11],
  [0, 0, 0],
  [0, 27, 19],
  [0, 22, 15],
  [0, 28, 19],
  [0, 26, 18],
  [0, 0, 0],
  [0, 26, 18],
  [0, 35, 19],
  [0, 0, 0],
  [0, 21, 13],
  [0, 42, 25],
  [0, 0, 0],
  [0, 44, 25],
  [0, 0, 0],
  [0, 0, 0],
  [0, 51, 28],
  [0, 0, 0],
  [0, 0, 0],
  [0, 48, 26],
  [0, 0, 0],
  [0, 0, 0],
];
const C = '0,63,31',
  W = '31,63,31',
  Z = '0,0,0';
const SNOW = [
  [Z, C, C, C, Z],
  [C, W, W, W, C],
  [C, W, W, W, C],
  [C, W, W, W, C],
  [Z, C, C, C, Z],
]
  .flat()
  .map(s => s.split(',').map(Number));
function sprite(pixels, w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d'),
    img = x.createImageData(w, h);
  pixels.forEach(([r, g, b], i) => {
    if (!r && !g && !b) return;
    img.data.set(
      [Math.round((r * 255) / 31), Math.round((g * 255) / 63), Math.round((b * 255) / 31), 255],
      i * 4,
    );
  });
  x.putImageData(img, 0, 0);
  return c;
}
const rand = () => Math.floor(Math.random() * 32768);

export class Weather {
  constructor() {
    this.rain = null;
    this.snow = null;
    this.tick = 0;
  }
  initRain() {
    this.rain = Array.from({length: 255}, () => {
      const life = 12 + (rand() >> 10);
      return {life, x: Math.floor(rand() / 86), y: Math.floor(rand() / 84) - life * 6};
    });
  }
  initSnow() {
    this.snow = Array.from({length: 150}, () => {
      const life = 20 + (rand() >> 10);
      return {
        life,
        x: Math.floor(rand() / 86),
        y: Math.floor(rand() / 84) - life,
        dir: 0,
        fade: rand() % 2 ? Math.floor((rand() / 32767) * 255) : 255,
      };
    });
  }
  step() {
    for (const d of this.rain ?? []) {
      d.y += 6 + (rand() % 4);
      d.life--;
      if (d.y > 384 || d.life <= 0) {
        d.life = 12 + (rand() >> 11);
        d.x = Math.floor(rand() / 86);
        d.y = Math.floor(rand() / 84) - d.life * 6;
      }
    }
    for (const f of this.snow ?? []) {
      if (f.fade === 255) {
        f.y += 1;
        const c = rand();
        if (c < 10000) {
          f.dir = 2;
          f.x--;
        } else if (c > 22767) {
          f.dir = 1;
          f.x++;
        } else if (f.dir === 1) f.x++;
        else if (f.dir === 2) f.x--;
      }
      f.life--;
      if (f.y > 384) {
        f.life = 20 + (rand() >> 10);
        f.x = Math.floor(rand() / 86);
        f.y = Math.floor(rand() / 84) - f.life;
        f.fade = 255;
      }
      if (f.life <= 0) {
        if (f.fade >= 5) {
          f.fade -= 5;
          f.life = 1;
        } else {
          f.life = 20 + (rand() >> 10);
          f.x = Math.floor(rand() / 86);
          f.y = Math.floor(rand() / 84) - f.life;
          f.fade = 255;
        }
      }
    }
  }
  // Drawn only outdoors (modOdyssey.bas DrawNextFrame: If Indoors = False).
  draw(ctx, map, now) {
    const raining = !bit(map.flags, 1) && bit(map.flags2, 0),
      snowing = !bit(map.flags, 1) && bit(map.flags2, 1);
    if (raining && !this.rain) this.initRain();
    if (!raining) this.rain = null;
    if (snowing && !this.snow) this.initSnow();
    if (!snowing) this.snow = null;
    if (!this.rain && !this.snow) return;
    if (now >= this.tick) {
      this.step();
      this.tick = now + 50;
    }
    this.rainSprite ??= sprite(RAIN, 3, 10);
    this.snowSprite ??= sprite(SNOW, 5, 5);
    for (const d of this.rain ?? []) ctx.drawImage(this.rainSprite, d.x, d.y);
    ctx.save();
    for (const f of this.snow ?? []) {
      ctx.globalAlpha = f.fade / 255;
      ctx.drawImage(this.snowSprite, f.x, f.y);
    }
    ctx.restore();
  }
}
