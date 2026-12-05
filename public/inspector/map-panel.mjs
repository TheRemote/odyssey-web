// The inspector: map side panel (inspector.mjs wires the page).
import {ATT_NAMES} from './vocabulary.mjs';
import {LAYERS} from './map-state.mjs';
import {LIGHT_COLOURS} from '../fx.mjs';
import {draw} from './map-drawing.mjs';
import {ed, h, sheets} from '../inspector.mjs';
import {icon} from './artwork.mjs';
import {objectOptions} from './helpers.mjs';
import {randomizeBlock} from './map-tiles.mjs';
import {renderSide} from './map-forms.mjs';
import {snapshotMeta} from './map-undo.mjs';
import {ui} from './state.mjs';

function attFields() {
  const d = ed.attData,
    set = (i, v, max = 255) => {
      ed.attData[i] = Math.max(0, Math.min(max, v | 0));
      renderSide();
    };
  const field = (label, value, max, onchange) =>
    h(
      'label',
      {class: 'field'},
      label,
      h('input', {type: 'number', min: 0, max, value, onchange: e => onchange(Number(e.target.value))}),
    );
  const bit = (label, i, b) =>
    h(
      'label',
      {},
      h('input', {
        type: 'checkbox',
        checked: !!(d[i] & (1 << b)),
        onchange: e => {
          d[i] = e.target.checked ? d[i] | (1 << b) : d[i] & ~(1 << b);
        },
      }),
      label,
    );
  switch (ed.att) {
    // Warps and touch plates point at world positions (any map size).
    case 2:
      return [
        field('Map', d[0] * 256 + d[1], 3000, v => {
          d[0] = (v >> 8) & 255;
          d[1] = v & 255;
          renderSide();
        }),
        field('X', d[2], 65535, v => set(2, v, 65535)),
        field('Y', d[3], 65535, v => set(3, v, 65535)),
      ];
    case 3:
      return [
        field('Key object', d[0] + d[1] * 256, 65535, v => {
          d[0] = v & 255;
          d[1] = (v >> 8) & 255;
          renderSide();
        }),
      ];
    // Quest: where a quest takes place; the players' waypoint GPS leads here.
    case 23: {
      const n = d[0] + d[1] * 256,
        list = ui.content.quests ?? [];
      return [
        h(
          'label',
          {class: 'field wide'},
          'Quest',
          h(
            'select',
            {
              onchange: e => {
                const v = Number(e.target.value);
                d[0] = v & 255;
                d[1] = (v >> 8) & 255;
                d[2] = 0;
                d[3] = 0;
                renderSide();
              },
            },
            [[0, '(choose a quest)'], ...list.map(x => [x.id, `${x.id} · ${x.name}`])].map(([v, t]) =>
              h('option', {value: v, selected: v === n}, t),
            ),
          ),
        ),
        h(
          'p',
          {class: 'muted'},
          list.length
            ? 'Players who set this quest as their waypoint are guided here.'
            : 'Make a quest in the Quests tab first.',
        ),
      ];
    }
    // Display object: the object's picture, never a real object (nothing to pick up).
    case 21: {
      const n = d[0] + d[1] * 256,
        o = ui.content.objects.find(o => o.id === n);
      return [
        h(
          'label',
          {class: 'field wide'},
          'Object (shown only)',
          h(
            'select',
            {
              onchange: e => {
                const v = Number(e.target.value);
                d[0] = v & 255;
                d[1] = (v >> 8) & 255;
                renderSide();
              },
            },
            objectOptions().map(([v, t]) => h('option', {value: v, selected: v === n}, t)),
          ),
        ),
        h(
          'div',
          {class: 'swatch'},
          icon('object', o?.sprite ?? 0, 32),
          h('span', {}, o ? `${o.name} — drawn on the tile, nothing spawns` : 'Choose an object'),
        ),
      ];
    }
    // Display sprite: a character/monster picture with a facing and pose, no actor.
    case 18: {
      const n = d[0] + d[1] * 256,
        preview = h('canvas', {width: 32, height: 32});
      preview.style.cssText =
        'width:64px;height:64px;image-rendering:pixelated;background:#000;border:1px solid var(--line)';
      const pc = preview.getContext('2d');
      if (n > 0 && n * 32 <= sheets.sprites.height)
        pc.drawImage(
          sheets.sprites,
          ((d[2] & 3) * 3 + Math.min(2, d[3] & 3)) * 32,
          (n - 1) * 32,
          32,
          32,
          0,
          0,
          32,
          32,
        );
      // Pose is byte 3's low bits; +128 draws the sprite on its tile, not 16 px up (figures
      // painted to fill a tile, such as sprites 645-653, the NPCs that were map tiles).
      const choose = (label, i, options, get = v => v, put = v => v) =>
        h(
          'label',
          {class: 'field'},
          label,
          h(
            'select',
            {
              onchange: e => {
                d[i] = put(Number(e.target.value));
                renderSide();
              },
            },
            options.map(([v, t]) => h('option', {value: v, selected: v === get(d[i])}, t)),
          ),
        );
      const rows = Math.floor(sheets.sprites.height / 32);
      return [
        field(`Sprite (1–${rows})`, n, rows, v => {
          d[0] = v & 255;
          d[1] = (v >> 8) & 255;
          renderSide();
        }),
        choose('Facing', 2, [
          [0, 'Up'],
          [1, 'Down'],
          [2, 'Left'],
          [3, 'Right'],
        ]),
        choose(
          'Pose',
          3,
          [
            [0, 'Standing'],
            [1, 'Walking'],
            [2, 'Attacking'],
          ],
          v => v & 3,
          v => (d[3] & 128) | v,
        ),
        h(
          'label',
          {class: 'check'},
          h('input', {
            type: 'checkbox',
            checked: !!(d[3] & 128),
            onchange: e => {
              d[3] = (d[3] & 3) | (e.target.checked ? 128 : 0);
              renderSide();
            },
          }),
          'Stands on its tile (no 16 px lift)',
        ),
        h(
          'div',
          {class: 'swatch'},
          preview,
          h('span', {}, 'Drawn on the tile like a monster or player; nothing spawns.'),
        ),
      ];
    }
    case 7:
      return [
        field('Object', d[0] + d[1] * 256, 65535, v => {
          d[0] = v & 255;
          d[1] = (v >> 8) & 255;
          renderSide();
        }),
        field('Value', d[2] * 256 + d[3], 65535, v => {
          d[2] = (v >> 8) & 255;
          d[3] = v & 255;
          renderSide();
        }),
      ];
    case 8:
      return [
        field('Opens X', d[0], 65535, v => set(0, v, 65535)),
        field('Opens Y', d[1], 65535, v => set(1, v, 65535)),
        field('Hall (0 = anyone)', d[2], 255, v => set(2, v)),
      ];
    case 9:
      return [field('Damage', d[0], 255, v => set(0, v))];
    case 17:
      return [
        h(
          'div',
          {class: 'checks'},
          [0, 1, 2, 3, 4, 5, 6, 7].map(b => bit(`Direction bit ${b}`, 0, b)),
          bit('Keep', 1, 0),
          bit('No monster', 2, 0),
        ),
      ];
    // Glow colour (AttData 4, a web-port addition: the coloured glow over the light; 0 = by the graphic).
    case 19:
      return [
        field('Radius', d[0], 255, v => set(0, v)),
        field('Intensity', d[1], 255, v => set(1, v)),
        h('div', {class: 'checks'}, bit('Blocks movement', 2, 0)),
        h(
          'label',
          {class: 'field'},
          'Glow colour',
          h(
            'select',
            {onchange: e => set(3, Number(e.target.value))},
            LIGHT_COLOURS.map((t, i) => h('option', {value: i, selected: (d[3] ?? 0) === i}, t)),
          ),
        ),
      ];
    case 20:
      return [
        h(
          'div',
          {class: 'checks'},
          [0, 1, 2, 3].map(b => bit(`Direction ${b}`, 0, b)),
          bit('Wall', 3, 0),
          bit('Outdoor', 3, 1),
          bit('Indoor', 3, 2),
        ),
        field('X', d[1], 255, v => set(1, v)),
        field('Y', d[2], 255, v => set(2, v)),
      ];
    default:
      return ed.att === 0
        ? []
        : [
            h(
              'div',
              {class: 'checks'},
              [0, 1, 2, 3].map(i => field(`Data ${i + 1}`, d[i], 255, v => set(i, v))),
            ),
          ];
  }
}

