import {calls} from './calls.mjs';
// The browser client's window panels (split from public/app.mjs; app.mjs wires the page).
import {$} from './dom.mjs';
import {MONEY, goalBar, h} from '../windows.mjs';
import {api} from './utils.mjs';
import {chat} from './chat-log.mjs';
import {loadQuests, party, questName, renderQuests, setWaypoint} from './quests.mjs';
import {nextLevelXp} from '../hud.mjs';
import {npcNear} from '../world-map.mjs';
import {prefs} from './settings.mjs';
import {renderDetails, slotKey} from './hud.mjs';
import {session0} from './page.mjs';
import {ui} from './state.mjs';

function renderParty() {
  const p = ui.current?.party,
    list = $('spell-items'),
    actions = $('party-actions');
  $('spell-list-title').textContent = p?.members?.length ? `Party (${p.members.length}/10)` : 'Party';
  if (!p?.members?.length) {
    list.replaceChildren(
      h(
        'li',
        {class: 'party-empty'},
        p?.invite
          ? `${p.invite.from} has invited you to their party.`
          : 'You are not in a party.\nClick a player and choose Invite to party, or type /party invite name.\nMembers share experience from monsters killed on the same map and have their own chat (/p).',
      ),
    );
    actions.replaceChildren(
      ...(p?.invite
        ? [
            h('button', {type: 'button', disabled: ui.busy, onclick: () => party('join')}, 'Join'),
            h('button', {type: 'button', disabled: ui.busy, onclick: () => party('decline')}, 'Decline'),
          ]
        : []),
    );
    return;
  }
  const lead = p.leader === ui.current.self,
    bar = (cls, v, max) =>
      h(
        'div',
        {class: `party-bar ${cls}`},
        h('i', {style: `width:${max > 0 ? Math.round(100 * Math.max(0, Math.min(1, v / max))) : 0}%`}),
      );
  list.replaceChildren(
    ...p.members.map(m =>
      h(
        'li',
        {
          class: `party-row${m.dead ? ' dead' : ''}`,
          title: `${m.name}: ${m.hp}/${m.maxHp} HP, ${m.mana}/${m.maxMana} mana`,
        },
        h(
          'div',
          {class: 'who'},
          h('b', {}, `${m.id === p.leader ? '★ ' : ''}${m.name}${m.id === ui.current.self ? ' (you)' : ''}`),
          h('span', {}, `Lv ${m.level}`),
        ),
        bar('hp', m.hp, m.maxHp),
        bar('mp', m.mana, m.maxMana),
        h(
          'div',
          {class: 'where'},
          m.dead
            ? 'Dead'
            : m.mapId === ui.current.state.mapId
              ? `Here · ${m.x}, ${m.y}`
              : m.map || `Map ${m.mapId}`,
        ),
        lead && m.id !== ui.current.self
          ? h(
              'div',
              {class: 'row-buttons'},
              h(
                'button',
                {type: 'button', disabled: ui.busy, onclick: () => party('leader', {playerId: m.id})},
                'Make leader',
              ),
              h(
                'button',
                {type: 'button', disabled: ui.busy, onclick: () => party('boot', {playerId: m.id})},
                'Remove',
              ),
            )
          : null,
      ),
    ),
  );
  // The loot rule (the leader switches it) and the leader's waypoint for the others to follow.
  const loot = p.loot === 'turns',
    leaderQuest = p.waypoint > 0 && !lead && ui.quests.waypoint !== p.waypoint ? p.waypoint : 0;
  actions.replaceChildren(
    ...[
      lead
        ? h(
            'button',
            {
              type: 'button',
              disabled: ui.busy,
              title: "Free for all, or each kill's drop held for the next member in turn",
              onclick: () => party('loot', {text: loot ? 'free' : 'turns'}),
            },
            loot ? 'Loot: taking turns' : 'Loot: free for all',
          )
        : h('span', {class: 'fine'}, loot ? 'Loot: taking turns' : 'Loot: free for all'),
      leaderQuest
        ? h(
            'button',
            {type: 'button', disabled: ui.busy, onclick: () => setWaypoint(leaderQuest)},
            `Follow the leader's waypoint (${questName(leaderQuest)})`,
          )
        : null,
      lead
        ? h('button', {type: 'button', disabled: ui.busy, onclick: () => party('roll')}, 'Roll dice')
        : null,
      h(
        'button',
        {
          type: 'button',
          disabled: ui.busy,
          onclick: () => {
            const i = $('chat-input');
            i.value = '/p ';
            i.focus();
          },
        },
        'Party chat',
      ),
      h('button', {type: 'button', disabled: ui.busy, onclick: () => party('leave')}, 'Leave'),
    ].filter(Boolean),
  );
}

