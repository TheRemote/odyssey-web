import './inspector/dashboard.mjs';
import './inspector/map-forms.mjs';
import './inspector/map-panel.mjs';
import './inspector/map-state.mjs';
import './inspector/map-tiles.mjs';
import './inspector/vocabulary.mjs';
import './inspector/world-options.mjs';
import {$, api, ed, q, toast} from './inspector/base.mjs';
import {applyUndo} from './inspector/map-undo.mjs';
import {draw} from './inspector/map-drawing.mjs';
import {flagView} from './inspector/flags.mjs';
import {kindKey} from './inspector/helpers.mjs';
import {renderMapFixes} from './inspector/map-fixes.mjs';
import {loadSheets} from './inspector/artwork.mjs';
import {newScript, script} from './inspector/scripts.mjs';
import {openMapEditor} from './inspector/map-editor.mjs';
import {regionUp, removeSelected, select} from './inspector/map-regions.mjs';
import {renderList, switchTab} from './inspector/shell.mjs';
import {renderRecord} from './inspector/records.mjs';
import {showOpenReports} from './inspector/reports.mjs';
import {ui, worldView} from './inspector/state.mjs';

const SESSION_KEY = 'odyssey.exploration.sessionId';
ui.sessionId = null;
ui.sheets = null;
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

/* ---------------------------------------------------------------- artwork */

/* ---------------------------------------------------------------- vocabularies (original editor captions) */

/* ---------------------------------------------------------------- generic helpers */

/* ---------------------------------------------------------------- shell */

for (const b of document.querySelectorAll('#tabs button'))
  b.addEventListener('click', () => switchTab(b.dataset.tab));
$('search').addEventListener('input', e => {
  ui.filter = e.target.value;
  if (ui.tab === 'mapfixes') renderMapFixes();
  else renderList();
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
    ui.sessionId = data.sessionId;
    store.set(ui.sessionId);
    await start();
  } catch (err) {
    status.textContent = err.message;
    status.classList.add('error');
  }
});
async function start() {
  ui.sessionId = ui.sessionId || store.get();
  if (!ui.sessionId) {
    $('login').hidden = false;
    return;
  }
  try {
    [ui.content, ui.sheets] = await Promise.all([
      api('/api/inspector/content' + q({})),
      ui.sheets ? Promise.resolve(ui.sheets) : loadSheets(),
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
