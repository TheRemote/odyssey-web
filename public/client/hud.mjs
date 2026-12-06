import {calls} from './calls.mjs';
// The browser client's rendering: HUD + windows (split from public/app.mjs; app.mjs wires the page).
import {$} from './dom.mjs';
import {MONEY, h} from '../windows.mjs';
import {
  RARITY,
  compareItem,
  describeItem,
  drawInventory,
  drawObject,
  drawStats,
  itemAtSlot,
  nextLevelXp,
  rarity,
} from '../hud.mjs';
import {barAnim, canvas, curCtx, invCtx, invTip, statsCtx} from './page.mjs';
import {keyName, prefs, savePrefs} from './settings.mjs';
import {prepare} from './scaling.mjs';
import {ui} from './state.mjs';

function selectedItem() {
  return ui.current ? itemAtSlot(ui.selectedSlot, ui.current.inventory, ui.catalog) : null;
}

// The stat bars ease toward their values (a pale trail shows what was lost) and the health bar
// pulses red below 25%: redrawn each frame while anything moves.
let barShown = null,
  barPulse = 0;

function statTargets() {
  const s = ui.current.state,
    c = ui.current.character,
    lv = ui.current.inventory?.level ?? 1,
    f = (v, m) => (m > 0 ? Math.max(0, Math.min(1, (v ?? 0) / m)) : 0);
  return {
    hp: f(s.hp, s.maxHp),
    energy: f(s.energy, s.maxEnergy),
    mana: f(s.mana, s.maxMana),
    xp: c ? f(c.experience, nextLevelXp(lv)) : 0,
  };
}

function animateStats(now) {
  if (!ui.current || !ui.sheets) return;
  const r = barAnim.step(statTargets(), now);
  barShown = r.bars;
  const low =
    ui.current.state.maxHp > 0 &&
    ui.current.state.hp > 0 &&
    ui.current.state.hp / ui.current.state.maxHp < 0.25;
  barPulse = low ? 0.5 + 0.5 * Math.sin(now / 180) : 0;
  if (r.moving || low || animateStats.was) {
    prepare(statsCtx, 175, 45);
    drawStats(
      statsCtx,
      ui.sheets.stats,
      ui.current.state,
      ui.current.character,
      ui.current.inventory?.level,
      175,
      barShown,
      barPulse,
    );
  }
  animateStats.was = r.moving || low;
}

function renderHud() {
  if (!ui.current || !ui.sheets) return;
  prepare(statsCtx, 175, 45);
  drawStats(
    statsCtx,
    ui.sheets.stats,
    ui.current.state,
    ui.current.character,
    ui.current.inventory?.level,
    175,
    barShown,
    barPulse,
  );
  prepare(invCtx, 181, 145);
  drawInventory(
    invCtx,
    {background: ui.sheets.inventory, objects: ui.sheets.objects},
    ui.current.inventory,
    ui.catalog,
    ui.selectedSlot || null,
  );
  renderDetails();
}

// The box under the side panel: the details of what is selected in the open tab (an item with
// its picture, a spell, skill or quest), or a reminder of what the tab does. Nothing from
// another tab, and the name only once.
ui.panelDetail = null;

