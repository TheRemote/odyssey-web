// The browser client's mouse (split from public/app.mjs; app.mjs wires the page).
import {$, inv, invTip, monTip, sidePanel} from '../app.mjs';
import {api} from './utils.mjs';
import {chat} from './chat-log.mjs';
import {h} from '../windows.mjs';
import {inventoryUse} from './commands.mjs';
import {mapAnimationFrame} from '../map-animation.mjs';
import {nameColor} from './viewport.mjs';
import {refresh} from './window-render.mjs';
import {
  slotAt,
  equipmentRow,
  durabilityPercent,
  drawObject,
  itemAtSlot,
  describeItem,
  compareItem,
  RARITY,
  rarity,
} from '../hud.mjs';
import {ui} from './state.mjs';

function invSlot(e) {
  const r = inv.getBoundingClientRect();
  return Math.min(20, slotAt(((e.clientX - r.left) / r.width) * 181, ((e.clientY - r.top) / r.height) * 145));
}

// Hovering a slot shows the item's full description; dragging a bag item onto another bag slot
// swaps them (a web-port convenience; equipment slots 21-25 are not dragged).
ui.invDrag = null;

// Hovering a monster: its name in a colour for how dangerous it is for you, and its health.
const DANGER = [
  ['Trivial', '#9a9a9a'],
  ['Easy', '#6cdc6c'],
  ['Fair', '#ffe066'],
  ['Hard', '#ff9a3c'],
  ['Deadly ☠', '#ff4a4a'],
];

// The player card (server /api/player-card: what the inspect window shows, without CLICKPLAYER),
// fetched once per player every 10 s while hovered; click still opens the inspect window.
const playerCards = new Map();

ui.hoveredPlayer = null;

function showPlayerCard(p, e) {
  ui.hoveredPlayer = p.id;
  const cached = playerCards.get(p.id),
    now = performance.now();
  if (!cached || now - cached.at > 10000) {
    playerCards.set(p.id, {at: now, data: cached?.data ?? null});
    api(`/api/player-card?id=${p.id}`)
      .then(d => {
        playerCards.set(p.id, {at: performance.now(), data: d});
        if (ui.hoveredPlayer === p.id && !monTip.hidden) renderPlayerCard(p, d);
      })
      .catch(() => {});
  }
  renderPlayerCard(p, playerCards.get(p.id)?.data);
  monTip.hidden = false;
  const t = monTip.getBoundingClientRect();
  monTip.style.left = `${Math.min(e.clientX + 16, innerWidth - t.width - 8)}px`;
  monTip.style.top = `${Math.min(e.clientY + 16, innerHeight - t.height - 8)}px`;
}

function renderPlayerCard(p, d) {
  const color = nameColor(p, mapAnimationFrame(performance.now())),
    parts = [h('b', {style: `color:${color}`}, p.name)];
  if (d) {
    const facts = [
      d.level ? `Level ${d.level} ${d.className}`.trim() : d.className,
      d.guild ? `${d.guild}${d.rank ? ` (${d.rank})` : ''}` : null,
    ].filter(Boolean);
    if (facts.length) parts.push(h('div', {class: 'danger'}, facts.join(' · ')));
  }
  if (p.maxHp > 0 && Number.isFinite(p.hp)) {
    const bar = h('i');
    bar.style.width = `${Math.round(Math.max(0, Math.min(1, p.hp / p.maxHp)) * 100)}%`;
    parts.push(h('div', {class: 'mon-hp'}, bar), h('small', {}, `${Math.max(0, p.hp)} / ${p.maxHp} HP`));
  }
  if (p.dead || d?.dead) parts.push(h('div', {class: 'fine'}, 'Fallen'));
  if (d?.equipment?.length) {
    parts.push(
      h(
        'div',
        {class: 'card-gear'},
        ...d.equipment.map(it => {
          const o = ui.catalog.get(it.objectId),
            cv = h('canvas', {width: 32, height: 32, class: 'card-icon', title: it.name || o?.name || ''});
          if (o && ui.sheets) {
            const c = cv.getContext('2d');
            c.imageSmoothingEnabled = false;
            c.drawImage(ui.sheets.objects, 0, (o.sprite - 1) * 32, 32, 32, 0, 0, 32, 32);
          }
          return h('span', {class: 'card-item'}, cv, h('small', {}, it.name || o?.name || '?'));
        }),
      ),
    );
  } else if (d) parts.push(h('div', {class: 'fine'}, 'Wears nothing'));
  if (d?.description) parts.push(h('div', {class: 'card-desc'}, `“${d.description}”`));
  parts.push(h('small', {class: 'fine'}, d?.party ? 'In your party · click to inspect' : 'Click to inspect'));
  monTip.replaceChildren(...parts);
}

// The equipped items in the character card: their pictures and how worn they are, always in
// view. Click: details in the item box (Items); double-click: take it off.
const EQUIP_NAMES = ['Weapon', 'Shield', 'Armour', 'Helmet', 'Ring'];

// Worn gear: a warning in chat when an equipped item drops below 20%, and again below 5%
// (once each, until it is repaired above them).
const wearWarned = new Map();

