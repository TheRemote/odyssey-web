// Odyssey Inspector: staff editors for the live world, modelled on the original
// client's frmMapProperties/frmMapAtt map editor and frmObject, frmMonster,
// frmNPC, frmMagic, frmPrefix/frmSuffix and frmHall forms.
import {randomizeTiles} from './randomize-tiles.mjs';
import {WEATHER_OVERRIDES, overrideOf, LIGHT_COLOURS} from './fx.mjs';
const $ = id => document.getElementById(id);
const SESSION_KEY = 'odyssey.exploration.sessionId';
let sessionId = null,
  content = null,
  sheets = null,
  tab = 'maps',
  selected = null,
  draft = null,
  filter = '';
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
const img = src =>
  new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = src;
  });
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
async function loadSheets() {
  const [tiles, sprites, objects, atts] = await Promise.all(
    ['tiles', 'sprites', 'objects', 'atts'].map(n => img(`/assets/${n}_rsc.png`)),
  );
  // Attribute icons are drawn over the map, so their black background is keyed out like the overlays'.
  return {
    tiles,
    overlay: blackKey(tiles),
    sprites: blackKey(sprites),
    objects: blackKey(objects),
    atts: blackKey(atts),
  };
}
function icon(kind, number, size = 24) {
  const c = h('canvas', {width: 32, height: 32});
  c.style.width = c.style.height = size + 'px';
  const x = c.getContext('2d');
  if (kind === 'object' && number > 0)
    x.drawImage(sheets.objects, 0, (number - 1) * 32, 32, 32, 0, 0, 32, 32);
  if (kind === 'sprite' && number > 0)
    x.drawImage(sheets.sprites, 96, (number - 1) * 32, 32, 32, 0, 0, 32, 32);
  if (kind === 'att' && number > 0)
    x.drawImage(
      sheets.atts,
      ((number - 1) % 7) * 32,
      Math.floor((number - 1) / 7) * 32,
      32,
      32,
      0,
      0,
      32,
      32,
    );
  if (kind === 'tile' && number > 0)
    x.drawImage(
      sheets.tiles,
      ((number - 1) % 7) * 32,
      Math.floor((number - 1) / 7) * 32,
      32,
      32,
      0,
      0,
      32,
      32,
    );
  return c;
}

/* ---------------------------------------------------------------- vocabularies (original editor captions) */
const OBJECT_TYPES = [
  'None',
  'Weapon',
  'Shield',
  'Armor',
  'Helmet',
  'Potion',
  'Money',
  'Key',
  'Ring',
  'Guild deed',
  'Projectile weapon',
  'Ammo',
];
const OBJECT_DATA = {
  1: ['Durability (HP/10)', 'Strength'],
  2: ['Durability (HP/10)', '+Defense', '+Magic defense'],
  3: ['Durability (HP/10)', '+Defense', '+Magic defense'],
  4: ['Durability (HP/10)', '+Defense', '+Magic defense'],
  5: ['Potion type', 'Value'],
  7: ['Unlimited use (0 = consumed)'],
  8: ['Ring type', 'Durability / 10', 'Modifier'],
  10: ['Strength', 'Ammo object', 'Ammo object 2', 'Ammo object 3'],
  11: ['Bonus', 'Max', 'Projectile type'],
};
const POTION = ['Gives HP', 'Takes HP', 'Gives mana', 'Takes mana', 'Gives energy', 'Takes energy'],
  RING = ['Attack', 'Defense', 'Magic defense'];
const OBJECT_FLAGS = [
  "Can't repair",
  'Indestructible',
  'Undroppable',
  'Two handed',
  "Can't bank",
  'Locked',
  "Can't trade",
];
const MONSTER_FLAGS = [
  'Guard (only criminals)',
  'Supersight',
  'Runner',
  'Friendly',
  'Elite',
  'Fast hit',
  'Attacks monsters',
  'Flag 7',
];
const NPC_FLAGS = ['Banker', 'Can repair', 'Can sell to'];
const CLASSES = ['Knight', 'Mage', 'Rogue', 'Cleric'];
const MOD_TYPES = {
  8: 'Max HP',
  9: 'Max energy',
  10: 'Max mana',
  11: 'Damage',
  12: 'Defense',
  13: 'Magic defense',
};
const MAP_FLAGS = [
  'Friendly',
  'Indoors',
  'Always dark',
  'Monsters start on map',
  'Double monsters',
  "Can't attack monsters",
  'Anyone can fight (PK)',
  'Arena',
];
const MAP_FLAGS2 = [
  'Raining (original)',
  'Snowing (original)',
  "Don't reset",
  'Weather override',
  'Weather override',
  'Weather override',
  'Weather override',
  'Flag 7',
];
const ATT_NAMES = {
  0: 'None',
  1: 'Wall',
  2: 'Warp',
  3: 'Key door',
  4: 'Door',
  5: 'Keep',
  6: 'No attack',
  7: 'Object',
  8: 'Touch plate',
  9: 'Damage',
  10: 'No monster',
  11: 'Script',
  12: 'Click',
  13: 'Fish',
  14: 'Ore',
  15: 'Wall (arrows pass)',
  16: 'Tree',
  17: 'Directional wall',
  18: 'Display sprite',
  19: 'Light',
  20: 'Light dampening',
  21: 'Display object',
  22: 'Outdoor light',
  23: 'Quest',
};

/* ---------------------------------------------------------------- generic helpers */
const kindKey = k => (['magic', 'prefix', 'suffix'].includes(k) ? 'Number' : 'id');
const nameOf = (k, r) => (k === 'magic' || k === 'prefix' || k === 'suffix' ? r.Name : r.name);
const getPath = (o, p) => p.reduce((v, k) => v?.[k], o);
function setPath(o, p, v) {
  let t = o;
  for (const k of p.slice(0, -1)) t = t[k];
  t[p.at(-1)] = v;
}
function num(path, {min = 0, max = 2147483647, label, hint, onchange} = {}) {
  const v = getPath(draft, path);
  return h(
    'label',
    {class: 'field'},
    label ?? path.at(-1),
    h('input', {
      type: 'number',
      min,
      max,
      step: 1,
      value: v ?? 0,
      oninput: e => {
        const n = Number(e.target.value);
        if (Number.isInteger(n)) {
          setPath(draft, path, n);
          onchange?.(n);
        }
      },
    }),
    hint ? h('small', {}, hint) : null,
  );
}
function txt(path, {label, max = 255, wide = false, area = false} = {}) {
  const v = getPath(draft, path) ?? '';
  const input = area
    ? h('textarea', {rows: 3, maxlength: max, value: v})
    : h('input', {maxlength: max, value: v});
  input.addEventListener('input', e => setPath(draft, path, e.target.value));
  return h('label', {class: `field${wide || area ? ' wide' : ''}`}, label ?? path.at(-1), input);
}
function bits(path, names, {label} = {}) {
  const v = getPath(draft, path) ?? 0;
  return h(
    'div',
    {class: 'field wide'},
    label ?? path.at(-1),
    h(
      'div',
      {class: 'checks'},
      names.map((n, i) =>
        h(
          'label',
          {},
          h('input', {
            type: 'checkbox',
            checked: !!(v & (1 << i)),
            onchange: e => {
              const cur = getPath(draft, path);
              setPath(draft, path, e.target.checked ? cur | (1 << i) : cur & ~(1 << i));
            },
          }),
          n,
        ),
      ),
    ),
  );
}
function pick(path, options, {label, onchange} = {}) {
  const v = getPath(draft, path);
  return h(
    'label',
    {class: 'field'},
    label ?? path.at(-1),
    h(
      'select',
      {
        onchange: e => {
          setPath(draft, path, Number(e.target.value));
          onchange?.(Number(e.target.value));
        },
      },
      options.map(([value, text]) => h('option', {value, selected: value === v}, text)),
    ),
  );
}
const objectOptions = () => [[0, '(none)'], ...content.objects.map(o => [o.id, `${o.id} · ${o.name}`])];
const monsterOptions = () => [[0, '(none)'], ...content.monsters.map(m => [m.id, `${m.id} · ${m.name}`])];
// Anything a form doesn't label explicitly is still editable, inferred from its value.
function inferred(path, value) {
  if (typeof value === 'number') return num(path);
  if (typeof value === 'string') return txt(path, {wide: value.length > 40});
  if (typeof value === 'boolean')
    return h(
      'label',
      {class: 'field'},
      path.at(-1),
      h('input', {type: 'checkbox', checked: value, onchange: e => setPath(draft, path, e.target.checked)}),
    );
  if (Array.isArray(value) && value.every(v => typeof v !== 'object'))
    return h(
      'div',
      {class: 'field wide'},
      path.at(-1),
      h(
        'div',
        {class: 'checks'},
        value.map((v, i) => inferred([...path, i], v)),
      ),
    );
  if (value && typeof value === 'object')
    return h(
      'div',
      {class: 'field wide'},
      path.at(-1),
      h(
        'div',
        {class: 'form'},
        Object.entries(value).map(([k, v]) => inferred([...path, k], v)),
      ),
    );
  return null;
}

/* ---------------------------------------------------------------- shell */
function edited(kind, id) {
  return content.edited[kind]?.includes(id);
}
function renderList() {
  const list = $('list'),
    f = filter.toLowerCase();
  if (tab === 'world') {
    renderFlagList();
    return;
  }
  if (tab === 'scripts') {
    const edits = new Set(content.edited.scripts ?? []);
    list.replaceChildren(
      ...content.scripts
        .filter(n => n.toLowerCase().includes(f))
        .slice(0, 800)
        .map(n =>
          h(
            'li',
            {'aria-selected': String(selected === n), onclick: () => openScript(n)},
            h('span', {class: 'name'}, n),
            edits.has(n) ? h('span', {class: 'edited'}, 'edited') : null,
          ),
        ),
    );
    return;
  }
  // Deleted maps are listed (marked, so they can be restored) only with "Show deleted maps".
  const records =
      tab === 'maps'
        ? [
            ...content.maps,
            ...(showDeleted ? (content.deletedMaps ?? []) : []).map(d => ({...d, deleted: true})),
          ].sort((a, b) => a.id - b.id)
        : content[tab],
    key = tab === 'maps' ? 'id' : kindKey(tab);
  // Maps also match the original map numbers stitched into them ("#123" matches only those).
  const original = tab === 'maps' && /^#?\d+$/.test(f) ? Number(f.replace('#', '')) : null;
  const rows = records
    .filter(
      r =>
        (original !== null && r.sources?.includes(original)) ||
        (!f.startsWith('#') &&
          (String(r[key]).includes(f) ||
            String(nameOf(tab, r) ?? '')
              .toLowerCase()
              .includes(f))),
    )
    .slice(0, 2000);
  list.replaceChildren(
    ...rows.map(r => {
      const id = r[key],
        pic =
          tab === 'objects' ? icon('object', r.sprite) : tab === 'monsters' ? icon('sprite', r.sprite) : null;
      const size =
        tab === 'maps' && r.width && (r.width > 12 || r.height > 12)
          ? h('span', {class: 'muted'}, ` ${r.width / 12}×${r.height / 12}`)
          : null;
      return h(
        'li',
        {'aria-selected': String(selected === id), onclick: () => openRecord(id)},
        h('span', {class: 'id'}, id),
        pic,
        h('span', {class: 'name'}, nameOf(tab, r) || '(unnamed)'),
        size,
        r.deleted
          ? h('span', {class: 'edited'}, 'deleted')
          : edited(tab, id)
            ? h('span', {class: 'edited'}, 'edited')
            : null,
      );
    }),
  );
}
function switchTab(next) {
  if (tab === 'scripts' && !confirmDiscard()) return;
  if (tab === 'world' && next !== 'world' && !leaveWorldEditor()) return;
  script.dirty = false;
  tab = next;
  selected = null;
  draft = null;
  filter = '';
  $('search').value = '';
  for (const b of document.querySelectorAll('#tabs button'))
    b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  $('new-record').hidden = tab === 'world' || tab === 'dashboard' || tab === 'reports';
  $('show-deleted').hidden = tab !== 'maps';
  $('search').placeholder =
    tab === 'world'
      ? 'Flag number or script name'
      : tab === 'maps'
        ? 'Name, map or original map number (#123)'
        : 'Search by name or number';
  worldView.dirty = false;
  $('editor').replaceChildren(
    h(
      'p',
      {class: 'muted'},
      tab === 'scripts'
        ? 'Select a script to view or edit it, or create a new one.'
        : tab === 'world'
          ? 'Choose the world options, or a world flag to view or change it.'
          : 'Select a record on the left, or create a new one.',
    ),
  );
  clearInterval(flagView.timer);
  if (tab === 'world') {
    selected = 'options';
    loadFlags();
    openWorldOptions();
    flagView.timer = setInterval(() => {
      if (tab === 'world') loadFlags();
    }, 5000);
    return;
  }
  if (tab === 'reports') {
    $('list').replaceChildren();
    loadReports();
    return;
  }
  if (tab === 'dashboard') {
    $('list').replaceChildren();
    loadDashboard();
    flagView.timer = setInterval(() => {
      if (tab === 'dashboard') loadDashboard();
    }, 5000);
    return;
  }
  renderList();
}
for (const b of document.querySelectorAll('#tabs button'))
  b.addEventListener('click', () => switchTab(b.dataset.tab));
$('search').addEventListener('input', e => {
  filter = e.target.value;
  renderList();
});
let showDeleted = false;
try {
  showDeleted = localStorage.getItem('odyssey.inspector.showDeleted') === '1';
} catch {}
{
  const box = $('show-deleted').querySelector('input');
  box.checked = showDeleted;
  box.addEventListener('change', () => {
    showDeleted = box.checked;
    try {
      localStorage.setItem('odyssey.inspector.showDeleted', showDeleted ? '1' : '0');
    } catch {}
    renderList();
  });
}
$('new-record').addEventListener('click', async () => {
  if (tab === 'world') return;
  if (tab === 'scripts') return newScript();
  try {
    const {record} = await api('/api/inspector/new', {kind: tab});
    selected = record[tab === 'maps' ? 'id' : kindKey(tab)];
    draft = record;
    if (tab === 'maps') openMapEditor(record, {isNew: true, stored: false});
    else renderRecord(true);
  } catch (e) {
    toast(e.message, true);
  }
});

async function save(kind, id) {
  try {
    const record = kind === 'quests' ? (({located, ...q}) => q)(draft) : draft;
    const r = await api('/api/inspector/save', {kind, id, record});
    draft = structuredClone(r.record);
    if (kind === 'maps') {
      const at = content.maps.findIndex(m => m.id === id),
        entry = {id, name: r.record.name, exits: r.record.exits};
      if (at >= 0) content.maps[at] = entry;
      else {
        content.maps.push(entry);
        content.maps.sort((a, b) => a.id - b.id);
      }
    } else {
      const list = content[kind],
        key = kindKey(kind),
        at = list.findIndex(x => x[key] === id),
        rec =
          kind === 'quests'
            ? {...structuredClone(r.record), located: list[at]?.located ?? []}
            : structuredClone(r.record);
      if (at >= 0) list[at] = rec;
      else {
        list.push(rec);
        list.sort((a, b) => a[key] - b[key]);
      }
    }
    if (!edited(kind, id)) content.edited[kind].push(id);
    toast(r.message);
    renderList();
    if (kind !== 'maps') renderRecord();
  } catch (e) {
    toast(e.message, true);
  }
}
async function revert(kind, id) {
  try {
    if (
      kind === 'quests' &&
      !confirm('Delete this quest? Its Quest tiles stay on the maps but lead nowhere.')
    )
      return;
    const r = await api('/api/inspector/revert', {kind, id});
    content.edited[kind] = content.edited[kind].filter(x => x !== id);
    toast(r.message);
    if (!r.record && kind === 'quests') {
      content.quests = content.quests.filter(x => x.id !== id);
      selected = null;
      $('editor').replaceChildren(h('p', {class: 'muted'}, 'Quest deleted.'));
    }
    if (r.record) {
      draft = structuredClone(r.record);
      if (kind === 'maps') openRecord(id);
      else {
        const list = content[kind],
          at = list.findIndex(x => x[kindKey(kind)] === id);
        if (at >= 0) list[at] = structuredClone(r.record);
        renderRecord();
      }
    }
    renderList();
  } catch (e) {
    toast(e.message, true);
  }
}

