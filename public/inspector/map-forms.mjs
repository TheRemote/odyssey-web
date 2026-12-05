import {calls} from './calls.mjs';
// The inspector: map region forms (inspector.mjs wires the page).
import {$, ed, h, toast} from './base.mjs';
import {MAP_FLAGS, MAP_FLAGS2} from './vocabulary.mjs';
import {MODES, ZOOMS, regionList, selectedRegion} from './map-state.mjs';
import {WEATHER_OVERRIDES, overrideOf} from '../fx.mjs';
import {beginUndo, markChunk, metaJSON, rememberChunk, snapshotMeta} from './map-undo.mjs';
import {draw, scrollToTile, setZoom, sizeSpace} from './map-drawing.mjs';
import {monsterOptions} from './helpers.mjs';
import {removeSelected, reorder, select} from './map-regions.mjs';
import {ui} from './state.mjs';

function zoneForm(z) {
  return [
    h('h3', {}, `Zone ${z.id}`),
    h(
      'p',
      {class: 'muted'},
      `Hooks: JOINZONE${z.id}, PARTZONE${z.id}, ZONESAY${z.id}. Where zones overlap, the topmost one (later in the list) that sets a property wins.`,
    ),
    calls.rectFields(z),
    calls.inheritable(z, 'name', 'Name', () =>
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
    calls.inheritable(z, 'music', 'Music', () =>
      calls.numField(z, 'music', 'Music (mus<N>.mid, 0 = none)', {max: 255}),
    ),
    calls.inheritable(z, 'flags', 'Flags', () => calls.bitBoxes(z, 'flags', MAP_FLAGS)),
    calls.inheritable(z, 'flags2', 'Weather', () =>
      h(
        'div',
        {},
        calls.bitBoxes(z, 'flags2', MAP_FLAGS2, 0b11),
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
              ? {map: ui.draft.id, x: Math.floor((z.x1 + z.x2) / 2), y: Math.floor((z.y1 + z.y2) / 2)}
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
            calls.numField(z.boot, 'map', 'Map', {min: 1, max: 3000}),
            calls.numField(z.boot, 'x', 'X'),
            calls.numField(z.boot, 'y', 'Y'),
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
    calls.rectFields(a),
    h('h3', {}, 'Flags'),
    calls.bitBoxes(a, 'flags', MAP_FLAGS, 8 | 16),
    calls.bitBoxes(a, 'flags2', MAP_FLAGS2, 4),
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
                ...(s.monster && !ui.content.monsters.some(m => m.id === s.monster)
                  ? [[s.monster, `${s.monster} · (missing)`]]
                  : []),
              ].map(([v, t]) => h('option', {value: v, selected: v === s.monster}, t)),
            ),
          ),
          calls.numField(s, 'rate', 'Rate (1 in N)', {max: 255}),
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
        ui.content.npcs.map(r => h('option', {value: r.id, selected: r.id === n.npc}, `${r.id} · ${r.name}`)),
      ),
    ),
    h(
      'div',
      {class: 'form'},
      calls.numField(n, 'x', 'X', {max: ui.draft.width - 1}),
      calls.numField(n, 'y', 'Y', {max: ui.draft.height - 1}),
      calls.numField(n, 'radius', 'Radius (tiles)', {max: 64}),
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
      calls.numField(e, 'x', 'X', {max: ui.draft.width - 1}),
      calls.numField(e, 'y', 'Y', {max: ui.draft.height - 1}),
      calls.numField(e, 'length', 'Length', {min: 1, max: 1200}),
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
          calls.numField(e.to, 'map', 'Map', {min: 1, max: 3000}),
          calls.numField(e.to, 'x', 'X'),
          calls.numField(e.to, 'y', 'Y'),
        )
      : null,
  ];
}

function regionTools() {
  const mode = ed.mode,
    list = regionList(mode),
    r = selectedRegion(),
    label = {zones: 'zone', spawns: 'spawn area', npcs: 'NPC placement', edges: 'edge'}[mode];
  const name = x =>
    mode === 'zones'
      ? `${x.id} · ${x.name ?? '(inherits name)'}`
      : mode === 'spawns'
        ? `${x.id} · ${x.x2 - x.x1 + 1}×${x.y2 - x.y1 + 1} at ${x.x1},${x.y1}${x.monsters.some(s => s.monster) ? '' : ' · no monsters'}`
        : mode === 'npcs'
          ? `${ui.content.npcs.find(n => n.id === x.npc)?.name ?? x.npc} at ${x.x},${x.y}`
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
        value: ui.draft[p] / 12,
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
          value: ui.draft.name,
          onchange: e => {
            snapshotMeta();
            ui.draft.name = e.target.value;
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
      `${ed.chunks.size} blocks · ${ui.draft.zones.length} zones · ${ui.draft.spawns.length} spawn areas · ${ui.draft.npcs.length} NPCs · ${ui.draft.edges.length} edges`,
    ),
  ];
}

function resize(p, blocks) {
  if (!Number.isInteger(blocks) || blocks < 1 || blocks > 100) return;
  const size = blocks * 12;
  if (size === ui.draft[p]) return;
  const shrinking = size < ui.draft[p];
  if (
    shrinking &&
    !confirm(`Shrink the map to ${blocks} blocks? Blocks and regions outside it are removed.`)
  ) {
    renderSide();
    return;
  }
  const entry = beginUndo();
  entry.meta = metaJSON();
  ui.draft[p] = size;
  for (const [k, c] of [...ed.chunks])
    if (c.x * 12 >= ui.draft.width || c.y * 12 >= ui.draft.height) {
      rememberChunk(entry, k);
      ed.chunks.delete(k);
      markChunk(k);
    }
  const W = ui.draft.width,
    H = ui.draft.height,
    fits = r => r.x1 < W && r.y1 < H;
  for (const list of [ui.draft.zones, ui.draft.spawns]) {
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i];
      if (!fits(r)) list.splice(i, 1);
      else {
        r.x2 = Math.min(r.x2, W - 1);
        r.y2 = Math.min(r.y2, H - 1);
      }
    }
  }
  ui.draft.npcs = ui.draft.npcs.filter(n => n.x < W && n.y < H);
  ui.draft.edges = ui.draft.edges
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
    ...(ed.mode === 'tiles' ? calls.tileTools() : ed.mode === 'map' ? mapTools() : regionTools())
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

export {renderBar, renderSide};

// Called from lower parts through calls (inspector/calls.mjs).
Object.assign(calls, {renderBar, renderSide});
