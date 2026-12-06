import {calls} from './calls.mjs';
// The browser client's rendering: viewport (split from public/app.mjs; app.mjs wires the page).
import {$} from './dom.mjs';
import {BLOCK, frameCache, tileCache} from './utils.mjs';
import {
  FORCED_WEATHER,
  PERF,
  ambient,
  animations,
  attackedMonsters,
  canvas,
  combatFx,
  ctx,
  edgeSweep,
  floatTexts,
  indoorFade,
  leaves,
  life,
  lighting,
  particles,
  skyFade,
  splashes,
  stepMarks,
  transition,
  visualEffects,
  water,
  weather,
} from './page.mjs';
import {GLOWING_GROUND} from '../lighting.mjs';
import {RARITY, rarity} from '../hud.mjs';
import {drawCompass, routeTarget} from '../navigation.mjs';
import {
  drawDropGlow,
  drawGlows,
  drawHeatHaze,
  drawLevelFlash,
  drawOutline,
  drawReflection,
  drawShadow,
  drawTileHighlight,
  drawTint,
  drawVignette,
  drawWetSheen,
  isWaterTile,
  overrideOf,
  zoneWeather,
} from '../fx.mjs';
import {drawEffect, sampleEffect} from '../projectile-effects.mjs';
import {footsteps, playSound} from './sound.mjs';
import {mapAnimationFrame, tileAnimationLayers} from '../map-animation.mjs';
import {playerSprite} from '../character.mjs';
import {prefs} from './settings.mjs';
import {prepare} from './scaling.mjs';
import {sampleActor} from '../animation.mjs';
import {tileAt} from '../world-map.mjs';
import {ui} from './state.mjs';

function drawTile(tile, layer, opened, target = ctx, ox = 0, oy = 0) {
  if (layer === 'bg1' && opened.has(`${ui.current.state.mapId}:${tile.x}:${tile.y}`)) return false;
  const v = tile[layer];
  if (!Number.isInteger(v) || v < 1) return false;
  const sx = ((v - 1) % 7) * 32,
    sy = Math.floor((v - 1) / 7) * 32;
  if (sy + 32 > ui.sheets.tiles.naturalHeight) return false;
  // Into a block image (1:1) straight from the sheet; onto the scaled view, from its own frame.
  const sheet = layer === 'ground' ? ui.sheets.tiles : ui.sheets.overlays;
  if (target === ctx) blit(sheetFrame(sheet, sx, sy), tile.x * 32 - ox, tile.y * 32 - oy);
  else target.drawImage(sheet, sx, sy, 32, 32, tile.x * 32 - ox, tile.y * 32 - oy, 32, 32);
  return true;
}

// build=false: only a cached image (or undefined if it is not built yet).
function blockImage(map, bx, by, kind, frame, opened, build = true) {
  if (tileCache.map !== map) {
    tileCache.map = map;
    tileCache.images.clear();
    tileCache.animated.clear();
  }
  const block = `${bx},${by}`;
  if (!tileCache.animated.has(block)) {
    let a = false;
    for (let i = 0; i < 144 && !a; i++) {
      const t = tileAt(map, bx * 12 + (i % 12), by * 12 + Math.floor(i / 12));
      a = !!t && (t.bg2 > 0 || t.fg2 > 0);
    }
    tileCache.animated.set(block, a);
  }
  const key = `${block}:${kind}:${tileCache.animated.get(block) ? frame : 0}`;
  if (tileCache.images.has(key)) {
    const hit = tileCache.images.get(key);
    tileCache.images.delete(key);
    tileCache.images.set(key, hit);
    return hit;
  }
  if (!build) return undefined;
  if (PERF) PERF.built++;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = BLOCK;
  const c = canvas.getContext('2d');
  c.imageSmoothingEnabled = false;
  let drawn = false;
  for (let i = 0; i < 144; i++) {
    const t = tileAt(map, bx * 12 + (i % 12), by * 12 + Math.floor(i / 12));
    if (!t) continue;
    const layers = tileAnimationLayers(t, frame);
    for (const layer of kind === 'below' ? ['ground', 'ground2', layers.background] : [layers.foreground])
      drawn = drawTile(t, layer, opened, c, bx * BLOCK, by * BLOCK) || drawn;
  }
  const image = drawn ? canvas : null;
  tileCache.images.set(key, image);
  while (tileCache.images.size > 96) tileCache.images.delete(tileCache.images.keys().next().value);
  return image;
}

// Doors that opened or closed since the last frame: forget their blocks' images.
function syncDoors(opened) {
  const was = tileCache.opened;
  if (was.size === opened.size && [...opened].every(k => was.has(k))) return;
  for (const k of [...was, ...opened])
    if (was.has(k) !== opened.has(k)) {
      const [, x, y] = k.split(':').map(Number);
      const block = `${Math.floor(x / 12)},${Math.floor(y / 12)}`;
      for (const key of [...tileCache.images.keys()])
        if (key.startsWith(block + ':')) tileCache.images.delete(key);
    }
  tileCache.opened = new Set(opened);
}

// Building a block image costs a few milliseconds, so a frame builds at most two
// (arriving on a map needs up to eight); a block not built yet is drawn tile by tile
// this frame. Blocks just outside the view are built in idle time, before scrolling
// reaches them.
let buildsLeft = 0,
  idleQueued = false;

// The world clock's weather as this zone shows it (fx.mjs), outdoors only.
function drawAmbient(now, size, cam = null) {
  ambient.cam = cam;
  // A zone's weather override (Flags2 bits 3-6) wins; else the original rain/snow flags keep
  // theirs (lighting.mjs Weather); else the world clock's weather.
  const zone = ui.current.zone ?? {flags: 0, flags2: 0},
    outdoors = !(zone.flags & 2) && !(zone.flags & 4),
    override = overrideOf(zone.flags2) > 0,
    ownWeather = (zone.flags2 & 3) !== 0;
  ambient.draw(
    ctx,
    prefs.fx.weather && outdoors && (override || !ownWeather)
      ? (FORCED_WEATHER ?? zoneWeather(zone.flags2, ui.current.clock?.weather))
      : null,
    now,
    size,
    size,
  );
}

function drawWaterTiles(map, cam, now) {
  const tiles = [];
  for (let ty = Math.floor(cam.y / 32); ty <= Math.floor((cam.y + 383) / 32); ty++)
    for (let tx = Math.floor(cam.x / 32); tx <= Math.floor((cam.x + 383) / 32); tx++) {
      const t = tileAt(map, tx, ty);
      if (t) tiles.push(t);
    }
  water.draw(ctx, tiles, now);
}

