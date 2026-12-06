import {calls} from './calls.mjs';
// The inspector: shell (inspector.mjs wires the page).
import {$, api, h, toast} from './base.mjs';
import {confirmDiscard, openScript, script} from './scripts.mjs';
import {flagView, leaveWorldEditor, loadFlags, renderFlagList} from './flags.mjs';
import {icon} from './artwork.mjs';
import {kindKey, nameOf} from './helpers.mjs';
import {loadDashboard, openWorldOptions} from './dashboard.mjs';
import {loadReports} from './reports.mjs';
import {loadMapFixes} from './map-fixes.mjs';
import {openRecord, renderRecord} from './records.mjs';
import {ui, worldView} from './state.mjs';

function edited(kind, id) {
  return ui.content.edited[kind]?.includes(id);
}

// The Scripts tab's search also finds text inside the scripts (2+ characters): the lines that
// contain it, under the names that match; a click opens the script with the text selected.
let textTimer = null;
function scriptTextResults() {
  const text = ui.filter.trim();
  if (text.length < 2) return [];
  const found = ui.scriptText;
  if (found?.text !== text) {
    clearTimeout(textTimer);
    textTimer = setTimeout(async () => {
      try {
        const r = await api('/api/inspector/script-search?text=' + encodeURIComponent(text));
        if (ui.tab === 'scripts' && ui.filter.trim() === text) {
          ui.scriptText = r;
          renderList();
        }
      } catch (e) {
        toast(e.message, true);
      }
    }, 250);
    return [h('li', {class: 'list-heading'}, 'Searching the scripts’ text…')];
  }
  const head = found.matches.length
    ? `Text in scripts: ${found.matches.length}${found.truncated ? '+' : ''} line${found.matches.length === 1 ? '' : 's'}`
    : 'No script contains this text';
  return [
    h('li', {class: 'list-heading'}, head),
    ...found.matches.map(m =>
      h(
        'li',
        {
          class: 'text-match',
          title: `${m.name}, line ${m.line}`,
          onclick: () => openScript(m.name, {line: m.line, text}),
        },
        h('span', {class: 'name'}, `${m.name}:${m.line}`),
        h('span', {class: 'muted snippet'}, m.text),
      ),
    ),
  ];
}

function renderList() {
  const list = $('list'),
    f = ui.filter.toLowerCase();
  if (ui.tab === 'world') {
    renderFlagList();
    return;
  }
  if (ui.tab === 'scripts') {
    const edits = new Set(ui.content.edited.scripts ?? []);
    list.replaceChildren(
      ...ui.content.scripts
        .filter(n => n.toLowerCase().includes(f))
        .slice(0, 800)
        .map(n =>
          h(
            'li',
            {'aria-current': String(ui.selected === n), onclick: () => openScript(n)},
            h('span', {class: 'name'}, n),
            edits.has(n) ? h('span', {class: 'edited'}, 'edited') : null,
          ),
        ),
      ...scriptTextResults(),
    );
    return;
  }
  // Deleted maps are listed (marked, so they can be restored) only with "Show deleted maps".
  const records =
      ui.tab === 'maps'
        ? [
            ...ui.content.maps,
            ...(ui.showDeleted ? (ui.content.deletedMaps ?? []) : []).map(d => ({...d, deleted: true})),
          ].sort((a, b) => a.id - b.id)
        : ui.content[ui.tab],
    key = ui.tab === 'maps' ? 'id' : kindKey(ui.tab);
  // Maps also match the original map numbers stitched into them ("#123" matches only those).
  const original = ui.tab === 'maps' && /^#?\d+$/.test(f) ? Number(f.replace('#', '')) : null;
  const rows = records
    .filter(
      r =>
        (original !== null && r.sources?.includes(original)) ||
        (!f.startsWith('#') &&
          (String(r[key]).includes(f) ||
            String(nameOf(ui.tab, r) ?? '')
              .toLowerCase()
              .includes(f))),
    )
    .slice(0, 2000);
  list.replaceChildren(
    ...rows.map(r => {
      const id = r[key],
        pic =
          ui.tab === 'objects'
            ? icon('object', r.sprite)
            : ui.tab === 'monsters'
              ? icon('sprite', r.sprite)
              : null;
      const size =
        ui.tab === 'maps' && r.width && (r.width > 12 || r.height > 12)
          ? h('span', {class: 'muted'}, ` ${r.width / 12}×${r.height / 12}`)
          : null;
      return h(
        'li',
        {'aria-current': String(ui.selected === id), onclick: () => openRecord(id)},
        h('span', {class: 'id'}, id),
        pic,
        h('span', {class: 'name'}, nameOf(ui.tab, r) || '(unnamed)'),
        size,
        r.deleted
          ? h('span', {class: 'edited'}, 'deleted')
          : edited(ui.tab, id)
            ? h('span', {class: 'edited'}, 'edited')
            : null,
      );
    }),
  );
}

