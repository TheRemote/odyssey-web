// The browser client's connection (split from public/app.mjs; app.mjs wires the page).
import {
  $,
  DIRS,
  animations,
  attackedMonsters,
  edgeSweep,
  floatTexts,
  particles,
  seenMonsterAttacks,
  transition,
  updateMusic,
  visualEffects,
} from '../app.mjs';
import {WorldConnection} from '../world-connection.mjs';
import {announce, setConnection} from './status.mjs';
import {api, saveSession} from './utils.mjs';
import {chained} from './commands.mjs';
import {chat, receiveChat} from './chat-log.mjs';
import {closeWindow} from './window-control.mjs';
import {combatLine, sessionTrack} from './panels.mjs';
import {createMotion, createAttack, monsterAttackPose} from '../animation.mjs';
import {endSession} from './session.mjs';
import {playSound} from './sound.mjs';
import {refresh} from './window-render.mjs';
import {ui} from './state.mjs';

function createConnection() {
  return new WorldConnection({
    // Versioned map URLs are kept by the browser: a reload doesn't fetch the map again.
    loadMap: ref =>
      api(`/api/map?id=${ref.id}&version=${encodeURIComponent(ref.version)}`, undefined, {cache: 'default'}),
    recover: () => api('/api/state'),
    ticket: id => api('/api/stream-ticket', {sessionId: id}).then(r => r.ticket),
    accept: data => {
      accept(data); // Command results are announced by run(); only unsolicited server events here.
      if (data.message && ['death', 'resurrect', 'damaged', 'message', 'levelup'].includes(data.event))
        announce(data.message, data.event === 'death');
    },
    status: (state, message) => {
      ui.ready = state === 'connected';
      if (state === 'logged-out') {
        endSession(message || 'Your session has ended. Please log in again.');
        return;
      }
      setConnection(
        ui.ready ? '' : state === 'error' ? message || 'World update failed.' : 'Reconnecting to the server…',
      );
      refresh();
    },
  });
}

