// Odyssey Classic browser client: a 1280×720 game screen scaled to fit the window.
// The server owns all gameplay; this file renders snapshots and sends intents.
import {playerSprite} from './character.mjs';
import {
  createMotion,
  createAttack,
  sampleActor,
  monsterAttackPose,
  canStartMove,
  motionEnd,
} from './animation.mjs';
import {sampleEffect, drawEffect} from './projectile-effects.mjs';
import {FloatTexts} from './float-text.mjs';
import {mapAnimationFrame, tileAnimationLayers} from './map-animation.mjs';
import {bindMovementInput} from './movement-input.mjs';
import {WorldConnection} from './world-connection.mjs';
import {MapChatHistory, formatMapChat, CHANNEL_COLORS, TellHistory, formatTell} from './chat.mjs';
import {validatePasswordChange} from './password-change.mjs';
import {
  drawStats,
  drawInventory,
  slotAt,
  itemAtSlot,
  describeItem,
  drawObject,
  rarity,
  RARITY,
  compareItem,
  equipmentRow,
  durabilityPercent,
  nextLevelXp,
} from './hud.mjs';
import {VisualEffects} from './visual-effects.mjs';
import {
  drawOutline,
  drawTileHighlight,
  FallingLeaves,
  RainSplashes,
  drawWetSheen,
  drawVignette,
  drawReflection,
  drawHeatHaze,
  isWaterTile,
  dustTile,
  BarAnim,
  drawLevelFlash,
  AmbientLife,
  StepMarks,
  groundKind,
  EdgeSweep,
  FX_DEFAULTS,
  FX_LABELS,
  drawGlows,
  drawTint,
  SkyFade,
  zoneWeather,
  overrideOf,
  AmbientWeather,
  drawShadow,
  CombatFx,
  WaterShimmer,
  Particles,
  drawDropGlow,
  Transition,
  FX_ALWAYS,
} from './fx.mjs';
import {Lighting, Weather, GLOWING_GROUND} from './lighting.mjs';
import {tileAt, edgeAt, npcNear} from './world-map.mjs';
import {
  TileColors,
  buildOverview,
  drawMinimap,
  drawWorldMap,
  drawCompass,
  routeTarget,
  heading,
} from './navigation.mjs';
import {MapMusic} from './music.mjs';
import {
  h,
  goalBar,
  MONEY,
  setMoney,
  renderStats,
  renderTrade,
  renderSell,
  renderBank,
  renderRepair,
  renderInspect,
  renderGuilds,
  bankOptions,
} from './windows.mjs';

const $ = id => document.getElementById(id);
const DIRS = ['up', 'down', 'left', 'right'];
const DELTA = {up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0]};
const SESSION_KEY = 'odyssey.exploration.sessionId';
const PREFS_KEY = 'odyssey.preferences';
let DEV = false; // set from /api/health (server started with ODYSSEY_DEV=1)
// ?perf in the URL records each drawn frame's time and camera (for frame-pacing checks).
const PERF = new URLSearchParams(location.search).has('perf')
  ? (globalThis.odysseyPerf = {frames: [], slow: [], built: 0})
  : null;

const canvas = $('world'),
  ctx = canvas.getContext('2d');
const statsCtx = $('stats').getContext('2d'),
  invCtx = $('inventory').getContext('2d'),
  curCtx = $('cur-object').getContext('2d');

let build = null,
  sheets = null,
  catalog = new Map(),
  characterConfig = null,
  mapIndex = [],
  guildList = [],
  guildRanking = null;
let sessionId = null,
  current = null,
  connection = null;
let ready = false,
  busy = false,
  startupRunning = false;
const attackedMonsters = new Set(); // monsters you have attacked (their HP bar shows)
// What each HUD panel last drew (see refresh()).
const shown = {};
let nextMoveAt = 0,
  selectedSlot = 0,
  selectedSpell = null,
  openWindow = null,
  sidePanel = 'inventory';
let creatorChoice = {classId: null, gender: null};
const animations = new Map(),
  seenMonsterAttacks = new Set(),
  floatTexts = new FloatTexts(),
  visualEffects = new VisualEffects();
const tells = new TellHistory(),
  publicChat = new MapChatHistory();
// Keys the player can change (Options): movement besides the arrows, and single-key actions.
// Hotbar slots 1-10 are keys 1-9 and 0 unless changed.
const SLOTS = Array.from({length: 10}, (_, i) => i + 1);
const KEY_DEFAULTS = Object.freeze({
  up: 'w',
  down: 's',
  left: 'a',
  right: 'd',
  attack: 'control',
  pickup: 'enter',
  chat: ' ',
  command: '/',
  reply: 'r',
  tell: "'",
  broadcast: ';',
  map: 'm',
  minimap: 'n',
  ...Object.fromEntries(SLOTS.map(n => [`slot${n}`, String(n % 10)])),
});
const KEY_LABELS = {
  up: 'Move up',
  down: 'Move down',
  left: 'Move left',
  right: 'Move right',
  attack: 'Attack (hold)',
  pickup: 'Pick up',
  chat: 'Talk (open the chat)',
  command: 'Chat command (types /)',
  reply: 'Reply to last tell',
  tell: 'Tell',
  broadcast: 'Broadcast',
  map: 'World map',
  minimap: 'Minimap zoom',
  ...Object.fromEntries(SLOTS.map(n => [`slot${n}`, `Hotbar ${n}`])),
};
const prefs = loadPrefs();
let rangedAt = -1e9;
const barAnim = new BarAnim(),
  life = new AmbientLife(),
  stepMarks = new StepMarks(),
  edgeSweep = new EdgeSweep(),
  indoorFade = new SkyFade();
let levelUpAt = -1e9;
const leaves = new FallingLeaves(),
  splashes = new RainSplashes();
// A slain monster's dissolve throws a few sparks (fx.mjs CombatFx.onDeath).
queueMicrotask(() => {
  combatFx.onDeath = (x, y) => {
    if (prefs.fx.particles)
      particles.emit(x, y, {color: '255,225,160', count: 14, spread: 18, rise: 0.03, life: 700});
  };
});
let minimapAt = 0,
  minimapKey = '',
  deviceScale = 1,
  hoverAt = null,
  hoverTile = null,
  seeThrough = 0,
  wet = 0,
  wetAt = 0,
  hazeCanvas = null,
  seeCanvas = null;
const skyFade = new SkyFade(),
  lighting = new Lighting(),
  weather = new Weather(),
  ambient = new AmbientWeather(),
  combatFx = new CombatFx(),
  particles = new Particles(),
  transition = new Transition(); // ?weather=rain|snow|fog|sand shows that weather (for checking how it looks).
const FORCED_WEATHER = (w => (['rain', 'storm', 'snow', 'fog', 'sand'].includes(w) ? w : null))(
  new URLSearchParams(location.search).get('weather'),
);
const music = new MapMusic();
// ShowMap -> PlayMidi(Map.MIDI): music changes only when the number changes; 0 stops.
// World merge: the music is the zone's (docs/world-merge.md).
// The title (login) screen plays mus16; in the game, the zone's music.
const TITLE_MUSIC = 16;
function updateMusic() {
  const volume = prefs.musicVolume / 100;
  music.setVolume(volume);
  const n =
    volume > 0 ? (current ? (current.zone?.music ?? 0) : $('login-screen').hidden ? 0 : TITLE_MUSIC) : 0;
  if (n) music.play(n);
  else music.stop();
}
let lastZoneKey = null;
// The first key or click also unlocks sound effects (browsers need a gesture first).
const unlockAudio = () => {
  updateMusic();
  const c = audio();
  if (c?.state === 'suspended') c.resume().catch(() => {});
};
addEventListener('pointerdown', unlockAudio, {passive: true});
addEventListener('keydown', unlockAudio, {passive: true});
const movement = bindMovementInput(
  document,
  window,
  (direction, options) => {
    walk = null;
    move(direction, options);
  },
  () => ({
    [prefs.keys.up]: 'up',
    [prefs.keys.down]: 'down',
    [prefs.keys.left]: 'left',
    [prefs.keys.right]: 'right',
  }),
);

/* ------------------------------------------------------------------ utils */
function storage(fn, fallback = null) {
  try {
    return fn();
  } catch {
    return fallback;
  }
}
// Graphics settings saved before fxVersion() are replaced by the defaults (everything on) once;
// after that a saved choice is kept, and options added later start on.
// (Functions, not constants: loadPrefs runs before this line is reached.)
function fxFrom(saved) {
  const fx =
    (saved?.fxVersion ?? 0) >= fxVersion() ? {...FX_DEFAULTS, ...(saved?.fx ?? {})} : {...FX_DEFAULTS};
  for (const k of FX_ALWAYS) fx[k] = true;
  return fx;
}
function fxVersion() {
  return 2;
}
function loadPrefs() {
  const saved = storage(() => JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'), {}) ?? {};
  const p = {
    fx: {...FX_DEFAULTS, ...(saved?.fx ?? {})},
    footsteps: true,
    broadcasts: true,
    names: true,
    lighting: true,
    damageNumbers: true,
    chatTimes: true,
    chat24h: false,
    chatSeconds: false,
    minimapZoom: 1,
    zoom: 0,
    hotkeys: {},
    ...saved,
    fx: fxFrom(saved),
  };
  p.fxVersion = fxVersion();
  delete p.macros; // macros were removed
  // Hotbar bindings were F1-F10 before; they are slots 1-10 now.
  p.hotkeys = Object.fromEntries(
    Object.entries(p.hotkeys ?? {})
      .map(([k, v]) => [/^F(\d+)$/.exec(k)?.[1] ?? k, v])
      .filter(([k]) => /^([1-9]|10)$/.test(k)),
  );
  p.keys = {
    ...KEY_DEFAULTS,
    ...Object.fromEntries(
      Object.entries(saved.keys ?? {}).filter(
        ([a, k]) =>
          Object.hasOwn(KEY_DEFAULTS, a) && typeof k === 'string' && k.length >= 1 && k.length <= 12,
      ),
    ),
  };
  // Keys version 2: pick up moved from G to Enter, and Space / '/' open the chat. A saved pick-up
  // key still on the old default moves too; one the player chose stays.
  if ((saved.keysVersion ?? 0) < 3 && p.keys.pickup === 'g') p.keys.pickup = 'enter';
  p.keysVersion = 3;
  // Volumes are 0–100; the old on/off checkboxes become 0 (off) or the usual level.
  const level = (v, fallback) => (Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : fallback);
  // Defaults: sound 70%, music 50%. Players still on an earlier default (sound 100 or 80,
  // music 60) move to the new ones once (volVersion 2); a level someone chose is kept.
  p.soundVolume = level(saved.soundVolume, saved.sound === false ? 0 : 70);
  p.musicVolume = level(saved.musicVolume, saved.music === false ? 0 : 50);
  if ((saved.volVersion ?? 0) < 2) {
    if ([100, 80].includes(p.soundVolume)) p.soundVolume = 70;
    if (p.musicVolume === 60) p.musicVolume = 50;
  }
  p.volVersion = 2;
  delete p.sound;
  delete p.music;
  return p;
}
function savePrefs() {
  storage(() => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)));
  queueSync();
}
// Settings kept with the character on the server (/api/prefs): options and keys, the explored
// map and the getting-started list. Loaded once the character's name is known (newer than this
// browser's copy wins), sent back 3 s after a change.
let syncState = {name: null, loaded: false, timer: null};
const SYNC_AT = 'odyssey.synced';
function syncBlob() {
  const name = current?.identity?.name ?? '';
  const read = k => storage(() => JSON.parse(localStorage.getItem(k) || 'null'), null);
  return {prefs, explored: read(`odyssey.explored.${name}`), start: read(`odyssey.start.${name}`)};
}
function queueSync() {
  if (!syncState.loaded || !sessionId) return;
  clearTimeout(syncState.timer);
  // Too big with the explored map (a well-travelled character): the settings go without it.
  syncState.timer = setTimeout(() => {
    let blob = syncBlob(),
      data = JSON.stringify(blob);
    if (data.length > 200000) {
      blob = {...blob, explored: null};
      data = JSON.stringify(blob);
    }
    if (data.length > 200000) return;
    // Unchanged since the last sent or loaded: nothing to send (every sign-in sent them back).
    if (data === syncState.lastSent) return;
    api('/api/prefs', {sessionId, data})
      .then(() => {
        syncState.lastSent = data;
      })
      .then(() =>
        storage(() => localStorage.setItem(`${SYNC_AT}.${current?.identity?.name}`, String(Date.now()))),
      )
      .catch(() => {});
  }, 3000);
}
async function syncLoad() {
  const name = current?.identity?.name;
  if (!name || syncState.name === name) return;
  syncState = {name, loaded: false, timer: null};
  try {
    const r = await api('/api/prefs');
    const local = Number(storage(() => localStorage.getItem(`${SYNC_AT}.${name}`)) ?? 0) || 0;
    if (typeof r?.data === 'string') syncState.lastSent = r.data; // what the server holds: no need to send it back
    if (r?.data && r.at > local) {
      const b = JSON.parse(r.data);
      if (b.prefs && typeof b.prefs === 'object') {
        Object.assign(prefs, b.prefs);
        prefs.fx = fxFrom(b.prefs);
        prefs.fxVersion = fxVersion();
        // keys: the new actions start at their defaults; an old default pick-up key moves to Enter
        prefs.keys = {...KEY_DEFAULTS, ...(b.prefs.keys ?? {})};
        if ((b.prefs.keysVersion ?? 0) < 3 && prefs.keys.pickup === 'g') prefs.keys.pickup = 'enter';
        prefs.keysVersion = 3;
        if ((b.prefs.volVersion ?? 0) < 2) {
          if ([100, 80].includes(prefs.soundVolume)) prefs.soundVolume = 70;
          if (prefs.musicVolume === 60) prefs.musicVolume = 50;
        }
        prefs.volVersion = 2;
        frameCache.clear();
        tileCache.images.clear();
        storage(() => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)));
      }
      if (b.explored)
        storage(() => localStorage.setItem(`odyssey.explored.${name}`, JSON.stringify(b.explored)));
      if (b.start) storage(() => localStorage.setItem(`odyssey.start.${name}`, JSON.stringify(b.start)));
      storage(() => localStorage.setItem(`${SYNC_AT}.${name}`, String(r.at)));
      explored = {key: null, maps: new Map(), dirty: false, savedAt: 0};
      renderOptions?.();
      renderLegend?.();
      $('chat-log').classList.toggle('times', !!prefs.chatTimes);
      retimeChat?.();
      setMinimapZoom?.(prefs.minimapZoom ?? 1);
      try {
        syncState.lastSent = JSON.stringify(syncBlob());
      } catch {}
    }
  } catch {}
  syncState.loaded = true;
  queueSync();
  maybeWelcome();
  showNews();
}
const saveSession = id => storage(() => localStorage.setItem(SESSION_KEY, id));
const readSession = () => storage(() => localStorage.getItem(SESSION_KEY));
const clearSession = () => storage(() => localStorage.removeItem(SESSION_KEY));

// GETs revalidate (a reply that is unchanged comes back as 304, using the browser's copy); the
// server marks private and changing replies no-store.
async function api(path, body, {cache = 'no-cache'} = {}) {
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 15000);
  try {
    // GETs name the session in a header (kept out of addresses and so out of server logs).
    const session = body === undefined && sessionId ? {'X-Session-Id': sessionId} : {};
    const response = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers:
        body === undefined
          ? {Accept: 'application/json', ...session}
          : {Accept: 'application/json', 'Content-Type': 'application/json'},
      body: body === undefined ? undefined : JSON.stringify(body),
      cache,
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(data?.error || data?.message || `Server returned HTTP ${response.status}.`);
      error.status = response.status;
      throw error;
    }
    if (!data || typeof data !== 'object') throw new Error('The server returned an invalid response.');
    return data;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('The server took too long to respond.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
// Decoded off the main thread before the first draw (a large sheet decoded on first use stalls a frame).
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const i = new Image();
    i.decoding = 'async';
    i.onload = () =>
      (i.decode ? i.decode() : Promise.resolve()).then(
        () => resolve(i),
        () => resolve(i),
      );
    i.onerror = () => reject(new Error(`Could not load ${src}`));
    i.src = src;
  });
}
function blackKey(image) {
  const c = document.createElement('canvas');
  c.width = image.naturalWidth;
  c.height = image.naturalHeight;
  const x = c.getContext('2d', {willReadFrequently: true});
  x.drawImage(image, 0, 0);
  const p = x.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < p.data.length; i += 4)
    if (!p.data[i] && !p.data[i + 1] && !p.data[i + 2]) p.data[i + 3] = 0;
  x.putImageData(p, 0, 0);
  return c;
}
async function loadArtwork() {
  const names = ['tiles', 'sprites', 'objects', 'effects', 'hpbar'];
  // Inventory grid and stat bars use the 4x interface art (tools/hd_interface.py).
  const [tiles, sprites, objects, effects, hpbar, inventory, stats] = await Promise.all([
    ...names.map(n => loadImage(`/assets/${n}_rsc.png`)),
    loadImage('/assets/hd/inventory@4x.webp'),
    loadImage('/assets/hd/stats@4x.webp'),
  ]);
  return {
    tiles,
    overlays: blackKey(tiles),
    sprites: blackKey(sprites),
    objects: blackKey(objects),
    effects: blackKey(effects),
    hpbar,
    inventory,
    stats,
  };
}

/* ------------------------------------------------------------------ sound (original WAVs) */
// The original WAVs (modSound.bas PlayWav), each fetched and decoded once and then played
// from memory, so a burst of hits starts at once and makes no new audio element per
// sound. The audio context can start only after the player's first key or click.
// Without Web Audio, or if a sound won't decode, an <audio> element plays it instead.
const sounds = {},
  soundBuffers = new Map();
let audioContext = null;
function audio() {
  if (audioContext !== null) return audioContext || null;
  try {
    const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    audioContext = Context ? new Context() : false;
  } catch {
    audioContext = false;
  }
  // The sounds are fetched when the page is idle (not competing with the art and map at start).
  if (audioContext)
    (globalThis.requestIdleCallback ?? (f => setTimeout(f, 1500)))(() => {
      for (let n = 1; n <= 9; n++) soundBuffer(n);
    });
  return audioContext || null;
}
// The original client's greeting, "Welcome to Odyssey Classic" (sound 7, PlayWav 7 as it
// started): played once a page load on entering the game; a browser that won't play sound
// before the player has clicked or pressed a key gets it on the first one.
let welcomed = false;
function welcomeVoice() {
  if (welcomed) return;
  welcomed = true;
  const ctx = audio();
  if (ctx && ctx.state === 'suspended') {
    const go = () => {
      removeEventListener('pointerdown', go, true);
      removeEventListener('keydown', go, true);
      playSound(7);
    };
    addEventListener('pointerdown', go, true);
    addEventListener('keydown', go, true);
    return;
  }
  playSound(7);
}
function soundBuffer(n) {
  if (!soundBuffers.has(n))
    soundBuffers.set(
      n,
      fetch(`/sounds/sound${n}.wav`)
        .then(r => {
          if (!r.ok) throw new Error(r.status);
          return r.arrayBuffer();
        })
        .then(b => audioContext.decodeAudioData(b))
        .catch(() => null),
    );
  return soundBuffers.get(n);
}
function playElement(n, volume) {
  try {
    const a = (sounds[n] ??= new Audio(`/sounds/sound${n}.wav`)).cloneNode();
    a.volume = volume;
    a.play().catch(() => {});
  } catch {}
}
// at: {dx, dy} in tiles from you: the sound comes from there (left/right, ahead/behind, fainter
// with distance; Web Audio's HRTF panner). Without Web Audio, positioned sounds are not played.
let positional = [];
function playSound(n, at = null) {
  const volume = Math.min(1, prefs.soundVolume / 100);
  if (!(volume > 0)) return;
  const context = audio();
  if (!context) {
    if (!at) playElement(n, volume);
    return;
  }
  if (context.state === 'suspended') context.resume().catch(() => {});
  soundBuffer(n).then(buffer => {
    if (!buffer) {
      if (!at) playElement(n, volume);
      return;
    }
    const source = context.createBufferSource(),
      gain = context.createGain();
    source.buffer = buffer;
    gain.gain.value = volume;
    let out = gain;
    // Other players' sounds: plain left/right panning (HRTF, a head model per sound, was heavy with
    // a crowd walking), at most 6 in half a second (more is a blur anyway).
    if (at) {
      const t = performance.now();
      positional = positional.filter(x => t - x < 500);
      if (positional.length >= 6) return;
      positional.push(t);
      try {
        const p = context.createPanner();
        p.panningModel = 'equalpower';
        p.distanceModel = 'linear';
        p.refDistance = 1;
        p.maxDistance = 14;
        p.rolloffFactor = 1;
        // The screen is the ground seen from above: right is +x, up the screen is ahead (-z).
        if (p.positionX) {
          p.positionX.value = at.dx;
          p.positionY.value = 0;
          p.positionZ.value = at.dy;
        } else p.setPosition(at.dx, 0, at.dy);
        gain.connect(p);
        out = p;
      } catch {}
    }
    source.connect(gain);
    out.connect(context.destination);
    source.start();
  });
}
// Footsteps (DirectXClient modOdyssey.bas: sound 4 once a tile while walking): yours from the
// middle, other players' from where they are (a web-port addition).
const stepAt = new Map();
// Where a step lands: a ripple on water underfoot (the shimmer's mask), dust on sand and dirt paths.
const SANDY = t => [30, 75, 1395, 1396, 1397, 1401, 1402, 1404].includes(t.ground);
function stepMark(x, y) {
  if (!prefs.fx?.steps || !current) return;
  const t = tileAt(current.map, x, y);
  if (!t) return;
  // The step is marked where it pushed off: the tile left, at the feet (figures stand 16 px up).
  const now = performance.now(),
    px = x * 32 + 16,
    py = y * 32 + 14;
  if (water.wetAt(t, 16, 14)) {
    stepMarks.add('ripple', px, py, now);
    return;
  }
  // Sand anywhere on it; a path piece only where its middle is path (not grass beside a corner).
  if (dustTile(t) && (SANDY(t) || groundKind(water.feetColour(t)) === 'dust'))
    stepMarks.add('dust', px, py, now);
}
function footsteps(state, players, mapId) {
  if (!prefs.footsteps) return;
  // moved: the tile just left (a step to a neighbour on the same map), or null.
  const moved = (id, x, y, m) => {
    const last = stepAt.get(id);
    stepAt.set(id, {x, y, m});
    return last && last.m === m && Math.max(Math.abs(last.x - x), Math.abs(last.y - y)) === 1 ? last : null;
  };
  {
    const from = moved('self', state.x, state.y, mapId);
    if (from && state.hp > 0) {
      playSound(4);
      stepMark(from.x, from.y);
    }
  }
  for (const p of players ?? []) {
    if (p.dead || p.status === 25) continue;
    const dx = p.x - state.x,
      dy = p.y - state.y;
    const from = moved(p.id, p.x, p.y, mapId);
    if (from && Math.hypot(dx, dy) < 14) {
      playSound(4, {dx, dy});
      stepMark(from.x, from.y);
    }
  }
}

/* ------------------------------------------------------------------ scaling */
// Canvases get a backing store at the real on-screen resolution so text stays
// sharp; pixel art is still drawn with smoothing off, as before.
let pixelScale = 1;
// [canvas, drawing width, drawing height, width on screen (CSS px)]: each canvas's backing
// store matches its on-screen size, and prepare() scales its drawing to fill it.
const SHARP = [
  ['world', 384, 384, 600],
  ['stats', 175, 45, 350],
  ['inventory', 181, 145, 246],
  ['cur-object', 32, 32, 32],
  ['minimap', 240, 240, 240],
  ['worldmap-canvas', 830, 556, 830],
];
function sharpen(scale) {
  const k = Math.max(1, Math.min(6, scale * (devicePixelRatio || 1)));
  if (Math.abs(k - pixelScale) < 0.01 && $('world').width === Math.round(600 * k)) return;
  pixelScale = k;
  for (const [id, w, h, css] of SHARP) {
    const c = $(id);
    c.width = Math.round(css * k);
    c.height = Math.round(((css * h) / w) * k);
  }
  // Resizing clears the canvases: redraw every panel.
  for (const k of Object.keys(shown)) delete shown[k];
  if (current) refresh();
}
function prepare(context, w, h) {
  const s = context.canvas.width / w;
  context.setTransform(s, 0, 0, s, 0, 0);
  context.imageSmoothingEnabled = false;
  context.clearRect(0, 0, w, h);
}
function fit() {
  const stage = $('stage'),
    frame = $('frame'),
    w = frame.clientWidth || innerWidth,
    hgt = frame.clientHeight || innerHeight;
  let scale = Math.min(w / 1280, hgt / 720);
  if (scale >= 1) scale = Math.max(1, Math.floor(scale * 4) / 4); // crisp quarter steps when there is room
  // Portrait phones: pin to the top so the touch pad has room underneath.
  const top = matchMedia('(pointer: coarse)').matches && hgt - 720 * scale > 220;
  stage.style.top = top ? '0' : '50%';
  stage.style.transformOrigin = top ? 'top center' : 'center center';
  stage.style.transform = `translate(-50%,${top ? '0' : '-50%'}) scale(${scale})`;
  sharpen(scale);
}
addEventListener('resize', fit);
fit();

