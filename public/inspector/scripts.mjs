import {calls} from './calls.mjs';
// The inspector: scripts (original EDITSCRIPT) (inspector.mjs wires the page).
import {$, api, h, q, toast} from './base.mjs';
import {ui} from './state.mjs';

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

const canEditScripts = () => (ui.content.access ?? 0) >= (ui.content.scriptEditAccess ?? 2);

function confirmDiscard() {
  return !script.dirty || confirm(`Discard unsaved changes to ${script.name || 'the new script'}?`);
}

// find: {line, text} from the text search: the script opens with that text selected.
async function openScript(name, find = null) {
  if (!confirmDiscard()) return;
  ui.selected = name;
  calls.renderList();
  try {
    const r = await api('/api/inspector/script' + q({name}));
    renderScript({name: r.name, source: r.source, edited: r.edited, original: r.original});
    if (find) {
      const row = r.source.split(/\r?\n/)[find.line - 1] ?? '',
        at = row.toLowerCase().indexOf(find.text.toLowerCase());
      jumpTo(find.line, at + 1, at >= 0 ? find.text.length : 0);
    }
  } catch (e) {
    toast(e.message, true);
  }
}

function newScript() {
  if (!confirmDiscard()) return;
  ui.selected = null;
  calls.renderList();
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

function jumpTo(line, column, length = 0) {
  const area = $('script-source');
  if (!area) return;
  const rows = area.value.split('\n');
  let at = 0;
  for (let i = 0; i < Math.min(line - 1, rows.length); i++) at += rows[i].length + 1;
  at += Math.max(0, Math.min(column - 1, (rows[line - 1] ?? '').length));
  area.focus();
  area.setSelectionRange(at, at + length);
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
    ui.content.scripts.includes(name.toUpperCase()) &&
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
  const scripts = new Set(ui.content.scripts);
  if (r.exists) scripts.add(r.name);
  else scripts.delete(r.name);
  ui.content.scripts = [...scripts].sort();
  const edited = new Set(ui.content.edited.scripts ?? []);
  if (r.edited) edited.add(r.name);
  else edited.delete(r.name);
  ui.content.edited.scripts = [...edited];
  script.dirty = false;
  ui.selected = r.exists ? r.name : null;
  calls.renderList();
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

export {confirmDiscard, newScript, openScript, script};

// Called from lower parts through calls (inspector/calls.mjs).
Object.assign(calls, {openScript});
