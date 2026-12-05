// Generic unchanged-source monster hooks. Private corpus is never a route.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {ScriptRuntime, commitScriptContext} from '../scripting/runtime.mjs';
import {emptyRemnant} from './simulation.mjs';
const corpus = JSON.parse(readFileSync(new URL('../../data/game/scripts.json', import.meta.url), 'utf8'));
for (const row of corpus.rows)
  if (createHash('sha256').update(row.source).digest('hex') !== row.sourceSha256)
    throw new Error('Private monster script provenance mismatch');
const executableCorpus = corpus; // corrections and world conversion are applied at build time
const NPCS = new Map(
  JSON.parse(readFileSync(new URL('../../data/game/npcs.json', import.meta.url), 'utf8')).npcs.map(n => [
    n.id,
    n,
  ]),
);
const STRING_RESULT = new Set(
  corpus.natives.filter(n => n.result === 'STRING').map(n => n.name.toUpperCase()),
);
export class MonsterScripts {
  constructor(registry, {rng = Math.random, simulation = null, maps = null, services = null} = {}) {
    const bindings = new Map(registry);
    // Draw lazily in source call order, never pre-fill a guessed random tape.
    // The outer game transaction owns RNG replay on a failed durable commit.
    const draw = () => {
      const value = rng();
      if (!Number.isFinite(value) || value < 0 || value >= 1)
        throw new Error('Invalid authoritative random draw');
      return value;
    };
    const spawnSimulation = simulation ? Object.assign(Object.create(simulation), {rng: draw}) : null;
    const validPlayer = p => Number.isInteger(p) && p >= 1 && p <= 80;
    const playerAt = (c, p) => c.players?.[p] ?? (p === c.playerId ? c.session : undefined);
    // Authority is the provided isolated world roster, not a global session
    // lookup. Unoccupied VB player slots have zero fields, not fake players.
    const getPlayerFlag = bindings.get('GETPLAYERFLAG');
    const setPlayerFlag = bindings.get('SETPLAYERFLAG');
    const queueMessage = (vm, player, text, color) => {
      if (
        typeof text !== 'string' ||
        text.length > 4096 ||
        text.includes('\0') ||
        // eslint-disable-next-line no-control-regex -- the Windows-1252 characters, NUL excluded
        /[^\x01-\xff\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192\u02c6\u02dc\u2013\u2014\u2018-\u201e\u2020-\u2022\u2026\u2030\u2039\u203a\u20ac\u2122]/.test(
          text,
        )
      )
        throw new Error('Unsupported ANSI context or text bounds');
      if (!Number.isInteger(color) || color < 0) throw new Error('Invalid message color');
      if (vm.messages.length >= 100) return 0; // output cap: the script carries on
      vm.messages.push({player, text, color: color % 16});
    };
    // These capabilities address actual source map runtimes, not array
    // positions or a fabricated current-map-only actor list.
    // Monster state is per area (docs/world-merge.md); ids here are area ids.
    const stateAt = (c, id) => {
      const map = services?.mapSlots.get(id) ?? maps?.get(id);
      if (!simulation || !map || !c.monsterMaps || typeof c.monsterMaps !== 'object')
        throw new Error('Monster map capability unavailable');
      const state = c.monsterMaps[id] ?? (c.monsterMaps[id] = simulation.create(map));
      if (!simulation.validate(map, state)) throw new Error('Invalid monster map capability');
      return {map, state};
    };
    // A script's (world map, monster index) -> (area id, slot); index = area ordinal * 21 + slot.
    const resolve = (id, index) => {
      if (!Number.isInteger(id) || id < 1 || id > 3000 || !Number.isInteger(index) || index < 0) return null;
      if (!services) return index <= 20 ? {area: id, slot: index} : null;
      const at = services.mapSlots.monster(id, index);
      return at ? {area: at.area.id, slot: at.slot} : null;
    };
    const validActor = (id, index) => !!resolve(id, index);
    const actorAt = (c, id, index) => {
      const at = resolve(id, index),
        {state} = stateAt(c, at.area);
      return (
        state.monsters.find(m => m.index === at.slot) ?? (state.remnants[at.slot] ??= emptyRemnant(at.slot))
      );
    }; // a script may set a target on it
    // The natives by theme (below the class); each gets the helpers above that it uses.
    const helpers = {
      actorAt,
      bindings,
      draw,
      getPlayerFlag,
      maps,
      playerAt,
      queueMessage,
      resolve,
      services,
      setPlayerFlag,
      simulation,
      spawnSimulation,
      stateAt,
      validActor,
      validPlayer,
    };
    bindUnavailableNatives(this, helpers);
    bindRandomAndFlagNatives(this, helpers);
    bindPlayerNatives(this, helpers);
    bindMessageNatives(this, helpers);
    bindTimerNatives(this, helpers);
    bindMonsterNatives(this, helpers);
    services?.install(bindings, {stateAt, playerAt, draw});
    // Base single-owner bindings are adapted to the actual authoritative roster.
    // World/multi-actor services installed above keep their own routing.
    for (const [name, original] of registry) {
      if (
        bindings.get(name) !== original ||
        !(
          /^(GETPLAYER|SETPLAYER|GIVEPLAYER)/.test(name) ||
          ['PLAYERMESSAGE', 'HASOBJ', 'TAKEOBJ', 'GIVEOBJ', 'CREATEPLAYERFLOATTEXT'].includes(name)
        )
      )
        continue;
      bindings.set(name, ([p, ...args], c, vm) => {
        // An unoccupied VB player slot has zeroed fields: getters read 0/"", setters
        // and messages to it have no effect (modScript.bas player accessors).
        const session = validPlayer(p) ? playerAt(c, p) : null;
        if (!session) return STRING_RESULT.has(name) ? '' : 0;
        const start = vm?.messages.length ?? 0;
        const value = original([1, ...args], {...c, playerId: 1, mapId: session.state.mapId, session}, vm);
        for (const message of vm?.messages.slice(start) ?? []) if (message.player === 1) message.player = p;
        return value;
      });
    }
    // Overrides here (and in the live services) already route other players
    // themselves; the runtime only re-targets the untouched base natives.
    const base = new Map(registry);
    for (const [name, fn] of bindings)
      if (base.get(name) !== fn)
        bindings.set(
          name,
          Object.assign((...a) => fn(...a), {routesPlayers: true}),
        );
    // Host glue (not original source): lets a player's own attack request run the
    // AttackPlayer native exactly as script-initiated PvP does (modProcess.bas Case 25).
    const host = {
      ...executableCorpus,
      rows: [
        ...executableCorpus.rows,
        {
          name: '__HOSTPVP',
          source:
            'Function Main(A As Long, T As Long, D As Long) As Long\nMain = AttackPlayer(A, T, D)\nEnd Function',
          host: true,
        },
        {
          name: '__HOSTMAGICPVP',
          source:
            'Function Main(A As Long, T As Long, D As Long) As Long\nMain = MagicAttackPlayer(A, T, D)\nEnd Function',
          host: true,
        },
      ],
    };
    this.runtime = new ScriptRuntime(host, bindings);
  }
  receipt(result) {
    return {
      ...result,
      provenance: result.scripts.map(name => {
        const row = this.runtime.rows.get(name.toUpperCase());
        return {
          name,
          sourceSha256: row.originalSourceSha256 ?? row.sourceSha256,
          ...(row.compatibilityCorrections
            ? {
                executionMode: 'compatibility-corrected',
                executedSourceSha256: row.sourceSha256,
                corrections: structuredClone(row.compatibilityCorrections),
              }
            : {}),
        };
      }),
    };
  }
  execute(name, context, limits = {}) {
    return this.receipt(this.runtime.execute(name, context, limits));
  }
  // Whether any player's timer is due (the same checks as runDueTimers, on the live
  // context): with none due there is nothing to stage, so the whole context is not copied.
  anyDue(context) {
    if (!Number.isSafeInteger(context.now) || context.now < 1)
      throw new Error('Timer lifecycle context unavailable');
    for (let player = 1; player <= 80; player++) {
      if (!context.players?.[player] && !(player === context.playerId && context.session)) continue;
      const table = player === context.playerId ? context.runtimeTimers : context.playerTimers?.[player];
      if (table === undefined && player !== context.playerId) continue;
      if (!Array.isArray(table) || table.length !== 20)
        throw new Error('Timer lifecycle context unavailable');
      if (table.some(timer => timer && timer.due > 0 && context.now >= timer.due)) return true;
    }
    return false;
  }
  runDueTimers(context, limits = {}) {
    if (!this.anyDue(context)) return [];
    const staged = structuredClone(context),
      results = [];
    const remaining = {instructions: 20000, memory: 1048576, ...limits};
    if (!Number.isSafeInteger(staged.now) || staged.now < 1)
      throw new Error('Timer lifecycle context unavailable');
    for (let player = 1; player <= 80; player++) {
      if (!staged.players?.[player] && !(player === staged.playerId && staged.session)) continue;
      const table = player === staged.playerId ? staged.runtimeTimers : staged.playerTimers?.[player];
      if (table === undefined && player !== staged.playerId) continue;
      if (!Array.isArray(table) || table.length !== 20)
        throw new Error('Timer lifecycle context unavailable');
      for (let slot = 0; slot < 20; slot++) {
        const timer = table[slot];
        if (timer && timer.due > 0 && staged.now >= timer.due) {
          table[slot] = null;
          staged.parameters[0] = player;
          if (remaining.instructions < 1)
            throw new Error('Instruction budget exceeded (monster timer frame)');
          if (remaining.memory < 1) throw new Error('Memory budget exceeded (monster timer frame)');
          const result = this.execute(timer.name, staged, remaining);
          remaining.instructions -= result.instructions;
          remaining.memory -= result.memory;
          results.push(result);
        }
      }
    }
    commitScriptContext(context, staged);
    return results;
  }
}

