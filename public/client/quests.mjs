import {calls} from './calls.mjs';
// The browser client's Quests (game/quests/quests.mjs) (split from public/app.mjs; app.mjs wires the page).
import {$} from './dom.mjs';
import {announce} from './status.mjs';
import {api, storage} from './utils.mjs';
import {canvas} from './page.mjs';
import {chat} from './chat-log.mjs';
import {h} from '../windows.mjs';
import {questDistance, shortWalk} from './getting-around.mjs';
import {queueSync} from './settings.mjs';
import {renderDetails} from './hud.mjs';
import {ui} from './state.mjs';

// The Quests panel lists every quest with its recommended level, PK area and whether this
// character has completed it; a quest can be set as the waypoint, and the game then draws
// the way there (questRoute: the server's path, [[map, x, y], ...], next step first).
let routeAsked = 0,
  routeTimer = null;
ui.quests = {list: null, waypoint: 0, version: null, loading: false};
ui.questRoute = null;

async function loadQuests() {
  if (!ui.sessionId || ui.quests.loading) return;
  ui.quests.loading = true;
  const asked = ui.current?.questState;
  try {
    const r = await api('/api/quests');
    ui.quests = {
      ...ui.quests,
      list: r.quests,
      waypoint: r.waypoint,
      version: r.version,
      loadedKey: asked ? `${asked.version}:${asked.completed}:${asked.waypoint}` : null,
    };
  } catch (error) {
    announce(error.message, true);
  } finally {
    ui.quests.loading = false;
  }
  if (ui.sidePanel === 'quests') calls.renderSpells();
  questDistance();
}

// One route request at a time: a second ask while one is out waits for that one.
let routeFlight = null;

function fetchRoute() {
  if (!routeFlight)
    routeFlight = fetchRouteOnce().finally(() => {
      routeFlight = null;
    });
  return routeFlight;
}

async function fetchRouteOnce() {
  routeAsked = performance.now();
  if (!ui.sessionId || !ui.quests.waypoint) {
    ui.questRoute = null;
    return;
  }
  try {
    const r = await api('/api/quests?route=1');
    const told = ui.questRoute?.quest === r.route?.quest ? ui.questRoute.told : new Set();
    ui.questRoute =
      r.route && r.route.quest === ui.quests.waypoint
        ? {quest: r.route.quest, path: r.route.path, notes: r.route.notes ?? [], told, arrived: false}
        : null;
    // No way from here (staff walking through walls, a gate shut for now...): no message, just
    // ask again every 2 s while the waypoint is set; the line comes back once there is a way.
    if (r.route && !r.route.path) retryRoute();
    else if (r.route?.path) routeRetries = 0;
    trimRoute();
  } catch {
    retryRoute();
  }
}

// No way yet: ask again, less often each time (2 s, 4 s, … up to 30 s; reset by a route).
let routeRetries = 0;

function retryRoute() {
  clearTimeout(routeTimer);
  const wait = Math.min(30000, 2000 * 2 ** Math.min(4, routeRetries++));
  routeTimer = setTimeout(() => {
    if (document.hidden) {
      retryRoute();
      return;
    }
    if (ui.quests.waypoint) fetchRoute();
  }, wait);
}

const questName = id => ui.quests.list?.find(q => q.id === id)?.name ?? `quest ${id}`;

async function setWaypoint(id, {quiet = false} = {}) {
  const r = await calls.command('/api/quests', {waypoint: id});
  if (!r) return;
  ui.quests.waypoint = id;
  ui.questRoute = null;
  questDistance();
  if (!quiet) announce(id ? `Waypoint set: ${questName(id)}.` : 'Waypoint cleared.');
  if (id) fetchRoute();
  if (ui.sidePanel === 'quests') calls.renderSpells();
}

// The waypoint quest's next step: the first note still ahead on the way, else "Follow the line".
let nextStepMemo = {key: null, value: null};

function nextStep() {
  if (!ui.questRoute?.path?.length || !ui.quests.waypoint) return null;
  const key = `${ui.questRoute.quest}:${ui.questRoute.path.length}:${ui.questRoute.told.size}`;
  if (nextStepMemo.key === key) return nextStepMemo.value;
  nextStepMemo = {key, value: findNextStep()};
  return nextStepMemo.value;
}

