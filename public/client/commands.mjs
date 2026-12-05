import {calls} from './calls.mjs';
// The browser client's commands (split from public/app.mjs; app.mjs wires the page).
import {$} from './dom.mjs';
import {DELTA, DIRS, animations, attackedMonsters} from './page.mjs';
import {announce} from './status.mjs';
import {api} from './utils.mjs';
import {canStartMove, createMotion, motionEnd} from '../animation.mjs';
import {edgeAt, tileAt} from '../world-map.mjs';
import {itemAtSlot} from '../hud.mjs';
import {notePing} from './getting-around.mjs';
import {refreshGuilds} from './window-control.mjs';
import {refresh} from './window-render.mjs';
import {startDone} from './quests.mjs';
import {ui} from './state.mjs';
import {useSkill} from './panels.mjs';

// One mutation at a time. Results come back through the event stream.
let queue = Promise.resolve();

async function command(path, body = {}, fallback = '') {
  const result = await commandRaw(path, body, fallback);
  // The getting-started checklist notices a purchase and talking to an NPC.
  if (result?.ok !== false && result) {
    if (path === '/api/trade') startDone('buy');
    if (path === '/api/npc') startDone('talk');
  }
  return result;
}

async function commandRaw(path, body = {}, fallback = '') {
  // Movement/attacks are dropped while busy (held keys resample next frame);
  // everything else waits its turn so typed chat and clicks are never lost.
  if (path === '/api/move') {
    if (!ui.ready || ui.busy || !ui.sessionId) return null;
    return run(path, body, fallback);
  }
  // Attacks run alongside movement (the original sends both from one CheckKeys tick).
  if (path === '/api/combat') {
    if (!ui.ready || attacking || !ui.sessionId) return null;
    attacking = true;
    try {
      return await run(path, body, fallback, {exclusive: false});
    } finally {
      attacking = false;
    }
  }
  const turn = queue.then(async () => {
    for (let i = 0; i < 100 && (ui.busy || !ui.ready); i++) await new Promise(r => setTimeout(r, 30));
    if (!ui.ready || !ui.sessionId) {
      announce('Not connected; that action was not sent.', true);
      return null;
    }
    return run(path, body, fallback);
  });
  queue = turn.catch(() => {});
  return turn;
}

let attacking = false;

async function run(path, body, fallback, {exclusive = true} = {}) {
  if (exclusive) {
    ui.busy = true;
    refresh();
  }
  try {
    const receipt = await api(path, {sessionId: ui.sessionId, ...body});
    const data = await ui.connection.ack(receipt);
    // Blocked steps just turn the player, as in the original client.
    const quiet =
      (data.ok !== false && ['/api/chat', '/api/tell', '/api/move'].includes(path)) ||
      (path === '/api/move' && data.event === 'blocked');
    if (data.message && !quiet && !(data.ok === false && data.event === 'cooldown'))
      announce(data.message, data.ok === false);
    else if (data.ok !== false && fallback) announce(fallback);
    if (path === '/api/guild') refreshGuilds();
    return data;
  } catch (error) {
    announce(error.message, true);
    if (error.status === 401 || error.status === 404 || error.status === 410)
      calls.endSession('Your session has ended. Please log in again.');
    return null;
  } finally {
    if (exclusive) ui.busy = false;
    refresh();
  }
}

// Movement prediction. The original client moved the player at once when the next
// tile was free (modOdyssey.bas CheckKeys: IsVacant, NoDirectionalWalls, MoveToTile)
// and then told the server. Here a step onto a plainly walkable tile starts walking
// immediately and the server confirms it; anything the server decides (walls, doors,
// warps, edges, script tiles, monsters in the way) still waits for its answer. Until
// the server has applied the step, updates keep the predicted position; if the
// server disagrees, its position wins and the player walks (or snaps) back.
const WALKABLE = new Set([0, 5, 6, 7, 10, 17, 18, 21, 22, 23]);

// Moves are streamed: up to MOVES_AHEAD sent and not yet answered, as the original client
// wrote them to its socket. The pace is the step timer (nextMoveAt), not the round trip to
// the server, so it doesn't change with the connection.
const MOVES_AHEAD = 4;

ui.pendingMoves = [];

