// The inspector: world flags (inspector.mjs wires the page).
import {$, api, h, q, toast} from '../inspector.mjs';
import {openScript} from './scripts.mjs';
import {openWorldOptions} from './dashboard.mjs';
import {switchTab} from './shell.mjs';
import {ui} from './state.mjs';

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
  if (Number.isInteger(ui.selected) && !flagView.dirty && !$('editor').contains(document.activeElement))
    renderFlag(ui.selected);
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
  const f = ui.filter.trim().toLowerCase();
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
      'aria-selected': String(ui.selected === 'options'),
      onclick: () => {
        if (!leaveWorldEditor()) return;
        ui.selected = 'options';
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
          'aria-selected': String(ui.selected === r.i),
          onclick: () => {
            if (ui.selected !== r.i && !leaveWorldEditor()) return;
            ui.selected = r.i;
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

export {flagView, leaveWorldEditor, loadFlags, renderFlagList, reportView, worldView};
