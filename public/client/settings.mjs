import {calls} from './calls.mjs';
// The player's settings (options, key bindings, the explored map): kept in the browser and with
// the character on the server (/api/prefs), loaded once when the page opens.
import {$} from './dom.mjs';
import {FX_ALWAYS, FX_DEFAULTS} from '../fx.mjs';
import {api, frameCache, storage, tileCache} from './utils.mjs';
import {ui} from './state.mjs';

const PREFS_KEY = 'odyssey.preferences';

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
    footsteps: true,
    broadcasts: true,
    names: true,
    lighting: true,
    damageNumbers: true,
    chatTimes: false,
    netstats: false,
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
  // Chat times were shown by default until 2026-12; they are off now (the time is on each line's
  // tooltip). Once for everyone; Options turns them back on.
  if ((saved.chatVersion ?? 0) < 1) p.chatTimes = false;
  p.chatVersion = 1;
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
  const name = ui.current?.identity?.name ?? '';
  const read = k => storage(() => JSON.parse(localStorage.getItem(k) || 'null'), null);
  return {prefs, explored: read(`odyssey.explored.${name}`), start: read(`odyssey.start.${name}`)};
}

function queueSync() {
  if (!syncState.loaded || !ui.sessionId) return;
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
    api('/api/prefs', {sessionId: ui.sessionId, data})
      .then(() => {
        syncState.lastSent = data;
      })
      .then(() =>
        storage(() => localStorage.setItem(`${SYNC_AT}.${ui.current?.identity?.name}`, String(Date.now()))),
      )
      .catch(() => {});
  }, 3000);
}

async function syncLoad() {
  const name = ui.current?.identity?.name;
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
        if ((b.prefs.chatVersion ?? 0) < 1) prefs.chatTimes = false;
        prefs.chatVersion = 1;
        frameCache.clear();
        tileCache.images.clear();
        storage(() => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)));
      }
      if (b.explored)
        storage(() => localStorage.setItem(`odyssey.explored.${name}`, JSON.stringify(b.explored)));
      if (b.start) storage(() => localStorage.setItem(`odyssey.start.${name}`, JSON.stringify(b.start)));
      storage(() => localStorage.setItem(`${SYNC_AT}.${name}`, String(r.at)));
      ui.explored = {key: null, maps: new Map(), dirty: false, savedAt: 0};
      calls.renderOptions?.();
      calls.renderLegend?.();
      $('chat-log').classList.toggle('times', !!prefs.chatTimes);
      calls.retimeChat?.();
      calls.setMinimapZoom?.(prefs.minimapZoom ?? 1);
      try {
        syncState.lastSent = JSON.stringify(syncBlob());
      } catch {}
    }
  } catch {}
  syncState.loaded = true;
  queueSync();
  calls.maybeWelcome();
  calls.showNews();
}

const keyName = k =>
  ({' ': 'Space', enter: 'Enter', control: 'Ctrl', alt: 'Alt', "'": "' (quote)", ';': '; (semicolon)'})[k] ??
  (k.length === 1 ? k.toUpperCase() : k);

export {KEY_DEFAULTS, KEY_LABELS, SLOTS, fxVersion, keyName, prefs, queueSync, savePrefs, syncLoad};