function renderSpells() {
  const view = ui.current?.spells,
    list = $('spell-items');
  $('spell-hint').hidden = ['quests', 'party'].includes(ui.sidePanel);
  $('quest-actions').hidden = ui.sidePanel !== 'quests';
  $('party-actions').hidden = ui.sidePanel !== 'party';
  if (ui.sidePanel === 'quests') return renderQuests();
  if (ui.sidePanel === 'party') return renderParty();
  $('spell-list-title').textContent = ui.sidePanel === 'skills' ? 'Skills' : 'Magic';
  const spells = view?.spells ?? [];
  const key = Object.fromEntries(Object.entries(prefs.hotkeys).map(([k, v]) => [v, slotKey(k)]));
  if (ui.sidePanel === 'skills') {
    list.replaceChildren(
      ...(ui.current?.skills ?? []).map(s =>
        levelRow(
          {
            id: `skill:${s.id}`,
            name: s.name,
            label: `${s.name} - Level ${s.level}`,
            level: s.level,
            experience: s.experience,
            next: s.next,
            title: s.description,
            info: `${s.description}\nSelect it, then press a hotbar key to put this skill on the hotbar.`,
            use: () => useSkill(s.id),
          },
          key,
        ),
      ),
    );
    return;
  }
  // The spell's name only: magic levels (DrawMagicList's "Name - Level: n" and its bar) are never
  // raised or used (no script gives magic experience), so they are not shown.
  list.replaceChildren(
    ...(spells.length
      ? spells.map(s =>
          levelRow(
            {
              id: s.id,
              name: s.name,
              label: s.name,
              bar: false,
              unsupported: !s.supported,
              title: `${s.description}${s.supported ? '' : ' (this spell has no effect, as in the original)'}`,
              info: `Needs character level ${s.level}\n${s.description}${s.supported ? '' : '\nThis spell has no effect (it had no script in the original either).'}\nSelect it, then press a hotbar key to put this spell on the hotbar.`,
              use: () => calls.cast(s.id),
            },
            key,
          ),
        )
      : [
          h(
            'li',
            {class: 'unsupported'},
            ui.current?.character ? 'No abilities yet.' : 'Choose a class first.',
          ),
        ]),
  );
}

// DrawSkillsList / DrawMagicList row: the label over the experience bar (stats
// art, 150x12) with "percent% experience/next" on it. Skill hotkeys are "skill:<n>".
function levelRow(
  {id, label, name, level = 0, experience = 0, next = 0, title, info, use, unsupported = false, bar = true},
  key,
) {
  const percent = level > 0 && next > 0 ? Math.min(1, experience / next) : 0;
  const rest = h('span', {class: 'skill-rest'});
  rest.style.width = `${(1 - percent) * 100}%`;
  return h(
    'li',
    {
      class: unsupported ? 'skill unsupported' : 'skill',
      'aria-current': String(ui.selectedSpell === id),
      title,
      onclick: () => {
        ui.selectedSpell = id;
        ui.panelDetail = {title: name ?? label, body: info};
        renderSpells();
        renderDetails();
      },
      ondblclick: use,
    },
    h('span', {}, label),
    key[id] ? h('kbd', {}, key[id]) : null,
    bar
      ? h(
          'span',
          {class: 'skill-bar'},
          rest,
          h('span', {class: 'skill-text'}, `${Math.floor(percent * 100)}% ${experience}/${next}`),
        )
      : null,
  );
}

function useSkill(n) {
  if (ui.current) calls.command('/api/skill', {skillId: n});
}