function renderDetails() {
  const item = ui.sidePanel === 'inventory' ? selectedItem() : null,
    object = item && ui.catalog.get(item.objectId);
  prepare(curCtx, 32, 32);
  if (object) drawObject(curCtx, ui.sheets.objects, object.sprite, 0, 0);
  let title = '',
    body = '',
    cmp = null;
  if (item) {
    title = item.displayName || object?.name || '';
    body = describeItem(item, object, ui.characterConfig?.classes).split('\n').slice(1).join('\n');
    cmp = compareItem(item, object, ui.current.inventory, ui.catalog);
    if (!cmp?.changes.length) cmp = null;
  } else if (ui.sidePanel !== 'inventory' && ui.panelDetail) {
    ({title, body} = ui.panelDetail);
  } else body = helpText();
  const box = document.querySelector('.item-box');
  box.classList.toggle('bare', !object);
  box.classList.toggle('titled', !!title);
  if ($('cur-object-name').textContent !== title) $('cur-object-name').textContent = title;
  $('cur-object-name').style.color = item ? RARITY[rarity(item, object)] : '';
  // The text, then the comparison with what is worn: each change on its own line, green where it
  // is higher and red where it is lower.
  const info = $('object-info'),
    shownKey = JSON.stringify([body, cmp]);
  if (info.dataset.key !== shownKey) {
    info.dataset.key = shownKey;
    // Something else is shown: from its top (its name), not where the last one was scrolled to.
    document.querySelector('.item-box').scrollTop = 0;
    info.replaceChildren(
      body,
      ...(cmp
        ? [
            h(
              'div',
              {class: 'compare'},
              cmp.worn ? `Compared with your ${cmp.worn}:` : 'You wear nothing there:',
              ...cmp.changes.map(([k, v]) =>
                h('div', {class: v > 0 ? 'better' : 'worse'}, `${v > 0 ? '+' : ''}${v} ${k}`),
              ),
            ),
          ]
        : []),
    );
  }
  info.classList.toggle('hint', !title);
  // A quest's reward objects, with their pictures.
  const icons = ui.sidePanel !== 'inventory' && ui.panelDetail?.icons?.length ? ui.panelDetail.icons : [],
    strip = $('detail-icons'),
    key = icons.map(o => o.id).join();
  if (strip.dataset.key !== key) {
    strip.dataset.key = key;
    strip.replaceChildren(
      ...icons.map(o => {
        const def = ui.catalog.get(o.id),
          c = h('canvas', {width: 32, height: 32, class: 'detail-icon'});
        if (def && ui.sheets) {
          const x = c.getContext('2d');
          x.imageSmoothingEnabled = false;
          drawObject(x, ui.sheets.objects, def.sprite, 0, 0);
        }
        // Hover: the inventory's item tooltip, for the reward as found (new, at full wear).
        const d = def?.data ?? [],
          full = [1, 2, 3, 4].includes(def?.type)
            ? (d[0] ?? 0) * 10
            : def?.type === 8
              ? (d[1] ?? 0) * 10
              : null;
        const sample = {
          objectId: o.id,
          value: [6, 11].includes(def?.type) ? o.max : (full ?? 0),
          durability: full,
          equipped: false,
        };
        return h(
          'span',
          {
            class: 'detail-item',
            onmousemove: e => {
              if (def) calls.showItemTip(sample, e);
            },
            onmouseleave: () => {
              invTip.hidden = true;
            },
          },
          c,
          o.max > 1 ? h('small', {}, o.min === o.max ? String(o.min) : `${o.min}+`) : null,
        );
      }),
    );
  }
  strip.hidden = !icons.length;
}

// The original's item box is empty with nothing selected; one dim line says what it is for (the
// controls are behind the ? button in the top bar).
function helpText() {
  const what =
    {magic: 'a spell', skills: 'a skill', quests: 'a quest', party: 'a player'}[ui.sidePanel] ?? 'an item';
  return `Select ${what} to see it here.`;
}

// The box's help with nothing selected: the controls, as two short tables (keys as bound).
function helpPanel() {
  const k = a => keyName(prefs.keys[a]),
    row = (keys, what) => [
      h(
        'dt',
        {},
        ...keys
          .map((x, i) => [i ? ' ' : null, h('kbd', {}, x)])
          .flat()
          .filter(Boolean),
      ),
      h('dd', {}, what),
    ];
  return h(
    'div',
    {class: 'help-panel'},
    h('b', {}, 'Keys'),
    h(
      'dl',
      {},
      ...row([`${k('up')}${k('left')}${k('down')}${k('right')}`, 'Arrows'], 'Move (Shift runs)'),
      ...row([k('attack')], 'Attack what you face'),
      ...row([k('pickup')], 'Pick up'),
      ...row(['1–0'], 'Use a hotbar slot'),
      ...row([k('map')], 'Map'),
      ...row([k('chat'), k('command')], 'Talk, or start a command'),
    ),
    h('b', {}, 'Mouse'),
    h(
      'dl',
      {},
      ...row(['Map'], 'Click a place to walk there'),
      ...row(['Player'], 'Click to inspect'),
      ...row(['Item'], 'Double-click to use, drag to move, right-click to drop'),
    ),
  );
}

// A first-time welcome (once per character, kept with the synced settings): how to play, with
// the keys as bound, over the game view until dismissed. The ? button shows it again (again).
function maybeWelcome(again = false) {
  if ((prefs.welcomed && !again) || $('welcome') || $('game-screen').hidden || !ui.current) return;
  const box = h(
    'div',
    {id: 'welcome', class: 'welcome', role: 'dialog', 'aria-label': 'Welcome'},
    h('h2', {}, 'Welcome to The Odyssey Online Classic II!'),
    h(
      'p',
      {},
      'Explore, fight monsters, finish quests and team up with others. A few things to get you started:',
    ),
    helpPanel(),
    h(
      'ul',
      {},
      h('li', {}, 'Click an NPC (a name over a figure) to talk, trade or bank.'),
      h('li', {}, 'Open Quests to pick a quest: a waypoint line leads you there.'),
      h('li', {}, 'The badge beside the clock shows world events like Carnage.'),
      h('li', {}, 'Type /help in chat for every command.'),
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'primary',
        onclick: () => {
          prefs.welcomed = true;
          savePrefs();
          box.remove();
          $('world')?.focus();
        },
      },
      "Got it, let's play",
    ),
  );
  $('game-screen').append(box);
}

