// The inspector: Map fixes (server: game/editor/map-fix.mjs). What looks wrong across the maps,
// each shown before and after its fix, to apply one at a time - or dismiss.
import {$, api, h, q, toast} from './base.mjs';
import {calls} from './calls.mjs';
import {ui} from './state.mjs';

const KIND = {
  edge: 'Missing edge piece',
  hole: 'Black hole',
  blink: 'Blinking piece',
  gap: 'Block never filled',
  under: 'Wrong ground under an edge',
  rogue: 'Stray piece',
  black: 'Object on black',
  rock: 'Mountain edge gap',
  stair: 'Staircase shore (by hand)',
};
const view = {proposals: [], kind: 'all', loading: false};
const DISMISSED = 'inspector-mapfix-dismissed';
// (a damaged or blocked stored list counts as empty: it threw, and the whole tab failed to show)
const dismissed = () => {
  try {
    const v = JSON.parse(localStorage.getItem(DISMISSED) ?? '[]');
    return new Set(Array.isArray(v) ? v : []);
  } catch {
    return new Set();
  }
};

async function loadMapFixes() {
  if (view.loading) return;
  view.loading = true;
  $('list').replaceChildren(h('li', {class: 'muted'}, 'Looking over every map…'));
  try {
    view.proposals = (await api('/api/inspector/map-fixes' + q({}))).proposals;
  } catch (e) {
    toast(e.message, true);
  } finally {
    view.loading = false;
  }
  if (ui.tab === 'mapfixes') renderList();
}

function renderList() {
  const hidden = dismissed(),
    f = ($('search').value ?? '').toLowerCase(),
    shown = view.proposals.filter(
      p =>
        !hidden.has(p.key) &&
        (view.kind === 'all' || p.kind === view.kind) &&
        (!f || `${p.map} ${p.mapName}`.toLowerCase().includes(f)),
    );
  const counts = kind =>
    view.proposals.filter(p => !hidden.has(p.key) && (kind === 'all' || p.kind === kind)).length;
  $('list').replaceChildren(
    h(
      'li',
      {class: 'mapfix-filter'},
      h(
        'select',
        {
          onchange: e => {
            view.kind = e.target.value;
            renderList();
          },
        },
        ...['all', ...Object.keys(KIND)].map(k =>
          h(
            'option',
            {value: k, selected: view.kind === k},
            `${k === 'all' ? 'Everything' : KIND[k]} (${counts(k)})`,
          ),
        ),
      ),
      hidden.size
        ? h(
            'button',
            {
              onclick: () => {
                localStorage.removeItem(DISMISSED);
                renderList();
              },
            },
            `Show ${hidden.size} dismissed`,
          )
        : null,
    ),
    ...shown.map(p =>
      h(
        'li',
        {
          class: 'mapfix-item',
          'aria-current': String(ui.selected === p.key),
          onclick: () => {
            ui.selected = p.key;
            renderList();
            showFix(p);
          },
        },
        h('b', {}, `${p.mapName || 'Map ' + p.map}`),
        h(
          'div',
          {class: 'muted'},
          `${KIND[p.kind]} · map ${p.map} (${p.center[0]}, ${p.center[1]}) · ${p.tiles.length} tile${p.tiles.length === 1 ? '' : 's'}`,
        ),
      ),
    ),
  );
}