/* ---------------------------------------------------------------- world flags */
// World.Flag(0–255): the server-wide table scripts share through GetFlag/SetFlag
// (quests, events, scores). Values change live, so the list refreshes itself.
const flagView = {data: null, timer: null, dirty: false};
async function loadFlags() {
  try {
    flagView.data = await api('/api/inspector/flags' + q({}));
  } catch (e) {
    toast(e.message, true);
    return;
  }
  renderFlagList();
  if (Number.isInteger(selected) && !flagView.dirty && !$('editor').contains(document.activeElement))
    renderFlag(selected);
}
function flagScripts(i) {
  const d = flagView.data;
  return {reads: d.reads[i] ?? [], writes: d.writes[i] ?? []};
}
function renderFlagList() {
  const d = flagView.data;
  if (!d) {
    $('list').replaceChildren(h('li', {class: 'muted'}, 'Loading…'));
    return;
  }
  const f = filter.trim().toLowerCase();
  const rows = d.flags
    .map((value, i) => ({i, value, ...flagScripts(i)}))
    .filter(
      r =>
        !f ||
        String(r.i) === f ||
        (String(r.i).startsWith(f) && /^\d+$/.test(f)) ||
        [...r.reads, ...r.writes].some(n => n.toLowerCase().includes(f)),
    );
  const options = h(
    'li',
    {
      class: 'world-options-item',
      'aria-selected': String(selected === 'options'),
      onclick: () => {
        if (!leaveWorldEditor()) return;
        selected = 'options';
        renderFlagList();
        openWorldOptions();
      },
    },
    h('span', {class: 'name'}, 'World options'),
  );
  $('list').replaceChildren(
    options,
    h('li', {class: 'list-heading'}, 'World flags'),
    ...rows.map(r => {
      const used = new Set([...r.reads, ...r.writes]).size;
      return h(
        'li',
        {
          'aria-selected': String(selected === r.i),
          onclick: () => {
            if (selected !== r.i && !leaveWorldEditor()) return;
            selected = r.i;
            renderFlagList();
            renderFlag(r.i);
          },
        },
        h('span', {class: 'id'}, r.i),
        h('span', {class: r.value ? 'name flag-set' : 'name flag-zero'}, String(r.value)),
        used ? h('span', {class: 'edited'}, `${used} script${used === 1 ? '' : 's'}`) : null,
      );
    }),
  );
}
function renderFlag(i) {
  const d = flagView.data,
    value = d.flags[i],
    {reads, writes} = flagScripts(i),
    editable = d.editable;
  const input = h('input', {
    type: 'number',
    min: -2147483648,
    max: 2147483647,
    step: 1,
    value: String(value),
    readOnly: !editable,
    'aria-label': `Value of world flag ${i}`,
    oninput: () => {
      flagView.dirty = input.value !== String(value);
    },
  });
  const set = async v => {
    if (!Number.isInteger(v) || v < -2147483648 || v > 2147483647) {
      toast('Use a whole number from −2147483648 to 2147483647.', true);
      return;
    }
    try {
      const r = await api('/api/inspector/flag-set', {index: i, value: v});
      flagView.dirty = false;
      d.flags[i] = r.value;
      toast(r.message);
      renderFlagList();
      renderFlag(i);
    } catch (e) {
      toast(e.message, true);
    }
  };
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && editable) set(Number(input.value));
  });
  const links = names =>
    names.length
      ? h(
          'ul',
          {class: 'flag-scripts'},
          names.map(n =>
            h(
              'li',
              {},
              h(
                'a',
                {
                  href: '#',
                  onclick: e => {
                    e.preventDefault();
                    if (!leaveWorldEditor()) return;
                    switchTab('scripts');
                    openScript(n);
                  },
                },
                n,
              ),
            ),
          ),
        )
      : h('p', {class: 'muted'}, 'None.');
  $('editor').replaceChildren(
    h('h2', {}, `World flag ${i}`),
    h(
      'div',
      {class: 'bar'},
      h('label', {class: 'field'}, 'Value ', input),
      editable ? h('button', {class: 'primary', onclick: () => set(Number(input.value))}, 'Save') : null,
      editable && value !== 0 ? h('button', {class: 'danger', onclick: () => set(0)}, 'Clear (0)') : null,
      h(
        'button',
        {
          onclick: () => {
            flagView.dirty = false;
            loadFlags();
          },
        },
        'Refresh',
      ),
      h('span', {class: 'spacer'}),
      h(
        'span',
        {class: 'muted'},
        editable
          ? 'Applies to the live world at once and is saved with it.'
          : 'Read-only: changing world flags needs access level 2 (God).',
      ),
    ),
    h(
      'p',
      {class: 'muted'},
      'World flags are one server-wide table of 256 numbers that scripts share through GetFlag and SetFlag. The value updates every few seconds while scripts run.',
    ),
    h('h3', {}, 'Read by (GetFlag)'),
    links(reads),
    h('h3', {}, 'Set by (SetFlag)'),
    links(writes),
    d.computed.length
      ? h(
          'p',
          {class: 'muted'},
          `These scripts also use world flags whose number is computed while they run, so they are not listed per flag: ${d.computed.join(', ')}.`,
        )
      : null,
  );
}