function switchTab(next) {
  if (ui.tab === 'scripts' && !confirmDiscard()) return;
  if (ui.tab === 'world' && next !== 'world' && !leaveWorldEditor()) return;
  script.dirty = false;
  ui.tab = next;
  ui.selected = null;
  ui.draft = null;
  ui.filter = '';
  $('search').value = '';
  for (const b of document.querySelectorAll('#tabs button'))
    b.setAttribute('aria-current', String(b.dataset.tab === ui.tab));
  $('new-record').hidden = ['world', 'dashboard', 'reports', 'mapfixes'].includes(ui.tab);
  $('show-deleted').hidden = ui.tab !== 'maps';
  $('search').placeholder =
    ui.tab === 'world'
      ? 'Flag number or script name'
      : ui.tab === 'maps'
        ? 'Name, map or original map number (#123)'
        : ui.tab === 'scripts'
          ? 'Script name, or text in the scripts'
          : ui.tab === 'mapfixes'
            ? 'Map name or number'
            : 'Search by name or number';
  worldView.dirty = false;
  $('editor').replaceChildren(
    h(
      'p',
      {class: 'muted'},
      ui.tab === 'scripts'
        ? 'Select a script to view or edit it, or create a new one.'
        : ui.tab === 'world'
          ? 'Choose the world options, or a world flag to view or change it.'
          : 'Select a record on the left, or create a new one.',
    ),
  );
  clearInterval(flagView.timer);
  if (ui.tab === 'world') {
    ui.selected = 'options';
    loadFlags();
    openWorldOptions();
    flagView.timer = setInterval(() => {
      if (ui.tab === 'world') loadFlags();
    }, 5000);
    return;
  }
  if (ui.tab === 'reports') {
    $('list').replaceChildren();
    loadReports();
    return;
  }
  // Map fixes: each proposal before and after, to apply or dismiss (inspector/map-fixes.mjs).
  if (ui.tab === 'mapfixes') {
    $('editor').replaceChildren(
      h('p', {class: 'muted'}, 'Select a proposed fix on the left to see the map before and after it.'),
    );
    loadMapFixes();
    return;
  }
  if (ui.tab === 'dashboard') {
    $('list').replaceChildren();
    loadDashboard();
    flagView.timer = setInterval(() => {
      if (ui.tab === 'dashboard') loadDashboard();
    }, 5000);
    return;
  }
  renderList();
}

ui.showDeleted = false;

async function save(kind, id) {
  try {
    const record = kind === 'quests' ? (({located, ...q}) => q)(ui.draft) : ui.draft;
    const r = await api('/api/inspector/save', {kind, id, record});
    ui.draft = structuredClone(r.record);
    if (kind === 'maps') {
      const at = ui.content.maps.findIndex(m => m.id === id),
        entry = {id, name: r.record.name, exits: r.record.exits};
      if (at >= 0) ui.content.maps[at] = entry;
      else {
        ui.content.maps.push(entry);
        ui.content.maps.sort((a, b) => a.id - b.id);
      }
    } else {
      const list = ui.content[kind],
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
    if (!edited(kind, id)) ui.content.edited[kind].push(id);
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
    ui.content.edited[kind] = ui.content.edited[kind].filter(x => x !== id);
    toast(r.message);
    if (!r.record && kind === 'quests') {
      ui.content.quests = ui.content.quests.filter(x => x.id !== id);
      ui.selected = null;
      $('editor').replaceChildren(h('p', {class: 'muted'}, 'Quest deleted.'));
    }
    if (r.record) {
      ui.draft = structuredClone(r.record);
      if (kind === 'maps') openRecord(id);
      else {
        const list = ui.content[kind],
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

export {renderList, switchTab};

// Called from lower parts through calls (inspector/calls.mjs).
Object.assign(calls, {edited, renderList, revert, save, switchTab});