function findNextStep() {
  const ahead = new Set(ui.questRoute.path.map(([m, x, y]) => `${m}:${x}:${y}`));
  const n = (ui.questRoute.notes ?? []).find(
    n =>
      n.text &&
      n.at &&
      ahead.has(n.at.join(':')) &&
      !ui.questRoute.told.has(`${n.kind}:${n.at.join(':')}`) &&
      !['warp', 'edge'].includes(n.kind),
  );
  return n ? n.text : `follow the line to ${questName(ui.questRoute.quest)}`;
}

// Keep the route in step with the player: drop the steps already taken; ask again when they
// leave the path (at most every 0.7 s).
let followed = {quest: 0, steps: 0};

// How far into the way the player's stretch of it goes: up to where it first leaves this map or
// something is to be done there. A way that leaves and comes back here later (going for a missing
// item) passes the same tiles again near its end; only this stretch counts as where they are.
function stretchEnd(route, mapId) {
  const path = route.path,
    stops = new Set(
      (route.notes ?? []).filter(n => n.at && !['warp', 'edge'].includes(n.kind)).map(n => n.at.join(':')),
    );
  let k = 0;
  for (; k < path.length && k < 400 && path[k][0] === mapId; k++)
    if (stops.has(path[k].join(':'))) return k + 1;
  return k;
}

// Where the player was at the last look: a jump off the way (a teleport, death, a warp it doesn't
// take) gets a new way from the server at once - what was done before (a touch plate stepped on)
// may need doing again, and the step followed may be a monster, for which none is asked.
let lastSeen = null;
function trimRoute() {
  if (!ui.questRoute?.path || !ui.current) return;
  const s0 = ui.current.state,
    jumped =
      lastSeen &&
      (lastSeen[0] !== s0.mapId || Math.abs(lastSeen[1] - s0.x) + Math.abs(lastSeen[2] - s0.y) > 2);
  lastSeen = [s0.mapId, s0.x, s0.y];
  if (
    jumped &&
    !ui.questRoute.path
      .slice(0, 400)
      .some(([m, x, y]) => m === s0.mapId && Math.abs(x - s0.x) + Math.abs(y - s0.y) <= 1)
  ) {
    fetchRoute();
    return;
  }
  const s = ui.current.state,
    end = stretchEnd(ui.questRoute, s.mapId),
    near = ui.questRoute.path.slice(0, end + 1),
    i = near.findIndex(([m, x, y]) => m === s.mapId && x === s.x && y === s.y);
  // What to do here (pick up a key, use it on a door, step on a script tile, defeat a monster):
  // told once, when the player reaches that point of the way or the tile before it - only for
  // this stretch of the way (a door it comes back to after an errand isn't for now).
  const here = new Set(near.map(q => q.join(':')));
  for (const n of ui.questRoute.notes ?? []) {
    const [m, x, y] = n.at ?? [];
    const key = `${n.kind}:${m}:${x}:${y}`;
    if (
      !ui.questRoute.told.has(key) &&
      (here.has(`${m}:${x}:${y}`) || !ui.questRoute.path.some(q => q.join(':') === `${m}:${x}:${y}`)) &&
      m === s.mapId &&
      Math.abs(x - s.x) + Math.abs(y - s.y) <= 1 &&
      n.text
    ) {
      ui.questRoute.told.add(key);
      announce(n.text);
    }
  }
  if (i >= 0) {
    ui.questRoute.path = ui.questRoute.path.slice(i + 1);
    // Getting started: following the line (ten steps along it) ticks "Set a quest waypoint and
    // follow the line" for good.
    // (Counted per waypoint quest: the route itself is replaced when a fresh one arrives.)
    if (followed.quest !== ui.questRoute.quest) followed = {quest: ui.questRoute.quest, steps: 0};
    followed.steps += i + 1;
    if (followed.steps >= 10 && !followed.counted) {
      followed.counted = true;
      startDone('waypoint');
    }
  } else {
    const [m, x, y] = ui.questRoute.path[0] ?? [];
    const nextTo = ui.questRoute.path.length && m === s.mapId && Math.abs(x - s.x) + Math.abs(y - s.y) <= 1;
    // Off the line: within 4 tiles of a point of it, join it there (the line is drawn from the
    // player to that point) with no new route; farther, ask the server again - at most every 3 s
    // (each is a search on the server; it was every 0.7 s while a player wandered off the line).
    // (Not while the step is a monster or an NPC to go to: the line isn't followed then.)
    if (
      !nextTo &&
      ui.questRoute.path.length &&
      !ui.questRoute.focus &&
      !['loot', 'npc'].includes(ui.questRoute.step?.kind)
    ) {
      // Join the line along tiles (it was drawn straight to its nearest point: often diagonally,
      // which no one can walk): of its points within 4 tiles, the one cheapest to walk to for the
      // way it saves. None reachable in a short walk: the server is asked for a new way.
      const path = ui.questRoute.path;
      let join = null;
      // Only within the stretch of the way the player is on (stretchEnd).
      for (let k = 0; k < end; k++) {
        const [, px, py] = path[k];
        if (Math.max(Math.abs(px - s.x), Math.abs(py - s.y)) > 4) continue;
        const walk = shortWalk(ui.current.map, s.mapId, s.x, s.y, px, py, 10, s.hp);
        if (walk && (!join || walk.length - k < join.walk.length - join.k)) join = {k, walk};
      }
      if (join) ui.questRoute.path = [...join.walk.slice(0, -1), ...path.slice(join.k)];
      else {
        clearTimeout(routeTimer);
        routeTimer = setTimeout(fetchRoute, Math.max(0, 3000 - (performance.now() - routeAsked)));
      }
    }
  }
  // Arriving ends the guidance: the waypoint is cleared (the panel offers Set waypoint again).
  questDistance();
  if (!ui.questRoute.path.length && !ui.questRoute.arrived) {
    ui.questRoute.arrived = true;
    announce(`You have reached ${questName(ui.questRoute.quest)}.`);
    if (ui.quests.waypoint === ui.questRoute.quest) setWaypoint(0, {quiet: true});
  }
}

