import {calls} from './calls.mjs';
// The page's shared objects: element lookup, canvases, settings, the effect systems, key
// bindings. Made once when the page loads; the client's parts (public/client/) and app.mjs use them.
import {$} from './dom.mjs';
import {
  AmbientLife,
  AmbientWeather,
  BarAnim,
  CombatFx,
  EdgeSweep,
  FallingLeaves,
  Particles,
  RainSplashes,
  SkyFade,
  StepMarks,
  Transition,
  WaterShimmer,
} from '../fx.mjs';
import {FloatTexts} from '../float-text.mjs';
import {Lighting, Weather} from '../lighting.mjs';
import {MapChatHistory, TellHistory} from '../chat.mjs';
import {MapMusic} from '../music.mjs';
import {VisualEffects} from '../visual-effects.mjs';
import {bindMovementInput} from '../movement-input.mjs';
import {prefs} from './settings.mjs';
import {ui} from './state.mjs';

const DIRS = ['up', 'down', 'left', 'right'];

const DELTA = {up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0]};

// ?perf in the URL records each drawn frame's time and camera (for frame-pacing checks).
const PERF = new URLSearchParams(location.search).has('perf')
  ? (globalThis.odysseyPerf = {frames: [], slow: [], built: 0})
  : null;

const canvas = $('world'),
  ctx = canvas.getContext('2d');

const statsCtx = $('stats').getContext('2d'),
  invCtx = $('inventory').getContext('2d'),
  curCtx = $('cur-object').getContext('2d');

const attackedMonsters = new Set();

// What each HUD panel last drew (see refresh()).
const shown = {};

ui.sidePanel = 'inventory';

ui.creatorChoice = {classId: null, gender: null};

const animations = new Map(),
  seenMonsterAttacks = new Set(),
  floatTexts = new FloatTexts(),
  visualEffects = new VisualEffects();

const tells = new TellHistory(),
  publicChat = new MapChatHistory();

const barAnim = new BarAnim(),
  life = new AmbientLife(),
  stepMarks = new StepMarks(),
  edgeSweep = new EdgeSweep(),
  indoorFade = new SkyFade();

const leaves = new FallingLeaves(),
  splashes = new RainSplashes();

ui.hoverAt = null;

const skyFade = new SkyFade(),
  lighting = new Lighting(),
  weather = new Weather(),
  ambient = new AmbientWeather(),
  combatFx = new CombatFx(),
  particles = new Particles(),
  transition = new Transition();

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
    volume > 0
      ? ui.current
        ? (ui.current.zone?.music ?? 0)
        : $('login-screen').hidden
          ? 0
          : TITLE_MUSIC
      : 0;
  if (n) music.play(n);
  else music.stop();
}

const movement = bindMovementInput(
  document,
  window,
  (direction, options) => {
    ui.walk = null;
    calls.move(direction, options);
  },
  () => ({
    [prefs.keys.up]: 'up',
    [prefs.keys.down]: 'down',
    [prefs.keys.left]: 'left',
    [prefs.keys.right]: 'right',
  }),
);

// The minimap panel (its own canvas beside the view): 52×52 tiles around you.
const minimapCtx = $('minimap').getContext('2d');

// Hovering a mark on the minimap or the map: what it is (the waypoint, a quest, an NPC and
// what it offers, a player, a monster).
const mapTip = document.createElement('div');

// Session stats (since logging in) and the combat log (chat's Combat tab).
const session0 = {at: performance.now(), xp: 0, kills: 0, dealt: 0, taken: 0, gold: null, goldNow: 0};

const inv = $('inventory');

const monTip = document.createElement('div');

const invTip = document.createElement('div');

const coarse = matchMedia('(pointer: coarse)').matches;

// Water in view shimmers where its pixels are water (fx.mjs WaterShimmer), edge tiles too.
const water = new WaterShimmer((c, t) => {
  for (const [v, sheet] of [
    [t.ground, ui.sheets.tiles],
    [t.ground2, ui.sheets.overlays],
    [t.bg1, ui.sheets.overlays],
  ]) {
    if (!(v > 0)) continue;
    const sx = ((v - 1) % 7) * 32,
      sy = Math.floor((v - 1) / 7) * 32;
    if (sy + 32 <= sheet.height) c.drawImage(sheet, sx, sy, 32, 32, 0, 0, 32, 32);
  }
});

export {
  DELTA,
  DIRS,
  FORCED_WEATHER,
  PERF,
  ambient,
  animations,
  attackedMonsters,
  barAnim,
  canvas,
  coarse,
  combatFx,
  ctx,
  curCtx,
  edgeSweep,
  floatTexts,
  indoorFade,
  inv,
  invCtx,
  invTip,
  leaves,
  life,
  lighting,
  mapTip,
  minimapCtx,
  monTip,
  movement,
  music,
  particles,
  publicChat,
  seenMonsterAttacks,
  session0,
  shown,
  skyFade,
  splashes,
  statsCtx,
  stepMarks,
  tells,
  transition,
  updateMusic,
  visualEffects,
  water,
  weather,
};
