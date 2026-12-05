import {calls} from './calls.mjs';
// The inspector: record editors (inspector.mjs wires the page).
import {$, api, ed, h, q, toast} from './base.mjs';
import {
  CLASSES,
  MOD_TYPES,
  MONSTER_FLAGS,
  NPC_FLAGS,
  OBJECT_DATA,
  OBJECT_FLAGS,
  OBJECT_TYPES,
  POTION,
  RING,
} from './vocabulary.mjs';
import {bits, inferred, kindKey, nameOf, num, objectOptions, pick, txt} from './helpers.mjs';
import {icon} from './artwork.mjs';
import {openMapEditor, revertWorldMap} from './map-editor.mjs';
import {scrollToTile} from './map-drawing.mjs';
import {ui} from './state.mjs';

async function openRecord(id) {
  ui.selected = id;
  calls.renderList();
  if (ui.tab === 'maps') {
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
  ui.draft = structuredClone(ui.content[ui.tab].find(r => r[kindKey(ui.tab)] === id));
  renderRecord();
}

// Delete an NPC: its record and its placements on every map (the server lists the maps).
async function deleteNpc(id) {
  const npc = ui.content.npcs.find(n => n.id === id);
  if (
    !confirm(
      `Delete NPC ${id} (${npc?.name || 'unnamed'})?\nIt is taken off every map that places it. This cannot be undone from the inspector.`,
    )
  )
    return;
  try {
    const r = await api('/api/inspector/delete', {kind: 'npcs', id});
    toast(r.message);
    ui.content = await api('/api/inspector/content' + q({}));
    ui.selected = null;
    ui.draft = null;
    calls.renderList();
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
      h('button', {class: 'primary', onclick: () => calls.save(kind, id)}, isNew ? 'Create' : 'Save'),
      calls.edited(kind, id)
        ? h(
            'button',
            {class: 'danger', onclick: () => calls.revert(kind, id)},
            kind === 'quests' ? 'Delete quest' : 'Revert to original',
          )
        : null,
      calls.edited(kind, id) ? h('span', {class: 'pill'}, 'edited') : null,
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
    id = ui.draft[kindKey(ui.tab)];
  const done = new Set();
  const mark = (...k) => k.forEach(x => done.add(x));
  const rest = () =>
    Object.entries(ui.draft)
      .filter(([k]) => !done.has(k))
      .map(([k, v]) => inferred([k], v));
  let body;
  if (ui.tab === 'objects') body = objectForm({isNew, mark});
  else if (ui.tab === 'monsters') body = monsterForm({mark});
  else if (ui.tab === 'npcs') body = npcRecordForm({mark});
  else if (ui.tab === 'magic') body = spellForm({id, mark});
  else if (ui.tab === 'prefix' || ui.tab === 'suffix') body = affixForm({mark});
  else if (ui.tab === 'quests') body = questForm({id, mark});
  else if (ui.tab === 'halls') body = hallForm({mark});
  const extras = rest().filter(Boolean);
  const usage =
    (ui.tab === 'objects' || ui.tab === 'monsters' || ui.tab === 'npcs') && !isNew
      ? h('div', {class: 'usage'}, h('h3', {}, 'Used in'), h('p', {class: 'muted'}, 'Looking…'))
      : null;
  ed.replaceChildren(
    ...[
      ...header(
        `${isNew ? 'New ' : ''}${nameOf(ui.tab, ui.draft) || '(unnamed)'} · #${id}`,
        ui.tab,
        id,
        isNew,
      ),
      ...body,
      usage,
      extras.length ? h('h3', {}, 'Other fields') : null,
      extras.length ? h('div', {class: 'form'}, extras) : null,
    ].filter(Boolean),
  );
  if (usage) showUsage(usage, ui.tab, id);
}

// Where this object/monster is used (server: game/editor/usage.mjs), with links.
async function goToTile(mapId, x, y) {
  calls.switchTab('maps');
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
  if (!box.isConnected || ui.selected !== id) return;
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
    calls.switchTab(t);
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
            calls.switchTab('scripts');
            calls.openScript(u.name);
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

// The object editor's fields (original frmObject).
function objectForm({isNew, mark}) {
  let body;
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
  const labels = OBJECT_DATA[ui.draft.type] ?? [];
  const dataField = i =>
    ui.draft.type === 5 && i === 0
      ? pick(
          ['data', 0],
          POTION.map((n, j) => [j, n]),
          {label: labels[0]},
        )
      : ui.draft.type === 8 && i === 0
        ? pick(
            ['data', 0],
            RING.map((n, j) => [j, n]),
            {label: labels[0]},
          )
        : ui.draft.type === 10 && i > 0
          ? pick(['data', i], objectOptions(), {label: labels[i]})
          : num(['data', i], {max: 255, label: labels[i] ?? `Data ${i + 1} (unused)`});
  const preview = h(
    'div',
    {class: 'swatch'},
    icon('object', ui.draft.sprite, 32),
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
        onchange: () => preview.replaceChildren(icon('object', ui.draft.sprite, 32)),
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
  return body;
}

// The monster editor's fields (original frmMonster).
function monsterForm({mark}) {
  let body;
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
  const preview = h('div', {class: 'swatch'}, icon('sprite', ui.draft.sprite, 32));
  body = [
    h(
      'div',
      {class: 'form'},
      txt(['name'], {label: 'Name', max: 30}),
      num(['sprite'], {
        label: 'Sprite',
        min: 0,
        max: 643,
        onchange: () => preview.replaceChildren(icon('sprite', ui.draft.sprite, 32)),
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
      ui.draft.loot.map((l, i) =>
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
  return body;
}

// The NPC editor's fields (original frmNPC).
function npcRecordForm({mark}) {
  let body;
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
      ui.draft.sayings.map((_, i) => txt(['sayings', i], {label: `Say text ${i + 1}`, wide: true})),
    ),
    h('h3', {}, 'Sale items'),
    h(
      'div',
      {class: 'rows'},
      ui.draft.offers.map((o, i) =>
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
  return body;
}

// The spell editor's fields (original frmMagic).
function spellForm({id, mark}) {
  let body;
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
            calls.switchTab('scripts');
            calls.openScript(`SPELL${id}`);
          },
        },
        `SPELL${id}`,
      ),
      '.',
    ),
  ];
  return body;
}

// The prefix / suffix editor's fields.
function affixForm({mark}) {
  let body;
  mark('Number', 'Name', 'ModificationType', 'ModificationValue');
  body = [
    h(
      'div',
      {class: 'form'},
      txt(['Name'], {label: 'Name', max: 30}),
      pick(
        ['ModificationType'],
        [...new Set([ui.draft.ModificationType, ...Object.keys(MOD_TYPES).map(Number)])].map(t => [
          t,
          MOD_TYPES[t] ?? `Type ${t}`,
        ]),
        {label: 'Modifies'},
      ),
      num(['ModificationValue'], {label: 'By', min: -2147483648}),
    ),
  ];
  return body;
}

// The quest editor's fields (a web-port addition).
function questForm({id, mark}) {
  let body;
  mark('id', 'name', 'description', 'minLevel', 'pk', 'located');
  const located = ui.content.quests.find(x => x.id === id)?.located ?? [];
  const pk = h('input', {
    type: 'checkbox',
    checked: ui.draft.pk,
    onchange: e => {
      ui.draft.pk = e.target.checked;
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
                    calls.switchTab('maps');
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
  return body;
}

// The guild hall editor's fields (original frmHall).
function hallForm({mark}) {
  let body;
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
  return body;
}

export {goToTile, openRecord, renderRecord};

// Called from lower parts through calls (inspector/calls.mjs).
Object.assign(calls, {goToTile, openRecord});