// Called on every state update: progress changes reload the list; a new waypoint gets a route.
function questsTick() {
  followStep();
  // The waypoint's name is shown in the top bar: the list is needed even with the panel closed.
  if (ui.current?.questState?.waypoint && !ui.quests.list && !ui.quests.loading) loadQuests();
  questDistance();
  const q = ui.current?.questState;
  if (!q) return;
  const key = `${q.version}:${q.completed}:${q.waypoint}`;
  if (ui.quests.seen !== key) {
    const waypointChanged = ui.quests.seenWaypoint !== q.waypoint;
    ui.quests.seen = key;
    ui.quests.seenWaypoint = q.waypoint;
    ui.quests.waypoint = q.waypoint;
    // (not again for the state the list was just loaded for: it was fetched twice at sign-in)
    if ((ui.sidePanel === 'quests' || ui.quests.list) && ui.quests.loadedKey !== key) loadQuests();
    if (waypointChanged) {
      ui.questRoute = null;
      if (q.waypoint) fetchRoute();
    }
  }
  trimRoute();
}

// Getting started (characters below level 10): five first steps, ticked off as they happen;
// the first quest becomes the waypoint on a new character's first visit.
const START_STEPS = [
  ['talk', 'Talk to someone: click an NPC (a name over a figure)'],
  ['buy', "Buy something in a shop (an NPC's Shop button)"],
  ['weapon', 'Equip a weapon: double-click it in Items'],
  ['kill', 'Defeat a monster: face it and hold Ctrl'],
  ['waypoint', 'Set a quest waypoint and follow the line'],
];

function startState() {
  const key = `odyssey.start.${ui.current?.identity?.name ?? ''}`;
  return {key, data: storage(() => JSON.parse(localStorage.getItem(key) || '{}'), {}) ?? {}};
}

function startDone(step) {
  const s = startState();
  if (s.data[step]) return;
  s.data[step] = 1;
  storage(() => localStorage.setItem(s.key, JSON.stringify(s.data)));
  queueSync();
  if (ui.sidePanel === 'quests') calls.renderSpells();
}

