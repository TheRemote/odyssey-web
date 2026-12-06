import {calls} from './calls.mjs';
// The browser client's getting around (split from public/app.mjs; app.mjs wires the page).
import {$} from './dom.mjs';
import {PERF, lighting, mapTip, minimapCtx, movement} from './page.mjs';
import {TileColors, buildOverview, drawMinimap, drawWorldMap, heading, routeTarget} from '../navigation.mjs';
import {ZOOMS, render} from './viewport.mjs';
import {announce} from './status.mjs';
import {api, storage} from './utils.mjs';
import {prefs, queueSync, savePrefs} from './settings.mjs';
import {prepare} from './scaling.mjs';
import {edgeAt, tileAt} from '../world-map.mjs';
import {ui} from './state.mjs';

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

let tileColors = null,
  worldMapView = null;
ui.worldMapDrawn = 0;

function drawSideMinimap(map, centre) {
  prepare(minimapCtx, 256, 240);
  minimapCtx.fillStyle = '#05060a';
  minimapCtx.fillRect(0, 0, 256, 240);
  const image = overviewFor(map);
  if (image)
    minimapView = drawMinimap(minimapCtx, image, {
      map,
      state: ui.current.state,
      centre,
      players: calls.mapPlayers(),
      party: calls.partyIds(),
      landmarks: landmarksFor(map),
      explored: exploredFor(map),
      monsters: ui.current.combat?.monsters,
      npcs: ui.current.npcs,
      route: ui.questRoute?.ahead ?? ui.questRoute?.path, // the way to the step followed
      at: {x: 0, y: 0},
      // The panel's shape (wider than tall): the same scale, a few more tiles across.
      width: 256,
      height: 240,
      tiles: MINIMAP_TILES[prefs.minimapZoom] ?? 36,
    });
  else {
    minimapCtx.fillStyle = '#4d546b';
    minimapCtx.font = '11px Verdana, sans-serif';
    minimapCtx.textAlign = 'center';
    minimapCtx.fillText('Drawing the map…', 128, 120);
  }
  // (The waypoint's next step is shown over the game view, quests.mjs followStep; it was also
  // under the minimap, from the guide rather than the step followed, and didn't always match.)
  const cap = $('minimap-caption');
  if (!cap.hidden) cap.hidden = true;
}

function renderLegend() {
  for (const b of document.querySelectorAll('#map-legend [data-layer]'))
    b.setAttribute('aria-pressed', String(prefs.mapLayers[b.dataset.layer] !== false));
}

// Landmarks (shops, banks, repairers, quest entrances) of the map you are on, from the server.
// A map's landmarks (shops, banks, quest entrances), kept per map: asked for as soon as a map
// is entered (a failed ask is retried after 2 s), and asked again when the quests completed
// change (a done quest's entrance mark goes).
const landmarkCache = new Map();

