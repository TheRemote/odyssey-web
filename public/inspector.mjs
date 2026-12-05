// Odyssey Inspector: staff editors for the live world, modelled on the original
// client's frmMapProperties/frmMapAtt map editor and frmObject, frmMonster,
// frmNPC, frmMagic, frmPrefix/frmSuffix and frmHall forms.
import {LAYERS} from './inspector/map-state.mjs';
import {applyUndo} from './inspector/map-undo.mjs';
import {draw} from './inspector/map-drawing.mjs';
import {flagView, worldView} from './inspector/flags.mjs';
import {kindKey} from './inspector/helpers.mjs';
import {loadSheets} from './inspector/artwork.mjs';
import {newScript, script} from './inspector/scripts.mjs';
import {openMapEditor} from './inspector/map-editor.mjs';
import {regionUp, removeSelected, select} from './inspector/map-regions.mjs';
import {renderList, switchTab} from './inspector/shell.mjs';
import {renderRecord} from './inspector/records.mjs';
import {showOpenReports} from './inspector/reports.mjs';
import {ui} from './inspector/state.mjs';
const $ = id => document.getElementById(id);
const SESSION_KEY = 'odyssey.exploration.sessionId';
let sessionId = null,
  sheets = null;
ui.content = null;
ui.tab = 'maps';
ui.selected = null;
ui.draft = null;
ui.filter = '';
const store = {
  get: () => {
    try {
      return localStorage.getItem(SESSION_KEY);
    } catch {
      return null;
    }
  },
  set: v => {
    try {
      localStorage.setItem(SESSION_KEY, v);
    } catch {}
  },
};

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    // value is always the property: a textarea ignores a value attribute (it showed empty).
    else if (k === 'value' || (k in el && typeof v !== 'string')) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
async function api(path, body) {
  // GETs name the session in a header (kept out of addresses and so out of server logs).
  const r = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: body
      ? {'Content-Type': 'application/json', 'X-Session-Id': sessionId ?? ''}
      : {'X-Session-Id': sessionId ?? ''},
    body: body ? JSON.stringify({sessionId, ...body}) : undefined,
    cache: 'no-store',
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(data.error || `HTTP ${r.status}`);
    e.status = r.status;
    e.data = data;
    throw e;
  }
  return data;
}
const q = params => '?' + new URLSearchParams(params);
let toastTimer;
function toast(text, error = false) {
  const t = $('toast');
  t.textContent = text;
  t.classList.toggle('error', error);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), error ? 7000 : 3500);
}

/* ---------------------------------------------------------------- artwork */

/* ---------------------------------------------------------------- vocabularies (original editor captions) */

/* ---------------------------------------------------------------- generic helpers */

/* ---------------------------------------------------------------- shell */

for (const b of document.querySelectorAll('#tabs button'))
  b.addEventListener('click', () => switchTab(b.dataset.tab));
$('search').addEventListener('input', e => {
  ui.filter = e.target.value;
  renderList();
});

try {
  ui.showDeleted = localStorage.getItem('odyssey.inspector.showDeleted') === '1';
} catch {}
{
  const box = $('show-deleted').querySelector('input');
  box.checked = ui.showDeleted;
  box.addEventListener('change', () => {
    ui.showDeleted = box.checked;
    try {
      localStorage.setItem('odyssey.inspector.showDeleted', ui.showDeleted ? '1' : '0');
    } catch {}
    renderList();
  });
}
$('new-record').addEventListener('click', async () => {
  if (ui.tab === 'world') return;
  if (ui.tab === 'scripts') return newScript();
  try {
    const {record} = await api('/api/inspector/new', {kind: ui.tab});
    ui.selected = record[ui.tab === 'maps' ? 'id' : kindKey(ui.tab)];
    ui.draft = record;
    if (ui.tab === 'maps') openMapEditor(record, {isNew: true, stored: false});
    else renderRecord(true);
  } catch (e) {
    toast(e.message, true);
  }
});

