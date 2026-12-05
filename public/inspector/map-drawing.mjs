import {calls} from './calls.mjs';
// The inspector: map drawing (inspector.mjs wires the page).
import {LAYERS} from './vocabulary.mjs';
import {SLOT, key, regionList} from './map-state.mjs';
import {ed} from './base.mjs';
import {ui} from './state.mjs';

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
      sheet = l === 'ground' ? ui.sheets.tiles : ui.sheets.overlay;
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
          const o = ui.content.objects.find(o => o.id === d[0] + d[1] * 256);
          if (o?.sprite > 0) x.drawImage(ui.sheets.objects, 0, (o.sprite - 1) * 32, 32, 32, dx, dy, ts, ts);
        }
        if (t[6] === 18) {
          const n = d[0] + d[1] * 256;
          if (n > 0 && n * 32 <= ui.sheets.sprites.height)
            x.drawImage(
              ui.sheets.sprites,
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
          ui.sheets.atts,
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
          ui.sheets.atts,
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
    cx1 = Math.min(ui.draft.width / 12 - 1, Math.floor((ox + w) / (12 * ts))),
    cy1 = Math.min(ui.draft.height / 12 - 1, Math.floor((oy + hgt) / (12 * ts)));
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
  ui.draft.npcs.forEach((n, i) => {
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
      const name = ui.content.npcs.find(r => r.id === n.npc)?.name ?? `NPC ${n.npc}`;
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
    ui.draft.edges.forEach((e, i) => {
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
    sp.style.width = ui.draft.width * TS() + 'px';
    sp.style.height = ui.draft.height * TS() + 'px';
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
  calls.renderBar();
  draw();
}

export {TS, draw, scrollToTile, setZoom, sizeSpace, tileFromEvent};

// Called from lower parts through calls (inspector/calls.mjs).
Object.assign(calls, {draw, sizeSpace});
