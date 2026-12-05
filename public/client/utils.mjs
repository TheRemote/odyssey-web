// The browser client's utils (split from public/app.mjs; app.mjs wires the page).
import {ui} from './state.mjs';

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

const SESSION_KEY = 'odyssey.exploration.sessionId';

// Tile layers are drawn once per 12x12 block into a cached image: 'below' (ground,
// ground 2, background) under the actors and 'above' (foreground) over them, so a
// frame draws a few block images instead of ~1,000 tiles. A block with animated
// tiles (bg2/fg2) keeps one image per animation frame; opening or closing a door
// redraws only its block; an edited or different map starts afresh.
const BLOCK = 12 * 32,
  tileCache = {map: null, opened: new Set(), images: new Map(), animated: new Map()};

// One 32x32 frame of a sheet as its own small canvas (cached): drawn scaled, a frame cut
// straight from the sheet can show a sliver of its neighbour at its edge (the scaler reads one
// texel past the frame); on its own it has nothing next to it to read.
const frameCache = new Map();

function storage(fn, fallback = null) {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

export {BLOCK, api, clearSession, frameCache, loadArtwork, readSession, saveSession, storage, tileCache};
