import {calls} from './calls.mjs';
// The inspector: world options (inspector.mjs wires the page).
import {$, api, h, toast} from './base.mjs';
import {ui, worldView} from './state.mjs';

function renderWorldOptions() {
  const {fields, groups, defaults, editable} = worldView.data,
    draft = worldView.draft;
  const objectName = id =>
    id > 0 ? (ui.content.objects.find(o => o.id === id)?.name ?? 'no such object') : 'none';
  const mapName = id =>
    ui.content.maps.find(m => m.id === id)?.name || (id >= 1 && id <= 3000 ? 'blank map' : '');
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

export {renderWorldOptions};

// Called from lower parts through calls (inspector/calls.mjs).
Object.assign(calls, {renderWorldOptions});
