// The quest guide pages: /quests/ lists the quests, /quests/<number> shows one quest's way
// step by step (server.mjs /api/quest-guide, made from the same route as the in-game
// waypoint). Each step's picture is drawn here from the live map with the game's own tile and
// object art, with the way traced over it, so a guide follows the maps as they are edited.
import {expandMap} from '/world-map.mjs';
import {drawObject} from '/hud.mjs';

const $ = id => document.getElementById(id);
function h(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === 'class') e.className = v;
    else if (k in e && typeof v !== 'string') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...children.flat().filter(c => c != null && c !== false));
  return e;
}
async function get(url, {cache = 'no-store'} = {}) {
  const r = await fetch(url, {cache, headers: {Accept: 'application/json'}});
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error(data?.error ?? `The server returned HTTP ${r.status}.`);
  return data;
}
const main = $('main');
const show = (...nodes) => main.replaceChildren(...nodes);

/* --------------------------------------------------------------- art */
const image = src =>
  new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error(`Could not load ${src}`));
    i.src = src;
  });
// Black is transparent on the overlay layers and objects, as in the game.
function blackKey(img) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const x = c.getContext('2d', {willReadFrequently: true});
  x.drawImage(img, 0, 0);
  const p = x.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < p.data.length; i += 4)
    if (!p.data[i] && !p.data[i + 1] && !p.data[i + 2]) p.data[i + 3] = 0;
  x.putImageData(p, 0, 0);
  return c;
}
let art = null;
async function artwork() {
  if (art) return art;
  const [tiles, objects, catalog] = await Promise.all([
    image('/assets/tiles_rsc.png'),
    image('/assets/objects_rsc.png'),
    get('/api/catalog', {cache: 'default'}),
  ]);
  art = {
    tiles,
    overlays: blackKey(tiles),
    objects: blackKey(objects),
    catalog: new Map(catalog.objects.map(o => [o.id, o])),
  };
  return art;
}
const maps = new Map();
function loadMap(id, version) {
  const key = `${id}:${version}`;
  if (!maps.has(key))
    maps.set(
      key,
      get(`/api/map?id=${id}&version=${encodeURIComponent(version)}`, {cache: 'default'}).then(raw => {
        const map = expandMap(raw),
          index = new Map();
        for (const t of map.tiles) index.set(t.y * map.width + t.x, t);
        map.at = (x, y) =>
          x >= 0 && y >= 0 && x < map.width && y < map.height ? index.get(y * map.width + x) : null;
        return map;
      }),
    );
  return maps.get(key);
}

/* --------------------------------------------------------------- a step's picture */
const PAD = 3,
  MIN_W = 13,
  MIN_H = 9;
