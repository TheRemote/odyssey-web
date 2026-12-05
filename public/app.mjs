// Odyssey Classic browser client: a 1280×720 game screen scaled to fit the window.
// The server owns all gameplay; this file renders snapshots and sends intents.
import {sampleEffect} from './projectile-effects.mjs';
import {FloatTexts} from './float-text.mjs';
import {bindMovementInput} from './movement-input.mjs';
import {MapChatHistory, TellHistory} from './chat.mjs';
import {validatePasswordChange} from './password-change.mjs';
import {itemAtSlot} from './hud.mjs';
import {VisualEffects} from './visual-effects.mjs';
import {
  FallingLeaves,
  RainSplashes,
  BarAnim,
  AmbientLife,
  StepMarks,
  EdgeSweep,
  FX_DEFAULTS,
  FX_LABELS,
  SkyFade,
  AmbientWeather,
  CombatFx,
  Particles,
  Transition,
} from './fx.mjs';
import {Lighting, Weather} from './lighting.mjs';
import {MapMusic} from './music.mjs';
import {h, bankOptions} from './windows.mjs';
import {CHAT_HISTORY_KEY, lastTeller, openReport, reportKind, submitChat} from './client/chat-commands.mjs';
import {DANGER, invSlot, showInvTip, showPlayerCard} from './client/mouse.mjs';
import {
  MINIMAP_TILES,
  animate,
  markAt,
  minimapView,
  renderLegend,
  setMinimapZoom,
  setZoom,
  showMapTip,
  toggleWorldMap,
  walkTo,
  worldMapView,
  worldPoint,
  worldZoom,
  zoomWorld,
} from './client/getting-around.mjs';
import {accountMode, endSession, logout, setAccountMode, start, startupDone} from './client/session.mjs';
import {announce} from './client/status.mjs';
import {api, fxVersion, loadPrefs, savePrefs, saveSession, storage} from './client/utils.mjs';
import {attackFacing, cast, command, inventoryDrop, inventoryUse, move, pickup} from './client/commands.mjs';
import {audio, playSound} from './client/sound.mjs';
import {closeWindow, showWindow} from './client/window-control.mjs';
import {finishCreator} from './client/creation.mjs';
import {fit} from './client/scaling.mjs';
import {frameCache, render, tileCache, view} from './client/viewport.mjs';
import {inspectPlayer, openBook, openBounties, openEvents, renderSpells} from './client/panels.mjs';
import {
  keyName,
  keyOf,
  loadWelcome,
  refresh,
  renderKeys,
  renderOptions,
  renderWindow,
} from './client/window-render.mjs';
import {loadQuests} from './client/quests.mjs';
import {renderHotbar, slotKey} from './client/hud.mjs';
import {retimeChat} from './client/chat-log.mjs';
import {ui} from './client/state.mjs';

const $ = id => document.getElementById(id);
const DIRS = ['up', 'down', 'left', 'right'];
const DELTA = {up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0]};
const SESSION_KEY = 'odyssey.exploration.sessionId';
const PREFS_KEY = 'odyssey.preferences';
ui.DEV = false; // set from /api/health (server started with ODYSSEY_DEV=1)
// ?perf in the URL records each drawn frame's time and camera (for frame-pacing checks).
const PERF = new URLSearchParams(location.search).has('perf')
  ? (globalThis.odysseyPerf = {frames: [], slow: [], built: 0})
  : null;

const canvas = $('world'),
  ctx = canvas.getContext('2d');
const statsCtx = $('stats').getContext('2d'),
  invCtx = $('inventory').getContext('2d'),
  curCtx = $('cur-object').getContext('2d');