function landmarksFor(map) {
  const done = ui.current?.questState?.completed?.length ?? 0,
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
ui.explored = {key: null, maps: new Map(), dirty: false, savedAt: 0};

function exploredStore() {
  const key = `odyssey.explored.${ui.current?.identity?.name ?? ''}`;
  if (ui.explored.key !== key) {
    ui.explored = {key, maps: new Map(), dirty: false, savedAt: 0};
    const saved = storage(() => JSON.parse(localStorage.getItem(key) || '{}'), {}) ?? {};
    for (const [m, list] of Object.entries(saved))
      ui.explored.maps.set(Number(m), new Set(String(list).split(';').filter(Boolean)));
  }
  return ui.explored;
}

function exploredFor(map) {
  return exploredStore().maps.get(map.id) ?? new Set();
}

function exploreTick() {
  if (!ui.current?.map || !ui.current.identity?.name) return;
  const e = exploredStore(),
    s = ui.current.state,
    map = ui.current.map;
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

const SERVICE_NAMES = {shop: 'Shop', trade: 'Trade', sell: 'Buys items', bank: 'Bank', repair: 'Repair'};

function markAt(t, r) {
  if (!ui.current?.map || !t) return null;
  const map = ui.current.map,
    d = (x, y) => Math.max(Math.abs(x - t.x), Math.abs(y - t.y)),
    best = [];
  const add = (x, y, text, rank) => {
    const dist = d(x, y);
    if (dist <= r) best.push({dist, rank, text});
  };
  const target = ui.questRoute?.focus ?? routeTarget(ui.questRoute?.ahead ?? ui.questRoute?.path, map.id),
    q = ui.questRoute && ui.quests.list?.find(q => q.id === ui.questRoute.quest);
  if (target && ui.questRoute)
    add(
      target.x,
      target.y,
      `Waypoint: ${calls.questName(ui.questRoute.quest)}${q ? ` (level ${q.minLevel}${q.pk ? ', PK' : ''})` : ''}${target && ui.questRoute.path.at(-1)?.[0] !== map.id ? ' — the way leaves this map here' : ''}`,
      0,
    );
  add(ui.current.state.x, ui.current.state.y, 'You', 1);
  const lm = landmarkCache.get(map.id)?.data ?? null;
  for (const n of lm?.npcs ?? [])
    add(
      n.x,
      n.y,
      `${n.name}${n.services?.length ? ` — ${n.services.map(s => SERVICE_NAMES[s]).join(', ')}` : ''}${n.via ? ` (inside ${n.via})` : ''}`,
      2,
    );
  for (const x of lm?.quests ?? []) add(x.x, x.y, `Quest: ${x.name} (level ${x.minLevel})`, 2);
  for (const p of calls.mapPlayers())
    if (p.name && !p.dead) add(p.x, p.y, `${p.name}${calls.partyIds().has(p.id) ? ' (party)' : ''}`, 3);
  for (const n of ui.current.npcs ?? []) add(n.x, n.y, n.name, 4);
  for (const m of ui.current.combat?.monsters ?? []) add(m.x, m.y, m.name, 4);
  if (!best.length && ui.questRoute?.path?.some(([m, x, y]) => m === map.id && d(x, y) <= r))
    return `The way to ${calls.questName(ui.questRoute.quest)}`;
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

// Clicking the minimap opens the full map (click a place there to walk to it).
let minimapView = null;

// Minimap zoom: tiles across (the − and + buttons, the mouse wheel over it, or its key).
const MINIMAP_TILES = [24, 36, 52, 72];

function setMinimapZoom(z) {
  prefs.minimapZoom = Math.max(0, Math.min(MINIMAP_TILES.length - 1, z));
  savePrefs();
  $('minimap-in').disabled = prefs.minimapZoom === 0;
  $('minimap-out').disabled = prefs.minimapZoom === MINIMAP_TILES.length - 1;
}

// Kept for every map visited (by the map object: a new version of a map is a new object), so
// coming back out of a shop shows the overworld's at once instead of drawing it again; each
// build stores its own map's picture (a map change mid-build no longer loses the new one).
const overviews = new WeakMap(),
  overviewBuilding = new WeakSet();

function overviewFor(map) {
  const done = overviews.get(map);
  if (done) return done;
  if (!overviewBuilding.has(map) && ui.sheets) {
    overviewBuilding.add(map);
    (globalThis.requestIdleCallback ?? (f => setTimeout(f, 30)))(() => {
      tileColors ??= new TileColors(ui.sheets.tiles, ui.sheets.overlays);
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
  calls.renderWindow();
}

const worldPoint = e => {
  const r = $('worldmap-canvas').getBoundingClientRect();
  return {x: ((e.clientX - r.left) / r.width) * 830, y: ((e.clientY - r.top) / r.height) * 556};
};

// The waypoint line in the Quests panel: steps left and which way the route heads on this map.
function questDistance() {
  const el = $('quest-distance');
  if (!el) return;
  const steps = ui.questRoute?.path?.length ?? 0,
    target =
      ui.current &&
      (ui.questRoute?.focus ??
        routeTarget(ui.questRoute?.ahead ?? ui.questRoute?.path, ui.current.state.mapId));
  const on = !!(ui.quests.waypoint && steps);
  el.hidden = !on || ui.sidePanel !== 'quests';
  if (!on) return;
  const way = target ? heading(target.x - ui.current.state.x, target.y - ui.current.state.y) : '';
  el.textContent = `${calls.questName(ui.quests.waypoint)}: ${steps} step${steps === 1 ? '' : 's'} away${way && way !== 'here' ? `, ${way}` : ''}`;
}

function toggleWorldMap() {
  if (ui.openWindow === 'worldmap') calls.closeWindow();
  else {
    worldZoom.zoom = 1;
    worldZoom.cx = null;
    worldZoom.cy = null;
    calls.showWindow('worldmap');
  }
}

function drawWorld() {
  if (!ui.current?.map) return;
  const map = ui.current.map;
  prepare($('worldmap-canvas').getContext('2d'), 830, 556);
  if (worldZoom.cx === null) {
    worldZoom.cx = ui.current.state.x + 0.5;
    worldZoom.cy = ui.current.state.y + 0.5;
  }
  worldMapView = drawWorldMap($('worldmap-canvas'), overviewFor(map), {
    size: {w: 830, h: 556},
    view: worldZoom,
    layers: prefs.mapLayers,
    map,
    state: ui.current.state,
    players: calls.mapPlayers(),
    party: calls.partyIds(),
    landmarks: landmarksFor(map),
    explored: exploredFor(map),
    monsters: ui.current.combat?.monsters,
    npcs: ui.current.npcs,
    route: ui.questRoute?.ahead ?? ui.questRoute?.path, // the way to the step followed
    target: ui.questRoute?.focus ?? routeTarget(ui.questRoute?.ahead ?? ui.questRoute?.path, map.id),
  });
  const zone = ui.current.zone?.name || map.name || '';
  $('worldmap-title').textContent = zone && zone !== map.name ? `${map.name} — ${zone}` : map.name || 'Map';
}

// Click to walk (the map window): the server finds the way with the quest guides' router
// (doors, warps, map edges), and it is taken one step at a time through move(), so the pace and
// the server's checks are the usual ones. A movement key, death, or falling off the way stops it.
let walkAsk = 0;
ui.walk = null;

async function walkTo(target, tries = 0) {
  if (!ui.current?.map) return;
  const s = ui.current.state,
    ask = ++walkAsk;
  ui.walk = null;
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
  ui.walk = {path: r.path, target, mapId: ui.current.state.mapId, wait: 0, tries};
}

function stepWalk() {
  if (!ui.walk || !ui.current) return;
  const s = ui.current.state;
  if (s.hp <= 0 || ui.current.death) {
    ui.walk = null;
    return;
  }
  // Where on the way the player is now (the latest point matching), then the next point.
  let i = -1;
  for (let k = ui.walk.path.length - 1; k >= 0; k--) {
    const [m, x, y] = ui.walk.path[k];
    if (m === s.mapId && x === s.x && y === s.y) {
      i = k;
      break;
    }
  }
  if (i >= 0) {
    ui.walk.path = ui.walk.path.slice(i + 1);
    ui.walk.wait = 0;
  }
  if (!ui.walk.path.length) {
    ui.walk = null;
    return;
  }
  const [m, x, y] = ui.walk.path[0],
    dx = x - s.x,
    dy = y - s.y;
  if (m === s.mapId && Math.abs(dx) + Math.abs(dy) === 1) {
    calls.move(dx > 0 ? 'right' : dx < 0 ? 'left' : dy > 0 ? 'down' : 'up');
    return;
  }
  // Not next to the way (a warp still landing, or pushed off): wait a moment, then ask again.
  if (++ui.walk.wait > 90) {
    const {target, tries} = ui.walk;
    ui.walk = null;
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
  if (!el || !ui.current) return;
  // Frame rate and ping are for checking a slow connection: off unless chosen in Options.
  el.hidden = !prefs.netstats;
  if (!prefs.netstats) return;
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
  if (ui.touchDir) calls.move(ui.touchDir, {running: ui.touchRun});
  if (ui.ctrlHeld) calls.attackFacing();
  // Every display frame: the view scrolls with the player, so a capped rate shows as judder.
  if (ui.current) {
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

export {
  MINIMAP_TILES,
  animate,
  drawWorld,
  exploreTick,
  markAt,
  minimapView,
  notePing,
  openStep,
  questDistance,
  renderLegend,
  setMinimapZoom,
  setZoom,
  shortWalk,
  showMapTip,
  toggleWorldMap,
  walkTo,
  worldMapView,
  worldPoint,
  worldZoom,
  zoomWorld,
};

// Called from lower parts of the client through calls (client/calls.mjs).
Object.assign(calls, {drawSideMinimap, drawWorld, renderLegend, setMinimapZoom, viewCamera});

// A step the client can take at once (the server's rules, game/world/movement.mjs): a map edge
// that isn't blocked, the tile walkable (lights, light dampening and damage tiles that won't
// kill included), and no directional wall in the way. hp: the walker's health (damage tiles).
const WALKABLE = new Set([0, 5, 6, 7, 10, 17, 18, 21, 22, 23]);
const STEP = {up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0]};
function openStep(map, x, y, direction, hp = Infinity) {
  if (edgeAt(map, x, y, direction)) return false;
  const [dx, dy] = STEP[direction],
    from = tileAt(map, x, y),
    to = tileAt(map, x + dx, y + dy);
  if (!from || !to) return false;
  // A directional wall blocks only the directions its bits name (leaving by bit 1/2/4/7,
  // entering by 3/0/6/5 for up/down/left/right); any other way is a normal step.
  const bits = {up: [1, 3], down: [2, 0], left: [4, 6], right: [7, 5]}[direction];
  if (
    (from.att === 17 && from.attData[0] & (1 << bits[0])) ||
    (to.att === 17 && to.attData[0] & (1 << bits[1]))
  )
    return false;
  // A script tile with no script (the server says which have one) is a floor like any other.
  const inert =
      ui.current?.scriptTiles && !ui.current.scriptTiles.some(([a, b]) => a === x + dx && b === y + dy),
    open = t =>
      WALKABLE.has(t.att) ||
      (t.att === 11 && inert) ||
      (t.att === 19 && !(t.attData[2] & 1)) ||
      (t.att === 20 && !(t.attData[3] & 1)) ||
      (t.att === 9 && t.attData[0] < hp);
  return !(
    from.att2 === 17 ||
    to.att2 === 17 ||
    !open(to) ||
    !(WALKABLE.has(to.att2) || (to.att2 === 11 && inert))
  );
}

// The shortest walk (up to `limit` steps, staying on this map) from (x, y) to (tx, ty):
// [[mapId, x, y], ...] without the start, or null. For joining a waypoint's line a few tiles
// away along tiles rather than in a straight (often diagonal) line.
function shortWalk(map, mapId, x, y, tx, ty, limit = 8, hp = Infinity) {
  const key = (a, b) => `${a},${b}`,
    prev = new Map([[key(x, y), null]]),
    queue = [[x, y, 0]];
  for (let i = 0; i < queue.length; i++) {
    const [cx, cy, d] = queue[i];
    if (cx === tx && cy === ty) {
      const out = [];
      for (let k = key(cx, cy); k !== key(x, y); k = prev.get(k))
        out.unshift([mapId, ...k.split(',').map(Number)]);
      return out;
    }
    if (d >= limit) continue;
    for (const [dir, [dx, dy]] of Object.entries(STEP)) {
      const nx = cx + dx,
        ny = cy + dy,
        k = key(nx, ny);
      if (prev.has(k) || !openStep(map, cx, cy, dir, hp)) continue;
      prev.set(k, key(cx, cy));
      queue.push([nx, ny, d + 1]);
    }
  }
  return null;
}