// The tiles in view (world tile coordinates), for the batch-3 effects.
function* tilesInView(map, cam) {
  const z = cam.zoom ?? 1;
  for (let ty = Math.floor(cam.y / 32); ty <= Math.floor((cam.y + 384 / z - 1) / 32); ty++)
    for (let tx = Math.floor(cam.x / 32); tx <= Math.floor((cam.x + 384 / z - 1) / 32); tx++) {
      const t = tileAt(map, tx, ty);
      if (t) yield t;
    }
}

// Heat haze over lava (fx.mjs drawHeatHaze): a copy of the frame so far, its lava rows nudged.
function lavaHaze(map, cam, now) {
  const t = ctx.getTransform(),
    rects = [];
  for (const u of tilesInView(map, cam))
    if (GLOWING_GROUND.has(u.ground)) {
      const x0 = Math.round(t.a * u.x * 32 + t.e),
        y0 = Math.round(t.d * u.y * 32 + t.f),
        x1 = Math.round(t.a * (u.x * 32 + 32) + t.e),
        y1 = Math.round(t.d * (u.y * 32 + 32) + t.f);
      rects.push([x0, y0, x1 - x0, y1 - y0]);
    }
  if (!rects.length) return;
  if (!ui.hazeCanvas) ui.hazeCanvas = document.createElement('canvas');
  if (ui.hazeCanvas.width !== canvas.width || ui.hazeCanvas.height !== canvas.height) {
    ui.hazeCanvas.width = canvas.width;
    ui.hazeCanvas.height = canvas.height;
  }
  // Only the lava's area is copied (the whole view was copied every frame lava was in sight).
  const bx = Math.max(0, Math.min(...rects.map(r => r[0])) - 4),
    by = Math.max(0, Math.min(...rects.map(r => r[1])) - 4),
    bx2 = Math.min(canvas.width, Math.max(...rects.map(r => r[0] + r[2])) + 4),
    by2 = Math.min(canvas.height, Math.max(...rects.map(r => r[1] + r[3])) + 4);
  if (bx2 <= bx || by2 <= by) return;
  const h = ui.hazeCanvas.getContext('2d');
  h.clearRect(bx, by, bx2 - bx, by2 - by);
  h.drawImage(canvas, bx, by, bx2 - bx, by2 - by, bx, by, bx2 - bx, by2 - by);
  drawHeatHaze(ctx, ui.hazeCanvas, rects, now, Math.abs(t.a), t.f);
}

// Rain on the ground: the ground darkens while wet (drying for a minute after), and drops splash.
function groundWeather(map, cam, now, zoom) {
  const zone = ui.current.zone ?? {flags: 0},
    outdoors = !(zone.flags & 2) && !(zone.flags & 4),
    dt = Math.min(100, now - (ui.wetAt || now));
  ui.wetAt = now;
  const rain = prefs.fx.weather && outdoors ? ambient.rainLevel() : 0;
  ui.wet = Math.max(rain * 0.9, ui.wet - dt / 60000);
  if (!outdoors || !prefs.fx.weather) return;
  ctx.save();
  ctx.translate(cam.x, cam.y);
  const w = 384 / zoom;
  drawWetSheen(ctx, ui.wet, w, w);
  splashes.draw(
    ctx,
    now,
    rain,
    w,
    w,
    (x, y) => {
      const t = tileAt(map, Math.floor((cam.x + x) / 32), Math.floor((cam.y + y) / 32));
      return !t || t.att === 1 || isWaterTile(t);
    },
    cam,
  );
  ctx.restore();
}

// Figures beside or in water are reflected in it (fx.mjs drawReflection).
function drawReflections(map, self, now) {
  const figures = [[self, 'player']];
  for (const p of ui.current.players ?? [])
    if (p.status !== 25 && !p.dead) figures.push([p, `player:${p.id}`]);
  for (const m of ui.current.combat?.monsters ?? []) figures.push([m, m.instanceId]);
  for (const [actor, id] of figures) {
    if (Math.abs(actor.x - ui.current.state.x) > 8 || Math.abs(actor.y - ui.current.state.y) > 8) continue;
    const f = sampleActor(actor, now, animations.get(id) ?? {walkFrame: 0});
    if (!f) continue;
    const a = f.source,
      b = f.destination;
    if (a.y + 32 > ui.sheets.sprites.height) continue;
    const feet = b.y + 32,
      tx = Math.floor((b.x + 16) / 32),
      ty = Math.floor(feet / 32),
      here = tileAt(map, tx, ty),
      below = tileAt(map, tx, ty + 1);
    const mh = here && isWaterTile(here) ? water.mask(here) : null,
      mb = below && isWaterTile(below) ? water.mask(below) : null;
    if (mh || mb)
      drawReflection(ctx, sheetFrame(ui.sheets.sprites, a.x, a.y), b.x, feet, mh || null, mb || null, now);
  }
}

// Under the mouse: a soft frame on things to use (ground items, doors, levers and other click
// tiles, NPCs); figures get an outline in drawActor.
function hoverTiles(map, now) {
  const {x, y} = ui.hoverTile,
    t = tileAt(map, x, y);
  if (!t) return;
  const item = (ui.current.groundItems ?? []).some(i => i.x === x && i.y === y),
    npc = (ui.current.npcs ?? []).some(n => n.x === x && n.y === y);
  if (item || npc || [3, 4, 12].includes(t.att))
    drawTileHighlight(ctx, x * 32, y * 32, now, npc ? '255,255,128' : '255,240,170');
}

// Is anything of the upper layers (tree tops, roofs) over you? Counted by their drawn pixels over
// the middle of your figure, so a tree top beside or below you does not count.
const fgOpaque = new Map();

let fgScratch = null;

function fgMask(v) {
  let m = fgOpaque.get(v);
  if (m) return m;
  m = new Uint8Array(1024);
  const sx = ((v - 1) % 7) * 32,
    sy = Math.floor((v - 1) / 7) * 32;
  if (sy + 32 <= ui.sheets.overlays.naturalHeight) {
    if (!fgScratch) {
      fgScratch = document.createElement('canvas');
      fgScratch.width = fgScratch.height = 32;
    }
    const x = fgScratch.getContext('2d', {willReadFrequently: true});
    x.clearRect(0, 0, 32, 32);
    x.drawImage(ui.sheets.overlays, sx, sy, 32, 32, 0, 0, 32, 32);
    const d = x.getImageData(0, 0, 32, 32).data;
    for (let i = 0; i < 1024; i++)
      m[i] = d[i * 4 + 3] > 0 && (d[i * 4] | d[i * 4 + 1] | d[i * 4 + 2]) > 0 ? 1 : 0;
  }
  fgOpaque.set(v, m);
  return m;
}

