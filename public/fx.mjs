// Graphical enhancements (web-port additions, each switchable in Options → Graphics):
//   lights      warm, flickering glows around light-source tiles (attribute 19) after dark
//   tint        the sky's colour through the day: amber dawn, rosy dusk, blue night (outdoors)
//   weather     the world clock's weather outdoors (rain, storms, fog), or a zone's own override
//   shadows     a soft shadow under every figure
//   combat      hit flashes, a red edge when badly hurt, big hits drawn larger, death fades
//   water       a moving shimmer on water tiles
//   particles   sparks from spells and projectiles; a glow under magic, rare and special drops
//   transitions a short fade on warps and map changes
//   fade        tree tops and roofs near you drawn see-through
//   hover       an outline on what the mouse is over (monsters, people, NPCs, doors, items)
//   reflect     figures beside water reflected in it
//   vignette    darker screen edges at night, in caves and when nearly dead
// Nothing here changes the game; it only draws on top of (or under) what the original draws.

export const FX_DEFAULTS = Object.freeze({
  lights: true,
  tint: true,
  weather: true,
  shadows: true,
  combat: true,
  water: true,
  particles: true,
  transitions: true,
  life: true,
  steps: true,
  fade: true,
  hover: true,
  reflect: true,
  vignette: true,
});
// Always on (no switch in Options): the light glows follow the Lighting option instead.
export const FX_ALWAYS = Object.freeze(['lights', 'particles', 'steps', 'fade', 'water', 'reflect']);
export const FX_LABELS_ALL = [
  ['lights', 'Glowing, flickering lights; spells light the dark'],
  ['tint', 'Dawn, dusk and night colours'],
  ['weather', 'Weather (rain and splashes, storms, snow, fog, sand)'],
  ['shadows', 'Shadows under figures'],
  ['combat', 'Combat effects (hit flash and flinch, big-hit shake, death dissolve)'],
  ['water', 'Shimmering water'],
  ['particles', 'Spell sparks, fire embers, lava haze and glowing drops'],
  ['transitions', 'Fade on warps, sweep on map edges'],
  ['life', 'Butterflies, fireflies and falling leaves'],
  ['fade', 'See through tree tops and roofs near you'],
  ['hover', 'Highlight what is under the mouse'],
  ['reflect', 'Reflections in water'],
  ['vignette', 'Darker screen edges at night and in caves'],
  ['steps', 'Footstep dust and ripples'],
];
export const FX_LABELS = FX_LABELS_ALL.filter(([k]) => !FX_ALWAYS.includes(k));

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ------------------------------------------------------------------ 1. light sources */
// sources: [{x, y, radius, dark}] in screen pixels (Lighting.draw's glowSources).
// A light's glow colour: its AttData(3) (the inspector's 'Glow colour'), 0 = by its graphic
// (blue magic flames cool, the rest warm). [inner, outer] RGB.
export const LIGHT_COLOURS = [
  'Automatic',
  'Warm (fire)',
  'Blue',
  'Green',
  'Red',
  'White',
  'Violet',
  'No glow',
];
const GLOW_RGB = {
  warm: ['255,170,80', '255,120,40'],
  blue: ['130,180,255', '90,130,255'],
  green: ['150,255,140', '80,200,90'],
  red: ['255,110,90', '220,50,40'],
  white: ['255,250,235', '220,220,210'],
  violet: ['210,150,255', '150,90,230'],
};
export const glowOf = (code, auto) =>
  [null, 'warm', 'blue', 'green', 'red', 'white', 'violet', 'none'][code] ?? auto;