/* ------------------------------------------------------------------ chat log */
const MAX_LINES = 300;
// A chat line. kind: public (say, yell, emote, broadcast), guild, party, tell or system (the
// tabs filter by it); name: the player who spoke (click to send them a tell, right-click to
// inspect them if they are near). Party lines come as notices ("Name -> Party: text").
// A chat line's time, as the options say: 12- or 24-hour, with or without seconds.
function chatTime(ms) {
  return new Date(ms).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    ...(prefs.chatSeconds ? {second: '2-digit'} : {}),
    hour12: !prefs.chat24h,
  });
}
function retimeChat() {
  for (const t of document.querySelectorAll('#chat-log .chat-time'))
    t.textContent = chatTime(Number(t.dataset.t));
}
function chat(text, color = 14, {kind = 'system', name = null} = {}) {
  const log = $('chat-log'),
    atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 30;
  const party = kind === 'system' && /^(.+?) -> Party: /.exec(text);
  if (party) {
    kind = 'party';
    name = party[1];
  }
  const time = Date.now();
  let parts = [text];
  const at = name ? text.indexOf(name) : -1;
  if (at >= 0)
    parts = [
      text.slice(0, at),
      h(
        'span',
        {
          class: 'chat-name',
          title: `Click: send ${name} a tell · right-click: inspect`,
          onclick: () => {
            const i = $('chat-input');
            i.value = `/t ${name} `;
            i.focus();
          },
          oncontextmenu: e => {
            e.preventDefault();
            const p = current?.players?.find(p => p.name?.toUpperCase() === name.toUpperCase());
            if (p) inspectPlayer(p.id);
            else announce(`${name} is not nearby.`);
          },
        },
        name,
      ),
      text.slice(at + name.length),
    ];
  log.append(
    h(
      'li',
      {class: `c${color}`, dataset: {kind}},
      h('time', {class: 'chat-time', dataset: {t: String(time)}}, chatTime(time)),
      ...parts,
    ),
  );
  while (log.children.length > MAX_LINES) log.firstChild.remove();
  if (atBottom) log.scrollTop = log.scrollHeight;
}
// frmMain.frm /ignore: chat and tells from ignored players are not shown.
const ignoring = name =>
  !!name && (prefs.ignored ?? []).some(n => n.toUpperCase() === String(name).toUpperCase());
function receiveChat(data) {
  for (const m of publicChat.receive(data.mapChat, data.sessionId)) {
    if (m.channel === 'broadcast' && m.direction === 'incoming' && !prefs.broadcasts) continue;
    if (m.direction === 'incoming' && ignoring(m.sender?.name)) continue;
    chat(formatMapChat(m), CHANNEL_COLORS[m.channel], {
      kind: m.channel === 'guild' ? 'guild' : 'public',
      name: m.sender?.name ?? null,
    });
  }
  const before = tells.items.length;
  tells.receive(data.tells, data.sessionId);
  for (const m of tells.items.slice(before)) {
    if (m.direction === 'incoming' && ignoring(m.sender?.name)) continue;
    chat(formatTell(m), 10, {
      kind: 'tell',
      name: m.direction === 'incoming' ? m.sender?.name : (m.recipient?.name ?? m.target ?? null),
    });
  }
}

/* ------------------------------------------------------------------ status line */
let lastAnnounce = {text: '', at: 0};
function announce(text, error = false) {
  if (!text) return;
  const now = performance.now();
  if (text === lastAnnounce.text && now - lastAnnounce.at < 600) return;
  lastAnnounce = {text, at: now};
  chat(text, error ? 12 : 14);
}
function setConnection(text) {
  $('connection-banner').hidden = !text;
  $('connection-text').textContent = text || '';
}

/* ------------------------------------------------------------------ connection */
function createConnection() {
  return new WorldConnection({
    // Versioned map URLs are kept by the browser: a reload doesn't fetch the map again.
    loadMap: ref =>
      api(`/api/map?id=${ref.id}&version=${encodeURIComponent(ref.version)}`, undefined, {cache: 'default'}),
    recover: () => api('/api/state'),
    ticket: id => api('/api/stream-ticket', {sessionId: id}).then(r => r.ticket),
    accept: data => {
      accept(data); // Command results are announced by run(); only unsolicited server events here.
      if (data.message && ['death', 'resurrect', 'damaged', 'message', 'levelup'].includes(data.event))
        announce(data.message, data.event === 'death');
    },
    status: (state, message) => {
      ready = state === 'connected';
      if (state === 'logged-out') {
        endSession(message || 'Your session has ended. Please log in again.');
        return;
      }
      setConnection(
        ready ? '' : state === 'error' ? message || 'World update failed.' : 'Reconnecting to the server…',
      );
      refresh();
    },
  });
}

function accept(data) {
  // Predicted steps the server has not applied yet keep the position of the latest (see
  // move()); a step is applied once an update reaches its receipt's revision.
  if (pendingMoves.length) {
    pendingMoves = pendingMoves.filter(
      m => data.state?.mapId === m.mapId && !(m.revision !== null && data.revision >= m.revision),
    );
    const last = pendingMoves.at(-1);
    if (last) data = {...data, state: {...data.state, x: last.x, y: last.y, direction: last.direction}};
  }
  const {state} = data;
  if (!Number.isInteger(state?.x) || !Number.isInteger(state?.y) || !DIRS[state.direction])
    throw new Error('Invalid position from server.');
  const now = performance.now(),
    previous = current,
    previousMap = previous?.state.mapId;
  if (previous?.sessionId !== data.sessionId) {
    floatTexts.items = [];
    floatTexts.mapId = null;
  }
  floatTexts.accept(data.floatTexts, state.mapId, now);
  visualEffects.accept(data.visualEffects, state.mapId, now);
  // Script messages (PlayerMessage etc.) arrive once, in their original QBColor.
  for (const n of data.notices ?? []) {
    if (typeof n?.text === 'string') chat(n.text, Number.isInteger(n.color) ? n.color % 16 : 14);
    if (Number.isInteger(n?.sound)) playSound(n.sound);
  }
  if (
    previousMap !== state.mapId ||
    previous?.sessionId !== data.sessionId ||
    previous?.worldEpoch !== data.worldEpoch
  ) {
    animations.clear();
    seenMonsterAttacks.clear();
  }
  const actors = [
    ['player', previous?.state, state],
    ...(data.combat?.monsters ?? []).map(m => [
      m.instanceId,
      previous?.combat?.monsters.find(o => o.instanceId === m.instanceId),
      {...m, mapId: state.mapId},
    ]),
    ...(data.players ?? []).map(p => [`player:${p.id}`, previous?.players?.find(o => o.id === p.id), p]),
  ];
  for (const [id, before, next] of actors) {
    const old = animations.get(id) ?? {walkFrame: 0};
    if (before && (before.x !== next.x || before.y !== next.y)) {
      // Your own step speed comes with the result; another player's or a monster's is
      // inferred: a step that arrives before a walk (416 ms) could finish is a run (or a
      // fast monster), animated at 4 px so it keeps up instead of jumping.
      const quick = old.lastStepAt !== undefined && now - old.lastStepAt < 330;
      const step =
        id === 'player'
          ? [4, 16].includes(data.moveStep)
            ? data.moveStep
            : 2
          : old.lastStepAt !== undefined && now - old.lastStepAt < 120
            ? 16
            : quick
              ? 4
              : 2;
      animations.set(id, {
        ...old,
        lastStepAt: now,
        motion: createMotion({...before, mapId: previousMap}, next, chained(old.motion, now), {
          walkFrame: old.walkFrame,
          step,
        }),
      });
    } else if (!animations.has(id)) animations.set(id, old);
  }
  if (data.ok && data.actorEvent === 'player-hit-monster') {
    animations.set('player', {...animations.get('player'), attack: createAttack('player-hit-monster', now)});
    playSound(data.damage === 0 ? 3 : 2);
  }
  // Your spells and arrows hurt monsters through scripts and projectiles (no melee event): for a
  // few seconds after you cast or shoot, a monster losing health plays the hit sound (once per
  // update), as a melee blow does.
  if (data.ok && (data.event === 'cast' || data.event === 'shoot')) rangedAt = now;
  if (
    now - rangedAt < 3000 &&
    data.actorEvent !== 'player-hit-monster' &&
    previous?.combat?.monsters &&
    data.combat?.monsters
  ) {
    const before = new Map(previous.combat.monsters.map(m => [m.instanceId, m.hp]));
    if (data.combat.monsters.some(m => before.has(m.instanceId) && m.hp < before.get(m.instanceId)))
      playSound(2);
  }
  // A successful skill swings like an attack, silently (modSkills.bas packet 42).
  if (data.ok && data.actorEvent === 'player-skill')
    animations.set('player', {...animations.get('player'), attack: createAttack('player-hit-monster', now)});
  if (
    data.projectileEffect?.id !== previous?.projectileEffect?.id &&
    data.projectileEffect?.phase === 'travel'
  )
    animations.set('player', {...animations.get('player'), attack: createAttack('player-projectile', now)});
  for (const e of data.actorActions ?? [])
    if (e.id !== data.self && ['melee', 'cast', 'skill'].includes(e.kind)) {
      const k = `player:${e.id}`;
      animations.set(k, {
        ...animations.get(k),
        attack: createAttack(e.kind === 'cast' ? 'player-projectile' : 'player-hit-monster', now),
      });
    }
  sessionTrack(previous, data);
  for (const e of data.monsterAttacks ?? []) {
    const actor = data.combat?.monsters.find(m => m.instanceId === e.instanceId);
    // The combat log: a monster's blow at you.
    if (e.target?.kind === 'player' && e.target.player === data.self && actor)
      combatLine(
        e.outcome === 'miss'
          ? `The ${actor.name} misses you.`
          : `The ${actor.name} hits you${e.damage > 0 ? ` for ${e.damage}` : ''}.`,
      );
    const pose = monsterAttackPose(e, actor ? {...actor, mapId: state.mapId} : null, now, seenMonsterAttacks);
    if (pose) {
      animations.set(actor.instanceId, {...animations.get(actor.instanceId), attack: pose});
      playSound(e.outcome === 'miss' ? 3 : 2);
    }
  }
  if (previous && previous.state.hp > 0 && state.hp <= 0) playSound(8);
  // modProcess.bas packet 51 (you killed the monster) plays sound 9 with the new experience.
  if (
    previous?.character &&
    data.character &&
    (data.character.experience > previous.character.experience ||
      data.character.level > previous.character.level)
  )
    playSound(9);
  if (
    (previous?.inventory?.level && data.inventory?.level > previous.inventory.level) ||
    (previous?.character && data.character && data.character.level > previous.character.level)
  ) {
    levelUpAt = performance.now();
    for (let i = 0; i < 24; i++)
      particles.emit(state.x * 32 + 16, state.y * 32, {
        color: '255,215,90',
        spread: 30,
        rise: 0.05,
        life: 1100,
      });
  }
  if (previous?.character && data.character && data.character.level > previous.character.level)
    chat(`Level Up!  You are now Level ${data.character.level}!`, 12); // modProcess.bas packet 59
  // modOdyssey.bas Transition: walking off a map's edge plays 1, a warp plays 6. On the
  // stitched world maps a warp tile can land on the same map, so the move's own result
  // decides ('warp' or 'exit'); other map changes (script and staff warps) play 6.
  if (previous && data.event === 'warp') playSound(6);
  else if (previousMap !== undefined && previousMap !== state.mapId) {
    playSound(data.event === 'exit' ? 1 : 6);
    // Walking off a map's edge: a sweep from that side instead of the fade (fx.mjs EdgeSweep).
    if (data.event === 'exit') {
      edgeSweep.begin(state.direction ?? 0, performance.now());
      transition.key = state.mapId;
      transition.pos = {x: state.x, y: state.y};
    }
  }
  receiveChat(data);
  sessionId = data.sessionId;
  saveSession(sessionId);
  current = data;
  if (previousMap !== state.mapId) {
    if (previousMap !== undefined) closeWindow();
    attackedMonsters.clear(); // HP bars are per monster instance on this map
  }
  // The location name, its friendly/PK colour and the music follow the zone underfoot.
  const zone = data.zone ?? {name: data.map.name, flags: 0, music: 0},
    zoneKey = `${state.mapId}:${zone.name}:${zone.flags}:${zone.music}`;
  if (zoneKey !== lastZoneKey) {
    lastZoneKey = zoneKey;
    $('location').textContent = `[${zone.name || data.map.name || 'Unnamed'}]`;
    $('location').className = `location${zone.flags & 1 ? ' safe' : zone.flags & 64 ? ' pk' : ''}`;
    updateMusic();
  }
  scheduleRefresh();
}
// Several updates in one frame (a crowd: dozens a second) share one refresh of the panels,
// made before the next paint (each update refreshed them all and compared their contents).
let refreshQueued = false;
function scheduleRefresh() {
  if (refreshQueued) return;
  refreshQueued = true;
  requestAnimationFrame(() => {
    refreshQueued = false;
    refresh();
  });
}

