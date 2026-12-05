// The inspector's basics: element lookup and building, the API call (with the staff session), messages.
import {LAYERS} from './vocabulary.mjs';
import {ui} from './state.mjs';

// Odyssey Inspector: staff editors for the live world, modelled on the original
// client's frmMapProperties/frmMapAtt map editor and frmObject, frmMonster,
// frmNPC, frmMagic, frmPrefix/frmSuffix and frmHall forms.
const $ = id => document.getElementById(id);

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
      ? {'Content-Type': 'application/json', 'X-Session-Id': ui.sessionId ?? ''}
      : {'X-Session-Id': ui.sessionId ?? ''},
    body: body ? JSON.stringify({sessionId: ui.sessionId, ...body}) : undefined,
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

export {$, api, ed, h, q, toast};