// A glow of each colour drawn once (128 px; scaled to each light): the inner colour at the centre
// fading through the outer one, as the per-light gradient was.
const glowSprites = new Map();
function glowSprite(color) {
  const key = GLOW_RGB[color] ? color : 'warm';
  let c = glowSprites.get(key);
  if (c || typeof document === 'undefined') return c;
  const [c0, c1] = GLOW_RGB[key];
  c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d'),
    g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, `rgba(${c0},1)`);
  g.addColorStop(0.4, `rgba(${c1},0.44)`);
  g.addColorStop(1, `rgba(${c1},0)`);
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  glowSprites.set(key, c);
  return c;
}
// Each source carries `dark`, the darkness of its own tile (0 day – 255).
export function drawGlows(ctx, sources, now) {
  if (!sources?.length) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const s of sources) {
    if (s.dark < 40) continue;
    const strength = 0.45 + 0.55 * clamp((s.dark - 40) / 120, 0, 1);
    if (s.color === 'none') continue;
    const seed = hash32(s.tx, s.ty, 0, 0) % 1000;
    // Waves at unrelated speeds (an irregular flicker, not a pulse) and now and then a gutter,
    // where the flame dips for a moment; the glow's size breathes with it.
    const gutter =
      Math.max(0, Math.sin(now / 530 + seed * 0.7) * Math.sin(now / 1370 + seed * 1.9) - 0.55) * 0.95;
    const flicker =
        0.82 +
        0.1 * Math.sin(now / 310 + seed) +
        0.065 * Math.sin(now / 173 + seed * 2.3) +
        0.045 * Math.sin(now / 71 + seed * 4.1) -
        gutter,
      lit = Math.max(0.4, flicker);
    const r =
      Math.max(24, s.radius * 0.7) *
      (0.93 +
        0.05 * Math.sin(now / 410 + seed * 1.7) +
        0.03 * Math.sin(now / 127 + seed * 3.1) -
        gutter * 0.12);
    // One pre-drawn glow per colour, scaled and faded (a new gradient per light per frame was
    // the costliest part of a lit town at night).
    const sprite = glowSprite(s.color);
    if (!sprite) continue;
    ctx.globalAlpha = Math.min(1, 0.5 * strength * lit);
    ctx.drawImage(sprite, s.x - r, s.y - r, r * 2, r * 2);
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ 2. sky tint */
// hour: 0–24 (world clock). Returns an rgba colour or null.
export function skyTint(hour) {
  const bump = (h, c, w) => Math.max(0, 1 - Math.abs(h - c) / w);
  const dawn = bump(hour, 6.5, 1.6),
    dusk = bump(hour, 18.5, 1.6);
  const night = hour >= 20 || hour < 5 ? 1 : hour >= 19 ? hour - 19 : hour < 6 ? 6 - hour : 0;
  if (dawn > 0.01) return `rgba(255,160,70,${(0.13 * dawn).toFixed(3)})`;
  if (dusk > 0.01) return `rgba(255,95,90,${(0.14 * dusk).toFixed(3)})`;
  if (night > 0.01) return `rgba(30,55,140,${(0.16 * clamp(night, 0, 1)).toFixed(3)})`;
  return null;
}
// amount: 0-1, how much of the sky shows here (eased by SkyFade as you go in and out of doors).
export function drawTint(ctx, hour, w, h, amount = 1) {
  const c = skyTint(hour);
  if (!c || !(amount > 0)) return;
  ctx.save();
  ctx.globalAlpha = amount;
  ctx.fillStyle = c;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}
// Eases the sky's share toward 1 outdoors and 0 indoors or in always-dark places (about 3 s),
// so walking into a dark zone the dusk colour fades rather than vanishing.
export class SkyFade {
  constructor() {
    this.level = null;
    this.at = 0;
  }
  step(outdoors, now) {
    const dt = Math.min(100, now - (this.at || now));
    this.at = now;
    if (this.level === null) this.level = outdoors ? 1 : 0;
    this.level = outdoors ? Math.min(1, this.level + dt / 3000) : Math.max(0, this.level - dt / 3000);
    return this.level * this.level * (3 - 2 * this.level);
  }
}

/* ------------------------------------------------------------------ 3. weather */
// A zone's weather: the world clock's (clear, rain, storm or fog) unless the zone overrides it.
// The override is a zone setting (Flags2 bits 3-6, a number; the inspector's "Weather override"):
export const WEATHER_OVERRIDES = [
  'Follow the world',
  'Always clear',
  'Rain',
  'Storm',
  'Fog',
  'Mist',
  'Snow',
  'Sandstorm',
  'Snowy climate (snow when the world rains)',
  'Desert climate (sand when the world storms)',
  'Misty climate (mist when the world is clear)',
];
export const overrideOf = flags2 => ((flags2 ?? 0) >> 3) & 15;
export function zoneWeather(flags2, world) {
  if (!['rain', 'storm', 'fog'].includes(world)) world = 'clear';
  switch (overrideOf(flags2)) {
    case 1:
      return null;
    case 2:
      return 'rain';
    case 3:
      return 'storm';
    case 4:
      return 'fog';
    case 5:
      return 'mist';
    case 6:
      return 'snow';
    case 7:
      return 'sand';
    case 8:
      return world === 'clear' ? null : world === 'fog' ? 'fog' : 'snow';
    case 9:
      return world === 'storm' ? 'sand' : null;
    case 10:
      return world === 'clear' ? 'mist' : world;
    default:
      return world === 'clear' ? null : world;
  }
}
// Each kind of weather has its own level, easing toward 1 while it is the weather here and back
// to 0 when it is not (in over about 3 s, out over about 5 s): leaving a foggy place, the fog
// thins away slowly, and one weather cross-fades into the next.
// A tileable cloud texture for fog (value noise, several octaves, made once): light grey where
// it is thick, transparent in the gaps, so fog comes in banks rather than an even haze.
let fogImage = null;
function fogTexture() {
  if (fogImage || typeof document === 'undefined') return fogImage;
  const N = 256,
    c = document.createElement('canvas');
  c.width = c.height = N;
  const x = c.getContext('2d'),
    img = x.createImageData(N, N);
  const grid = (g, seed) => {
    const v = new Float32Array(g * g);
    let r = seed;
    for (let i = 0; i < v.length; i++) {
      r = (Math.imul(r, 1103515245) + 12345) >>> 0;
      v[i] = r / 4294967296;
    }
    return v;
  };
  const octaves = [
    [4, 0.5, 7],
    [8, 0.27, 13],
    [16, 0.15, 29],
    [32, 0.08, 53],
  ].map(([g, a, s]) => [g, a, grid(g, s)]);
  const sm = t => t * t * (3 - 2 * t);
  for (let py = 0; py < N; py++)
    for (let px = 0; px < N; px++) {
      let n = 0;
      for (const [g, a, v] of octaves) {
        const fx = (px / N) * g,
          fy = (py / N) * g,
          ix = Math.floor(fx),
          iy = Math.floor(fy),
          tx = sm(fx - ix),
          ty = sm(fy - iy);
        const at = (i, j) => v[(((j % g) + g) % g) * g + (((i % g) + g) % g)];
        n +=
          a *
          ((at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) +
            (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty);
      }
      const d = Math.max(0, Math.min(1, (n - 0.42) / 0.38)),
        k = (py * N + px) * 4,
        lift = Math.round(14 * d);
      img.data[k] = 190 + lift;
      img.data[k + 1] = 196 + lift;
      img.data[k + 2] = 206 + lift;
      img.data[k + 3] = Math.round(235 * d * d * (3 - 2 * d));
    }
  x.putImageData(img, 0, 0);
  return (fogImage = c);
}
export class AmbientWeather {
  constructor() {
    this.layers = new Map();
    this.at = 0;
  }
  draw(ctx, kind, now, w = 384, h = 384) {
    const dt = Math.min(100, now - (this.at || now));
    this.at = now;
    if (kind && !this.layers.has(kind)) this.layers.set(kind, {level: 0, parts: []});
    for (const [k, layer] of this.layers) {
      layer.level = k === kind ? Math.min(1, layer.level + dt / 3000) : Math.max(0, layer.level - dt / 5000);
      if (layer.level <= 0 && k !== kind) {
        this.layers.delete(k);
        continue;
      }
      this.drawLayer(ctx, k, layer, layer.level * layer.level * (3 - 2 * layer.level), dt, now, w, h); // eased
    }
  }
  // How much rain is falling (0-1; storms count as rain), for splashes and wet ground.
  rainLevel() {
    let v = 0;
    for (const [k, l] of this.layers) if (k === 'rain' || k === 'storm') v = Math.max(v, l.level);
    return v;
  }
  drawLayer(ctx, kind, layer, fade, dt, now, w, h) {
    if (kind === 'mist') {
      kind = 'fog';
      fade *= 0.65;
    } // a light mist: half a fog
    ctx.save();
    if (kind === 'fog') {
      // Banks of fog with clear gaps between them (a tileable cloud texture, made once), in two
      // layers of different scale drifting at their own speeds; tied to the world (it moves past
      // as you walk, you walk into and out of the banks), and a light veil under them.
      const tex = fogTexture();
      const cam = this.cam ?? {x: 0, y: 0};
      const breathe = 0.9 + 0.1 * Math.sin(now / 9000);
      ctx.fillStyle = `rgba(176,184,196,${(0.1 * fade).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      if (tex) {
        for (const [scale, speedX, speedY, alpha, par] of [
          [4, 0.011, 0.003, 0.95, 1],
          [2.5, -0.019, 0.006, 0.7, 0.85],
        ]) {
          const size = 256 * scale,
            ox = -(((cam.x * par + now * speedX) % size) + size) % size,
            oy = -(((cam.y * par + now * speedY) % size) + size) % size;
          ctx.globalAlpha = alpha * fade * breathe;
          for (let y = oy; y < h; y += size)
            for (let x = ox; x < w; x += size) ctx.drawImage(tex, x, y, size, size);
        }
        ctx.globalAlpha = 1;
      }
    } else {
      const storm = kind === 'storm';
      if (storm) kind = 'rain';
      const parts = layer.parts,
        want = storm ? 300 : kind === 'rain' ? 160 : kind === 'snow' ? 110 : 140;
      while (parts.length < want)
        parts.push({x: Math.random() * w, y: Math.random() * h, s: 0.6 + Math.random() * 0.8});
      if (kind === 'sand') {
        ctx.fillStyle = `rgba(200,170,110,${0.16 * fade})`;
        ctx.fillRect(0, 0, w, h);
      }
      for (const p of parts) {
        if (kind === 'rain') {
          p.y += dt * 0.55 * p.s;
          p.x -= dt * 0.08 * p.s;
        } else if (kind === 'snow') {
          p.y += dt * 0.04 * p.s;
          p.x += Math.sin(now / 700 + p.s * 9) * 0.3;
        } else {
          p.x += dt * 0.45 * p.s;
          p.y += Math.sin(now / 300 + p.s * 7) * 0.4;
        }
        if (p.y > h) p.y -= h;
        if (p.y < 0) p.y += h;
        if (p.x > w) p.x -= w;
        if (p.x < 0) p.x += w;
        if (kind === 'rain') {
          ctx.strokeStyle = `rgba(170,190,255,${0.45 * fade})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - 2, p.y + 9 * p.s);
          ctx.stroke();
        } else if (kind === 'snow') {
          ctx.fillStyle = `rgba(255,255,255,${0.8 * fade})`;
          ctx.fillRect(p.x, p.y, 1 + p.s * 1.5, 1 + p.s * 1.5);
        } else {
          ctx.fillStyle = `rgba(225,195,130,${0.55 * fade})`;
          ctx.fillRect(p.x, p.y, 2, 1);
        }
      }
      if (kind === 'rain') {
        ctx.fillStyle = `rgba(40,50,80,${(storm ? 0.2 : 0.1) * fade})`;
        ctx.fillRect(0, 0, w, h);
      }
    }
    ctx.restore();
  }
}