/* ------------------------------------------------------------------ rendering: viewport */
function drawTile(tile, layer, opened, target = ctx, ox = 0, oy = 0) {
  if (layer === 'bg1' && opened.has(`${current.state.mapId}:${tile.x}:${tile.y}`)) return false;
  const v = tile[layer];
  if (!Number.isInteger(v) || v < 1) return false;
  const sx = ((v - 1) % 7) * 32,
    sy = Math.floor((v - 1) / 7) * 32;
  if (sy + 32 > sheets.tiles.naturalHeight) return false;
  // Into a block image (1:1) straight from the sheet; onto the scaled view, from its own frame.
  const sheet = layer === 'ground' ? sheets.tiles : sheets.overlays;
  if (target === ctx) blit(sheetFrame(sheet, sx, sy), tile.x * 32 - ox, tile.y * 32 - oy);
  else target.drawImage(sheet, sx, sy, 32, 32, tile.x * 32 - ox, tile.y * 32 - oy, 32, 32);
  return true;
}
// Tile layers are drawn once per 12x12 block into a cached image: 'below' (ground,
// ground 2, background) under the actors and 'above' (foreground) over them, so a
// frame draws a few block images instead of ~1,000 tiles. A block with animated
// tiles (bg2/fg2) keeps one image per animation frame; opening or closing a door
// redraws only its block; an edited or different map starts afresh.
const BLOCK = 12 * 32,
  tileCache = {map: null, opened: new Set(), images: new Map(), animated: new Map()};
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
// Water in view shimmers where its pixels are water (fx.mjs WaterShimmer), edge tiles too.
const water = new WaterShimmer((c, t) => {
  for (const [v, sheet] of [
    [t.ground, sheets.tiles],
    [t.ground2, sheets.overlays],
    [t.bg1, sheets.overlays],
  ]) {
    if (!(v > 0)) continue;
    const sx = ((v - 1) % 7) * 32,
      sy = Math.floor((v - 1) / 7) * 32;
    if (sy + 32 <= sheet.height) c.drawImage(sheet, sx, sy, 32, 32, 0, 0, 32, 32);
  }
});
// The world clock's weather as this zone shows it (fx.mjs), outdoors only.
function drawAmbient(now, size, cam = null) {
  ambient.cam = cam;
  // A zone's weather override (Flags2 bits 3-6) wins; else the original rain/snow flags keep
  // theirs (lighting.mjs Weather); else the world clock's weather.
  const zone = current.zone ?? {flags: 0, flags2: 0},
    outdoors = !(zone.flags & 2) && !(zone.flags & 4),
    override = overrideOf(zone.flags2) > 0,
    ownWeather = (zone.flags2 & 3) !== 0;
  ambient.draw(
    ctx,
    prefs.fx.weather && outdoors && (override || !ownWeather)
      ? (FORCED_WEATHER ?? zoneWeather(zone.flags2, current.clock?.weather))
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
  if (!hazeCanvas) hazeCanvas = document.createElement('canvas');
  if (hazeCanvas.width !== canvas.width || hazeCanvas.height !== canvas.height) {
    hazeCanvas.width = canvas.width;
    hazeCanvas.height = canvas.height;
  }
  // Only the lava's area is copied (the whole view was copied every frame lava was in sight).
  const bx = Math.max(0, Math.min(...rects.map(r => r[0])) - 4),
    by = Math.max(0, Math.min(...rects.map(r => r[1])) - 4),
    bx2 = Math.min(canvas.width, Math.max(...rects.map(r => r[0] + r[2])) + 4),
    by2 = Math.min(canvas.height, Math.max(...rects.map(r => r[1] + r[3])) + 4);
  if (bx2 <= bx || by2 <= by) return;
  const h = hazeCanvas.getContext('2d');
  h.clearRect(bx, by, bx2 - bx, by2 - by);
  h.drawImage(canvas, bx, by, bx2 - bx, by2 - by, bx, by, bx2 - bx, by2 - by);
  drawHeatHaze(ctx, hazeCanvas, rects, now, Math.abs(t.a), t.f);
}
// Rain on the ground: the ground darkens while wet (drying for a minute after), and drops splash.
function groundWeather(map, cam, now, zoom) {
  const zone = current.zone ?? {flags: 0},
    outdoors = !(zone.flags & 2) && !(zone.flags & 4),
    dt = Math.min(100, now - (wetAt || now));
  wetAt = now;
  const rain = prefs.fx.weather && outdoors ? ambient.rainLevel() : 0;
  wet = Math.max(rain * 0.9, wet - dt / 60000);
  if (!outdoors || !prefs.fx.weather) return;
  ctx.save();
  ctx.translate(cam.x, cam.y);
  const w = 384 / zoom;
  drawWetSheen(ctx, wet, w, w);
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
  for (const p of current.players ?? []) if (p.status !== 25 && !p.dead) figures.push([p, `player:${p.id}`]);
  for (const m of current.combat?.monsters ?? []) figures.push([m, m.instanceId]);
  for (const [actor, id] of figures) {
    if (Math.abs(actor.x - current.state.x) > 8 || Math.abs(actor.y - current.state.y) > 8) continue;
    const f = sampleActor(actor, now, animations.get(id) ?? {walkFrame: 0});
    if (!f) continue;
    const a = f.source,
      b = f.destination;
    if (a.y + 32 > sheets.sprites.height) continue;
    const feet = b.y + 32,
      tx = Math.floor((b.x + 16) / 32),
      ty = Math.floor(feet / 32),
      here = tileAt(map, tx, ty),
      below = tileAt(map, tx, ty + 1);
    const mh = here && isWaterTile(here) ? water.mask(here) : null,
      mb = below && isWaterTile(below) ? water.mask(below) : null;
    if (mh || mb)
      drawReflection(ctx, sheetFrame(sheets.sprites, a.x, a.y), b.x, feet, mh || null, mb || null, now);
  }
}
// Under the mouse: a soft frame on things to use (ground items, doors, levers and other click
// tiles, NPCs); figures get an outline in drawActor.
function hoverTiles(map, now) {
  const {x, y} = hoverTile,
    t = tileAt(map, x, y);
  if (!t) return;
  const item = (current.groundItems ?? []).some(i => i.x === x && i.y === y),
    npc = (current.npcs ?? []).some(n => n.x === x && n.y === y);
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
  if (sy + 32 <= sheets.overlays.naturalHeight) {
    if (!fgScratch) {
      fgScratch = document.createElement('canvas');
      fgScratch.width = fgScratch.height = 32;
    }
    const x = fgScratch.getContext('2d', {willReadFrequently: true});
    x.clearRect(0, 0, 32, 32);
    x.drawImage(sheets.overlays, sx, sy, 32, 32, 0, 0, 32, 32);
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
  if (!seeCanvas) seeCanvas = document.createElement('canvas');
  if (seeCanvas.width < W || seeCanvas.height < H) {
    seeCanvas.width = W;
    seeCanvas.height = H;
  }
  const o = seeCanvas.getContext('2d');
  o.setTransform(1, 0, 0, 1, 0, 0);
  o.globalCompositeOperation = 'source-over';
  o.clearRect(0, 0, seeCanvas.width, seeCanvas.height);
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
  ctx.drawImage(seeCanvas, 0, 0, W, H, dx0, dy0, W, H);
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
  if (map !== current?.map) return;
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
function drawRoute(now) {
  const path = questRoute?.path;
  if (!path?.length || !current) return;
  const here = current.state.mapId,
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
  let px = current.state.x * 32 + 16,
    py = current.state.y * 32 + 16;
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(px, py);
  for (const [, x, y] of steps) ctx.lineTo(x * 32 + 16, y * 32 + 16);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(77,163,255,0.9)';
  ctx.lineWidth = 3;
  ctx.setLineDash([2, 6]);
  ctx.lineDashOffset = -phase;
  ctx.beginPath();
  ctx.moveTo(px, py);
  for (const [, x, y] of steps) ctx.lineTo(x * 32 + 16, y * 32 + 16);
  ctx.stroke();
  ctx.setLineDash([]);
  // Places on this map where something is to be done: a yellow ring.
  for (const n of questRoute.notes ?? []) {
    const [m, x, y] = n.at ?? [];
    if (m !== here || ['warp', 'edge'].includes(n.kind)) continue;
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
    ctx.fillStyle = 'rgba(77,163,255,0.95)';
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
        const sp = catalog.get(d.object)?.sprite;
        if (sp > 0 && sp * 32 <= sheets.objects.height)
          blit(sheetFrame(sheets.objects, 0, (sp - 1) * 32), tx * 32, ty * 32);
      } else if (d.sprite >= 1 && d.sprite * 32 <= sheets.sprites.height) {
        if (prefs.fx.shadows) drawShadow(ctx, tx * 32, ty * 32 - d.lift);
      }
      if (d.kind !== 'object' && d.sprite >= 1 && d.sprite * 32 <= sheets.sprites.height)
        blit(
          sheetFrame(sheets.sprites, (d.direction * 3 + d.frame) * 32, (d.sprite - 1) * 32),
          tx * 32,
          ty * 32 - d.lift,
        );
    }
}
// modOdyssey.bas DrawNextFrame: a dead player is drawn as a body, tile 623 of the tile
// sheet (column 0, row 89) on the player's own tile (no 16 px lift), with no name or
// health bar, instead of the character sprite.
function drawBody(tx, ty) {
  blit(sheetFrame(sheets.overlays, 0, 89 * 32), tx * 32, ty * 32);
}
// One 32x32 frame of a sheet as its own small canvas (cached): drawn scaled, a frame cut
// straight from the sheet can show a sliver of its neighbour at its edge (the scaler reads one
// texel past the frame); on its own it has nothing next to it to read.
const frameCache = new Map();
const blit = (frame, x, y) => ctx.drawImage(frame, x, y, 32, 32);
let lastFrame = null; // the frame drawActor drew last (combat effects)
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
    snap = v => Math.round(v * deviceScale) / deviceScale;
  let b = {...frame.destination, x: snap(frame.destination.x), y: snap(frame.destination.y)};
  // A hit makes the figure flinch back from the way it faces (fx.mjs CombatFx.knock).
  if (prefs.fx.combat) {
    const k = combatFx.knock(id, actor.direction ?? 1, now);
    if (k) b = {...b, x: b.x + k[0], y: b.y + k[1]};
  }
  if (a.y + 32 <= sheets.sprites.height) {
    if (prefs.fx.shadows) drawShadow(ctx, b.x, b.y);
    lastFrame = sheetFrame(sheets.sprites, a.x, a.y);
    // Under the mouse: an outline (drawn first, so only its rim shows around the figure).
    if (prefs.fx.hover && hoverTile && id !== 'player' && actor.x === hoverTile.x && actor.y === hoverTile.y)
      drawOutline(ctx, lastFrame, b.x, b.y, typeof id === 'string' ? '#8fd8ff' : '#ff7050', now);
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
  const mine = current.guild?.guild;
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
let view = {x: 0, y: 0}; // camera origin in world pixels, for clicks
function render() {
  if (!current || !sheets) return;
  prepare(ctx, 384, 384);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 384, 384);
  const {state, map} = current,
    opened = new Set([...(current.ordinaryDoors ?? []), ...(current.unlockedDoors ?? [])]),
    now = performance.now(),
    frame = mapAnimationFrame(now);
  const self = {
    ...state,
    sprite:
      current.spriteOverride ||
      current.guild?.guild?.sprite ||
      playerSprite(current.character, current.appearance),
  };
  const pose = sampleActor(self, now, animations.get('player') ?? {walkFrame: 0});
  // Zoom (mouse wheel or +/-): fewer tiles, drawn larger; the camera works in the zoomed view.
  const zoom = ZOOMS[prefs.zoom] ?? 1,
    size = 384 / zoom;
  const cam = viewCamera(map.width, map.height, pose?.x ?? state.x * 32, pose?.y ?? state.y * 32, size);
  deviceScale = (canvas.width / 384) * zoom;
  cam.x = Math.round(cam.x * deviceScale) / deviceScale;
  cam.y = Math.round(cam.y * deviceScale) / deviceScale;
  cam.zoom = zoom;
  view = cam;
  // The tile under the mouse, from where it rests on the view (it changes as the view scrolls).
  hoverTile = hoverAt
    ? {x: Math.floor((hoverAt.fx * size + cam.x) / 32), y: Math.floor((hoverAt.fy * size + cam.y) / 32)}
    : null;
  if (PERF && PERF.frames.length < 5000) PERF.frames.push([now, cam.x, cam.y, state.x, state.y]);
  transition.note(map.id, state.x, state.y, now);
  footsteps(state, current.players, map.id);
  combatFx.update(current.combat?.monsters, state, map.id, now);
  if (prefs.fx.combat) {
    combatFx.notePlayer('player', state.hp, state.maxHp, now);
    for (const p of current.players ?? [])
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
  if (prefs.fx.hover && hoverTile) hoverTiles(map, now);
  if (prefs.fx.particles)
    for (const item of current.groundItems ?? []) {
      const o = catalog.get(item.objectId),
        r = rarity(item, o);
      if (r && r !== 'common') drawDropGlow(ctx, item.x * 32, item.y * 32, RARITY[r], now);
    }
  for (const item of current.groundItems ?? []) {
    const sp = catalog.get(item.objectId)?.sprite;
    if (sp > 0 && sp * 32 <= sheets.objects.height)
      blit(sheetFrame(sheets.objects, 0, (sp - 1) * 32), item.x * 32, item.y * 32);
  }
  drawDisplays(map, cam);
  drawRoute(now);
  for (const m of current.combat?.monsters ?? []) {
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
      (attackedMonsters.has(m.instanceId) || (current.access ?? 0) > 0)
    ) {
      const x = b.x + 3,
        y = b.y - 4;
      ctx.drawImage(sheets.hpbar, 0, 0, 26, 2, x, y, 26, 2);
      const w = Math.round(26 * Math.min(1, Math.max(0, m.hp) / m.maxHp));
      if (w > 0) ctx.drawImage(sheets.hpbar, 0, 2, w, 2, x, y, w, 2);
    }
  }
  if (prefs.fx.combat) combatFx.drawFades(ctx, now);
  const names = [];
  const drawn = new Map();
  for (const p of current.players ?? []) {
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
      ctx.drawImage(sheets.hpbar, 0, 4, 2, 26, b.x + 3, b.y, 2, 26);
      const lost = Math.round(26 - (p.hp / p.maxHp) * 26);
      if (lost > 0) ctx.drawImage(sheets.hpbar, 2, 4, 2, lost, b.x + 3, b.y, 2, lost);
    }
  }
  // A guild uniform (guild sprite) replaces the class look, as in the original.
  const me =
    current.state.hp <= 0 || current.death ? (drawBody(self.x, self.y), null) : drawActor(self, 'player');
  if (me && current.identity?.name)
    names.push([
      current.identity.name,
      me,
      ownNameColor(current.identity.status ?? 0, !!current.guild?.guild, frame),
    ]);
  for (const e of current.projectiles ?? [])
    if (e.owner !== current.self) drawEffect(ctx, sheets.effects, e, Date.now());
  if (current.projectileEffect) drawEffect(ctx, sheets.effects, current.projectileEffect, Date.now());
  visualEffects.draw(
    ctx,
    sheets.effects,
    now,
    (kind, id) => {
      if (kind === 'player') {
        if (id === current.self) return {x: state.x * 32, y: state.y * 32};
        const p = current.players?.find(p => p.id === id);
        return p ? {x: p.x * 32, y: p.y * 32} : null;
      }
      const m = current.combat?.monsters?.find(m => m.index === id);
      return m ? {x: m.x * 32, y: m.y * 32} : null;
    },
    playSound,
  );
  if (prefs.fx.particles) {
    for (const e of [
      ...(current.projectiles ?? []),
      ...(current.projectileEffect ? [current.projectileEffect] : []),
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
  {
    const covered = me && prefs.fx.fade && canopyOver(map, me);
    seeThrough = Math.max(0, Math.min(1, seeThrough + (covered ? 1 : -1) * 0.08));
    if (me && seeThrough > 0.01)
      drawAboveSeeThrough(map, cam, frame, opened, me.x + 16, me.y + 16, seeThrough);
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
    for (const n of current.npcs ?? []) {
      const d = displayOf(tileAt(map, n.x, n.y));
      if (d?.kind === 'sprite') label(n.name, n.x * 32 + 16, n.y * 32 + 2 - d.lift, '#ffff80');
    }
  if (prefs.names) for (const [n, b, c, a, mk] of names) label(n, b.x + 16, b.y + 2, c, a ?? 1, mk ?? null);
  if (DEV && $('overlay').checked)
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
  floatTexts.draw(ctx, now, {numbers: prefs.damageNumbers, big: prefs.fx.combat});
  ctx.restore();
  // modOdyssey.bas DrawNextFrame: weather then the light map shade the finished
  // frame (names and float text included); chat text is drawn after, unshaded.
  if (prefs.lighting) {
    ctx.save();
    ctx.scale(zoom, zoom);
    const zone = current.zone ?? {flags: 0, flags2: 0};
    weather.draw(ctx, {flags: zone.flags, flags2: zone.flags2}, now);
    drawAmbient(now, 384 / zoom, cam); // under the light map, as the original's weather: darker at night
    // modLighting.bas UpdateLights: (XO+16, YO), the tile's top edge. Sprites are drawn
    // 16 px above the tile (Draw CXO, CYO-16), so that is the middle of the sprite.
    const lights = [];
    if (me) lights.push({x: me.x + 16 - cam.x, y: me.y + 16 - cam.y});
    for (const p of current.players ?? []) {
      const b = drawn.get(p.id);
      if (b && p.status !== 9 && p.status !== 25) lights.push({x: b.x + 16 - cam.x, y: b.y + 16 - cam.y});
    }
    // Spells light the dark as they fly and where they burst.
    const spells = [];
    if (prefs.fx.lights) {
      for (const e of [
        ...(current.projectiles ?? []),
        ...(current.projectileEffect ? [current.projectileEffect] : []),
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
    lighting.draw(ctx, map, current.outdoorLight ?? 0, [...lights, ...spells], cam, zone.flags);
    if (prefs.fx.lights) {
      const dark = zone.flags & 4 ? 130 : zone.flags & 2 ? 40 : (current.outdoorLight ?? 0);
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
  // Screen overlays (fx.mjs): ambient weather and the sky outdoors, a red edge when hurt, warp fades.
  {
    const zone = current.zone ?? {flags: 0, flags2: 0},
      outdoors = !(zone.flags & 2) && !(zone.flags & 4),
      ownWeather = (zone.flags2 & 3) !== 0;
    if (!prefs.lighting) drawAmbient(now, 384, cam);
    {
      const sky = skyFade.step(outdoors, now);
      if (prefs.fx.tint && current.clock) drawTint(ctx, current.clock.hour, 384, 384, sky);
    }
    {
      const night = current.clock ? !current.clock.day : false,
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
      const st = current.state,
        dark = zone.flags & 4 ? 0.5 : outdoors ? 0.38 * Math.min(1, (current.outdoorLight ?? 0) / 200) : 0.12;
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
    drawLevelFlash(ctx, now - levelUpAt);
    if (prefs.fx.combat) combatFx.drawHurt(ctx, now);
    if (prefs.fx.transitions) {
      transition.draw(ctx, now);
      edgeSweep.draw(ctx, now);
    }
  }
  // Getting around: the waypoint compass, the corner minimap, and the world map window when open.
  const target = routeTarget(questRoute?.path, map.id);
  if (target) drawCompass(ctx, {cam, state: current.state, target, steps: questRoute.path.length, zoom});
  // The minimap: every frame while you move (it scrolls with you), else ten times a second
  // (monsters and others moving on it) - it costs as much as a third of a frame's work.
  {
    const key = `${map.id},${pose?.x},${pose?.y},${prefs.minimapZoom}`;
    if (key !== minimapKey || now - minimapAt > 100) {
      minimapKey = key;
      minimapAt = now;
      drawSideMinimap(map, pose ? {x: pose.x / 32, y: pose.y / 32} : null);
    }
  }
  animateStats(now);
  if (openWindow === 'worldmap' && now - worldMapDrawn > 200) {
    worldMapDrawn = now;
    drawWorld();
  }
}
/* ------------------------------------------------------------------ getting around */
// The overview of the current map (one pixel per tile), built when the browser is idle.
// The game view's zoom levels (fewer tiles, larger): 12, 10 and 8 tiles across.
const ZOOMS = [1, 1.2, 1.5];
function viewCamera(width, height, px, py, size) {
  const clamp = (v, n) => (n * 32 <= size ? (n * 32 - size) / 2 : Math.max(0, Math.min(n * 32 - size, v)));
  return {x: clamp(px + 16 - size / 2, width), y: clamp(py + 16 - size / 2, height)};
}
let zoomBadgeTimer = null;
function setZoom(step) {
  const z = Math.max(0, Math.min(ZOOMS.length - 1, (prefs.zoom ?? 0) + step));
  if (z === prefs.zoom) return;
  prefs.zoom = z;
  savePrefs();
  const b = $('zoom-badge');
  b.textContent = `Zoom ${Math.round(ZOOMS[z] * 100)}%`;
  b.hidden = false;
  clearTimeout(zoomBadgeTimer);
  zoomBadgeTimer = setTimeout(() => {
    b.hidden = true;
  }, 1200);
}
canvas.addEventListener(
  'wheel',
  e => {
    e.preventDefault();
    setZoom(e.deltaY < 0 ? 1 : -1);
  },
  {passive: false},
);
let tileColors = null,
  worldMapDrawn = 0,
  worldMapView = null;
// The minimap panel (its own canvas beside the view): 52×52 tiles around you.
const minimapCtx = $('minimap').getContext('2d');
function drawSideMinimap(map, centre) {
  prepare(minimapCtx, 240, 240);
  minimapCtx.fillStyle = '#05060a';
  minimapCtx.fillRect(0, 0, 240, 240);
  const image = overviewFor(map);
  if (image)
    minimapView = drawMinimap(minimapCtx, image, {
      map,
      state: current.state,
      centre,
      players: mapPlayers(),
      party: partyIds(),
      landmarks: landmarksFor(map),
      explored: exploredFor(map),
      monsters: current.combat?.monsters,
      npcs: current.npcs,
      route: questRoute?.path,
      at: {x: 0, y: 0},
      size: 240,
      tiles: MINIMAP_TILES[prefs.minimapZoom] ?? 36,
    });
  else {
    minimapCtx.fillStyle = '#4d546b';
    minimapCtx.font = '11px Verdana, sans-serif';
    minimapCtx.textAlign = 'center';
    minimapCtx.fillText('Drawing the map…', 120, 120);
  }
  const s = current.state,
    zone = current.zone?.name;
  // With a waypoint: the quest's next step (its guide's note ahead on the way) instead.
  const next = nextStep(),
    cap = $('minimap-caption'),
    text = next ? `Next: ${next}` : zone || map.name || ''; // the position is on the stats panel
  if (cap.textContent !== text) {
    cap.textContent = text;
    cap.title = next ? `${questName(questRoute.quest)} — ${next}` : '';
    cap.classList.toggle('next-step', !!next);
  }
}
// The map window's legend toggles which kinds of marks are drawn (kept in the options).
prefs.mapLayers ??= {};
function renderLegend() {
  for (const b of document.querySelectorAll('#map-legend [data-layer]'))
    b.setAttribute('aria-pressed', String(prefs.mapLayers[b.dataset.layer] !== false));
}
for (const b of document.querySelectorAll('#map-legend [data-layer]'))
  b.addEventListener('click', () => {
    const k = b.dataset.layer;
    prefs.mapLayers[k] = prefs.mapLayers[k] === false;
    savePrefs();
    renderLegend();
    if (openWindow === 'worldmap') renderWindow();
  });
renderLegend();
// Landmarks (shops, banks, repairers, quest entrances) of the map you are on, from the server.
// A map's landmarks (shops, banks, quest entrances), kept per map: asked for as soon as a map
// is entered (a failed ask is retried after 2 s), and asked again when the quests completed
// change (a done quest's entrance mark goes).
const landmarkCache = new Map();
function landmarksFor(map) {
  const done = current?.questState?.completed?.length ?? 0,
    key = `${map.id}:${done}`;
  let e = landmarkCache.get(map.id);
  if (!e || (e.key !== key && !e.pending) || (!e.data && !e.pending && performance.now() - e.asked > 2000)) {
    const prev = e?.data ?? null;
    e = {key, data: e?.key === key ? e.data : prev, pending: true, asked: performance.now()};
    landmarkCache.set(map.id, e);
    const entry = e;
    api('/api/landmarks')
      .then(r => {
        if (r?.mapId === map.id) entry.data = r;
      })
      .catch(() => {})
      .finally(() => {
        entry.pending = false;
      });
  }
  return e.data;
}
// Fog of war: the 12×12 blocks of each map this character has seen (kept in this browser).
let explored = {key: null, maps: new Map(), dirty: false, savedAt: 0};
function exploredStore() {
  const key = `odyssey.explored.${current?.identity?.name ?? ''}`;
  if (explored.key !== key) {
    explored = {key, maps: new Map(), dirty: false, savedAt: 0};
    const saved = storage(() => JSON.parse(localStorage.getItem(key) || '{}'), {}) ?? {};
    for (const [m, list] of Object.entries(saved))
      explored.maps.set(Number(m), new Set(String(list).split(';').filter(Boolean)));
  }
  return explored;
}
function exploredFor(map) {
  return exploredStore().maps.get(map.id) ?? new Set();
}
function exploreTick() {
  if (!current?.map || !current.identity?.name) return;
  const e = exploredStore(),
    s = current.state,
    map = current.map;
  let set = e.maps.get(map.id);
  if (!set) e.maps.set(map.id, (set = new Set()));
  for (let by = Math.floor(Math.max(0, s.y - 6) / 12); by <= Math.floor((s.y + 6) / 12); by++)
    for (let bx = Math.floor(Math.max(0, s.x - 6) / 12); bx <= Math.floor((s.x + 6) / 12); bx++) {
      const k = `${bx},${by}`;
      if (!set.has(k)) {
        set.add(k);
        e.dirty = true;
      }
    }
  if (e.dirty && performance.now() - e.savedAt > 5000) {
    e.dirty = false;
    e.savedAt = performance.now();
    storage(() =>
      localStorage.setItem(
        e.key,
        JSON.stringify(Object.fromEntries([...e.maps].map(([m, v]) => [m, [...v].join(';')]))),
      ),
    );
    queueSync();
  }
}
// Hovering a mark on the minimap or the map: what it is (the waypoint, a quest, an NPC and
// what it offers, a player, a monster).
const mapTip = document.createElement('div');
mapTip.className = 'item-tooltip map-tooltip';
mapTip.hidden = true;
document.body.append(mapTip);
const SERVICE_NAMES = {shop: 'Shop', trade: 'Trade', sell: 'Buys items', bank: 'Bank', repair: 'Repair'};
function markAt(t, r) {
  if (!current?.map || !t) return null;
  const map = current.map,
    d = (x, y) => Math.max(Math.abs(x - t.x), Math.abs(y - t.y)),
    best = [];
  const add = (x, y, text, rank) => {
    const dist = d(x, y);
    if (dist <= r) best.push({dist, rank, text});
  };
  const target = routeTarget(questRoute?.path, map.id),
    q = questRoute && quests.list?.find(q => q.id === questRoute.quest);
  if (target && questRoute)
    add(
      target.x,
      target.y,
      `Waypoint: ${questName(questRoute.quest)}${q ? ` (level ${q.minLevel}${q.pk ? ', PK' : ''})` : ''}${target && questRoute.path.at(-1)?.[0] !== map.id ? ' — the way leaves this map here' : ''}`,
      0,
    );
  add(current.state.x, current.state.y, 'You', 1);
  const lm = landmarkCache.get(map.id)?.data ?? null;
  for (const n of lm?.npcs ?? [])
    add(
      n.x,
      n.y,
      `${n.name}${n.services?.length ? ` — ${n.services.map(s => SERVICE_NAMES[s]).join(', ')}` : ''}${n.via ? ` (inside ${n.via})` : ''}`,
      2,
    );
  for (const x of lm?.quests ?? []) add(x.x, x.y, `Quest: ${x.name} (level ${x.minLevel})`, 2);
  for (const p of mapPlayers())
    if (p.name && !p.dead) add(p.x, p.y, `${p.name}${partyIds().has(p.id) ? ' (party)' : ''}`, 3);
  for (const n of current.npcs ?? []) add(n.x, n.y, n.name, 4);
  for (const m of current.combat?.monsters ?? []) add(m.x, m.y, m.name, 4);
  if (!best.length && questRoute?.path?.some(([m, x, y]) => m === map.id && d(x, y) <= r))
    return `The way to ${questName(questRoute.quest)}`;
  best.sort((a, b) => a.dist - b.dist || a.rank - b.rank);
  return best[0]?.text ?? null;
}
function showMapTip(e, text) {
  if (!text) {
    mapTip.hidden = true;
    return;
  }
  if (mapTip.textContent !== text) mapTip.textContent = text;
  mapTip.hidden = false;
  const r = mapTip.getBoundingClientRect();
  mapTip.style.left = `${Math.min(e.clientX + 14, innerWidth - r.width - 8)}px`;
  mapTip.style.top = `${Math.min(e.clientY + 14, innerHeight - r.height - 8)}px`;
}
$('minimap').addEventListener('mousemove', e => {
  if (!minimapView) return;
  const c = $('minimap'),
    r = c.getBoundingClientRect();
  showMapTip(
    e,
    markAt(
      minimapView.tile(((e.clientX - r.left) / r.width) * 240, ((e.clientY - r.top) / r.height) * 240),
      1,
    ),
  );
});
$('minimap').addEventListener('mouseleave', () => {
  mapTip.hidden = true;
});
$('worldmap-canvas').addEventListener('mousemove', e => {
  if (!worldMapView) return;
  const c = $('worldmap-canvas'),
    r = c.getBoundingClientRect();
  showMapTip(
    e,
    markAt(
      worldMapView.tile(((e.clientX - r.left) / r.width) * 830, ((e.clientY - r.top) / r.height) * 556),
      Math.max(1, Math.round(7 / worldMapView.scale)),
    ),
  );
});
$('worldmap-canvas').addEventListener('mouseleave', () => {
  mapTip.hidden = true;
});
// Clicking the minimap opens the full map (click a place there to walk to it).
let minimapView = null;
$('minimap').addEventListener('click', () => toggleWorldMap());
// Minimap zoom: tiles across (the − and + buttons, the mouse wheel over it, or its key).
const MINIMAP_TILES = [24, 36, 52, 72];
function setMinimapZoom(z) {
  prefs.minimapZoom = Math.max(0, Math.min(MINIMAP_TILES.length - 1, z));
  savePrefs();
  $('minimap-in').disabled = prefs.minimapZoom === 0;
  $('minimap-out').disabled = prefs.minimapZoom === MINIMAP_TILES.length - 1;
}
$('minimap-in').addEventListener('click', () => {
  setMinimapZoom(prefs.minimapZoom - 1);
  canvas.focus();
});
$('minimap-out').addEventListener('click', () => {
  setMinimapZoom(prefs.minimapZoom + 1);
  canvas.focus();
});
$('minimap').addEventListener(
  'wheel',
  e => {
    e.preventDefault();
    setMinimapZoom(prefs.minimapZoom + (e.deltaY > 0 ? 1 : -1));
  },
  {passive: false},
);
setMinimapZoom(prefs.minimapZoom ?? 1);
// Kept for every map visited (by the map object: a new version of a map is a new object), so
// coming back out of a shop shows the overworld's at once instead of drawing it again; each
// build stores its own map's picture (a map change mid-build no longer loses the new one).
const overviews = new WeakMap(),
  overviewBuilding = new WeakSet();
function overviewFor(map) {
  const done = overviews.get(map);
  if (done) return done;
  if (!overviewBuilding.has(map) && sheets) {
    overviewBuilding.add(map);
    (globalThis.requestIdleCallback ?? (f => setTimeout(f, 30)))(() => {
      tileColors ??= new TileColors(sheets.tiles, sheets.overlays);
      overviews.set(map, buildOverview(map, tileColors));
      overviewBuilding.delete(map);
    });
  }
  return null;
}
// The map window's zoom (1 = the whole map) and centre; the wheel zooms about the pointer,
// − and + about the centre, dragging moves it. Opening the map shows it whole, centred on you.
const worldZoom = {zoom: 1, cx: null, cy: null, drag: null, dragged: false};
const WORLD_ZOOM_MAX = 8;
function zoomWorld(factor, at = null) {
  if (!worldMapView) return;
  const v = worldMapView,
    z = Math.max(1, Math.min(WORLD_ZOOM_MAX, worldZoom.zoom * factor));
  if (z === worldZoom.zoom) return;
  const c = at ? v.point(at.x, at.y) : {x: (v.W / 2 - v.ox) / v.scale, y: (v.H / 2 - v.oy) / v.scale},
    ns = (v.scale / worldZoom.zoom) * z;
  const sx = at ? at.x : v.W / 2,
    sy = at ? at.y : v.H / 2;
  worldZoom.zoom = z;
  worldZoom.cx = c.x + (v.W / 2 - sx) / ns;
  worldZoom.cy = c.y + (v.H / 2 - sy) / ns;
  renderWindow();
}
const worldPoint = e => {
  const r = $('worldmap-canvas').getBoundingClientRect();
  return {x: ((e.clientX - r.left) / r.width) * 830, y: ((e.clientY - r.top) / r.height) * 556};
};
$('worldmap-canvas').addEventListener(
  'wheel',
  e => {
    e.preventDefault();
    zoomWorld(e.deltaY < 0 ? 1.5 : 1 / 1.5, worldPoint(e));
  },
  {passive: false},
);
$('worldmap-in').addEventListener('click', () => zoomWorld(1.5));
$('worldmap-out').addEventListener('click', () => zoomWorld(1 / 1.5));
$('worldmap-canvas').addEventListener('pointerdown', e => {
  if (!worldMapView) return;
  const v = worldMapView;
  worldZoom.drag = {
    x: e.clientX,
    y: e.clientY,
    cx: (v.W / 2 - v.ox) / v.scale,
    cy: (v.H / 2 - v.oy) / v.scale,
  };
  worldZoom.dragged = false;
});
addEventListener('pointermove', e => {
  const d = worldZoom.drag;
  if (!d || !worldMapView) return;
  const r = $('worldmap-canvas').getBoundingClientRect(),
    k = 830 / r.width / worldMapView.scale;
  if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) worldZoom.dragged = true;
  if (!worldZoom.dragged) return;
  worldZoom.cx = d.cx - (e.clientX - d.x) * k;
  worldZoom.cy = d.cy - (e.clientY - d.y) * k;
  renderWindow();
});
addEventListener('pointerup', () => {
  worldZoom.drag = null;
});
$('worldmap-canvas').addEventListener('click', e => {
  if (worldZoom.dragged) {
    worldZoom.dragged = false;
    return;
  } // a drag moved the map; not a walk
  if (!worldMapView || !current) return;
  const c = $('worldmap-canvas'),
    r = c.getBoundingClientRect();
  const t = worldMapView.tile(((e.clientX - r.left) / r.width) * 830, ((e.clientY - r.top) / r.height) * 556);
  if (t.x < 0 || t.y < 0 || t.x >= current.map.width || t.y >= current.map.height) return;
  walkTo(t);
  closeWindow();
  canvas.focus();
});
// The waypoint line in the Quests panel: steps left and which way the route heads on this map.
function questDistance() {
  const el = $('quest-distance');
  if (!el) return;
  const steps = questRoute?.path?.length ?? 0,
    target = current && routeTarget(questRoute?.path, current.state.mapId);
  const on = !!(quests.waypoint && steps);
  $('topbar-waypoint').hidden = !on;
  el.hidden = !on || sidePanel !== 'quests';
  if (!on) return;
  const way = target ? heading(target.x - current.state.x, target.y - current.state.y) : '';
  el.textContent = `${questName(quests.waypoint)}: ${steps} step${steps === 1 ? '' : 's'} away${way && way !== 'here' ? `, ${way}` : ''}`;
  $('topbar-waypoint').textContent = `◆ ${el.textContent}`;
}
function toggleWorldMap() {
  if (openWindow === 'worldmap') closeWindow();
  else {
    worldZoom.zoom = 1;
    worldZoom.cx = null;
    worldZoom.cy = null;
    showWindow('worldmap');
  }
}
function drawWorld() {
  if (!current?.map) return;
  const map = current.map;
  prepare($('worldmap-canvas').getContext('2d'), 830, 556);
  if (worldZoom.cx === null) {
    worldZoom.cx = current.state.x + 0.5;
    worldZoom.cy = current.state.y + 0.5;
  }
  worldMapView = drawWorldMap($('worldmap-canvas'), overviewFor(map), {
    size: {w: 830, h: 556},
    view: worldZoom,
    layers: prefs.mapLayers,
    map,
    state: current.state,
    players: mapPlayers(),
    party: partyIds(),
    landmarks: landmarksFor(map),
    explored: exploredFor(map),
    monsters: current.combat?.monsters,
    npcs: current.npcs,
    route: questRoute?.path,
    target: routeTarget(questRoute?.path, map.id),
  });
  const zone = current.zone?.name || map.name || '';
  $('worldmap-title').textContent = zone && zone !== map.name ? `${map.name} — ${zone}` : map.name || 'Map';
}
// Click to walk (the map window): the server finds the way with the quest guides' router
// (doors, warps, map edges), and it is taken one step at a time through move(), so the pace and
// the server's checks are the usual ones. A movement key, death, or falling off the way stops it.
let walk = null,
  walkAsk = 0;
async function walkTo(target, tries = 0) {
  if (!current?.map) return;
  const s = current.state,
    ask = ++walkAsk;
  walk = null;
  if (s.x === target.x && s.y === target.y) return;
  let r = null;
  try {
    r = await api(`/api/walk-route?x=${target.x}&y=${target.y}`);
  } catch (error) {
    if (error.status === 429) return;
  }
  if (ask !== walkAsk) return; // clicked again meanwhile
  if (!r?.path) {
    announce(r?.reason ?? 'There is no way to walk there from here.');
    return;
  }
  walk = {path: r.path, target, mapId: current.state.mapId, wait: 0, tries};
}
function stepWalk() {
  if (!walk || !current) return;
  const s = current.state;
  if (s.hp <= 0 || current.death) {
    walk = null;
    return;
  }
  // Where on the way the player is now (the latest point matching), then the next point.
  let i = -1;
  for (let k = walk.path.length - 1; k >= 0; k--) {
    const [m, x, y] = walk.path[k];
    if (m === s.mapId && x === s.x && y === s.y) {
      i = k;
      break;
    }
  }
  if (i >= 0) {
    walk.path = walk.path.slice(i + 1);
    walk.wait = 0;
  }
  if (!walk.path.length) {
    walk = null;
    return;
  }
  const [m, x, y] = walk.path[0],
    dx = x - s.x,
    dy = y - s.y;
  if (m === s.mapId && Math.abs(dx) + Math.abs(dy) === 1) {
    move(dx > 0 ? 'right' : dx < 0 ? 'left' : dy > 0 ? 'down' : 'up');
    return;
  }
  // Not next to the way (a warp still landing, or pushed off): wait a moment, then ask again.
  if (++walk.wait > 90) {
    const {target, tries} = walk;
    walk = null;
    if (tries < 2) walkTo(target, tries + 1);
    else announce('The way is blocked here; walk on yourself.');
  }
}
let frames = 0,
  frameRate = 0,
  frameWindow = 0;
// Frames per second and the round trip to the server (a small request every 5 s while in the
// game), shown dimly in the top bar.
let pingMs = null,
  pingAt = 0;
const notePing = ms => {
  pingMs = Math.round(ms);
  pingAt = performance.now();
};
function showNetstats() {
  const el = $('netstats');
  if (!el || !current) return;
  // The round trip of the moves being sent anyway (notePing); a request of its own only after 15 s
  // without one (standing still).
  if (!document.hidden && performance.now() - pingAt > 15000) {
    pingAt = performance.now();
    const t0 = performance.now();
    fetch('/api/health', {cache: 'no-store'})
      .then(() => {
        pingMs = Math.round(performance.now() - t0);
      })
      .catch(() => {
        pingMs = null;
      });
  }
  const text = `${frameRate} fps${pingMs === null ? '' : ` · ${pingMs} ms`}`;
  if (el.textContent !== text) el.textContent = text;
  el.classList.toggle('slow', pingMs !== null && pingMs > 250);
}
function animate(now) {
  movement.poll();
  stepWalk();
  if (touchDir) move(touchDir, {running: touchRun});
  if (ctrlHeld) attackFacing();
  // Every display frame: the view scrolls with the player, so a capped rate shows as judder.
  if (current) {
    const t0 = PERF ? performance.now() : 0,
      built = PERF?.built ?? 0;
    render();
    if (PERF) {
      const ms = performance.now() - t0;
      PERF.sum = (PERF.sum ?? 0) + ms;
      PERF.n = (PERF.n ?? 0) + 1;
      if (ms > 16 && PERF.slow.length < 200)
        PERF.slow.push({
          at: Math.round(t0),
          ms: Math.round(ms),
          blocksBuilt: PERF.built - built,
          lit: lighting.key,
        });
    }
  }
  frames++;
  if (now - frameWindow >= 1000) {
    frameRate = frames;
    frames = 0;
    frameWindow = now;
    showNetstats();
  }
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);

/* ------------------------------------------------------------------ rendering: HUD + windows */
function selectedItem() {
  return current ? itemAtSlot(selectedSlot, current.inventory, catalog) : null;
}
// The stat bars ease toward their values (a pale trail shows what was lost) and the health bar
// pulses red below 25%: redrawn each frame while anything moves.
let barShown = null,
  barPulse = 0;
function statTargets() {
  const s = current.state,
    c = current.character,
    lv = current.inventory?.level ?? 1,
    f = (v, m) => (m > 0 ? Math.max(0, Math.min(1, (v ?? 0) / m)) : 0);
  return {
    hp: f(s.hp, s.maxHp),
    energy: f(s.energy, s.maxEnergy),
    mana: f(s.mana, s.maxMana),
    xp: c ? f(c.experience, nextLevelXp(lv)) : 0,
  };
}
function animateStats(now) {
  if (!current || !sheets) return;
  const r = barAnim.step(statTargets(), now);
  barShown = r.bars;
  const low =
    current.state.maxHp > 0 && current.state.hp > 0 && current.state.hp / current.state.maxHp < 0.25;
  barPulse = low ? 0.5 + 0.5 * Math.sin(now / 180) : 0;
  if (r.moving || low || animateStats.was) {
    prepare(statsCtx, 175, 45);
    drawStats(
      statsCtx,
      sheets.stats,
      current.state,
      current.character,
      current.inventory?.level,
      175,
      barShown,
      barPulse,
    );
  }
  animateStats.was = r.moving || low;
}
function renderHud() {
  if (!current || !sheets) return;
  prepare(statsCtx, 175, 45);
  drawStats(
    statsCtx,
    sheets.stats,
    current.state,
    current.character,
    current.inventory?.level,
    175,
    barShown,
    barPulse,
  );
  prepare(invCtx, 181, 145);
  drawInventory(
    invCtx,
    {background: sheets.inventory, objects: sheets.objects},
    current.inventory,
    catalog,
    selectedSlot || null,
  );
  renderDetails();
}
// The box under the side panel: the details of what is selected in the open tab (an item with
// its picture, a spell, skill or quest), or a reminder of what the tab does. Nothing from
// another tab, and the name only once.
let panelDetail = null;
function renderDetails() {
  const item = sidePanel === 'inventory' ? selectedItem() : null,
    object = item && catalog.get(item.objectId);
  prepare(curCtx, 32, 32);
  if (object) drawObject(curCtx, sheets.objects, object.sprite, 0, 0);
  let title = '',
    body = '';
  if (item) {
    title = item.displayName || object?.name || '';
    body = describeItem(item, object, characterConfig?.classes).split('\n').slice(1).join('\n');
    const cmp = compareItem(item, object, current.inventory, catalog);
    if (cmp?.changes.length)
      body += `\nCompared with ${cmp.worn ? `your ${cmp.worn}` : 'nothing worn'}: ${cmp.changes.map(([k, v]) => `${v > 0 ? '+' : ''}${v} ${k}`).join(', ')}`;
  } else if (sidePanel !== 'inventory' && panelDetail) {
    ({title, body} = panelDetail);
  } else body = helpText();
  const box = document.querySelector('.item-box');
  box.classList.toggle('bare', !object);
  box.classList.toggle('titled', !!title);
  if ($('cur-object-name').textContent !== title) $('cur-object-name').textContent = title;
  $('cur-object-name').style.color = item ? RARITY[rarity(item, object)] : '';
  // Nothing selected: the controls (built once; rebuilt when the keys change).
  const info = $('object-info'),
    helpKey = !title && !body ? JSON.stringify(prefs.keys) : null;
  if (helpKey) {
    if (info.dataset.help !== helpKey) {
      info.dataset.help = helpKey;
      info.replaceChildren(helpPanel());
    }
  } else if (info.dataset.help || info.textContent !== body) {
    delete info.dataset.help;
    info.textContent = body;
  }
  // A quest's reward objects, with their pictures.
  const icons = sidePanel !== 'inventory' && panelDetail?.icons?.length ? panelDetail.icons : [],
    strip = $('detail-icons'),
    key = icons.map(o => o.id).join();
  if (strip.dataset.key !== key) {
    strip.dataset.key = key;
    strip.replaceChildren(
      ...icons.map(o => {
        const def = catalog.get(o.id),
          c = h('canvas', {width: 32, height: 32, class: 'detail-icon'});
        if (def && sheets) {
          const x = c.getContext('2d');
          x.imageSmoothingEnabled = false;
          drawObject(x, sheets.objects, def.sprite, 0, 0);
        }
        // Hover: the inventory's item tooltip, for the reward as found (new, at full wear).
        const d = def?.data ?? [],
          full = [1, 2, 3, 4].includes(def?.type)
            ? (d[0] ?? 0) * 10
            : def?.type === 8
              ? (d[1] ?? 0) * 10
              : null;
        const sample = {
          objectId: o.id,
          value: [6, 11].includes(def?.type) ? o.max : (full ?? 0),
          durability: full,
          equipped: false,
        };
        return h(
          'span',
          {
            class: 'detail-item',
            onmousemove: e => {
              if (def) showItemTip(sample, e);
            },
            onmouseleave: () => {
              invTip.hidden = true;
            },
          },
          c,
          o.max > 1 ? h('small', {}, o.min === o.max ? String(o.min) : `${o.min}+`) : null,
        );
      }),
    );
  }
  strip.hidden = !icons.length;
}
// The original's item box is empty with nothing selected; a short key reminder is shown
// instead (chat has its own prompt under the chat box).
function helpText() {
  return '';
}
// The box's help with nothing selected: the controls, as two short tables (keys as bound).
function helpPanel() {
  const k = a => keyName(prefs.keys[a]),
    row = (keys, what) => [
      h(
        'dt',
        {},
        ...keys
          .map((x, i) => [i ? ' ' : null, h('kbd', {}, x)])
          .flat()
          .filter(Boolean),
      ),
      h('dd', {}, what),
    ];
  return h(
    'div',
    {class: 'help-panel'},
    h('b', {}, 'Keys'),
    h(
      'dl',
      {},
      ...row([`${k('up')}${k('left')}${k('down')}${k('right')}`, 'Arrows'], 'Move (Shift runs)'),
      ...row([k('attack')], 'Attack what you face'),
      ...row([k('pickup')], 'Pick up'),
      ...row(['1–0'], 'Use a hotbar slot'),
      ...row([k('map')], 'Map'),
      ...row([k('chat'), k('command')], 'Talk, or start a command'),
    ),
    h('b', {}, 'Mouse'),
    h(
      'dl',
      {},
      ...row(['Map'], 'Click a place to walk there'),
      ...row(['Player'], 'Click to inspect'),
      ...row(['Item'], 'Double-click to use, drag to move, right-click to drop'),
    ),
  );
}
// A first-time welcome (once per character, kept with the synced settings): how to play, with
// the keys as bound, over the game view until dismissed.
function maybeWelcome() {
  if (prefs.welcomed || $('welcome') || $('game-screen').hidden || !current) return;
  const box = h(
    'div',
    {id: 'welcome', class: 'welcome', role: 'dialog', 'aria-label': 'Welcome'},
    h('h2', {}, 'Welcome to Odyssey Classic!'),
    h(
      'p',
      {},
      'Explore, fight monsters, finish quests and team up with others. A few things to get you started:',
    ),
    helpPanel(),
    h(
      'ul',
      {},
      h('li', {}, 'Click an NPC (a name over a figure) to talk, trade or bank.'),
      h('li', {}, 'Open Quests to pick a quest: a waypoint line leads you there.'),
      h('li', {}, 'The badge beside the clock shows world events like Carnage.'),
      h('li', {}, 'Type /help in chat for every command.'),
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'primary',
        onclick: () => {
          prefs.welcomed = true;
          savePrefs();
          box.remove();
          $('world')?.focus();
        },
      },
      "Got it, let's play",
    ),
  );
  $('game-screen').append(box);
}
function setLight(name, state) {
  const el = document.querySelector(`[data-light="${name}"]`);
  if (el) el.dataset.state = state;
}
// The character card: name, class and level, carried gold, position and guild.
function renderCard() {
  const c = current.character,
    level = current.inventory?.level ?? c?.level ?? 1;
  $('hud-name').textContent = current.identity?.name || '—';
  $('hud-level').textContent = [c?.className, `Level ${level}`].filter(Boolean).join(' · ');
  const gold = (current.inventory?.items ?? [])
    .filter(i => !i.equipped && i.objectId === MONEY)
    .reduce((n, i) => n + (i.value ?? 0), 0);
  const guild = current.guild?.guild?.name;
  const st = c?.stats;
  // Three lines beside the equipment: where you are; gold and damage; defense and magic defense.
  const fact = (label, value) => h('span', {}, `${label} `, h('b', {}, String(value)));
  $('hud-facts').replaceChildren(
    h(
      'div',
      {class: 'facts-line'},
      h(
        'span',
        {title: `Map ${current.state.mapId}, x ${current.state.x}, y ${current.state.y}`},
        'Position ',
        h('b', {}, `${current.state.mapId} · ${current.state.x}, ${current.state.y}`),
      ),
    ),
    h(
      'div',
      {class: 'facts-line'},
      fact('Gold', gold.toLocaleString()),
      st ? fact('Damage', st.physicalAttack ?? 0) : null,
      guild ? h('span', {class: 'facts-guild'}, 'Guild ', h('b', {}, guild)) : null,
    ),
    st
      ? h(
          'div',
          {class: 'facts-line'},
          fact('Defense', st.totalDefense ?? 0),
          fact('Magic def.', st.magicDefense ?? 0),
        )
      : '',
  );
  renderEquipment();
}
// The hotbar: ten slots (keys 1-0 unless changed) and what each is bound to (select a spell or
// skill, then press the slot's key); a click uses it.
const slotKey = n => keyName(prefs.keys[`slot${n}`]);
function renderHotbar() {
  const nameOf = id => {
    const skill = /^skill:(\d+)$/.exec(String(id));
    if (skill) return current.skills?.find(k => k.id === Number(skill[1]))?.name ?? 'Skill';
    return current.spells?.spells?.find(x => x.id === id)?.name ?? 'Spell';
  };
  $('hotbar').replaceChildren(
    ...Array.from({length: 10}, (_, i) => {
      const key = slotKey(i + 1),
        id = prefs.hotkeys[i + 1],
        bound = id !== undefined;
      return h(
        'button',
        {
          type: 'button',
          class: `hotkey${bound ? '' : ' empty'}`,
          title: bound
            ? `${key}: ${nameOf(id)}`
            : `${key}: select a spell or skill, then press ${key} to bind it`,
          onclick: () => {
            canvas.focus();
            if (bound) cast(id);
          },
        },
        h('kbd', {}, key),
        h('span', {class: 'name'}, bound ? nameOf(id) : '—'),
      );
    }),
  );
}
// What the NPC here offers (the old Trade/Sell/Bank/Repair buttons): a row in the character
// card with the NPC's name and a button for each service; clicking the NPC opens it too.
function renderServices() {
  const shop = current?.shop,
    npc = shop?.npc,
    flags = npc?.flags ?? 0,
    services = [
      [
        'trade',
        shop?.offers?.length && !shop.offers.some(o => [o.giveObjectId, o.takeObjectId].includes(MONEY))
          ? 'Trade'
          : 'Shop',
        !!shop?.offers?.length,
      ],
      ['sell', 'Sell', !!(flags & 4)],
      ['bank', 'Bank', !!current?.bank],
      ['repair', 'Repair', !!current?.repair],
    ].filter(([, , on]) => on);
  const who = npc?.name ?? nearNpc()?.name ?? '',
    row = $('hud-services');
  row.classList.toggle('none', !services.length);
  row.replaceChildren(
    ...(services.length
      ? [
          h('span', {class: 'services-who'}, who || 'Here'),
          ...services.map(([w, label]) =>
            h(
              'button',
              {
                type: 'button',
                class: 'service',
                onclick: () => (openWindow === w ? closeWindow() : showWindow(w)),
              },
              label,
            ),
          ),
        ]
      : [h('span', {class: 'services-who'}, 'No merchant nearby')]),
  );
}
// The time of day (worldClock on the server: the daylight cycle).
function renderClock() {
  const c = current?.clock,
    el = $('clock');
  if (!c) {
    el.textContent = '';
    return;
  }
  const h24 = Math.floor(c.hour),
    m = String(Math.round((c.hour % 1) * 60) % 60).padStart(2, '0'),
    h12 = h24 % 12 || 12;
  const WX = {rain: ['🌧', 'Rain'], storm: ['⛈', 'Storm'], fog: ['🌫', 'Fog']},
    wx = WX[c.weather];
  el.textContent = `${c.day ? '☀' : '☾'} ${h12}:${m} ${h24 < 12 ? 'AM' : 'PM'}${wx ? ` ${wx[0]}` : ''}`;
  el.classList.toggle('night', !c.day);
  el.title = `${c.day ? 'Day' : 'Night'}: about ${h12}:${m} ${h24 < 12 ? 'AM' : 'PM'}, ${wx ? wx[1].toLowerCase() : 'clear skies'} (a day lasts 48 minutes; the daylight and weather follow the clock)`;
}
function renderLights() {
  const npc = current?.shop?.npc,
    flags = npc?.flags ?? 0;
  void flags;
  setLight('stats', sidePanel === 'stats' ? 'active' : current && !current.character ? 'on' : 'dim');
  setLight('party', sidePanel === 'party' ? 'active' : current?.party?.invite ? 'on' : 'dim');
  setLight('guilds', openWindow === 'guilds' ? 'active' : current?.guild?.invite ? 'on' : 'dim');
  for (const w of ['worldmap', 'book', 'bounties', 'report'])
    setLight(w, openWindow === w ? 'active' : 'dim');
  setLight('options', openWindow === 'options' ? 'active' : 'dim');
  setLight('inventory', sidePanel === 'inventory' ? 'active' : 'dim');
  setLight('magic', sidePanel === 'magic' ? 'active' : 'dim');
  setLight('skills', sidePanel === 'skills' ? 'active' : 'dim');
  setLight('quests', sidePanel === 'quests' ? 'active' : 'dim');
  for (const b of document.querySelectorAll('.menu-button'))
    b.setAttribute('aria-pressed', String(b.dataset.menu === openWindow || b.dataset.menu === sidePanel));
}
// ---- Quests (game/quests/quests.mjs) ----------------------------------------------
// The Quests panel lists every quest with its recommended level, PK area and whether this
// character has completed it; a quest can be set as the waypoint, and the game then draws
// the way there (questRoute: the server's path, [[map, x, y], ...], next step first).
let quests = {list: null, waypoint: 0, version: null, loading: false},
  questRoute = null,
  routeAsked = 0,
  routeTimer = null;
async function loadQuests() {
  if (!sessionId || quests.loading) return;
  quests.loading = true;
  const asked = current?.questState;
  try {
    const r = await api('/api/quests');
    quests = {
      ...quests,
      list: r.quests,
      waypoint: r.waypoint,
      version: r.version,
      loadedKey: asked ? `${asked.version}:${asked.completed}:${asked.waypoint}` : null,
    };
  } catch (error) {
    announce(error.message, true);
  } finally {
    quests.loading = false;
  }
  if (sidePanel === 'quests') renderSpells();
  questDistance();
}
// One route request at a time: a second ask while one is out waits for that one.
let routeFlight = null;
function fetchRoute() {
  if (!routeFlight)
    routeFlight = fetchRouteOnce().finally(() => {
      routeFlight = null;
    });
  return routeFlight;
}
async function fetchRouteOnce() {
  routeAsked = performance.now();
  if (!sessionId || !quests.waypoint) {
    questRoute = null;
    return;
  }
  try {
    const r = await api('/api/quests?route=1');
    const told = questRoute?.quest === r.route?.quest ? questRoute.told : new Set();
    questRoute =
      r.route && r.route.quest === quests.waypoint
        ? {quest: r.route.quest, path: r.route.path, notes: r.route.notes ?? [], told, arrived: false}
        : null;
    // No way from here (staff walking through walls, a gate shut for now...): no message, just
    // ask again every 2 s while the waypoint is set; the line comes back once there is a way.
    if (r.route && !r.route.path) retryRoute();
    else if (r.route?.path) routeRetries = 0;
    trimRoute();
  } catch {
    retryRoute();
  }
}
// No way yet: ask again, less often each time (2 s, 4 s, … up to 30 s; reset by a route).
let routeRetries = 0;
function retryRoute() {
  clearTimeout(routeTimer);
  const wait = Math.min(30000, 2000 * 2 ** Math.min(4, routeRetries++));
  routeTimer = setTimeout(() => {
    if (document.hidden) {
      retryRoute();
      return;
    }
    if (quests.waypoint) fetchRoute();
  }, wait);
} // a hidden tab asks again later, not now
const questName = id => quests.list?.find(q => q.id === id)?.name ?? `quest ${id}`;
async function setWaypoint(id, {quiet = false} = {}) {
  const r = await command('/api/quests', {waypoint: id});
  if (!r) return;
  quests.waypoint = id;
  questRoute = null;
  questDistance();
  if (!quiet) announce(id ? `Waypoint set: ${questName(id)}.` : 'Waypoint cleared.');
  if (id) fetchRoute();
  if (sidePanel === 'quests') renderSpells();
}
// The waypoint quest's next step: the first note still ahead on the way, else "Follow the line".
let nextStepMemo = {key: null, value: null};
function nextStep() {
  if (!questRoute?.path?.length || !quests.waypoint) return null;
  const key = `${questRoute.quest}:${questRoute.path.length}:${questRoute.told.size}`;
  if (nextStepMemo.key === key) return nextStepMemo.value;
  nextStepMemo = {key, value: findNextStep()};
  return nextStepMemo.value;
}
function findNextStep() {
  const ahead = new Set(questRoute.path.map(([m, x, y]) => `${m}:${x}:${y}`));
  const n = (questRoute.notes ?? []).find(
    n =>
      n.text &&
      n.at &&
      ahead.has(n.at.join(':')) &&
      !questRoute.told.has(`${n.kind}:${n.at.join(':')}`) &&
      !['warp', 'edge'].includes(n.kind),
  );
  return n ? n.text : `follow the line to ${questName(questRoute.quest)}`;
}
// Keep the route in step with the player: drop the steps already taken; ask again when they
// leave the path (at most every 0.7 s).
function trimRoute() {
  if (!questRoute?.path || !current) return;
  const s = current.state,
    i = questRoute.path.findIndex(([m, x, y]) => m === s.mapId && x === s.x && y === s.y);
  // What to do here (pick up a key, use it on a door, step on a script tile, defeat a monster):
  // told once, when the player reaches that point of the way or the tile before it.
  for (const n of questRoute.notes ?? []) {
    const [m, x, y] = n.at ?? [];
    const key = `${n.kind}:${m}:${x}:${y}`;
    if (!questRoute.told.has(key) && m === s.mapId && Math.abs(x - s.x) + Math.abs(y - s.y) <= 1 && n.text) {
      questRoute.told.add(key);
      announce(n.text);
    }
  }
  if (i >= 0) questRoute.path = questRoute.path.slice(i + 1);
  else {
    const [m, x, y] = questRoute.path[0] ?? [];
    const nextTo = questRoute.path.length && m === s.mapId && Math.abs(x - s.x) + Math.abs(y - s.y) <= 1;
    // Off the line: within 4 tiles of a point of it, join it there (the line is drawn from the
    // player to that point) with no new route; farther, ask the server again - at most every 3 s
    // (each is a search on the server; it was every 0.7 s while a player wandered off the line).
    if (!nextTo && questRoute.path.length) {
      let best = -1,
        bestD = 5;
      for (let k = 0; k < questRoute.path.length && k < 400; k++) {
        const [pm, px, py] = questRoute.path[k];
        if (pm !== s.mapId) continue;
        const d = Math.max(Math.abs(px - s.x), Math.abs(py - s.y));
        if (d < bestD) {
          bestD = d;
          best = k;
        }
      }
      if (best > 0) questRoute.path = questRoute.path.slice(best);
      else if (best < 0) {
        clearTimeout(routeTimer);
        routeTimer = setTimeout(fetchRoute, Math.max(0, 3000 - (performance.now() - routeAsked)));
      }
    }
  }
  // Arriving ends the guidance: the waypoint is cleared (the panel offers Set waypoint again).
  questDistance();
  if (!questRoute.path.length && !questRoute.arrived) {
    questRoute.arrived = true;
    announce(`You have reached ${questName(questRoute.quest)}.`);
    if (quests.waypoint === questRoute.quest) setWaypoint(0, {quiet: true});
  }
}
// Called on every state update: progress changes reload the list; a new waypoint gets a route.
function questsTick() {
  // The waypoint's name is shown in the top bar: the list is needed even with the panel closed.
  if (current?.questState?.waypoint && !quests.list && !quests.loading) loadQuests();
  questDistance();
  const q = current?.questState;
  if (!q) return;
  const key = `${q.version}:${q.completed}:${q.waypoint}`;
  if (quests.seen !== key) {
    const waypointChanged = quests.seenWaypoint !== q.waypoint;
    quests.seen = key;
    quests.seenWaypoint = q.waypoint;
    quests.waypoint = q.waypoint;
    // (not again for the state the list was just loaded for: it was fetched twice at sign-in)
    if ((sidePanel === 'quests' || quests.list) && quests.loadedKey !== key) loadQuests();
    if (waypointChanged) {
      questRoute = null;
      if (q.waypoint) fetchRoute();
    }
  }
  trimRoute();
}
// Getting started (characters below level 10): five first steps, ticked off as they happen;
// the first quest becomes the waypoint on a new character's first visit.
const START_STEPS = [
  ['talk', 'Talk to someone: click an NPC (a name over a figure)'],
  ['buy', "Buy something in a shop (an NPC's Shop button)"],
  ['weapon', 'Equip a weapon: double-click it in Items'],
  ['kill', 'Defeat a monster: face it and hold Ctrl'],
  ['waypoint', 'Set a quest waypoint and follow the line'],
];
function startState() {
  const key = `odyssey.start.${current?.identity?.name ?? ''}`;
  return {key, data: storage(() => JSON.parse(localStorage.getItem(key) || '{}'), {}) ?? {}};
}
function startDone(step) {
  const s = startState();
  if (s.data[step]) return;
  s.data[step] = 1;
  storage(() => localStorage.setItem(s.key, JSON.stringify(s.data)));
  queueSync();
  if (sidePanel === 'quests') renderSpells();
}
function startSteps() {
  const done = startState().data,
    inv = current?.inventory?.items ?? [];
  const auto = {
    weapon: inv.some(i => i.equipped && [1, 10].includes(catalog.get(i.objectId)?.type)),
    kill: (current?.character?.experience ?? 0) > 0 || (current?.inventory?.level ?? 1) > 1,
    waypoint: quests.waypoint > 0 && quests.waypoint !== autoWaypoint.quest,
  };
  return START_STEPS.map(([k, text]) => ({k, text, done: !!(done[k] || auto[k])}));
}
// (Tried quietly: kept, and announced, once there is a way from here; a starting area that
// must be finished first, such as the tutorial, has none, so it is tried again a minute later.)
let autoWaypoint = {quest: 0, at: 0};
function startTick() {
  if (!current?.identity?.name || (current.inventory?.level ?? 1) >= 10) return;
  const s = startState();
  if (s.data.auto) return;
  if (!quests.list) {
    if (!quests.loading) loadQuests();
    return;
  }
  if (autoWaypoint.quest) {
    if (questRoute?.quest === autoWaypoint.quest && questRoute.path?.length) {
      s.data.auto = 1;
      storage(() => localStorage.setItem(s.key, JSON.stringify(s.data)));
      chat(
        `Your first quest, ${questName(autoWaypoint.quest)}, is set as your waypoint: follow the line on the map. The Quests panel has a getting-started list.`,
        15,
      );
      autoWaypoint = {quest: 0, at: 0};
    } else if (performance.now() - autoWaypoint.at > 8000) {
      if (quests.waypoint === autoWaypoint.quest) setWaypoint(0, {quiet: true});
      autoWaypoint = {quest: 0, at: performance.now() + 52000};
    }
    return;
  }
  if (quests.waypoint || performance.now() < autoWaypoint.at) return;
  const first = quests.list.filter(q => q.located && !q.completed).sort((a, b) => a.minLevel - b.minLevel)[0];
  if (first) {
    autoWaypoint = {quest: first.id, at: performance.now()};
    setWaypoint(first.id, {quiet: true});
  }
}
// A quest's description without its own PK note ("A PK area." / "Not a PK area."): the panel
// says whether it is a PK area on its own line.
const questText = d =>
  String(d ?? '')
    .replace(/\s*(?:It is |This is )?(?:a |not a )?PK area\.?\s*$/i, '')
    .trim();
function renderQuests() {
  const list = $('spell-items'),
    button = $('quest-waypoint');
  $('spell-list-title').textContent = 'Quests';
  if (!quests.list) {
    list.replaceChildren(h('li', {class: 'unsupported'}, 'Loading quests…'));
    button.disabled = true;
    return;
  }
  const level = current?.character?.level ?? current?.inventory?.level ?? 1;
  const steps = (current?.inventory?.level ?? 1) < 10 ? startSteps() : [],
    left = steps.filter(x => !x.done).length;
  const checklist =
    steps.length && left
      ? [
          h(
            'li',
            {class: 'start-list'},
            h('b', {}, `Getting started (${steps.length - left}/${steps.length})`),
            ...steps.map(x => h('div', {class: x.done ? 'done' : ''}, `${x.done ? '✓' : '○'} ${x.text}`)),
          ),
        ]
      : [];
  list.replaceChildren(
    ...checklist,
    ...(quests.list.length
      ? quests.list.map(q =>
          h(
            'li',
            {
              class: `quest${q.completed ? ' done' : ''}${quests.waypoint === q.id ? ' waypoint' : ''}`,
              'aria-selected': String(selectedSpell === `quest:${q.id}`),
              title: questText(q.description),
              onclick: () => {
                selectedSpell = `quest:${q.id}`;
                panelDetail = {
                  title: q.name,
                  body: [
                    questText(q.description),
                    `Recommended level: ${q.minLevel}${level < q.minLevel ? ' (above yours)' : ''}${q.pk ? ' · PK area: other players can attack you there' : ''}`,
                    `Reward: ${q.rewards?.length ? q.rewards.join(', ') : 'none listed'}`,
                    q.completed
                      ? 'Completed.'
                      : q.located
                        ? 'Double-click or Set waypoint to be guided; Guide opens the step-by-step guide.'
                        : 'This quest has no location yet.',
                  ]
                    .filter(Boolean)
                    .join('\n'),
                  icons: q.rewardObjects ?? [],
                };
                renderSpells();
                renderDetails();
              },
              ondblclick: () => {
                if (q.located) setWaypoint(q.id);
              },
            },
            h('span', {class: 'quest-name'}, q.name),
            h(
              'span',
              {class: 'quest-meta'},
              `${q.completed ? '✓ ' : ''}Lv ${q.minLevel}${q.pk ? ' PK' : ''}`,
            ),
            h(
              'span',
              {class: 'quest-reward'},
              q.rewards?.length ? q.rewards.join(' · ') : 'No listed reward',
            ),
          ),
        )
      : [h('li', {class: 'unsupported'}, 'No quests yet.')]),
  );
  const id = Number(String(selectedSpell ?? '').replace('quest:', '')) || 0,
    q = quests.list.find(x => x.id === id);
  const clearing = q && quests.waypoint === q.id;
  button.textContent = clearing ? 'Clear waypoint' : 'Set waypoint';
  button.disabled = !q || (!clearing && !q.located);
  button.onclick = () => {
    canvas.focus();
    setWaypoint(clearing ? 0 : q.id);
  };
  // The step-by-step guide for the selected quest (the site's /quests pages), in a new tab.
  const guide = $('quest-guide');
  guide.hidden = !q;
  if (q) guide.href = `/quests/${q.id}`;
}
// The Party tab: your party's members (health, mana, where they are), with the leader's
// buttons; an invitation to answer; or how to start one.
const partyIds = () =>
  new Set((current?.party?.members ?? []).map(m => m.id).filter(id => id !== current?.self));
// The players to mark on the maps: those in sight, and party members on this map out of sight.
function mapPlayers() {
  const seen = current?.players ?? [],
    ids = new Set(seen.map(p => p.id));
  return [
    ...seen,
    ...(current?.party?.members ?? [])
      .filter(m => m.id !== current.self && !ids.has(m.id) && m.mapId === current.state.mapId && !m.dead)
      .map(m => ({id: m.id, name: m.name, x: m.x, y: m.y})),
  ];
}
const party = (action, more = {}) => command('/api/party', {action, ...more});
function renderParty() {
  const p = current?.party,
    list = $('spell-items'),
    actions = $('party-actions');
  $('spell-list-title').textContent = p?.members?.length ? `Party (${p.members.length}/10)` : 'Party';
  if (!p?.members?.length) {
    list.replaceChildren(
      h(
        'li',
        {class: 'party-empty'},
        p?.invite
          ? `${p.invite.from} has invited you to their party.`
          : 'You are not in a party.\nClick a player and choose Invite to party, or type /party invite name.\nMembers share experience from monsters killed on the same map and have their own chat (/p).',
      ),
    );
    actions.replaceChildren(
      ...(p?.invite
        ? [
            h('button', {type: 'button', disabled: busy, onclick: () => party('join')}, 'Join'),
            h('button', {type: 'button', disabled: busy, onclick: () => party('decline')}, 'Decline'),
          ]
        : []),
    );
    return;
  }
  const lead = p.leader === current.self,
    bar = (cls, v, max) =>
      h(
        'div',
        {class: `party-bar ${cls}`},
        h('i', {style: `width:${max > 0 ? Math.round(100 * Math.max(0, Math.min(1, v / max))) : 0}%`}),
      );
  list.replaceChildren(
    ...p.members.map(m =>
      h(
        'li',
        {
          class: `party-row${m.dead ? ' dead' : ''}`,
          title: `${m.name}: ${m.hp}/${m.maxHp} HP, ${m.mana}/${m.maxMana} mana`,
        },
        h(
          'div',
          {class: 'who'},
          h('b', {}, `${m.id === p.leader ? '★ ' : ''}${m.name}${m.id === current.self ? ' (you)' : ''}`),
          h('span', {}, `Lv ${m.level}`),
        ),
        bar('hp', m.hp, m.maxHp),
        bar('mp', m.mana, m.maxMana),
        h(
          'div',
          {class: 'where'},
          m.dead
            ? 'Dead'
            : m.mapId === current.state.mapId
              ? `Here · ${m.x}, ${m.y}`
              : m.map || `Map ${m.mapId}`,
        ),
        lead && m.id !== current.self
          ? h(
              'div',
              {class: 'row-buttons'},
              h(
                'button',
                {type: 'button', disabled: busy, onclick: () => party('leader', {playerId: m.id})},
                'Make leader',
              ),
              h(
                'button',
                {type: 'button', disabled: busy, onclick: () => party('boot', {playerId: m.id})},
                'Remove',
              ),
            )
          : null,
      ),
    ),
  );
  // The loot rule (the leader switches it) and the leader's waypoint for the others to follow.
  const loot = p.loot === 'turns',
    leaderQuest = p.waypoint > 0 && !lead && quests.waypoint !== p.waypoint ? p.waypoint : 0;
  actions.replaceChildren(
    ...[
      lead
        ? h(
            'button',
            {
              type: 'button',
              disabled: busy,
              title: "Free for all, or each kill's drop held for the next member in turn",
              onclick: () => party('loot', {text: loot ? 'free' : 'turns'}),
            },
            loot ? 'Loot: taking turns' : 'Loot: free for all',
          )
        : h('span', {class: 'fine'}, loot ? 'Loot: taking turns' : 'Loot: free for all'),
      leaderQuest
        ? h(
            'button',
            {type: 'button', disabled: busy, onclick: () => setWaypoint(leaderQuest)},
            `Follow the leader's waypoint (${questName(leaderQuest)})`,
          )
        : null,
      lead ? h('button', {type: 'button', disabled: busy, onclick: () => party('roll')}, 'Roll dice') : null,
      h(
        'button',
        {
          type: 'button',
          disabled: busy,
          onclick: () => {
            const i = $('chat-input');
            i.value = '/p ';
            i.focus();
          },
        },
        'Party chat',
      ),
      h('button', {type: 'button', disabled: busy, onclick: () => party('leave')}, 'Leave'),
    ].filter(Boolean),
  );
}
function renderSpells() {
  const view = current?.spells,
    list = $('spell-items');
  $('spell-hint').hidden = ['quests', 'party'].includes(sidePanel);
  $('quest-actions').hidden = sidePanel !== 'quests';
  $('party-actions').hidden = sidePanel !== 'party';
  if (sidePanel === 'quests') return renderQuests();
  if (sidePanel === 'party') return renderParty();
  $('spell-list-title').textContent = sidePanel === 'skills' ? 'Skills' : 'Magic';
  const spells = view?.spells ?? [];
  const key = Object.fromEntries(Object.entries(prefs.hotkeys).map(([k, v]) => [v, slotKey(k)]));
  if (sidePanel === 'skills') {
    list.replaceChildren(
      ...(current?.skills ?? []).map(s =>
        levelRow(
          {
            id: `skill:${s.id}`,
            name: s.name,
            label: `${s.name} - Level ${s.level}`,
            level: s.level,
            experience: s.experience,
            next: s.next,
            title: s.description,
            info: `Level ${s.level}\n${s.description}\nSelect it, then press a hotbar key to put this skill on the hotbar.`,
            use: () => useSkill(s.id),
          },
          key,
        ),
      ),
    );
    return;
  }
  // The spell's name only: magic levels (DrawMagicList's "Name - Level: n" and its bar) are never
  // raised or used (no script gives magic experience), so they are not shown.
  list.replaceChildren(
    ...(spells.length
      ? spells.map(s =>
          levelRow(
            {
              id: s.id,
              name: s.name,
              label: s.name,
              bar: false,
              unsupported: !s.supported,
              title: `${s.description}${s.supported ? '' : ' (this spell has no effect, as in the original)'}`,
              info: `Needs character level ${s.level}\n${s.description}${s.supported ? '' : '\nThis spell has no effect (it had no script in the original either).'}\nSelect it, then press a hotbar key to put this spell on the hotbar.`,
              use: () => cast(s.id),
            },
            key,
          ),
        )
      : [
          h('li', {class: 'unsupported'}, current?.character ? 'No abilities yet.' : 'Choose a class first.'),
        ]),
  );
}
// DrawSkillsList / DrawMagicList row: the label over the experience bar (stats
// art, 150x12) with "percent% experience/next" on it. Skill hotkeys are "skill:<n>".
function levelRow(
  {id, label, name, level = 0, experience = 0, next = 0, title, info, use, unsupported = false, bar = true},
  key,
) {
  const percent = level > 0 && next > 0 ? Math.min(1, experience / next) : 0;
  const rest = h('span', {class: 'skill-rest'});
  rest.style.width = `${(1 - percent) * 100}%`;
  return h(
    'li',
    {
      class: unsupported ? 'skill unsupported' : 'skill',
      'aria-selected': String(selectedSpell === id),
      title,
      onclick: () => {
        selectedSpell = id;
        panelDetail = {title: name ?? label, body: info};
        renderSpells();
        renderDetails();
      },
      ondblclick: use,
    },
    h('span', {}, label),
    key[id] ? h('kbd', {}, key[id]) : null,
    bar
      ? h(
          'span',
          {class: 'skill-bar'},
          rest,
          h('span', {class: 'skill-text'}, `${Math.floor(percent * 100)}% ${experience}/${next}`),
        )
      : null,
  );
}
function useSkill(n) {
  if (current) command('/api/skill', {skillId: n});
}
function context() {
  return {
    current,
    catalog,
    objects: sheets?.objects,
    selected: selectedSlot,
    busy: !ready || busy,
    act: command,
    guildList,
    guildRanking,
    refreshList: refreshGuilds,
    sources: id =>
      sourcesOf(id, () => {
        if (openWindow) renderWindow();
      }),
  };
}
// Level up: a summary of what changed (health, energy and mana; gear you carry that you can
// now use; spells that are now learnable; quests now at your level).
let levelSeen = null,
  levelUp = null;
function levelTick() {
  const level = current?.inventory?.level,
    s = current?.state;
  if (!Number.isInteger(level) || !s) return;
  const was = levelSeen;
  levelSeen = {level, maxHp: s.maxHp, maxEnergy: s.maxEnergy, maxMana: s.maxMana};
  if (!was || level <= was.level) return;
  const within = v => Number.isFinite(v) && v > was.level && v <= level;
  const gear = (current.inventory?.items ?? [])
    .map(i => catalog.get(i.objectId))
    .filter(o => o && within(o.levelRequired))
    .map(o => o.name);
  const spells = (current.spells?.spells ?? []).filter(x => within(x.level)).map(x => x.name);
  levelUp = {
    from: was.level,
    level,
    gains: [
      ['Health', s.maxHp - was.maxHp],
      ['Energy', s.maxEnergy - was.maxEnergy],
      ['Mana', s.maxMana - was.maxMana],
    ].filter(([, v]) => v > 0),
    gear: [...new Set(gear)],
    spells,
    quests: (quests.list ?? []).filter(q => within(q.minLevel)).map(q => `${q.name} (level ${q.minLevel})`),
  };
  if (!quests.list) loadQuests();
  showWindow('levelup');
}
function renderLevelUp(root) {
  const u = levelUp;
  if (!u) {
    root.replaceChildren();
    return;
  }
  const list = (title, items) =>
    items.length
      ? [h('h3', {}, title), h('ul', {class: 'levelup-list'}, ...items.map(t => h('li', {}, t)))]
      : [];
  root.replaceChildren(
    h('p', {class: 'levelup-big'}, `You are now level ${u.level}!`),
    h(
      'div',
      {class: 'levelup-gains'},
      ...u.gains.map(([k, v]) => h('span', {}, h('b', {}, `+${v}`), ` ${k}`)),
    ),
    ...list('You can now use', u.gear),
    ...list('New spells to learn', u.spells),
    ...list('Quests now at your level', u.quests),
    h('p', {class: 'fine'}, 'Train your statistics and see your character in Stats.'),
  );
}
// Session stats (since logging in) and the combat log (chat's Combat tab).
const session0 = {at: performance.now(), xp: 0, kills: 0, dealt: 0, taken: 0, gold: null, goldNow: 0};
function combatLine(text) {
  chat(text, 7, {kind: 'combat'});
}
function sessionTrack(previous, data) {
  const c = data.character,
    pc = previous?.character,
    lv = data.inventory?.level,
    plv = previous?.inventory?.level;
  if (c && pc) {
    if (lv > plv) session0.xp += Math.max(0, nextLevelXp(plv) - pc.experience) + c.experience;
    else if (c.experience > pc.experience) session0.xp += c.experience - pc.experience;
  }
  const gold = (data.inventory?.items ?? [])
    .filter(i => i.objectId === MONEY)
    .reduce((n, i) => n + (i.value ?? 0), 0);
  if (session0.gold === null) session0.gold = gold;
  session0.goldNow = gold;
  if (previous && previous.state.hp > data.state.hp) session0.taken += previous.state.hp - data.state.hp;
  // Your own blows (the attack's result): hit, miss or kill.
  // (Each update starts as event 'state'; an attack's result names its own event once.)
  if (['hit', 'miss', 'kill'].includes(data.event)) {
    const who = lastTarget ? `the ${lastTarget}` : 'it';
    if (data.event === 'miss') combatLine(`You miss ${who}.`);
    else if (Number.isInteger(data.damage)) {
      session0.dealt += data.damage;
      combatLine(`You hit ${who} for ${data.damage}.`);
    }
    if (data.event === 'kill') {
      session0.kills++;
      combatLine(`You defeat ${who}!`);
    }
  }
}
function renderSession(root) {
  const hours = Math.max(1 / 60, (performance.now() - session0.at) / 3600000),
    gold = session0.goldNow - (session0.gold ?? 0);
  const row = (k, v) => [h('dt', {}, k), h('dd', {}, v)];
  root.replaceChildren(
    h(
      'dl',
      {class: 'stat-grid'},
      ...row('Playing for', `${Math.floor(hours)}h ${Math.round((hours * 60) % 60)}m`),
      ...row(
        'Experience',
        `${session0.xp.toLocaleString()} (${Math.round(session0.xp / hours).toLocaleString()} an hour)`,
      ),
      ...row('Monsters defeated', `${session0.kills} (${Math.round(session0.kills / hours)} an hour)`),
      ...row('Damage dealt', session0.dealt.toLocaleString()),
      ...row('Damage taken', session0.taken.toLocaleString()),
      ...row('Gold carried', `${gold >= 0 ? '+' : ''}${gold.toLocaleString()}`),
    ),
    h(
      'p',
      {class: 'fine'},
      "Since you logged in on this page. Your blows and the monsters' are in chat's Combat tab.",
    ),
  );
}
$('open-stats-session').addEventListener('click', () => showWindow('session'));
// The monster book: what you have killed, from the server (/api/bestiary), when it opens.
let book = null;
async function openBook() {
  book = null;
  showWindow('book');
  try {
    book = await api('/api/bestiary');
  } catch (error) {
    book = {error: error.message};
  }
  if (openWindow === 'book') renderWindow();
}
// How long a monster takes to come back, and when anyone last defeated it.
const ago = ms =>
  ms < 90000
    ? 'just now'
    : ms < 5400000
      ? `${Math.round(ms / 60000)} minutes ago`
      : `${Math.round(ms / 3600000)} hours ago`;
function respawnText(m) {
  // The usual quick return goes unsaid; only the exceptions are worth a line.
  const back =
    m.respawn == null
      ? 'Returns only through an event or a script (see World events)'
      : m.respawn < 60
        ? ''
        : `Returns in about ${Math.round(m.respawn / 60)} minute${Math.round(m.respawn / 60) === 1 ? '' : 's'} while someone is near`;
  const last = m.lastDefeated == null ? '' : `Last defeated ${ago(m.lastDefeated)}`;
  return [back, last].filter(Boolean).join(' · ');
}
// World events (game/world/events.mjs): the next one beside the clock, all of them in a window.
function renderNextEvent() {
  const e = current?.nextEvent,
    el = $('next-event');
  el.hidden = !e;
  if (!e) return;
  const others = e.alsoOpen ?? [],
    names = [e.name, ...others];
  el.textContent = e.open
    ? names.length > 1
      ? `⚔ ${names.slice(0, 2).join(', ')}${names.length > 2 ? ` +${names.length - 2}` : ''} open`
      : `⚔ ${e.name}: open${e.minutes ? ` (${e.minutes}m)` : ''}`
    : `⚔ ${e.name} in ${e.minutes}m`;
  el.classList.toggle('open', !!e.open);
  el.title = `${e.name}: ${e.text}${others.length ? ` Also open: ${others.join(', ')}.` : ''} (click for all world events)`;
}
let worldEventList = null;
async function openEvents() {
  worldEventList = null;
  showWindow('events');
  try {
    worldEventList = await api('/api/world-events');
  } catch (error) {
    worldEventList = {error: error.message};
  }
  if (openWindow === 'events') renderWindow();
}
function renderEvents(root) {
  if (!worldEventList) {
    root.replaceChildren(h('p', {class: 'fine'}, 'Reading the notices…'));
    return;
  }
  if (worldEventList.error) {
    root.replaceChildren(h('p', {class: 'fine'}, worldEventList.error));
    return;
  }
  root.replaceChildren(
    h(
      'p',
      {class: 'fine'},
      'Carnage opens at every nightfall and ToF Run at dawn (a world day lasts 48 minutes). Bosses return on their own timers.',
    ),
    h(
      'ul',
      {class: 'event-list'},
      ...worldEventList.events.map(e =>
        h('li', {class: e.open ? 'open' : ''}, h('b', {}, e.name), ' — ', e.text),
      ),
    ),
  );
}
$('next-event').addEventListener('click', openEvents);
// Bounties (game/players/bounties.mjs): three daily and one weekly; claimed here.
let bountyList = null;
async function openBounties() {
  bountyList = null;
  showWindow('bounties');
  try {
    bountyList = await api('/api/bounties');
  } catch (error) {
    bountyList = {error: error.message};
  }
  if (openWindow === 'bounties') renderWindow();
}
async function claimBounty(key) {
  await command('/api/bounties', {action: 'claim', key});
  try {
    bountyList = await api('/api/bounties');
  } catch {}
  if (openWindow === 'bounties') renderWindow();
}
function renderBounties(root) {
  if (!bountyList) {
    root.replaceChildren(h('p', {class: 'fine'}, 'Reading the bounty board…'));
    return;
  }
  if (bountyList.error) {
    root.replaceChildren(h('p', {class: 'fine'}, bountyList.error));
    return;
  }
  const hours = Math.max(1, Math.round(bountyList.resetsIn / 3600000));
  const card = b => {
    const cv = h('canvas', {width: 32, height: 32, class: 'book-sprite'});
    if (sheets && b.monster.sprite > 0) {
      const x = cv.getContext('2d');
      x.imageSmoothingEnabled = false;
      x.drawImage(sheets.sprites, 96, (b.monster.sprite - 1) * 32, 32, 32, 0, 0, 32, 32);
    }
    const done = b.kills >= b.count,
      pct = Math.floor((b.kills * 100) / b.count);
    return h(
      'li',
      {class: `book-card bounty${b.claimed ? ' claimed' : ''}`},
      cv,
      h(
        'div',
        {class: 'grow'},
        h(
          'b',
          {},
          `${b.period === 'weekly' ? 'Weekly' : `Daily (${b.tier})`}: defeat ${b.count} ${b.monster.name}`,
        ),
        goalBar(pct),
        h(
          'div',
          {class: 'fine'},
          `${b.kills} / ${b.count} · reward ${b.reward.gold.toLocaleString()} gold and ${b.reward.experience.toLocaleString()} experience`,
        ),
        b.claimed
          ? h('div', {class: 'fine'}, 'Claimed ✓')
          : h(
              'button',
              {type: 'button', disabled: !done || busy, onclick: () => claimBounty(b.key)},
              done ? 'Claim reward' : 'Not finished',
            ),
      ),
    );
  };
  root.replaceChildren(
    h(
      'p',
      {class: 'fine'},
      `The same bounties for everyone. Kills you share with your party count too. New daily bounties in about ${hours} hour${hours === 1 ? '' : 's'} (midnight UTC); the weekly one changes on Monday.`,
    ),
    h('ul', {class: 'book-list'}, ...bountyList.bounties.map(card)),
  );
}
function renderBook(root) {
  if (!book) {
    root.replaceChildren(h('p', {class: 'fine'}, 'Opening the book…'));
    return;
  }
  if (book.error) {
    root.replaceChildren(h('p', {class: 'fine'}, book.error));
    return;
  }
  const cards = book.monsters.map(m => {
    const cv = h('canvas', {width: 32, height: 32, class: 'book-sprite'});
    if (sheets) {
      const x = cv.getContext('2d');
      x.imageSmoothingEnabled = false;
      x.drawImage(sheets.sprites, 96, (m.sprite - 1) * 32, 32, 32, 0, 0, 32, 32);
    }
    const [word, color] = DANGER[m.danger] ?? DANGER[2];
    return h(
      'li',
      {class: 'book-card'},
      cv,
      h(
        'div',
        {},
        h('b', {style: `color:${color}`}, m.name),
        h(
          'div',
          {class: 'fine'},
          `${word} · ${m.hp} HP · ${m.experience.toLocaleString()} experience · killed ${m.kills.toLocaleString()}`,
        ),
        m.homes.length ? h('div', {}, `Lives in: ${m.homes.join(', ')}`) : null,
        h(
          'div',
          {},
          m.drops
            ? m.drops.length
              ? `Drops: ${m.drops.join(', ')}`
              : 'Drops nothing'
            : `Kill ${10 - m.kills} more to learn what it drops`,
        ),
        respawnText(m) ? h('div', {class: 'fine'}, respawnText(m)) : null,
      ),
    );
  });
  root.replaceChildren(
    h(
      'p',
      {class: 'fine'},
      `${book.monsters.length} of ${book.known} kinds of monster killed. Danger is for you as you are now.`,
    ),
    cards.length
      ? h('ul', {class: 'book-list'}, ...cards)
      : h('p', {}, 'Nothing yet: defeat a monster and it is written here.'),
  );
}
// Clicking a player: the inspect window (their class, level, guild, what they wear, their
// description and what CLICKPLAYER said).
let inspected = null;
async function inspectPlayer(id) {
  const r = await command('/api/look', {playerId: id});
  if (r?.inspection) {
    inspected = r.inspection;
    if (openWindow === 'inspect') renderWindow();
    else showWindow('inspect');
  }
}
// The NPC bar at the top of an NPC's windows: the NPC in range, what they last said (their
// greeting until you talk), and Talk, which has them say their lines one after another.
let npcChat = {npc: null, text: ''};
function nearNpc() {
  if (!current?.map) return null;
  const n = npcNear(current.map, current.state.x, current.state.y);
  return n ? (current.npcs?.find(c => c.id === n.id) ?? null) : null;
}
function renderNpcBar() {
  for (const bar of document.querySelectorAll('.window:not([hidden]) .npc-bar')) {
    const n = nearNpc();
    bar.hidden = !n;
    if (!n) {
      bar.replaceChildren();
      continue;
    }
    const text = npcChat.npc === n.id ? npcChat.text : n.greeting;
    // (replaceChildren writes a null out as the text "null": only real elements go in.)
    bar.replaceChildren(
      ...[
        h('div', {class: 'npc-said'}, h('b', {}, n.name), text ? h('span', {}, ` “${text}”`) : null),
        n.talk > 0
          ? h(
              'button',
              {type: 'button', class: 'npc-talk-button', disabled: busy, onclick: talkToNpc},
              'Talk',
            )
          : null,
      ].filter(Boolean),
    );
  }
  if (openWindow === 'npc') {
    const n = nearNpc();
    $('npc-title').textContent = n?.name ?? 'Talk';
    if (!n) closeWindow();
  }
}
async function talkToNpc() {
  const r = await command('/api/npc', {action: 'talk'});
  if (r?.npcLine) {
    npcChat = {npc: r.npcLine.npc, text: r.npcLine.text};
    renderNpcBar();
  }
}
function renderWindow() {
  if (!openWindow || !current) return;
  renderNpcBar();
  const c = context();
  ({
    trade: () => renderTrade($('trade-body'), c),
    sell: () => renderSell($('sell-body'), c),
    bank: () => renderBank($('bank-body'), c),
    repair: () => renderRepair($('repair-body'), c),
    guilds: () => renderGuilds($('guilds-body'), c),
    inspect: () => renderInspect($('inspect-body'), inspected, c),
    levelup: () => renderLevelUp($('levelup-body')),
    book: () => renderBook($('book-body')),
    bounties: () => renderBounties($('bounties-body')),
    events: () => renderEvents($('events-body')),
    session: () => renderSession($('session-body')),
    options: renderOptions,
    worldmap: drawWorld,
  })[openWindow]?.();
}
function renderOptions() {
  if (current?.account && !renderOptions.emailLoaded) {
    renderOptions.emailLoaded = true;
    loadEmail();
  }
  $('options-account').textContent = current?.account ? `Logged in as ${current.account.username}.` : '';
  // Password managers match the password forms to the account by this hidden field.
  for (const u of document.querySelectorAll('.account-username')) u.value = current?.account?.username ?? '';
  $('opt-broadcasts').checked = prefs.broadcasts;
  $('opt-names').checked = prefs.names;
  for (const [id, key] of [
    ['opt-sound-volume', 'soundVolume'],
    ['opt-music-volume', 'musicVolume'],
  ]) {
    $(id).value = String(prefs[key]);
    $(`${id}-value`).textContent = `${prefs[key]}%`;
  }
  $('dev-tools').hidden = !DEV;
  $('opt-lighting').checked = prefs.lighting;
  $('opt-footsteps').checked = prefs.footsteps !== false;
  for (const [key] of FX_LABELS) {
    const b = $(`opt-fx-${key}`);
    if (b) b.checked = !!prefs.fx[key];
  }
  $('opt-damage-numbers').checked = prefs.damageNumbers;
  $('opt-chat-times').checked = !!prefs.chatTimes;
  $('opt-chat-24h').checked = !!prefs.chat24h;
  $('opt-chat-seconds').checked = !!prefs.chatSeconds;
  renderKeys();
}
// Key rebinding: click an action's key, then press the new one. A key already bound to
// another action moves here (that action takes this one's old key).
let rebinding = null;
// The key a binding names, the same with Shift held (Shift+1 types '!'): digits by the physical
// key, anything else by its character (lower case). Shift runs, so a hotbar key pressed
// while running must still match.
function keyOf(e) {
  const m = /^(?:Digit|Numpad)(\d)$/.exec(e.code ?? '');
  return m ? m[1] : e.key.toLowerCase();
} // letters by character: Shift only capitalises them, and AZERTY's A key is code KeyQ
const keyName = k =>
  ({' ': 'Space', enter: 'Enter', control: 'Ctrl', alt: 'Alt', "'": "' (quote)", ';': '; (semicolon)'})[k] ??
  (k.length === 1 ? k.toUpperCase() : k);
function renderKeys() {
  $('key-list').replaceChildren(
    ...Object.keys(KEY_DEFAULTS).flatMap(a => [
      h('span', {}, KEY_LABELS[a]),
      h(
        'button',
        {
          type: 'button',
          class: `key-button${rebinding === a ? ' listening' : ''}`,
          'aria-label': `${KEY_LABELS[a]}: ${keyName(prefs.keys[a])}. Click to change.`,
          onclick: () => {
            rebinding = rebinding === a ? null : a;
            renderKeys();
          },
        },
        rebinding === a ? 'Press a key…' : keyName(prefs.keys[a]),
      ),
    ]),
  );
}
addEventListener(
  'keydown',
  e => {
    if (!rebinding) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const action = rebinding;
    rebinding = null;
    if (e.key !== 'Escape') {
      const k = e.key.toLowerCase(),
        reserved = [
          'arrowup',
          'arrowdown',
          'arrowleft',
          'arrowright',
          'shift',
          'meta',
          'tab',
          'escape',
          'pageup',
          'pagedown',
        ];
      if (reserved.includes(k) || /^f([1-9]|1[0-2])$/.test(k))
        announce(`${keyName(e.key)} is used by the game already.`, true);
      else {
        const other = Object.keys(prefs.keys).find(a => a !== action && prefs.keys[a] === k);
        if (other) prefs.keys[other] = prefs.keys[action];
        prefs.keys[action] = k;
        savePrefs();
        refresh();
      }
    }
    renderKeys();
  },
  true,
);
$('keys-reset').addEventListener('click', () => {
  prefs.keys = {...KEY_DEFAULTS};
  savePrefs();
  renderKeys();
  refresh();
});
// Chat tabs: All, or one kind of line (the log keeps everything).
for (const b of document.querySelectorAll('[data-chat-tab]'))
  b.addEventListener('click', () => {
    for (const o of document.querySelectorAll('[data-chat-tab]')) o.classList.toggle('active', o === b);
    const log = $('chat-log');
    log.dataset.tab = b.dataset.chatTab;
    log.scrollTop = log.scrollHeight;
    canvas.focus();
  });
$('opt-chat-times').addEventListener('change', e => {
  prefs.chatTimes = e.target.checked;
  savePrefs();
  $('chat-log').classList.toggle('times', prefs.chatTimes);
});
for (const [id, key] of [
  ['opt-chat-24h', 'chat24h'],
  ['opt-chat-seconds', 'chatSeconds'],
])
  $(id).addEventListener('change', e => {
    prefs[key] = e.target.checked;
    savePrefs();
    retimeChat();
  });
$('chat-log').classList.toggle('times', !!prefs.chatTimes);
for (const [id, key] of [['opt-damage-numbers', 'damageNumbers']])
  $(id).addEventListener('change', e => {
    prefs[key] = e.target.checked;
    savePrefs();
  });
// The login screen's welcome: players online, the message of the day, what's new.
async function loadWelcome() {
  try {
    const r = await fetch('/api/welcome', {headers: {Accept: 'application/json'}}).then(r => r.json());
    $('welcome-online').textContent =
      r.online === 1 ? '1 player is online now.' : `${r.online} players are online now.`;
    $('welcome-motd').textContent = r.motd || '';
    $('welcome-motd').hidden = !r.motd;
    $('welcome-news').replaceChildren(
      ...(r.news ?? []).map(n => h('li', {}, h('time', {}, n.date), ' ', n.text)),
    );
    $('login-news').hidden = false;
    newsItems = r.news ?? [];
  } catch {}
}
// News not seen yet, in the chat when entering the game (each item once; a saved session skips
// the sign-in screen and its What's new list).
let newsItems = [];
function showNews() {
  const unseen = newsItems.filter(n => !(prefs.newsSeenList ?? []).includes(`${n.date}|${n.text}`));
  if (!unseen.length) return;
  chat('What’s new:', 14);
  for (const n of unseen.slice(0, 6)) chat(`• ${n.text}`, 11);
  prefs.newsSeenList = [
    ...new Set([...(prefs.newsSeenList ?? []), ...newsItems.map(n => `${n.date}|${n.text}`)]),
  ].slice(-50);
  savePrefs();
}
loadWelcome();
// Character creation: each class's part, its starting and highest health/energy/mana, and a
// larger picture of the character as chosen.
const CLASS_ROLE = {
  1: 'Front-line fighter: the most health, strong in melee.',
  2: 'Spellcaster: the most mana and magic, but fragile.',
  3: 'Quick and nimble: the most energy for running and skills.',
  4: 'Healer and helper: balanced health and mana, holy magic.',
};
function renderCreator() {
  const need = current && (!current.character || !current.appearance || !current.identity?.name);
  $('creator').hidden = !need;
  if (!need) return;
  const hasClass = !!current.character;
  $('creator-class').hidden = hasClass;
  $('creator-gender').hidden = !!current.appearance;
  $('identity-form').hidden = !!current.identity?.name;
  const classId = current.character?.classId ?? creatorChoice.classId;
  if (!hasClass)
    $('class-grid').replaceChildren(
      ...characterConfig.classes.map(c => {
        const cv = h('canvas', {width: 32, height: 32});
        cv.getContext('2d').drawImage(sheets.sprites, 96, (c.id * 2 - 2) * 32, 32, 32, 0, 0, 32, 32);
        return h(
          'button',
          {
            type: 'button',
            class: 'class-card',
            'aria-pressed': String(creatorChoice.classId === c.id),
            onclick: () => {
              creatorChoice.classId = c.id;
              renderCreator();
            },
          },
          cv,
          h('b', {}, c.name),
          h('span', {class: 'class-role'}, CLASS_ROLE[c.id] ?? ''),
          h('small', {}, `Start: HP ${c.StartHP} · EN ${c.StartEnergy} · MP ${c.StartMana}`),
          h('small', {}, `Up to: HP ${c.MaxHP} · EN ${c.MaxEnergy} · MP ${c.MaxMana}`),
        );
      }),
    );
  if (!current.appearance)
    $('gender-grid').replaceChildren(
      ...[
        [0, 'Male'],
        [1, 'Female'],
      ].map(([g, n]) => {
        const cv = h('canvas', {width: 32, height: 32});
        if (classId)
          cv.getContext('2d').drawImage(sheets.sprites, 96, (classId * 2 + g - 2) * 32, 32, 32, 0, 0, 32, 32);
        return h(
          'button',
          {
            type: 'button',
            'aria-pressed': String(creatorChoice.gender === g),
            onclick: () => {
              creatorChoice.gender = g;
              renderCreator();
            },
          },
          cv,
          n,
        );
      }),
    );
  // The chosen character, larger.
  const pv = $('creator-preview'),
    pc = pv.getContext('2d'),
    g = current.appearance?.gender ?? creatorChoice.gender ?? 0;
  pc.clearRect(0, 0, 64, 64);
  pc.imageSmoothingEnabled = false;
  if (classId && sheets) pc.drawImage(sheets.sprites, 96, (classId * 2 + g - 2) * 32, 32, 32, 0, 0, 64, 64);
  $('creator-preview-label').textContent = classId
    ? `${characterConfig.classes.find(c => c.id === classId)?.name ?? ''}${creatorChoice.gender !== null || current.appearance ? ` · ${g ? 'Female' : 'Male'}` : ''}`
    : 'Choose a class';
  const blocked =
    !ready ||
    busy ||
    (!hasClass && !creatorChoice.classId) ||
    (!current.appearance && creatorChoice.gender === null);
  $('identity-submit').disabled = blocked && !current.identity?.name;
  if (current.identity?.name && (!hasClass || !current.appearance)) {
    // Name already chosen but class/appearance unfinished: offer a plain confirm button.
    let go = $('creator-go');
    if (!go) {
      go = h(
        'button',
        {id: 'creator-go', type: 'button', class: 'primary', onclick: finishCreator},
        'Continue',
      );
      $('creator-status').before(h('div', {class: 'button-row'}, go));
    }
    go.disabled = blocked;
  }
}
// Every server update calls refresh(); most updates are other players and monsters
// moving, which change none of these panels. Each panel redraws only when what it
// shows changed (the HUD canvases, spell list and open window cost far more than this
// comparison).
function changed(panel, value) {
  const key = JSON.stringify(value);
  if (shown[panel] === key) return false;
  shown[panel] = key;
  return true;
}
function volatileFree() {
  const {
    map,
    combat,
    players,
    floatTexts,
    visualEffects,
    monsterAttacks,
    actorActions,
    projectiles,
    projectileEffect,
    moveStep,
    revision,
    state,
    ...rest
  } = current;
  return {...rest, state: {...state, x: undefined, y: undefined, direction: undefined}};
}
function refresh() {
  if (!current) return;
  const s = current.state;
  if (
    changed('hud', [
      s.hp,
      s.maxHp,
      s.mana,
      s.maxMana,
      s.energy,
      s.maxEnergy,
      current.character,
      current.inventory,
      selectedSlot,
      sidePanel,
      panelDetail,
      prefs.keys,
      current.groundItems?.filter(i => i.x === s.x && i.y === s.y),
    ])
  )
    renderHud();
  renderLights();
  renderCreator();
  questsTick();
  if (
    changed('card', [
      current.identity?.name,
      current.character,
      current.inventory,
      current.state.mapId,
      current.state.x,
      current.state.y,
      current.guild?.guild?.name,
      selectedSlot,
    ])
  )
    renderCard();
  if (changed('hotbar', [prefs.hotkeys, current.spells, current.skills])) renderHotbar();
  $('spell-list').hidden = ['inventory', 'stats'].includes(sidePanel);
  $('inventory').hidden = sidePanel !== 'inventory';
  $('stats-panel').hidden = sidePanel !== 'stats';
  document.querySelector('.side-panel').classList.toggle('stats', sidePanel === 'stats');
  if (
    sidePanel === 'stats' &&
    changed('statsPanel', [
      current.character,
      current.state,
      current.identity?.name,
      current.guild,
      current.zone,
    ])
  )
    renderStats($('stats-panel'), {current, config: characterConfig});
  if (
    changed('services', [
      current.shop,
      current.bank,
      current.repair,
      current.npcs,
      current.state.x,
      current.state.y,
    ])
  )
    renderServices();
  if (changed('clock', [current.clock])) renderClock();
  if (changed('nextEvent', [current.nextEvent])) renderNextEvent();
  document.querySelector('.side-panel').classList.toggle('lists', sidePanel !== 'inventory');
  document.querySelector('.side-panel').classList.toggle('quests', sidePanel === 'quests');
  if (
    !['inventory', 'stats'].includes(sidePanel) &&
    changed('spells', [
      sidePanel,
      current.spells,
      current.skills,
      selectedSpell,
      prefs.hotkeys,
      sidePanel === 'party'
        ? [current.party, current.self, busy, quests.waypoint]
        : sidePanel === 'quests'
          ? [current.inventory, current.character?.experience, quests.waypoint]
          : null,
    ])
  )
    renderSpells();
  if (
    openWindow &&
    changed('window', [
      openWindow,
      busy,
      selectedSlot,
      guildList,
      guildRanking,
      prefs,
      nearNpc()?.id,
      npcChat,
      inspected,
      volatileFree(),
    ])
  )
    renderWindow();
  $('death-banner').hidden = !(current.state.hp <= 0 || current.death);
  trackHp();
  deathCountdown();
  renderDeathDetail();
  exploreTick();
  levelTick();
  startTick();
  syncLoad();
  $('touch-pad').hidden = !coarse || $('game-screen').hidden;
  $('touch-actions').hidden = $('touch-pad').hidden;
}

/* ------------------------------------------------------------------ windows */
const NEEDS = {
  trade: c => (c.shop ? null : 'There is not a store here!'),
  sell: c => (c.shop?.npc?.flags & 4 ? null : 'You cannot sell items here!'),
  bank: c => (c.bank ? null : 'This is not a bank!'),
  repair: c => (c.repair ? null : 'You cannot repair items here!'),
};
function showWindow(name) {
  if (['trade', 'sell', 'bank', 'repair', 'npc'].includes(name)) startDone('talk');
  if (!current) return;
  const problem = NEEDS[name]?.(current);
  if (problem) {
    announce(problem);
    return;
  }
  closeWindow(false);
  openWindow = name;
  $(`window-${name}`).hidden = false;
  if (name === 'guilds') refreshGuilds();
  refresh();
}
function closeWindow(redraw = true) {
  for (const w of document.querySelectorAll('.window[data-window]')) w.hidden = true;
  openWindow = null;
  delete shown.window;
  $('amount-prompt').hidden = true;
  if (redraw) refresh();
}
async function refreshGuilds() {
  try {
    const [l, r] = await Promise.all([api('/api/guilds'), api('/api/guild-ranking').catch(() => null)]);
    guildList = l.guilds ?? [];
    guildRanking = r;
    renderWindow();
  } catch {}
}
for (const b of document.querySelectorAll('.menu-button'))
  b.addEventListener('click', () => {
    const m = b.dataset.menu;
    // Side panels: focus goes back to the game so the arrow keys keep moving the player
    // (movement ignores keys while a button has focus).
    if (['inventory', 'magic', 'skills', 'quests', 'party', 'stats'].includes(m)) {
      if (sidePanel !== m) {
        selectedSpell = null;
        panelDetail = null;
      }
      sidePanel = m;
      if (m === 'quests') loadQuests();
      if (m === 'stats') $('description-text').value = current?.identity?.description ?? '';
      refresh();
      if (m !== 'stats') canvas.focus();
      return;
    }
    if (openWindow === m) {
      closeWindow();
      return;
    }
    if (m === 'worldmap') {
      toggleWorldMap();
      canvas.focus();
      return;
    }
    if (m === 'book') return openBook();
    if (m === 'bounties') return openBounties();
    if (m === 'report') return openReport('bug');
    showWindow(m);
  });
for (const b of document.querySelectorAll('.window-close')) b.addEventListener('click', () => closeWindow());

/* ------------------------------------------------------------------ commands */
// One mutation at a time. Results come back through the event stream.
let queue = Promise.resolve();
async function command(path, body = {}, fallback = '') {
  const result = await commandRaw(path, body, fallback);
  // The getting-started checklist notices a purchase and talking to an NPC.
  if (result?.ok !== false && result) {
    if (path === '/api/trade') startDone('buy');
    if (path === '/api/npc') startDone('talk');
  }
  return result;
}
async function commandRaw(path, body = {}, fallback = '') {
  // Movement/attacks are dropped while busy (held keys resample next frame);
  // everything else waits its turn so typed chat and clicks are never lost.
  if (path === '/api/move') {
    if (!ready || busy || !sessionId) return null;
    return run(path, body, fallback);
  }
  // Attacks run alongside movement (the original sends both from one CheckKeys tick).
  if (path === '/api/combat') {
    if (!ready || attacking || !sessionId) return null;
    attacking = true;
    try {
      return await run(path, body, fallback, {exclusive: false});
    } finally {
      attacking = false;
    }
  }
  const turn = queue.then(async () => {
    for (let i = 0; i < 100 && (busy || !ready); i++) await new Promise(r => setTimeout(r, 30));
    if (!ready || !sessionId) {
      announce('Not connected; that action was not sent.', true);
      return null;
    }
    return run(path, body, fallback);
  });
  queue = turn.catch(() => {});
  return turn;
}
let attacking = false;
async function run(path, body, fallback, {exclusive = true} = {}) {
  if (exclusive) {
    busy = true;
    refresh();
  }
  try {
    const receipt = await api(path, {sessionId, ...body});
    const data = await connection.ack(receipt);
    // Blocked steps just turn the player, as in the original client.
    const quiet =
      (data.ok !== false && ['/api/chat', '/api/tell', '/api/move'].includes(path)) ||
      (path === '/api/move' && data.event === 'blocked');
    if (data.message && !quiet && !(data.ok === false && data.event === 'cooldown'))
      announce(data.message, data.ok === false);
    else if (data.ok !== false && fallback) announce(fallback);
    if (path === '/api/guild') refreshGuilds();
    return data;
  } catch (error) {
    announce(error.message, true);
    if (error.status === 401 || error.status === 404 || error.status === 410)
      endSession('Your session has ended. Please log in again.');
    return null;
  } finally {
    if (exclusive) busy = false;
    refresh();
  }
}
// Movement prediction. The original client moved the player at once when the next
// tile was free (modOdyssey.bas CheckKeys: IsVacant, NoDirectionalWalls, MoveToTile)
// and then told the server. Here a step onto a plainly walkable tile starts walking
// immediately and the server confirms it; anything the server decides (walls, doors,
// warps, edges, script tiles, monsters in the way) still waits for its answer. Until
// the server has applied the step, updates keep the predicted position; if the
// server disagrees, its position wins and the player walks (or snaps) back.
const WALKABLE = new Set([0, 5, 6, 7, 10, 17, 18, 21, 22, 23]); // 17: directional walls, checked by their bits
// Moves are streamed: up to MOVES_AHEAD sent and not yet answered, as the original client
// wrote them to its socket. The pace is the step timer (nextMoveAt), not the round trip to
// the server, so it doesn't change with the connection.
const MOVES_AHEAD = 4;
let pendingMoves = [];
// free: a staff move, which walls and monsters don't block (warps, scripts and damage
// tiles still wait for the server).
function predictedStep(direction, free = false) {
  const s = current.state,
    map = current.map,
    [dx, dy] = DELTA[direction],
    x = s.x + dx,
    y = s.y + dy;
  if (s.hp <= 0 || current.death || edgeAt(map, s.x, s.y, direction)) return null;
  const from = tileAt(map, s.x, s.y),
    to = tileAt(map, x, y);
  if (!from || !to) return null;
  // Free movement doesn't trigger step scripts (server.mjs), so script tiles needn't wait.
  if (free) {
    if ([2, 8, 9, 12].includes(to.att)) return null;
  } else {
    // A directional wall blocks only the directions its bits name (game/world/movement.mjs:
    // leaving by bit 1/2/4/7, entering by 3/0/6/5 for up/down/left/right); any other way is a
    // normal step (every step off one waited for the server: a pause crossing a bridge).
    const bits = {up: [1, 3], down: [2, 0], left: [4, 6], right: [7, 5]}[direction];
    if (
      (from.att === 17 && from.attData[0] & (1 << bits[0])) ||
      (to.att === 17 && to.attData[0] & (1 << bits[1]))
    )
      return null;
    // Lights (19) and light dampening (20) are walked over unless their wall flag is set, as on
    // the server (each one waited for the server before: a pause at every lamp).
    const open = t =>
      WALKABLE.has(t.att) || (t.att === 19 && !(t.attData[2] & 1)) || (t.att === 20 && !(t.attData[3] & 1));
    if (from.att2 === 17 || to.att2 === 17 || !open(to) || !WALKABLE.has(to.att2)) return null;
    if (current.combat?.monsters?.some(m => m.x === x && m.y === y)) return null;
  }
  return {mapId: s.mapId, x, y, direction: DIRS.indexOf(direction), revision: null};
}
// A step taken as the last one ends (a held key) starts where that one ended in time, not at
// the frame that noticed it: no pause of a frame at every tile.
function chained(motion, now) {
  if (!motion) return now;
  const end = motionEnd(motion);
  return now >= end && now - end < 70 ? end : now;
}
function move(direction, {running = false} = {}) {
  const now = performance.now();
  if (
    !ready ||
    busy ||
    pendingMoves.length >= MOVES_AHEAD ||
    !current ||
    now < nextMoveAt ||
    !canStartMove(animations.get('player'), now) ||
    !$('creator').hidden
  )
    return;
  // Staff (any access level) move a tile in two frames through walls and monsters unless
  // Shift is held, which moves them like a player (the original used Alt: in a browser
  // Alt+arrow is Back).
  const free = (current.access ?? 0) > 0 && !running;
  nextMoveAt = now + (free ? 40 : 115);
  const step = predictedStep(direction, free);
  // A step the client can't predict (a wall, a warp, a script tile...) waits for the ones
  // already sent, then goes on its own.
  if (!step) {
    if (pendingMoves.length) {
      nextMoveAt = now;
      return;
    }
    return command('/api/move', free ? {direction, free} : {direction, running});
  }
  // game/world/movement.mjs playerMovementStep: running needs energy (1–255).
  const e = current.state.energy,
    pixels = free ? 16 : running && Number.isInteger(e) && e > 0 && e <= 255 ? 4 : 2,
    old = animations.get('player') ?? {walkFrame: 0};
  animations.set('player', {
    ...old,
    motion: createMotion(current.state, step, chained(old.motion, now), {
      walkFrame: old.walkFrame,
      step: pixels,
    }),
  });
  current = {...current, state: {...current.state, x: step.x, y: step.y, direction: step.direction}};
  pendingMoves.push(step);
  sendPredictedMove(step, direction, running, free);
}
async function sendPredictedMove(step, direction, running, free = false) {
  let receipt = null;
  const sentAt = performance.now();
  try {
    receipt = await api('/api/move', free ? {sessionId, direction, free} : {sessionId, direction, running});
    notePing(performance.now() - sentAt);
  } catch (error) {
    pendingMoves = pendingMoves.filter(m => m !== step);
    if (!pendingMoves.length) settleMove();
    announce(error.message, true);
    if (error.status === 401 || error.status === 404 || error.status === 410)
      endSession('Your session has ended. Please log in again.');
    return;
  }
  step.revision = receipt.revision;
  // Every step answered and the world already at their revision: the server's position stands.
  if (
    pendingMoves.length &&
    pendingMoves.every(m => m.revision !== null && connection.revision >= m.revision)
  ) {
    pendingMoves = [];
    settleMove();
  }
  try {
    const data = await connection.ack(receipt);
    if (data.ok === false && data.message && !['cooldown', 'blocked'].includes(data.event))
      announce(data.message, true);
  } catch (error) {
    announce(error.message, true);
  }
}
// The server's position once it has applied the step (the update arrived first).
function settleMove() {
  const s = connection.wire?.state;
  if (!s || !current) return;
  if (s.mapId === current.state.mapId && s.x === current.state.x && s.y === current.state.y) return;
  const old = animations.get('player') ?? {walkFrame: 0};
  animations.set('player', {
    ...old,
    motion: createMotion(current.state, s, performance.now(), {walkFrame: old.walkFrame}),
  });
  current = {...current, state: {...current.state, mapId: s.mapId, x: s.x, y: s.y, direction: s.direction}};
}
function facingMonster() {
  const s = current.state,
    [dx, dy] = DELTA[DIRS[s.direction]];
  const monsters = current.combat?.monsters ?? [];
  for (let r = 1; r <= 2; r++) {
    const m = monsters.find(m => m.x === s.x + dx * r && m.y === s.y + dy * r);
    if (m) return m;
  }
  return null;
}
let ctrlHeld = false,
  lastAttackAt = 0;
let lastTarget = null;
function attack(monster) {
  if (!monster) return;
  lastTarget = monster.name;
  // The full instance id: serial numbers repeat across the areas in view (world merge).
  command('/api/combat', {action: 'attack', instanceId: String(monster.instanceId)}).then(r => {
    if (r) attackedMonsters.add(monster.instanceId);
  });
}
function attackFacing() {
  const now = performance.now();
  // CheckKeys: AttackTimer = Tick + 1000 between Ctrl attacks.
  if (!ready || !current || current.state.hp <= 0 || current.death || now - lastAttackAt < 1000) return;
  lastAttackAt = now;
  // A projectile weapon in the weapon slot fires instead of a melee swing.
  if (current.inventory?.items?.some(i => i.equipped && catalog.get(i.objectId)?.type === 10)) {
    command('/api/combat', {action: 'shoot'});
    return;
  }
  const m = facingMonster();
  if (m) {
    attack(m);
    return;
  }
  // Ctrl also attacks a player standing directly ahead (opcode 25).
  const s = current.state,
    [dx, dy] = DELTA[DIRS[s.direction]],
    p = current.players?.find(p => p.x === s.x + dx && p.y === s.y + dy && !p.dead && p.status !== 25);
  if (p) command('/api/combat', {action: 'attackPlayer', playerId: p.id});
}
function pickup() {
  const item = current?.groundItems?.find(i => i.x === current.state.x && i.y === current.state.y);
  if (item) command('/api/pickup', {key: item.key});
  else announce('There is nothing here to pick up.');
}
function cast(id) {
  const skill = /^skill:(\d+)$/.exec(id);
  if (skill) {
    useSkill(Number(skill[1]));
    return;
  }
  const s = current?.spells?.spells?.find(x => x.id === id);
  if (!s) return;
  if (!s.supported) {
    announce(`${s.name} has no effect.`);
    return;
  }
  command('/api/cast', {spellId: id});
}
function inventoryUse(slot) {
  const item = itemAtSlot(slot, current.inventory, catalog);
  if (!item) return;
  const object = catalog.get(item.objectId);
  if (openWindow === 'bank' && slot <= 20) {
    if (item.equipped) {
      announce('Unequip that item before depositing it.');
      return;
    }
    if ([6, 11].includes(object?.type))
      promptAmount(object.id === 6 ? 'Deposit how much?' : 'Deposit how many?', item.value, n =>
        command('/api/bank', {action: 'depositItem', slot: item.slot, amount: n}),
      );
    else command('/api/bank', {action: 'depositItem', slot: item.slot});
    return;
  }
  if (openWindow === 'sell') return;
  if (item.equipped) command('/api/inventory', {action: 'unequip', slot: item.slot});
  else if ([1, 2, 3, 4, 8, 10, 11].includes(object?.type))
    command('/api/inventory', {action: 'equip', slot: item.slot});
  else command('/api/inventory', {action: 'use', slot: item.slot});
}
function inventoryDrop(slot) {
  if (slot > 20) return;
  const item = current.inventory.items.find(i => i.slot === slot);
  if (!item) return;
  if (item.equipped) {
    announce('Unequip that item before dropping it.');
    return;
  }
  const object = catalog.get(item.objectId);
  if ([6, 11].includes(object?.type))
    promptAmount(object.id === 6 ? 'Drop how much?' : 'Drop how many?', item.value, n =>
      command('/api/inventory', {action: 'drop', slot, amount: n}),
    );
  else command('/api/inventory', {action: 'drop', slot});
}
let amountCallback = null;
function promptAmount(title, max, callback) {
  $('amount-title').textContent = title;
  const input = $('amount-input');
  input.max = String(max);
  input.value = String(max);
  amountCallback = callback;
  $('amount-prompt').hidden = false;
  input.focus();
  input.select();
}
$('amount-form').addEventListener('submit', e => {
  e.preventDefault();
  const n = Number($('amount-input').value);
  $('amount-prompt').hidden = true;
  if (Number.isInteger(n) && n > 0) amountCallback?.(n);
  amountCallback = null;
  canvas.focus();
});
$('amount-cancel').addEventListener('click', () => {
  $('amount-prompt').hidden = true;
  amountCallback = null;
  canvas.focus();
});

/* ------------------------------------------------------------------ chat commands (frmMain Form_KeyPress) */
// /help: every command, by group (/help <group> for one).
const HELP = [
  [
    'Talk',
    [
      ['just type', 'say it to the map'],
      ['/e text', 'emote'],
      ['/y text', 'yell (this map and the maps around)'],
      ['/b text  or  ; text', 'broadcast to everyone'],
      ["/t name text  or  ' name text", 'tell (a private message)'],
      ['/r text', 'reply to the last tell'],
      ['/p text', 'party chat'],
      ['/guild chat text', 'guild chat'],
      ['/ignore [name]', 'ignore a player (again to stop); alone, list them'],
    ],
  ],
  [
    'Party',
    [
      ['/party invite name', 'invite (starts a party if you have none)'],
      ['/party join  ·  /party decline', 'answer an invitation'],
      ['/party leave', 'leave your party'],
      ['/party leader name  ·  /party boot name', 'pass the lead, remove a member (leader)'],
      ['/party roll', 'roll 1-100 for everyone (leader)'],
      ['/party who  ·  /party list', 'your party; every party'],
      ['Party tab', 'the same with buttons; click a player and choose Invite to party'],
    ],
  ],
  [
    'Guild',
    [
      ['/guild invite name · join · leave', 'membership'],
      ['/guild pay amount · balance', 'the guild bank'],
      ['/guild motd [text] · who · hallinfo · buy · sprite', 'more; /guild help'],
      ['/guilds', 'the guild list'],
    ],
  ],
  [
    'Windows',
    [
      ['/trade  /sell  /bank  /repair', "an NPC's windows (near the NPC)"],
      ['/options', 'settings, keys and password'],
      ['/events', 'world events: Carnage, ToF, bosses and their timers'],
      ['/bounties', 'daily and weekly bounties and their rewards'],
    ],
  ],
  [
    'Info',
    [
      ['/who', 'who is online'],
      ['/where', 'where you are'],
      ['/desc text', 'your description (others see it when they click you)'],
      ['/report  ·  /report name text  ·  /report bug text', 'report a player or a bug to the staff'],
      ['/motd', 'the message of the day'],
      ['/rules', 'the rules of the game'],
    ],
  ],
  [
    'Staff',
    [
      ['/god …', 'staff commands (/god help)'],
      ['/god edit…', 'the inspector'],
      ['/god time [hh:mm | dawn | noon | dusk | midnight]', 'show or set the world time'],
      ['/boot name reason  ·  /ban name reason', 'remove a player'],
      ['/jail name minutes  ·  /squelch name minutes', 'jail, mute'],
    ],
    true,
  ],
];
function showHelp(topic) {
  const staff = (current?.access ?? 0) > 0,
    groups = HELP.filter(([, , s]) => !s || staff),
    want = topic.trim().toLowerCase();
  const shown = want ? groups.filter(([g]) => g.toLowerCase().startsWith(want)) : groups;
  if (!shown.length) return chat(`No help for "${topic}". Groups: ${groups.map(([g]) => g).join(', ')}.`, 14);
  for (const [group, lines] of shown) {
    chat(`== ${group} ==`, 14);
    for (const [c, t] of lines) chat(`${c} — ${t}`, 15);
  }
  if (!want) chat(`/help <group> shows one group: ${groups.map(([g]) => g.toLowerCase()).join(', ')}.`, 7);
}
// The death screen counts down to resurrection: the server sends the whole seconds left; the
// browser counts on from there.
let deathDeadline = null,
  deathKey = null,
  deathTimer = null;
// The death summary: what killed you, the damage taken in the last ten seconds, where you
// will wake. (Damage is the drops in your health the browser saw.)
let hpSeen = null;
const hpLosses = [];
function trackHp() {
  const hp = current?.state?.hp;
  if (!Number.isFinite(hp)) return;
  if (hpSeen !== null && hp < hpSeen) hpLosses.push([performance.now(), hpSeen - hp]);
  hpSeen = hp;
  while (hpLosses.length && performance.now() - hpLosses[0][0] > 15000) hpLosses.shift();
}
let deathShown = null;
function renderDeathDetail() {
  const d = current?.death,
    key = d ? `${d.respawnAt}` : null;
  if (key === deathShown) return;
  deathShown = key;
  if (!d) {
    $('death-detail').textContent = '';
    return;
  }
  const at = performance.now(),
    taken = hpLosses.filter(([t]) => at - t <= 10000).reduce((n, [, v]) => n + v, 0);
  const cause =
    d.cause?.kind === 'monster'
      ? `Killed by ${/^[aeiou]/i.test(d.cause.name ?? '') ? 'an' : 'a'} ${d.cause.name}.`
      : d.cause?.kind === 'player'
        ? `Killed by ${d.cause.name}.`
        : d.cause?.kind === 'place'
          ? 'Killed by your surroundings.'
          : '';
  $('death-detail').textContent = [
    cause,
    taken > 0 ? `You took ${taken} damage in the last 10 seconds.` : '',
    d.wake ? `You will wake at ${d.wake}.` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
function deathCountdown() {
  const d = current?.death,
    el = $('death-wait');
  if (!el) return;
  if (!d || !Number.isInteger(d.seconds)) {
    deathDeadline = null;
    deathKey = null;
    clearInterval(deathTimer);
    deathTimer = null;
    el.textContent = 'Waiting to be resurrected…';
    return;
  }
  const key = `${d.respawnAt}`;
  if (key !== deathKey) {
    deathKey = key;
    deathDeadline = performance.now() + d.seconds * 1000;
  }
  const left = Math.max(0, Math.ceil((deathDeadline - performance.now()) / 1000));
  el.textContent =
    left > 0 ? `Resurrected in ${left} second${left === 1 ? '' : 's'}…` : 'Waiting to be resurrected…';
  deathTimer ??= setInterval(deathCountdown, 250);
}
function lastTeller() {
  return tells.items.filter(m => m.direction === 'incoming').at(-1)?.sender?.name ?? null;
}
// The Report window: a player (named) or a bug, sent to the staff (/api/report).
function openReport(kind = 'bug', target = '') {
  for (const r of document.querySelectorAll('input[name="report-kind"]')) r.checked = r.value === kind;
  $('report-target').value = target;
  $('report-text').value = '';
  reportKind();
  showWindow('report');
  setTimeout(() => (kind === 'player' && !target ? $('report-target') : $('report-text')).focus(), 0);
}
function reportKind() {
  const player = document.querySelector('input[name="report-kind"]:checked')?.value === 'player';
  $('report-target').hidden = !player;
  $('report-target-label').hidden = !player;
}
for (const r of document.querySelectorAll('input[name="report-kind"]'))
  r.addEventListener('change', reportKind);
globalThis.odysseyReport = openReport;
$('report-bug').addEventListener('click', () => openReport('bug'));
$('report-player').addEventListener('click', () => openReport('player'));
$('report-form').addEventListener('submit', async e => {
  e.preventDefault();
  const kind = document.querySelector('input[name="report-kind"]:checked')?.value ?? 'bug';
  const ok = await command('/api/report', {
    kind,
    target: kind === 'player' ? $('report-target').value.trim() : '',
    text: $('report-text').value.trim(),
  });
  if (ok && ok.ok !== false) closeWindow();
});
function startsWith(word, full, min = 1) {
  word = word.toUpperCase();
  return word.length >= min && full.startsWith(word);
}
async function submitChat(raw) {
  const text = raw.trim();
  if (!text) return;
  if (/[^\x20-\x7e]/.test(text)) {
    announce('Only plain ASCII characters can be sent.', true);
    return;
  }
  const say = (channel, body) =>
    body ? command('/api/chat', {channel, text: body}) : announce('You must specify a message!');
  if (!text.startsWith('/')) return say('say', text);
  const [cmdRaw, ...rest] = text.slice(1).split(/\s+/);
  const cmd = cmdRaw.toUpperCase(),
    suffix = text.slice(1 + cmdRaw.length).trim();
  // /r (or /reply) answers the last player who sent you a tell.
  if (cmd === 'R' || cmd === 'REPLY') {
    const target = lastTeller();
    if (!target) return announce('Nobody has sent you a tell yet.');
    if (!suffix) return announce('Usage: /r message');
    return command('/api/tell', {target, text: suffix});
  }
  // /report: the Report window; /report bug text and /report name text send at once.
  if (startsWith(cmd, 'REPORT', 3)) {
    const [first, ...more] = rest;
    if (!first) return openReport('bug');
    if (first.toLowerCase() === 'bug')
      return more.length
        ? command('/api/report', {kind: 'bug', target: '', text: more.join(' ')})
        : openReport('bug');
    return more.length
      ? command('/api/report', {kind: 'player', target: first, text: more.join(' ')})
      : openReport('player', first);
  }
  if (startsWith(cmd, 'SAY')) return say('say', suffix);
  if (startsWith(cmd, 'BROADCAST')) return say('broadcast', suffix);
  if (startsWith(cmd, 'EMOTE')) return say('emote', suffix);
  if (startsWith(cmd, 'YELL', 2) || cmd === 'Y') return say('yell', suffix);
  if (startsWith(cmd, 'TELL')) {
    const [target, ...msg] = rest;
    if (!target || !msg.length) return announce('Usage: /tell name message');
    return command('/api/tell', {target, text: msg.join(' ')});
  }
  if (['DESCRIBE', 'DESCRIB', 'DESCRI', 'DESCR', 'DESC', 'DES', 'DE', 'D'].includes(cmd)) {
    if (!suffix) return announce('Usage: /desc your description');
    return command('/api/description', {description: suffix}, 'Your description has been changed.');
  }
  if (['BUY', 'TRADE'].includes(cmd)) return showWindow('trade');
  if (cmd === 'SELL') return showWindow('sell');
  if (cmd === 'BANK') return showWindow('bank');
  if (['REPAIR', 'REP', 'REPAIROBJECT'].includes(cmd)) return showWindow('repair');
  if (['OPTIONS', 'CHANGEPASSWORD'].includes(cmd)) return showWindow('options');
  if (cmd === 'GUILDS') return showWindow('guilds');
  // /god EDITMAP, EDITOBJECT, EDITNPC… opened the original's editors; here they live at /inspector.
  if (cmd === 'GOD' && /^EDIT[A-Z]*$/i.test(suffix.split(/\s+/)[0] ?? '')) {
    window.open('/inspector', 'odyssey-inspector');
    return;
  } // the inspector checks staff access itself
  if (cmd === 'GOD')
    return suffix ? command('/api/god', {text: suffix}) : announce('Usage: /god <command> … (staff only)');
  if (['WHO', 'WH', 'W'].includes(cmd)) {
    const r = await api('/api/info', {sessionId, topic: 'who'}).catch(() => null);
    if (!r) return;
    return chat(
      r.names.length
        ? `There are ${r.names.length} other players online: ${r.names.join(', ')}`
        : 'There are no other players online.',
      14,
    );
  }
  if (cmd === 'MOTD') {
    const r = await api('/api/info', {sessionId, topic: 'motd'}).catch(() => null);
    if (r) chat(r.motd || 'There is no message of the day.', 15);
    return;
  }
  if (cmd === 'IGNORE') {
    const ignored = (prefs.ignored ??= []);
    if (!suffix)
      return chat(
        ignored.length
          ? `You are currently ignoring ${ignored.length} people: ${ignored.join(', ')}`
          : 'You are not ignoring anybody!',
        14,
      );
    const p = (current.players ?? []).find(p => p.name && p.name.toUpperCase() === suffix.toUpperCase());
    const at = ignored.findIndex(n => n.toUpperCase() === suffix.toUpperCase());
    if (at >= 0) {
      const [name] = ignored.splice(at, 1);
      savePrefs();
      return chat(`You are no longer ignoring ${name}.`, 14);
    }
    if (!p) return chat('No such player!', 14);
    ignored.push(p.name);
    savePrefs();
    return chat(`You are now ignoring ${p.name}.`, 14);
  }
  if (startsWith(cmd, 'WHERE', 3))
    return chat(
      `You are at ${current.zone?.name || current.map.name} (map ${current.state.mapId}: ${current.state.x}, ${current.state.y}).`,
      15,
    );
  if (cmd === 'HELP') return showHelp(suffix);
  // /p message: party chat; /party …: the party system (on the server).
  if (cmd === 'P')
    return suffix ? command('/api/party', {action: 'chat', text: suffix}) : announce('Usage: /p message');
  if (cmd === 'EVENTS' || cmd === 'EVENT') {
    openEvents();
    return;
  }
  if (cmd === 'BOUNTIES' || cmd === 'BOUNTY') {
    openBounties();
    return;
  }
  if (cmd === 'GUILD') {
    const [sub = '', ...args] = rest,
      arg = args.join(' ');
    switch (sub.toUpperCase()) {
      case 'CHAT':
        return say('guild', arg);
      case 'INVITE':
        return arg
          ? command('/api/guild', {action: 'invite', target: arg})
          : announce('Usage: /guild invite name');
      case 'JOIN':
        return command('/api/guild', {action: 'join'});
      case 'LEAVE':
        return command('/api/guild', {action: 'leave'});
      case 'NEW':
        return arg
          ? command('/api/guild', {action: 'create', name: arg})
          : announce('Usage: /guild new name');
      case 'PAY': {
        const n = Number(arg);
        return n > 0
          ? command('/api/guild', {action: 'pay', amount: n})
          : announce('Usage: /guild pay amount');
      }
      case 'BUY':
        return command('/api/guild', {action: 'buyHall'});
      case 'EDIT':
        return showWindow('guilds');
      case 'HALLINFO':
        return command('/api/guild', {action: 'hallInfo'});
      case 'BALANCE':
        return command('/api/guild', {action: 'balance'});
      case 'SPRITE':
        return command('/api/guild', {action: 'restoreSprite'});
      case 'MOTD':
        return command('/api/guild', arg ? {action: 'motd', text: arg} : {action: 'viewMotd'});
      case 'WHO': {
        const r = await api('/api/info', {sessionId, topic: 'guildwho'}).catch(() => null);
        if (!r) return;
        if (!r.inGuild) return chat('You are not in a guild!', 14);
        return chat(
          r.names.length
            ? `There are ${r.names.length} other guild members online: ${r.names.join(', ')}`
            : 'There are no other guild members online.',
          14,
        );
      }
      case 'HELP':
        return chat(
          'Available Guild Commands:  CHAT, EDIT, NEW, HALLINFO, MOTD, SPRITE, PAY, BALANCE, JOIN, LEAVE, INVITE, BUY, WHO',
          14,
        );
      case '':
        return showWindow('guilds');
      default:
        return chat('Invalid guild command.', 14);
    }
  }
  // Everything else goes to the original COMMAND script (parties, quests, roll, …).
  return command('/api/command', {command: text});
}
// Up/Down in the chat box recall what you sent (the last 50, kept between visits).
const CHAT_HISTORY_KEY = 'odyssey.chatHistory';
const chatHistory = storage(() => JSON.parse(localStorage.getItem(CHAT_HISTORY_KEY) || '[]'), [])
  .filter(v => typeof v === 'string')
  .slice(-50);
let chatRecall = -1,
  chatDraft = '';
$('chat-input').addEventListener('keydown', e => {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  const input = e.target;
  e.preventDefault();
  if (e.key === 'ArrowUp') {
    if (!chatHistory.length) return;
    if (chatRecall < 0) {
      chatDraft = input.value;
      chatRecall = chatHistory.length;
    }
    if (chatRecall > 0) chatRecall--;
    input.value = chatHistory[chatRecall];
  } else {
    if (chatRecall < 0) return;
    chatRecall++;
    if (chatRecall >= chatHistory.length) {
      chatRecall = -1;
      input.value = chatDraft;
    } else input.value = chatHistory[chatRecall];
  }
  input.setSelectionRange(input.value.length, input.value.length);
});
$('chat-form').addEventListener('submit', async e => {
  e.preventDefault();
  const input = $('chat-input'),
    value = input.value;
  input.value = '';
  input.blur();
  canvas.focus();
  chatRecall = -1;
  if (value.trim() && chatHistory.at(-1) !== value) {
    chatHistory.push(value);
    if (chatHistory.length > 50) chatHistory.shift();
    storage(() => localStorage.setItem(CHAT_HISTORY_KEY, JSON.stringify(chatHistory)));
  }
  await submitChat(value);
});

/* ------------------------------------------------------------------ keyboard */
document.addEventListener('keydown', e => {
  const typing = e.target.closest?.('input, textarea, select');
  if (e.key === 'Escape') {
    if (typing) {
      e.target.blur();
      if (e.target.id === 'chat-input') e.target.value = '';
      canvas.focus();
      return;
    }
    if (!$('amount-prompt').hidden) {
      $('amount-prompt').hidden = true;
      return;
    }
    if (openWindow) {
      closeWindow();
      return;
    }
  }
  if (typing || !current) return;
  // frmMain Form_KeyDown: PgUp/PgDn scroll the chat back and forth.
  if (e.key === 'PageUp' || e.key === 'PageDown') {
    e.preventDefault();
    const log = $('chat-log');
    log.scrollBy({top: (e.key === 'PageUp' ? -1 : 1) * Math.max(40, log.clientHeight * 0.75)});
    return;
  }
  // Attack (Options → Keys, Ctrl by default): held, it keeps attacking what you face.
  if (keyOf(e) === prefs.keys.attack) {
    if (e.key.length === 1 || e.key === 'Alt') e.preventDefault();
    ctrlHeld = true;
    attackFacing();
    return;
  }
  if ((e.ctrlKey || e.metaKey || e.altKey) && !/^F([1-9]|10)$/.test(e.key)) return;
  // Single-key actions (Options → Keys); movement keys are handled by movement-input.mjs.
  const action = ['pickup', 'chat', 'command', 'reply', 'tell', 'broadcast', 'map', 'minimap'].find(
    a => prefs.keys[a] === keyOf(e),
  );
  const typeInto = text => {
    e.preventDefault();
    $('chat-input').value = text;
    $('chat-input').focus();
  };
  if (action === 'chat') return typeInto('');
  if (action === 'command') return typeInto('/');
  if (action === 'broadcast') return typeInto('/broadcast ');
  if (action === 'tell') return typeInto('/tell ');
  if (action === 'reply') {
    const who = lastTeller();
    if (!who) {
      e.preventDefault();
      announce('Nobody has sent you a tell yet.');
      return;
    }
    return typeInto('/r ');
  }
  if (action === 'pickup') {
    e.preventDefault();
    pickup();
    return;
  }
  if (action === 'map') {
    e.preventDefault();
    toggleWorldMap();
    return;
  }
  if (action === 'minimap') {
    e.preventDefault();
    setMinimapZoom((prefs.minimapZoom + 1) % MINIMAP_TILES.length);
    return;
  }
  // Hotbar slots: with a spell or skill selected in its panel, the slot's key puts it there;
  // otherwise the key uses what the slot holds.
  if (['+', '=', '-', '_'].includes(e.key) && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    setZoom(['+', '='].includes(e.key) ? 1 : -1);
    return;
  }
  const slot = SLOTS.find(n => !e.ctrlKey && !e.altKey && !e.metaKey && prefs.keys[`slot${n}`] === keyOf(e));
  if (slot) {
    e.preventDefault();
    if (
      (sidePanel === 'magic' || sidePanel === 'skills') &&
      selectedSpell !== null &&
      prefs.hotkeys[slot] !== selectedSpell
    ) {
      for (const [k, v] of Object.entries(prefs.hotkeys)) if (v === selectedSpell) delete prefs.hotkeys[k];
      prefs.hotkeys[slot] = selectedSpell;
      savePrefs();
      renderSpells();
      renderHotbar();
      announce(`Put on hotbar slot ${slot} (${slotKey(slot)}).`);
      return;
    }
    if (prefs.hotkeys[slot] !== undefined) cast(prefs.hotkeys[slot]);
  }
});
document.addEventListener('keyup', e => {
  if (keyOf(e) === prefs.keys.attack) ctrlHeld = false;
});
addEventListener('blur', () => {
  ctrlHeld = false;
});

/* ------------------------------------------------------------------ mouse */
const inv = $('inventory');
function invSlot(e) {
  const r = inv.getBoundingClientRect();
  return Math.min(20, slotAt(((e.clientX - r.left) / r.width) * 181, ((e.clientY - r.top) / r.height) * 145));
}
inv.addEventListener('mousedown', e => {
  if (!current) return;
  selectedSlot = invSlot(e);
  refresh();
  if (e.button === 2) inventoryDrop(selectedSlot);
  else if (e.button === 0 && selectedSlot <= 20 && itemAtSlot(selectedSlot, current.inventory, catalog))
    invDrag = {from: selectedSlot, x: e.clientX, y: e.clientY, moved: false};
});
// Hovering a slot shows the item's full description; dragging a bag item onto another bag slot
// swaps them (a web-port convenience; equipment slots 21-25 are not dragged).
let invDrag = null;
// Hovering a monster: its name in a colour for how dangerous it is for you, and its health.
const DANGER = [
  ['Trivial', '#9a9a9a'],
  ['Easy', '#6cdc6c'],
  ['Fair', '#ffe066'],
  ['Hard', '#ff9a3c'],
  ['Deadly ☠', '#ff4a4a'],
];
const monTip = document.createElement('div');
monTip.className = 'item-tooltip monster-tooltip';
monTip.hidden = true;
document.body.append(monTip);
canvas.addEventListener('mousemove', e => {
  if (!current || !view) {
    monTip.hidden = true;
    return;
  }
  const r = canvas.getBoundingClientRect(),
    z = view.zoom ?? 1,
    x = Math.floor(((((e.clientX - r.left) / r.width) * 384) / z + view.x) / 32),
    y = Math.floor(((((e.clientY - r.top) / r.height) * 384) / z + view.y) / 32);
  hoverAt = {fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height};
  const m = current.combat?.monsters?.find(m => m.x === x && m.y === y);
  if (!m) {
    // Hovering another player: their card (playerCard), like a monster's.
    const p = (current.players ?? []).find(
      p => p.x === x && p.y === y && p.status !== 25 && p.id !== current.self,
    );
    if (p) {
      showPlayerCard(p, e);
      canvas.style.cursor = 'pointer';
      return;
    }
    monTip.hidden = true;
    canvas.style.cursor = '';
    hoveredPlayer = null;
    return;
  }
  hoveredPlayer = null;
  // Where you stand is a "Can't attack monsters" zone (flag bit 5): no fighting here.
  const safe = !!((current.zone?.flags ?? 0) & 32);
  const [word, color] = safe ? ['Cannot be attacked here', '#9a9a9a'] : DANGER[m.danger ?? 2],
    pct = m.maxHp > 0 ? Math.max(0, Math.min(1, m.hp / m.maxHp)) : 0;
  monTip.replaceChildren(
    h('b', {style: `color:${color}`}, m.name),
    h('div', {class: 'danger'}, safe ? word : `${word}${m.danger >= 3 ? ' for your level' : ''}`),
    h('div', {class: 'mon-hp'}, h('i', {style: `width:${Math.round(pct * 100)}%`})),
    h('small', {}, `${Math.max(0, m.hp)} / ${m.maxHp} HP${safe ? '' : ' · Ctrl to attack'}`),
  );
  monTip.hidden = false;
  canvas.style.cursor = 'crosshair';
  const t = monTip.getBoundingClientRect();
  monTip.style.left = `${Math.min(e.clientX + 16, innerWidth - t.width - 8)}px`;
  monTip.style.top = `${Math.min(e.clientY + 16, innerHeight - t.height - 8)}px`;
});
canvas.addEventListener('mouseleave', () => {
  monTip.hidden = true;
  hoveredPlayer = null;
  hoverAt = null;
  hoverTile = null;
});
// The player card (server /api/player-card: what the inspect window shows, without CLICKPLAYER),
// fetched once per player every 10 s while hovered; click still opens the inspect window.
const playerCards = new Map();
let hoveredPlayer = null;
function showPlayerCard(p, e) {
  hoveredPlayer = p.id;
  const cached = playerCards.get(p.id),
    now = performance.now();
  if (!cached || now - cached.at > 10000) {
    playerCards.set(p.id, {at: now, data: cached?.data ?? null});
    api(`/api/player-card?id=${p.id}`)
      .then(d => {
        playerCards.set(p.id, {at: performance.now(), data: d});
        if (hoveredPlayer === p.id && !monTip.hidden) renderPlayerCard(p, d);
      })
      .catch(() => {});
  }
  renderPlayerCard(p, playerCards.get(p.id)?.data);
  monTip.hidden = false;
  const t = monTip.getBoundingClientRect();
  monTip.style.left = `${Math.min(e.clientX + 16, innerWidth - t.width - 8)}px`;
  monTip.style.top = `${Math.min(e.clientY + 16, innerHeight - t.height - 8)}px`;
}
function renderPlayerCard(p, d) {
  const color = nameColor(p, mapAnimationFrame(performance.now())),
    parts = [h('b', {style: `color:${color}`}, p.name)];
  if (d) {
    const facts = [
      d.level ? `Level ${d.level} ${d.className}`.trim() : d.className,
      d.guild ? `${d.guild}${d.rank ? ` (${d.rank})` : ''}` : null,
    ].filter(Boolean);
    if (facts.length) parts.push(h('div', {class: 'danger'}, facts.join(' · ')));
  }
  if (p.maxHp > 0 && Number.isFinite(p.hp)) {
    const bar = h('i');
    bar.style.width = `${Math.round(Math.max(0, Math.min(1, p.hp / p.maxHp)) * 100)}%`;
    parts.push(h('div', {class: 'mon-hp'}, bar), h('small', {}, `${Math.max(0, p.hp)} / ${p.maxHp} HP`));
  }
  if (p.dead || d?.dead) parts.push(h('div', {class: 'fine'}, 'Fallen'));
  if (d?.equipment?.length) {
    parts.push(
      h(
        'div',
        {class: 'card-gear'},
        ...d.equipment.map(it => {
          const o = catalog.get(it.objectId),
            cv = h('canvas', {width: 32, height: 32, class: 'card-icon', title: it.name || o?.name || ''});
          if (o && sheets) {
            const c = cv.getContext('2d');
            c.imageSmoothingEnabled = false;
            c.drawImage(sheets.objects, 0, (o.sprite - 1) * 32, 32, 32, 0, 0, 32, 32);
          }
          return h('span', {class: 'card-item'}, cv, h('small', {}, it.name || o?.name || '?'));
        }),
      ),
    );
  } else if (d) parts.push(h('div', {class: 'fine'}, 'Wears nothing'));
  if (d?.description) parts.push(h('div', {class: 'card-desc'}, `“${d.description}”`));
  parts.push(h('small', {class: 'fine'}, d?.party ? 'In your party · click to inspect' : 'Click to inspect'));
  monTip.replaceChildren(...parts);
}
// The equipped items in the character card: their pictures and how worn they are, always in
// view. Click: details in the item box (Items); double-click: take it off.
const EQUIP_NAMES = ['Weapon', 'Shield', 'Armour', 'Helmet', 'Ring'];
// Worn gear: a warning in chat when an equipped item drops below 20%, and again below 5%
// (once each, until it is repaired above them).
const wearWarned = new Map();
function wearWarning(item, object, pct) {
  if (!item || pct === null) return;
  const key = `${item.slot}:${item.objectId}`,
    was = wearWarned.get(key) ?? 100;
  if (pct >= 20) {
    wearWarned.delete(key);
    return;
  }
  const level = pct < 5 ? 5 : 20;
  if (was <= level) return;
  wearWarned.set(key, level);
  chat(
    level === 5
      ? `Your ${item.displayName || object.name} is about to break (${pct}%)! Repair it now.`
      : `Your ${item.displayName || object.name} is badly worn (${pct}%). Repair it soon at a repairer (R on the map).`,
    12,
  );
}
function renderEquipment() {
  if (!sheets) return;
  const row = equipmentRow(current?.inventory?.items ?? [], catalog),
    strip = $('equip-strip');
  const key = JSON.stringify(row.map(i => i && [i.objectId, i.durability, i.displayName])) + selectedSlot;
  if (strip.dataset.key === key) return;
  strip.dataset.key = key;
  strip.replaceChildren(
    ...row.map((item, i) => {
      const object = item && catalog.get(item.objectId),
        cv = h('canvas', {width: 32, height: 32, class: 'equip-icon'}),
        pct = item ? durabilityPercent(item, object) : null;
      wearWarning(item, object, pct);
      if (object) {
        const x = cv.getContext('2d');
        x.imageSmoothingEnabled = false;
        drawObject(x, sheets.objects, object.sprite, 0, 0);
      }
      const slot = h(
        'div',
        {
          class: `equip-slot${item ? '' : ' empty'}${selectedSlot === 21 + i ? ' selected' : ''}${pct !== null && pct < 20 ? ' worn' : ''}`,
          title: item ? '' : `${EQUIP_NAMES[i]}: nothing worn`,
          onclick: () => {
            if (!item) return;
            selectedSlot = 21 + i;
            if (sidePanel !== 'inventory') document.querySelector('[data-menu="inventory"]').click();
            else refresh();
          },
          ondblclick: () => {
            if (item && !(current.state.hp <= 0)) inventoryUse(21 + i);
          },
          onmousemove: e => {
            if (item) showItemTip(item, e);
          },
          onmouseleave: () => {
            invTip.hidden = true;
          },
        },
        item ? cv : h('span', {class: 'equip-label'}, EQUIP_NAMES[i]),
        h(
          'div',
          {class: 'equip-bar'},
          pct == null
            ? null
            : h('i', {style: `width:${pct}%;background:${pct >= 65 ? '#4c4' : pct >= 20 ? '#dc4' : '#e44'}`}),
        ),
      );
      return slot;
    }),
  );
}
const invTip = document.createElement('div');
invTip.className = 'item-tooltip';
invTip.hidden = true;
document.body.append(invTip);
function showInvTip(e) {
  if (!current || invDrag?.moved) {
    invTip.hidden = true;
    return;
  }
  // The selected item's details are already in the box below: no tooltip repeating them.
  const slot = invSlot(e),
    item = slot !== selectedSlot ? itemAtSlot(slot, current.inventory, catalog) : null;
  if (!item) {
    invTip.hidden = true;
    return;
  }
  showItemTip(item, e);
}
// The bank window's re-render, the player's starred objects (kept in the options).
bankOptions({
  refresh: () => {
    if (openWindow === 'bank') renderWindow();
  },
  prefs,
  togglePin: id => {
    const pins = new Set(prefs.bankPins ?? []);
    pins.has(id) ? pins.delete(id) : pins.add(id);
    prefs.bankPins = [...pins];
    savePrefs();
    renderWindow();
  },
});
// Where an object comes from (the server's index), fetched once per object for the tooltips.
const sourceCache = new Map();
function sourcesOf(id, then) {
  const hit = sourceCache.get(id);
  if (hit && hit !== 'loading') return hit;
  if (!hit) {
    sourceCache.set(id, 'loading');
    api(`/api/item-sources?id=${id}`)
      .then(r => {
        sourceCache.set(id, r);
        then?.();
      })
      .catch(() => sourceCache.delete(id));
  }
  return null;
}
let tipItem = null;
function showItemTip(item, e) {
  tipItem = item;
  const object = catalog.get(item.objectId),
    [title, ...lines] = describeItem(item, object, characterConfig?.classes).split('\n'),
    cmp = compareItem(item, object, current.inventory, catalog);
  const src = sourcesOf(item.objectId, () => {
    if (tipItem === item && !invTip.hidden) showItemTip(item, e);
  });
  invTip.replaceChildren(
    h('b', {style: `color:${RARITY[rarity(item, object)]}`}, title),
    h('div', {}, lines.join('\n')),
    ...(cmp
      ? [
          h(
            'div',
            {class: 'compare'},
            cmp.worn ? `Compared with your ${cmp.worn}:` : 'You wear nothing there:',
            ...(cmp.changes.length
              ? cmp.changes.map(([k, v]) =>
                  h('div', {class: v > 0 ? 'better' : 'worse'}, `${v > 0 ? '+' : ''}${v} ${k}`),
                )
              : [h('div', {}, 'No difference')]),
          ),
        ]
      : []),
    ...(src?.sources?.length
      ? [
          h(
            'div',
            {class: 'sources'},
            h('span', {}, 'Where to find:'),
            ...src.sources.map(x => h('div', {}, `· ${x.text}`)),
            src.more ? h('div', {}, `· and ${src.more} more`) : null,
          ),
        ]
      : []),
  );
  invTip.hidden = false;
  const r = invTip.getBoundingClientRect(),
    x = Math.min(e.clientX + 16, innerWidth - r.width - 8),
    y = Math.min(e.clientY + 16, innerHeight - r.height - 8);
  invTip.style.left = `${Math.max(8, x)}px`;
  invTip.style.top = `${Math.max(8, y)}px`;
}
inv.addEventListener('mousemove', e => {
  if (invDrag && !invDrag.moved && Math.hypot(e.clientX - invDrag.x, e.clientY - invDrag.y) > 6) {
    invDrag.moved = true;
    inv.classList.add('dragging');
  }
  showInvTip(e);
});
inv.addEventListener('mouseleave', () => {
  invTip.hidden = true;
});
addEventListener('mouseup', e => {
  const drag = invDrag;
  invDrag = null;
  inv.classList.remove('dragging');
  if (!drag?.moved || !current) return;
  const r = inv.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
  const to = invSlot(e);
  if (to > 20 || to === drag.from) return;
  selectedSlot = to;
  command('/api/inventory', {action: 'move', slot: drag.from, to});
});
inv.addEventListener('dblclick', e => {
  if (current && !(current.state.hp <= 0)) inventoryUse(invSlot(e));
});
inv.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('click', e => {
  if (!current) return;
  // Screen pixel -> world tile through the camera (the view scrolls with the player).
  const r = canvas.getBoundingClientRect(),
    vx = ((e.clientX - r.left) / r.width) * 384,
    vy = ((e.clientY - r.top) / r.height) * 384;
  const x = Math.floor((vx / (view.zoom ?? 1) + view.x) / 32),
    y = Math.floor((vy / (view.zoom ?? 1) + view.y) / 32);
  // frmMain picViewport_MouseDown: a left click only looks ("You see a <monster>!"); Ctrl attacks.
  if (
    x === current.state.x &&
    y === current.state.y &&
    current.groundItems?.some(i => i.x === x && i.y === y)
  ) {
    pickup();
    return;
  }
  // The original's left click: "You see …" for the tile (and MAPCLICK scripts),
  // then a player's description (CLICKPLAYER).
  const p = current.players?.find(p => p.x === x && p.y === y && p.name && p.status !== 25);
  // Clicking an NPC within reach opens its menu (world merge: NPCs stand on a tile).
  command('/api/click', {x, y}).then(r => {
    if (p) inspectPlayer(p.id);
    const n = r?.npcMenu;
    if (n)
      showWindow(
        n.shop ? 'trade' : n.bank ? 'bank' : n.repair ? 'repair' : n.sell ? 'sell' : n.talk ? 'npc' : 'trade',
      );
  });
});
// Touch: hold a direction to keep walking (the Run toggle runs), hold ⚔ to keep attacking.
let touchDir = null,
  touchRun = false;
for (const b of document.querySelectorAll('#touch-pad [data-direction]')) {
  b.addEventListener('pointerdown', e => {
    e.preventDefault();
    b.setPointerCapture?.(e.pointerId);
    walk = null;
    touchDir = b.dataset.direction;
    move(touchDir, {running: touchRun});
  });
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'])
    b.addEventListener(end, () => {
      if (touchDir === b.dataset.direction) touchDir = null;
    });
}
const attackButton = document.querySelector('#touch-actions [data-touch="attack"]');
attackButton.addEventListener('pointerdown', e => {
  e.preventDefault();
  ctrlHeld = true;
  attackFacing();
});
for (const end of ['pointerup', 'pointercancel', 'pointerleave'])
  attackButton.addEventListener(end, () => {
    ctrlHeld = false;
  });
document.querySelector('#touch-actions [data-touch="pickup"]').addEventListener('click', pickup);
document.querySelector('#touch-actions [data-touch="run"]').addEventListener('click', e => {
  touchRun = !touchRun;
  e.currentTarget.setAttribute('aria-pressed', String(touchRun));
});
document.querySelector('#touch-actions [data-touch="chat"]').addEventListener('click', () => {
  const i = $('chat-input');
  i.focus();
});
const coarse = matchMedia('(pointer: coarse)').matches;
$('fullscreen').addEventListener('click', () => {
  document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen?.().catch(() => {});
});

/* ------------------------------------------------------------------ character creation */
async function finishCreator() {
  $('creator-status').textContent = '';
  $('creator-status').classList.remove('error');
  if (!current.character) {
    if (!creatorChoice.classId) return;
    if (!(await command('/api/character', {classId: creatorChoice.classId}))?.ok) return;
  }
  if (!current.appearance) {
    if (creatorChoice.gender === null) return;
    if (!(await command('/api/appearance', {gender: creatorChoice.gender}))?.ok) return;
  }
  if (!current.identity?.name) {
    const input = $('identity-name');
    if (!input.reportValidity()) return;
    const r = await command('/api/identity', {name: input.value.trim()});
    if (!r?.ok) {
      $('creator-status').textContent = r?.message ?? 'That name could not be used.';
      $('creator-status').classList.add('error');
      return;
    }
    chat(`Welcome to Odyssey, ${current.identity.name}! Type /help for commands.`, 15);
  }
  canvas.focus();
}
$('identity-form').addEventListener('submit', e => {
  e.preventDefault();
  finishCreator();
});

/* ------------------------------------------------------------------ stats / options forms */
$('description-form').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('description-text').value.replace(/\s+/g, ' ').trim();
  if (!v || /[^\x20-\x7e]/.test(v)) {
    announce('Descriptions are 1–255 plain ASCII characters.', true);
    return;
  }
  command('/api/description', {description: v}, 'Your description has been changed.');
});
// Graphics (fx.mjs): one box per effect, kept with the other settings.
for (const [key, text] of FX_LABELS) {
  const box = h('input', {type: 'checkbox', id: `opt-fx-${key}`});
  box.checked = !!prefs.fx[key];
  box.addEventListener('change', () => {
    prefs.fx[key] = box.checked;
    savePrefs();
  });
  $('opt-graphics').append(h('label', {class: 'check'}, box, ' ' + text));
}
$('opt-graphics').append(
  h(
    'button',
    {
      type: 'button',
      onclick: () => {
        prefs.fx = {...FX_DEFAULTS};
        prefs.fxVersion = fxVersion();
        savePrefs();
        frameCache.clear();
        tileCache.images.clear();
        renderOptions?.();
      },
    },
    'Reset graphics to defaults',
  ),
);
for (const [id, key] of [
  ['opt-broadcasts', 'broadcasts'],
  ['opt-names', 'names'],
  ['opt-lighting', 'lighting'],
  ['opt-footsteps', 'footsteps'],
])
  $(id).addEventListener('change', e => {
    prefs[key] = e.target.checked;
    savePrefs();
  });
// Volume sliders apply while dragging; releasing the sound slider plays a sample at the new level.
for (const [id, key] of [
  ['opt-sound-volume', 'soundVolume'],
  ['opt-music-volume', 'musicVolume'],
]) {
  $(id).addEventListener('input', e => {
    prefs[key] = Number(e.target.value);
    $(`${id}-value`).textContent = `${prefs[key]}%`;
    if (key === 'musicVolume') updateMusic();
  });
  $(id).addEventListener('change', () => {
    savePrefs();
    if (key === 'soundVolume') playSound(1);
  });
}
$('password-change-form').addEventListener('submit', async e => {
  e.preventDefault();
  const fb = $('password-feedback');
  const values = {
    currentPassword: $('password-current').value,
    newPassword: $('password-new').value,
    confirmPassword: $('password-confirm').value,
  };
  const check = validatePasswordChange(values);
  if (!check.ok) {
    fb.textContent = check.errors.join(' ');
    return;
  }
  try {
    await api('/api/account', {
      action: 'password',
      sessionId,
      currentPassword: values.currentPassword,
      newPassword: values.newPassword,
    });
    fb.textContent = '';
    for (const id of ['password-current', 'password-new', 'password-confirm']) $(id).value = '';
    endSession('Password changed. Please log in with your new password.');
  } catch (error) {
    fb.textContent = error.message;
  }
});
$('jump').addEventListener('click', () => {
  const id = Number($('map-jump').value);
  if (mapIndex.some(m => m.id === id)) command('/api/jump', {mapId: id});
  else announce('No such map.', true);
});
$('overlay').addEventListener('change', render);

/* ------------------------------------------------------------------ session lifecycle */
function showLogin(message = '', error = false) {
  renderOptions.emailLoaded = false;
  $('email-address').value = '';
  $('welcome')?.remove(); // only over the game
  $('game-screen').hidden = true;
  $('login-screen').hidden = false;
  $('account-status').textContent = message;
  $('account-status').classList.toggle('error', error);
  setTimeout(() => $('account-username').focus(), 0);
  updateMusic(); // the title music (mus16), once the browser allows audio
}
function endSession(message) {
  connection?.close();
  connection = null;
  ready = false;
  current = null;
  sessionId = null;
  clearSession();
  animations.clear();
  closeWindow(false);
  for (const k of Object.keys(shown)) delete shown[k];
  music.stop();
  publicChat.receive([], null);
  tells.receive([], null);
  $('chat-log').replaceChildren();
  $('touch-pad').hidden = true;
  showLogin(message);
}
async function logout() {
  if (!sessionId) return showLogin();
  try {
    await api('/api/account', {action: 'logout', sessionId});
  } catch {}
  endSession('You have logged out. Your character is saved.');
}
$('account-logout').addEventListener('click', logout);
$('options-logout').addEventListener('click', logout);
$('retry').addEventListener('click', () => start());

// Never keep sign-in fields in the address (a form sent before this script was ready put them there).
if (/[?&](password|username)=/.test(location.search)) {
  try {
    history.replaceState(null, '', location.pathname);
  } catch {}
}
$('account-form').addEventListener('submit', async e => {
  e.preventDefault();
  if (busy) return;
  if (startupRunning) {
    $('account-status').textContent = 'Loading…';
    await startupDone;
    if (busy || startupRunning) return;
  }
  const username = $('account-username').value,
    password = $('account-password').value,
    register = accountMode === 'new';
  if (register && password.length < 8) {
    const st = $('account-status');
    st.textContent = 'Choose a password of at least 8 characters.';
    st.classList.add('error');
    return;
  }
  if (register && password !== $('account-confirm').value) {
    const st = $('account-status');
    st.textContent = 'The passwords don’t match.';
    st.classList.add('error');
    return;
  }
  const status = $('account-status');
  status.classList.remove('error');
  status.textContent = register ? 'Creating account…' : 'Logging in…';
  for (const id of ['account-login', 'account-register']) $(id).disabled = true;
  try {
    if (register)
      await api('/api/account', {
        action: 'register',
        username,
        password,
        email: $('account-email').value.trim(),
      });
    const login = await api('/api/account', {action: 'login', username, password});
    sessionId = login.sessionId;
    saveSession(sessionId);
    $('account-password').value = '';
    await start();
  } catch (error) {
    status.textContent = error.message;
    status.classList.add('error');
  } finally {
    for (const id of ['account-login', 'account-register']) $(id).disabled = false;
  }
});
// Log in, or New account: a screen of its own (confirm the password, an optional email).
let accountMode = 'login';
function setAccountMode(mode) {
  accountMode = mode;
  const isNew = mode === 'new';
  $('account-new-fields').hidden = !isNew;
  $('account-mode-title').hidden = !isNew;
  $('account-forgot').hidden = isNew;
  $('account-confirm').required = isNew;
  $('account-password').autocomplete = isNew ? 'new-password' : 'current-password';
  $('account-login').textContent = isNew ? 'Create account' : 'Log in';
  $('account-register').textContent = isNew ? 'Back to log in' : 'New account';
  $('account-status').textContent = '';
  $('account-status').classList.remove('error');
  $('account-username').focus();
}
$('account-register').addEventListener('click', () =>
  setAccountMode(accountMode === 'new' ? 'login' : 'new'),
);
// Forgotten password: the emailed one-time link (an hour). The reply never says whether the
// account or its email exists.
$('account-forgot').addEventListener('click', async () => {
  const username = $('account-username').value.trim(),
    status = $('account-status');
  status.classList.remove('error');
  if (!username) {
    status.textContent = 'Type your account name above, then press “Forgot password?” again.';
    return;
  }
  try {
    const r = await api('/api/account', {action: 'recover', username});
    status.textContent = r.message;
  } catch (error) {
    status.textContent = error.message;
    status.classList.add('error');
  }
});
// Opened from the emailed link (?reset=…&user=…): choose the new password here.
{
  const q = new URLSearchParams(location.search),
    token = q.get('reset'),
    user = q.get('user');
  if (token && user) {
    $('reset-form').hidden = false;
    $('account-form').hidden = true;
    $('account-forgot').hidden = true;
    $('reset-user').textContent = user;
    $('reset-form').addEventListener('submit', async e => {
      e.preventDefault();
      const status = $('account-status');
      status.classList.remove('error');
      if ($('reset-new').value !== $('reset-confirm').value) {
        status.textContent = 'The new passwords don’t match.';
        status.classList.add('error');
        return;
      }
      try {
        const r = await api('/api/account', {
          action: 'reset',
          username: user,
          token,
          newPassword: $('reset-new').value,
        });
        status.textContent = r.message;
        try {
          history.replaceState(null, '', location.pathname);
        } catch {}
        $('reset-form').hidden = true;
        $('account-form').hidden = false;
        $('account-forgot').hidden = false;
        $('account-username').value = user;
        $('account-password').focus();
      } catch (error) {
        status.textContent = error.message;
        status.classList.add('error');
      }
    });
  }
}
// Options → Recovery email: shows the account's own address; saving needs the password.
async function loadEmail() {
  try {
    const r = await api('/api/account-email');
    $('email-address').value = r.email ?? '';
  } catch {}
}
$('email-form').addEventListener('submit', async e => {
  e.preventDefault();
  const fb = $('email-feedback');
  fb.classList.remove('error');
  try {
    const r = await api('/api/account', {
      action: 'email',
      sessionId,
      password: $('email-password').value,
      email: $('email-address').value.trim(),
    });
    fb.textContent = r.message;
    $('email-password').value = '';
  } catch (error) {
    fb.textContent = error.message;
    fb.classList.add('error');
  }
});
// The buttons start disabled in the page: only this script sends the form (never the browser).
for (const id of ['account-login', 'account-register']) $(id).disabled = false;
$('update-reload').addEventListener('click', () => location.reload());

async function loadStatic() {
  if (sheets) return;
  $('loading').hidden = false;
  $('loading-text').textContent = 'Loading original artwork…';
  const [art, objects, config, maps, health] = await Promise.all([
    loadArtwork(),
    api('/api/catalog'),
    api('/api/character-config'),
    api('/api/maps'),
    api('/api/health'),
  ]);
  DEV = !!health.devTools;
  build = health.build ?? null;
  // A server updated since this page loaded: offer a reload (its code may not match this page's).
  setInterval(async () => {
    try {
      const h = await api('/api/health');
      if (build && h.build && h.build !== build) $('update-banner').hidden = false;
    } catch {}
  }, 60000);
  sheets = art;
  catalog = new Map(objects.objects.map(o => [o.id, o]));
  setMoney(objects.moneyObjectId);
  characterConfig = config;
  mapIndex = maps;
  $('loading').hidden = true;
}
// The page's first load (art, maps, catalog): a login sent meanwhile waits for it (startupDone)
// instead of being dropped without a word.
let startupDone = Promise.resolve();
async function start() {
  if (startupRunning) return;
  startupRunning = true;
  let finished;
  startupDone = new Promise(r => {
    finished = r;
  });
  try {
    await loadStatic();
    // Opened from a password-reset link: the reset form first, not a saved session's game.
    if (new URLSearchParams(location.search).has('reset') && !sessionId) {
      showLogin();
      return;
    }
    sessionId = sessionId || readSession();
    if (!sessionId) {
      showLogin();
      return;
    }
    let snapshot;
    try {
      snapshot = await api('/api/state');
    } catch (error) {
      if ([400, 401, 404, 410].includes(error.status)) {
        sessionId = null;
        clearSession();
        showLogin(error.status === 404 ? '' : error.message);
        return;
      }
      throw error;
    }
    connection?.close();
    connection = createConnection();
    $('login-screen').hidden = true;
    $('game-screen').hidden = false;
    welcomeVoice();
    await connection.snapshot(snapshot);
    ready = false;
    connection.connect(snapshot.sessionId);
    canvas.focus();
  } catch (error) {
    showLogin(error.message || 'Could not connect to the server.', true);
  } finally {
    startupRunning = false;
    finished();
    refresh();
  }
}

/* ------------------------------------------------------------------ QA snapshot (read-only) */
Object.defineProperty(window, '__debug', {
  value: Object.freeze({
    state: () =>
      Object.freeze({
        state: current ? structuredClone(current.state) : null,
        identity: current?.identity ? structuredClone(current.identity) : null,
        inventory: current?.inventory ? structuredClone(current.inventory) : null,
        character: current?.character ? structuredClone(current.character) : null,
        guild: current?.guild ? structuredClone(current.guild) : null,
        outdoorLight: current?.outdoorLight ?? 0,
        players: structuredClone(current?.players ?? []),
        groundItems: structuredClone(current?.groundItems ?? []),
        combat: current?.combat ? structuredClone(current.combat) : null,
        mapId: current?.state.mapId ?? null,
        openWindow,
        sidePanel,
        effect: current?.projectileEffect ? sampleEffect(current.projectileEffect, Date.now()) : null,
        chat: [...$('chat-log').children].map(li => li.textContent).slice(-30),
        ready,
        busy,
      }),
  }),
});

start();