function tileTools() {
  const layerButtons = h(
    'div',
    {class: 'layers'},
    LAYERS.map(([k, l]) =>
      h(
        'button',
        {
          'aria-pressed': String(ed.layer === k),
          onclick: () => {
            ed.layer = k;
            ed.style++;
            renderSide();
            draw();
          },
        },
        l,
      ),
    ),
  );
  const visible = h(
    'div',
    {class: 'checks'},
    LAYERS.map(([k, l]) =>
      h(
        'label',
        {},
        h('input', {
          type: 'checkbox',
          checked: ed.show[k],
          onchange: e => {
            ed.show[k] = e.target.checked;
            ed.style++;
            draw();
          },
        }),
        l,
      ),
    ),
  );
  let palette;
  if (ed.layer === 'att' || ed.layer === 'att2') {
    palette = [
      h(
        'div',
        {class: 'atts'},
        Object.entries(ATT_NAMES).map(([n, l]) =>
          h(
            'button',
            {
              'aria-pressed': String(ed.att === Number(n)),
              onclick: () => {
                ed.att = Number(n);
                if (ed.layer === 'att') ed.attData = [0, 0, 0, 0];
                renderSide();
              },
            },
            Number(n) ? icon('att', Number(n), 20) : null,
            `${n} · ${l}`,
          ),
        ),
      ),
      ed.layer === 'att'
        ? h('div', {class: 'form'}, attFields())
        : h(
            'p',
            {class: 'muted'},
            'Attribute 2 has no data of its own; walls, doors and scripts still apply.',
          ),
    ];
  } else {
    const sel = h('div');
    sel.style.cssText = `position:absolute;width:32px;height:32px;outline:2px solid #ff0;pointer-events:none;left:${((ed.tile - 1) % 7) * 32}px;top:${Math.floor((ed.tile - 1) / 7) * 32}px`;
    sel.hidden = !ed.tile;
    const sheet = h('img', {src: '/assets/tiles_rsc.png', width: 224, alt: 'Tile palette'});
    sheet.style.cssText = 'display:block;image-rendering:pixelated;cursor:pointer';
    sheet.addEventListener('click', e => {
      const r = sheet.getBoundingClientRect();
      ed.tile = Math.floor((e.clientY - r.top) / 32) * 7 + Math.floor((e.clientX - r.left) / 32) + 1;
      renderSide();
    });
    const wrap = h('div', {class: 'palette-wrap'}, h('div', {class: 'palette-inner'}, sheet, sel));
    palette = [
      h(
        'div',
        {class: 'bar'},
        h(
          'div',
          {class: 'swatch'},
          icon('tile', ed.tile, 32),
          h('span', {}, ed.tile ? `Tile ${ed.tile}` : 'Eraser'),
        ),
        h(
          'button',
          {
            onclick: () => {
              ed.tile = 0;
              renderSide();
            },
          },
          'Eraser',
        ),
        h(
          'label',
          {},
          'Tile # ',
          h('input', {
            type: 'number',
            min: 0,
            max: ui.content.tileCount,
            value: ed.tile,
            onchange: e => {
              ed.tile = Number(e.target.value) | 0;
              renderSide();
            },
          }),
        ),
      ),
      wrap,
    ];
    requestAnimationFrame(() => {
      if (ed.tile) wrap.scrollTop = Math.max(0, Math.floor((ed.tile - 1) / 7) * 32 - 150);
    });
  }
  const target = ed.block ? `block ${ed.block[0]},${ed.block[1]}` : 'the block in the middle of the view';
  return [
    h('h3', {}, 'Randomize'),
    h(
      'div',
      {class: 'bar'},
      h('button', {onclick: () => randomizeBlock('trees')}, 'Trees'),
      h('button', {onclick: () => randomizeBlock('grass')}, 'Grass'),
    ),
    h(
      'p',
      {class: 'muted'},
      `Re-rolls the trees or grass of ${target} (the last block you clicked), like the original editor's buttons.`,
    ),
    h('h3', {}, 'Paint layer'),
    layerButtons,
    h('h3', {}, 'Show'),
    visible,
    h('h3', {}, ed.layer.startsWith('att') ? 'Attribute' : 'Tile'),
    ...palette,
    h(
      'p',
      {class: 'muted'},
      'Left-drag paints (painting an empty block adds it) · Ctrl-drag erases this layer · Shift-click fills within the block · Right-click picks',
    ),
  ];
}