/* ------------------------------------------------------------------ 5. shadows */
// x, y: the sprite's top-left (drawn 16 px above its tile); the shadow sits at its feet.
export function drawShadow(ctx, x, y) {
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(x + 16, y + 29, 10, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/* ------------------------------------------------------------------ 6. combat */
const whites = new WeakMap();
// A white silhouette of a sprite frame (a hit flash).
export function whiteFrame(frame) {
  let c = whites.get(frame);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = frame.width;
  c.height = frame.height;
  const x = c.getContext('2d');
  x.drawImage(frame, 0, 0);
  x.globalCompositeOperation = 'source-atop';
  x.fillStyle = '#fff';
  x.fillRect(0, 0, c.width, c.height);
  whites.set(frame, c);
  return c;
}
export class CombatFx {
  constructor() {
    this.hp = new Map();
    this.flash = new Map();
    this.last = new Map();
    this.fades = [];
    this.hurtAt = 0;
    this.selfHp = null;
    this.mapId = null;
    this.php = new Map();
    this.knockAt = new Map();
    this.shakeAt = -1e9;
    this.shakePower = 0;
    this.onDeath = null;
  }
  shake(now, power) {
    if (now - this.shakeAt > 250 || power > this.shakePower) {
      this.shakeAt = now;
      this.shakePower = power;
    }
  }
  // A player (or you, id 'player') losing health: a flash and a flinch; a big hit shakes the view.
  notePlayer(id, hp, maxHp, now) {
    const b = this.php.get(id);
    if (b !== undefined && hp < b && hp > 0) {
      this.flash.set(id, now + 140);
      this.knockAt.set(id, now);
      if (id === 'player' && maxHp > 0 && b - hp >= maxHp * 0.2) this.shake(now, 2.5);
    }
    this.php.set(id, hp);
  }
  // The flinch: a step of up to 2 px back from the way the figure faces, over 180 ms.
  knock(id, direction, now) {
    const at = this.knockAt.get(id);
    if (at === undefined) return null;
    const t = (now - at) / 180;
    if (t >= 1) {
      this.knockAt.delete(id);
      return null;
    }
    const d = Math.round(Math.sin(t * Math.PI) * 2);
    return (
      [
        [0, d],
        [0, -d],
        [d, 0],
        [-d, 0],
      ][direction] ?? [0, 0]
    );
  }
  // The view's shake after a big hit (whole pixels, dying out over 260 ms).
  shakeOffset(now) {
    const t = (now - this.shakeAt) / 260;
    if (t >= 1 || t < 0) return null;
    const p = this.shakePower * (1 - t);
    return {x: Math.round((Math.random() * 2 - 1) * p), y: Math.round((Math.random() * 2 - 1) * p)};
  }
  // A flash over a figure just drawn (players; monsters flash in drawn()).
  flashOver(ctx, id, frame, x, y, now) {
    if ((this.flash.get(id) ?? 0) > now) {
      ctx.save();
      ctx.globalAlpha = 0.75 * ((this.flash.get(id) - now) / 140);
      ctx.drawImage(whiteFrame(frame), x, y, 32, 32);
      ctx.restore();
    }
  }
  // Called once a frame with the monsters in view and your own state.
  update(monsters, state, mapId, now) {
    if (mapId !== this.mapId) {
      this.mapId = mapId;
      this.hp.clear();
      this.flash.clear();
      this.last.clear();
      this.fades = [];
      this.selfHp = null;
      this.knockAt.clear();
      const me = this.php.get('player');
      this.php.clear();
      if (me !== undefined) this.php.set('player', me);
    }
    const present = new Set();
    for (const m of monsters ?? []) {
      present.add(m.instanceId);
      const before = this.hp.get(m.instanceId);
      if (before !== undefined && m.hp < before) {
        this.flash.set(m.instanceId, now + 140);
        this.knockAt.set(m.instanceId, now);
      }
      this.hp.set(m.instanceId, m.hp);
    }
    for (const [id, last] of this.last)
      if (!present.has(id)) {
        if (last.hurt) {
          this.fades.push({...last, start: now});
          this.onDeath?.(last.x + 16, last.y + 16);
        }
        this.last.delete(id);
        this.hp.delete(id);
      }
    if (
      state &&
      this.selfHp !== null &&
      state.maxHp > 0 &&
      this.selfHp - state.hp >= Math.max(3, state.maxHp * 0.12)
    )
      this.hurtAt = now;
    this.selfHp = state?.hp ?? null;
    // Monsters gone from the map (killed, despawned) are forgotten: these maps would otherwise
    // grow with every monster seen in a long session.
    for (const id of this.hp.keys()) if (!present.has(id)) this.hp.delete(id);
    for (const [id, until] of this.flash) if (until < now && !(typeof id === 'string')) this.flash.delete(id);
    for (const [id, at] of this.knockAt) if (now - at >= 180) this.knockAt.delete(id);
  }
  // After drawing a monster: remember its frame (for the death fade) and flash it if just hit.
  drawn(ctx, id, frame, x, y, hurt, now) {
    this.last.set(id, {frame, x, y, hurt});
    if ((this.flash.get(id) ?? 0) > now) {
      ctx.save();
      ctx.globalAlpha = 0.75 * ((this.flash.get(id) - now) / 140);
      ctx.drawImage(whiteFrame(frame), x, y, 32, 32);
      ctx.restore();
    }
  }
  // A slain monster dissolves: its pixels go out in a scatter (2x2 grains), a bright rim at the
  // edge of what is left, rising a little as it goes.
  drawFades(ctx, now) {
    this.fades = this.fades.filter(f => now - f.start < 650);
    for (const f of this.fades) {
      const t = (now - f.start) / 650,
        img = dissolve(f, t);
      if (!img) continue;
      ctx.save();
      ctx.globalAlpha = Math.min(1, 1.3 - t);
      ctx.drawImage(img, f.x, f.y - t * 6, 32, 32);
      ctx.restore();
    }
  }
  // A red edge on the view after a heavy hit.
  drawHurt(ctx, now, w = 384, h = 384) {
    const t = 1 - (now - this.hurtAt) / 450;
    if (t <= 0) return;
    const g = ctx.createRadialGradient(w / 2, h / 2, w * 0.3, w / 2, h / 2, w * 0.75);
    g.addColorStop(0, 'rgba(200,0,0,0)');
    g.addColorStop(1, `rgba(200,0,0,${0.45 * t})`);
    ctx.save();
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}

function dissolve(f, t) {
  if (!f.src) {
    try {
      const w = f.frame.width,
        h = f.frame.height,
        x = f.frame.getContext?.('2d');
      if (!x) return null;
      f.src = x.getImageData(0, 0, w, h);
      f.out = document.createElement('canvas');
      f.out.width = w;
      f.out.height = h;
      f.img = f.out.getContext('2d').createImageData(w, h);
      const g = Math.max(1, Math.round(w / 16));
      f.noise = new Float32Array(w * h);
      for (let y = 0; y < h; y++)
        for (let x2 = 0; x2 < w; x2++)
          f.noise[y * w + x2] =
            ((hash32(Math.floor(x2 / g), Math.floor(y / g), 7, f.x ^ f.y) % 1000) / 1000) * 0.85 +
            (1 - y / h) * 0.15;
    } catch {
      return null;
    }
  }
  const s = f.src.data,
    o = f.img.data,
    n = f.noise;
  for (let i = 0; i < n.length; i++) {
    const j = i * 4,
      k = n[i] - t;
    if (s[j + 3] === 0 || k < 0) {
      o[j + 3] = 0;
      continue;
    }
    if (k < 0.07) {
      o[j] = 255;
      o[j + 1] = 230;
      o[j + 2] = 170;
      o[j + 3] = s[j + 3];
    } else {
      o[j] = s[j];
      o[j + 1] = s[j + 1];
      o[j + 2] = s[j + 2];
      o[j + 3] = s[j + 3];
    }
  }
  f.out.getContext('2d').putImageData(f.img, 0, 0);
  return f.out;
}

/* ------------------------------------------------------------------ 7. water */
// Water and dust by tile (map makers' tiles, not colours): water is ground 10 and the shore set
// (water with beach); dust is sand ground and the dirt path pieces.
// Water tiles in the sheet: 1-21 and 28 (river bends, banks and joins), 554-567 (more shores).
const SHORE_PIECES = new Set([
  ...Array.from({length: 21}, (_, i) => i + 1),
  28,
  ...Array.from({length: 14}, (_, i) => i + 554),
]);
export const isWaterTile = t =>
  SHORE_PIECES.has(t.ground) || SHORE_PIECES.has(t.ground2) || SHORE_PIECES.has(t.bg1);
const SAND = new Set([30, 75, 1395, 1396, 1397, 1401, 1402, 1404]),
  PATHS = new Set([64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74]);
export const dustTile = t =>
  SAND.has(t.ground) || SAND.has(t.ground2) || PATHS.has(t.ground2) || PATHS.has(t.bg1);
// A well-mixed 32-bit hash of four integers (positions, glint number, cycle).
const hash32 = (a, b, c, d) => {
  let h =
    Math.imul(a | 0, 0x27d4eb2d) ^
    Math.imul(b | 0, 0x165667b1) ^
    Math.imul(c | 0, 0x9e3779b1) ^
    Math.imul(d | 0, 0x85ebca77);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return h >>> 0;
};
// The shimmer follows the water's own pixels: each tile's lower layers (ground, ground 2,
// background) are drawn once into a mask of their water-coloured pixels, so shore and edge
// tiles shimmer only where they show water. drawLayers(ctx2d, tile) draws those layers at 0,0.
export class WaterShimmer {
  constructor(drawLayers) {
    this.drawLayers = drawLayers;
    this.masks = new Map();
    this.scratch = null;
  }
  mask(t) {
    const key = (t.ground * 4096 + t.ground2) * 4096 + t.bg1;
    if (this.masks.has(key)) return this.masks.get(key); // a number: no string per tile per frame
    // Only real water: plain water (ground 10) and the shore pieces (where fishing spots are);
    // blue floors and stones elsewhere are not water, whatever their colour.
    if (!isWaterTile(t)) {
      this.masks.set(key, null);
      return null;
    }
    if (this.budget !== undefined && this.budget <= 0) return undefined;
    if (this.budget !== undefined) this.budget--;
    if (!this.scratch) {
      this.scratch = document.createElement('canvas');
      this.scratch.width = this.scratch.height = 32;
    }
    const x = this.scratch.getContext('2d', {willReadFrequently: true});
    x.clearRect(0, 0, 32, 32);
    this.drawLayers(x, t);
    const d = x.getImageData(0, 0, 32, 32),
      p = d.data;
    let n = 0;
    for (let i = 0; i < p.length; i += 4) {
      const water = p[i + 3] > 200 && p[i + 2] > p[i] + 28 && p[i + 2] >= p[i + 1] - 6;
      if (water) {
        p[i] = 205;
        p[i + 1] = 230;
        p[i + 2] = 255;
        p[i + 3] = 255;
        n++;
      } else p[i + 3] = 0;
    }
    // At least 120 of 1024 pixels: real water, not a few blue flowers or gems in a tile's art.
    let m = null;
    if (n >= 120) {
      m = document.createElement('canvas');
      m.width = m.height = 32;
      m.getContext('2d').putImageData(d, 0, 0);
      m.water = new Uint8Array(1024);
      for (let i = 0; i < 1024; i++) m.water[i] = p[i * 4 + 3] ? 1 : 0;
    }
    this.masks.set(key, m);
    if (this.masks.size > 3000) this.masks.delete(this.masks.keys().next().value);
    return m;
  }
  // The average colour of a tile as drawn (its lower layers together), its middle: footstep dust
  // on a path drawn over grass, too. Cached by the layers.
  feetColour(t) {
    const key = (t.ground * 4096 + t.ground2) * 4096 + t.bg1;
    this.colours ??= new Map();
    if (this.colours.has(key)) return this.colours.get(key);
    if (!this.scratch) {
      this.scratch = document.createElement('canvas');
      this.scratch.width = this.scratch.height = 32;
    }
    const x = this.scratch.getContext('2d', {willReadFrequently: true});
    x.clearRect(0, 0, 32, 32);
    this.drawLayers(x, t);
    const p = x.getImageData(8, 10, 16, 14).data;
    let r = 0,
      g = 0,
      b = 0,
      n = 0;
    for (let i = 0; i < p.length; i += 4) {
      if (p[i + 3] < 128) continue;
      r += p[i];
      g += p[i + 1];
      b += p[i + 2];
      n++;
    }
    const c = n ? [r / n, g / n, b / n] : null;
    this.colours.set(key, c);
    if (this.colours.size > 3000) this.colours.delete(this.colours.keys().next().value);
    return c;
  }
  // Is the spot (px, py) inside a tile (0-31) water? (Footstep ripples.)
  wetAt(t, px, py) {
    const m = this.mask(t);
    if (!m?.water) return false;
    let n = 0;
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -3; dx <= 3; dx++) {
        const x = Math.max(0, Math.min(31, px + dx)),
          y = Math.max(0, Math.min(31, py + dy));
        n += m.water[y * 32 + x];
      }
    return n >= 18;
  }
  // tiles: those in view. Masks are made at most 24 a frame (new ground is ready in a moment).
  draw(ctx, tiles, now) {
    this.budget = 24;
    ctx.save();
    for (const t of tiles) {
      const m = this.mask(t);
      if (!m) continue;
      const phase = now / 900 + (t.x * 0.7 + t.y * 0.45);
      ctx.globalAlpha = 0.045 + 0.025 * Math.sin(phase);
      ctx.drawImage(m, t.x * 32, t.y * 32);
      // Glints: short streaks of different lengths at their own places in the tile, drifting
      // slowly sideways and fading in and out at their own pace (cut to the water's pixels).
      for (let k = 0; k < 4; k++) {
        // Each glint has its own period and phase; every time it comes back (a new cycle) it
        // picks a new place, length and drift, so tiles never repeat the same pattern.
        const base = hash32(t.x, t.y, k, 0),
          period = 2200 + (base % 2800),
          phase = (base >>> 12) % period;
        const cycle = Math.floor((now + phase) / period),
          life = ((now + phase) % period) / period,
          fade = Math.sin(life * Math.PI);
        if (fade < 0.05) continue;
        const h = hash32(t.x, t.y, k, cycle + 1),
          len = 3 + (h % 11),
          gy = 1 + ((h >>> 5) % 30),
          dir = (h >>> 10) & 1 ? 1 : -1;
        const gx = Math.max(0, Math.min(32 - len, ((h >>> 12) % (33 - len)) + Math.round(dir * life * 5)));
        ctx.globalAlpha = 0.18 * fade;
        ctx.drawImage(m, gx, gy, len, 1, t.x * 32 + gx, t.y * 32 + gy, len, 1);
        if (len > 7 && (h >>> 20) & 1 && gy < 31) {
          ctx.globalAlpha = 0.09 * fade;
          ctx.drawImage(m, gx + 2, gy + 1, len - 4, 1, t.x * 32 + gx + 2, t.y * 32 + gy + 1, len - 4, 1);
        }
      }
    }
    ctx.restore();
  }
}

/* ------------------------------------------------------------------ 8. particles and drop glows */
export class Particles {
  constructor() {
    this.items = [];
    this.at = 0;
  }
  emit(x, y, {color = '255,170,60', count = 1, spread = 6, rise = 0.02, life = 600} = {}) {
    for (let i = 0; i < count && this.items.length < 400; i++)
      this.items.push({
        x: x + (Math.random() - 0.5) * spread,
        y: y + (Math.random() - 0.5) * spread,
        vx: (Math.random() - 0.5) * 0.03,
        vy: -rise - Math.random() * 0.02,
        born: performance.now(),
        life,
        color,
      });
  }
  draw(ctx, now) {
    const dt = Math.min(100, now - (this.at || now));
    this.at = now;
    this.items = this.items.filter(p => now - p.born < p.life);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.items) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const a = 1 - (now - p.born) / p.life;
      ctx.fillStyle = `rgba(${p.color},${(0.8 * a).toFixed(3)})`;
      ctx.fillRect(p.x, p.y, 2, 2);
    }
    ctx.restore();
  }
}
// A soft pulsing glow under a dropped item of a rarity colour (hud.mjs RARITY).
const dropSprites = new Map();
export function drawDropGlow(ctx, x, y, color, now) {
  const r = 13 + 2 * Math.sin(now / 300 + x * 0.1);
  let c = dropSprites.get(color);
  if (!c && typeof document !== 'undefined') {
    c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d'),
      gr = g.createRadialGradient(32, 32, (32 * 2) / 15, 32, 32, 32);
    gr.addColorStop(0, color + 'aa');
    gr.addColorStop(1, color + '00');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    dropSprites.set(color, c);
  }
  if (c) ctx.drawImage(c, x + 16 - r, y + 16 - r, r * 2, r * 2);
}

