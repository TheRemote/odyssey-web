import {calls} from './calls.mjs';
// The browser client's window rendering (split from public/app.mjs; app.mjs wires the page).
import {$} from './dom.mjs';
import {FX_LABELS} from '../fx.mjs';
import {KEY_DEFAULTS, KEY_LABELS, keyName, prefs, savePrefs, syncLoad} from './settings.mjs';
import {chat} from './chat-log.mjs';
import {coarse, shown} from './page.mjs';
import {
  context,
  inspected,
  levelTick,
  nearNpc,
  renderBook,
  renderBounties,
  renderEvents,
  renderLevelUp,
  renderNextEvent,
  renderSession,
  renderSpells,
} from './panels.mjs';
import {drawWorld, exploreTick} from './getting-around.mjs';
import {
  h,
  renderBank,
  renderGuilds,
  renderInspect,
  renderRepair,
  renderSell,
  renderStats,
  renderTrade,
} from '../windows.mjs';
import {questsTick, startTick} from './quests.mjs';
import {renderCard, renderClock, renderHotbar, renderHud, renderLights, renderServices} from './hud.mjs';
import {ui} from './state.mjs';

function renderNpcBar() {
  for (const bar of document.querySelectorAll('.window:not([hidden]) .npc-bar')) {
    const n = nearNpc();
    bar.hidden = !n;
    if (!n) {
      bar.replaceChildren();
      continue;
    }
    const text = ui.npcChat.npc === n.id ? ui.npcChat.text : n.greeting;
    // (replaceChildren writes a null out as the text "null": only real elements go in.)
    bar.replaceChildren(
      ...[
        h('div', {class: 'npc-said'}, h('b', {}, n.name), text ? h('span', {}, ` “${text}”`) : null),
        n.talk > 0
          ? h(
              'button',
              {type: 'button', class: 'npc-talk-button', disabled: ui.busy, onclick: talkToNpc},
              'Talk',
            )
          : null,
      ].filter(Boolean),
    );
  }
  if (ui.openWindow === 'npc') {
    const n = nearNpc();
    $('npc-title').textContent = n?.name ?? 'Talk';
    if (!n) calls.closeWindow();
  }
}

async function talkToNpc() {
  const r = await calls.command('/api/npc', {action: 'talk'});
  if (r?.npcLine) {
    ui.npcChat = {npc: r.npcLine.npc, text: r.npcLine.text};
    renderNpcBar();
  }
}

function renderWindow() {
  if (!ui.openWindow || !ui.current) return;
  renderNpcBar();
  const c = context();
  ({
    trade: () => renderTrade($('trade-body'), c),
    sell: () => renderSell($('sell-body'), c),
    bank: () => renderBank($('bank-body'), c),
    repair: () => renderRepair($('repair-body'), c),
    guilds: () => renderGuilds($('guilds-body'), c),
    inspect: () => renderInspect($('inspect-body'), inspected, c),
    levelup: () => renderLevelUp($('levelup-body')),
    book: () => renderBook($('book-body')),
    bounties: () => renderBounties($('bounties-body')),
    events: () => renderEvents($('events-body')),
    session: () => renderSession($('session-body')),
    options: renderOptions,
    worldmap: drawWorld,
  })[ui.openWindow]?.();
}

// Options in tabs (Sound, Display, Graphics, Chat, Keys, Account, and Developer for developers):
// the sections are tagged with their tab (data-tab); one tab shows at a time.
let optionTab = 'Sound';
function optionTabs() {
  const body = document.querySelector('#window-options .window-body'),
    sections = [...body.querySelectorAll('fieldset[data-tab]')],
    tagged = [...body.querySelectorAll('[data-tab]')],
    tabs = [...new Set(sections.map(f => f.dataset.tab))].filter(t =>
      sections.some(f => f.dataset.tab === t && (t !== 'Developer' || !$('dev-tools').hidden)),
    );
  if (!tabs.includes(optionTab)) optionTab = tabs[0];
  let bar = $('options-tabs');
  if (!bar) {
    bar = h('div', {id: 'options-tabs', class: 'options-tabs', role: 'group', 'aria-label': 'Option groups'});
    body.prepend(bar);
  }
  bar.replaceChildren(
    ...tabs.map(t =>
      h(
        'button',
        {
          type: 'button',
          'aria-pressed': String(t === optionTab),
          onclick: () => {
            optionTab = t;
            optionTabs();
          },
        },
        t,
      ),
    ),
  );
  for (const f of tagged) f.classList.toggle('tab-hidden', f.dataset.tab !== optionTab);
}