function wearWarning(item, object, pct) {
  if (!item || pct === null) return;
  const key = `${item.slot}:${item.objectId}`,
    was = wearWarned.get(key) ?? 100;
  if (pct >= 20) {
    wearWarned.delete(key);
    return;
  }
  const level = pct < 5 ? 5 : 20;
  if (was <= level) return;
  wearWarned.set(key, level);
  chat(
    level === 5
      ? `Your ${item.displayName || object.name} is about to break (${pct}%)! Repair it now.`
      : `Your ${item.displayName || object.name} is badly worn (${pct}%). Repair it soon at a repairer (R on the map).`,
    12,
  );
}

function renderEquipment() {
  if (!ui.sheets) return;
  const row = equipmentRow(ui.current?.inventory?.items ?? [], ui.catalog),
    strip = $('equip-strip');
  const key = JSON.stringify(row.map(i => i && [i.objectId, i.durability, i.displayName])) + ui.selectedSlot;
  if (strip.dataset.key === key) return;
  strip.dataset.key = key;
  strip.replaceChildren(
    ...row.map((item, i) => {
      const object = item && ui.catalog.get(item.objectId),
        cv = h('canvas', {width: 32, height: 32, class: 'equip-icon'}),
        pct = item ? durabilityPercent(item, object) : null;
      wearWarning(item, object, pct);
      if (object) {
        const x = cv.getContext('2d');
        x.imageSmoothingEnabled = false;
        drawObject(x, ui.sheets.objects, object.sprite, 0, 0);
      }
      const slot = h(
        'div',
        {
          class: `equip-slot${item ? '' : ' empty'}${ui.selectedSlot === 21 + i ? ' selected' : ''}${pct !== null && pct < 20 ? ' worn' : ''}`,
          title: item ? '' : `${EQUIP_NAMES[i]}: nothing worn`,
          onclick: () => {
            if (!item) return;
            ui.selectedSlot = 21 + i;
            if (sidePanel !== 'inventory') document.querySelector('[data-menu="inventory"]').click();
            else refresh();
          },
          ondblclick: () => {
            if (item && !(ui.current.state.hp <= 0)) inventoryUse(21 + i);
          },
          onmousemove: e => {
            if (item) showItemTip(item, e);
          },
          onmouseleave: () => {
            invTip.hidden = true;
          },
        },
        item ? cv : h('span', {class: 'equip-label'}, EQUIP_NAMES[i]),
        h(
          'div',
          {class: 'equip-bar'},
          pct == null
            ? null
            : h('i', {style: `width:${pct}%;background:${pct >= 65 ? '#4c4' : pct >= 20 ? '#dc4' : '#e44'}`}),
        ),
      );
      return slot;
    }),
  );
}

function showInvTip(e) {
  if (!ui.current || ui.invDrag?.moved) {
    invTip.hidden = true;
    return;
  }
  // The selected item's details are already in the box below: no tooltip repeating them.
  const slot = invSlot(e),
    item = slot !== ui.selectedSlot ? itemAtSlot(slot, ui.current.inventory, ui.catalog) : null;
  if (!item) {
    invTip.hidden = true;
    return;
  }
  showItemTip(item, e);
}

// Where an object comes from (the server's index), fetched once per object for the tooltips.
const sourceCache = new Map();

function sourcesOf(id, then) {
  const hit = sourceCache.get(id);
  if (hit && hit !== 'loading') return hit;
  if (!hit) {
    sourceCache.set(id, 'loading');
    api(`/api/item-sources?id=${id}`)
      .then(r => {
        sourceCache.set(id, r);
        then?.();
      })
      .catch(() => sourceCache.delete(id));
  }
  return null;
}

let tipItem = null;

function showItemTip(item, e) {
  tipItem = item;
  const object = ui.catalog.get(item.objectId),
    [title, ...lines] = describeItem(item, object, ui.characterConfig?.classes).split('\n'),
    cmp = compareItem(item, object, ui.current.inventory, ui.catalog);
  const src = sourcesOf(item.objectId, () => {
    if (tipItem === item && !invTip.hidden) showItemTip(item, e);
  });
  invTip.replaceChildren(
    h('b', {style: `color:${RARITY[rarity(item, object)]}`}, title),
    h('div', {}, lines.join('\n')),
    ...(cmp
      ? [
          h(
            'div',
            {class: 'compare'},
            cmp.worn ? `Compared with your ${cmp.worn}:` : 'You wear nothing there:',
            ...(cmp.changes.length
              ? cmp.changes.map(([k, v]) =>
                  h('div', {class: v > 0 ? 'better' : 'worse'}, `${v > 0 ? '+' : ''}${v} ${k}`),
                )
              : [h('div', {}, 'No difference')]),
          ),
        ]
      : []),
    ...(src?.sources?.length
      ? [
          h(
            'div',
            {class: 'sources'},
            h('span', {}, 'Where to find:'),
            ...src.sources.map(x => h('div', {}, `· ${x.text}`)),
            src.more ? h('div', {}, `· and ${src.more} more`) : null,
          ),
        ]
      : []),
  );
  invTip.hidden = false;
  const r = invTip.getBoundingClientRect(),
    x = Math.min(e.clientX + 16, innerWidth - r.width - 8),
    y = Math.min(e.clientY + 16, innerHeight - r.height - 8);
  invTip.style.left = `${Math.max(8, x)}px`;
  invTip.style.top = `${Math.max(8, y)}px`;
}

// Touch: hold a direction to keep walking (the Run toggle runs), hold ⚔ to keep attacking.
ui.touchDir = null;
ui.touchRun = false;

export {DANGER, invSlot, renderEquipment, showInvTip, showItemTip, showPlayerCard, sourcesOf};
