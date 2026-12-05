// The inspector: map tiles (inspector.mjs wires the page).
import {ATT_NAMES, MAP_FLAGS} from './vocabulary.mjs';
import {SLOT, blankPacked, inMap, key, packedAt} from './map-state.mjs';
import {TS, draw} from './map-drawing.mjs';
import {beginUndo, markChunk, rememberChunk} from './map-undo.mjs';
import {ed, toast} from '../inspector.mjs';
import {randomizeTiles} from '../randomize-tiles.mjs';
import {renderSide} from './map-forms.mjs';
import {ui} from './state.mjs';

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
  return ui.draft.zones.filter(z => x >= z.x1 && x <= z.x2 && y >= z.y1 && y <= z.y2);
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
  return ui.draft.spawns.find(a => x >= a.x1 && x <= a.x2 && y >= a.y1 && y <= a.y2) ?? null;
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
  const name = `MAP${ui.draft.id}_${x}_${y}`,
    script =
      t[6] === 11 || t[11] === 11
        ? `\nScript ${name}${ui.content.scripts.includes(name) ? '' : ' (no script exists)'}`
        : '';
  return `${where} · ground ${t[0]}/${t[1]} · background ${t[2]}/${t[3]} · foreground ${t[4]}/${t[5]}\n${ATT_NAMES[t[6]] ?? t[6]}${extra} · attribute 2: ${ATT_NAMES[t[11]] ?? t[11]} · data [${d.join(', ')}]\n${zone}${script}`;
}

export {describe, eyedrop, fillTiles, paintTile, randomizeBlock};