function setLight(name, state) {
  const el = document.querySelector(`[data-light="${name}"]`);
  if (el) el.dataset.state = state;
}

// The character card: name, class and level, carried gold, position and guild.
function renderCard() {
  const c = ui.current.character,
    level = ui.current.inventory?.level ?? c?.level ?? 1;
  $('hud-name').textContent = ui.current.identity?.name || '—';
  $('hud-level').textContent = [c?.className, `Level ${level}`].filter(Boolean).join(' · ');
  const guild = ui.current.guild?.guild?.name;
  const st = c?.stats;
  // Beside the equipment: damage (and the guild); defense and magic defense.
  const fact = (label, value) => h('span', {}, `${label} `, h('b', {}, String(value)));
  $('hud-facts').replaceChildren(
    h(
      'div',
      {class: 'facts-line'},
      st ? fact('Damage', st.physicalAttack ?? 0) : null,
      guild ? h('span', {class: 'facts-guild'}, 'Guild ', h('b', {}, guild)) : null,
    ),
    st
      ? h(
          'div',
          {class: 'facts-line'},
          fact('Defense', st.totalDefense ?? 0),
          fact('Magic def.', st.magicDefense ?? 0),
        )
      : '',
  );
  calls.renderEquipment();
}

// A hotbar slot fits about nine letters a line: a longer word gets a soft hyphen where a syllable
// can start (after a consonant, before a consonant or a cluster like "sm" or "ch" and a vowel),
// nearest its middle ("Lumber-jacking", "Black-smithing", "Enchant-ment").
const ONSET =
  /^(?:bl|br|ch|cl|cr|dr|fl|fr|gl|gr|ph|pl|pr|sc|sh|sk|sl|sm|sn|sp|st|sw|th|tr|wh|[bcdfghjklmnpqrstvwxz])[aeiouy]/i;
// The game's own long skill and spell words, broken by hand; the rule below is for new ones.
const HYPHENATED = new Map(
  [
    'Lumber-jacking',
    'Enchant-ing',
    'Adren-aline',
    'Clan-destine',
    'Conver-sion',
    'Intellec-tual',
    'Light-weight',
    'Masque-rade',
    'Redemp-tion',
    'Regener-ative',
    'Restor-ative',
  ].map(w => [w.replace('-', ''), w.replace('-', '\u00ad')]),
);
const breakable = name =>
  name.replace(/[A-Za-z]{10,}/g, w => {
    if (HYPHENATED.has(w)) return HYPHENATED.get(w);
    let at = -1,
      best = Infinity;
    for (let i = 3; i <= w.length - 3; i++) {
      const m = /[aeiouy]/i.test(w[i - 1]) ? null : ONSET.exec(w.slice(i));
      if (!m) continue;
      const score = Math.abs(i - w.length / 2) - (m[0].length > 2 ? 0.5 : 0);
      if (score < best) [at, best] = [i, score];
    }
    if (at < 0) at = Math.ceil(w.length / 2);
    return `${w.slice(0, at)}\u00ad${w.slice(at)}`;
  });

// The hotbar: ten slots (keys 1-0 unless changed) and what each is bound to (select a spell or
// skill, then press the slot's key); a click uses it.
const slotKey = n => keyName(prefs.keys[`slot${n}`]);

function renderHotbar() {
  const nameOf = id => {
    const skill = /^skill:(\d+)$/.exec(String(id));
    if (skill) return ui.current.skills?.find(k => k.id === Number(skill[1]))?.name ?? 'Skill';
    return ui.current.spells?.spells?.find(x => x.id === id)?.name ?? 'Spell';
  };
  $('hotbar').replaceChildren(
    ...Array.from({length: 10}, (_, i) => {
      const key = slotKey(i + 1),
        id = prefs.hotkeys[i + 1],
        bound = id !== undefined;
      return h(
        'button',
        {
          type: 'button',
          class: `hotkey${bound ? '' : ' empty'}`,
          title: bound
            ? `${key}: ${nameOf(id)}`
            : `${key}: select a spell or skill, then press ${key} to bind it`,
          onclick: () => {
            canvas.focus();
            if (bound) calls.cast(id);
          },
        },
        h('kbd', {}, key),
        bound ? h('span', {class: 'name'}, breakable(nameOf(id))) : null,
      );
    }),
  );
}