// World options: the original server's "Odyssey Server Options" form (the Data row).
const worldView = {data: null, draft: null, dirty: false, errors: {}};
function leaveWorldEditor() {
  if ((flagView.dirty || worldView.dirty) && !confirm('Discard your unsaved changes?')) return false;
  flagView.dirty = false;
  worldView.dirty = false;
  return true;
}
// The staff dashboard: who is online and where, recent script errors, deaths and valuable
// items picked up or dropped, and a backup button (refreshed every 5 seconds).
// Reports from players (player reports and bug reports): newest first, open ones by default;
// staff set each one's status and a note. The tab shows how many are open.
const reportView = {show: 'open', search: ''};
async function loadReports() {
  let d;
  try {
    d = await api('/api/inspector/reports' + q({}));
  } catch (e) {
    toast(e.message, true);
    return;
  }
  showOpenReports(d.open);
  if (tab !== 'reports') return;
  const ago = t => {
    const s = Math.round((Date.now() - t) / 1000);
    return s < 60
      ? `${s}s ago`
      : s < 3600
        ? `${Math.round(s / 60)}m ago`
        : s < 86400
          ? `${Math.round(s / 3600)}h ago`
          : new Date(t).toLocaleDateString();
  };
  const f = reportView.search.toLowerCase();
  const list = d.reports.filter(
    r =>
      (reportView.show === 'all' || r.status === reportView.show) &&
      (!f ||
        [r.text, r.target, r.by?.name, r.by?.account, r.where?.map].some(v =>
          String(v ?? '')
            .toLowerCase()
            .includes(f),
        )),
  );
  const card = r => {
    const status = h(
      'select',
      {},
      ...['open', 'resolved', 'dismissed'].map(v =>
        h('option', {value: v, selected: r.status === v}, v[0].toUpperCase() + v.slice(1)),
      ),
    );
    const note = h('textarea', {
      rows: 2,
      maxlength: 500,
      placeholder: 'Staff note (what was done)',
      value: r.note ?? '',
    });
    const save = h(
      'button',
      {
        onclick: async () => {
          try {
            await api('/api/inspector/reports', {id: r.id, status: status.value, note: note.value});
            toast('Report updated.');
            loadReports();
          } catch (e) {
            toast(e.message, true);
          }
        },
      },
      'Save',
    );
    const warp = r.where
      ? h(
          'button',
          {
            onclick: async () => {
              try {
                await api('/api/god', {text: `warp ${r.where.mapId} ${r.where.x} ${r.where.y}`});
                toast('Warped there.');
              } catch (e) {
                toast(`${e.message} (have the game open in another tab)`, true);
              }
            },
          },
          'Warp there',
        )
      : null;
    return h(
      'article',
      {class: `report ${r.status}`},
      h(
        'header',
        {},
        h('b', {}, r.kind === 'player' ? `Player report: ${r.target}` : 'Bug report'),
        h('span', {class: 'muted'}, ` · ${ago(r.at)} · from ${r.by?.name ?? '?'} (${r.by?.account ?? '?'})`),
        h('span', {class: `report-status ${r.status}`}, r.status),
      ),
      h('p', {class: 'report-text'}, r.text),
      h(
        'p',
        {class: 'muted'},
        r.where
          ? `Where: ${r.where.map || `map ${r.where.mapId}`} (${r.where.mapId}: ${r.where.x}, ${r.where.y})`
          : '',
        r.handledBy ? ` · last changed by ${r.handledBy} ${ago(r.handledAt)}` : '',
      ),
      h('div', {class: 'button-row'}, status, note, save, warp),
    );
  };
  const filterRow = h(
    'div',
    {class: 'button-row'},
    ...[
      ['open', 'Open'],
      ['resolved', 'Resolved'],
      ['dismissed', 'Dismissed'],
      ['all', 'All'],
    ].map(([v, l]) =>
      h(
        'button',
        {
          'aria-pressed': String(reportView.show === v),
          onclick: () => {
            reportView.show = v;
            loadReports();
          },
        },
        l,
      ),
    ),
    h('input', {
      type: 'search',
      placeholder: 'Search reports',
      value: reportView.search,
      oninput: e => {
        reportView.search = e.target.value;
        clearTimeout(reportView.t);
        reportView.t = setTimeout(loadReports, 250);
      },
    }),
  );
  $('editor').replaceChildren(
    h('h2', {}, `Reports (${d.open} open)`),
    filterRow,
    ...(list.length ? list.map(card) : [h('p', {class: 'muted'}, 'No reports here.')]),
  );
}
function showOpenReports(n) {
  const b = $('reports-tab');
  if (b) b.textContent = n ? `Reports (${n})` : 'Reports';
}
async function loadDashboard() {
  let d;
  try {
    d = await api('/api/inspector/dashboard' + q({}));
  } catch (e) {
    toast(e.message, true);
    return;
  }
  showOpenReports(d.openReports ?? 0);
  if (tab !== 'dashboard') return;
  const ago = t => {
    const s = Math.round((Date.now() - t) / 1000);
    return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`;
  };
  const table = (head, rows) =>
    rows.length
      ? h(
          'table',
          {class: 'dash'},
          h('tr', {}, ...head.map(x => h('th', {}, x))),
          ...rows.map(r => h('tr', {}, ...r.map(c => h('td', {}, c)))),
        )
      : h('p', {class: 'muted'}, 'None.');
  const warp = name =>
    h(
      'button',
      {
        onclick: async () => {
          try {
            await api('/api/god', {text: `warpme ${name}`});
            toast(`Warped to ${name}.`);
          } catch (e) {
            toast(`${e.message} (have the game open in another tab)`, true);
          }
        },
      },
      'Warp to',
    );
  $('editor').replaceChildren(
    h('h2', {}, 'Dashboard'),
    h(
      'div',
      {class: 'button-row'},
      h(
        'button',
        {
          onclick: async () => {
            try {
              const r = await api('/api/inspector/backup', {});
              toast(r.message);
              loadDashboard();
            } catch (e) {
              toast(e.message, true);
            }
          },
        },
        'Back up now',
      ),
      h(
        'span',
        {class: 'muted'},
        d.backups.length ? `Latest backups: ${d.backups.join(', ')}` : 'No backups yet.',
      ),
    ),
    h('h3', {}, `Online (${d.online.length})`),
    table(
      ['Name', 'Account', 'Level', 'Access', 'Where', 'Health', ''],
      d.online.map(p => [
        p.name ?? '(unnamed)',
        p.account,
        String(p.level),
        p.access ? String(p.access) : '',
        `${p.mapName} (${p.map}: ${p.x}, ${p.y})`,
        p.dead ? 'dead' : `${p.hp}/${p.maxHp}`,
        p.name ? warp(p.name) : '',
      ]),
    ),
    // Server performance (game/live/perf.mjs): freezes of the game loop and slow work, newest
    // first, and per kind of work how often and how slow (since the server started).
    ...(d.perf
      ? [
          h('h3', {}, 'Server performance'),
          h(
            'p',
            {class: 'muted'},
            'A stall is a moment the whole game froze (over 100 ms); slow work took over 40 ms. Players notice freezes over about 250 ms.',
          ),
          h('h4', {}, 'Recent stalls and slow work'),
          table(
            ['When', 'Kind', 'Time', 'What was running'],
            d.perf.recent
              .slice(0, 25)
              .map(r => [ago(r.at), r.kind === 'stall' ? 'Stall' : 'Slow', `${r.ms} ms`, r.label]),
          ),
          h('h4', {}, 'Slowest kinds of work'),
          table(
            ['What', 'Times', 'Average', 'Worst'],
            d.perf.worst.slice(0, 15).map(w => [w.label, String(w.count), `${w.avg} ms`, `${w.max} ms`]),
          ),
        ]
      : []),
    h('h3', {}, 'Script errors'),
    table(
      ['When', 'Script', 'Player', 'Error'],
      d.errors.map(e => [ago(e.at), e.script, e.player ?? '', e.message]),
    ),
    h('h3', {}, 'Deaths'),
    table(
      ['When', 'Player', 'Level', 'Killed by', 'Where'],
      d.deaths.map(e => [ago(e.at), e.player, String(e.level ?? ''), e.cause, `${e.map} (${e.x}, ${e.y})`]),
    ),
    h('h3', {}, 'Valuable items (worth 5,000+)'),
    table(
      ['When', 'Player', 'Item', 'Worth', 'What', 'Where'],
      d.items.map(e => [ago(e.at), e.player, e.item, e.worth.toLocaleString(), e.what, e.map]),
    ),
  );
}
async function openWorldOptions() {
  try {
    worldView.data = await api('/api/inspector/world' + q({}));
  } catch (e) {
    toast(e.message, true);
    return;
  }
  worldView.draft = structuredClone(worldView.data.options);
  worldView.dirty = false;
  worldView.errors = {};
  renderWorldOptions();
}
function renderWorldOptions() {
  const {fields, groups, defaults, editable} = worldView.data,
    draft = worldView.draft;
  const objectName = id =>
    id > 0 ? (content.objects.find(o => o.id === id)?.name ?? 'no such object') : 'none';
  const mapName = id =>
    content.maps.find(m => m.id === id)?.name || (id >= 1 && id <= 3000 ? 'blank map' : '');
  const field = f => {
    const hint = h('small', {class: 'muted'}),
      err = h('small', {class: 'field-error'}, worldView.errors[f.key] ?? '');
    const describe = () => {
      const v = draft[f.key];
      hint.textContent = [
        f.kind === 'object' ? objectName(v) : f.key.startsWith('StartLocationMap') ? mapName(v) : '',
        v !== defaults[f.key]
          ? `original: ${f.kind === 'text' ? `“${defaults[f.key]}”` : defaults[f.key]}`
          : '',
      ]
        .filter(Boolean)
        .join(' · ');
    };
    const input =
      f.kind === 'text'
        ? h('input', {
            value: draft[f.key],
            maxlength: f.max,
            readOnly: !editable,
            'aria-label': f.label,
            class: 'wide-input',
          })
        : h('input', {
            type: 'number',
            value: String(draft[f.key]),
            min: f.min,
            max: f.max,
            step: 1,
            readOnly: !editable,
            'aria-label': f.label,
          });
    input.addEventListener('input', () => {
      draft[f.key] = f.kind === 'text' ? input.value : Number(input.value);
      worldView.dirty = true;
      err.textContent = '';
      describe();
    });
    describe();
    return h(
      'label',
      {class: f.kind === 'text' ? 'field wide' : 'field', title: f.note || ''},
      h('span', {}, f.label, draft[f.key] !== defaults[f.key] ? h('span', {class: 'pill'}, 'changed') : null),
      input,
      hint,
      f.note ? h('small', {}, f.note) : null,
      err,
    );
  };
  const save = async () => {
    try {
      const r = await api('/api/inspector/world-save', {options: draft});
      worldView.data.options = r.options;
      worldView.data.edited = r.edited;
      worldView.draft = structuredClone(r.options);
      worldView.dirty = false;
      worldView.errors = {};
      toast(r.message);
      renderWorldOptions();
    } catch (e) {
      worldView.errors = Object.fromEntries((e.data?.errors ?? []).map(x => [x.key, x.message]));
      toast(e.message, true);
      renderWorldOptions();
    }
  };
  const revert = async () => {
    if (!confirm('Set every world option back to the original value?')) return;
    try {
      const r = await api('/api/inspector/world-revert', {});
      worldView.data.options = r.options;
      worldView.data.edited = r.edited;
      worldView.draft = structuredClone(r.options);
      worldView.dirty = false;
      worldView.errors = {};
      toast(r.message);
      renderWorldOptions();
    } catch (e) {
      toast(e.message, true);
    }
  };
  const sections = groups.map(g => {
    const list = fields.filter(f => f.group === g);
    if (g === 'Start locations' || g === 'Starting objects') {
      const per = g === 'Start locations' ? 4 : 2;
      const rows = [];
      for (let i = 0; i < list.length; i += per)
        rows.push(h('div', {class: 'form row-form'}, list.slice(i, i + per).map(field)));
      return h('fieldset', {class: 'world-group'}, h('legend', {}, g), ...rows);
    }
    return h(
      'fieldset',
      {class: 'world-group'},
      h('legend', {}, g),
      h('div', {class: 'form'}, list.map(field)),
    );
  });
  $('editor').replaceChildren(
    h('h2', {}, 'World options'),
    h(
      'div',
      {class: 'bar'},
      editable ? h('button', {class: 'primary', onclick: save}, 'Save') : null,
      editable && worldView.data.edited.length
        ? h('button', {class: 'danger', onclick: revert}, 'Revert all to original')
        : null,
      worldView.data.edited.length
        ? h('span', {class: 'pill'}, `${worldView.data.edited.length} changed`)
        : null,
      h('span', {class: 'spacer'}),
      h(
        'span',
        {class: 'muted'},
        editable
          ? 'Applies to the live world when saved; everyone online is recalculated.'
          : 'Read-only: changing world options needs access level 3.',
      ),
    ),
    h(
      'p',
      {class: 'muted'},
      "The original server's options (the World data row). World flags are listed on the left, below these options.",
    ),
    ...sections,
  );
}

/* ---------------------------------------------------------------- record editors */
async function openRecord(id) {
  selected = id;
  renderList();
  if (tab === 'maps') {
    try {
      const r = await api('/api/inspector/map' + q({id}));
      if (r.deleted) {
        $('editor').replaceChildren(
          h('h2', {}, `${r.deleted.name || '(unnamed)'} · #${id}`),
          h(
            'p',
            {class: 'muted'},
            'This map was deleted: its number is a blank map. Restoring brings back the original map.',
          ),
          h(
            'div',
            {class: 'bar'},
            h('button', {class: 'primary', onclick: () => revertWorldMap(id, true)}, 'Restore map'),
          ),
        );
        return;
      }
      openMapEditor(r.map, {stored: r.stored, free: r.free, original: r.original});
    } catch (e) {
      toast(e.message, true);
    }
    return;
  }
  draft = structuredClone(content[tab].find(r => r[kindKey(tab)] === id));
  renderRecord();
}
// Delete an NPC: its record and its placements on every map (the server lists the maps).
async function deleteNpc(id) {
  const npc = content.npcs.find(n => n.id === id);
  if (
    !confirm(
      `Delete NPC ${id} (${npc?.name || 'unnamed'})?\nIt is taken off every map that places it. This cannot be undone from the inspector.`,
    )
  )
    return;
  try {
    const r = await api('/api/inspector/delete', {kind: 'npcs', id});
    toast(r.message);
    content = await api('/api/inspector/content' + q({}));
    selected = null;
    draft = null;
    renderList();
    $('editor').replaceChildren(
      h('p', {class: 'muted'}, 'Select a record on the left, or create a new one.'),
    );
  } catch (e) {
    toast(e.message, true);
  }
}
function header(title, kind, id, isNew, extra = []) {
  return [
    h('h2', {}, title),
    h(
      'div',
      {class: 'bar'},
      h('button', {class: 'primary', onclick: () => save(kind, id)}, isNew ? 'Create' : 'Save'),
      edited(kind, id)
        ? h(
            'button',
            {class: 'danger', onclick: () => revert(kind, id)},
            kind === 'quests' ? 'Delete quest' : 'Revert to original',
          )
        : null,
      edited(kind, id) ? h('span', {class: 'pill'}, 'edited') : null,
      ...extra,
      kind === 'npcs' && !isNew
        ? h('button', {class: 'danger', onclick: () => deleteNpc(id)}, 'Delete NPC')
        : null,
      h('span', {class: 'spacer'}),
      h(
        'span',
        {class: 'muted'},
        kind === 'prefix' || kind === 'suffix'
          ? 'Applies after a server restart.'
          : 'Applies to the live world when saved.',
      ),
    ),
  ];
}
function renderRecord(isNew = false) {
  const ed = $('editor'),
    id = draft[kindKey(tab)];
  const done = new Set();
  const mark = (...k) => k.forEach(x => done.add(x));
  const rest = () =>
    Object.entries(draft)
      .filter(([k]) => !done.has(k))
      .map(([k, v]) => inferred([k], v));
  let body;
  if (tab === 'objects') {
    mark(
      'id',
      'name',
      'description',
      'sprite',
      'type',
      'data',
      'classRestrictionMask',
      'levelRequired',
      'sellPrice',
      'flags',
    );
    const labels = OBJECT_DATA[draft.type] ?? [];
    const dataField = i =>
      draft.type === 5 && i === 0
        ? pick(
            ['data', 0],
            POTION.map((n, j) => [j, n]),
            {label: labels[0]},
          )
        : draft.type === 8 && i === 0
          ? pick(
              ['data', 0],
              RING.map((n, j) => [j, n]),
              {label: labels[0]},
            )
          : draft.type === 10 && i > 0
            ? pick(['data', i], objectOptions(), {label: labels[i]})
            : num(['data', i], {max: 255, label: labels[i] ?? `Data ${i + 1} (unused)`});
    const preview = h(
      'div',
      {class: 'swatch'},
      icon('object', draft.sprite, 32),
      h('span', {class: 'muted'}, 'Picture'),
    );
    body = [
      h(
        'div',
        {class: 'form'},
        txt(['name'], {label: 'Name', max: 30}),
        num(['sprite'], {
          label: 'Picture',
          min: 0,
          max: 997,
          onchange: () => preview.replaceChildren(icon('object', draft.sprite, 32)),
        }),
        pick(
          ['type'],
          OBJECT_TYPES.map((n, i) => [i, n]),
          {label: 'Type', onchange: () => renderRecord(isNew)},
        ),
        num(['levelRequired'], {label: 'Level required', max: 255}),
        num(['sellPrice'], {label: 'Sell price'}),
        txt(['description'], {label: 'Description', area: true}),
      ),
      preview,
      h('h3', {}, 'Data'),
      h('div', {class: 'form'}, [0, 1, 2, 3].map(dataField)),
      h('h3', {}, 'Flags'),
      h(
        'div',
        {class: 'form'},
        bits(['flags'], OBJECT_FLAGS, {label: 'Flags'}),
        bits(['classRestrictionMask'], CLASSES, {label: 'Cannot be used by'}),
      ),
    ];
  } else if (tab === 'monsters') {
    mark(
      'id',
      'name',
      'description',
      'sprite',
      'hp',
      'strength',
      'armor',
      'speed',
      'sight',
      'agility',
      'magicDefense',
      'experience',
      'flags',
      'loot',
      'version',
    );
    const preview = h('div', {class: 'swatch'}, icon('sprite', draft.sprite, 32));
    body = [
      h(
        'div',
        {class: 'form'},
        txt(['name'], {label: 'Name', max: 30}),
        num(['sprite'], {
          label: 'Sprite',
          min: 0,
          max: 643,
          onchange: () => preview.replaceChildren(icon('sprite', draft.sprite, 32)),
        }),
        ...[
          ['hp', 'HP'],
          ['strength', 'Strength'],
          ['armor', 'Armor'],
          ['magicDefense', 'Magic defense'],
          ['speed', 'Speed'],
          ['sight', 'Sight'],
          ['agility', 'Agility'],
          ['experience', 'Experience'],
        ].map(([k, l]) => num([k], {label: l})),
        txt(['description'], {label: 'Description', area: true}),
      ),
      preview,
      h('h3', {}, 'Flags'),
      bits(['flags'], MONSTER_FLAGS, {label: 'Flags'}),
      h('h3', {}, 'Loot (one roll per slot)'),
      h(
        'div',
        {class: 'rows'},
        draft.loot.map((l, i) =>
          h(
            'div',
            {class: 'row'},
            `Slot ${l.slot}`,
            pick(['loot', i, 'objectId'], objectOptions(), {label: 'Object'}),
            num(['loot', i, 'value'], {label: 'Value / amount'}),
          ),
        ),
      ),
    ];
  } else if (tab === 'npcs') {
    mark('id', 'name', 'greeting', 'farewell', 'sayings', 'flags', 'offers');
    body = [
      h(
        'div',
        {class: 'form'},
        txt(['name'], {label: 'Name', max: 30}),
        bits(['flags'], NPC_FLAGS, {label: 'Services'}),
        txt(['greeting'], {label: 'Join text', area: true}),
        txt(['farewell'], {label: 'Leave text', area: true}),
      ),
      h('h3', {}, 'Say texts (spoken after players talk)'),
      h(
        'div',
        {class: 'form'},
        draft.sayings.map((_, i) => txt(['sayings', i], {label: `Say text ${i + 1}`, wide: true})),
      ),
      h('h3', {}, 'Sale items'),
      h(
        'div',
        {class: 'rows'},
        draft.offers.map((o, i) =>
          h(
            'div',
            {class: 'row'},
            `#${o.index}`,
            pick(['offers', i, 'giveObjectId'], objectOptions(), {label: 'Gives'}),
            num(['offers', i, 'giveValue'], {label: 'Amount'}),
            pick(['offers', i, 'takeObjectId'], objectOptions(), {label: 'For'}),
            num(['offers', i, 'takeValue'], {label: 'Amount'}),
            ...Object.keys(o)
              .filter(k => !['index', 'giveObjectId', 'giveValue', 'takeObjectId', 'takeValue'].includes(k))
              .map(k => inferred(['offers', i, k], o[k])),
          ),
        ),
      ),
    ];
  } else if (tab === 'magic') {
    mark('Number', 'Name', 'Level', 'Class', 'Description', 'CastTimer', 'Icon', 'IconType', 'Version');
    body = [
      h(
        'div',
        {class: 'form'},
        txt(['Name'], {label: 'Name', max: 30}),
        num(['Level'], {label: 'Level', max: 255}),
        num(['CastTimer'], {label: 'Cast timer'}),
        num(['Icon'], {label: 'Icon'}),
        num(['IconType'], {label: 'Icon type', max: 255}),
        txt(['Description'], {label: 'Description', area: true}),
      ),
      bits(['Class'], CLASSES, {label: 'Classes that can cast'}),
      h(
        'p',
        {class: 'muted'},
        'The spell itself is the original script ',
        h(
          'a',
          {
            href: '#',
            class: 'link',
            onclick: e => {
              e.preventDefault();
              switchTab('scripts');
              openScript(`SPELL${id}`);
            },
          },
          `SPELL${id}`,
        ),
        '.',
      ),
    ];
  } else if (tab === 'prefix' || tab === 'suffix') {
    mark('Number', 'Name', 'ModificationType', 'ModificationValue');
    body = [
      h(
        'div',
        {class: 'form'},
        txt(['Name'], {label: 'Name', max: 30}),
        pick(
          ['ModificationType'],
          [...new Set([draft.ModificationType, ...Object.keys(MOD_TYPES).map(Number)])].map(t => [
            t,
            MOD_TYPES[t] ?? `Type ${t}`,
          ]),
          {label: 'Modifies'},
        ),
        num(['ModificationValue'], {label: 'By', min: -2147483648}),
      ),
    ];
  } else if (tab === 'quests') {
    // Quests (game/quests/quests.mjs): placed on maps with the Quest attribute (23).
    mark('id', 'name', 'description', 'minLevel', 'pk', 'located');
    const located = content.quests.find(x => x.id === id)?.located ?? [];
    const pk = h('input', {
      type: 'checkbox',
      checked: draft.pk,
      onchange: e => {
        draft.pk = e.target.checked;
      },
    });
    body = [
      h(
        'div',
        {class: 'form'},
        txt(['name'], {label: 'Name', max: 60}),
        num(['minLevel'], {label: 'Minimum recommended level', min: 1, max: 255}),
        h('label', {class: 'field check'}, pk, ' The quest area is a PK area'),
        txt(['description'], {label: 'Description', area: true, max: 2000}),
      ),
      h('h3', {}, 'Location (waypoint)'),
      located.length
        ? h(
            'ul',
            {class: 'plain'},
            located.map(l =>
              h(
                'li',
                {},
                h(
                  'a',
                  {
                    href: '#',
                    class: 'link',
                    onclick: e => {
                      e.preventDefault();
                      switchTab('maps');
                      openRecord(l.mapId);
                    },
                  },
                  `Map ${l.mapId}`,
                ),
                ` at ${l.x}, ${l.y}`,
              ),
            ),
          )
        : h(
            'p',
            {class: 'muted'},
            `Not placed yet: put a Quest tile (attribute 23, quest ${id}) on a map where the quest takes place.`,
          ),
      h(
        'p',
        {class: 'muted'},
        `Mark it complete for a player at the end of the quest's script with CompleteQuest(Player, ${id}); QuestCompleted(Player, ${id}) is -1 once they have.`,
      ),
    ];
  } else if (tab === 'halls') {
    mark('id', 'name', 'price', 'upkeep', 'start');
    body = [
      h(
        'div',
        {class: 'form'},
        txt(['name'], {label: 'Name', max: 15}),
        num(['price'], {label: 'Price (guild bank)'}),
        num(['upkeep'], {label: 'Daily upkeep'}),
        num(['start', 'map'], {label: 'Start map', max: 3000}),
        num(['start', 'x'], {label: 'Start X', max: 11}),
        num(['start', 'y'], {label: 'Start Y', max: 11}),
      ),
      h(
        'p',
        {class: 'muted'},
        'A map belongs to a hall when it has a touch plate whose third value is this hall number.',
      ),
    ];
  }
  const extras = rest().filter(Boolean);
  const usage =
    (tab === 'objects' || tab === 'monsters' || tab === 'npcs') && !isNew
      ? h('div', {class: 'usage'}, h('h3', {}, 'Used in'), h('p', {class: 'muted'}, 'Looking…'))
      : null;
  ed.replaceChildren(
    ...[
      ...header(`${isNew ? 'New ' : ''}${nameOf(tab, draft) || '(unnamed)'} · #${id}`, tab, id, isNew),
      ...body,
      usage,
      extras.length ? h('h3', {}, 'Other fields') : null,
      extras.length ? h('div', {class: 'form'}, extras) : null,
    ].filter(Boolean),
  );
  if (usage) showUsage(usage, tab, id);
}

// Where this object/monster is used (server: game/editor/usage.mjs), with links.
async function goToTile(mapId, x, y) {
  switchTab('maps');
  await openRecord(mapId);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (ed.canvas?.isConnected) {
        ed.hover = [x, y];
        scrollToTile(x, y);
      }
    }),
  );
}
async function showUsage(box, kind, id) {
  let used;
  try {
    used = (await api('/api/inspector/usage' + q({kind, id}))).used;
  } catch (e) {
    box.lastChild.textContent = e.message;
    return;
  }
  if (!box.isConnected || selected !== id) return;
  const link = (text, go) =>
    h(
      'a',
      {
        href: '#',
        class: 'link',
        onclick: e => {
          e.preventDefault();
          go();
        },
      },
      text,
    );
  const open = (t, rid) => () => {
    switchTab(t);
    openRecord(rid);
  };
  const groups = [
    [
      'On maps',
      used.filter(u => u.kind === 'map'),
      u =>
        h(
          'li',
          {},
          link(`${u.mapName || 'Map'} #${u.map}${u.area && u.area !== u.mapName ? ` › ${u.area}` : ''}`, () =>
            goToTile(u.map, ...u.at[0]),
          ),
          ` — ${u.as} ×${u.count}: `,
          ...u.at.flatMap(([x, y], i) => [i ? ', ' : '', link(`${x},${y}`, () => goToTile(u.map, x, y))]),
          u.count > u.at.length ? ' …' : '',
        ),
    ],
    [
      'Placed on maps',
      used.filter(u => u.kind === 'place'),
      u =>
        h(
          'li',
          {},
          link(`${u.mapName || 'Map'} #${u.map}${u.area && u.area !== u.mapName ? ` › ${u.area}` : ''}`, () =>
            goToTile(u.map, ...u.at[0]),
          ),
          ` — at ${u.at[0][0]},${u.at[0][1]}, talks within ${u.radius} tiles`,
        ),
    ],
    [
      'Monster spawn areas',
      used.filter(u => u.kind === 'spawn'),
      u =>
        h(
          'li',
          {},
          link(`${u.mapName || 'Map'} #${u.map}${u.area && u.area !== u.mapName ? ` › ${u.area}` : ''}`, () =>
            goToTile(u.map, ...u.at[0]),
          ),
          ` — ${u.slots} spawn slot${u.slots > 1 ? 's' : ''}`,
        ),
    ],
    [
      'NPC trades',
      used.filter(u => u.kind === 'npc'),
      u => h('li', {}, link(u.name || `NPC ${u.id}`, open('npcs', u.id)), ` ${u.as}`),
    ],
    [
      'Monster loot',
      used.filter(u => u.kind === 'loot'),
      u => h('li', {}, link(u.name || `Monster ${u.id}`, open('monsters', u.id))),
    ],
    [
      'Other objects',
      used.filter(u => u.kind === 'object'),
      u => h('li', {}, link(u.name || `Object ${u.id}`, open('objects', u.id))),
    ],
    [
      'Scripts (calls with this number written in)',
      used.filter(u => u.kind === 'script'),
      u =>
        h(
          'li',
          {},
          link(u.name, () => {
            switchTab('scripts');
            openScript(u.name);
          }),
          ` — ${u.lines.map(l => `${l.call} line ${l.line}`).join(', ')}${u.count > u.lines.length ? ' …' : ''}`,
        ),
    ],
  ].filter(([, list]) => list.length);
  box.replaceChildren(
    h('h3', {}, 'Used in'),
    ...(groups.length
      ? groups.flatMap(([title, list, row]) =>
          [
            h('h4', {}, `${title} (${list.length})`),
            h('ul', {class: 'plain'}, list.slice(0, 200).map(row)),
            list.length > 200 ? h('p', {class: 'muted'}, `…and ${list.length - 200} more.`) : null,
          ].filter(Boolean),
        )
      : [
          h(
            'p',
            {class: 'muted'},
            kind === 'npcs'
              ? 'Not placed on any map.'
              : 'Not used anywhere (scripts are only searched for calls with the number written in).',
          ),
        ]),
  );
}