function context() {
  return {
    current: ui.current,
    catalog: ui.catalog,
    objects: ui.sheets?.objects,
    selected: ui.selectedSlot,
    busy: !ui.ready || ui.busy,
    act: (...a) => calls.command(...a),
    guildList: ui.guildList,
    guildRanking: ui.guildRanking,
    refreshList: (...a) => calls.refreshGuilds(...a),
    sources: id =>
      calls.sourcesOf(id, () => {
        if (ui.openWindow) calls.renderWindow();
      }),
  };
}

// Level up: a summary of what changed (health, energy and mana; gear you carry that you can
// now use; spells that are now learnable; quests now at your level).
let levelSeen = null,
  levelUp = null;

function levelTick() {
  const level = ui.current?.inventory?.level,
    s = ui.current?.state;
  if (!Number.isInteger(level) || !s) return;
  const was = levelSeen;
  levelSeen = {level, maxHp: s.maxHp, maxEnergy: s.maxEnergy, maxMana: s.maxMana};
  if (!was || level <= was.level) return;
  const within = v => Number.isFinite(v) && v > was.level && v <= level;
  const gear = (ui.current.inventory?.items ?? [])
    .map(i => ui.catalog.get(i.objectId))
    .filter(o => o && within(o.levelRequired))
    .map(o => o.name);
  const spells = (ui.current.spells?.spells ?? []).filter(x => within(x.level)).map(x => x.name);
  levelUp = {
    from: was.level,
    level,
    gains: [
      ['Health', s.maxHp - was.maxHp],
      ['Energy', s.maxEnergy - was.maxEnergy],
      ['Mana', s.maxMana - was.maxMana],
    ].filter(([, v]) => v > 0),
    gear: [...new Set(gear)],
    spells,
    quests: (ui.quests.list ?? [])
      .filter(q => within(q.minLevel))
      .map(q => `${q.name} (level ${q.minLevel})`),
  };
  if (!ui.quests.list) loadQuests();
  showLevelUp(levelUp);
}

// Level up: a banner over the game view that fades away by itself (nothing to dismiss); what
// is new (gear, spells, quests) also goes to the chat, to read later.
let levelUpTimer = null;
function showLevelUp(u) {
  const banner = $('levelup-banner'),
    news = [
      u.gear.length ? `You can now use: ${u.gear.join(', ')}` : '',
      u.spells.length ? `New spells to learn: ${u.spells.join(', ')}` : '',
      u.quests.length ? `Quests now at your level: ${u.quests.join(', ')}` : '',
    ].filter(Boolean);
  banner.replaceChildren(
    ...[
      h('div', {class: 'levelup-title'}, `Level ${u.level}!`),
      u.gains.length
        ? h(
            'div',
            {class: 'levelup-gains'},
            ...u.gains.map(([k, v]) => h('span', {}, h('b', {}, `+${v}`), ` ${k}`)),
          )
        : null,
      ...news.map(t => h('div', {class: 'levelup-news'}, t)),
    ].filter(Boolean),
  );
  banner.hidden = false;
  banner.classList.remove('fading');
  void banner.offsetWidth; // restart the fade for a second level in a row
  banner.classList.add('fading');
  clearTimeout(levelUpTimer);
  levelUpTimer = setTimeout(() => (banner.hidden = true), 6500);
  chat(`You are now level ${u.level}!`, 14);
  for (const t of news) chat(t, 15);
}

function renderLevelUp(root) {
  const u = levelUp;
  if (!u) {
    root.replaceChildren();
    return;
  }
  const list = (title, items) =>
    items.length
      ? [h('h3', {}, title), h('ul', {class: 'levelup-list'}, ...items.map(t => h('li', {}, t)))]
      : [];
  root.replaceChildren(
    h('p', {class: 'levelup-big'}, `You are now level ${u.level}!`),
    h(
      'div',
      {class: 'levelup-gains'},
      ...u.gains.map(([k, v]) => h('span', {}, h('b', {}, `+${v}`), ` ${k}`)),
    ),
    ...list('You can now use', u.gear),
    ...list('New spells to learn', u.spells),
    ...list('Quests now at your level', u.quests),
    h(
      'p',
      {class: 'fine'},
      'Your health, energy and mana rise by themselves with each level. Your character’s details are in More → Stats.',
    ),
  );
}