function accept(data) {
  // Predicted steps the server has not applied yet keep the position of the latest (see
  // move()); a step is applied once an update reaches its receipt's revision.
  if (ui.pendingMoves.length) {
    ui.pendingMoves = ui.pendingMoves.filter(
      m => data.state?.mapId === m.mapId && !(m.revision !== null && data.revision >= m.revision),
    );
    const last = ui.pendingMoves.at(-1);
    if (last) data = {...data, state: {...data.state, x: last.x, y: last.y, direction: last.direction}};
  }
  const {state} = data;
  if (!Number.isInteger(state?.x) || !Number.isInteger(state?.y) || !DIRS[state.direction])
    throw new Error('Invalid position from server.');
  const now = performance.now(),
    previous = ui.current,
    previousMap = previous?.state.mapId;
  if (previous?.sessionId !== data.sessionId) {
    floatTexts.items = [];
    floatTexts.mapId = null;
  }
  floatTexts.accept(data.floatTexts, state.mapId, now);
  visualEffects.accept(data.visualEffects, state.mapId, now);
  // Script messages (PlayerMessage etc.) arrive once, in their original QBColor.
  for (const n of data.notices ?? []) {
    if (typeof n?.text === 'string') chat(n.text, Number.isInteger(n.color) ? n.color % 16 : 14);
    if (Number.isInteger(n?.sound)) playSound(n.sound);
  }
  if (
    previousMap !== state.mapId ||
    previous?.sessionId !== data.sessionId ||
    previous?.worldEpoch !== data.worldEpoch
  ) {
    animations.clear();
    seenMonsterAttacks.clear();
  }
  const actors = [
    ['player', previous?.state, state],
    ...(data.combat?.monsters ?? []).map(m => [
      m.instanceId,
      previous?.combat?.monsters.find(o => o.instanceId === m.instanceId),
      {...m, mapId: state.mapId},
    ]),
    ...(data.players ?? []).map(p => [`player:${p.id}`, previous?.players?.find(o => o.id === p.id), p]),
  ];
  for (const [id, before, next] of actors) {
    const old = animations.get(id) ?? {walkFrame: 0};
    if (before && (before.x !== next.x || before.y !== next.y)) {
      // Your own step speed comes with the result; another player's or a monster's is
      // inferred: a step that arrives before a walk (416 ms) could finish is a run (or a
      // fast monster), animated at 4 px so it keeps up instead of jumping.
      const quick = old.lastStepAt !== undefined && now - old.lastStepAt < 330;
      const step =
        id === 'player'
          ? [4, 16].includes(data.moveStep)
            ? data.moveStep
            : 2
          : old.lastStepAt !== undefined && now - old.lastStepAt < 120
            ? 16
            : quick
              ? 4
              : 2;
      animations.set(id, {
        ...old,
        lastStepAt: now,
        motion: createMotion({...before, mapId: previousMap}, next, chained(old.motion, now), {
          walkFrame: old.walkFrame,
          step,
        }),
      });
    } else if (!animations.has(id)) animations.set(id, old);
  }
  if (data.ok && data.actorEvent === 'player-hit-monster') {
    animations.set('player', {...animations.get('player'), attack: createAttack('player-hit-monster', now)});
    playSound(data.damage === 0 ? 3 : 2);
  }
  // Your spells and arrows hurt monsters through scripts and projectiles (no melee event): for a
  // few seconds after you cast or shoot, a monster losing health plays the hit sound (once per
  // update), as a melee blow does.
  if (data.ok && (data.event === 'cast' || data.event === 'shoot')) ui.rangedAt = now;
  if (
    now - ui.rangedAt < 3000 &&
    data.actorEvent !== 'player-hit-monster' &&
    previous?.combat?.monsters &&
    data.combat?.monsters
  ) {
    const before = new Map(previous.combat.monsters.map(m => [m.instanceId, m.hp]));
    if (data.combat.monsters.some(m => before.has(m.instanceId) && m.hp < before.get(m.instanceId)))
      playSound(2);
  }
  // A successful skill swings like an attack, silently (modSkills.bas packet 42).
  if (data.ok && data.actorEvent === 'player-skill')
    animations.set('player', {...animations.get('player'), attack: createAttack('player-hit-monster', now)});
  if (
    data.projectileEffect?.id !== previous?.projectileEffect?.id &&
    data.projectileEffect?.phase === 'travel'
  )
    animations.set('player', {...animations.get('player'), attack: createAttack('player-projectile', now)});
  for (const e of data.actorActions ?? [])
    if (e.id !== data.self && ['melee', 'cast', 'skill'].includes(e.kind)) {
      const k = `player:${e.id}`;
      animations.set(k, {
        ...animations.get(k),
        attack: createAttack(e.kind === 'cast' ? 'player-projectile' : 'player-hit-monster', now),
      });
    }
  sessionTrack(previous, data);
  for (const e of data.monsterAttacks ?? []) {
    const actor = data.combat?.monsters.find(m => m.instanceId === e.instanceId);
    // The combat log: a monster's blow at you.
    if (e.target?.kind === 'player' && e.target.player === data.self && actor)
      combatLine(
        e.outcome === 'miss'
          ? `The ${actor.name} misses you.`
          : `The ${actor.name} hits you${e.damage > 0 ? ` for ${e.damage}` : ''}.`,
      );
    const pose = monsterAttackPose(e, actor ? {...actor, mapId: state.mapId} : null, now, seenMonsterAttacks);
    if (pose) {
      animations.set(actor.instanceId, {...animations.get(actor.instanceId), attack: pose});
      playSound(e.outcome === 'miss' ? 3 : 2);
    }
  }
  if (previous && previous.state.hp > 0 && state.hp <= 0) playSound(8);
  // modProcess.bas packet 51 (you killed the monster) plays sound 9 with the new experience.
  if (
    previous?.character &&
    data.character &&
    (data.character.experience > previous.character.experience ||
      data.character.level > previous.character.level)
  )
    playSound(9);
  if (
    (previous?.inventory?.level && data.inventory?.level > previous.inventory.level) ||
    (previous?.character && data.character && data.character.level > previous.character.level)
  ) {
    ui.levelUpAt = performance.now();
    for (let i = 0; i < 24; i++)
      particles.emit(state.x * 32 + 16, state.y * 32, {
        color: '255,215,90',
        spread: 30,
        rise: 0.05,
        life: 1100,
      });
  }
  if (previous?.character && data.character && data.character.level > previous.character.level)
    chat(`Level Up!  You are now Level ${data.character.level}!`, 12); // modProcess.bas packet 59
  // modOdyssey.bas Transition: walking off a map's edge plays 1, a warp plays 6. On the
  // stitched world maps a warp tile can land on the same map, so the move's own result
  // decides ('warp' or 'exit'); other map changes (script and staff warps) play 6.
  if (previous && data.event === 'warp') playSound(6);
  else if (previousMap !== undefined && previousMap !== state.mapId) {
    playSound(data.event === 'exit' ? 1 : 6);
    // Walking off a map's edge: a sweep from that side instead of the fade (fx.mjs EdgeSweep).
    if (data.event === 'exit') {
      edgeSweep.begin(state.direction ?? 0, performance.now());
      transition.key = state.mapId;
      transition.pos = {x: state.x, y: state.y};
    }
  }
  receiveChat(data);
  ui.sessionId = data.sessionId;
  saveSession(ui.sessionId);
  ui.current = data;
  if (previousMap !== state.mapId) {
    if (previousMap !== undefined) closeWindow();
    attackedMonsters.clear(); // HP bars are per monster instance on this map
  }
  // The location name, its friendly/PK colour and the music follow the zone underfoot.
  const zone = data.zone ?? {name: data.map.name, flags: 0, music: 0},
    zoneKey = `${state.mapId}:${zone.name}:${zone.flags}:${zone.music}`;
  if (zoneKey !== ui.lastZoneKey) {
    ui.lastZoneKey = zoneKey;
    $('location').textContent = `[${zone.name || data.map.name || 'Unnamed'}]`;
    $('location').className = `location${zone.flags & 1 ? ' safe' : zone.flags & 64 ? ' pk' : ''}`;
    updateMusic();
  }
  scheduleRefresh();
}

// Several updates in one frame (a crowd: dozens a second) share one refresh of the panels,
// made before the next paint (each update refreshed them all and compared their contents).
let refreshQueued = false;

function scheduleRefresh() {
  if (refreshQueued) return;
  refreshQueued = true;
  requestAnimationFrame(() => {
    refreshQueued = false;
    refresh();
  });
}

export {createConnection};