// free: a staff move, which walls and monsters don't block (warps, doors and plates still
// wait for the server; damage tiles don't hurt a free move).
function predictedStep(direction, free = false) {
  const s = ui.current.state,
    map = ui.current.map,
    [dx, dy] = DELTA[direction],
    x = s.x + dx,
    y = s.y + dy;
  if (s.hp <= 0 || ui.current.death || edgeAt(map, s.x, s.y, direction)) return null;
  const from = tileAt(map, s.x, s.y),
    to = tileAt(map, x, y);
  if (!from || !to) return null;
  // Free movement doesn't trigger step scripts (server.mjs), so script tiles needn't wait.
  if (free) {
    if ([2, 8, 12].includes(to.att)) return null;
  } else {
    // A directional wall blocks only the directions its bits name (game/world/movement.mjs:
    // leaving by bit 1/2/4/7, entering by 3/0/6/5 for up/down/left/right); any other way is a
    // normal step (every step off one waited for the server: a pause crossing a bridge).
    const bits = {up: [1, 3], down: [2, 0], left: [4, 6], right: [7, 5]}[direction];
    if (
      (from.att === 17 && from.attData[0] & (1 << bits[0])) ||
      (to.att === 17 && to.attData[0] & (1 << bits[1]))
    )
      return null;
    // Lights (19) and light dampening (20) are walked over unless their wall flag is set, as on
    // the server (each one waited for the server before: a pause at every lamp).
    // A damage tile (9) that won't kill is walked onto at once too (the server takes the HP; a
    // step onto one used to wait for its answer: a pause at every such tile).
    const open = t =>
      WALKABLE.has(t.att) ||
      (t.att === 19 && !(t.attData[2] & 1)) ||
      (t.att === 20 && !(t.attData[3] & 1)) ||
      (t.att === 9 && t.attData[0] < s.hp);
    if (from.att2 === 17 || to.att2 === 17 || !open(to) || !WALKABLE.has(to.att2)) return null;
    if (ui.current.combat?.monsters?.some(m => m.x === x && m.y === y)) return null;
  }
  return {mapId: s.mapId, x, y, direction: DIRS.indexOf(direction), revision: null};
}

// A step taken as the last one ends (a held key) starts where that one ended in time, not at
// the frame that noticed it: no pause of a frame at every tile.
function chained(motion, now) {
  if (!motion) return now;
  const end = motionEnd(motion);
  return now >= end && now - end < 70 ? end : now;
}

function move(direction, {running = false} = {}) {
  const now = performance.now();
  if (
    !ui.ready ||
    ui.busy ||
    ui.pendingMoves.length >= MOVES_AHEAD ||
    !ui.current ||
    now < ui.nextMoveAt ||
    !canStartMove(animations.get('player'), now) ||
    !$('creator').hidden
  )
    return;
  // Staff (any access level) move a tile in two frames through walls and monsters unless
  // Shift is held, which moves them like a player (the original used Alt: in a browser
  // Alt+arrow is Back).
  const free = (ui.current.access ?? 0) > 0 && !running;
  ui.nextMoveAt = now + (free ? 40 : 115);
  const step = predictedStep(direction, free);
  // A step the client can't predict (a wall, a warp, a script tile...) waits for the ones
  // already sent, then goes on its own.
  if (!step) {
    if (ui.pendingMoves.length) {
      ui.nextMoveAt = now;
      return;
    }
    return command('/api/move', free ? {direction, free} : {direction, running});
  }
  // game/world/movement.mjs playerMovementStep: running needs energy (1–255).
  const e = ui.current.state.energy,
    pixels = free ? 16 : running && Number.isInteger(e) && e > 0 && e <= 255 ? 4 : 2,
    old = animations.get('player') ?? {walkFrame: 0};
  animations.set('player', {
    ...old,
    motion: createMotion(ui.current.state, step, chained(old.motion, now), {
      walkFrame: old.walkFrame,
      step: pixels,
    }),
  });
  ui.current = {...ui.current, state: {...ui.current.state, x: step.x, y: step.y, direction: step.direction}};
  ui.pendingMoves.push(step);
  sendPredictedMove(step, direction, running, free);
}

async function sendPredictedMove(step, direction, running, free = false) {
  let receipt = null;
  const sentAt = performance.now();
  try {
    receipt = await api(
      '/api/move',
      free ? {sessionId: ui.sessionId, direction, free} : {sessionId: ui.sessionId, direction, running},
    );
    notePing(performance.now() - sentAt);
  } catch (error) {
    ui.pendingMoves = ui.pendingMoves.filter(m => m !== step);
    if (!ui.pendingMoves.length) settleMove();
    announce(error.message, true);
    if (error.status === 401 || error.status === 404 || error.status === 410)
      calls.endSession('Your session has ended. Please log in again.');
    return;
  }
  step.revision = receipt.revision;
  // Every step answered and the world already at their revision: the server's position stands.
  if (
    ui.pendingMoves.length &&
    ui.pendingMoves.every(m => m.revision !== null && ui.connection.revision >= m.revision)
  ) {
    ui.pendingMoves = [];
    settleMove();
  }
  try {
    const data = await ui.connection.ack(receipt);
    if (data.ok === false && data.message && !['cooldown', 'blocked'].includes(data.event))
      announce(data.message, true);
  } catch (error) {
    announce(error.message, true);
  }
}

// The server's position once it has applied the step (the update arrived first).
function settleMove() {
  const s = ui.connection.wire?.state;
  if (!s || !ui.current) return;
  if (s.mapId === ui.current.state.mapId && s.x === ui.current.state.x && s.y === ui.current.state.y) return;
  const old = animations.get('player') ?? {walkFrame: 0};
  animations.set('player', {
    ...old,
    motion: createMotion(ui.current.state, s, performance.now(), {walkFrame: old.walkFrame}),
  });
  ui.current = {
    ...ui.current,
    state: {...ui.current.state, mapId: s.mapId, x: s.x, y: s.y, direction: s.direction},
  };
}