// Natives that need the live world (combat, warps, effects, guild banks) fail loudly until game/monsters/services.mjs install replaces them.
function bindUnavailableNatives(self, {bindings}) {
  // These need the live world (combat, deaths, warps, effects, guild banks): the live services
  // (game/monsters/services.mjs install) replace every one of them. Without that world (unit
  // tests of the bare runtime) they fail loudly rather than pretend to work.
  for (const name of [
    'GETGUILDBANK',
    'SETGUILDBANK',
    'ATTACKMONSTER',
    'MAGICATTACKMONSTER',
    'ATTACKPLAYER',
    'MONSTERATTACKPLAYER',
    'MONSTERMAGICATTACKPLAYER',
    'RESETMAP',
    'PLAYERWARP',
    'SETPLAYERHP',
    'CREATECHARACTEREFFECT',
    'CREATETILEEFFECT',
    'CREATEMONSTEREFFECT',
  ])
    bindings.set(name, () => {
      throw new Error(`Monster native context unavailable: ${name}`);
    });
}

// Random numbers (drawn lazily, in call order) and player flags.
function bindRandomAndFlagNatives(
  self,
  {bindings, draw, getPlayerFlag, playerAt, setPlayerFlag, validPlayer},
) {
  bindings.set('RANDOM', ([choices]) => {
    // Int(Rnd * NumChoices): a zero bound yields 0, as in the original.
    if (!Number.isInteger(choices)) throw new Error('Invalid Random bound');
    return Math.floor(draw() * choices);
  });
  bindings.set('GETPLAYERFLAG', ([p, index], c, vm) => {
    if (!validPlayer(p) || index < 0 || index > 1000) return 0;
    const session = playerAt(c, p) ?? c.inactivePlayers?.[p];
    if (!session) return 0;
    return getPlayerFlag([1, index], {...c, playerId: 1, session}, vm);
  });
  bindings.set('SETPLAYERFLAG', ([p, index, value], c, vm) => {
    if (!validPlayer(p) || index < 0 || index > 1000) return 0;
    const session = playerAt(c, p) ?? c.inactivePlayers?.[p];
    if (!session) throw new Error('Inactive player flag context unavailable');
    return setPlayerFlag([1, index, value], {...c, playerId: 1, session}, vm);
  });
}