function renderOptions() {
  if (ui.current?.account && !renderOptions.emailLoaded) {
    renderOptions.emailLoaded = true;
    calls.loadEmail();
  }
  $('options-account').textContent = ui.current?.account
    ? `Logged in as ${ui.current.account.username}.`
    : '';
  // Password managers match the password forms to the account by this hidden field.
  for (const u of document.querySelectorAll('.account-username'))
    u.value = ui.current?.account?.username ?? '';
  $('opt-broadcasts').checked = prefs.broadcasts;
  $('opt-names').checked = prefs.names;
  for (const [id, key] of [
    ['opt-sound-volume', 'soundVolume'],
    ['opt-music-volume', 'musicVolume'],
  ]) {
    $(id).value = String(prefs[key]);
    $(`${id}-value`).textContent = `${prefs[key]}%`;
  }
  $('dev-tools').hidden = !ui.DEV;
  optionTabs();
  $('opt-lighting').checked = prefs.lighting;
  $('opt-footsteps').checked = prefs.footsteps !== false;
  for (const [key] of FX_LABELS) {
    const b = $(`opt-fx-${key}`);
    if (b) b.checked = !!prefs.fx[key];
  }
  $('opt-damage-numbers').checked = prefs.damageNumbers;
  $('opt-netstats').checked = !!prefs.netstats;
  $('opt-chat-times').checked = !!prefs.chatTimes;
  $('opt-chat-24h').checked = !!prefs.chat24h;
  $('opt-chat-seconds').checked = !!prefs.chatSeconds;
  renderKeys();
}

// Key rebinding: click an action's key, then press the new one. A key already bound to
// another action moves here (that action takes this one's old key).
ui.rebinding = null;

// The key a binding names, the same with Shift held (Shift+1 types '!'): digits by the physical
// key, anything else by its character (lower case). Shift runs, so a hotbar key pressed
// while running must still match.
function keyOf(e) {
  const m = /^(?:Digit|Numpad)(\d)$/.exec(e.code ?? '');
  return m ? m[1] : e.key.toLowerCase();
}

function renderKeys() {
  $('key-list').replaceChildren(
    ...Object.keys(KEY_DEFAULTS).flatMap(a => [
      h('span', {}, KEY_LABELS[a]),
      h(
        'button',
        {
          type: 'button',
          class: `key-button${ui.rebinding === a ? ' listening' : ''}`,
          'aria-label': `${KEY_LABELS[a]}: ${keyName(prefs.keys[a])}. Click to change.`,
          onclick: () => {
            ui.rebinding = ui.rebinding === a ? null : a;
            renderKeys();
          },
        },
        ui.rebinding === a ? 'Press a key…' : keyName(prefs.keys[a]),
      ),
    ]),
  );
}

// The login screen's welcome: players online, the message of the day, what's new.
async function loadWelcome() {
  try {
    const r = await fetch('/api/welcome', {headers: {Accept: 'application/json'}}).then(r => r.json());
    $('welcome-online').textContent =
      r.online === 1 ? '1 player is online now.' : `${r.online} players are online now.`;
    $('welcome-motd').textContent = r.motd || '';
    $('welcome-motd').hidden = !r.motd;
    $('welcome-news').replaceChildren(
      ...(r.news ?? []).map(n => h('li', {}, h('time', {}, n.date), ' ', n.text)),
    );
    $('login-news').hidden = false;
    newsItems = r.news ?? [];
  } catch {}
}

// News not seen yet: one line in the chat when entering the game (the list is on the sign-in
// screen and behind /news; a saved session skips the sign-in screen).
let newsItems = [];

// /news: the recent changes, newest first.
function readNews() {
  if (!newsItems.length) return chat('There is no news.', 14);
  chat('What’s new:', 14);
  for (const n of newsItems.slice(0, 8)) chat(`${n.date}  ${n.text}`, 15);
}

function showNews() {
  const unseen = newsItems.filter(n => !(prefs.newsSeenList ?? []).includes(`${n.date}|${n.text}`));
  if (!unseen.length) return;
  chat(
    unseen.length === 1
      ? `What’s new: ${unseen[0].text}`
      : `What’s new: ${unseen.length} changes since your last visit. Type /news to read them.`,
    14,
  );
  prefs.newsSeenList = [
    ...new Set([...(prefs.newsSeenList ?? []), ...newsItems.map(n => `${n.date}|${n.text}`)]),
  ].slice(-50);
  savePrefs();
}