ui.build = null;
ui.sheets = null;
ui.catalog = new Map();
ui.characterConfig = null;
ui.mapIndex = [];
ui.guildList = [];
ui.guildRanking = null;
ui.sessionId = null;
ui.current = null;
ui.connection = null;
ui.ready = false;
ui.busy = false;
ui.startupRunning = false;
const attackedMonsters = new Set(); // monsters you have attacked (their HP bar shows)
// What each HUD panel last drew (see refresh()).
const shown = {};
let sidePanel = 'inventory';
ui.nextMoveAt = 0;
ui.selectedSlot = 0;
ui.selectedSpell = null;
ui.openWindow = null;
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
ui.rangedAt = -1e9;
const barAnim = new BarAnim(),
  life = new AmbientLife(),
  stepMarks = new StepMarks(),
  edgeSweep = new EdgeSweep(),
  indoorFade = new SkyFade();
ui.levelUpAt = -1e9;
const leaves = new FallingLeaves(),
  splashes = new RainSplashes();
// A slain monster's dissolve throws a few sparks (fx.mjs CombatFx.onDeath).
queueMicrotask(() => {
  combatFx.onDeath = (x, y) => {
    if (prefs.fx.particles)
      particles.emit(x, y, {color: '255,225,160', count: 14, spread: 18, rise: 0.03, life: 700});
  };
});
let hoverAt = null;
ui.minimapAt = 0;
ui.minimapKey = '';
ui.deviceScale = 1;
ui.hoverTile = null;
ui.seeThrough = 0;
ui.wet = 0;
ui.wetAt = 0;
ui.hazeCanvas = null;
ui.seeCanvas = null;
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
ui.lastZoneKey = null;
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
    ui.walk = null;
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

/* ------------------------------------------------------------------ sound (original WAVs) */

/* ------------------------------------------------------------------ scaling */

addEventListener('resize', fit);
fit();

/* ------------------------------------------------------------------ chat log */

/* ------------------------------------------------------------------ status line */

/* ------------------------------------------------------------------ connection */

/* ------------------------------------------------------------------ rendering: viewport */

// the frame drawActor drew last (combat effects)

// camera origin in world pixels, for clicks

/* ------------------------------------------------------------------ getting around */

canvas.addEventListener(
  'wheel',
  e => {
    e.preventDefault();
    setZoom(e.deltaY < 0 ? 1 : -1);
  },
  {passive: false},
);

// The minimap panel (its own canvas beside the view): 52×52 tiles around you.
const minimapCtx = $('minimap').getContext('2d');

// The map window's legend toggles which kinds of marks are drawn (kept in the options).
prefs.mapLayers ??= {};

for (const b of document.querySelectorAll('#map-legend [data-layer]'))
  b.addEventListener('click', () => {
    const k = b.dataset.layer;
    prefs.mapLayers[k] = prefs.mapLayers[k] === false;
    savePrefs();
    renderLegend();
    if (ui.openWindow === 'worldmap') renderWindow();
  });
renderLegend();

// Hovering a mark on the minimap or the map: what it is (the waypoint, a quest, an NPC and
// what it offers, a player, a monster).
const mapTip = document.createElement('div');
mapTip.className = 'item-tooltip map-tooltip';
mapTip.hidden = true;
document.body.append(mapTip);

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

$('minimap').addEventListener('click', () => toggleWorldMap());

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
  if (!worldMapView || !ui.current) return;
  const c = $('worldmap-canvas'),
    r = c.getBoundingClientRect();
  const t = worldMapView.tile(((e.clientX - r.left) / r.width) * 830, ((e.clientY - r.top) / r.height) * 556);
  if (t.x < 0 || t.y < 0 || t.x >= ui.current.map.width || t.y >= ui.current.map.height) return;
  walkTo(t);
  closeWindow();
  canvas.focus();
});

requestAnimationFrame(animate);

/* ------------------------------------------------------------------ rendering: HUD + windows */

// ---- Quests (game/quests/quests.mjs) ----------------------------------------------

// a hidden tab asks again later, not now

// Session stats (since logging in) and the combat log (chat's Combat tab).
const session0 = {at: performance.now(), xp: 0, kills: 0, dealt: 0, taken: 0, gold: null, goldNow: 0};

$('open-stats-session').addEventListener('click', () => showWindow('session'));