// The tiles around a proposal, drawn as the game draws them (ground, then ground2 and bg1 / fg1
// over it with black clear), before and after its changes; the changed tiles outlined.
function picture(map, p, after) {
  const pad = 3,
    x0 = Math.max(0, p.box[0] - pad),
    y0 = Math.max(0, p.box[1] - pad),
    x1 = Math.min(map.width - 1, Math.max(p.box[2] + pad, x0 + 8)),
    y1 = Math.min(map.height - 1, Math.max(p.box[3] + pad, y0 + 8));
  const canvas = h('canvas', {width: (x1 - x0 + 1) * 32, height: (y1 - y0 + 1) * 32, class: 'mapfix-shot'}),
    g = canvas.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, canvas.width, canvas.height);
  const changed = new Map(p.tiles.map(t => [`${t.x},${t.y}`, t]));
  const tileAt = (x, y) => {
    const c = map.chunks.get(`${Math.floor(x / 12)},${Math.floor(y / 12)}`);
    const v =
      c?.[(y % 12) * 12 + (x % 12)] ?? (after && changed.has(`${x},${y}`) ? [0, 0, 0, 0, 0, 0] : null);
    if (!v) return null;
    const t = {ground: v[0], ground2: v[1], bg1: v[2], bg2: v[3], fg1: v[4], fg2: v[5]};
    if (after) for (const ch of changed.get(`${x},${y}`)?.changes ?? []) t[ch.field] = ch.to;
    return t;
  };
  const draw = (sheet, v, px, py) => {
    if (!(v > 0)) return;
    g.drawImage(sheet, ((v - 1) % 7) * 32, Math.floor((v - 1) / 7) * 32, 32, 32, px, py, 32, 32);
  };
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const t = tileAt(x, y);
      if (!t) continue;
      const px = (x - x0) * 32,
        py = (y - y0) * 32;
      draw(ui.sheets.tiles, t.ground, px, py);
      for (const l of ['ground2', 'bg1', 'fg1']) draw(ui.sheets.overlay, t[l], px, py);
    }
  g.strokeStyle = after ? '#6cdc6c' : '#e8b04a';
  g.lineWidth = 2;
  for (const t of p.tiles) g.strokeRect((t.x - x0) * 32 + 1, (t.y - y0) * 32 + 1, 30, 30);
  return canvas;
}

async function showFix(p) {
  const editor = $('editor');
  editor.replaceChildren(h('p', {class: 'muted'}, 'Loading the map…'));
  let map;
  try {
    const r = await api('/api/inspector/map' + q({id: p.map}));
    map = {
      width: r.map.width,
      height: r.map.height,
      chunks: new Map(r.map.chunks.map(c => [`${c.x},${c.y}`, c.tiles])),
    };
  } catch (e) {
    editor.replaceChildren(h('p', {class: 'muted'}, e.message));
    return;
  }
  if (ui.selected !== p.key) return;
  const changes = p.tiles
    .slice(0, 20)
    .map(t => `(${t.x}, ${t.y}) ${t.changes.map(c => `${c.field} ${c.from} → ${c.to}`).join(', ')}`);
  editor.replaceChildren(
    h('h2', {}, `${KIND[p.kind]} — ${p.mapName || 'map ' + p.map}`),
    h(
      'p',
      {class: 'muted'},
      `Map ${p.map}, tiles (${p.box[0]}, ${p.box[1]}) to (${p.box[2]}, ${p.box[3]}). ` +
        (p.fixable
          ? 'Compare the two: apply only if the right one is clearly better.'
          : 'Reported only: this needs reshaping by hand in the map editor.'),
    ),
    h(
      'div',
      {class: 'mapfix-pair'},
      h('figure', {}, h('figcaption', {}, 'Now'), picture(map, p, false)),
      p.fixable ? h('figure', {}, h('figcaption', {}, 'With the fix'), picture(map, p, true)) : null,
    ),
    h(
      'div',
      {class: 'actions'},
      p.fixable
        ? h(
            'button',
            {
              class: 'primary',
              onclick: async e => {
                e.target.disabled = true;
                try {
                  const r = await api('/api/inspector/map-fixes', {key: p.key});
                  toast(r.message);
                  view.proposals = view.proposals.filter(x => x.key !== p.key);
                  ui.selected = null;
                  editor.replaceChildren(h('p', {class: 'muted'}, r.message));
                  renderList();
                } catch (err) {
                  toast(err.message, true);
                  e.target.disabled = false;
                }
              },
            },
            'Apply fix',
          )
        : null,
      h('button', {onclick: () => calls.goToTile(p.map, p.center[0], p.center[1])}, 'Open in map editor'),
      h(
        'button',
        {
          onclick: () => {
            localStorage.setItem(DISMISSED, JSON.stringify([...dismissed(), p.key]));
            ui.selected = null;
            editor.replaceChildren(h('p', {class: 'muted'}, 'Dismissed (Show dismissed brings it back).'));
            renderList();
          },
        },
        'Dismiss',
      ),
    ),
    h(
      'details',
      {},
      h('summary', {}, `What changes (${p.tiles.length} tiles)`),
      h('pre', {}, changes.join('\n')),
    ),
  );
}

export {loadMapFixes, renderList as renderMapFixes};