// Character creation: each class's part, its starting and highest health/energy/mana, and a
// larger picture of the character as chosen.
const CLASS_ROLE = {
  1: 'Front-line fighter: the most health, strong in melee.',
  2: 'Spellcaster: the most mana and magic, but fragile.',
  3: 'Quick and nimble: the most energy for running and skills.',
  4: 'Healer and helper: balanced health and mana, holy magic.',
};

function renderCreator() {
  const need = ui.current && (!ui.current.character || !ui.current.appearance || !ui.current.identity?.name);
  $('creator').hidden = !need;
  if (!need) return;
  const hasClass = !!ui.current.character;
  $('creator-class').hidden = hasClass;
  $('creator-gender').hidden = !!ui.current.appearance;
  $('identity-form').hidden = !!ui.current.identity?.name;
  const classId = ui.current.character?.classId ?? ui.creatorChoice.classId;
  if (!hasClass)
    $('class-grid').replaceChildren(
      ...ui.characterConfig.classes.map(c => {
        const cv = h('canvas', {width: 32, height: 32});
        cv.getContext('2d').drawImage(ui.sheets.sprites, 96, (c.id * 2 - 2) * 32, 32, 32, 0, 0, 32, 32);
        return h(
          'button',
          {
            type: 'button',
            class: 'class-card',
            'aria-pressed': String(ui.creatorChoice.classId === c.id),
            onclick: () => {
              ui.creatorChoice.classId = c.id;
              renderCreator();
            },
          },
          cv,
          h('b', {}, c.name),
          h('span', {class: 'class-role'}, CLASS_ROLE[c.id] ?? ''),
          h('small', {}, `Start: HP ${c.StartHP} · EN ${c.StartEnergy} · MP ${c.StartMana}`),
          h('small', {}, `Up to: HP ${c.MaxHP} · EN ${c.MaxEnergy} · MP ${c.MaxMana}`),
        );
      }),
    );
  if (!ui.current.appearance)
    $('gender-grid').replaceChildren(
      ...[
        [0, 'Male'],
        [1, 'Female'],
      ].map(([g, n]) => {
        const cv = h('canvas', {width: 32, height: 32});
        if (classId)
          cv.getContext('2d').drawImage(
            ui.sheets.sprites,
            96,
            (classId * 2 + g - 2) * 32,
            32,
            32,
            0,
            0,
            32,
            32,
          );
        return h(
          'button',
          {
            type: 'button',
            'aria-pressed': String(ui.creatorChoice.gender === g),
            onclick: () => {
              ui.creatorChoice.gender = g;
              renderCreator();
            },
          },
          cv,
          n,
        );
      }),
    );
  // The chosen character, larger.
  const pv = $('creator-preview'),
    pc = pv.getContext('2d'),
    g = ui.current.appearance?.gender ?? ui.creatorChoice.gender ?? 0;
  pc.clearRect(0, 0, 64, 64);
  pc.imageSmoothingEnabled = false;
  if (classId && ui.sheets)
    pc.drawImage(ui.sheets.sprites, 96, (classId * 2 + g - 2) * 32, 32, 32, 0, 0, 64, 64);
  $('creator-preview-label').textContent = classId
    ? `${ui.characterConfig.classes.find(c => c.id === classId)?.name ?? ''}${ui.creatorChoice.gender !== null || ui.current.appearance ? ` · ${g ? 'Female' : 'Male'}` : ''}`
    : 'Choose a class';
  const blocked =
    !ui.ready ||
    ui.busy ||
    (!hasClass && !ui.creatorChoice.classId) ||
    (!ui.current.appearance && ui.creatorChoice.gender === null);
  $('identity-submit').disabled = blocked && !ui.current.identity?.name;
  if (ui.current.identity?.name && (!hasClass || !ui.current.appearance)) {
    // Name already chosen but class/appearance unfinished: offer a plain confirm button.
    let go = $('creator-go');
    if (!go) {
      go = h(
        'button',
        {id: 'creator-go', type: 'button', class: 'primary', onclick: (...a) => calls.finishCreator(...a)},
        'Continue',
      );
      $('creator-status').before(h('div', {class: 'button-row'}, go));
    }
    go.disabled = blocked;
  }
}