function combatLine(text) {
  chat(text, 7, {kind: 'combat'});
}

function sessionTrack(previous, data) {
  const c = data.character,
    pc = previous?.character,
    lv = data.inventory?.level,
    plv = previous?.inventory?.level;
  if (c && pc) {
    if (lv > plv) session0.xp += Math.max(0, nextLevelXp(plv) - pc.experience) + c.experience;
    else if (c.experience > pc.experience) session0.xp += c.experience - pc.experience;
  }
  const gold = (data.inventory?.items ?? [])
    .filter(i => i.objectId === MONEY)
    .reduce((n, i) => n + (i.value ?? 0), 0);
  if (session0.gold === null) session0.gold = gold;
  session0.goldNow = gold;
  if (previous && previous.state.hp > data.state.hp) session0.taken += previous.state.hp - data.state.hp;
  // Your own blows (the attack's result): hit, miss or kill.
  // (Each update starts as event 'state'; an attack's result names its own event once.)
  if (['hit', 'miss', 'kill'].includes(data.event)) {
    const who = ui.lastTarget ? `the ${ui.lastTarget}` : 'it';
    if (data.event === 'miss') combatLine(`You miss ${who}.`);
    else if (Number.isInteger(data.damage)) {
      session0.dealt += data.damage;
      combatLine(`You hit ${who} for ${data.damage}.`);
    }
    if (data.event === 'kill') {
      session0.kills++;
      combatLine(`You defeat ${who}!`);
    }
  }
}

function renderSession(root) {
  const hours = Math.max(1 / 60, (performance.now() - session0.at) / 3600000),
    gold = session0.goldNow - (session0.gold ?? 0);
  const row = (k, v) => [h('dt', {}, k), h('dd', {}, v)];
  root.replaceChildren(
    h(
      'dl',
      {class: 'stat-grid'},
      ...row('Playing for', `${Math.floor(hours)}h ${Math.round((hours * 60) % 60)}m`),
      ...row(
        'Experience',
        `${session0.xp.toLocaleString()} (${Math.round(session0.xp / hours).toLocaleString()} an hour)`,
      ),
      ...row('Monsters defeated', `${session0.kills} (${Math.round(session0.kills / hours)} an hour)`),
      ...row('Damage dealt', session0.dealt.toLocaleString()),
      ...row('Damage taken', session0.taken.toLocaleString()),
      ...row('Gold carried', `${gold >= 0 ? '+' : ''}${gold.toLocaleString()}`),
    ),
    h(
      'p',
      {class: 'fine'},
      "Since you logged in on this page. Your blows and the monsters' are in chat's Combat tab.",
    ),
  );
}

// The monster book: what you have killed, from the server (/api/bestiary), when it opens.
let book = null;

async function openBook() {
  book = null;
  calls.showWindow('book');
  try {
    book = await api('/api/bestiary');
  } catch (error) {
    book = {error: error.message};
  }
  if (ui.openWindow === 'book') calls.renderWindow();
}

// How long a monster takes to come back, and when anyone last defeated it.
const ago = ms =>
  ms < 90000
    ? 'just now'
    : ms < 5400000
      ? `${Math.round(ms / 60000)} minutes ago`
      : `${Math.round(ms / 3600000)} hours ago`;

function respawnText(m) {
  // The usual quick return goes unsaid; only the exceptions are worth a line.
  const back =
    m.respawn == null
      ? 'Returns only through an event or a script (see World events)'
      : m.respawn < 60
        ? ''
        : `Returns in about ${Math.round(m.respawn / 60)} minute${Math.round(m.respawn / 60) === 1 ? '' : 's'} while someone is near`;
  const last = m.lastDefeated == null ? '' : `Last defeated ${ago(m.lastDefeated)}`;
  return [back, last].filter(Boolean).join(' · ');
}