function startSteps() {
  const done = startState().data,
    inv = ui.current?.inventory?.items ?? [];
  const auto = {
    weapon: inv.some(i => i.equipped && [1, 10].includes(ui.catalog.get(i.objectId)?.type)),
    kill: (ui.current?.character?.experience ?? 0) > 0 || (ui.current?.inventory?.level ?? 1) > 1,
    // Ticked for good once the line has been followed (trimRoute); a finished quest counts too.
    waypoint: (ui.current?.questState?.completed ?? 0) > 0,
  };
  return START_STEPS.map(([k, text]) => ({k, text, done: !!(done[k] || auto[k])}));
}

// (Tried quietly: kept, and announced, once there is a way from here; a starting area that
// must be finished first, such as the tutorial, has none, so it is tried again a minute later.)
let autoWaypoint = {quest: 0, at: 0};

function startTick() {
  if (!ui.current?.identity?.name || (ui.current.inventory?.level ?? 1) >= 10) return;
  const s = startState();
  if (s.data.auto) return;
  if (!ui.quests.list) {
    if (!ui.quests.loading) loadQuests();
    return;
  }
  if (autoWaypoint.quest) {
    if (ui.questRoute?.quest === autoWaypoint.quest && ui.questRoute.path?.length) {
      s.data.auto = 1;
      storage(() => localStorage.setItem(s.key, JSON.stringify(s.data)));
      chat(
        `Your first quest, ${questName(autoWaypoint.quest)}, is set as your waypoint: follow the line on the map. The Quests panel has a getting-started list.`,
        15,
      );
      autoWaypoint = {quest: 0, at: 0};
    } else if (performance.now() - autoWaypoint.at > 8000) {
      if (ui.quests.waypoint === autoWaypoint.quest) setWaypoint(0, {quiet: true});
      autoWaypoint = {quest: 0, at: performance.now() + 52000};
    }
    return;
  }
  if (ui.quests.waypoint || performance.now() < autoWaypoint.at) return;
  const first = ui.quests.list
    .filter(q => q.located && !q.completed)
    .sort((a, b) => a.minLevel - b.minLevel)[0];
  if (first) {
    autoWaypoint = {quest: first.id, at: performance.now()};
    setWaypoint(first.id, {quiet: true});
  }
}

// A quest's description without its own PK note ("A PK area." / "Not a PK area."): the panel
// says whether it is a PK area on its own line.
const questText = d =>
  String(d ?? '')
    .replace(/\s*(?:It is |This is )?(?:a |not a )?PK area\.?\s*$/i, '')
    .trim();