/* ------------------------------------------------------------------ 9. transitions */
export class Transition {
  constructor() {
    this.start = -1e9;
    this.key = null;
    this.pos = null;
  }
  // A new map, or a jump of more than three tiles (a warp), starts a fade from black.
  note(mapKey, x, y, now) {
    const jumped = this.pos && (Math.abs(this.pos.x - x) > 3 || Math.abs(this.pos.y - y) > 3);
    if ((this.key !== null && mapKey !== this.key) || jumped) this.start = now;
    this.key = mapKey;
    this.pos = {x, y};
  }
  draw(ctx, now, w = 384, h = 384) {
    const t = 1 - (now - this.start) / 320;
    if (t <= 0) return;
    ctx.save();
    ctx.fillStyle = `rgba(0,0,0,${t.toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}

/* ------------------------------------------------------------------ batch 2 */
// The stat bars ease toward their values; a pale trail shows what was just lost.
export class BarAnim {
  constructor() {
    this.v = new Map();
    this.trail = new Map();
    this.at = 0;
  }
  // targets: {key: fraction 0-1}; returns {key: {shown, trail}} and whether it is still moving.
  step(targets, now) {
    const dt = Math.min(100, now - (this.at || now));
    this.at = now;
    let moving = false;
    const out = {};
    for (const [k, target] of Object.entries(targets)) {
      let v = this.v.get(k) ?? target,
        tr = this.trail.get(k) ?? target;
      v = v < target ? Math.min(target, v + dt / 400) : Math.max(target, v - dt / 150); // rises over ~0.4 s, falls quickly
      tr = tr > v ? Math.max(v, tr - dt / 900) : v; // the trail drains after
      this.v.set(k, v);
      this.trail.set(k, tr);
      out[k] = {shown: v, trail: tr};
      if (Math.abs(v - target) > 0.001 || tr - v > 0.001) moving = true;
    }
    return {bars: out, moving};
  }
}

// Level up: a golden flash over the view.
export function drawLevelFlash(ctx, since, w = 384, h = 384) {
  const t = 1 - since / 900;
  if (t <= 0) return;
  const g = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.7);
  g.addColorStop(0, `rgba(255,225,120,${0.35 * t})`);
  g.addColorStop(1, `rgba(255,200,60,${0.12 * t})`);
  ctx.save();
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

// Ambient life outdoors: butterflies over grass by day, fireflies at night (drawn after the
// light map, so they glow in the dark). Kept near the camera; a few at a time.
// A soft firefly glow drawn once: a bright core and a faint halo (fireflies are drawn from it,
// scaled, instead of a new gradient each frame).
let fireflyImage = null;
function fireflyGlow() {
  if (fireflyImage || typeof document === 'undefined') return fireflyImage;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const x = c.getContext('2d'),
    g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(240,255,170,1)');
  g.addColorStop(0.12, 'rgba(220,255,130,0.95)');
  g.addColorStop(0.3, 'rgba(200,255,110,0.35)');
  g.addColorStop(1, 'rgba(200,255,110,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 32, 32);
  return (fireflyImage = c);
}
export class AmbientLife {
  constructor() {
    this.items = [];
    this.at = 0;
  }
  update(now, {day, outdoors, cam, isGrass, mapId = 0}) {
    const dt = Math.min(100, now - (this.at || now));
    this.at = now;
    // How many: varies by place (a 12x12 block) and by the time (every 5 minutes): often none or
    // a few, now and then more, a swarm only rarely. Counted for the view; they live in a ring a
    // little wider than the view (M px each side), so the ones ahead are there before you arrive.
    const bx = Math.floor((cam.x + 192) / 384),
      by = Math.floor((cam.y + 192) / 384),
      slot = Math.floor(Date.now() / 300000);
    let h = Math.imul((bx * 73856093) ^ (by * 19349663) ^ (slot * 83492791), 0x9e3779b1) >>> 0;
    h = (h ^ (h >>> 15)) >>> 0;
    const r = (h % 1000) / 1000;
    const inView = !outdoors
      ? 0
      : day
        ? r < 0.35
          ? 0
          : Math.round(1 + r * 5)
        : r < 0.3
          ? 0
          : r < 0.8
            ? Math.round(2 + (r - 0.3) * 8)
            : r < 0.95
              ? Math.round(6 + (r - 0.8) * 27)
              : Math.round(12 + (r - 0.95) * 120);
    const M = 160,
      area = ((384 + 2 * M) / 384) ** 2,
      kind = day ? 'butterfly' : 'firefly';
    const x0 = cam.x - M,
      y0 = cam.y - M,
      x1 = cam.x + 384 + M,
      y1 = cam.y + 384 + M;
    // Scaled by how much of the ground around is grass (they only live over grass): a few
    // patches in a bog get a butterfly or two, not the whole view's share crowded onto them.
    const key = `${mapId}:${Math.floor(x0 / 32)},${Math.floor(y0 / 32)}`;
    if (this.shareKey !== key) {
      this.shareKey = key;
      let g = 0,
        n = 0;
      for (let ty = Math.floor(y0 / 32); ty <= Math.floor(y1 / 32); ty += 2)
        for (let tx = Math.floor(x0 / 32); tx <= Math.floor(x1 / 32); tx += 2) {
          n++;
          if (isGrass(tx, ty)) g++;
        }
      this.share = n ? g / n : 0;
    }
    const want = inView && this.share > 0 ? Math.max(1, Math.round(inView * area * this.share)) : 0;
    this.items = this.items.filter(
      b =>
        b.kind === kind &&
        b.x > x0 - 32 &&
        b.x < x1 + 32 &&
        b.y > y0 - 32 &&
        b.y < y1 + 32 &&
        now - b.born < b.life,
    );
    // The first fill (a new place or nightfall) may be anywhere; after that, new ones start off
    // screen and drift in, never popping up in view.
    const first = this.items.length === 0;
    for (let tries = 0; this.items.length < want && tries < 30; tries++) {
      const x = x0 + Math.random() * (x1 - x0),
        y = y0 + Math.random() * (y1 - y0);
      if (!first && x > cam.x - 16 && x < cam.x + 400 && y > cam.y - 16 && y < cam.y + 400) continue;
      if (!isGrass(Math.floor(x / 32), Math.floor(y / 32))) continue;
      // never more than two close together (a small patch is not a swarm)
      if (this.items.filter(b => Math.abs(b.x - x) < 64 && Math.abs(b.y - y) < 64).length >= 2) continue;
      // Sizes: most small, some bigger (a skewed spread, 0.5-2).
      const u = Math.random();
      this.items.push({
        kind,
        x,
        y,
        born: first ? now - Math.random() * 4000 : now,
        life: 9000 + Math.random() * 12000,
        seed: Math.random() * 1000,
        size: 0.5 + u * u * 1.5,
        color: ['#ffd34d', '#ffffff', '#8ad8ff', '#ff9ad5'][Math.floor(Math.random() * 4)],
      });
    }
    for (const b of this.items) {
      const s = b.seed;
      if (b.kind === 'butterfly') {
        b.x += Math.sin(now / 900 + s) * dt * 0.03;
        b.y += Math.cos(now / 1300 + s * 1.7) * dt * 0.02;
      } else {
        b.x += Math.sin(now / 1700 + s) * dt * 0.012;
        b.y += Math.cos(now / 2100 + s * 1.3) * dt * 0.01;
      }
    }
    this.cam = cam;
  }
  draw(ctx, now, night) {
    ctx.save();
    const cam = this.cam,
      img = night ? fireflyGlow() : null;
    for (const b of this.items) {
      if (cam && (b.x < cam.x - 24 || b.x > cam.x + 408 || b.y < cam.y - 24 || b.y > cam.y + 408)) continue;
      const age = now - b.born,
        fade = Math.min(1, age / 800, (b.life - age) / 800);
      if (fade <= 0) continue;
      if (b.kind === 'butterfly' && !night) {
        const k = b.size ?? 1,
          flap = (Math.abs(Math.sin(now / 90 + b.seed)) * 2 + 0.5) * k,
          hgt = Math.max(1, Math.round(2 * k));
        ctx.globalAlpha = 0.9 * fade;
        ctx.fillStyle = b.color;
        ctx.fillRect(b.x - flap, b.y, flap, hgt);
        ctx.fillRect(b.x + 1, b.y, flap, hgt);
        ctx.fillStyle = '#222';
        ctx.fillRect(b.x, b.y, 1, hgt);
      } else if (b.kind === 'firefly' && night && img) {
        const pulse = 0.25 + 0.75 * Math.max(0, Math.sin(now / 600 + b.seed * 3));
        ctx.globalCompositeOperation = 'lighter';
        const R = 7 * (b.size ?? 1);
        ctx.globalAlpha = Math.min(1, 0.9 * pulse * fade);
        ctx.drawImage(img, b.x - R, b.y - R, R * 2, R * 2);
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    ctx.restore();
  }
}

// Footsteps leave a puff of dust on dirt and sand, and a ripple on water-coloured ground.
export class StepMarks {
  constructor() {
    this.items = [];
  }
  add(kind, x, y, now) {
    if (this.items.length < 60)
      this.items.push({
        kind,
        x,
        y,
        born: now,
        seed: Math.random(),
        size: 0.65 + Math.random() * 0.75,
        puffs: 3 + Math.floor(Math.random() * 3),
        rings: 2 + (Math.random() < 0.4 ? 1 : 0),
        drops: 2 + Math.floor(Math.random() * 4),
      });
  }
  draw(ctx, now) {
    this.items = this.items.filter(m => now - m.born < (m.kind === 'ripple' ? 900 : 450));
    ctx.save();
    for (const m of this.items) {
      const t = (now - m.born) / (m.kind === 'ripple' ? 900 : 450);
      if (m.kind === 'ripple') {
        // Two or three rings, each a little later, wider and fainter than the one before; their
        // spread and squash vary per step; a few droplets thrown up at the start.
        const k = m.size ?? 1,
          rings = m.rings ?? 2;
        ctx.lineWidth = 1;
        for (let r = 0; r < rings; r++) {
          const u = t * 1.25 - r * 0.22;
          if (u <= 0 || u >= 1) continue;
          const w = (3 + u * 10 * k) * (1 + r * 0.15),
            hh = w * (0.38 + ((m.seed * 7 + r * 0.3) % 1) * 0.12);
          ctx.strokeStyle = `rgba(225,242,255,${(0.5 * (1 - u) * (1 - r * 0.25)).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(m.x, m.y, w, hh, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (t < 0.45) {
          ctx.fillStyle = `rgba(235,248,255,${(0.7 * (1 - t / 0.45)).toFixed(3)})`;
          for (let i = 0; i < (m.drops ?? 3); i++) {
            const a = Math.PI * (1.1 + ((m.seed * 13 + i * 0.29) % 1) * 0.8),
              v = (4 + ((m.seed * 31 + i * 0.41) % 1) * 5) * k,
              p = t / 0.45;
            ctx.fillRect(
              m.x + Math.cos(a) * v * p,
              m.y + Math.sin(a) * v * p * 0.9 - 6 * p * (1 - p) * k * 2,
              1,
              1,
            );
          }
        }
      } else {
        ctx.fillStyle = `rgba(200,175,130,${0.55 * (1 - t)})`;
        const k = m.size ?? 1;
        for (let i = 0; i < (m.puffs ?? 4); i++) {
          const a = m.seed * 6 + i * 1.6,
            q = 0.75 + 0.5 * ((m.seed * 7 + i * 0.37) % 1);
          ctx.beginPath();
          ctx.arc(
            m.x + Math.cos(a) * (3 + t * 8) * k,
            m.y - t * 4 * k + Math.sin(a) * 2,
            (2 + t * 2.5) * k * q,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }
}
// What a ground tile is underfoot, from its average colour: 'dust' (dirt, sand), else null.
export function groundKind(rgb) {
  if (!rgb) return null;
  const [r, g, b] = rgb;
  return r >= g && g >= b && r - b >= 18 && r >= 45 ? 'dust' : null;
}

// Crossing a map edge: a short sweep from the side you walked out of, instead of a fade.
export class EdgeSweep {
  constructor() {
    this.start = -1e9;
    this.dir = 0;
  }
  begin(dir, now) {
    this.start = now;
    this.dir = dir;
  }
  // A short soft fade-in, a little darker on the side you came from (no band moving across:
  // a moving edge read as a black line flying over the map).
  draw(ctx, now, w = 384, h = 384) {
    const t = (now - this.start) / 300;
    if (t < 0 || t >= 1) return;
    const k = (1 - t) * (1 - t),
      horiz = this.dir >= 2,
      from = this.dir === 1 || this.dir === 3 ? 0 : 1; // 0: came in from the top/left edge
    const g = horiz ? ctx.createLinearGradient(0, 0, w, 0) : ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(from ? 1 : 0, `rgba(0,0,0,${(0.55 * k).toFixed(3)})`);
    g.addColorStop(from ? 0 : 1, `rgba(0,0,0,${(0.25 * k).toFixed(3)})`);
    ctx.save();
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}

/* ------------------------------------------------------------------ 11. batch 3 */
// A figure's silhouette in one colour (cached per frame and colour): outlines.
const tinted = new WeakMap();
export function tintFrame(frame, color) {
  let m = tinted.get(frame);
  if (!m) tinted.set(frame, (m = new Map()));
  let c = m.get(color);
  if (!c) {
    c = document.createElement('canvas');
    c.width = frame.width;
    c.height = frame.height;
    const x = c.getContext('2d');
    x.drawImage(frame, 0, 0);
    x.globalCompositeOperation = 'source-in';
    x.fillStyle = color;
    x.fillRect(0, 0, c.width, c.height);
    m.set(color, c);
  }
  return c;
}
// Hover: an outline around a figure (drawn before it, so only its rim shows), or a soft frame on a tile.
export function drawOutline(ctx, frame, x, y, color, now) {
  const s = tintFrame(frame, color);
  ctx.save();
  ctx.globalAlpha = 0.75 + 0.25 * Math.sin(now / 220);
  for (const [dx, dy] of [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ])
    ctx.drawImage(s, x + dx, y + dy, 32, 32);
  ctx.restore();
}
export function drawTileHighlight(ctx, x, y, now, color = '255,240,170') {
  const a = 0.45 + 0.2 * Math.sin(now / 220);
  ctx.save();
  ctx.strokeStyle = `rgba(${color},${a.toFixed(3)})`;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 1.5, y + 1.5, 29, 29);
  ctx.fillStyle = `rgba(${color},${(a * 0.16).toFixed(3)})`;
  ctx.fillRect(x + 2, y + 2, 28, 28);
  ctx.restore();
}

// Leaves drifting down from the trees in view (attribute 16, a tree), now and then; varied by
// place and time like the fireflies. World coordinates.
export class FallingLeaves {
  constructor() {
    this.items = [];
    this.at = 0;
  }
  update(now, {cam, trees}) {
    const dt = Math.min(100, now - (this.at || now));
    this.at = now;
    this.items = this.items.filter(l => now - l.born < l.life);
    const slot = Math.floor(Date.now() / 240000),
      bx = Math.floor((cam.x + 192) / 384),
      by = Math.floor((cam.y + 192) / 384);
    const r = (hash32(bx, by, slot, 3) % 1000) / 1000,
      rate = r < 0.25 ? 0 : 0.25 + r * 1.1; // leaves a second, per 10 trees
    if (
      trees.length &&
      this.items.length < 24 &&
      Math.random() < (((rate * trees.length) / 10) * dt) / 1000
    ) {
      const t = trees[Math.floor(Math.random() * trees.length)],
        palette = ['#6a8f2a', '#8aa83a', '#c9b23a', '#c47a2a', '#9b5a26', '#4f7a22'];
      this.items.push({
        x: t.x * 32 + 4 + Math.random() * 24,
        y: t.y * 32 - 14 + Math.random() * 12,
        born: now,
        life: 2600 + Math.random() * 2600,
        seed: Math.random() * 1000,
        color: palette[Math.floor(Math.random() * palette.length)],
        size: Math.random() < 0.7 ? 2 : 3,
        fall: 0.012 + Math.random() * 0.01,
      });
    }
    for (const l of this.items) {
      l.y += l.fall * dt;
      l.x += Math.sin((now - l.born) / 420 + l.seed) * 0.02 * dt + 0.004 * dt;
    }
  }
  draw(ctx, now) {
    ctx.save();
    for (const l of this.items) {
      const age = now - l.born,
        fade = Math.min(1, age / 300, (l.life - age) / 500);
      if (fade <= 0) continue;
      const flip = Math.abs(Math.sin((now - l.born) / 260 + l.seed));
      ctx.globalAlpha = 0.9 * fade;
      ctx.fillStyle = l.color;
      ctx.fillRect(
        Math.round(l.x),
        Math.round(l.y),
        Math.max(1, Math.round(l.size * flip)),
        Math.max(1, l.size - 1),
      );
    }
    ctx.restore();
  }
}

// Rain splashes: small rings and a fleck where drops land, in the view (screen coordinates).
export class RainSplashes {
  constructor() {
    this.items = [];
    this.at = 0;
  }
  // cam: the view's top-left in world pixels; splashes are kept in world positions, so one stays
  // on the spot where it fell while the view moves (they were kept on the screen and slid along).
  draw(ctx, now, level, w = 384, h = 384, dry = () => false, cam = {x: 0, y: 0}) {
    const dt = Math.min(100, now - (this.at || now));
    this.at = now;
    this.items = this.items.filter(s => now - s.born < 320);
    let n = level * dt * 0.06;
    while (n > 0 && this.items.length < 70) {
      if (Math.random() < n) {
        const x = Math.random() * w,
          y = Math.random() * h;
        if (!dry(x, y))
          this.items.push({x: x + cam.x, y: y + cam.y, born: now, r: 1.5 + Math.random() * 2.5});
      }
      n -= 1;
    }
    if (!this.items.length) return;
    ctx.save();
    ctx.lineWidth = 1;
    for (const s of this.items) {
      const t = (now - s.born) / 320,
        x = s.x - cam.x,
        y = s.y - cam.y;
      if (x < -8 || y < -8 || x > w + 8 || y > h + 8) continue;
      ctx.strokeStyle = `rgba(200,220,255,${(0.45 * (1 - t)).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(x, y, s.r * (0.4 + t), s.r * (0.4 + t) * 0.45, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (t < 0.3) {
        ctx.fillStyle = `rgba(220,235,255,${(0.6 * (1 - t / 0.3)).toFixed(3)})`;
        ctx.fillRect(x - 0.5, y - 2 - t * 6, 1, 1);
      }
    }
    ctx.restore();
  }
}
// Wet ground after rain: a little darker and cooler (screen-wide, under the figures' level).
export function drawWetSheen(ctx, wet, w = 384, h = 384) {
  if (wet < 0.01) return;
  ctx.save();
  ctx.fillStyle = `rgba(15,25,45,${(0.13 * wet).toFixed(3)})`;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

// Vignette: darker edges; strength 0-1.
// Drawn once per size and colour at full strength and faded with globalAlpha (a gradient over the
// whole view was made every frame).
let vignetteCache = null;
export function drawVignette(ctx, strength, w = 384, h = 384, color = '0,0,0') {
  if (strength < 0.01) return;
  const key = `${w}x${h}:${color}`;
  if (vignetteCache?.key !== key && typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = Math.ceil(w);
    c.height = Math.ceil(h);
    const x = c.getContext('2d'),
      g = x.createRadialGradient(w / 2, h / 2, w * 0.32, w / 2, h / 2, w * 0.74);
    g.addColorStop(0, `rgba(${color},0)`);
    g.addColorStop(1, `rgba(${color},1)`);
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
    vignetteCache = {key, c};
  }
  if (!vignetteCache) return;
  ctx.save();
  ctx.globalAlpha = Math.min(0.85, strength);
  ctx.drawImage(vignetteCache.c, 0, 0, w, h);
  ctx.restore();
}

// A figure's reflection in the water below its feet: the frame upside down, rippling, faint,
// only on the water's own pixels (masks: the water of the tile it stands on and the one below).
let reflectCanvas = null;
export function drawReflection(ctx, frame, x, feetY, maskHere, maskBelow, now) {
  if (!maskHere && !maskBelow) return;
  if (!reflectCanvas) {
    reflectCanvas = document.createElement('canvas');
    reflectCanvas.width = reflectCanvas.height = 32;
  }
  const o = reflectCanvas.getContext('2d'),
    f = frame.width / 32;
  o.setTransform(1, 0, 0, 1, 0, 0);
  o.globalCompositeOperation = 'source-over';
  o.globalAlpha = 1;
  o.clearRect(0, 0, 32, 32);
  // Rows from the feet up, drawn downward, each nudged sideways by a slow wave.
  for (let r = 0; r < 32; r += 2) {
    const dx = Math.round(Math.sin(now / 260 + r * 0.45) * 1.2);
    o.drawImage(frame, 0, (30 - r) * f, 32 * f, 2 * f, dx, r, 32, 2);
  }
  o.globalCompositeOperation = 'destination-in';
  // feetY is the top of the reflection (the feet line); maskHere is the tile it falls in.
  const top = ((Math.round(feetY) % 32) + 32) % 32; // how far down its tile the feet line is
  if (maskHere) o.drawImage(maskHere, 0, top, 32, 32 - top, 0, 0, 32, 32 - top);
  // (tiles: the one holding the feet line, and the one below it)else o.clearRect(0,0,32,32-top);
  if (top) {
    if (maskBelow) o.drawImage(maskBelow, 0, 0, 32, top, 0, 32 - top, 32, top);
    else o.clearRect(0, 32 - top, 32, top);
  }
  ctx.save();
  ctx.globalAlpha = 0.32;
  ctx.drawImage(reflectCanvas, x, Math.round(feetY));
  ctx.restore();
}

// Heat haze over lava: the lava tiles in view redrawn in thin rows nudged by a wave. `source` is
// a copy of the drawn view (device pixels); rects are the lava tiles in device pixels.
// originY: where the world's y 0 is on the screen (device pixels). The bands and their wave are
// counted from it, so the shimmer stays with the lava as the view scrolls (counted from the
// screen, every band's phase changed as you walked and the lava rippled wildly).
export function drawHeatHaze(ctx, source, rects, now, scale, originY = 0) {
  if (!rects.length) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  for (const [x, y, w, h] of rects) ctx.rect(x, y, w, h);
  ctx.clip();
  const ys = Math.min(...rects.map(r => r[1])),
    ye = Math.max(...rects.map(r => r[1] + r[3])),
    xs = Math.min(...rects.map(r => r[0])),
    xe = Math.max(...rects.map(r => r[0] + r[2]));
  const step = Math.max(2, Math.round(2 * scale)),
    first = ys - ((((ys - originY) % step) + step) % step);
  for (let y = first; y < ye; y += step) {
    const dx = Math.sin(now / 300 + (y - originY) / (9 * scale)) * 0.7 * scale;
    ctx.drawImage(source, xs, y, xe - xs, step, xs + dx, y, xe - xs, step);
  }
  ctx.restore();
}