// Players: positions, names, levels, experience.
function bindPlayerNatives(self, {bindings, playerAt, validPlayer}) {
  bindings.set('GETPLAYERMAP', ([p], c) => (validPlayer(p) ? (playerAt(c, p)?.state.mapId ?? 0) : 0));
  for (const name of ['GETPLAYERX', 'GETPLAYERY', 'GETPLAYERUSER', 'GETPLAYERNAME', 'GETPLAYERLEVEL']) {
    const original = bindings.get(name);
    bindings.set(name, ([p, ...args], c, vm) => {
      const session = validPlayer(p) ? playerAt(c, p) : undefined;
      if (!session) return ['GETPLAYERUSER', 'GETPLAYERNAME'].includes(name) ? '' : 0;
      return original([1, ...args], {...c, playerId: 1, mapId: session.state.mapId, session}, vm);
    });
  }
  for (const name of ['GIVEPLAYEREXP', 'GIVEPLAYERELITEEXP']) {
    const giveExp = bindings.get(name);
    bindings.set(name, ([p, amount], c, vm) => {
      const session = validPlayer(p) ? playerAt(c, p) : undefined;
      if (!session) return 0;
      return giveExp([1, amount], {...c, playerId: 1, mapId: session.state.mapId, session}, vm);
    });
  }
}