/* ---------------------------------------------------------------- world flags */

/* ---------------------------------------------------------------- record editors */

/* ---------------------------------------------------------------- scripts (original EDITSCRIPT) */

addEventListener('beforeunload', e => {
  if (script.dirty || flagView.dirty || worldView.dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
});

/* ---------------------------------------------------------------- world map editor (frmMain map edit + frmMapAtt + frmMapProperties, world maps) */

// packed tile layout

// largest first: Ctrl+wheel down steps right (out)
const ed = {
  mode: 'tiles',
  layer: 'ground',
  tile: 1,
  att: 1,
  attData: [0, 0, 0, 0],
  show: Object.fromEntries(LAYERS.map(([k]) => [k, true])),
  grid: false,
  sources: false,
  zoom: 1,
  undo: [],
  redo: [],
  drag: null,
  canvas: null,
  scroller: null,
  chunks: new Map(),
  dirty: new Set(),
  removed: new Set(),
  sel: null,
  cache: new Map(),
  style: 0,
  frame: 0,
  free: {zone: 3001, area: 3001},
  pick: {key: '', n: 0},
};

// ---- undo: tile strokes keep the chunks they touched; region edits keep the regions

// ---- drawing: each chunk is drawn once into a small canvas at the current zoom

// ---- tiles

// ---- regions: click selects (repeat to cycle), drag moves/resizes the selection, Shift-drag makes a new one

// ---- side panel

addEventListener('keydown', e => {
  if (ui.tab !== 'maps' || !ed.canvas?.isConnected || e.target.closest('input,textarea,select')) return;
  if (e.key === ' ') {
    ed.space = true;
    if (e.target === ed.scroller) e.preventDefault();
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    applyUndo(ed.undo, ed.redo);
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    applyUndo(ed.redo, ed.undo);
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && ed.sel) {
    e.preventDefault();
    removeSelected();
  }
  if (e.key === 'Escape' && ed.sel) select(ed.sel.mode, null);
});
addEventListener('keyup', e => {
  if (e.key === ' ') ed.space = false;
});
addEventListener('mouseup', () => {
  if (!ed.drag) return;
  const d = ed.drag;
  if (d.kind === 'pan' || d.kind === 'paint') {
    if (d.kind === 'paint' && !d.entry.chunks.size) ed.undo.pop();
    ed.drag = null;
    return;
  }
  regionUp();
});
addEventListener('resize', () => draw());

/* ---------------------------------------------------------------- start */
$('login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const status = $('login-status');
  status.textContent = 'Signing in…';
  status.classList.remove('error');
  try {
    const r = await fetch('/api/account', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        action: 'login',
        username: $('login-user').value,
        password: $('login-pass').value,
      }),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || 'Sign-in failed.');
    sessionId = data.sessionId;
    store.set(sessionId);
    await start();
  } catch (err) {
    status.textContent = err.message;
    status.classList.add('error');
  }
});
async function start() {
  sessionId = sessionId || store.get();
  if (!sessionId) {
    $('login').hidden = false;
    return;
  }
  try {
    [ui.content, sheets] = await Promise.all([
      api('/api/inspector/content' + q({})),
      sheets ? Promise.resolve(sheets) : loadSheets(),
    ]);
  } catch (e) {
    $('login').hidden = false;
    $('app').hidden = true;
    $('login-status').textContent = e.status === 403 ? e.message : 'Sign in with a staff account.';
    if (e.status === 403) $('login-status').classList.add('error');
    return;
  }
  $('login').hidden = true;
  $('app').hidden = false;
  $('who').textContent = `Staff access ${ui.content.access}`;
  switchTab('maps');
  // How many reports are open, on the Reports tab (checked again each minute).
  const count = () =>
    api('/api/inspector/reports' + q({}))
      .then(d => showOpenReports(d.open))
      .catch(() => {});
  count();
  setInterval(count, 60000);
}
start();

// What the modules in public/inspector/ use from here.
export {$, api, ed, h, q, sheets, toast};
