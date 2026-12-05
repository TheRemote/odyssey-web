// The inspector: map editor window (inspector.mjs wires the page).
import {$, api, ed, h, q, toast} from '../inspector.mjs';
import {ZOOMS, inMap, key} from './map-state.mjs';
import {applyUndo, beginUndo} from './map-undo.mjs';
import {describe, eyedrop, fillTiles, paintTile} from './map-tiles.mjs';
import {draw, scrollToTile, setZoom, sizeSpace, tileFromEvent} from './map-drawing.mjs';
import {edited, renderList} from './shell.mjs';
import {goToTile, openRecord} from './records.mjs';
import {regionDown, regionMove} from './map-regions.mjs';
import {renderBar, renderSide} from './map-forms.mjs';
import {ui} from './state.mjs';

function openMapEditor(map, {isNew = false, stored = true, free, original = false} = {}) {
  const {chunks, ...meta} = structuredClone(map);
  ui.draft = meta;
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
    h('h2', {}, `${isNew ? 'New map' : ui.draft.name || '(unnamed)'} · #${id}`),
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
        ? h('button', {class: 'danger', onclick: () => deleteWorldMap(id, ui.draft.name)}, 'Delete map')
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
        `${ui.draft.width}×${ui.draft.height} tiles · applies to the live world when saved`,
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
    const z = ui.draft.zones[0];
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
    name: ui.draft.name,
    width: ui.draft.width,
    height: ui.draft.height,
    zones: ui.draft.zones,
    npcs: ui.draft.npcs,
    spawns: ui.draft.spawns,
    edges: ui.draft.edges,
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
      at = ui.content.maps.findIndex(m => m.id === id);
    if (at >= 0) ui.content.maps[at] = entry;
    else {
      ui.content.maps.push(entry);
      ui.content.maps.sort((a, b) => a.id - b.id);
    }
    if (!edited('maps', id)) ui.content.edited.maps.push(id);
    toast(r.message);
    renderList();
    const h2 = document.querySelector('#editor h2');
    if (h2) h2.textContent = `${ui.draft.name || '(unnamed)'} · #${id}`;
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
    ui.content.maps = ui.content.maps.filter(m => m.id !== id);
    (ui.content.deletedMaps ??= []).push({id, name: name ?? ''});
    if (!edited('maps', id)) ui.content.edited.maps.push(id);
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
    ui.content.edited.maps = ui.content.edited.maps.filter(x => x !== id);
    toast(r.message);
    if (ui.content.deletedMaps) ui.content.deletedMaps = ui.content.deletedMaps.filter(d => d.id !== id);
    if (r.record && !ui.content.maps.some(m => m.id === id)) {
      ui.content.maps.push({
        id,
        name: r.record.name,
        width: r.record.width,
        height: r.record.height,
        sources: [],
      });
      ui.content.maps.sort((a, b) => a.id - b.id);
    }
    if (r.record) openRecord(id);
    else {
      ui.content.maps = ui.content.maps.filter(m => m.id !== id);
      ui.selected = null;
      $('editor').replaceChildren(h('p', {class: 'muted'}, 'Map deleted; its number is blank again.'));
    }
    renderList();
  } catch (e) {
    toast(e.message, true);
  }
}

export {openMapEditor, revertWorldMap};