// What the NPC here offers (the old Trade/Sell/Bank/Repair buttons): a row in the character
// card with the NPC's name and a button for each service; clicking the NPC opens it too.
function renderServices() {
  const shop = ui.current?.shop,
    npc = shop?.npc,
    flags = npc?.flags ?? 0,
    services = [
      [
        'trade',
        shop?.offers?.length && !shop.offers.some(o => [o.giveObjectId, o.takeObjectId].includes(MONEY))
          ? 'Trade'
          : 'Shop',
        !!shop?.offers?.length,
      ],
      ['sell', 'Sell', !!(flags & 4)],
      ['bank', 'Bank', !!ui.current?.bank],
      ['repair', 'Repair', !!ui.current?.repair],
    ].filter(([, , on]) => on);
  const who = npc?.name ?? calls.nearNpc()?.name ?? '',
    row = $('hud-services');
  row.classList.toggle('none', !services.length);
  row.hidden = !services.length;
  row.replaceChildren(
    ...(services.length
      ? [
          h('span', {class: 'services-who'}, who || 'Here'),
          ...services.map(([w, label]) =>
            h(
              'button',
              {
                type: 'button',
                class: 'service',
                onclick: () => (ui.openWindow === w ? calls.closeWindow() : calls.showWindow(w)),
              },
              label,
            ),
          ),
        ]
      : []),
  );
}

// The time of day (worldClock on the server: the daylight cycle).
function renderClock() {
  const c = ui.current?.clock,
    el = $('clock');
  if (!c) {
    el.textContent = '';
    return;
  }
  const h24 = Math.floor(c.hour),
    m = String(Math.round((c.hour % 1) * 60) % 60).padStart(2, '0'),
    h12 = h24 % 12 || 12;
  const WX = {rain: ['🌧', 'Rain'], storm: ['⛈', 'Storm'], fog: ['🌫', 'Fog']},
    wx = WX[c.weather];
  el.textContent = `${c.day ? '☀' : '☾'} ${h12}:${m} ${h24 < 12 ? 'AM' : 'PM'}${wx ? ` ${wx[0]}` : ''}`;
  el.classList.toggle('night', !c.day);
  el.title = `${c.day ? 'Day' : 'Night'}: about ${h12}:${m} ${h24 < 12 ? 'AM' : 'PM'}, ${wx ? wx[1].toLowerCase() : 'clear skies'} (a day lasts 48 minutes; the daylight and weather follow the clock)`;
}

function renderLights() {
  const npc = ui.current?.shop?.npc,
    flags = npc?.flags ?? 0;
  void flags;
  setLight('stats', ui.sidePanel === 'stats' ? 'active' : ui.current && !ui.current.character ? 'on' : 'dim');
  setLight('party', ui.sidePanel === 'party' ? 'active' : ui.current?.party?.invite ? 'on' : 'dim');
  setLight('guilds', ui.openWindow === 'guilds' ? 'active' : ui.current?.guild?.invite ? 'on' : 'dim');
  for (const w of ['worldmap', 'book', 'bounties', 'report'])
    setLight(w, ui.openWindow === w ? 'active' : 'dim');
  setLight('options', ui.openWindow === 'options' ? 'active' : 'dim');
  setLight('inventory', ui.sidePanel === 'inventory' ? 'active' : 'dim');
  setLight('magic', ui.sidePanel === 'magic' ? 'active' : 'dim');
  setLight('skills', ui.sidePanel === 'skills' ? 'active' : 'dim');
  setLight('quests', ui.sidePanel === 'quests' ? 'active' : 'dim');
  // More lights up for what is behind it: a guild invitation, or one of its windows open.
  const behind = ['stats', 'guilds', 'book', 'bounties', 'report'];
  setLight(
    'more',
    ui.current?.guild?.invite
      ? 'on'
      : behind.includes(ui.openWindow) || behind.includes(ui.sidePanel)
        ? 'active'
        : 'dim',
  );
  for (const b of document.querySelectorAll('.menu-button[data-menu]'))
    b.setAttribute(
      'aria-pressed',
      String(b.dataset.menu === ui.openWindow || b.dataset.menu === ui.sidePanel),
    );
}

export {
  maybeWelcome,
  renderCard,
  renderClock,
  renderDetails,
  renderHotbar,
  renderHud,
  renderLights,
  renderServices,
  slotKey,
};

// Called from lower parts of the client through calls (client/calls.mjs).
Object.assign(calls, {animateStats, maybeWelcome});