// World events (game/world/events.mjs): the next one beside the clock, all of them in a window.
function renderNextEvent() {
  const e = ui.current?.nextEvent,
    el = $('next-event');
  el.hidden = !e;
  if (!e) return;
  const others = e.alsoOpen ?? [],
    names = [e.name, ...others];
  el.textContent = e.open
    ? names.length > 1
      ? `⚔ ${names.slice(0, 2).join(', ')}${names.length > 2 ? ` +${names.length - 2}` : ''} open`
      : `⚔ ${e.name}: open${e.minutes ? ` (${e.minutes}m)` : ''}`
    : `⚔ ${e.name} in ${e.minutes}m`;
  el.classList.toggle('open', !!e.open);
  el.title = `${e.name}: ${e.text}${others.length ? ` Also open: ${others.join(', ')}.` : ''} (click for all world events)`;
}

let worldEventList = null;

async function openEvents() {
  worldEventList = null;
  calls.showWindow('events');
  try {
    worldEventList = await api('/api/world-events');
  } catch (error) {
    worldEventList = {error: error.message};
  }
  if (ui.openWindow === 'events') calls.renderWindow();
}

function renderEvents(root) {
  if (!worldEventList) {
    root.replaceChildren(h('p', {class: 'fine'}, 'Reading the notices…'));
    return;
  }
  if (worldEventList.error) {
    root.replaceChildren(h('p', {class: 'fine'}, worldEventList.error));
    return;
  }
  root.replaceChildren(
    h(
      'p',
      {class: 'fine'},
      'Carnage opens at every nightfall and ToF Run at dawn (a world day lasts 48 minutes). Bosses return on their own timers.',
    ),
    h(
      'ul',
      {class: 'event-list'},
      ...worldEventList.events.map(e =>
        h('li', {class: e.open ? 'open' : ''}, h('b', {}, e.name), ' — ', e.text),
      ),
    ),
  );
}

// Bounties (game/players/bounties.mjs): three daily and one weekly; claimed here.
let bountyList = null;

async function openBounties() {
  bountyList = null;
  calls.showWindow('bounties');
  try {
    bountyList = await api('/api/bounties');
  } catch (error) {
    bountyList = {error: error.message};
  }
  if (ui.openWindow === 'bounties') calls.renderWindow();
}

async function claimBounty(key) {
  await calls.command('/api/bounties', {action: 'claim', key});
  try {
    bountyList = await api('/api/bounties');
  } catch {}
  if (ui.openWindow === 'bounties') calls.renderWindow();
}

function renderBounties(root) {
  if (!bountyList) {
    root.replaceChildren(h('p', {class: 'fine'}, 'Reading the bounty board…'));
    return;
  }
  if (bountyList.error) {
    root.replaceChildren(h('p', {class: 'fine'}, bountyList.error));
    return;
  }
  const hours = Math.max(1, Math.round(bountyList.resetsIn / 3600000));
  const card = b => {
    const cv = h('canvas', {width: 32, height: 32, class: 'book-sprite'});
    if (ui.sheets && b.monster.sprite > 0) {
      const x = cv.getContext('2d');
      x.imageSmoothingEnabled = false;
      x.drawImage(ui.sheets.sprites, 96, (b.monster.sprite - 1) * 32, 32, 32, 0, 0, 32, 32);
    }
    const done = b.kills >= b.count,
      pct = Math.floor((b.kills * 100) / b.count);
    return h(
      'li',
      {class: `book-card bounty${b.claimed ? ' claimed' : ''}`},
      cv,
      h(
        'div',
        {class: 'grow'},
        h(
          'b',
          {},
          `${b.period === 'weekly' ? 'Weekly' : `Daily (${b.tier})`}: defeat ${b.count} ${b.monster.name}`,
        ),
        goalBar(pct),
        h(
          'div',
          {class: 'fine'},
          `${b.kills} / ${b.count} · reward ${b.reward.gold.toLocaleString()} gold and ${b.reward.experience.toLocaleString()} experience`,
        ),
        b.claimed
          ? h('div', {class: 'fine'}, 'Claimed ✓')
          : h(
              'button',
              {type: 'button', disabled: !done || ui.busy, onclick: () => claimBounty(b.key)},
              done ? 'Claim reward' : 'Not finished',
            ),
      ),
    );
  };
  root.replaceChildren(
    h(
      'p',
      {class: 'fine'},
      `The same bounties for everyone. Kills you share with your party count too. New daily bounties in about ${hours} hour${hours === 1 ? '' : 's'} (midnight UTC); the weekly one changes on Monday.`,
    ),
    h('ul', {class: 'book-list'}, ...bountyList.bounties.map(card)),
  );
}

