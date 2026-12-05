// The inspector: generic helpers (inspector.mjs wires the page).
import {h} from '../inspector.mjs';
import {ui} from './state.mjs';

const kindKey = k => (['magic', 'prefix', 'suffix'].includes(k) ? 'Number' : 'id');

const nameOf = (k, r) => (k === 'magic' || k === 'prefix' || k === 'suffix' ? r.Name : r.name);

const getPath = (o, p) => p.reduce((v, k) => v?.[k], o);

function setPath(o, p, v) {
  let t = o;
  for (const k of p.slice(0, -1)) t = t[k];
  t[p.at(-1)] = v;
}

function num(path, {min = 0, max = 2147483647, label, hint, onchange} = {}) {
  const v = getPath(ui.draft, path);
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
          setPath(ui.draft, path, n);
          onchange?.(n);
        }
      },
    }),
    hint ? h('small', {}, hint) : null,
  );
}

function txt(path, {label, max = 255, wide = false, area = false} = {}) {
  const v = getPath(ui.draft, path) ?? '';
  const input = area
    ? h('textarea', {rows: 3, maxlength: max, value: v})
    : h('input', {maxlength: max, value: v});
  input.addEventListener('input', e => setPath(ui.draft, path, e.target.value));
  return h('label', {class: `field${wide || area ? ' wide' : ''}`}, label ?? path.at(-1), input);
}

function bits(path, names, {label} = {}) {
  const v = getPath(ui.draft, path) ?? 0;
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
              const cur = getPath(ui.draft, path);
              setPath(ui.draft, path, e.target.checked ? cur | (1 << i) : cur & ~(1 << i));
            },
          }),
          n,
        ),
      ),
    ),
  );
}

function pick(path, options, {label, onchange} = {}) {
  const v = getPath(ui.draft, path);
  return h(
    'label',
    {class: 'field'},
    label ?? path.at(-1),
    h(
      'select',
      {
        onchange: e => {
          setPath(ui.draft, path, Number(e.target.value));
          onchange?.(Number(e.target.value));
        },
      },
      options.map(([value, text]) => h('option', {value, selected: value === v}, text)),
    ),
  );
}

const objectOptions = () => [[0, '(none)'], ...ui.content.objects.map(o => [o.id, `${o.id} · ${o.name}`])];

const monsterOptions = () => [[0, '(none)'], ...ui.content.monsters.map(m => [m.id, `${m.id} · ${m.name}`])];

// Anything a form doesn't label explicitly is still editable, inferred from its value.
function inferred(path, value) {
  if (typeof value === 'number') return num(path);
  if (typeof value === 'string') return txt(path, {wide: value.length > 40});
  if (typeof value === 'boolean')
    return h(
      'label',
      {class: 'field'},
      path.at(-1),
      h('input', {
        type: 'checkbox',
        checked: value,
        onchange: e => setPath(ui.draft, path, e.target.checked),
      }),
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

export {bits, inferred, kindKey, monsterOptions, nameOf, num, objectOptions, pick, txt};