// Messages to a map, everyone, or through an NPC.
function bindMessageNatives(self, {bindings, maps, playerAt, queueMessage, services}) {
  bindings.set('MAPMESSAGE', ([id, text, color], c, vm) => {
    if (id < 1 || id > 3000) return 0;
    for (let p = 1; p <= 80; p++) if (playerAt(c, p)?.state.mapId === id) queueMessage(vm, p, text, color);
    return 0;
  });
  bindings.set('MAPMESSAGEALLBUT', ([id, except, text, color], c, vm) => {
    if (id < 1 || id > 3000) return 0;
    for (let p = 1; p <= 80; p++)
      if (p !== except && playerAt(c, p)?.state.mapId === id) queueMessage(vm, p, text, color);
    return 0;
  });
  // modScript.bas NPCSay -> client opcode 88: "<NPC> says, "text"" in grey to the map.
  bindings.set('NPCSAY', ([id, text], c, vm) => {
    const npc = NPCS.get((maps?.get(id) ?? services?.mapSlots.get(id))?.npc);
    if (!npc) return 0;
    for (let p = 1; p <= 80; p++)
      if (playerAt(c, p)?.state.mapId === id) queueMessage(vm, p, `${npc.name} says, "${text}"`, 7);
    return 0;
  });
  bindings.set('GLOBALMESSAGE', ([text, color], c, vm) => {
    for (let p = 1; p <= 80; p++) if (playerAt(c, p)) queueMessage(vm, p, text, color);
    return 0;
  });
}

// Script timers.
function bindTimerNatives(self, {bindings, playerAt, validPlayer}) {
  // Source per-player timers:20 slots, first-free, inclusive dispatch.
  // Overflow silently loses the new timer; it does not roll back a kill.
  bindings.set('TIMER', ([p, seconds, name], c, vm) => {
    if (!validPlayer(p) || !playerAt(c, p)) return 0;
    if (!Number.isSafeInteger(c.now) || c.now < 1) throw new Error('Timer lifecycle context unavailable');
    const table = p === c.playerId ? c.runtimeTimers : ((c.playerTimers ??= {})[p] ??= Array(20).fill(null));
    if (!Array.isArray(table) || table.length !== 20) throw new Error('Timer lifecycle context unavailable');
    const slot = table.findIndex(t => t === null);
    if (slot < 0) return 0;
    table[slot] = {due: c.now + Math.max(0, Math.min(86400, seconds)) * 1000, name, player: p};
    if (slot >= 15)
      for (let recipient = 1; recipient <= 80; recipient++)
        if ((playerAt(c, recipient)?.access ?? 0) > 0) {
          if (vm.messages.length >= 100) break;
          vm.messages.push({
            player: recipient,
            color: 7,
            text: `WARNING:  ${playerAt(c, p).name ?? ''} has ${slot + 1} timers running`,
          });
        }
    return 0;
  });
}

// Monsters in an area: reading, targeting, HP, despawning and spawning.
function bindMonsterNatives(
  self,
  {actorAt, bindings, resolve, services, simulation, spawnSimulation, stateAt, validActor},
) {
  for (const [native, field] of [
    ['GETMONSTERTYPE', 'monsterId'],
    ['GETMONSTERHP', 'hp'],
    ['GETMONSTERX', 'x'],
    ['GETMONSTERY', 'y'],
    ['GETMONSTERDIRECTION', 'direction'],
  ])
    bindings.set(native, ([id, index], c) => (validActor(id, index) ? actorAt(c, id, index)[field] : 0));
  bindings.set('SETMONSTERTARGET', ([id, index, p], c) => {
    if (validActor(id, index) && Number.isInteger(p) && p >= 1 && p <= 80) {
      const m = actorAt(c, id, index);
      m.target = p;
      m.targetIsMonster = false;
    }
    return 0;
  });
  bindings.set('SETMONSTERHP', ([id, index, hp], c) => {
    if (validActor(id, index) && hp >= 1 && hp <= 32000) {
      const m = actorAt(c, id, index);
      if (m.monsterId) m.hp = Math.min(hp, simulation.definitions.get(m.monsterId).hp);
    }
    return 0;
  });
  bindings.set('DESPAWNMONSTER', ([id, index], c) => {
    const at = resolve(id, index);
    if (!at) return 0;
    const {map, state} = stateAt(c, at.area);
    return simulation.remove(map, state, at.slot);
  });
  // SpawnMonster: into the area at (x, y) of the world map.
  bindings.set('SPAWNMONSTER', ([id, type, x, y], c) => {
    if (
      !Number.isInteger(id) ||
      id < 1 ||
      id > 3000 ||
      !Number.isInteger(type) ||
      type < 1 ||
      type > 1000 ||
      ![x, y].every(Number.isInteger)
    )
      return 0;
    const area = services ? services.mapSlots.at(id, x, y) : {id};
    if (!area) return 0;
    const {map, state} = stateAt(c, area.id),
      index = Array.from({length: 21}, (_, i) => i).find(i => !state.monsters.some(m => m.index === i));
    if (index === undefined) return 0;
    spawnSimulation.spawn(map, state, index, type, x, y);
    return 1;
  });
}
