// The browser client's utils (split from public/app.mjs; app.mjs wires the page).
import {$, KEY_DEFAULTS, PREFS_KEY, SESSION_KEY, prefs} from '../app.mjs';
import {FX_DEFAULTS, FX_ALWAYS} from '../fx.mjs';
import {frameCache, tileCache} from './viewport.mjs';
import {maybeWelcome} from './hud.mjs';
import {renderLegend, setMinimapZoom} from './getting-around.mjs';
import {renderOptions, showNews} from './window-render.mjs';
import {retimeChat} from './chat-log.mjs';
import {ui} from './state.mjs';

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
        frameCache.clear();
        tileCache.images.clear();
        storage(() => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)));
      }
      if (b.explored)
        storage(() => localStorage.setItem(`odyssey.explored.${name}`, JSON.stringify(b.explored)));
      if (b.start) storage(() => localStorage.setItem(`odyssey.start.${name}`, JSON.stringify(b.start)));
      storage(() => localStorage.setItem(`${SYNC_AT}.${name}`, String(r.at)));
      ui.explored = {key: null, maps: new Map(), dirty: false, savedAt: 0};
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
    const session = body === undefined && ui.sessionId ? {'X-Session-Id': ui.sessionId} : {};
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

export {
  api,
  clearSession,
  fxVersion,
  loadArtwork,
  loadPrefs,
  queueSync,
  readSession,
  savePrefs,
  saveSession,
  storage,
  syncLoad,
};