function renderBook(root) {
  if (!book) {
    root.replaceChildren(h('p', {class: 'fine'}, 'Opening the book…'));
    return;
  }
  if (book.error) {
    root.replaceChildren(h('p', {class: 'fine'}, book.error));
    return;
  }
  const cards = book.monsters.map(m => {
    const cv = h('canvas', {width: 32, height: 32, class: 'book-sprite'});
    if (ui.sheets) {
      const x = cv.getContext('2d');
      x.imageSmoothingEnabled = false;
      x.drawImage(ui.sheets.sprites, 96, (m.sprite - 1) * 32, 32, 32, 0, 0, 32, 32);
    }
    const [word, color] = DANGER[m.danger] ?? DANGER[2];
    return h(
      'li',
      {class: 'book-card'},
      cv,
      h(
        'div',
        {},
        h('b', {style: `color:${color}`}, m.name),
        h(
          'div',
          {class: 'fine'},
          `${word} · ${m.hp} HP · ${m.experience.toLocaleString()} experience · killed ${m.kills.toLocaleString()}`,
        ),
        m.homes.length ? h('div', {}, `Lives in: ${m.homes.join(', ')}`) : null,
        h(
          'div',
          {},
          m.drops
            ? m.drops.length
              ? `Drops: ${m.drops.join(', ')}`
              : 'Drops nothing'
            : `Kill ${10 - m.kills} more to learn what it drops`,
        ),
        respawnText(m) ? h('div', {class: 'fine'}, respawnText(m)) : null,
      ),
    );
  });
  root.replaceChildren(
    h(
      'p',
      {class: 'fine'},
      `${book.monsters.length} of ${book.known} kinds of monster killed. Danger is for you as you are now.`,
    ),
    cards.length
      ? h('ul', {class: 'book-list'}, ...cards)
      : h('p', {}, 'Nothing yet: defeat a monster and it is written here.'),
  );
}

// Clicking a player: the inspect window (their class, level, guild, what they wear, their
// description and what CLICKPLAYER said).
let inspected = null;

async function inspectPlayer(id) {
  const r = await calls.command('/api/look', {playerId: id});
  if (r?.inspection) {
    inspected = r.inspection;
    if (ui.openWindow === 'inspect') calls.renderWindow();
    else calls.showWindow('inspect');
  }
}

// The NPC bar at the top of an NPC's windows: the NPC in range, what they last said (their
// greeting until you talk), and Talk, which has them say their lines one after another.
ui.npcChat = {npc: null, text: ''};

function nearNpc() {
  if (!ui.current?.map) return null;
  const n = npcNear(ui.current.map, ui.current.state.x, ui.current.state.y);
  return n ? (ui.current.npcs?.find(c => c.id === n.id) ?? null) : null;
}

// Hovering a monster: its name in a colour for how dangerous it is for you, and its health.
const DANGER = [
  ['Trivial', '#9a9a9a'],
  ['Easy', '#6cdc6c'],
  ['Fair', '#ffe066'],
  ['Hard', '#ff9a3c'],
  ['Deadly ☠', '#ff4a4a'],
];

export {
  DANGER,
  context,
  inspectPlayer,
  inspected,
  levelTick,
  nearNpc,
  openBook,
  openBounties,
  openEvents,
  renderBook,
  renderBounties,
  renderEvents,
  renderLevelUp,
  renderNextEvent,
  renderSession,
  renderSpells,
  useSkill,
};

// Called from lower parts of the client through calls (client/calls.mjs).
Object.assign(calls, {combatLine, inspectPlayer, nearNpc, renderSpells, sessionTrack});