function renderQuests() {
  const list = $('spell-items'),
    button = $('quest-waypoint');
  $('spell-list-title').textContent = 'Quests';
  if (!ui.quests.list) {
    list.replaceChildren(h('li', {class: 'unsupported'}, 'Loading quests…'));
    button.disabled = true;
    return;
  }
  const level = ui.current?.character?.level ?? ui.current?.inventory?.level ?? 1;
  const steps = (ui.current?.inventory?.level ?? 1) < 10 ? startSteps() : [],
    left = steps.filter(x => !x.done).length;
  const checklist =
    steps.length && left
      ? [
          h(
            'li',
            {class: 'start-list'},
            h('b', {}, `Getting started (${steps.length - left}/${steps.length})`),
            ...steps.map(x => h('div', {class: x.done ? 'done' : ''}, `${x.done ? '✓' : '○'} ${x.text}`)),
          ),
        ]
      : [];
  list.replaceChildren(
    ...checklist,
    ...(ui.quests.list.length
      ? ui.quests.list.map(q =>
          h(
            'li',
            {
              class: `quest${q.completed ? ' done' : ''}${ui.quests.waypoint === q.id ? ' waypoint' : ''}`,
              'aria-current': String(ui.selectedSpell === `quest:${q.id}`),
              title: questText(q.description),
              onclick: () => {
                ui.selectedSpell = `quest:${q.id}`;
                ui.panelDetail = {
                  title: q.name,
                  body: [
                    questText(q.description),
                    `Recommended level: ${q.minLevel}${level < q.minLevel ? ' (above yours)' : ''}${q.pk ? ' · PK area: other players can attack you there' : ''}`,
                    // Items are the icons below (hover one for what it is); only experience, which has
                    // no icon, is said here.
                    (xp => (xp.length ? `Reward: ${xp.join(', ')}` : ''))(
                      (q.rewards ?? []).filter(r => /experience/i.test(r)),
                    ),
                    q.completed
                      ? 'Completed.'
                      : q.located
                        ? 'Double-click or Set waypoint to be guided; Guide opens the step-by-step guide.'
                        : 'This quest has no location yet.',
                  ]
                    .filter(Boolean)
                    .join('\n'),
                  icons: q.rewardObjects ?? [],
                };
                calls.renderSpells();
                renderDetails();
              },
              ondblclick: () => {
                if (q.located) setWaypoint(q.id);
              },
            },
            h('span', {class: 'quest-name'}, q.name),
            h(
              'span',
              {class: 'quest-meta'},
              `${q.completed ? '✓ ' : ''}Lv ${q.minLevel}${q.pk ? ' PK' : ''}`,
            ),
          ),
        )
      : [h('li', {class: 'unsupported'}, 'No quests yet.')]),
  );
  const id = Number(String(ui.selectedSpell ?? '').replace('quest:', '')) || 0,
    q = ui.quests.list.find(x => x.id === id);
  const clearing = q && ui.quests.waypoint === q.id;
  button.textContent = clearing ? 'Clear waypoint' : 'Set waypoint';
  button.disabled = !q || (!clearing && !q.located);
  button.onclick = () => {
    canvas.focus();
    setWaypoint(clearing ? 0 : q.id);
  };
  // The step-by-step guide for the selected quest (the site's /quests pages), in a new tab.
  const guide = $('quest-guide');
  guide.hidden = !q;
  if (q) guide.href = `/quests/${q.id}`;
}

// The Party tab: your party's members (health, mana, where they are), with the leader's
// buttons; an invitation to answer; or how to start one.
const partyIds = () =>
  new Set((ui.current?.party?.members ?? []).map(m => m.id).filter(id => id !== ui.current?.self));

// The players to mark on the maps: those in sight, and party members on this map out of sight.
function mapPlayers() {
  const seen = ui.current?.players ?? [],
    ids = new Set(seen.map(p => p.id));
  return [
    ...seen,
    ...(ui.current?.party?.members ?? [])
      .filter(
        m => m.id !== ui.current.self && !ids.has(m.id) && m.mapId === ui.current.state.mapId && !m.dead,
      )
      .map(m => ({id: m.id, name: m.name, x: m.x, y: m.y})),
  ];
}

const party = (action, more = {}) => calls.command('/api/party', {action, ...more});

export {
  followStep,
  loadQuests,
  party,
  questName,
  questsTick,
  renderQuests,
  setWaypoint,
  startDone,
  startTick,
};

// Called from lower parts of the client through calls (client/calls.mjs).
Object.assign(calls, {followStep, mapPlayers, nextStep, partyIds, questName});

// Step by step: the waypoint leads to the first thing still to be done, and no farther. A step
// that gets an item (pick it up, a monster's drop, a trade) is done once it is in the bag; a
// place (a touch plate, a door, a warp) once the way has gone past it. The line and the arrow
// end at that step (for a drop, at the nearest such monster in sight), and its text stays shown.
let stepAsked = 0,
  stepClosed = '';