// A zone property that can inherit from the zones below it (null).
function inheritable(z, prop, label, input) {
  const inherit = z[prop] === null;
  return h(
    'div',
    {class: 'field wide'},
    h(
      'label',
      {},
      h('input', {
        type: 'checkbox',
        checked: inherit,
        onchange: e => {
          snapshotMeta();
          z[prop] = e.target.checked ? null : prop === 'name' ? '' : 0;
          renderSide();
          draw();
        },
      }),
      `${label}: inherit from the zones below`,
    ),
    inherit ? null : input(),
  );
}

function numField(obj, prop, label, {min = 0, max = 65535, after} = {}) {
  return h(
    'label',
    {class: 'field'},
    label,
    h('input', {
      type: 'number',
      min,
      max,
      value: obj[prop] ?? 0,
      onchange: e => {
        const n = Number(e.target.value);
        if (Number.isInteger(n) && n >= min && n <= max) {
          snapshotMeta();
          obj[prop] = n;
          after?.();
          draw();
        } else e.target.value = obj[prop];
      },
    }),
  );
}

function rectFields(r) {
  return h(
    'div',
    {class: 'form'},
    ['x1', 'y1', 'x2', 'y2'].map(p =>
      numField(r, p, p.toUpperCase(), {
        max: (p[0] === 'x' ? ui.draft.width : ui.draft.height) - 1,
        after: () => {
          if (r.x1 > r.x2) [r.x1, r.x2] = [r.x2, r.x1];
          if (r.y1 > r.y2) [r.y1, r.y2] = [r.y2, r.y1];
        },
      }),
    ),
  );
}

function bitBoxes(obj, prop, names, allowed = 0xff) {
  return h(
    'div',
    {class: 'checks'},
    names.map((n, i) =>
      allowed & (1 << i)
        ? h(
            'label',
            {},
            h('input', {
              type: 'checkbox',
              checked: !!((obj[prop] ?? 0) & (1 << i)),
              onchange: e => {
                snapshotMeta();
                obj[prop] = e.target.checked ? (obj[prop] ?? 0) | (1 << i) : (obj[prop] ?? 0) & ~(1 << i);
              },
            }),
            n,
          )
        : null,
    ),
  );
}

export {bitBoxes, inheritable, numField, rectFields, tileTools};