function canopyOver(map, me) {
  const x0 = Math.round(me.x) + 8,
    x1 = Math.round(me.x) + 24,
    y0 = Math.round(me.y) + 2,
    y1 = Math.round(me.y) + 30;
  let n = 0;
  for (let ty = Math.floor(y0 / 32); ty <= Math.floor((y1 - 1) / 32); ty++)
    for (let tx = Math.floor(x0 / 32); tx <= Math.floor((x1 - 1) / 32); tx++) {
      const t = tileAt(map, tx, ty);
      if (!t) continue;
      for (const v of [t.fg1, t.fg2]) {
        if (!(v > 0)) continue;
        const m = fgMask(v);
        for (let y = Math.max(y0, ty * 32); y < Math.min(y1, ty * 32 + 32); y++)
          for (let x = Math.max(x0, tx * 32); x < Math.min(x1, tx * 32 + 32); x++)
            n += m[(y - ty * 32) * 32 + x - tx * 32];
      }
      if (n >= 40) return true;
    }
  return false;
}

// Trees in view (attribute 16 in either slot): where leaves fall from.
function treesInView(map, cam) {
  const out = [];
  for (const t of tilesInView(map, cam)) if (t.att === 16 || t.att2 === 16) out.push(t);
  return out;
}

// The upper layers with a soft see-through circle around you: drawn as usual outside it, and
// inside it from a small copy with the circle cut out (fx 'fade'). Device pixels throughout, so
// the two parts meet exactly.
function drawAboveSeeThrough(map, cam, frame, opened, cx, cy, amount) {
  const R = 46,
    t = ctx.getTransform(),
    dx0 = Math.round(t.a * (cx - R) + t.e),
    dy0 = Math.round(t.d * (cy - R) + t.f),
    dx1 = Math.round(t.a * (cx + R) + t.e),
    dy1 = Math.round(t.d * (cy + R) + t.f),
    W = dx1 - dx0,
    H = dy1 - dy0;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  ctx.rect(0, 0, canvas.width, canvas.height);
  ctx.rect(dx0, dy0, W, H);
  ctx.clip('evenodd');
  ctx.setTransform(t);
  drawBlocks(map, cam, 'above', frame, opened);
  ctx.restore();
  if (!ui.seeCanvas) ui.seeCanvas = document.createElement('canvas');
  if (ui.seeCanvas.width < W || ui.seeCanvas.height < H) {
    ui.seeCanvas.width = W;
    ui.seeCanvas.height = H;
  }
  const o = ui.seeCanvas.getContext('2d');
  o.setTransform(1, 0, 0, 1, 0, 0);
  o.globalCompositeOperation = 'source-over';
  o.clearRect(0, 0, ui.seeCanvas.width, ui.seeCanvas.height);
  let missing = false;
  for (let by = Math.floor((cy - R) / BLOCK); by <= Math.floor((cy + R) / BLOCK); by++)
    for (let bx = Math.floor((cx - R) / BLOCK); bx <= Math.floor((cx + R) / BLOCK); bx++) {
      if (bx < 0 || by < 0 || bx * 12 >= map.width || by * 12 >= map.height) continue;
      const image = blockImage(map, bx, by, 'above', frame, opened, false);
      if (image === undefined) {
        missing = true;
        continue;
      }
      if (!image) continue;
      const x0 = Math.round(t.a * bx * BLOCK + t.e),
        y0 = Math.round(t.d * by * BLOCK + t.f),
        x1 = Math.round(t.a * (bx + 1) * BLOCK + t.e),
        y1 = Math.round(t.d * (by + 1) * BLOCK + t.f);
      o.imageSmoothingEnabled = image.width > x1 - x0 + 1;
      o.imageSmoothingQuality = 'low';
      o.drawImage(image, x0 - dx0, y0 - dy0, x1 - x0, y1 - y0);
    }
  // A block not built yet: draw that part as usual (no see-through for a frame).
  if (missing) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(dx0, dy0, W, H);
    ctx.clip();
    ctx.setTransform(t);
    drawBlocks(map, cam, 'above', frame, opened);
    ctx.restore();
    return;
  }
  o.globalCompositeOperation = 'destination-out';
  const g = o.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W / 2);
  g.addColorStop(0, `rgba(0,0,0,${(0.72 * amount).toFixed(3)})`);
  g.addColorStop(0.55, `rgba(0,0,0,${(0.58 * amount).toFixed(3)})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  o.fillStyle = g;
  o.fillRect(0, 0, W, H);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(ui.seeCanvas, 0, 0, W, H, dx0, dy0, W, H);
  ctx.restore();
}

function drawBlocks(map, cam, kind, frame, opened) {
  if (kind === 'below') buildsLeft = 2;
  for (let by = Math.floor(cam.y / BLOCK); by <= Math.floor((cam.y + 383) / BLOCK); by++)
    for (let bx = Math.floor(cam.x / BLOCK); bx <= Math.floor((cam.x + 383) / BLOCK); bx++) {
      if (bx < 0 || by < 0 || bx * 12 >= map.width || by * 12 >= map.height) continue;
      let image = blockImage(map, bx, by, kind, frame, opened, false);
      if (image === undefined && buildsLeft > 0) {
        buildsLeft--;
        image = blockImage(map, bx, by, kind, frame, opened);
      }
      if (image === undefined) {
        drawBlockTiles(map, bx, by, kind, frame, opened);
        continue;
      }
      if (image) drawSnapped(image, bx * BLOCK, by * BLOCK, BLOCK, BLOCK);
    }
  if (kind === 'above' && !idleQueued) {
    idleQueued = true;
    (globalThis.requestIdleCallback ?? (f => setTimeout(() => f({timeRemaining: () => 8}), 50)))(deadline => {
      idleQueued = false;
      prebuild(map, cam, frame, opened, deadline);
    });
  }
}

// A block's picture with its edges on whole screen pixels: the view's scale (1.5625, zoom,
// the display's pixel ratio) is rarely a whole number, and blocks drawn at fractional edges
// leave hairline seams where they meet. Snapped, neighbours share their edge exactly.
function drawSnapped(image, x, y, w, h) {
  const t = ctx.getTransform(),
    x0 = Math.round(t.a * x + t.e),
    y0 = Math.round(t.d * y + t.f),
    x1 = Math.round(t.a * (x + w) + t.e),
    y1 = Math.round(t.d * (y + h) + t.f);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = image.width > x1 - x0 + 1;
  ctx.imageSmoothingQuality = 'low';
  ctx.drawImage(image, x0, y0, x1 - x0, y1 - y0);
  ctx.restore();
}

function drawBlockTiles(map, bx, by, kind, frame, opened) {
  for (let i = 0; i < 144; i++) {
    const t = tileAt(map, bx * 12 + (i % 12), by * 12 + Math.floor(i / 12));
    if (!t) continue;
    const layers = tileAnimationLayers(t, frame);
    for (const layer of kind === 'below' ? ['ground', 'ground2', layers.background] : [layers.foreground])
      drawTile(t, layer, opened);
  }
}

function prebuild(map, cam, frame, opened, deadline) {
  if (map !== ui.current?.map) return;
  const x0 = Math.floor(cam.x / BLOCK) - 1,
    y0 = Math.floor(cam.y / BLOCK) - 1,
    x1 = Math.floor((cam.x + 383) / BLOCK) + 1,
    y1 = Math.floor((cam.y + 383) / BLOCK) + 1;
  for (let by = y0; by <= y1; by++)
    for (let bx = x0; bx <= x1; bx++)
      for (const kind of ['below', 'above']) {
        if (deadline.timeRemaining() < 4) return;
        if (bx < 0 || by < 0 || bx * 12 >= map.width || by * 12 >= map.height) continue;
        if (blockImage(map, bx, by, kind, frame, opened, false) === undefined)
          blockImage(map, bx, by, kind, frame, opened);
      }
}

// Attributes 21 (display object) and 18 (display sprite): a picture on the map with no
// real object or actor behind it (shop counters, statues, scenery people). AttData:
//   21: object number (bytes 0-1, as attribute 7)
//   18: sprite number (bytes 0-1), facing 0-3 (byte 2), pose (byte 3: 0/1 walking, 2 attack;
//       +128: stands on its tile instead of 16 px up, for figures drawn to fill a tile)
function displayOf(tile) {
  if (tile?.att === 21) return {kind: 'object', object: tile.attData[0] + tile.attData[1] * 256};
  if (tile?.att === 18)
    return {
      kind: 'sprite',
      sprite: tile.attData[0] + tile.attData[1] * 256,
      direction: tile.attData[2] & 3,
      frame: Math.min(2, tile.attData[3] & 3),
      lift: tile.attData[3] & 128 ? 0 : 16,
    };
  return null;
}

// The waypoint's way, like a GPS line: a dotted trail over the ground along the route's steps
// on this map, pulsing towards the quest; a diamond on the quest tile, or an arrow where the
// way leaves this map (a warp or map edge).
// The step followed is worked out a few times a second as the view is drawn (the bag, the
// monsters and the player's place change between server updates).
let stepAt = 0;
function drawRoute(now) {
  if (now - stepAt > 200) {
    stepAt = now;
    calls.followStep();
  }
  const path = ui.questRoute?.ahead ?? ui.questRoute?.path;
  if (!ui.current) return;
  // A monster's drop to get: a ring on the nearest one.
  const f = ui.questRoute?.focus;
  if (f) {
    // Where the monster is drawn (it walks between tiles), not the tile it was last told at.
    const m = f.instanceId && ui.current.combat?.monsters?.find(m => m.instanceId === f.instanceId),
      at = m && sampleActor(m, now, animations.get(m.instanceId) ?? {walkFrame: 0})?.destination,
      fx = at ? at.x + 16 : f.x * 32 + 16,
      fy = at ? at.y + 32 : f.y * 32 + 16;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,214,77,0.95)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(fx, fy, 15 + Math.sin(now / 200) * 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  if (!path?.length) return;
  const here = ui.current.state.mapId,
    steps = [];
  for (const p of path) {
    if (p[0] !== here) break;
    steps.push(p);
  }
  const leaves = steps.length < path.length,
    phase = (now / 90) % 8;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // From the player only when the way's next tile is beside them (a step up, down, left or
  // right); off the line, while a new way is on its way from the server, it starts at its next
  // point rather than a straight (often diagonal) stroke across tiles nobody can walk.
  const s0 = ui.current.state,
    first = steps[0],
    beside = first && Math.abs(first[1] - s0.x) + Math.abs(first[2] - s0.y) <= 1;
  let px = (beside || !first ? s0.x : first[1]) * 32 + 16,
    py = (beside || !first ? s0.y : first[2]) * 32 + 16;
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(px, py);
  for (const [, x, y] of steps) ctx.lineTo(x * 32 + 16, y * 32 + 16);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(240,186,80,0.95)';
  ctx.lineWidth = 3;
  ctx.setLineDash([2, 6]);
  ctx.lineDashOffset = -phase;
  ctx.beginPath();
  ctx.moveTo(px, py);
  for (const [, x, y] of steps) ctx.lineTo(x * 32 + 16, y * 32 + 16);
  ctx.stroke();
  ctx.setLineDash([]);
  // Places on this map where something is to be done: a yellow ring.
  for (const n of ui.questRoute.step ? [ui.questRoute.step] : []) {
    const [m, x, y] = n.at ?? [];
    if (m !== here || ['warp', 'edge'].includes(n.kind) || ui.questRoute.focus) continue;
    ctx.strokeStyle = 'rgba(255,214,77,0.95)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x * 32 + 16, y * 32 + 16, 11 + Math.sin(now / 250) * 2, 0, Math.PI * 2);
    ctx.stroke();
  }
  const end = steps.at(-1);
  if (end) {
    const ex = end[1] * 32 + 16,
      ey = end[2] * 32 + 16,
      pulse = 3 + Math.sin(now / 200) * 2;
    ctx.fillStyle = 'rgba(240,186,80,0.95)';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    if (leaves) {
      ctx.beginPath();
      ctx.arc(ex, ey, 6 + pulse / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(ex, ey - 9 - pulse);
      ctx.lineTo(ex + 7 + pulse / 2, ey);
      ctx.lineTo(ex, ey + 9 + pulse);
      ctx.lineTo(ex - 7 - pulse / 2, ey);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawDisplays(map, cam) {
  // Sprites stand 16 px above their tile, so one more row below the view is checked.
  for (let ty = Math.floor(cam.y / 32); ty <= Math.floor((cam.y + 383) / 32) + 1; ty++)
    for (let tx = Math.floor(cam.x / 32); tx <= Math.floor((cam.x + 383) / 32); tx++) {
      const d = displayOf(tileAt(map, tx, ty));
      if (!d) continue;
      if (d.kind === 'object') {
        const sp = ui.catalog.get(d.object)?.sprite;
        if (sp > 0 && sp * 32 <= ui.sheets.objects.height)
          blit(sheetFrame(ui.sheets.objects, 0, (sp - 1) * 32), tx * 32, ty * 32);
      } else if (d.sprite >= 1 && d.sprite * 32 <= ui.sheets.sprites.height) {
        if (prefs.fx.shadows) drawShadow(ctx, tx * 32, ty * 32 - d.lift);
      }
      if (d.kind !== 'object' && d.sprite >= 1 && d.sprite * 32 <= ui.sheets.sprites.height)
        blit(
          sheetFrame(ui.sheets.sprites, (d.direction * 3 + d.frame) * 32, (d.sprite - 1) * 32),
          tx * 32,
          ty * 32 - d.lift,
        );
    }
}

// modOdyssey.bas DrawNextFrame: a dead player is drawn as a body, tile 623 of the tile
// sheet (column 0, row 89) on the player's own tile (no 16 px lift), with no name or
// health bar, instead of the character sprite.
function drawBody(tx, ty) {
  blit(sheetFrame(ui.sheets.overlays, 0, 89 * 32), tx * 32, ty * 32);
}

const blit = (frame, x, y) => ctx.drawImage(frame, x, y, 32, 32);

let lastFrame = null;

function sheetFrame(sheet, sx, sy) {
  let bySheet = frameCache.get(sheet);
  if (!bySheet) frameCache.set(sheet, (bySheet = new Map()));
  const key = sy * 65536 + sx;
  let c = bySheet.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 32;
    c.getContext('2d').drawImage(sheet, sx, sy, 32, 32, 0, 0, 32, 32);
    bySheet.set(key, c);
    if (bySheet.size > 4000) bySheet.delete(bySheet.keys().next().value);
  }
  return c;
}

function drawActor(actor, id) {
  const p = animations.get(id) ?? {walkFrame: 0},
    frame = sampleActor(actor, performance.now(), p);
  if (!frame) return null;
  if (!frame.active) {
    p.walkFrame = frame.walkFrame;
    p.motion = null;
  }
  // Snapped to whole screen pixels (positions are fractional while walking; the camera is snapped too).
  const a = frame.source,
    now = performance.now(),
    snap = v => Math.round(v * ui.deviceScale) / ui.deviceScale;
  let b = {...frame.destination, x: snap(frame.destination.x), y: snap(frame.destination.y)};
  // A hit makes the figure flinch back from the way it faces (fx.mjs CombatFx.knock).
  if (prefs.fx.combat) {
    const k = combatFx.knock(id, actor.direction ?? 1, now);
    if (k) b = {...b, x: b.x + k[0], y: b.y + k[1]};
  }
  if (a.y + 32 <= ui.sheets.sprites.height) {
    if (prefs.fx.shadows) drawShadow(ctx, b.x, b.y);
    lastFrame = sheetFrame(ui.sheets.sprites, a.x, a.y);
    // Under the mouse: an outline (drawn first, so only its rim shows around the figure).
    if (
      prefs.fx.hover &&
      ui.hoverTile &&
      id !== 'player' &&
      actor.x === ui.hoverTile.x &&
      actor.y === ui.hoverTile.y
    )
      drawOutline(ctx, lastFrame, b.x, b.y, typeof id === 'string' ? '#f6e7c6' : '#ff7050', now);
    blit(lastFrame, b.x, b.y);
    if (prefs.fx.combat && typeof id === 'string') combatFx.flashOver(ctx, id, lastFrame, b.x, b.y, now);
  }
  return b;
}

// DirectXClient UpdatePlayerColor: guild relations decide the name colour.
const QB = [
  '#000000',
  '#000080',
  '#008000',
  '#008080',
  '#800000',
  '#800080',
  '#808000',
  '#c0c0c0',
  '#808080',
  '#5c5cff',
  '#00ff00',
  '#00ffff',
  '#ff4040',
  '#ff00ff',
  '#ffff00',
  '#ffffff',
];

function guildColor(p) {
  const mine = ui.current.guild?.guild;
  if (!(p.guild > 0)) return QB[7];
  if (mine && p.guild === mine.id) return QB[11];
  const d = mine?.declarations?.find(d => d.guild === p.guild);
  return QB[d ? (d.type === 0 ? 10 : 12) : 15];
}

// modOdyssey.bas CreateStatusColors (VB &HBBGGRR as #rrggbb); 24-100 are QBColor(7).
const STATUS_COLORS = [
  QB[7],
  QB[7],
  QB[14],
  QB[9],
  '#ffc0c0',
  '#004040',
  '#000040',
  QB[6],
  QB[6],
  '#808080',
  QB[0],
  '#004000',
  '#008080',
  '#c0c0ff',
  '#804040',
  '#ff8000',
  '#c0ffc0',
  '#c00000',
  '#004040',
  '#800080',
  '#ffffc0',
  QB[10],
  QB[12],
  QB[13],
];

const statusColor = n => STATUS_COLORS[n] ?? QB[7],
  rainbow = () => STATUS_COLORS[Math.floor(Math.random() * 23)];

// DrawNextFrame: status 0 keeps the guild colour, a murderer (1) flashes dark red on
// frame 0, 24 is rainbow, any other status uses its colour.
function nameColor(p, frame) {
  const status = p.status ?? 0;
  if (status === 0 || (status === 1 && frame === 1)) return guildColor(p);
  if (status === 1) return QB[4];
  return status === 24 ? rainbow() : statusColor(status);
}

// Your own name: guild members are cyan unless their status (above 1) has a colour.
function ownNameColor(status, guilded, frame) {
  if (status === 24) return rainbow();
  if (status === 1 && frame === 0) return QB[4];
  if (guilded) return status > 1 ? statusColor(status) : QB[11];
  return statusColor(status);
}

// Names: outlined text; alpha fades names far from you; mark: a small sign before the name
// ('guild' a diamond in the name's colour, 'staff' a star).
// Name labels are drawn once into a small canvas (at the view's scale, so they stay sharp) and
// copied each frame: outlined text for every name in view, every frame, was costly in a crowd.
const labelCache = new Map();

function drawLabel(c, text, x, y, color, mark) {
  c.font = 'bold 10px Verdana,Tahoma,sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'bottom';
  const w = c.measureText(text).width,
    mx = x - w / 2 - 6;
  c.lineWidth = 3;
  c.lineJoin = 'round';
  c.strokeStyle = 'rgba(0,0,0,0.8)';
  c.strokeText(text, x, y);
  c.fillStyle = color;
  c.fillText(text, x, y);
  if (mark === 'guild') {
    c.fillStyle = color;
    c.strokeStyle = '#000';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(mx, y - 9);
    c.lineTo(mx + 3, y - 6);
    c.lineTo(mx, y - 3);
    c.lineTo(mx - 3, y - 6);
    c.closePath();
    c.fill();
    c.stroke();
  } else if (mark === 'staff') {
    c.font = 'bold 9px sans-serif';
    c.lineWidth = 2;
    c.strokeText('★', mx, y - 1);
    c.fillStyle = '#ffd34d';
    c.fillText('★', mx, y - 1);
  }
  return w;
}

function label(text, x, y, color, alpha = 1, mark = null) {
  const scale = Math.max(1, Math.abs(ctx.getTransform().a)),
    key = `${text}|${color}|${mark}|${scale}`;
  let e = labelCache.get(key);
  if (!e) {
    ctx.save();
    ctx.font = 'bold 10px Verdana,Tahoma,sans-serif';
    const w = ctx.measureText(text).width;
    ctx.restore();
    const W = Math.ceil(w + 24),
      H = 18,
      c = document.createElement('canvas');
    c.width = Math.ceil(W * scale);
    c.height = Math.ceil(H * scale);
    const x2 = c.getContext('2d');
    x2.scale(scale, scale);
    drawLabel(x2, text, W / 2, H - 2, color, mark);
    e = {c, W, H};
    labelCache.set(key, e);
    if (labelCache.size > 400) labelCache.delete(labelCache.keys().next().value);
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(e.c, x - e.W / 2, y - e.H + 2, e.W, e.H);
  ctx.restore();
}

// World maps scroll (docs/world-merge.md): the camera centres the player's sprite and
// stops at the map's edges; only the tiles in view are drawn.
let view = {x: 0, y: 0};

function render() {
  if (!ui.current || !ui.sheets) return;
  prepare(ctx, 384, 384);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 384, 384);
  const {state, map} = ui.current,
    opened = new Set([...(ui.current.ordinaryDoors ?? []), ...(ui.current.unlockedDoors ?? [])]),
    now = performance.now(),
    frame = mapAnimationFrame(now);
  const self = {
    ...state,
    sprite:
      ui.current.spriteOverride ||
      ui.current.guild?.guild?.sprite ||
      playerSprite(ui.current.character, ui.current.appearance),
  };
  const pose = sampleActor(self, now, animations.get('player') ?? {walkFrame: 0});
  // Zoom (mouse wheel or +/-): fewer tiles, drawn larger; the camera works in the zoomed view.
  const zoom = ZOOMS[prefs.zoom] ?? 1,
    size = 384 / zoom;
  const cam = calls.viewCamera(map.width, map.height, pose?.x ?? state.x * 32, pose?.y ?? state.y * 32, size);
  ui.deviceScale = (canvas.width / 384) * zoom;
  cam.x = Math.round(cam.x * ui.deviceScale) / ui.deviceScale;
  cam.y = Math.round(cam.y * ui.deviceScale) / ui.deviceScale;
  cam.zoom = zoom;
  view = cam;
  // The tile under the mouse, from where it rests on the view (it changes as the view scrolls).
  ui.hoverTile = ui.hoverAt
    ? {x: Math.floor((ui.hoverAt.fx * size + cam.x) / 32), y: Math.floor((ui.hoverAt.fy * size + cam.y) / 32)}
    : null;
  if (PERF && PERF.frames.length < 5000) PERF.frames.push([now, cam.x, cam.y, state.x, state.y]);
  transition.note(map.id, state.x, state.y, now);
  footsteps(state, ui.current.players, map.id);
  combatFx.update(ui.current.combat?.monsters, state, map.id, now);
  if (prefs.fx.combat) {
    combatFx.notePlayer('player', state.hp, state.maxHp, now);
    for (const p of ui.current.players ?? [])
      if (Number.isFinite(p.hp)) combatFx.notePlayer(`player:${p.id}`, p.hp, p.maxHp, now);
    const sh = combatFx.shakeOffset(now);
    if (sh) {
      cam.x += sh.x;
      cam.y += sh.y;
    }
  }
  ctx.save();
  ctx.scale(zoom, zoom);
  ctx.translate(-cam.x, -cam.y);
  syncDoors(opened);
  drawBlocks(map, cam, 'below', frame, opened);
  if (prefs.fx.particles) lavaHaze(map, cam, now);
  if (prefs.fx.water) drawWaterTiles(map, cam, now);
  groundWeather(map, cam, now, zoom);
  if (prefs.fx.steps) stepMarks.draw(ctx, now);
  if (prefs.fx.reflect) drawReflections(map, self, now);
  if (prefs.fx.hover && ui.hoverTile) hoverTiles(map, now);
  if (prefs.fx.particles)
    for (const item of ui.current.groundItems ?? []) {
      const o = ui.catalog.get(item.objectId),
        r = rarity(item, o);
      if (r && r !== 'common') drawDropGlow(ctx, item.x * 32, item.y * 32, RARITY[r], now);
    }
  for (const item of ui.current.groundItems ?? []) {
    const sp = ui.catalog.get(item.objectId)?.sprite;
    if (sp > 0 && sp * 32 <= ui.sheets.objects.height)
      blit(sheetFrame(ui.sheets.objects, 0, (sp - 1) * 32), item.x * 32, item.y * 32);
  }
  drawDisplays(map, cam);
  drawRoute(now);
  drawMonsters({now});
  if (prefs.fx.combat) combatFx.drawFades(ctx, now);
  const names = [];
  const drawn = new Map();
  drawPlayers({drawn, frame, names, state});
  // A guild uniform (guild sprite) replaces the class look, as in the original.
  const me =
    ui.current.state.hp <= 0 || ui.current.death
      ? (drawBody(self.x, self.y), null)
      : drawActor(self, 'player');
  if (me && ui.current.identity?.name)
    names.push([
      ui.current.identity.name,
      me,
      ownNameColor(ui.current.identity.status ?? 0, !!ui.current.guild?.guild, frame),
    ]);
  for (const e of ui.current.projectiles ?? [])
    if (e.owner !== ui.current.self) drawEffect(ctx, ui.sheets.effects, e, Date.now());
  if (ui.current.projectileEffect)
    drawEffect(ctx, ui.sheets.effects, ui.current.projectileEffect, Date.now());
  drawVisualEffects({now, state});
  drawParticles({now});
  {
    const covered = me && prefs.fx.fade && canopyOver(map, me);
    ui.seeThrough = Math.max(0, Math.min(1, ui.seeThrough + (covered ? 1 : -1) * 0.08));
    if (me && ui.seeThrough > 0.01)
      drawAboveSeeThrough(map, cam, frame, opened, me.x + 16, me.y + 16, ui.seeThrough);
    else drawBlocks(map, cam, 'above', frame, opened);
  }
  if (prefs.fx.life) {
    leaves.update(now, {cam, trees: treesInView(map, cam)});
    leaves.draw(ctx, now);
  }
  // NPCs have no sprite: their name marks the tile to click (world merge).
  // NPCs have no sprite (player sprites, and so their names, sit 16 px above the tile).
  // An NPC's name sits at the top of its figure: over a display sprite drawn 16 px up, at the
  // sprite's top, as a player's name; otherwise at the top of its tile.
  // An NPC's name sits over its figure (a Display sprite tile); one with no figure (a voice, or
  // a boss whose body is a live monster) has no name floating over empty floor.
  if (prefs.names)
    for (const n of ui.current.npcs ?? []) {
      const d = displayOf(tileAt(map, n.x, n.y));
      if (d?.kind === 'sprite') label(n.name, n.x * 32 + 16, n.y * 32 + 2 - d.lift, '#ffff80');
    }
  if (prefs.names) for (const [n, b, c, a, mk] of names) label(n, b.x + 16, b.y + 2, c, a ?? 1, mk ?? null);
  drawDevOverlay({cam, map});
  floatTexts.draw(ctx, now, {numbers: prefs.damageNumbers, big: prefs.fx.combat});
  ctx.restore();
  // modOdyssey.bas DrawNextFrame: weather then the light map shade the finished
  // frame (names and float text included); chat text is drawn after, unshaded.
  drawLighting({cam, drawn, map, me, now, zoom});
  // Screen overlays (fx.mjs): ambient weather and the sky outdoors, a red edge when hurt, warp fades.
  drawWeatherAndScreen({cam, map, now, zoom});
  // Getting around: the waypoint compass, the corner minimap, and the world map window when open.
  const ahead = ui.questRoute?.ahead ?? ui.questRoute?.path,
    focus = ui.questRoute?.focus,
    target = focus ?? routeTarget(ahead, map.id);
  if (target)
    drawCompass(ctx, {
      cam,
      state: ui.current.state,
      target,
      steps: focus
        ? Math.abs(focus.x - ui.current.state.x) + Math.abs(focus.y - ui.current.state.y)
        : ahead.length,
      zoom,
    });
  // The minimap: every frame while you move (it scrolls with you), else ten times a second
  // (monsters and others moving on it) - it costs as much as a third of a frame's work.
  updateMinimap({map, now, pose});
  calls.animateStats(now);
  if (ui.openWindow === 'worldmap' && now - ui.worldMapDrawn > 200) {
    ui.worldMapDrawn = now;
    calls.drawWorld();
  }
}

// Each frame: the monsters, with their attack poses and health bars.
function drawMonsters({now}) {
  for (const m of ui.current.combat?.monsters ?? []) {
    const b = drawActor(m, m.instanceId);
    if (b && prefs.fx.combat && lastFrame)
      combatFx.drawn(
        ctx,
        m.instanceId,
        lastFrame,
        b.x,
        b.y,
        m.hp < m.maxHp || attackedMonsters.has(m.instanceId),
        now,
      );
    // modOdyssey.bas: 26×2 hpbar.rsc bar at (XO+3, YO-20) once you have attacked
    // the monster (packet 44 sets HPBar), always for staff; only while it is hurt.
    if (
      b &&
      m.maxHp > 0 &&
      m.hp < m.maxHp &&
      (attackedMonsters.has(m.instanceId) || (ui.current.access ?? 0) > 0)
    ) {
      const x = b.x + 3,
        y = b.y - 4;
      ctx.drawImage(ui.sheets.hpbar, 0, 0, 26, 2, x, y, 26, 2);
      const w = Math.round(26 * Math.min(1, Math.max(0, m.hp) / m.maxHp));
      if (w > 0) ctx.drawImage(ui.sheets.hpbar, 0, 2, w, 2, x, y, w, 2);
    }
  }
}

// Each frame: the other players, with names and status.
function drawPlayers({drawn, frame, names, state}) {
  for (const p of ui.current.players ?? []) {
    if (p.status === 25) continue; // modOdyssey.bas: hidden staff are not drawn; 9 has no name
    if (p.dead) {
      drawBody(p.x, p.y);
      continue;
    }
    const b = drawActor(p, `player:${p.id}`);
    if (b) drawn.set(p.id, b);
    if (b && p.name && p.status !== 9) {
      const far = Math.max(Math.abs(p.x - state.x), Math.abs(p.y - state.y));
      names.push([
        p.name,
        b,
        nameColor(p, frame),
        Math.max(0.45, Math.min(1, 1.3 - far * 0.08)),
        (p.access ?? 0) > 0 ? 'staff' : p.guild > 0 ? 'guild' : null,
      ]);
    }
    // An injured guildmate/ally (or anyone guilded, for staff): 2×26 bar at (XO+3, YO-16).
    if (b && !p.dead && p.hp > 0 && p.maxHp > 0 && p.hp < p.maxHp) {
      ctx.drawImage(ui.sheets.hpbar, 0, 4, 2, 26, b.x + 3, b.y, 2, 26);
      const lost = Math.round(26 - (p.hp / p.maxHp) * 26);
      if (lost > 0) ctx.drawImage(ui.sheets.hpbar, 2, 4, 2, lost, b.x + 3, b.y, 2, lost);
    }
  }
}

// Each frame: spell and tile effects.
function drawVisualEffects({now, state}) {
  visualEffects.draw(
    ctx,
    ui.sheets.effects,
    now,
    (kind, id) => {
      if (kind === 'player') {
        if (id === ui.current.self) return {x: state.x * 32, y: state.y * 32};
        const p = ui.current.players?.find(p => p.id === id);
        return p ? {x: p.x * 32, y: p.y * 32} : null;
      }
      const m = ui.current.combat?.monsters?.find(m => m.index === id);
      return m ? {x: m.x * 32, y: m.y * 32} : null;
    },
    playSound,
  );
}

// Each frame: projectile trails and other particles.
function drawParticles({now}) {
  if (prefs.fx.particles) {
    for (const e of [
      ...(ui.current.projectiles ?? []),
      ...(ui.current.projectileEffect ? [ui.current.projectileEffect] : []),
    ]) {
      const s = sampleEffect(e, Date.now());
      if (s)
        particles.emit(
          s.destination.x + s.destination.width / 2,
          s.destination.y + s.destination.height / 2,
          {count: 2, life: 450},
        );
    }
    for (const e of visualEffects.items ?? [])
      if (Math.random() < 0.35)
        particles.emit(e.x + 16, e.y + 16, {color: '150,200,255', spread: 22, rise: 0.03, life: 700});
    particles.draw(ctx, now);
  }
}

// Developer overlay: tile attributes over the view.
function drawDevOverlay({cam, map}) {
  if (ui.DEV && $('overlay').checked)
    for (let ty = Math.floor(cam.y / 32); ty <= Math.floor((cam.y + 383) / 32); ty++)
      for (let tx = Math.floor(cam.x / 32); tx <= Math.floor((cam.x + 383) / 32); tx++) {
        const t = tileAt(map, tx, ty);
        if (!t) continue;
        if (!t.att && !t.att2) continue;
        ctx.fillStyle = 'rgba(224,140,89,.3)';
        ctx.fillRect(t.x * 32, t.y * 32, 32, 32);
        ctx.fillStyle = '#fff';
        ctx.font = '9px monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(`${t.att}/${t.att2}`, t.x * 32 + 2, t.y * 32 + 2);
      }
}

// Each frame: darkness and lights (lighting.mjs).
function drawLighting({cam, drawn, map, me, now, zoom}) {
  if (prefs.lighting) {
    ctx.save();
    ctx.scale(zoom, zoom);
    const zone = ui.current.zone ?? {flags: 0, flags2: 0};
    weather.draw(ctx, {flags: zone.flags, flags2: zone.flags2}, now);
    drawAmbient(now, 384 / zoom, cam); // under the light map, as the original's weather: darker at night
    // modLighting.bas UpdateLights: (XO+16, YO), the tile's top edge. Sprites are drawn
    // 16 px above the tile (Draw CXO, CYO-16), so that is the middle of the sprite.
    const lights = [];
    if (me) lights.push({x: me.x + 16 - cam.x, y: me.y + 16 - cam.y});
    for (const p of ui.current.players ?? []) {
      const b = drawn.get(p.id);
      if (b && p.status !== 9 && p.status !== 25) lights.push({x: b.x + 16 - cam.x, y: b.y + 16 - cam.y});
    }
    // Spells light the dark as they fly and where they burst.
    const spells = [];
    if (prefs.fx.lights) {
      for (const e of [
        ...(ui.current.projectiles ?? []),
        ...(ui.current.projectileEffect ? [ui.current.projectileEffect] : []),
      ]) {
        const s = sampleEffect(e, Date.now());
        if (s)
          spells.push({
            x: s.destination.x + s.destination.width / 2 - cam.x,
            y: s.destination.y + s.destination.height / 2 - cam.y,
            radius: 56,
          });
      }
      for (const e of visualEffects.items ?? [])
        spells.push({x: e.x + 16 - cam.x, y: e.y + 16 - cam.y, radius: 64});
    }
    lighting.draw(ctx, map, ui.current.outdoorLight ?? 0, [...lights, ...spells], cam, zone.flags);
    if (prefs.fx.lights) {
      const dark = zone.flags & 4 ? 130 : zone.flags & 2 ? 40 : (ui.current.outdoorLight ?? 0);
      drawGlows(
        ctx,
        [
          ...(lighting.glowSources ?? []),
          ...spells.map((l, i) => ({x: l.x, y: l.y, radius: l.radius, dark, tx: i, ty: -1, color: 'blue'})),
        ],
        now,
      );
    }
    // Embers rising from fires and lava.
    // Only from fire graphics and lava (a light in a tree or a lamp-less room throws none): a few,
    // rising a short way and going out.
    if (prefs.fx.particles)
      for (const g of lighting.glowSources ?? []) {
        if (!g.fire || g.color === 'blue' || g.color === 'none') continue;
        if (Math.random() < 0.012)
          particles.emit(g.x + cam.x + (Math.random() - 0.5) * 10, g.y + cam.y - 4, {
            color: Math.random() < 0.5 ? '255,170,60' : '255,120,40',
            count: 1,
            spread: 3,
            rise: 0.008 + Math.random() * 0.008,
            life: 500 + Math.random() * 450,
          });
      }
    ctx.restore();
  }
}

// Each frame: weather, fog, vignette and screen effects over the world.
function drawWeatherAndScreen({cam, map, now, zoom}) {
  {
    const zone = ui.current.zone ?? {flags: 0, flags2: 0},
      outdoors = !(zone.flags & 2) && !(zone.flags & 4);
    if (!prefs.lighting) drawAmbient(now, 384, cam);
    {
      const sky = skyFade.step(outdoors, now);
      if (prefs.fx.tint && ui.current.clock) drawTint(ctx, ui.current.clock.hour, 384, 384, sky);
    }
    {
      const night = ui.current.clock ? !ui.current.clock.day : false,
        indoors = !!(zone.flags & 2) && !(zone.flags & 4);
      if (prefs.fx.life) {
        life.update(now, {
          day: !night,
          outdoors,
          cam,
          mapId: map.id,
          isGrass: (x, y) => {
            const t = tileAt(map, x, y);
            return !!t && t.ground >= 568 && t.ground <= 595;
          },
        });
        ctx.save();
        ctx.scale(zoom, zoom);
        ctx.translate(-cam.x, -cam.y);
        life.draw(ctx, now, night);
        ctx.restore();
      }
      // Indoors at night: the warm glow of lamps and hearths through the building.
      const warm = indoorFade.step(indoors && night, now);
      if (prefs.fx.tint && warm > 0.01) {
        ctx.save();
        ctx.fillStyle = `rgba(255,170,90,${(0.07 * warm).toFixed(3)})`;
        ctx.fillRect(0, 0, 384, 384);
        ctx.restore();
      }
    }
    if (prefs.fx.vignette) {
      const st = ui.current.state,
        dark =
          zone.flags & 4 ? 0.5 : outdoors ? 0.38 * Math.min(1, (ui.current.outdoorLight ?? 0) / 200) : 0.12;
      drawVignette(ctx, dark);
      if (st.maxHp > 0 && st.hp > 0 && st.hp / st.maxHp < 0.3)
        drawVignette(
          ctx,
          (0.2 + 0.1 * Math.sin(now / 300)) * (1 - st.hp / st.maxHp / 0.3),
          384,
          384,
          '120,0,0',
        );
    }
    drawLevelFlash(ctx, now - ui.levelUpAt);
    if (prefs.fx.combat) combatFx.drawHurt(ctx, now);
    if (prefs.fx.transitions) {
      transition.draw(ctx, now);
      edgeSweep.draw(ctx, now);
    }
  }
}

// The minimap, redrawn when the view or zoom changes.
function updateMinimap({map, now, pose}) {
  {
    const key = `${map.id},${pose?.x},${pose?.y},${prefs.minimapZoom}`;
    if (key !== ui.minimapKey || now - ui.minimapAt > 100) {
      ui.minimapKey = key;
      ui.minimapAt = now;
      calls.drawSideMinimap(map, pose ? {x: pose.x / 32, y: pose.y / 32} : null);
    }
  }
}

// The overview of the current map (one pixel per tile), built when the browser is idle.
// The game view's zoom levels (fewer tiles, larger): 12, 10 and 8 tiles across.
const ZOOMS = [1, 1.2, 1.5];

export {ZOOMS, nameColor, render, view};