function followStep() {
  const r = ui.questRoute,
    el = $('quest-step');
  if (!r?.path || !ui.current) {
    if (el && !el.hidden) el.hidden = true;
    return;
  }
  const s = ui.current.state,
    bag = new Set((ui.current.inventory?.items ?? []).map(i => i.objectId)),
    where = new Map();
  r.path.forEach((q, i) => {
    const k = q.join(':');
    if (!where.has(k)) where.set(k, i);
  });
  // Done: an item in the bag, or used by a later step that is done (the Day Flower once traded,
  // the Mud Key once its door is open); a door while it stands open or once the way is past it.
  // A door that shut again before the player went through brings back what opens it: the trade
  // (a Day Flower in the bag) or the Horticulterists (none).
  const notes = r.notes ?? [],
    open = new Set([...(ui.current.unlockedDoors ?? []), ...(ui.current.ordinaryDoors ?? [])]),
    done = new Array(notes.length).fill(false),
    passed = n => !n.at || !where.has(n.at.join(':'));
  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i],
      usedBy = j => (notes[j].kind === 'door' ? notes[j].key === n.key : notes[j].cost === n.key);
    if (n.kind === 'door') done[i] = passed(n) || open.has(n.at.join(':'));
    // A plate or lever: done while what it opens stands open, or once the way is through it.
    else if (n.targets?.length)
      done[i] = n.targets.some(t => open.has(t.join(':'))) || n.targets.every(t => !where.has(t.join(':')));
    else if (n.key) {
      let used = false;
      for (let j = i + 1; j < notes.length && !used; j++) used = usedBy(j) && done[j];
      done[i] = bag.has(n.key) || used;
    } else done[i] = passed(n);
  }
  let step = null;
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    if (!n.text || done[i]) continue;
    step = n;
    break;
  }
  // A plate whose way shuts again after a while comes after what is to be got before going
  // through it (the Day Flower from the Horticulterists in its room): hunt first, then the plate.
  if (step?.targets?.length) {
    const i = notes.indexOf(step),
      through = Math.min(...step.targets.map(t => where.get(t.join(':')) ?? Infinity));
    const first = notes.findIndex(
      (n, j) =>
        j > i &&
        !done[j] &&
        n.key &&
        n.text &&
        (!n.at || !where.has(n.at.join(':')) || where.get(n.at.join(':')) <= through),
    );
    if (first > i) step = notes[first];
  }
  // An open door not gone through yet is the step: through it before it shuts.
  if (!step || notes.indexOf(step) > 0) {
    const door = notes.find((n, i) => n.kind === 'door' && done[i] && !passed(n));
    if (door && (!step || notes.indexOf(door) < notes.indexOf(step))) step = door;
  }
  const at = step?.at && where.get(step.at.join(':'));
  r.step = step;
  r.focus = null;
  if (step?.kind === 'loot') {
    let best = null;
    for (const m of ui.current.combat?.monsters ?? []) {
      if (m.monsterId !== step.monster || m.dead) continue;
      const d = Math.abs(m.x - s.x) + Math.abs(m.y - s.y);
      if (!best || d < best.d) best = {d, x: m.x, y: m.y, instanceId: m.instanceId};
    }
    if (best) r.focus = {x: best.x, y: best.y, instanceId: best.instanceId};
  }
  // A trade: the NPC himself, once on his map (he trades from where he stands, to a few tiles).
  if (step?.kind === 'npc' && step.at?.[0] === s.mapId) {
    const n = (ui.current.map?.npcs ?? []).find(n => n.npc === step.npc);
    if (n) r.focus = {x: n.x, y: n.y};
  }
  r.ahead = r.focus ? [] : at !== undefined ? r.path.slice(0, at + 1) : step ? [] : r.path;
  // An item step whose place the way has gone past without it (a pickup walked by): ask for a
  // way back to it (the server plans from what the player carries), every 5 s at most.
  if (step?.kind === 'key' && at === undefined && performance.now() - stepAsked > 15000) {
    stepAsked = performance.now();
    fetchRoute();
  }
  // The box can be closed (it may cover something): it stays closed for that step, and the
  // next step shows it again.
  if (el && !el.dataset.wired) {
    el.dataset.wired = '1';
    el.replaceChildren(
      h('span', {class: 'quest-step-text'}),
      h(
        'button',
        {type: 'button', class: 'quest-step-close', 'aria-label': 'Hide this step', title: 'Hide this step'},
        '×',
      ),
    );
    el.querySelector('button').addEventListener('click', () => {
      stepClosed = el.firstChild.textContent;
      el.hidden = true;
    });
  }
  if (el) {
    const opened = step?.kind === 'door' && open.has(step.at.join(':')),
      text = !step
        ? ''
        : opened
          ? `Next: The door at (${step.at[1]}, ${step.at[2]}) is open - go through it before it shuts.`
          : `Next: ${step.text}`;
    if (el.firstChild.textContent !== text) el.firstChild.textContent = text;
    el.hidden = !text || text === stepClosed;
  }
}