/* ---------------------------------------------------------------- scripts (original EDITSCRIPT) */
// Staff with access 2+ edit and save scripts; every save is syntax- and
// compile-checked by the server first, as the original client compiled with MBSC.
const script = {
  name: null,
  saved: '',
  dirty: false,
  isNew: false,
  checkTimer: null,
  checkSerial: 0,
  errors: [],
};
const canEditScripts = () => (content.access ?? 0) >= (content.scriptEditAccess ?? 2);
function confirmDiscard() {
  return !script.dirty || confirm(`Discard unsaved changes to ${script.name || 'the new script'}?`);
}
async function openScript(name) {
  if (!confirmDiscard()) return;
  selected = name;
  renderList();
  try {
    const r = await api('/api/inspector/script' + q({name}));
    renderScript({name: r.name, source: r.source, edited: r.edited, original: r.original});
  } catch (e) {
    toast(e.message, true);
  }
}
addEventListener('beforeunload', e => {
  if (script.dirty || flagView.dirty || worldView.dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
});
function newScript() {
  if (!confirmDiscard()) return;
  selected = null;
  renderList();
  renderScript({
    name: '',
    source: 'Sub Main(Player As Long)\r\n\r\nEnd Sub\r\n',
    edited: false,
    original: false,
    isNew: true,
  });
}
function renderScript({name, source, edited, original, isNew = false}) {
  Object.assign(script, {name, saved: source, dirty: false, isNew, errors: []});
  const editable = canEditScripts();
  const nameInput = isNew
    ? h('input', {
        id: 'script-name',
        maxlength: 25,
        placeholder: 'SCRIPT_NAME (e.g. MAP12_5_5)',
        'aria-label': 'Script name',
        oninput: e => {
          e.target.value = e.target.value.toUpperCase();
          script.name = e.target.value;
          script.dirty = true;
        },
      })
    : null;
  const area = h('textarea', {
    id: 'script-source',
    class: 'code-input',
    spellcheck: 'false',
    autocomplete: 'off',
    wrap: 'off',
    'aria-label': `Source of ${name || 'new script'}`,
    readOnly: !editable,
  });
  area.value = source.replace(/\r\n/g, '\n');
  const gutter = h('pre', {class: 'code-gutter', 'aria-hidden': 'true'});
  const status = h('p', {id: 'script-status', class: 'script-status', role: 'status'});
  const errors = h('ol', {id: 'script-errors', class: 'script-errors', 'aria-label': 'Script errors'});
  const lines = () => {
    const n = area.value.split('\n').length;
    gutter.textContent = Array.from({length: n}, (_, i) => i + 1).join('\n');
  };
  area.addEventListener('scroll', () => {
    gutter.scrollTop = area.scrollTop;
  });
  area.addEventListener('input', () => {
    lines();
    script.dirty = area.value !== script.saved.replace(/\r\n/g, '\n') || isNew;
    scheduleCheck();
  });
  area.addEventListener('keydown', e => {
    if (e.key === 'Tab' && !e.shiftKey && !area.readOnly) {
      e.preventDefault();
      area.setRangeText('\t', area.selectionStart, area.selectionEnd, 'end');
      area.dispatchEvent(new Event('input'));
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveScript();
    }
  });
  const bar = h(
    'div',
    {class: 'bar'},
    editable ? h('button', {class: 'primary', onclick: saveScript}, isNew ? 'Create' : 'Save') : null,
    h('button', {onclick: () => runCheck(true)}, 'Check syntax'),
    editable && edited
      ? h(
          'button',
          {class: 'danger', onclick: revertScript},
          original ? 'Revert to original' : 'Remove script',
        )
      : null,
    editable && !isNew ? h('button', {class: 'danger', onclick: deleteScript}, 'Delete') : null,
    edited ? h('span', {class: 'pill'}, original ? 'edited' : 'new') : null,
    h('span', {class: 'spacer'}),
    h(
      'span',
      {class: 'muted'},
      editable
        ? 'Ctrl+S saves. Saved scripts run immediately.'
        : 'Read-only: editing scripts needs access level 2 (God).',
    ),
  );
  $('editor').replaceChildren(
    h('h2', {}, isNew ? 'New script' : name),
    isNew ? h('label', {class: 'field'}, 'Name ', nameInput) : h('p', {class: 'muted'}, hookHelp(name)),
    bar,
    status,
    errors,
    h('div', {class: 'code-editor'}, gutter, area),
  );
  lines();
  runCheck(false);
  if (isNew) nameInput.focus();
}
function scheduleCheck() {
  clearTimeout(script.checkTimer);
  script.checkTimer = setTimeout(() => runCheck(false), 500);
}
async function runCheck(announce) {
  const area = $('script-source');
  if (!area) return;
  const serial = ++script.checkSerial;
  try {
    const r = await api('/api/inspector/script-check', {
      name: script.name || 'NEW_SCRIPT',
      source: area.value.replace(/\n/g, '\r\n'),
    });
    if (serial !== script.checkSerial) return;
    showErrors(r.errors);
    if (announce && r.ok) toast('No errors found.');
  } catch (e) {
    if (serial === script.checkSerial) toast(e.message, true);
  }
}
function showErrors(errors) {
  script.errors = errors;
  const list = $('script-errors'),
    status = $('script-status');
  if (!list) return;
  status.textContent = errors.length
    ? `${errors.length} error${errors.length === 1 ? '' : 's'} — the script cannot be saved until ${errors.length === 1 ? 'it is' : 'they are'} fixed.`
    : 'No errors.';
  status.classList.toggle('bad', errors.length > 0);
  status.classList.toggle('good', errors.length === 0);
  list.replaceChildren(
    ...errors.map(e =>
      h(
        'li',
        {},
        h(
          'button',
          {type: 'button', class: 'link', onclick: () => jumpTo(e.line, e.column)},
          `Line ${e.line}, column ${e.column}`,
        ),
        `: ${e.message}`,
      ),
    ),
  );
}
function jumpTo(line, column) {
  const area = $('script-source');
  if (!area) return;
  const rows = area.value.split('\n');
  let at = 0;
  for (let i = 0; i < Math.min(line - 1, rows.length); i++) at += rows[i].length + 1;
  at += Math.max(0, Math.min(column - 1, (rows[line - 1] ?? '').length));
  area.focus();
  area.setSelectionRange(at, at);
  const lineHeight = parseFloat(getComputedStyle(area).lineHeight) || 17;
  area.scrollTop = Math.max(0, (line - 4) * lineHeight);
}
async function saveScript() {
  const area = $('script-source');
  if (!area || !canEditScripts()) return;
  const name = (script.name || '').trim();
  if (!/^[A-Za-z0-9_]{1,25}$/.test(name)) {
    toast('Give the script a name: 1–25 letters, digits or underscores.', true);
    $('script-name')?.focus();
    return;
  }
  if (
    script.isNew &&
    content.scripts.includes(name.toUpperCase()) &&
    !confirm(`${name.toUpperCase()} already exists. Replace it?`)
  )
    return;
  try {
    const r = await api('/api/inspector/script-save', {name, source: area.value.replace(/\n/g, '\r\n')});
    afterScriptChange(r);
    toast(r.message);
  } catch (e) {
    if (e.data?.errors) showErrors(e.data.errors);
    toast(e.message, true);
  }
}
async function revertScript() {
  if (!confirm(`Revert ${script.name} and lose its edits?`)) return;
  try {
    const r = await api('/api/inspector/script-revert', {name: script.name});
    afterScriptChange(r);
    toast(r.message);
  } catch (e) {
    toast(e.message, true);
  }
}
async function deleteScript() {
  if (!confirm(`Delete ${script.name}? Players will no longer trigger it. You can revert this later.`))
    return;
  try {
    const r = await api('/api/inspector/script-save', {name: script.name, source: ''});
    afterScriptChange(r);
    toast(r.message);
  } catch (e) {
    toast(e.message, true);
  }
}
function afterScriptChange(r) {
  const scripts = new Set(content.scripts);
  if (r.exists) scripts.add(r.name);
  else scripts.delete(r.name);
  content.scripts = [...scripts].sort();
  const edited = new Set(content.edited.scripts ?? []);
  if (r.edited) edited.add(r.name);
  else edited.delete(r.name);
  content.edited.scripts = [...edited];
  script.dirty = false;
  selected = r.exists ? r.name : null;
  renderList();
  if (r.exists) renderScript({name: r.name, source: r.source, edited: r.edited, original: r.original});
  else
    $('editor').replaceChildren(
      h('p', {class: 'muted'}, `${r.name} no longer exists.`),
      r.edited
        ? h(
            'div',
            {class: 'bar'},
            h(
              'button',
              {
                onclick: () => {
                  script.name = r.name;
                  revertScript();
                },
              },
              'Undo delete (revert)',
            ),
          )
        : '',
    );
}
// Every hook the server runs (Server/*.bas RunScript, frmMain timers, and the zone hooks of the
// world merge). "Stop" (Main = Stop, 1) cancels what the game would do next; "Continue" (0) or no
// script lets it happen.
const HOOKS = {
  USEOBJ: ['Runs when a player uses object #', 'Stop: the object is not used.'],
  GETOBJ: ['Runs when a player picks up (or is given in a trade) object #', 'Stop: it is not picked up.'],
  DROPOBJ: ['Runs when a player drops (or trades away) object #', 'Stop: it is not dropped.'],
  SPELL: ['Runs when a player casts spell #', ''],
  JOINMAP: ['Runs when a player enters map #', ''],
  PARTMAP: ['Runs when a player leaves map #', ''],
  MAPSAY: ['Runs when a player speaks on map #', 'Stop: the line is not said aloud.'],
  JOINZONE: ['Runs when a player enters zone #', ''],
  PARTZONE: ['Runs when a player leaves zone #', ''],
  ZONESAY: ['Runs when a player speaks in zone #', 'Stop: the line is not said aloud.'],
  MONSTERDIE: ['Runs when monster # dies', ''],
  MONSTERSEE: ['Runs when monster # notices a player', 'Stop: it does not go after them.'],
  ATTACKMONSTER: ['Runs when a player attacks monster #', 'Stop: the attack is cancelled.'],
  MONSTERKILL: ['Runs when monster # kills a player', 'Stop: the player is spared.'],
  MVMATTACK: ['Runs when another monster attacks monster #', 'Stop: the attack is cancelled.'],
  MVMDIE: ['Runs when monster # is killed by another monster', ''],
  MVMSEE: ['Runs when monster # notices another monster', 'Stop: it does not go after it.'],
  SKILL: ['Runs when a player uses skill #', ''],
};
const FIXED = {
  JOINGAME: 'Runs when a player enters the game.',
  PARTGAME: 'Runs when a player leaves the game (after any timers still pending run).',
  PLAYERDIE: 'Runs when a player dies. Stop: no items are dropped.',
  PLAYERRESURRECT: 'Runs when a dead player comes back.',
  PLAYERREGEN: 'Runs when a player regenerates.',
  MINUTETIMER: 'Runs every minute.',
  DAYTIMER: 'Runs once a day, at midnight.',
  ATTACKPLAYER: 'Runs when a player attacks another player. Stop: the attack is cancelled.',
  KILLPLAYER: 'Runs when a player would kill another player. Stop: the victim is spared.',
  ATTACKMONSTER: 'Runs on every melee attack on a monster, after ATTACKMONSTER<number>. Stop: cancelled.',
  CLICKPLAYER: 'Runs when a player clicks another player.',
  BROADCAST: 'Runs when a player broadcasts. Stop: the broadcast is not sent.',
  COMMAND:
    'Runs for a /command the game does not know. Continue: "Invalid command."; Stop: the script handled it.',
  GUILDJOIN: 'Runs when a player accepts a guild invitation. Stop: they do not join.',
  GUILDLEAVE: 'Runs when a player leaves their guild. Stop: they stay.',
  GUILDINVITE: 'Runs when a guild lord invites a player. Stop: no invitation is sent.',
  CATCHFISH: 'Runs when a player fishes.',
  MINEORE: 'Runs when a player mines.',
  CHOPLUMBER: 'Runs when a player chops wood.',
};
function hookHelp(n) {
  if (/^MAP\d+_\d+_\d+$/.test(n)) return 'Runs when a player steps onto that script tile.';
  if (/^MAPCLICK\d+_\d+_\d+$/.test(n)) return 'Runs when a player clicks that tile.';
  if (FIXED[n]) return FIXED[n];
  const m = /^([A-Z]+)(\d+)$/.exec(n);
  if (m && HOOKS[m[1]]) {
    const [what, stop] = HOOKS[m[1]];
    return `${what.replace('#', m[2])}.${stop ? ` ${stop}` : ''}`;
  }
  return 'Helper script, called from other scripts and timers.';
}

/* ---------------------------------------------------------------- world map editor (frmMain map edit + frmMapAtt + frmMapProperties, world maps) */
// World maps (docs/world-merge.md): the original 12x12 maps stitched into one scrolling
// map. Tiles are kept as 12x12 chunks of packed tiles (public/world-map.mjs packTile);
// zones, NPC placements, spawn areas and edges are rectangles/points over the map.
const LAYERS = [
  ['ground', 'Ground'],
  ['ground2', 'Ground 2'],
  ['bg1', 'Background 1'],
  ['bg2', 'Background 2'],
  ['fg1', 'Foreground 1'],
  ['fg2', 'Foreground 2'],
  ['att', 'Attribute'],
  ['att2', 'Attribute 2'],
];
const SLOT = {ground: 0, ground2: 1, bg1: 2, bg2: 3, fg1: 4, fg2: 5, att: 6, att2: 11}; // packed tile layout
const MODES = [
  ['tiles', 'Tiles'],
  ['zones', 'Zones'],
  ['spawns', 'Spawn areas'],
  ['npcs', 'NPCs'],
  ['edges', 'Edges'],
  ['map', 'Map'],
];
const ZOOMS = [2, 1.5, 1, 0.5, 0.25, 0.125, 0.0625]; // largest first: Ctrl+wheel down steps right (out)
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
const key = (cx, cy) => `${cx},${cy}`;
const blankPacked = () => Array.from({length: 144}, () => Array(12).fill(0));
function packedAt(x, y) {
  const c = ed.chunks.get(key(Math.floor(x / 12), Math.floor(y / 12)));
  return c ? c.tiles[(y % 12) * 12 + (x % 12)] : null;
}
const inMap = (x, y) => x >= 0 && y >= 0 && x < draft.width && y < draft.height;
const regionList = mode =>
  mode === 'zones'
    ? draft.zones
    : mode === 'spawns'
      ? draft.spawns
      : mode === 'npcs'
        ? draft.npcs
        : mode === 'edges'
          ? draft.edges
          : null;
const selectedRegion = () => ed.sel && regionList(ed.sel.mode)?.[ed.sel.index];

// ---- undo: tile strokes keep the chunks they touched; region edits keep the regions
function metaJSON() {
  return JSON.stringify({
    name: draft.name,
    width: draft.width,
    height: draft.height,
    zones: draft.zones,
    npcs: draft.npcs,
    spawns: draft.spawns,
    edges: draft.edges,
  });
}
function beginUndo() {
  const entry = {chunks: new Map(), meta: null};
  ed.undo.push(entry);
  if (ed.undo.length > 100) ed.undo.shift();
  ed.redo = [];
  return entry;
}
function rememberChunk(entry, k) {
  if (entry && !entry.chunks.has(k)) {
    const c = ed.chunks.get(k);
    entry.chunks.set(k, c ? JSON.stringify(c) : null);
  }
}
function snapshotMeta() {
  const e = beginUndo();
  e.meta = metaJSON();
}
function applyUndo(from, to) {
  const e = from.pop();
  if (!e) return;
  const back = {chunks: new Map(), meta: e.meta ? metaJSON() : null};
  for (const [k, saved] of e.chunks) {
    const c = ed.chunks.get(k);
    back.chunks.set(k, c ? JSON.stringify(c) : null);
    if (saved) ed.chunks.set(k, JSON.parse(saved));
    else ed.chunks.delete(k);
    markChunk(k);
  }
  if (e.meta) {
    Object.assign(draft, JSON.parse(e.meta));
    if (ed.sel && !selectedRegion()) ed.sel = null;
    renderSide();
  }
  to.push(back);
  sizeSpace();
  draw();
}
function markChunk(k) {
  ed.dirty.add(k);
  if (ed.chunks.has(k)) ed.removed.delete(k);
  else ed.removed.add(k);
  ed.cache.delete(k);
}

// ---- drawing: each chunk is drawn once into a small canvas at the current zoom
const TS = () => 32 * ed.zoom;
function chunkCanvas(k) {
  const hit = ed.cache.get(k);
  if (hit && hit.style === ed.style) {
    ed.cache.delete(k);
    ed.cache.set(k, hit);
    return hit.canvas;
  }
  const c = ed.chunks.get(k),
    ts = TS(),
    cv = document.createElement('canvas');
  cv.width = cv.height = 12 * ts;
  const x = cv.getContext('2d');
  x.imageSmoothingEnabled = false;
  x.fillStyle = '#000';
  x.fillRect(0, 0, cv.width, cv.height);
  for (const [l] of LAYERS.slice(0, 6)) {
    if (!ed.show[l]) continue;
    const s = SLOT[l],
      sheet = l === 'ground' ? sheets.tiles : sheets.overlay;
    c.tiles.forEach((t, i) => {
      const v = t[s];
      if (v > 0)
        x.drawImage(
          sheet,
          ((v - 1) % 7) * 32,
          Math.floor((v - 1) / 7) * 32,
          32,
          32,
          (i % 12) * ts,
          Math.floor(i / 12) * ts,
          ts,
          ts,
        );
    });
    // Display objects/sprites (attributes 21 and 18) as the game draws them: over the
    // background layers, under the foreground. A sprite stands 16 px up its tile.
    if (l === 'bg2' && ed.show.att)
      c.tiles.forEach((t, i) => {
        const dx = (i % 12) * ts,
          dy = Math.floor(i / 12) * ts,
          d = t.slice(7, 11);
        if (t[6] === 21) {
          const o = content.objects.find(o => o.id === d[0] + d[1] * 256);
          if (o?.sprite > 0) x.drawImage(sheets.objects, 0, (o.sprite - 1) * 32, 32, 32, dx, dy, ts, ts);
        }
        if (t[6] === 18) {
          const n = d[0] + d[1] * 256;
          if (n > 0 && n * 32 <= sheets.sprites.height)
            x.drawImage(
              sheets.sprites,
              ((d[2] & 3) * 3 + Math.min(2, d[3] & 3)) * 32,
              (n - 1) * 32,
              32,
              32,
              dx,
              dy - (d[3] & 128 ? 0 : ts / 2),
              ts,
              ts,
            );
        }
      });
  }
  // Attributes: full tiles while painting them; small corner badges otherwise (hidden when zoomed out).
  const full = ed.mode === 'tiles' && (ed.layer === 'att' || ed.layer === 'att2');
  x.globalAlpha = full ? 0.75 : 0.9;
  if (full || ed.zoom >= 1)
    c.tiles.forEach((t, i) => {
      const dx = (i % 12) * ts,
        dy = Math.floor(i / 12) * ts,
        b = full ? ts : Math.max(4, ts * 0.4);
      if (ed.show.att && t[6] > 0)
        x.drawImage(
          sheets.atts,
          ((t[6] - 1) % 7) * 32,
          Math.floor((t[6] - 1) / 7) * 32,
          32,
          32,
          dx,
          dy,
          b,
          b,
        );
      if (ed.show.att2 && t[11] > 0)
        x.drawImage(
          sheets.atts,
          ((t[11] - 1) % 7) * 32,
          Math.floor((t[11] - 1) / 7) * 32,
          32,
          32,
          dx + ts - (full ? ts * 0.6 : b),
          dy + ts - (full ? ts * 0.6 : b),
          full ? ts * 0.6 : b,
          full ? ts * 0.6 : b,
        );
    });
  x.globalAlpha = 1;
  // The cache holds about the same number of pixels at every zoom: fewer, bigger blocks
  // zoomed in; zoomed far out a whole world map's blocks (each only 6-12 px across).
  ed.cache.set(k, {canvas: cv, style: ed.style});
  const most = Math.max(24, Math.floor(160 / ed.zoom ** 2));
  while (ed.cache.size > most) ed.cache.delete(ed.cache.keys().next().value);
  return cv;
}
function hue(n) {
  return `hsl(${(n * 137.5) % 360} 80% 60%)`;
}
function draw() {
  cancelAnimationFrame(ed.frame);
  ed.frame = requestAnimationFrame(paintNow);
}
function paintNow() {
  const c = ed.canvas,
    s = ed.scroller;
  if (!c || !s || !c.isConnected) return;
  const w = s.clientWidth,
    hgt = s.clientHeight;
  if (c.width !== w || c.height !== hgt) {
    c.width = w;
    c.height = hgt;
  }
  const x = c.getContext('2d'),
    ts = TS(),
    ox = s.scrollLeft,
    oy = s.scrollTop;
  x.imageSmoothingEnabled = false;
  x.fillStyle = '#07080c';
  x.fillRect(0, 0, w, hgt);
  const cx0 = Math.floor(ox / (12 * ts)),
    cy0 = Math.floor(oy / (12 * ts)),
    cx1 = Math.min(draft.width / 12 - 1, Math.floor((ox + w) / (12 * ts))),
    cy1 = Math.min(draft.height / 12 - 1, Math.floor((oy + hgt) / (12 * ts)));
  for (let cy = cy0; cy <= cy1; cy++)
    for (let cx = cx0; cx <= cx1; cx++) {
      const k = key(cx, cy),
        dx = cx * 12 * ts - ox,
        dy = cy * 12 * ts - oy;
      if (ed.chunks.has(k)) x.drawImage(chunkCanvas(k), dx, dy);
      else {
        x.fillStyle = '#14161d';
        x.fillRect(dx, dy, 12 * ts, 12 * ts);
        x.strokeStyle = '#ffffff10';
        x.beginPath();
        x.moveTo(dx, dy);
        x.lineTo(dx + 12 * ts, dy + 12 * ts);
        x.stroke();
      }
    }
  // Tile grid, block grid and original map numbers
  if (ed.grid && ts >= 16) {
    x.strokeStyle = '#ffffff22';
    x.beginPath();
    for (let tx = Math.floor(ox / ts); tx * ts < ox + w; tx++) {
      x.moveTo(tx * ts - ox + 0.5, 0);
      x.lineTo(tx * ts - ox + 0.5, hgt);
    }
    for (let ty = Math.floor(oy / ts); ty * ts < oy + hgt; ty++) {
      x.moveTo(0, ty * ts - oy + 0.5);
      x.lineTo(w, ty * ts - oy + 0.5);
    }
    x.stroke();
  }
  x.strokeStyle = '#ffffff38';
  x.beginPath();
  for (let cx = cx0; cx <= cx1 + 1; cx++) {
    x.moveTo(cx * 12 * ts - ox + 0.5, 0);
    x.lineTo(cx * 12 * ts - ox + 0.5, hgt);
  }
  for (let cy = cy0; cy <= cy1 + 1; cy++) {
    x.moveTo(0, cy * 12 * ts - oy + 0.5);
    x.lineTo(w, cy * 12 * ts - oy + 0.5);
  }
  x.stroke();
  if (ed.sources) {
    x.font = 'bold 11px system-ui';
    x.textBaseline = 'top';
    for (let cy = cy0; cy <= cy1; cy++)
      for (let cx = cx0; cx <= cx1; cx++) {
        const ch = ed.chunks.get(key(cx, cy));
        if (!ch?.source) continue;
        const t = `#${ch.source}`,
          dx = cx * 12 * ts - ox + 3,
          dy = cy * 12 * ts - oy + 3;
        x.fillStyle = '#000a';
        x.fillRect(dx - 2, dy - 1, x.measureText(t).width + 4, 14);
        x.fillStyle = '#ffd866';
        x.fillText(t, dx, dy);
      }
  }
  const R = r => [r.x1 * ts - ox, r.y1 * ts - oy, (r.x2 - r.x1 + 1) * ts, (r.y2 - r.y1 + 1) * ts];
  // Regions of the current mode (and NPC markers everywhere)
  if (ed.mode === 'zones' || ed.mode === 'spawns') {
    regionList(ed.mode).forEach((r, i) => {
      const sel = ed.sel?.mode === ed.mode && ed.sel.index === i,
        [rx, ry, rw, rh] = R(r);
      if (rx > w || ry > hgt || rx + rw < 0 || ry + rh < 0) return;
      x.strokeStyle = sel ? '#fff' : hue(r.id);
      x.lineWidth = sel ? 2 : 1;
      x.setLineDash(sel ? [] : [4, 3]);
      x.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
      x.setLineDash([]);
      if (sel) {
        x.fillStyle = '#ffffff22';
        x.fillRect(rx, ry, rw, rh);
        x.fillStyle = '#fff';
        for (const [hx, hy] of [
          [rx, ry],
          [rx + rw, ry],
          [rx, ry + rh],
          [rx + rw, ry + rh],
        ])
          x.fillRect(hx - 3, hy - 3, 6, 6);
      }
      if (ts >= 16 || sel) {
        const label = ed.mode === 'zones' ? `${r.id} ${r.name ?? '(inherits)'}` : `area ${r.id}`;
        x.font = '11px system-ui';
        x.textBaseline = 'top';
        x.fillStyle = '#000b';
        x.fillRect(rx + 2, ry + 2, x.measureText(label).width + 4, 13);
        x.fillStyle = sel ? '#fff' : hue(r.id);
        x.fillText(label, rx + 4, ry + 3);
      }
      x.lineWidth = 1;
    });
  }
  if (ed.drag?.kind === 'new' && ed.drag.rect) {
    const [rx, ry, rw, rh] = R(ed.drag.rect);
    x.strokeStyle = '#ffd866';
    x.lineWidth = 2;
    x.strokeRect(rx + 1, ry + 1, rw - 2, rh - 2);
    x.lineWidth = 1;
  }
  draft.npcs.forEach((n, i) => {
    const sel = ed.sel?.mode === 'npcs' && ed.sel.index === i,
      px = n.x * ts - ox,
      py = n.y * ts - oy;
    if (ed.mode === 'npcs') {
      x.strokeStyle = sel ? '#fff' : '#80ff8077';
      x.setLineDash([3, 3]);
      x.strokeRect(
        (n.x - n.radius) * ts - ox + 0.5,
        (n.y - n.radius) * ts - oy + 0.5,
        (2 * n.radius + 1) * ts - 1,
        (2 * n.radius + 1) * ts - 1,
      );
      x.setLineDash([]);
    }
    x.fillStyle = sel ? '#fff' : '#80ff80';
    x.beginPath();
    x.arc(px + ts / 2, py + ts / 2, Math.max(3, ts / 4), 0, 7);
    x.fill();
    if (ed.mode === 'npcs' && ts >= 16) {
      const name = content.npcs.find(r => r.id === n.npc)?.name ?? `NPC ${n.npc}`;
      x.font = 'bold 11px system-ui';
      x.textAlign = 'center';
      x.textBaseline = 'bottom';
      const cx = px + ts / 2,
        by = py + Math.round(ts * 0.06);
      x.fillStyle = '#000';
      x.fillText(name, cx + 1, by + 1);
      x.fillStyle = '#ffff80';
      x.fillText(name, cx, by);
      x.textAlign = 'left';
      x.textBaseline = 'alphabetic';
    }
  });
  if (ed.mode === 'edges')
    draft.edges.forEach((e, i) => {
      const sel = ed.sel?.mode === 'edges' && ed.sel.index === i,
        vertical = e.dir === 'left' || e.dir === 'right';
      const px = e.x * ts - ox,
        py = e.y * ts - oy,
        len = e.length * ts;
      x.fillStyle = sel ? '#fff' : e.block ? '#ff5050' : '#40d0ff';
      const t = Math.max(3, ts / 6);
      if (e.dir === 'up') x.fillRect(px, py, len, t);
      if (e.dir === 'down') x.fillRect(px, py + ts - t, len, t);
      if (e.dir === 'left') x.fillRect(px, py, t, len);
      if (e.dir === 'right') x.fillRect(px + ts - t, py, t, len);
      if (sel) {
        x.strokeStyle = '#fff';
        x.strokeRect(px + 0.5, py + 0.5, (vertical ? ts : len) - 1, (vertical ? len : ts) - 1);
      }
    });
  if (ed.hover) {
    const [hx, hy] = ed.hover;
    x.strokeStyle = '#ffd866';
    x.strokeRect(hx * ts - ox + 0.5, hy * ts - oy + 0.5, ts - 1, ts - 1);
  }
}
function sizeSpace() {
  const sp = ed.scroller?.firstChild;
  if (sp) {
    sp.style.width = draft.width * TS() + 'px';
    sp.style.height = draft.height * TS() + 'px';
  }
}
function tileFromEvent(e) {
  const r = ed.scroller.getBoundingClientRect(),
    ts = TS();
  return [
    Math.floor((e.clientX - r.left + ed.scroller.scrollLeft) / ts),
    Math.floor((e.clientY - r.top + ed.scroller.scrollTop) / ts),
  ];
}
function scrollToTile(x, y) {
  const ts = TS(),
    s = ed.scroller;
  s.scrollLeft = Math.max(0, x * ts - s.clientWidth / 2);
  s.scrollTop = Math.max(0, y * ts - s.clientHeight / 2);
  draw();
}
function setZoom(z, at) {
  const s = ed.scroller,
    old = TS(),
    r = s.getBoundingClientRect(),
    ax = at ? at[0] - r.left : s.clientWidth / 2,
    ay = at ? at[1] - r.top : s.clientHeight / 2;
  const wx = (s.scrollLeft + ax) / old,
    wy = (s.scrollTop + ay) / old;
  ed.zoom = z;
  ed.cache.clear();
  sizeSpace();
  s.scrollLeft = wx * TS() - ax;
  s.scrollTop = wy * TS() - ay;
  renderBar();
  draw();
}

// ---- tiles
// erase (Ctrl+click/drag): clear the current layer instead of painting it.
function paintTile(x, y, entry, erase = false) {
  if (!inMap(x, y)) return false;
  const k = key(Math.floor(x / 12), Math.floor(y / 12));
  const tile = erase ? 0 : ed.tile,
    att = erase ? 0 : ed.att;
  if (!ed.chunks.has(k)) {
    if (erase || (ed.layer !== 'ground' && !ed.tile && !ed.att)) return false;
    rememberChunk(entry, k);
    ed.chunks.set(k, {x: Math.floor(x / 12), y: Math.floor(y / 12), source: 0, tiles: blankPacked()});
    markChunk(k);
  }
  const t = packedAt(x, y);
  if (ed.layer === 'att') {
    const same = t[6] === att && t.slice(7, 11).every((v, i) => v === (att ? ed.attData[i] : 0));
    if (same) return false;
    rememberChunk(entry, k);
    t[6] = att;
    for (let i = 0; i < 4; i++) t[7 + i] = att ? ed.attData[i] : 0;
  } else if (ed.layer === 'att2') {
    if (t[11] === att) return false;
    rememberChunk(entry, k);
    t[11] = att;
  } else {
    const s = SLOT[ed.layer];
    if (t[s] === tile) return false;
    rememberChunk(entry, k);
    t[s] = tile;
  }
  markChunk(k);
  return true;
}
// Shift-click fill: connected tiles of the same value inside the 12x12 block (as the original's per-map fill).
function fillTiles(x0, y0) {
  const t0 = packedAt(x0, y0);
  if (!t0) return;
  const val = t => (ed.layer === 'att' ? t.slice(6, 11).join() : String(t[SLOT[ed.layer]])),
    target = val(t0),
    bx = Math.floor(x0 / 12) * 12,
    by = Math.floor(y0 / 12) * 12;
  const entry = beginUndo(),
    seen = new Set(),
    stack = [[x0, y0]];
  while (stack.length) {
    const [x, y] = stack.pop(),
      k = `${x},${y}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const t = packedAt(x, y);
    if (!t || val(t) !== target) continue;
    paintTile(x, y, entry);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx,
        ny = y + dy;
      if (nx >= bx && nx < bx + 12 && ny >= by && ny < by + 12) stack.push([nx, ny]);
    }
  }
  draw();
}
function randomizeBlock(kind) {
  const [bx, by] = ed.block ?? [
    Math.floor((ed.scroller.scrollLeft + ed.scroller.clientWidth / 2) / TS() / 12),
    Math.floor((ed.scroller.scrollTop + ed.scroller.clientHeight / 2) / TS() / 12),
  ];
  if (!ed.chunks.has(key(bx, by))) {
    toast('That block is empty.', true);
    return;
  }
  const entry = beginUndo();
  let n = 0;
  const set = (x, y, slot, v) => {
    const t = packedAt(x, y);
    if (!t || t[slot] === v) return;
    const k = key(Math.floor(x / 12), Math.floor(y / 12));
    rememberChunk(entry, k);
    t[slot] = v;
    markChunk(k);
    n++;
  };
  randomizeTiles(kind, bx, by, packedAt, set);
  if (!n) ed.undo.pop();
  toast(
    n
      ? `${kind === 'trees' ? 'Trees' : 'Grass'} randomized in block ${bx},${by} (${n} tiles). Save to keep it.`
      : `No ${kind} to randomize in block ${bx},${by}.`,
  );
  draw();
}
function eyedrop(x, y) {
  const t = packedAt(x, y);
  if (!t) return;
  if (ed.layer === 'att') {
    ed.att = t[6];
    ed.attData = t.slice(7, 11);
  } else if (ed.layer === 'att2') ed.att = t[11];
  else ed.tile = t[SLOT[ed.layer]];
  renderSide();
}
function zoneStack(x, y) {
  return draft.zones.filter(z => x >= z.x1 && x <= z.x2 && y >= z.y1 && y <= z.y2);
}
function zoneProps(x, y) {
  const stack = zoneStack(x, y).reverse(),
    get = p => {
      for (const z of stack) if (z[p] !== null && z[p] !== undefined) return z[p];
      return p === 'name' ? '' : p === 'boot' ? null : 0;
    };
  return {
    name: get('name'),
    music: get('music'),
    flags: get('flags'),
    flags2: get('flags2'),
    boot: get('boot'),
    ids: stack.map(z => z.id),
  };
}
function areaAtTile(x, y) {
  return draft.spawns.find(a => x >= a.x1 && x <= a.x2 && y >= a.y1 && y <= a.y2) ?? null;
}
function describe(x, y) {
  if (!inMap(x, y)) return '';
  const t = packedAt(x, y),
    ch = ed.chunks.get(key(Math.floor(x / 12), Math.floor(y / 12))),
    z = zoneProps(x, y),
    a = areaAtTile(x, y);
  const where = `(${x}, ${y}) · block ${Math.floor(x / 12)},${Math.floor(y / 12)}${ch?.source ? ` · original map ${ch.source} (${x % 12}, ${y % 12})` : ''}`;
  const zone = `Zone: ${z.ids.length ? `${z.name || '(no name)'} [${z.ids.join(' › ')}] · music ${z.music} · flags ${MAP_FLAGS.filter((_, i) => z.flags & (1 << i)).join(', ') || 'none'}` : 'none'} · area ${a ? a.id : 'none'}`;
  if (!t) return `${where} · empty (impassable; paint to add a block)\n${zone}`;
  const d = t.slice(7, 11);
  let extra = '';
  if (t[6] === 2) extra = ` → map ${d[0] * 256 + d[1]} (${d[2]}, ${d[3]})`;
  if (t[6] === 3) extra = ` → key object ${d[0] + d[1] * 256}`;
  if (t[6] === 8) extra = ` → opens (${d[0]}, ${d[1]})${d[2] ? ` · hall ${d[2]}` : ''}`;
  if (t[6] === 9) extra = ` → ${d[0]} damage`;
  const name = `MAP${draft.id}_${x}_${y}`,
    script =
      t[6] === 11 || t[11] === 11
        ? `\nScript ${name}${content.scripts.includes(name) ? '' : ' (no script exists)'}`
        : '';
  return `${where} · ground ${t[0]}/${t[1]} · background ${t[2]}/${t[3]} · foreground ${t[4]}/${t[5]}\n${ATT_NAMES[t[6]] ?? t[6]}${extra} · attribute 2: ${ATT_NAMES[t[11]] ?? t[11]} · data [${d.join(', ')}]\n${zone}${script}`;
}

// ---- regions: click selects (repeat to cycle), drag moves/resizes the selection, Shift-drag makes a new one
function regionsAt(mode, x, y) {
  const list = regionList(mode),
    hits = [];
  list.forEach((r, i) => {
    if (
      mode === 'npcs'
        ? r.x === x && r.y === y
        : mode === 'edges'
          ? (e => {
              const v = e.dir === 'left' || e.dir === 'right';
              return v
                ? x === e.x && y >= e.y && y < e.y + e.length
                : y === e.y && x >= e.x && x < e.x + e.length;
            })(r)
          : x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2
    )
      hits.push(i);
  });
  if (mode === 'npcs' && !hits.length) {
    let best = -1,
      bd = Infinity;
    list.forEach((n, i) => {
      const d = Math.max(Math.abs(n.x - x), Math.abs(n.y - y));
      if (d <= n.radius && d < bd) {
        bd = d;
        best = i;
      }
    });
    if (best >= 0) hits.push(best);
  }
  return mode === 'zones' ? hits.reverse() : hits; // topmost zone first
}
function select(mode, index) {
  ed.sel = index === null || index < 0 ? null : {mode, index};
  renderSide();
  draw();
}
function regionDown(e, x, y) {
  const mode = ed.mode,
    r = selectedRegion();
  if (e.shiftKey) {
    ed.drag = {kind: 'new', from: [x, y], rect: {x1: x, y1: y, x2: x, y2: y}};
    draw();
    return;
  }
  if (r && ed.sel.mode === mode) {
    if (mode === 'zones' || mode === 'spawns') {
      const inside = x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2;
      if (inside) {
        const sides = {l: x === r.x1, r: x === r.x2, t: y === r.y1, b: y === r.y2};
        const resize =
          (sides.l || sides.r || sides.t || sides.b) && (r.x2 > r.x1 || r.y2 > r.y1) && !e.altKey;
        snapshotMeta();
        ed.drag = {kind: resize ? 'resize' : 'move', sides, from: [x, y], start: {...r}};
        return;
      }
    } else if (
      (mode === 'npcs' && r.x === x && r.y === y) ||
      (mode === 'edges' && regionsAt('edges', x, y).includes(ed.sel.index))
    ) {
      snapshotMeta();
      ed.drag = {kind: 'move', from: [x, y], start: {...r}};
      return;
    }
  }
  const hits = regionsAt(mode, x, y),
    k = `${mode}:${x},${y}`;
  ed.pick.n = ed.pick.key === k ? ed.pick.n + 1 : 0;
  ed.pick.key = k;
  select(mode, hits.length ? hits[ed.pick.n % hits.length] : null);
}
function regionMove(x, y) {
  const d = ed.drag,
    r = selectedRegion();
  if (!d) return;
  if (d.kind === 'new') {
    const [fx, fy] = d.from;
    d.rect = {
      x1: Math.max(0, Math.min(fx, x)),
      y1: Math.max(0, Math.min(fy, y)),
      x2: Math.min(draft.width - 1, Math.max(fx, x)),
      y2: Math.min(draft.height - 1, Math.max(fy, y)),
    };
    draw();
    return;
  }
  if (!r) return;
  const dx = x - d.from[0],
    dy = y - d.from[1],
    s = d.start;
  if (ed.mode === 'npcs' || ed.mode === 'edges') {
    r.x = Math.max(0, Math.min(draft.width - 1, s.x + dx));
    r.y = Math.max(0, Math.min(draft.height - 1, s.y + dy));
  } else if (d.kind === 'move') {
    const w = s.x2 - s.x1,
      hh = s.y2 - s.y1;
    r.x1 = Math.max(0, Math.min(draft.width - 1 - w, s.x1 + dx));
    r.y1 = Math.max(0, Math.min(draft.height - 1 - hh, s.y1 + dy));
    r.x2 = r.x1 + w;
    r.y2 = r.y1 + hh;
  } else {
    const c = (v, max) => Math.max(0, Math.min(max, v));
    if (d.sides.l) r.x1 = Math.min(c(s.x1 + dx, draft.width - 1), r.x2);
    if (d.sides.r) r.x2 = Math.max(c(s.x2 + dx, draft.width - 1), r.x1);
    if (d.sides.t) r.y1 = Math.min(c(s.y1 + dy, draft.height - 1), r.y2);
    if (d.sides.b) r.y2 = Math.max(c(s.y2 + dy, draft.height - 1), r.y1);
  }
  draw();
}
function regionUp() {
  const d = ed.drag;
  ed.drag = null;
  if (!d) return;
  if (d.kind === 'new') {
    const r = d.rect;
    snapshotMeta();
    if (ed.mode === 'zones') {
      const id = nextId('zone');
      draft.zones.push({id, name: `Zone ${id}`, ...r, music: null, flags: null, flags2: null, boot: null});
      select('zones', draft.zones.length - 1);
    } else if (ed.mode === 'spawns') {
      const id = nextId('area');
      draft.spawns.push({
        id,
        ...r,
        monsters: Array.from({length: 10}, () => ({monster: 0, rate: 0})),
        flags: 0,
        flags2: 0,
      });
      select('spawns', draft.spawns.length - 1);
    } else if (ed.mode === 'npcs') {
      const id = Math.max(0, ...draft.npcs.map(n => n.id)) + 1;
      draft.npcs.push({
        id,
        npc: content.npcs[0]?.id ?? 1,
        x: r.x1,
        y: r.y1,
        radius: Math.max(1, r.x2 - r.x1, r.y2 - r.y1),
      });
      select('npcs', draft.npcs.length - 1);
    } else if (ed.mode === 'edges') {
      const horizontal = r.x2 - r.x1 >= r.y2 - r.y1,
        x = r.x1,
        y = r.y1,
        length = horizontal ? r.x2 - r.x1 + 1 : r.y2 - r.y1 + 1;
      const dir = horizontal
        ? y === draft.height - 1
          ? 'down'
          : 'up'
        : x === draft.width - 1
          ? 'right'
          : 'left';
      draft.edges.push({x, y, dir, length, block: true});
      select('edges', draft.edges.length - 1);
    }
    return;
  }
  renderSide();
}
function nextId(kind) {
  const used = new Set(kind === 'zone' ? draft.zones.map(z => z.id) : draft.spawns.map(a => a.id));
  let n = ed.free[kind];
  while (used.has(n)) n++;
  ed.free[kind] = n + 1;
  return n;
}
function removeSelected() {
  const list = regionList(ed.sel?.mode);
  if (!list || !selectedRegion()) return;
  snapshotMeta();
  list.splice(ed.sel.index, 1);
  select(ed.sel.mode, null);
}
function reorder(delta) {
  const list = regionList(ed.sel?.mode),
    i = ed.sel?.index,
    j = i + delta;
  if (!list || j < 0 || j >= list.length) return;
  snapshotMeta();
  [list[i], list[j]] = [list[j], list[i]];
  select(ed.sel.mode, j);
}

// ---- side panel
function attFields() {
  const d = ed.attData,
    set = (i, v, max = 255) => {
      ed.attData[i] = Math.max(0, Math.min(max, v | 0));
      renderSide();
    };
  const field = (label, value, max, onchange) =>
    h(
      'label',
      {class: 'field'},
      label,
      h('input', {type: 'number', min: 0, max, value, onchange: e => onchange(Number(e.target.value))}),
    );
  const bit = (label, i, b) =>
    h(
      'label',
      {},
      h('input', {
        type: 'checkbox',
        checked: !!(d[i] & (1 << b)),
        onchange: e => {
          d[i] = e.target.checked ? d[i] | (1 << b) : d[i] & ~(1 << b);
        },
      }),
      label,
    );
  switch (ed.att) {
    // Warps and touch plates point at world positions (any map size).
    case 2:
      return [
        field('Map', d[0] * 256 + d[1], 3000, v => {
          d[0] = (v >> 8) & 255;
          d[1] = v & 255;
          renderSide();
        }),
        field('X', d[2], 65535, v => set(2, v, 65535)),
        field('Y', d[3], 65535, v => set(3, v, 65535)),
      ];
    case 3:
      return [
        field('Key object', d[0] + d[1] * 256, 65535, v => {
          d[0] = v & 255;
          d[1] = (v >> 8) & 255;
          renderSide();
        }),
      ];
    // Quest: where a quest takes place; the players' waypoint GPS leads here.
    case 23: {
      const n = d[0] + d[1] * 256,
        list = content.quests ?? [];
      return [
        h(
          'label',
          {class: 'field wide'},
          'Quest',
          h(
            'select',
            {
              onchange: e => {
                const v = Number(e.target.value);
                d[0] = v & 255;
                d[1] = (v >> 8) & 255;
                d[2] = 0;
                d[3] = 0;
                renderSide();
              },
            },
            [[0, '(choose a quest)'], ...list.map(x => [x.id, `${x.id} · ${x.name}`])].map(([v, t]) =>
              h('option', {value: v, selected: v === n}, t),
            ),
          ),
        ),
        h(
          'p',
          {class: 'muted'},
          list.length
            ? 'Players who set this quest as their waypoint are guided here.'
            : 'Make a quest in the Quests tab first.',
        ),
      ];
    }
    // Display object: the object's picture, never a real object (nothing to pick up).
    case 21: {
      const n = d[0] + d[1] * 256,
        o = content.objects.find(o => o.id === n);
      return [
        h(
          'label',
          {class: 'field wide'},
          'Object (shown only)',
          h(
            'select',
            {
              onchange: e => {
                const v = Number(e.target.value);
                d[0] = v & 255;
                d[1] = (v >> 8) & 255;
                renderSide();
              },
            },
            objectOptions().map(([v, t]) => h('option', {value: v, selected: v === n}, t)),
          ),
        ),
        h(
          'div',
          {class: 'swatch'},
          icon('object', o?.sprite ?? 0, 32),
          h('span', {}, o ? `${o.name} — drawn on the tile, nothing spawns` : 'Choose an object'),
        ),
      ];
    }
    // Display sprite: a character/monster picture with a facing and pose, no actor.
    case 18: {
      const n = d[0] + d[1] * 256,
        preview = h('canvas', {width: 32, height: 32});
      preview.style.cssText =
        'width:64px;height:64px;image-rendering:pixelated;background:#000;border:1px solid var(--line)';
      const pc = preview.getContext('2d');
      if (n > 0 && n * 32 <= sheets.sprites.height)
        pc.drawImage(
          sheets.sprites,
          ((d[2] & 3) * 3 + Math.min(2, d[3] & 3)) * 32,
          (n - 1) * 32,
          32,
          32,
          0,
          0,
          32,
          32,
        );
      // Pose is byte 3's low bits; +128 draws the sprite on its tile, not 16 px up (figures
      // painted to fill a tile, such as sprites 645-653, the NPCs that were map tiles).
      const choose = (label, i, options, get = v => v, put = v => v) =>
        h(
          'label',
          {class: 'field'},
          label,
          h(
            'select',
            {
              onchange: e => {
                d[i] = put(Number(e.target.value));
                renderSide();
              },
            },
            options.map(([v, t]) => h('option', {value: v, selected: v === get(d[i])}, t)),
          ),
        );
      const rows = Math.floor(sheets.sprites.height / 32);
      return [
        field(`Sprite (1–${rows})`, n, rows, v => {
          d[0] = v & 255;
          d[1] = (v >> 8) & 255;
          renderSide();
        }),
        choose('Facing', 2, [
          [0, 'Up'],
          [1, 'Down'],
          [2, 'Left'],
          [3, 'Right'],
        ]),
        choose(
          'Pose',
          3,
          [
            [0, 'Standing'],
            [1, 'Walking'],
            [2, 'Attacking'],
          ],
          v => v & 3,
          v => (d[3] & 128) | v,
        ),
        h(
          'label',
          {class: 'check'},
          h('input', {
            type: 'checkbox',
            checked: !!(d[3] & 128),
            onchange: e => {
              d[3] = (d[3] & 3) | (e.target.checked ? 128 : 0);
              renderSide();
            },
          }),
          'Stands on its tile (no 16 px lift)',
        ),
        h(
          'div',
          {class: 'swatch'},
          preview,
          h('span', {}, 'Drawn on the tile like a monster or player; nothing spawns.'),
        ),
      ];
    }
    case 7:
      return [
        field('Object', d[0] + d[1] * 256, 65535, v => {
          d[0] = v & 255;
          d[1] = (v >> 8) & 255;
          renderSide();
        }),
        field('Value', d[2] * 256 + d[3], 65535, v => {
          d[2] = (v >> 8) & 255;
          d[3] = v & 255;
          renderSide();
        }),
      ];
    case 8:
      return [
        field('Opens X', d[0], 65535, v => set(0, v, 65535)),
        field('Opens Y', d[1], 65535, v => set(1, v, 65535)),
        field('Hall (0 = anyone)', d[2], 255, v => set(2, v)),
      ];
    case 9:
      return [field('Damage', d[0], 255, v => set(0, v))];
    case 17:
      return [
        h(
          'div',
          {class: 'checks'},
          [0, 1, 2, 3, 4, 5, 6, 7].map(b => bit(`Direction bit ${b}`, 0, b)),
          bit('Keep', 1, 0),
          bit('No monster', 2, 0),
        ),
      ];
    // Glow colour (AttData 4, a web-port addition: the coloured glow over the light; 0 = by the graphic).
    case 19:
      return [
        field('Radius', d[0], 255, v => set(0, v)),
        field('Intensity', d[1], 255, v => set(1, v)),
        h('div', {class: 'checks'}, bit('Blocks movement', 2, 0)),
        h(
          'label',
          {class: 'field'},
          'Glow colour',
          h(
            'select',
            {onchange: e => set(3, Number(e.target.value))},
            LIGHT_COLOURS.map((t, i) => h('option', {value: i, selected: (d[3] ?? 0) === i}, t)),
          ),
        ),
      ];
    case 20:
      return [
        h(
          'div',
          {class: 'checks'},
          [0, 1, 2, 3].map(b => bit(`Direction ${b}`, 0, b)),
          bit('Wall', 3, 0),
          bit('Outdoor', 3, 1),
          bit('Indoor', 3, 2),
        ),
        field('X', d[1], 255, v => set(1, v)),
        field('Y', d[2], 255, v => set(2, v)),
      ];
    default:
      return ed.att === 0
        ? []
        : [
            h(
              'div',
              {class: 'checks'},
              [0, 1, 2, 3].map(i => field(`Data ${i + 1}`, d[i], 255, v => set(i, v))),
            ),
          ];
  }
}
function tileTools() {
  const layerButtons = h(
    'div',
    {class: 'layers'},
    LAYERS.map(([k, l]) =>
      h(
        'button',
        {
          'aria-pressed': String(ed.layer === k),
          onclick: () => {
            ed.layer = k;
            ed.style++;
            renderSide();
            draw();
          },
        },
        l,
      ),
    ),
  );
  const visible = h(
    'div',
    {class: 'checks'},
    LAYERS.map(([k, l]) =>
      h(
        'label',
        {},
        h('input', {
          type: 'checkbox',
          checked: ed.show[k],
          onchange: e => {
            ed.show[k] = e.target.checked;
            ed.style++;
            draw();
          },
        }),
        l,
      ),
    ),
  );
  let palette;
  if (ed.layer === 'att' || ed.layer === 'att2') {
    palette = [
      h(
        'div',
        {class: 'atts'},
        Object.entries(ATT_NAMES).map(([n, l]) =>
          h(
            'button',
            {
              'aria-pressed': String(ed.att === Number(n)),
              onclick: () => {
                ed.att = Number(n);
                if (ed.layer === 'att') ed.attData = [0, 0, 0, 0];
                renderSide();
              },
            },
            Number(n) ? icon('att', Number(n), 20) : null,
            `${n} · ${l}`,
          ),
        ),
      ),
      ed.layer === 'att'
        ? h('div', {class: 'form'}, attFields())
        : h(
            'p',
            {class: 'muted'},
            'Attribute 2 has no data of its own; walls, doors and scripts still apply.',
          ),
    ];
  } else {
    const sel = h('div');
    sel.style.cssText = `position:absolute;width:32px;height:32px;outline:2px solid #ff0;pointer-events:none;left:${((ed.tile - 1) % 7) * 32}px;top:${Math.floor((ed.tile - 1) / 7) * 32}px`;
    sel.hidden = !ed.tile;
    const sheet = h('img', {src: '/assets/tiles_rsc.png', width: 224, alt: 'Tile palette'});
    sheet.style.cssText = 'display:block;image-rendering:pixelated;cursor:pointer';
    sheet.addEventListener('click', e => {
      const r = sheet.getBoundingClientRect();
      ed.tile = Math.floor((e.clientY - r.top) / 32) * 7 + Math.floor((e.clientX - r.left) / 32) + 1;
      renderSide();
    });
    const wrap = h('div', {class: 'palette-wrap'}, h('div', {class: 'palette-inner'}, sheet, sel));
    palette = [
      h(
        'div',
        {class: 'bar'},
        h(
          'div',
          {class: 'swatch'},
          icon('tile', ed.tile, 32),
          h('span', {}, ed.tile ? `Tile ${ed.tile}` : 'Eraser'),
        ),
        h(
          'button',
          {
            onclick: () => {
              ed.tile = 0;
              renderSide();
            },
          },
          'Eraser',
        ),
        h(
          'label',
          {},
          'Tile # ',
          h('input', {
            type: 'number',
            min: 0,
            max: content.tileCount,
            value: ed.tile,
            onchange: e => {
              ed.tile = Number(e.target.value) | 0;
              renderSide();
            },
          }),
        ),
      ),
      wrap,
    ];
    requestAnimationFrame(() => {
      if (ed.tile) wrap.scrollTop = Math.max(0, Math.floor((ed.tile - 1) / 7) * 32 - 150);
    });
  }
  const target = ed.block ? `block ${ed.block[0]},${ed.block[1]}` : 'the block in the middle of the view';
  return [
    h('h3', {}, 'Randomize'),
    h(
      'div',
      {class: 'bar'},
      h('button', {onclick: () => randomizeBlock('trees')}, 'Trees'),
      h('button', {onclick: () => randomizeBlock('grass')}, 'Grass'),
    ),
    h(
      'p',
      {class: 'muted'},
      `Re-rolls the trees or grass of ${target} (the last block you clicked), like the original editor's buttons.`,
    ),
    h('h3', {}, 'Paint layer'),
    layerButtons,
    h('h3', {}, 'Show'),
    visible,
    h('h3', {}, ed.layer.startsWith('att') ? 'Attribute' : 'Tile'),
    ...palette,
    h(
      'p',
      {class: 'muted'},
      'Left-drag paints (painting an empty block adds it) · Ctrl-drag erases this layer · Shift-click fills within the block · Right-click picks',
    ),
  ];
}
// A zone property that can inherit from the zones below it (null).
function inheritable(z, prop, label, input) {
  const inherit = z[prop] === null;
  return h(
    'div',
    {class: 'field wide'},
    h(
      'label',
      {},
      h('input', {
        type: 'checkbox',
        checked: inherit,
        onchange: e => {
          snapshotMeta();
          z[prop] = e.target.checked ? null : prop === 'name' ? '' : 0;
          renderSide();
          draw();
        },
      }),
      `${label}: inherit from the zones below`,
    ),
    inherit ? null : input(),
  );
}
function numField(obj, prop, label, {min = 0, max = 65535, after} = {}) {
  return h(
    'label',
    {class: 'field'},
    label,
    h('input', {
      type: 'number',
      min,
      max,
      value: obj[prop] ?? 0,
      onchange: e => {
        const n = Number(e.target.value);
        if (Number.isInteger(n) && n >= min && n <= max) {
          snapshotMeta();
          obj[prop] = n;
          after?.();
          draw();
        } else e.target.value = obj[prop];
      },
    }),
  );
}
function rectFields(r) {
  return h(
    'div',
    {class: 'form'},
    ['x1', 'y1', 'x2', 'y2'].map(p =>
      numField(r, p, p.toUpperCase(), {
        max: (p[0] === 'x' ? draft.width : draft.height) - 1,
        after: () => {
          if (r.x1 > r.x2) [r.x1, r.x2] = [r.x2, r.x1];
          if (r.y1 > r.y2) [r.y1, r.y2] = [r.y2, r.y1];
        },
      }),
    ),
  );
}
function bitBoxes(obj, prop, names, allowed = 0xff) {
  return h(
    'div',
    {class: 'checks'},
    names.map((n, i) =>
      allowed & (1 << i)
        ? h(
            'label',
            {},
            h('input', {
              type: 'checkbox',
              checked: !!((obj[prop] ?? 0) & (1 << i)),
              onchange: e => {
                snapshotMeta();
                obj[prop] = e.target.checked ? (obj[prop] ?? 0) | (1 << i) : (obj[prop] ?? 0) & ~(1 << i);
              },
            }),
            n,
          )
        : null,
    ),
  );
}
function zoneForm(z) {
  return [
    h('h3', {}, `Zone ${z.id}`),
    h(
      'p',
      {class: 'muted'},
      `Hooks: JOINZONE${z.id}, PARTZONE${z.id}, ZONESAY${z.id}. Where zones overlap, the topmost one (later in the list) that sets a property wins.`,
    ),
    rectFields(z),
    inheritable(z, 'name', 'Name', () =>
      h('input', {
        maxlength: 60,
        value: z.name,
        onchange: e => {
          snapshotMeta();
          z.name = e.target.value;
          draw();
        },
      }),
    ),
    inheritable(z, 'music', 'Music', () => numField(z, 'music', 'Music (mus<N>.mid, 0 = none)', {max: 255})),
    inheritable(z, 'flags', 'Flags', () => bitBoxes(z, 'flags', MAP_FLAGS)),
    inheritable(z, 'flags2', 'Weather', () =>
      h(
        'div',
        {},
        bitBoxes(z, 'flags2', MAP_FLAGS2, 0b11),
        // Weather override (fx.mjs: Flags2 bits 3-6). "Follow the world" uses the world clock's weather.
        h(
          'label',
          {class: 'field'},
          'Weather override',
          h(
            'select',
            {
              onchange: e => {
                snapshotMeta();
                z.flags2 = ((z.flags2 ?? 0) & ~(15 << 3)) | (Number(e.target.value) << 3);
                draw();
              },
            },
            WEATHER_OVERRIDES.map((t, i) => h('option', {value: i, selected: overrideOf(z.flags2) === i}, t)),
          ),
        ),
      ),
    ),
    h(
      'div',
      {class: 'field wide'},
      h(
        'label',
        {},
        h('input', {
          type: 'checkbox',
          checked: !!z.boot,
          onchange: e => {
            snapshotMeta();
            z.boot = e.target.checked
              ? {map: draft.id, x: Math.floor((z.x1 + z.x2) / 2), y: Math.floor((z.y1 + z.y2) / 2)}
              : null;
            renderSide();
          },
        }),
        'Boot location (where players are sent when booted or respawned here)',
      ),
      z.boot
        ? h(
            'div',
            {class: 'form'},
            numField(z.boot, 'map', 'Map', {min: 1, max: 3000}),
            numField(z.boot, 'x', 'X'),
            numField(z.boot, 'y', 'Y'),
          )
        : null,
    ),
  ];
}
function spawnForm(a) {
  return [
    h('h3', {}, `Spawn area ${a.id}`),
    h(
      'p',
      {class: 'muted'},
      'Monsters spawn inside the area. It has its own 21 monster slots, 80 ground-item slots, doors and reset timer (as one original map had). Areas should not overlap: the first one listed wins.',
    ),
    rectFields(a),
    h('h3', {}, 'Flags'),
    bitBoxes(a, 'flags', MAP_FLAGS, 8 | 16),
    bitBoxes(a, 'flags2', MAP_FLAGS2, 4),
    h('h3', {}, 'Monster spawns'),
    h(
      'div',
      {class: 'rows'},
      a.monsters.map((s, i) =>
        h(
          'div',
          {class: 'row'},
          `Slot ${i + 1}`,
          h(
            'label',
            {class: 'field'},
            'Monster',
            h(
              'select',
              {
                onchange: e => {
                  snapshotMeta();
                  s.monster = Number(e.target.value);
                },
              },
              [
                ...monsterOptions(),
                ...(s.monster && !content.monsters.some(m => m.id === s.monster)
                  ? [[s.monster, `${s.monster} · (missing)`]]
                  : []),
              ].map(([v, t]) => h('option', {value: v, selected: v === s.monster}, t)),
            ),
          ),
          numField(s, 'rate', 'Rate (1 in N)', {max: 255}),
        ),
      ),
    ),
  ];
}
function npcForm(n) {
  return [
    h('h3', {}, `NPC placement ${n.id}`),
    h(
      'p',
      {class: 'muted'},
      'Players within the radius talk and trade with this NPC (or click it); the nearest placement wins.',
    ),
    h(
      'label',
      {class: 'field'},
      'NPC',
      h(
        'select',
        {
          onchange: e => {
            snapshotMeta();
            n.npc = Number(e.target.value);
            draw();
          },
        },
        content.npcs.map(r => h('option', {value: r.id, selected: r.id === n.npc}, `${r.id} · ${r.name}`)),
      ),
    ),
    h(
      'div',
      {class: 'form'},
      numField(n, 'x', 'X', {max: draft.width - 1}),
      numField(n, 'y', 'Y', {max: draft.height - 1}),
      numField(n, 'radius', 'Radius (tiles)', {max: 64}),
    ),
  ];
}
function edgeForm(e) {
  const warp = !e.block;
  return [
    h('h3', {}, 'Edge'),
    h(
      'p',
      {class: 'muted'},
      'Walking off these tiles in the given direction warps the player, or is blocked. A warp strip lands at the destination plus the step along the strip.',
    ),
    h(
      'div',
      {class: 'form'},
      numField(e, 'x', 'X', {max: draft.width - 1}),
      numField(e, 'y', 'Y', {max: draft.height - 1}),
      numField(e, 'length', 'Length', {min: 1, max: 1200}),
      h(
        'label',
        {class: 'field'},
        'Direction',
        h(
          'select',
          {
            onchange: ev => {
              snapshotMeta();
              e.dir = ev.target.value;
              draw();
            },
          },
          ['up', 'down', 'left', 'right'].map(d => h('option', {value: d, selected: d === e.dir}, d)),
        ),
      ),
    ),
    h(
      'div',
      {class: 'checks'},
      h(
        'label',
        {},
        h('input', {
          type: 'radio',
          name: 'edge-kind',
          checked: !warp,
          onchange: () => {
            snapshotMeta();
            delete e.to;
            e.block = true;
            renderSide();
            draw();
          },
        }),
        'Blocked',
      ),
      h(
        'label',
        {},
        h('input', {
          type: 'radio',
          name: 'edge-kind',
          checked: warp,
          onchange: () => {
            snapshotMeta();
            delete e.block;
            e.to = {map: 1, x: 0, y: 0};
            renderSide();
            draw();
          },
        }),
        'Warps to',
      ),
    ),
    warp
      ? h(
          'div',
          {class: 'form'},
          numField(e.to, 'map', 'Map', {min: 1, max: 3000}),
          numField(e.to, 'x', 'X'),
          numField(e.to, 'y', 'Y'),
        )
      : null,
  ];
}
function regionTools() {
  const mode = ed.mode,
    list = regionList(mode),
    r = selectedRegion(),
    label = {zones: 'zone', spawns: 'spawn area', npcs: 'NPC placement', edges: 'edge'}[mode];
  const name = (x, i) =>
    mode === 'zones'
      ? `${x.id} · ${x.name ?? '(inherits name)'}`
      : mode === 'spawns'
        ? `${x.id} · ${x.x2 - x.x1 + 1}×${x.y2 - x.y1 + 1} at ${x.x1},${x.y1}${x.monsters.some(s => s.monster) ? '' : ' · no monsters'}`
        : mode === 'npcs'
          ? `${content.npcs.find(n => n.id === x.npc)?.name ?? x.npc} at ${x.x},${x.y}`
          : `${x.dir} ${x.length} at ${x.x},${x.y} ${x.block ? 'blocked' : `→ ${x.to.map} (${x.to.x}, ${x.to.y})`}`;
  const rows = list.map((x, i) =>
    h(
      'li',
      {
        'aria-selected': String(ed.sel?.index === i && ed.sel.mode === mode),
        onclick: () => {
          select(mode, i);
          const c = x.x1 !== undefined ? [(x.x1 + x.x2) / 2, (x.y1 + x.y2) / 2] : [x.x, x.y];
          scrollToTile(Math.floor(c[0]), Math.floor(c[1]));
        },
      },
      h('span', {class: 'name'}, name(x, i)),
    ),
  );
  return [
    h(
      'p',
      {class: 'muted'},
      `Click ${mode === 'edges' ? 'an' : 'a'} ${label} to select it (click again to cycle through stacked ones) · drag it to move${mode === 'zones' || mode === 'spawns' ? ', drag its border to resize (Alt-drag always moves)' : ''} · Shift-drag to add one · Delete removes it`,
    ),
    h(
      'div',
      {class: 'bar'},
      h('button', {disabled: !r, onclick: removeSelected}, 'Delete'),
      mode === 'zones'
        ? [
            h(
              'button',
              {disabled: !r, onclick: () => reorder(1), title: 'Draw it above the next zone'},
              'Raise',
            ),
            h('button', {disabled: !r, onclick: () => reorder(-1)}, 'Lower'),
          ]
        : null,
    ),
    r
      ? h(
          'div',
          {class: 'region-form'},
          ...(mode === 'zones'
            ? zoneForm(r)
            : mode === 'spawns'
              ? spawnForm(r)
              : mode === 'npcs'
                ? npcForm(r)
                : edgeForm(r)),
        )
      : null,
    h('h3', {}, `${list.length} ${label}${list.length === 1 ? '' : 's'}`),
    h('ol', {class: 'list region-list'}, rows),
  ];
}
function mapTools() {
  const blocks = p =>
    h(
      'label',
      {class: 'field'},
      p === 'width' ? 'Width (blocks of 12)' : 'Height (blocks of 12)',
      h('input', {
        type: 'number',
        min: 1,
        max: 100,
        value: draft[p] / 12,
        onchange: e => resize(p, Number(e.target.value)),
      }),
    );
  return [
    h('h3', {}, 'Map'),
    h(
      'div',
      {class: 'form'},
      h(
        'label',
        {class: 'field wide'},
        'Name',
        h('input', {
          maxlength: 60,
          value: draft.name,
          onchange: e => {
            snapshotMeta();
            draft.name = e.target.value;
          },
        }),
      ),
      blocks('width'),
      blocks('height'),
    ),
    h(
      'p',
      {class: 'muted'},
      'Zone names, music, flags and boot locations are set per zone (Zones tab). Shrinking the map removes the blocks, zones, areas and NPCs outside it.',
    ),
    h('h3', {}, 'Go to an original map'),
    h(
      'div',
      {class: 'bar'},
      h('input', {
        type: 'number',
        min: 1,
        max: 3000,
        placeholder: 'Original map #',
        onchange: e => {
          const n = Number(e.target.value),
            c = [...ed.chunks.values()].find(c => c.source === n);
          if (c) scrollToTile(c.x * 12 + 6, c.y * 12 + 6);
          else toast(`Original map ${n} is not part of this map.`, true);
        },
      }),
    ),
    h(
      'p',
      {class: 'muted'},
      `${ed.chunks.size} blocks · ${draft.zones.length} zones · ${draft.spawns.length} spawn areas · ${draft.npcs.length} NPCs · ${draft.edges.length} edges`,
    ),
  ];
}
function resize(p, blocks) {
  if (!Number.isInteger(blocks) || blocks < 1 || blocks > 100) return;
  const size = blocks * 12;
  if (size === draft[p]) return;
  const shrinking = size < draft[p];
  if (
    shrinking &&
    !confirm(`Shrink the map to ${blocks} blocks? Blocks and regions outside it are removed.`)
  ) {
    renderSide();
    return;
  }
  const entry = beginUndo();
  entry.meta = metaJSON();
  draft[p] = size;
  for (const [k, c] of [...ed.chunks])
    if (c.x * 12 >= draft.width || c.y * 12 >= draft.height) {
      rememberChunk(entry, k);
      ed.chunks.delete(k);
      markChunk(k);
    }
  const W = draft.width,
    H = draft.height,
    fits = r => r.x1 < W && r.y1 < H;
  for (const list of [draft.zones, draft.spawns]) {
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i];
      if (!fits(r)) list.splice(i, 1);
      else {
        r.x2 = Math.min(r.x2, W - 1);
        r.y2 = Math.min(r.y2, H - 1);
      }
    }
  }
  draft.npcs = draft.npcs.filter(n => n.x < W && n.y < H);
  draft.edges = draft.edges
    .filter(e => e.x < W && e.y < H)
    .map(e => ({
      ...e,
      length: Math.min(e.length, e.dir === 'left' || e.dir === 'right' ? H - e.y : W - e.x),
    }));
  ed.sel = null;
  sizeSpace();
  renderSide();
  draw();
}
function renderSide() {
  const box = $('map-tools');
  if (!box) return;
  const modes = h(
    'div',
    {class: 'layers'},
    MODES.map(([k, l]) =>
      h(
        'button',
        {
          'aria-pressed': String(ed.mode === k),
          onclick: () => {
            ed.mode = k;
            ed.style++;
            if (ed.sel && ed.sel.mode !== k) ed.sel = null;
            renderSide();
            draw();
          },
        },
        l,
      ),
    ),
  );
  box.replaceChildren(
    modes,
    ...(ed.mode === 'tiles' ? tileTools() : ed.mode === 'map' ? mapTools() : regionTools())
      .flat()
      .filter(Boolean),
  );
}
function renderBar() {
  const bar = $('map-view');
  if (!bar) return;
  bar.replaceChildren(
    h('span', {class: 'muted'}, 'Zoom'),
    ...ZOOMS.map(z =>
      h('button', {'aria-pressed': String(ed.zoom === z), onclick: () => setZoom(z)}, `${z * 100}%`),
    ),
    h(
      'label',
      {},
      h('input', {
        type: 'checkbox',
        checked: ed.grid,
        onchange: e => {
          ed.grid = e.target.checked;
          draw();
        },
      }),
      'Tile grid',
    ),
    h(
      'label',
      {},
      h('input', {
        type: 'checkbox',
        checked: ed.sources,
        onchange: e => {
          ed.sources = e.target.checked;
          draw();
        },
      }),
      'Original map numbers',
    ),
    h('span', {class: 'muted'}, 'Middle-drag or Space-drag pans · Ctrl+wheel zooms'),
  );
}
function openMapEditor(map, {isNew = false, stored = true, free, original = false} = {}) {
  const {chunks, ...meta} = structuredClone(map);
  draft = meta;
  ed.chunks = new Map(chunks.map(c => [key(c.x, c.y), c]));
  ed.dirty = new Set();
  ed.removed = new Set();
  ed.undo = [];
  ed.redo = [];
  ed.sel = null;
  ed.block = null;
  ed.cache.clear();
  ed.style++;
  if (free) ed.free = {...free};
  // A blank number (never saved) has to send its block on the first save.
  if (isNew || !stored) for (const k of ed.chunks.keys()) ed.dirty.add(k);
  const id = map.id,
    canvas = h('canvas', {class: 'wm-canvas'}),
    space = h('div', {class: 'wm-space'}),
    scroller = h('div', {class: 'wm-scroll', tabindex: 0}, space);
  ed.canvas = canvas;
  ed.scroller = scroller;
  const hover = h('div', {class: 'hover'});
  scroller.addEventListener('scroll', draw);
  scroller.addEventListener('contextmenu', e => e.preventDefault());
  scroller.addEventListener(
    'wheel',
    e => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const i = ZOOMS.indexOf(ed.zoom),
        j = Math.max(0, Math.min(ZOOMS.length - 1, i + (e.deltaY > 0 ? 1 : -1)));
      if (j !== i) setZoom(ZOOMS[j], [e.clientX, e.clientY]);
    },
    {passive: false},
  );
  scroller.addEventListener('mousedown', e => {
    // A press on the scrollbars scrolls; it never paints or selects.
    const r = scroller.getBoundingClientRect();
    if (
      e.clientX - r.left - scroller.clientLeft >= scroller.clientWidth ||
      e.clientY - r.top - scroller.clientTop >= scroller.clientHeight
    )
      return;
    const [x, y] = tileFromEvent(e);
    scroller.focus({preventScroll: true});
    if (e.button === 1 || ed.space) {
      e.preventDefault();
      ed.drag = {
        kind: 'pan',
        from: [e.clientX, e.clientY],
        scroll: [scroller.scrollLeft, scroller.scrollTop],
      };
      return;
    }
    if (!inMap(x, y)) return;
    if (!ed.block || ed.block[0] !== Math.floor(x / 12) || ed.block[1] !== Math.floor(y / 12)) {
      ed.block = [Math.floor(x / 12), Math.floor(y / 12)];
      if (ed.mode === 'tiles') requestAnimationFrame(renderSide);
    }
    if (ed.mode === 'tiles') {
      if (e.button === 2) {
        eyedrop(x, y);
        return;
      }
      if (e.shiftKey) {
        fillTiles(x, y);
        return;
      }
      const erase = e.ctrlKey || e.metaKey,
        entry = beginUndo();
      ed.drag = {kind: 'paint', entry, last: [x, y], erase};
      if (paintTile(x, y, entry, erase)) draw();
      return;
    }
    if (e.button === 0 && ed.mode !== 'map') regionDown(e, x, y);
  });
  scroller.addEventListener('mousemove', e => {
    if (ed.drag?.kind === 'pan') {
      scroller.scrollLeft = ed.drag.scroll[0] - (e.clientX - ed.drag.from[0]);
      scroller.scrollTop = ed.drag.scroll[1] - (e.clientY - ed.drag.from[1]);
      return;
    }
    const [x, y] = tileFromEvent(e);
    if (!ed.hover || ed.hover[0] !== x || ed.hover[1] !== y) {
      ed.hover = [x, y];
      hover.textContent = describe(x, y);
      draw();
    }
    if (ed.drag?.kind === 'paint') {
      // Paint every tile on the line from the last one (fast drags leave no gaps).
      const [lx, ly] = ed.drag.last,
        n = Math.max(Math.abs(x - lx), Math.abs(y - ly));
      let any = false;
      for (let i = 1; i <= n; i++)
        any =
          paintTile(
            Math.round(lx + ((x - lx) * i) / n),
            Math.round(ly + ((y - ly) * i) / n),
            ed.drag.entry,
            ed.drag.erase,
          ) || any;
      ed.drag.last = [x, y];
      if (any) draw();
    } else if (ed.drag) regionMove(x, y);
  });
  scroller.addEventListener('mouseleave', () => {
    ed.hover = null;
    draw();
  });
  const props = h('div', {id: 'map-tools'});
  $('editor').replaceChildren(
    h('h2', {}, `${isNew ? 'New map' : draft.name || '(unnamed)'} · #${id}`),
    h(
      'div',
      {class: 'bar'},
      h('button', {class: 'primary', onclick: () => saveWorldMap(id)}, isNew || !stored ? 'Create' : 'Save'),
      edited('maps', id)
        ? h(
            'button',
            {class: 'danger', onclick: () => revertWorldMap(id)},
            original ? 'Revert to original' : 'Delete',
          )
        : null,
      stored && original
        ? h('button', {class: 'danger', onclick: () => deleteWorldMap(id, draft.name)}, 'Delete map')
        : null,
      edited('maps', id) ? h('span', {class: 'pill'}, 'edited') : null,
      h('button', {onclick: () => applyUndo(ed.undo, ed.redo)}, 'Undo'),
      h('button', {onclick: () => applyUndo(ed.redo, ed.undo)}, 'Redo'),
      stored && !isNew
        ? h(
            'button',
            {
              title: 'Can this map be reached from the main world, and from where?',
              onclick: () => toggleReach(id),
            },
            'Reachable from…',
          )
        : null,
      h('span', {class: 'spacer'}),
      h(
        'span',
        {class: 'muted'},
        `${draft.width}×${draft.height} tiles · applies to the live world when saved`,
      ),
    ),
    h(
      'div',
      {class: 'mapgrid world'},
      h(
        'div',
        {class: 'wm-main'},
        h('div', {class: 'bar', id: 'map-view'}),
        h('div', {class: 'wm-stage'}, scroller, canvas),
        hover,
      ),
      props,
    ),
    h('div', {class: 'usage', id: 'map-reach', hidden: true}),
  );
  sizeSpace();
  renderBar();
  renderSide();
  // Start at the map's first zone (its main original map), like the original editor opening a map.
  requestAnimationFrame(() => {
    const z = draft.zones[0];
    if (z) scrollToTile(Math.floor((z.x1 + z.x2) / 2), Math.floor((z.y1 + z.y2) / 2));
    else draw();
  });
}
// Can this map be reached from the main world (server: QuestRoutes.reach, the waypoint's own
// rules), the way there, and every way into it with whether its start can be reached.
const WAY_KIND = {
  warp: 'warp tile',
  edge: 'map edge',
  script: 'script tile',
  click: 'click tile',
  kill: 'monster that warps on death',
  walk: 'walk',
};
function toggleReach(id) {
  const box = $('map-reach');
  if (!box) return;
  box.hidden = !box.hidden;
  if (!box.hidden) {
    showReach(box, id);
    box.scrollIntoView({block: 'nearest', behavior: 'smooth'});
  }
}
async function showReach(box, id) {
  box.replaceChildren(h('h3', {}, 'Reachable from'), h('p', {class: 'muted'}, 'Working it out…'));
  let r;
  for (;;) {
    try {
      r = await api('/api/inspector/reach' + q({id}));
    } catch (e) {
      box.lastChild.textContent = e.message;
      return;
    }
    if (!r.pending) break;
    await new Promise(f => setTimeout(f, 2000));
    if (!box.isConnected || box.hidden) return;
  }
  if (!box.isConnected || selected !== id) return;
  const link = (text, go) =>
    h(
      'a',
      {
        href: '#',
        class: 'link',
        onclick: e => {
          e.preventDefault();
          go();
        },
      },
      text,
    );
  const tile = (m, x, y) => link(`${x},${y}`, () => goToTile(m, x, y));
  const here = r.start,
    from = `${here.name} (${here.x}, ${here.y})`;
  const status =
    r.status === 1
      ? `Yes: it can be reached on foot from ${from}.`
      : r.status === 2
        ? `Yes, from ${from}, but only past a key door, a wall a lever or touch plate opens, or a script requirement (an item or a level).`
        : `No: nothing leads here from ${from} by the ways the waypoint knows (walking, map edges, warp tiles, script and click warps, monsters that warp on death).`;
  const need = w =>
    w.requires
      ? ` — needs ${[w.requires.level ? `level ${w.requires.level}` : '', ...w.requires.objects].filter(Boolean).join(', ')}`
      : '';
  const way = w =>
    h(
      'li',
      {},
      link(`${w.mapName || 'Map'} #${w.map}`, () => goToTile(w.map, ...w.at[0])),
      ` — ${w.kind === 'edge' ? `${w.dir} edge` : w.kind === 'kill' ? `${w.monster ?? 'a monster'} (warps on death)` : (WAY_KIND[w.kind] ?? w.kind)}${w.count > 1 ? ` ×${w.count}` : ''}: `,
      ...w.at.flatMap(([x, y], i) => [i ? ', ' : '', tile(w.map, x, y)]),
      w.count > w.at.length ? ' …' : '',
      ' → arrives at ',
      tile(r.id, ...w.to),
      need(w),
    );
  const groups = [
    ['From places that can be reached on foot', r.ways.filter(w => w.level === 1)],
    ['From places reached only past something locked', r.ways.filter(w => w.level === 2)],
    ['From places that can’t be reached themselves', r.ways.filter(w => !w.level)],
  ].filter(([, l]) => l.length);
  box.replaceChildren(
    ...[
      h('h3', {}, 'Reachable from'),
      h('p', {}, status),
      r.chain.length ? h('h4', {}, 'The way from the main world') : null,
      r.chain.length
        ? h(
            'ol',
            {class: 'plain'},
            r.chain.map(c =>
              h(
                'li',
                {},
                `${c.fromName} `,
                tile(c.from[0], c.from[1], c.from[2]),
                ` — ${WAY_KIND[c.kind] ?? c.kind} → ${c.toName} `,
                tile(c.to[0], c.to[1], c.to[2]),
              ),
            ),
          )
        : null,
      ...(groups.length
        ? groups.flatMap(([title, list]) => [
            h('h4', {}, `${title} (${list.length})`),
            h('ul', {class: 'plain'}, list.map(way)),
          ])
        : [h('p', {class: 'muted'}, 'No way into this map from any other map.')]),
      r.more ? h('p', {class: 'muted'}, `…and ${r.more} more.`) : null,
      h(
        'p',
        {class: 'muted'},
        `Across the world: ${r.totals.onFoot} of ${r.totals.maps} maps on foot, ${r.totals.locked} more past locked ways. Saved edits count; unsaved ones don’t.`,
      ),
    ].filter(Boolean),
  );
}
async function saveWorldMap(id) {
  const record = {
    id,
    name: draft.name,
    width: draft.width,
    height: draft.height,
    zones: draft.zones,
    npcs: draft.npcs,
    spawns: draft.spawns,
    edges: draft.edges,
    chunks: [...ed.dirty].filter(k => ed.chunks.has(k)).map(k => ed.chunks.get(k)),
    removed: [...ed.removed].map(k => k.split(',').map(Number)),
  };
  try {
    const r = await api('/api/inspector/save', {kind: 'maps', id, record});
    ed.dirty.clear();
    ed.removed.clear();
    const entry = {
        id,
        name: r.record.name,
        width: r.record.width,
        height: r.record.height,
        sources: [...ed.chunks.values()].map(c => c.source),
      },
      at = content.maps.findIndex(m => m.id === id);
    if (at >= 0) content.maps[at] = entry;
    else {
      content.maps.push(entry);
      content.maps.sort((a, b) => a.id - b.id);
    }
    if (!edited('maps', id)) content.edited.maps.push(id);
    toast(r.message);
    renderList();
    const h2 = document.querySelector('#editor h2');
    if (h2) h2.textContent = `${draft.name || '(unnamed)'} · #${id}`;
  } catch (e) {
    toast(e.message, true);
  }
}
// Delete an original map: its number becomes blank. Typing the number guards against a
// slip (a world map like map 1 holds a whole region).
async function deleteWorldMap(id, name) {
  const typed = prompt(
    `Delete map ${id} (${name || 'unnamed'})?\nIts number becomes a blank map; anyone there stays on a blank map until warped. Restoring it later brings the original back (your edits to it are lost).\n\nType ${id} to delete it:`,
  );
  if (typed === null) return;
  if (typed.trim() !== String(id)) {
    toast('The number did not match; nothing was deleted.', true);
    return;
  }
  try {
    const r = await api('/api/inspector/delete', {kind: 'maps', id});
    toast(r.message);
    content.maps = content.maps.filter(m => m.id !== id);
    (content.deletedMaps ??= []).push({id, name: name ?? ''});
    if (!edited('maps', id)) content.edited.maps.push(id);
    renderList();
    openRecord(id);
  } catch (e) {
    toast(e.message, true);
  }
}
async function revertWorldMap(id, restore = false) {
  if (!confirm(restore ? 'Restore the original map?' : 'Discard every edit to this map?')) return;
  try {
    const r = await api('/api/inspector/revert', {kind: 'maps', id});
    content.edited.maps = content.edited.maps.filter(x => x !== id);
    toast(r.message);
    if (content.deletedMaps) content.deletedMaps = content.deletedMaps.filter(d => d.id !== id);
    if (r.record && !content.maps.some(m => m.id === id)) {
      content.maps.push({
        id,
        name: r.record.name,
        width: r.record.width,
        height: r.record.height,
        sources: [],
      });
      content.maps.sort((a, b) => a.id - b.id);
    }
    if (r.record) openRecord(id);
    else {
      content.maps = content.maps.filter(m => m.id !== id);
      selected = null;
      $('editor').replaceChildren(h('p', {class: 'muted'}, 'Map deleted; its number is blank again.'));
    }
    renderList();
  } catch (e) {
    toast(e.message, true);
  }
}
addEventListener('keydown', e => {
  if (tab !== 'maps' || !ed.canvas?.isConnected || e.target.closest('input,textarea,select')) return;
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
    [content, sheets] = await Promise.all([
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
  $('who').textContent = `Staff access ${content.access}`;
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