function viewOf(map, step) {
  const xs = [...step.points.map(p => p[0]), ...step.marks.map(m => m.x)],
    ys = [...step.points.map(p => p[1]), ...step.marks.map(m => m.y)];
  let x0 = Math.min(...xs) - PAD,
    x1 = Math.max(...xs) + PAD,
    y0 = Math.min(...ys) - PAD,
    y1 = Math.max(...ys) + PAD;
  const grow = (a, b, min) => {
    const need = min - (b - a + 1);
    return need > 0 ? [a - Math.floor(need / 2), b + Math.ceil(need / 2)] : [a, b];
  };
  [x0, x1] = grow(x0, x1, MIN_W);
  [y0, y1] = grow(y0, y1, MIN_H);
  // Keep the view on the map where it can.
  const shift = (a, b, max) => {
    if (b - a + 1 >= max) return [0, max - 1];
    if (a < 0) return [0, b - a];
    if (b > max - 1) return [a - (b - max + 1), max - 1];
    return [a, b];
  };
  [x0, x1] = shift(x0, x1, map.width);
  [y0, y1] = shift(y0, y1, map.height);
  return {x0, y0, x1, y1};
}
function drawTile(ctx, sheet, v, px, py) {
  if (!Number.isInteger(v) || v < 1) return;
  const sx = ((v - 1) % 7) * 32,
    sy = Math.floor((v - 1) / 7) * 32;
  if (sy + 32 > art.tiles.naturalHeight) return;
  ctx.drawImage(sheet, sx, sy, 32, 32, px, py, 32, 32);
}
function picture(map, step) {
  const v = viewOf(map, step),
    w = v.x1 - v.x0 + 1,
    hgt = v.y1 - v.y0 + 1;
  const canvas = h('canvas', {
    class: 'shot',
    width: w * 32,
    height: hgt * 32,
    role: 'img',
    'aria-label': `Map of ${step.mapName} for this step`,
  });
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const each = f => {
    for (let y = v.y0; y <= v.y1; y++)
      for (let x = v.x0; x <= v.x1; x++) {
        const t = map.at(x, y);
        if (t) f(t, (x - v.x0) * 32, (y - v.y0) * 32);
      }
  };
  each((t, px, py) => {
    drawTile(ctx, art.tiles, t.ground, px, py);
    drawTile(ctx, art.overlays, t.ground2, px, py);
    drawTile(ctx, art.overlays, t.bg1, px, py);
  });
  // Objects lying on the map (attribute 7) and display objects (attribute 21).
  each((t, px, py) => {
    if (t.att === 7 || t.att === 21)
      drawObject(ctx, art.objects, art.catalog.get(t.attData[0] + t.attData[1] * 256)?.sprite, px, py);
  });
  each((t, px, py) => drawTile(ctx, art.overlays, t.fg1, px, py));
  // The way: a dark outline under a bright dotted line, a green start and a ring where
  // something is to be done; a gold diamond on the quest's end.
  const c = ([x, y]) => [(x - v.x0) * 32 + 16, (y - v.y0) * 32 + 16];
  if (step.points.length > 1) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const line = () => {
      ctx.beginPath();
      step.points.forEach((p, i) => {
        const [x, y] = c(p);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.stroke();
    };
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 9;
    line();
    ctx.strokeStyle = '#f0ba50';
    ctx.lineWidth = 4;
    ctx.setLineDash([3, 7]);
    line();
    ctx.setLineDash([]);
  }
  const [sx, sy] = c(step.points[0]);
  ctx.fillStyle = '#4cd964';
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(sx, sy, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  for (const m of step.marks) {
    const [x, y] = c([m.x, m.y]);
    if (m.kind === 'goal') {
      ctx.fillStyle = '#ffd64d';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y - 13);
      ctx.lineTo(x + 10, y);
      ctx.lineTo(x, y + 13);
      ctx.lineTo(x - 10, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(x, y, 13, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#ffd64d';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }
  return canvas;
}

/* --------------------------------------------------------------- pages */
// The description without its own PK note: the badges say it.
const questText = d =>
  String(d ?? '')
    .replace(/\s*(?:It is |This is )?(?:a |not a )?PK area\.?\s*$/i, '')
    .trim();
const badges = q =>
  h(
    'div',
    {class: 'badges'},
    h('span', {class: 'badge'}, `Recommended level ${q.minLevel}+`),
    q.pk ? h('span', {class: 'badge pk'}, 'PK area') : h('span', {class: 'badge'}, 'Not a PK area'),
  );
async function index() {
  document.title = 'Quest Guides - The Odyssey Online Classic II';
  const {quests} = await get('/api/quest-guides');
  const sorted = [...quests].sort((a, b) => a.minLevel - b.minLevel || a.id - b.id);
  show(
    h('h1', {}, 'Quest Guides'),
    h(
      'p',
      {class: 'muted'},
      'Step-by-step ways through the quests of The Odyssey Online Classic II, with a map for every step. In the game, open Quests and set a waypoint to be guided along the same way.',
    ),
    h(
      'ul',
      {class: 'quest-list'},
      sorted.map(q =>
        h(
          'li',
          {},
          h(
            'a',
            {href: `/quests/${q.id}`},
            h('span', {class: 'meta'}, `Lv ${q.minLevel}+${q.pk ? ' · PK' : ''}`),
            h('div', {class: 'name'}, q.name),
            q.description ? h('div', {class: 'desc'}, questText(q.description)) : null,
          ),
        ),
      ),
    ),
  );
}
async function guide(id) {
  // A guide still being worked out on the server: say so and ask again.
  let g;
  for (;;) {
    const [r] = await Promise.all([
      fetch(`/api/quest-guide?id=${id}`, {cache: 'no-store', headers: {Accept: 'application/json'}}),
      artwork(),
    ]);
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new Error(data?.error ?? `The server returned HTTP ${r.status}.`);
    if (r.status !== 202) {
      g = data;
      break;
    }
    show(
      h('a', {class: 'back', href: '/quests/'}, '← All quests'),
      h('p', {class: 'muted'}, 'Working out the way for this quest… this page will update by itself.'),
    );
    await new Promise(f => setTimeout(f, 4000));
  }
  const q = g.quest;
  document.title = `${q.name} - Quest Guides - The Odyssey Online Classic II`;
  const head = [
    h('a', {class: 'back', href: '/quests/'}, '← All quests'),
    h('h1', {}, q.name),
    badges(q),
    q.description ? h('p', {}, questText(q.description)) : null,
  ];
  if (!g.found || !g.steps.length) {
    show(...head, h('p', {class: 'muted'}, 'No way to this quest could be found yet.'));
    return;
  }
  const list = h('ol', {class: 'steps'});
  const need = g.needs?.length
    ? [
        h('h2', {class: 'needs-title'}, 'You will need'),
        h(
          'ul',
          {class: 'needs'},
          g.needs.map(n => h('li', {}, h('b', {}, n.name), ` (${n.how})`)),
        ),
        h('p', {class: 'muted'}, 'The steps below collect these on the way.'),
      ]
    : [];
  show(
    ...head,
    ...need,
    h(
      'p',
      {class: 'legend'},
      'On each map: ',
      h('b', {}, 'green'),
      ' is where the step starts, the ',
      h('b', {}, 'dashed gold line'),
      ' is the way, a ',
      h('b', {}, 'gold ring'),
      ' marks something to do and the ',
      h('b', {}, 'gold diamond'),
      ' is the quest’s end.',
    ),
    list,
  );
  for (const step of g.steps) {
    const li = h('li', {}, h('h2', {}, step.mapName), h('p', {}, step.text));
    list.append(li);
    loadMap(step.mapId, g.maps[step.mapId])
      .then(map => {
        li.append(picture(map, step));
        if (step.monsters.length)
          li.append(h('p', {class: 'monsters'}, `Monsters here: ${step.monsters.join(', ')}.`));
      })
      .catch(error => li.append(h('p', {class: 'muted'}, `The map could not be drawn: ${error.message}`)));
  }
}
const m = /^\/quests\/(\d+)\/?$/.exec(location.pathname);
(m ? guide(Number(m[1])) : index()).catch(error =>
  show(h('h1', {}, 'Quest Guides'), h('p', {class: 'muted'}, error.message)),
);