function facingMonster() {
  const s = ui.current.state,
    [dx, dy] = DELTA[DIRS[s.direction]];
  const monsters = ui.current.combat?.monsters ?? [];
  for (let r = 1; r <= 2; r++) {
    const m = monsters.find(m => m.x === s.x + dx * r && m.y === s.y + dy * r);
    if (m) return m;
  }
  return null;
}

let lastAttackAt = 0;
ui.ctrlHeld = false;

ui.lastTarget = null;

function attack(monster) {
  if (!monster) return;
  ui.lastTarget = monster.name;
  // The full instance id: serial numbers repeat across the areas in view (world merge).
  command('/api/combat', {action: 'attack', instanceId: String(monster.instanceId)}).then(r => {
    if (r) attackedMonsters.add(monster.instanceId);
  });
}

function attackFacing() {
  const now = performance.now();
  // CheckKeys: AttackTimer = Tick + 1000 between Ctrl attacks.
  if (!ui.ready || !ui.current || ui.current.state.hp <= 0 || ui.current.death || now - lastAttackAt < 1000)
    return;
  lastAttackAt = now;
  // A projectile weapon in the weapon slot fires instead of a melee swing.
  if (ui.current.inventory?.items?.some(i => i.equipped && ui.catalog.get(i.objectId)?.type === 10)) {
    command('/api/combat', {action: 'shoot'});
    return;
  }
  const m = facingMonster();
  if (m) {
    attack(m);
    return;
  }
  // Ctrl also attacks a player standing directly ahead (opcode 25).
  const s = ui.current.state,
    [dx, dy] = DELTA[DIRS[s.direction]],
    p = ui.current.players?.find(p => p.x === s.x + dx && p.y === s.y + dy && !p.dead && p.status !== 25);
  if (p) command('/api/combat', {action: 'attackPlayer', playerId: p.id});
}

function pickup() {
  const item = ui.current?.groundItems?.find(i => i.x === ui.current.state.x && i.y === ui.current.state.y);
  if (item) command('/api/pickup', {key: item.key});
  else announce('There is nothing here to pick up.');
}

function cast(id) {
  const skill = /^skill:(\d+)$/.exec(id);
  if (skill) {
    useSkill(Number(skill[1]));
    return;
  }
  const s = ui.current?.spells?.spells?.find(x => x.id === id);
  if (!s) return;
  if (!s.supported) {
    announce(`${s.name} has no effect.`);
    return;
  }
  command('/api/cast', {spellId: id});
}

function inventoryUse(slot) {
  const item = itemAtSlot(slot, ui.current.inventory, ui.catalog);
  if (!item) return;
  const object = ui.catalog.get(item.objectId);
  if (ui.openWindow === 'bank' && slot <= 20) {
    if (item.equipped) {
      announce('Unequip that item before depositing it.');
      return;
    }
    if ([6, 11].includes(object?.type))
      promptAmount(object.id === 6 ? 'Deposit how much?' : 'Deposit how many?', item.value, n =>
        command('/api/bank', {action: 'depositItem', slot: item.slot, amount: n}),
      );
    else command('/api/bank', {action: 'depositItem', slot: item.slot});
    return;
  }
  if (ui.openWindow === 'sell') return;
  if (item.equipped) command('/api/inventory', {action: 'unequip', slot: item.slot});
  else if ([1, 2, 3, 4, 8, 10, 11].includes(object?.type))
    command('/api/inventory', {action: 'equip', slot: item.slot});
  else command('/api/inventory', {action: 'use', slot: item.slot});
}

function inventoryDrop(slot) {
  if (slot > 20) return;
  const item = ui.current.inventory.items.find(i => i.slot === slot);
  if (!item) return;
  if (item.equipped) {
    announce('Unequip that item before dropping it.');
    return;
  }
  const object = ui.catalog.get(item.objectId);
  if ([6, 11].includes(object?.type))
    promptAmount(object.id === 6 ? 'Drop how much?' : 'Drop how many?', item.value, n =>
      command('/api/inventory', {action: 'drop', slot, amount: n}),
    );
  else command('/api/inventory', {action: 'drop', slot});
}

ui.amountCallback = null;

function promptAmount(title, max, callback) {
  $('amount-title').textContent = title;
  const input = $('amount-input');
  input.max = String(max);
  input.value = String(max);
  ui.amountCallback = callback;
  $('amount-prompt').hidden = false;
  input.focus();
  input.select();
}

export {attackFacing, cast, chained, command, inventoryDrop, inventoryUse, move, pickup};

// Called from lower parts of the client through calls (client/calls.mjs).
Object.assign(calls, {attackFacing, cast, chained, command, move});