$('next-event').addEventListener('click', openEvents);

// letters by character: Shift only capitalises them, and AZERTY's A key is code KeyQ

addEventListener(
  'keydown',
  e => {
    if (!ui.rebinding) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const action = ui.rebinding;
    ui.rebinding = null;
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

loadWelcome();

/* ------------------------------------------------------------------ windows */

for (const b of document.querySelectorAll('.menu-button'))
  b.addEventListener('click', () => {
    const m = b.dataset.menu;
    // Side panels: focus goes back to the game so the arrow keys keep moving the player
    // (movement ignores keys while a button has focus).
    if (['inventory', 'magic', 'skills', 'quests', 'party', 'stats'].includes(m)) {
      if (sidePanel !== m) {
        ui.selectedSpell = null;
        ui.panelDetail = null;
      }
      sidePanel = m;
      if (m === 'quests') loadQuests();
      if (m === 'stats') $('description-text').value = ui.current?.identity?.description ?? '';
      refresh();
      if (m !== 'stats') canvas.focus();
      return;
    }
    if (ui.openWindow === m) {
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

// 17: directional walls, checked by their bits

$('amount-form').addEventListener('submit', e => {
  e.preventDefault();
  const n = Number($('amount-input').value);
  $('amount-prompt').hidden = true;
  if (Number.isInteger(n) && n > 0) ui.amountCallback?.(n);
  ui.amountCallback = null;
  canvas.focus();
});
$('amount-cancel').addEventListener('click', () => {
  $('amount-prompt').hidden = true;
  ui.amountCallback = null;
  canvas.focus();
});

/* ------------------------------------------------------------------ chat commands (frmMain Form_KeyPress) */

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

const chatHistory = storage(() => JSON.parse(localStorage.getItem(CHAT_HISTORY_KEY) || '[]'), [])
  .filter(v => typeof v === 'string')
  .slice(-50);

$('chat-input').addEventListener('keydown', e => {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  const input = e.target;
  e.preventDefault();
  if (e.key === 'ArrowUp') {
    if (!chatHistory.length) return;
    if (ui.chatRecall < 0) {
      ui.chatDraft = input.value;
      ui.chatRecall = chatHistory.length;
    }
    if (ui.chatRecall > 0) ui.chatRecall--;
    input.value = chatHistory[ui.chatRecall];
  } else {
    if (ui.chatRecall < 0) return;
    ui.chatRecall++;
    if (ui.chatRecall >= chatHistory.length) {
      ui.chatRecall = -1;
      input.value = ui.chatDraft;
    } else input.value = chatHistory[ui.chatRecall];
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
  ui.chatRecall = -1;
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
    if (ui.openWindow) {
      closeWindow();
      return;
    }
  }
  if (typing || !ui.current) return;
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
    ui.ctrlHeld = true;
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
      ui.selectedSpell !== null &&
      prefs.hotkeys[slot] !== ui.selectedSpell
    ) {
      for (const [k, v] of Object.entries(prefs.hotkeys)) if (v === ui.selectedSpell) delete prefs.hotkeys[k];
      prefs.hotkeys[slot] = ui.selectedSpell;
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
  if (keyOf(e) === prefs.keys.attack) ui.ctrlHeld = false;
});
addEventListener('blur', () => {
  ui.ctrlHeld = false;
});

/* ------------------------------------------------------------------ mouse */
const inv = $('inventory');

inv.addEventListener('mousedown', e => {
  if (!ui.current) return;
  ui.selectedSlot = invSlot(e);
  refresh();
  if (e.button === 2) inventoryDrop(ui.selectedSlot);
  else if (
    e.button === 0 &&
    ui.selectedSlot <= 20 &&
    itemAtSlot(ui.selectedSlot, ui.current.inventory, ui.catalog)
  )
    ui.invDrag = {from: ui.selectedSlot, x: e.clientX, y: e.clientY, moved: false};
});

const monTip = document.createElement('div');
monTip.className = 'item-tooltip monster-tooltip';
monTip.hidden = true;
document.body.append(monTip);
canvas.addEventListener('mousemove', e => {
  if (!ui.current || !view) {
    monTip.hidden = true;
    return;
  }
  const r = canvas.getBoundingClientRect(),
    z = view.zoom ?? 1,
    x = Math.floor(((((e.clientX - r.left) / r.width) * 384) / z + view.x) / 32),
    y = Math.floor(((((e.clientY - r.top) / r.height) * 384) / z + view.y) / 32);
  hoverAt = {fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height};
  const m = ui.current.combat?.monsters?.find(m => m.x === x && m.y === y);
  if (!m) {
    // Hovering another player: their card (playerCard), like a monster's.
    const p = (ui.current.players ?? []).find(
      p => p.x === x && p.y === y && p.status !== 25 && p.id !== ui.current.self,
    );
    if (p) {
      showPlayerCard(p, e);
      canvas.style.cursor = 'pointer';
      return;
    }
    monTip.hidden = true;
    canvas.style.cursor = '';
    ui.hoveredPlayer = null;
    return;
  }
  ui.hoveredPlayer = null;
  // Where you stand is a "Can't attack monsters" zone (flag bit 5): no fighting here.
  const safe = !!((ui.current.zone?.flags ?? 0) & 32);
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
  ui.hoveredPlayer = null;
  hoverAt = null;
  ui.hoverTile = null;
});

const invTip = document.createElement('div');
invTip.className = 'item-tooltip';
invTip.hidden = true;
document.body.append(invTip);

// The bank window's re-render, the player's starred objects (kept in the options).
bankOptions({
  refresh: () => {
    if (ui.openWindow === 'bank') renderWindow();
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

inv.addEventListener('mousemove', e => {
  if (ui.invDrag && !ui.invDrag.moved && Math.hypot(e.clientX - ui.invDrag.x, e.clientY - ui.invDrag.y) > 6) {
    ui.invDrag.moved = true;
    inv.classList.add('dragging');
  }
  showInvTip(e);
});
inv.addEventListener('mouseleave', () => {
  invTip.hidden = true;
});
addEventListener('mouseup', e => {
  const drag = ui.invDrag;
  ui.invDrag = null;
  inv.classList.remove('dragging');
  if (!drag?.moved || !ui.current) return;
  const r = inv.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
  const to = invSlot(e);
  if (to > 20 || to === drag.from) return;
  ui.selectedSlot = to;
  command('/api/inventory', {action: 'move', slot: drag.from, to});
});
inv.addEventListener('dblclick', e => {
  if (ui.current && !(ui.current.state.hp <= 0)) inventoryUse(invSlot(e));
});
inv.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('click', e => {
  if (!ui.current) return;
  // Screen pixel -> world tile through the camera (the view scrolls with the player).
  const r = canvas.getBoundingClientRect(),
    vx = ((e.clientX - r.left) / r.width) * 384,
    vy = ((e.clientY - r.top) / r.height) * 384;
  const x = Math.floor((vx / (view.zoom ?? 1) + view.x) / 32),
    y = Math.floor((vy / (view.zoom ?? 1) + view.y) / 32);
  // frmMain picViewport_MouseDown: a left click only looks ("You see a <monster>!"); Ctrl attacks.
  if (
    x === ui.current.state.x &&
    y === ui.current.state.y &&
    ui.current.groundItems?.some(i => i.x === x && i.y === y)
  ) {
    pickup();
    return;
  }
  // The original's left click: "You see …" for the tile (and MAPCLICK scripts),
  // then a player's description (CLICKPLAYER).
  const p = ui.current.players?.find(p => p.x === x && p.y === y && p.name && p.status !== 25);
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

for (const b of document.querySelectorAll('#touch-pad [data-direction]')) {
  b.addEventListener('pointerdown', e => {
    e.preventDefault();
    b.setPointerCapture?.(e.pointerId);
    ui.walk = null;
    ui.touchDir = b.dataset.direction;
    move(ui.touchDir, {running: ui.touchRun});
  });
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'])
    b.addEventListener(end, () => {
      if (ui.touchDir === b.dataset.direction) ui.touchDir = null;
    });
}
const attackButton = document.querySelector('#touch-actions [data-touch="attack"]');
attackButton.addEventListener('pointerdown', e => {
  e.preventDefault();
  ui.ctrlHeld = true;
  attackFacing();
});
for (const end of ['pointerup', 'pointercancel', 'pointerleave'])
  attackButton.addEventListener(end, () => {
    ui.ctrlHeld = false;
  });
document.querySelector('#touch-actions [data-touch="pickup"]').addEventListener('click', pickup);
document.querySelector('#touch-actions [data-touch="run"]').addEventListener('click', e => {
  ui.touchRun = !ui.touchRun;
  e.currentTarget.setAttribute('aria-pressed', String(ui.touchRun));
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
      sessionId: ui.sessionId,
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
  if (ui.mapIndex.some(m => m.id === id)) command('/api/jump', {mapId: id});
  else announce('No such map.', true);
});
$('overlay').addEventListener('change', render);

/* ------------------------------------------------------------------ session lifecycle */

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
  if (ui.busy) return;
  if (ui.startupRunning) {
    $('account-status').textContent = 'Loading…';
    await startupDone;
    if (ui.busy || ui.startupRunning) return;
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
    ui.sessionId = login.sessionId;
    saveSession(ui.sessionId);
    $('account-password').value = '';
    await start();
  } catch (error) {
    status.textContent = error.message;
    status.classList.add('error');
  } finally {
    for (const id of ['account-login', 'account-register']) $(id).disabled = false;
  }
});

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

$('email-form').addEventListener('submit', async e => {
  e.preventDefault();
  const fb = $('email-feedback');
  fb.classList.remove('error');
  try {
    const r = await api('/api/account', {
      action: 'email',
      sessionId: ui.sessionId,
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

/* ------------------------------------------------------------------ QA snapshot (read-only) */
Object.defineProperty(window, '__debug', {
  value: Object.freeze({
    state: () =>
      Object.freeze({
        state: ui.current ? structuredClone(ui.current.state) : null,
        identity: ui.current?.identity ? structuredClone(ui.current.identity) : null,
        inventory: ui.current?.inventory ? structuredClone(ui.current.inventory) : null,
        character: ui.current?.character ? structuredClone(ui.current.character) : null,
        guild: ui.current?.guild ? structuredClone(ui.current.guild) : null,
        outdoorLight: ui.current?.outdoorLight ?? 0,
        players: structuredClone(ui.current?.players ?? []),
        groundItems: structuredClone(ui.current?.groundItems ?? []),
        combat: ui.current?.combat ? structuredClone(ui.current.combat) : null,
        mapId: ui.current?.state.mapId ?? null,
        openWindow: ui.openWindow,
        sidePanel,
        effect: ui.current?.projectileEffect ? sampleEffect(ui.current.projectileEffect, Date.now()) : null,
        chat: [...$('chat-log').children].map(li => li.textContent).slice(-30),
        ready: ui.ready,
        busy: ui.busy,
      }),
  }),
});

start();

// What the client's modules (public/client/) use from here.
export {
  $,
  DELTA,
  DIRS,
  FORCED_WEATHER,
  KEY_DEFAULTS,
  KEY_LABELS,
  PERF,
  PREFS_KEY,
  SESSION_KEY,
  ambient,
  animations,
  attackedMonsters,
  barAnim,
  canvas,
  coarse,
  combatFx,
  creatorChoice,
  ctx,
  curCtx,
  edgeSweep,
  floatTexts,
  hoverAt,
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
  prefs,
  publicChat,
  seenMonsterAttacks,
  session0,
  shown,
  sidePanel,
  skyFade,
  splashes,
  statsCtx,
  stepMarks,
  tells,
  transition,
  updateMusic,
  visualEffects,
  weather,
};