// Every server update calls refresh(); most updates are other players and monsters
// moving, which change none of these panels. Each panel redraws only when what it
// shows changed (the HUD canvases, spell list and open window cost far more than this
// comparison).
function changed(panel, value) {
  const key = JSON.stringify(value);
  if (shown[panel] === key) return false;
  shown[panel] = key;
  return true;
}

function volatileFree() {
  const {
    map,
    combat,
    players,
    floatTexts,
    visualEffects,
    monsterAttacks,
    actorActions,
    projectiles,
    projectileEffect,
    moveStep,
    revision,
    state,
    ...rest
  } = ui.current;
  return {...rest, state: {...state, x: undefined, y: undefined, direction: undefined}};
}

function refresh() {
  if (!ui.current) return;
  const s = ui.current.state;
  if (
    changed('hud', [
      s.hp,
      s.maxHp,
      s.mana,
      s.maxMana,
      s.energy,
      s.maxEnergy,
      ui.current.character,
      ui.current.inventory,
      ui.selectedSlot,
      ui.sidePanel,
      ui.panelDetail,
      prefs.keys,
      ui.current.groundItems?.filter(i => i.x === s.x && i.y === s.y),
    ])
  )
    renderHud();
  renderLights();
  renderCreator();
  questsTick();
  if (
    changed('card', [
      ui.current.identity?.name,
      ui.current.character,
      ui.current.inventory,
      ui.current.state.mapId,
      ui.current.state.x,
      ui.current.state.y,
      ui.current.guild?.guild?.name,
      ui.selectedSlot,
    ])
  )
    renderCard();
  if (changed('hotbar', [prefs.hotkeys, ui.current.spells, ui.current.skills])) renderHotbar();
  $('spell-list').hidden = ['inventory', 'stats'].includes(ui.sidePanel);
  $('inventory').hidden = ui.sidePanel !== 'inventory';
  $('stats-panel').hidden = ui.sidePanel !== 'stats';
  document.querySelector('.side-panel').classList.toggle('stats', ui.sidePanel === 'stats');
  if (
    ui.sidePanel === 'stats' &&
    changed('statsPanel', [
      ui.current.character,
      ui.current.state,
      ui.current.identity?.name,
      ui.current.guild,
      ui.current.zone,
    ])
  )
    renderStats($('stats-panel'), {current: ui.current, config: ui.characterConfig});
  if (
    changed('services', [
      ui.current.shop,
      ui.current.bank,
      ui.current.repair,
      ui.current.npcs,
      ui.current.state.x,
      ui.current.state.y,
    ])
  )
    renderServices();
  if (changed('clock', [ui.current.clock])) renderClock();
  if (changed('nextEvent', [ui.current.nextEvent])) renderNextEvent();
  document.querySelector('.side-panel').classList.toggle('lists', ui.sidePanel !== 'inventory');
  document.querySelector('.side-panel').classList.toggle('quests', ui.sidePanel === 'quests');
  if (
    !['inventory', 'stats'].includes(ui.sidePanel) &&
    changed('spells', [
      ui.sidePanel,
      ui.current.spells,
      ui.current.skills,
      ui.selectedSpell,
      prefs.hotkeys,
      ui.sidePanel === 'party'
        ? [ui.current.party, ui.current.self, ui.busy, ui.quests.waypoint]
        : ui.sidePanel === 'quests'
          ? [ui.current.inventory, ui.current.character?.experience, ui.quests.waypoint]
          : null,
    ])
  )
    renderSpells();
  if (
    ui.openWindow &&
    changed('window', [
      ui.openWindow,
      ui.busy,
      ui.selectedSlot,
      ui.guildList,
      ui.guildRanking,
      prefs,
      nearNpc()?.id,
      ui.npcChat,
      inspected,
      volatileFree(),
    ])
  )
    renderWindow();
  $('death-banner').hidden = !(ui.current.state.hp <= 0 || ui.current.death);
  calls.trackHp();
  calls.deathCountdown();
  calls.renderDeathDetail();
  exploreTick();
  levelTick();
  startTick();
  syncLoad();
  $('touch-pad').hidden = !coarse || $('game-screen').hidden;
  $('touch-actions').hidden = $('touch-pad').hidden;
}

export {keyOf, loadWelcome, readNews, refresh, renderKeys, renderOptions, renderWindow};

// Called from lower parts of the client through calls (client/calls.mjs).
Object.assign(calls, {refresh, renderOptions, renderWindow, showNews});
