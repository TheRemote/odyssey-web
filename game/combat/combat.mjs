import {SharedGroundItems} from '../items/ground.mjs';
import {SharedDoors} from '../world/doors.mjs';
import {SharedGuilds} from '../guilds/state.mjs';
import {SharedAccounts} from '../accounts/accounts.mjs';
import {SharedWorld} from '../world/vacancy.mjs';
// Source-wide authoritative monster/world facade. No map/species allowlists.
import {randomUUID} from 'node:crypto';
import {MonsterSimulation, hitFloat, experienceFloat} from '../monsters/simulation.mjs';
import {LEASH} from '../monsters/motion.mjs';
import {MonsterScripts} from '../monsters/scripts.mjs';
import {MonsterServices, pvpRefusal} from '../monsters/services.mjs';
import {createGameRegistry} from '../scripting/runtime.mjs';
import {tileAt, zoneAt, inBounds, areas, monsterIndex, objectIndex} from '../world/map.mjs';
import {inSight, SIGHT} from '../../public/viewport.mjs';
// World merge (docs/world-merge.md): positions are world coordinates on world maps;
// monster, ground-item and door state is per area (shared.maps is keyed by area id).
// The live world's authoritative combat, monster, script and shared-state engine.
// The areas of a world map overlapping a rectangle, in their usual order: from an index of the
// areas by 12x12 block, built once per map (the Overworld has hundreds of areas, and every step,
// view and frame filtered them all, several times over).
const AREA_BLOCK = 12;
const areaIndexes = new WeakMap();
function areasNear(map, x1, y1, x2, y2) {
  const list = areas(map);
  let index = areaIndexes.get(list);
  if (!index) {
    index = new Map();
    for (const a of list)
      for (let by = Math.floor(a.y1 / AREA_BLOCK); by <= Math.floor(a.y2 / AREA_BLOCK); by++)
        for (let bx = Math.floor(a.x1 / AREA_BLOCK); bx <= Math.floor(a.x2 / AREA_BLOCK); bx++) {
          const k = bx * 65536 + by;
          if (!index.has(k)) index.set(k, []);
          index.get(k).push(a);
        }
    areaIndexes.set(list, index);
  }
  // The areas touching these blocks, de-duplicated and in order, remembered per block rectangle
  // (a few hundred per map); each call keeps only those overlapping its exact rectangle.
  const bx1 = Math.floor(x1 / AREA_BLOCK),
    by1 = Math.floor(y1 / AREA_BLOCK),
    bx2 = Math.floor(x2 / AREA_BLOCK),
    by2 = Math.floor(y2 / AREA_BLOCK),
    key = `${bx1},${by1},${bx2},${by2}`;
  index.candidates ??= new Map();
  let candidates = index.candidates.get(key);
  if (!candidates) {
    const found = new Set();
    for (let by = by1; by <= by2; by++)
      for (let bx = bx1; bx <= bx2; bx++) for (const a of index.get(bx * 65536 + by) ?? []) found.add(a);
    candidates = [...found].sort((p, q) => p.ordinal - q.ordinal);
    index.candidates.set(key, candidates);
  }
  const out = [];
  for (const a of candidates) if (a.x1 <= x2 && a.x2 >= x1 && a.y1 <= y2 && a.y2 >= y1) out.push(a);
  return out;
}

export class SourceCombat {
  constructor(catalog, maps, options = {}) {
    const {now = Date.now, rng = Math.random, characters, ground, hooks} = options;
    this.monsters = new Map(catalog.monsters.map(m => [m.id, structuredClone(m)]));
    this.maps = maps;
    this.now = now;
    this.rng = rng;
    this.characters = characters;
    this.ground = ground;
    this.hooks = hooks;
    this.simulation = new MonsterSimulation(catalog, {
      rng: this.rng,
      characters: this.characters,
      ground: this.ground,
      sharedGround: this.sharedGround,
    });
    // A monster of another area on the tile blocks too (monsters roam past their areas).
    this.simulation.othersAt = (area, x, y) => {
      if (!area?.world) return false;
      const m = this.monsterTile(area.mapId, x, y);
      return !!m && !this.shared.maps[area.id]?.monsters.includes(m);
    };
    this.sharedGround = new SharedGroundItems(options.catalog || catalog, {
      rng: this.rng,
      hooks: this.hooks,
      affixes: this.characters.affixes,
      resetTime: this.ground.resetTime,
    });
    this.services = new MonsterServices({
      simulation: this.simulation,
      characters: this.characters,
      ground: this.ground,
      sharedGround: this.sharedGround,
      maps,
    });
    this.sharedDoors = new SharedDoors({now: this.now, rng: this.rng});
    this.sharedGuilds = new SharedGuilds({now: this.now});
    this.sharedAccounts = new SharedAccounts({now: this.now});
    this.sharedWorld = new SharedWorld({now: this.now, rng: this.rng, resetTime: this.ground.resetTime});
    const objects = {objects: [...this.characters.objects.values()]};
    const registry = createGameRegistry(objects, {
      affixes: this.characters.affixes,
      world: this.characters.config.world,
      maps,
      characters: this.characters,
      monsterCatalog: catalog,
      ground: this.ground,
      bank: options.bank,
      magicName: options.magicName,
      guilds: this.sharedGuilds,
    });
    this.scripts = new MonsterScripts(registry, {
      rng: this.rng,
      simulation: this.simulation,
      maps,
      services: this.services,
    });
    this.shared = {
      maps: {},
      parameters: [0, 0, 0, 0, 0, 0],
      guilds: this.sharedGuilds,
      mapTicks: {},
      ground: this.sharedGround,
      doors: this.sharedDoors,
      accounts: this.sharedAccounts,
      world: this.sharedWorld,
    };
    this.simulation.sharedGround = this.sharedGround;
    // Resetting an area closes the doors inside it; door slots are counted per area.
    this.services.resetDoors = area => {
      const st = this.shared.doors.maps.get(area.mapId ?? area.id);
      if (!st) return;
      for (const kind of ['ordinary', 'key'])
        for (const k of Object.keys(st[kind] ?? {})) {
          const [, x, y] = k.split(':').map(Number);
          if (!area.world || (x >= area.x1 && x <= area.x2 && y >= area.y1 && y <= area.y2))
            delete st[kind][k];
        }
      st.version = (st.version ?? 0) + 1;
    };
    this.sharedDoors.areaOf = (mapId, x, y) => this.services.mapSlots.at(mapId, x, y);
    this.installLiveNatives();
  }
  // provider: the LiveServer roster (players(), slot(session), clients, evict()).
  shareWorld(provider) {
    this.live = provider;
  }
  // Door slots open right now on any map ("map:x:y"), for tile natives.
  openDoorKeys(tick = this.now()) {
    const keys = [];
    for (const st of this.shared.doors.maps.values())
      for (const kind of ['ordinary', 'key'])
        for (const [k, d] of Object.entries(st?.[kind] ?? {})) if ((d?.until ?? 0) >= tick) keys.push(k);
    return keys;
  }
  tile(map, x, y) {
    return tileAt(map, x, y);
  }
  // Areas of the player's world map within sight of (x, y) (monsters there are live).
  // extra: LEASH for monsters, which roam up to LEASH tiles outside their area.
  areasInSight(mapId, x, y, extra = 0) {
    const r = SIGHT + extra;
    return areasNear(this.maps.get(mapId) ?? {spawns: []}, x - r, y - r, x + r, y + r);
  }
  // The live monster on a world tile, from whichever area it belongs to.
  monsterTile(mapId, x, y) {
    for (const a of areasNear(
      this.maps.get(mapId) ?? {spawns: []},
      x - LEASH,
      y - LEASH,
      x + LEASH,
      y + LEASH,
    ))
      if (a.x1 - LEASH <= x && a.x2 + LEASH >= x && a.y1 - LEASH <= y && a.y2 + LEASH >= y) {
        const m = this.shared.maps[a.id]?.monsters.find(m => m.monsterId > 0 && m.x === x && m.y === y);
        if (m) return m;
      }
    return null;
  }
  // Directional walls (Att 17) between a tile and its neighbour.
  walls(map, x, y, direction) {
    return this.simulation.motion.walls(map, x, y, direction);
  }
  // Live actor occupancy for the player-move block (IsVacant includes monsters).
  // The live monster object standing on a tile of the player's map, if any.
  monsterOn(session, x, y) {
    return this.monsterTile(session.state.mapId, x, y);
  }
  monsterAt(session, x, y) {
    return !!this.monsterTile(session.state.mapId, x, y);
  }
  rebind() {
    if (this.live)
      for (const session of Object.values(this.live.players()))
        if (session.combat) {
          session.combat.maps = this.shared.maps;
          session.combat.parameters = this.shared.parameters;
          session.combat.monsters = this.shared.maps[session.combat.areaId]?.monsters ?? [];
        }
  }
  release(index) {
    if (!this.shared) return;
    for (const [id, state] of Object.entries(this.shared.maps))
      if (state.occupants.includes(index))
        this.simulation.part(this.services.mapSlots.get(Number(id)), state, index, this.now());
  }
  disconnect(session, index) {
    if (!session?.combat) return;
    const c = this.context(session),
      position = {
        mapId: session.state.mapId,
        x: session.state.x,
        y: session.state.y,
        direction: session.state.direction,
      },
      caps = this.capabilities(c);
    if (c.session.combat.areaId !== null && c.session.combat.areaId !== undefined) {
      const old = this.services.mapSlots.get(c.session.combat.areaId);
      if (old) this.services.part(c, index, caps, old);
    }
    if (c.session.combat.zoneMap !== undefined) this.services.transition(c, index, caps, null);
    Object.assign(session.state, position);
    delete session.combat;
  }
  createState() {
    return {
      kind: 'source',
      runtimeId: randomUUID(),
      attackSerial: 0,
      mapId: null,
      areaId: null,
      lastTick: null,
      playerTick: null,
      nextAttack: 0,
      parameters: [0, 0, 0, 0, 0, 0],
      runtimeTimers: Array(20).fill(null),
      maps: {},
      monsters: [],
    };
  }
  // A player's book.maps is normally the shared monster state itself, which step()
  // validates area by area as it runs them; re-checking every hosted area each time a
  // player's context is built (every tick) was the server's second-largest cost.
  validate(book) {
    return (
      book === undefined ||
      (!!book &&
        book.kind === 'source' &&
        book.maps &&
        (book.maps === this.shared.maps ||
          Object.entries(book.maps).every(
            ([id, state]) =>
              !!this.services.mapSlots.get(Number(id)) &&
              this.simulation.validate(this.services.mapSlots.get(Number(id)), state),
          )))
    );
  }
  supported(session, map) {
    return !!map && this.maps.has(map.id) && session.state.mapId === map.id;
  }
  ready(session) {
    return !session.character
      ? 'Select a character class.'
      : ![0, 1].includes(session.gender) || !Number.isInteger(session.sprite)
        ? 'Choose an original appearance before source combat.'
        : !this.characters.combatEquipmentSupported(session)
          ? 'Invalid source equipment.'
          : '';
  }
  context(session, tick = this.now()) {
    session.combat ??= this.createState();
    if (!this.validate(session.combat)) throw new Error('Invalid source monster world');
    for (const field of ['access', 'guild', 'status']) if (session[field] === undefined) session[field] = 0;
    const book = session.combat;
    {
      const playerId = this.live?.slot?.(session);
      if (!playerId) throw new Error('Player is not connected to the live world');
      // The roster, timers, guilds and open doors are the same for every player of a
      // tick: built once per tick (a frame builds a context per player), fresh otherwise.
      let shared = this.tickShared;
      if (
        !shared ||
        shared.tick !== tick ||
        shared.maps !== this.shared.maps ||
        shared.revision !== this.live.revision
      ) {
        const players = Object.fromEntries(
          Object.entries(this.live.players()).filter(([, s]) => !this.ready(s)),
        );
        for (const s of Object.values(players)) {
          s.combat ??= this.createState();
          s.combat.maps = this.shared.maps;
          s.combat.parameters = this.shared.parameters;
        }
        shared = {
          tick,
          maps: this.shared.maps,
          revision: this.live.revision,
          players,
          playerTimers: Object.fromEntries(
            Object.entries(players).map(([id, s]) => [id, s.combat.runtimeTimers]),
          ),
          guilds: Object.fromEntries(this.shared.guilds.guilds),
          openDoors: this.openDoorKeys(tick),
        };
        this.tickShared = shared;
      }
      return {
        playerId,
        mapId: session.state.mapId,
        session,
        players: shared.players,
        monsterMaps: this.shared.maps,
        sharedGroundMaps: Object.fromEntries(this.shared.ground.maps),
        parameters: this.shared.parameters,
        runtimeTimers: book.runtimeTimers,
        playerTimers: shared.playerTimers,
        guilds: shared.guilds,
        openDoors: [...shared.openDoors],
        now: tick,
      };
    }
  }
  mapState(c, id) {
    const map = this.services.mapSlots.get(id);
    if (!map) throw new Error(`Undecoded source map ${id}`);
    return {map, state: c.monsterMaps[id] ?? (c.monsterMaps[id] = this.simulation.create(map))};
  }
  // The script context's ground areas back into the shared map, changing only what changed.
  syncGround(c) {
    const m = this.shared.ground.maps,
      o = c.sharedGroundMaps;
    let n = 0;
    for (const k in o) {
      n++;
      const id = Number(k);
      if (m.get(id) !== o[k]) m.set(id, o[k]);
    }
    if (m.size !== n) for (const id of [...m.keys()]) if (!Object.hasOwn(o, id)) m.delete(id);
  }
  invoke(c, name, args, limits = {}) {
    // An absent hook (most zones have no JOINZONE/PARTZONE script) runs nothing and
    // returns 0, as the runtime would, without staging a copy of the whole context.
    if (!this.scripts.runtime.rows.has(String(name).toUpperCase())) return 0;
    // Include ordinary drops created since this hook context was prepared.
    c.sharedGroundMaps = Object.fromEntries(this.shared.ground.maps);
    args.forEach((v, i) => (c.parameters[i] = v));
    const result = this.scripts.execute(name, c, limits);
    const receipts = (c.session.combat.sourceReceipts ??= []);
    receipts.push(result.provenance);
    if (receipts.length > 64) receipts.shift();
    (c.messages ??= []).push(...result.messages);
    (c.floatTexts ??= []).push(...result.floatTexts);
    // Output caps limit what is shown (the original had none); the script's effects stand.
    if (c.messages.length > 100) c.messages.length = 100;
    if (c.floatTexts.length > 100) c.floatTexts.length = 100;
    this.syncGround(c);
    return result.value;
  }
  // Split script output into the host's own notices and deliveries for others.
  fanout(c) {
    const own = [],
      others = [];
    // modCombat.bas packet 57: "Your <object> breaks!" (yellow) to the owner.
    for (const {account, name} of this.characters.broken.splice(0)) {
      const slot = Object.entries(c.players ?? {}).find(([, s]) => s.accountUsername === account)?.[0];
      if (slot) (c.messages ??= []).push({player: Number(slot), text: `Your ${name} breaks!`, color: 14});
    }
    // A message may be a sound (e.g. the victim's "Player Hit You", modProcess.bas Case 49).
    for (const m of c.messages ?? [])
      (m.player === c.playerId ? own : others).push(
        m.sound ? {player: m.player, sound: m.sound} : {player: m.player, text: m.text, color: m.color},
      );
    for (const b of c.broadcasts ?? [])
      for (const [slot, s] of Object.entries(c.players ?? {})) {
        const p = Number(slot);
        if (b.player && b.player !== p) continue;
        if (b.map !== null && s.state?.mapId !== b.map) continue;
        if (b.except?.includes(p)) continue;
        if (b.near && !(s.state?.mapId === b.near.mapId && inSight(s.state.x, s.state.y, b.near.x, b.near.y)))
          continue;
        (p === c.playerId ? own : others).push(
          b.sound ? {player: p, sound: b.sound} : {player: p, text: b.text, color: b.color},
        );
      }
    return {own, others};
  }
  // The host's own script lines keep their colour and sound as notices (like runHook).
  output(c, result) {
    this.sync(c);
    const {own, others} = this.fanout(c);
    return {
      ...result,
      message: result.message || '',
      notices: [
        ...(result.notices ?? []),
        ...own.map(m => (m.sound ? {sound: m.sound} : {text: m.text, color: m.color})),
      ],
      deliveries: [...(result.deliveries ?? []), ...others],
      floatTexts: c.floatTexts ?? [],
      visualEffects: c.visualEffects ?? [],
      monsterAttacks: c.monsterAttacks ?? [],
    };
  }
  // Live-world natives that act on shared map state rather than one session.
  installLiveNatives() {
    const registry = this.scripts.runtime.registry;
    // World.Flag(0–255) is one server-wide table (modScript.bas GetFlag/SetFlag), not per player.
    this.scriptFlags ??= {};
    // modScript.bas SetOutdoorLight: one server-wide light level sent to every client.
    this.outdoorLight ??= 0;
    // World-wide output: GlobalMessage/MapMessage (SendAll/SendToMap) and
    // PlayCustomWav reach the whole live roster, not just the script's host.
    const broadcast = (c, entry) => {
      const list = (c.broadcasts ??= []);
      if (list.length < 100) list.push(entry);
    };
    const text = v => {
      if (typeof v !== 'string') throw new Error('ANSI context');
      return v;
    };
    // Map(m).Monster(i) on any map, from the shared monster table (empty slot = zeros).
    // A script's monster index is area ordinal * 21 + slot on the world map.
    const liveMonster = (c, id, index) => {
      const at =
        Number.isInteger(id) && Number.isInteger(index) ? this.services.mapSlots.monster(id, index) : null;
      return at
        ? ((c.monsterMaps?.[at.area.id]?.monsters ?? []).find(m => m.index === at.slot) ?? null)
        : null;
    };
    // Guild(1–255) record getters/setters on the shared guild table.
    const guild = id =>
      Number.isInteger(id) && id >= 1 && id <= 255 ? (this.shared.guilds.guilds.get(id) ?? null) : null;
    // ReadIniStr/WriteIniStr (modScript.bas ReadStrScript/WriteStrScript): the
    // original kept these in scriptini\<file>.ini. The player market (MARS*) and
    // guild boards depend on them; here they live in the persisted world save.
    this.scriptIni ??= {};
    const iniKey = (file, heading, name) => {
      file = text(file);
      if (file.length >= 16) return null;
      return [file.toUpperCase(), text(heading).toUpperCase(), text(name).toUpperCase()];
    };
    // World-merge natives (docs/world-merge.md): converted scripts use these where an
    // original map is now part of a bigger one.
    const inRect = (s, id, x1, y1, x2, y2) =>
      s?.state?.mapId === id && s.state.x >= x1 && s.state.x <= x2 && s.state.y >= y1 && s.state.y <= y2;
    const slotsIn = (c, id, x1, y1, x2, y2) =>
      Object.entries(c.players ?? {})
        .filter(([, s]) => inRect(s, id, x1, y1, x2, y2))
        .map(([slot]) => Number(slot));
    const nearby = (c, p) => {
      const s = c.players?.[p];
      return s ? {mapId: s.state.mapId, x: s.state.x, y: s.state.y} : null;
    };
    const zone = (id, x, y) => {
      const map = this.maps.get(id);
      return map && inBounds(map, x, y) ? zoneAt(map, x, y) : null;
    };
    // Quests (game/quests/quests.mjs): CompleteQuest(Player, Quest) marks it complete for the
    // player (once; it clears a waypoint to it) and tells them; QuestCompleted(Player, Quest)
    // is -1 when they have completed it.
    const questPlayer = (c, p) => c.players?.[p] ?? (p === c.playerId ? c.session : null);

    // The natives by theme (below the class); each gets the helpers above that it uses.
    const helpers = {
      broadcast,
      guild,
      inRect,
      iniKey,
      liveMonster,
      nearby,
      questPlayer,
      registry,
      slotsIn,
      text,
      zone,
    };
    installLiveFlagNatives(this, helpers);
    installLiveMessageNatives(this, helpers);
    installLiveMonsterNatives(this, helpers);
    installLiveGuildNatives(this, helpers);
    installLivePlayerNatives(this, helpers);
    installLiveWorldNatives(this, helpers);
    installLiveQuestNatives(this, helpers);
  }
  // Run one unchanged original hook (e.g. MAPSAY<map>, BROADCAST) for a live
  // player. Returns the script's Main value (0 = continue, nonzero = Stop) and
  // the PlayerMessage lines addressed to that player. A hook that needs an
  // unported native fails closed to "continue" without committing anything.
  runHook(session, name, args) {
    if (!this.scripts.runtime.rows.has(String(name).toUpperCase()))
      return {present: false, value: 0, notices: []};
    if (this.ready(session)) return {present: true, value: 0, notices: []};
    const c = this.context(session);
    let value;
    // Player-triggered hooks loop over the whole roster (party lists etc.); allow
    // a larger, still bounded, instruction budget than per-tick monster hooks.
    try {
      value = this.invoke(c, name, [c.playerId, ...args], {instructions: 400000});
    } catch (error) {
      console.error(`Hook ${name} unavailable:`, error.message);
      this.onScriptError?.(name, error.message, session);
      return {present: true, value: 0, notices: [], error: error.message};
    }
    // String parameters are call-local; never leave them in the shared slots.
    for (let i = 0; i < c.parameters.length; i++)
      if (typeof c.parameters[i] === 'string') c.parameters[i] = 0;
    this.sync(c);
    const {own, others} = this.fanout(c);
    const notices = own.map(({text, color, sound}) => (sound ? {sound} : {text, color})),
      deliveries = others;
    return {
      present: true,
      value,
      notices,
      deliveries,
      floatTexts: (c.floatTexts ?? []).filter(f => f.kind === 'number' || f.text?.length > 1),
      visualEffects: c.visualEffects ?? [],
      projectiles: c.projectileRequests ?? [],
    };
  }
  inspectPlayer(session, targetId) {
    const reject = message => ({ok: false, event: 'blocked', message});
    if (this.ready(session) || !session.name)
      return reject(this.ready(session) || 'Choose a public name first.');
    const target = this.live?.players()[targetId];
    if (!target?.name || this.ready(target)) return reject('That traveler is no longer available.');
    // CLICKPLAYER also casts the targeted click spells (cleric resurrect 90 and
    // damnation 208/196, mage telepathy 94, sacrifice 96, evil eye 204).
    const c = this.context(session);
    this.invoke(c, 'CLICKPLAYER', [c.playerId, targetId]);
    // modProcess.bas Case 27: CLICKPLAYER, then the description as white text (packet 56, colour 15).
    const said = (c.messages ?? [])
      .filter(m => m.player === c.playerId)
      .map(({text, color}) => ({text, color}));
    (c.messages ??= []).push({
      player: c.playerId,
      text: `${target.name}'s Description:  ${target.description ?? ''}`,
      color: 15,
    });
    return this.output(c, {
      ok: true,
      event: 'inspected',
      message: '',
      inspection: {id: targetId, name: target.name, description: target.description ?? '', notices: said},
    });
  }
  // A live monster on the map (any area within sight of the player): {area, state, monster}.
  findMonster(c, map, match) {
    const s = c.session.state;
    for (const area of this.areasInSight(map.id, s.x, s.y, LEASH)) {
      const {state} = this.mapState(c, area.id),
        monster = state.monsters.find(match);
      if (monster) return {area, state, monster};
    }
    return null;
  }
  attack(session, map, instanceId) {
    const reject = message => ({ok: false, event: 'blocked', message});
    if (!this.supported(session, map) || this.ready(session) || session.death)
      return reject(this.ready(session) || 'Invalid living combat context.');
    const c = this.context(session);
    this.enter(c);
    if (session.state.mapId !== map.id) return this.output(c, reject('Map changed.'));
    const found = this.findMonster(c, map, m => m.instanceId === instanceId);
    if (!found) return this.output(c, reject('Unknown monster instance.'));
    const {area, state, monster: m} = found,
      at = {x: m.x, y: m.y},
      player = {index: c.playerId, session, nextAttack: session.combat.nextAttack},
      result = this.fork(c).playerMelee(area, state, player, m.index, c.now);
    for (const f of [hitFloat(map.id, at.x, at.y, result), experienceFloat(map.id, result)])
      if (f) (c.floatTexts ??= []).push(f);
    session.combat.nextAttack = player.nextAttack;
    // Say why an attack was refused (unless the monster's script already said something).
    const {why, ...rest} = result,
      name = this.monsters.get(m.monsterId)?.name ?? 'monster';
    const said = (c.messages ?? []).some(x => x.player === c.playerId && x.text);
    const tell = text => {
      rest.notices = [...(rest.notices ?? []), {text, color: 7}];
    };
    if (why === 'zone') tell('You cannot attack monsters here.');
    else if (why === 'script' && !said) tell(`The ${name} cannot be attacked.`);
    return this.output(c, rest);
  }
  // modProcess.bas Case 25: friendly maps refuse; 850 ms attack timer; the
  // AttackPlayer native applies guild/PK-map/safe-tile rules, armour, hooks and death.
  attackPlayer(session, map, targetSlot) {
    const reject = message => ({ok: false, event: 'blocked', message});
    if (!this.supported(session, map) || this.ready(session) || session.death || session.state.hp <= 0)
      return reject(this.ready(session) || 'You are dead!');
    const now = this.now();
    if (now <= (session.combat.pvpReadyAt ?? 0)) return {ok: false, event: 'cooldown', message: ''};
    const target = this.live.players()[targetSlot];
    if (!target || target === session || target.death || target.state.mapId !== map.id)
      return reject('That player is not here.');
    if (!this.walls(map, session.state.x, session.state.y, session.state.direction)) return reject('');
    // Refuse before the swing wears the weapon, as the original did.
    const refusal = pvpRefusal(map, session, target);
    if (refusal) return reject(refusal);
    const c = this.context(session);
    this.enter(c);
    session.combat.pvpReadyAt = now + 850;
    const damage = this.characters.playerDamage(session);
    this.invoke(c, '__HOSTPVP', [c.playerId, targetSlot, Math.max(0, Math.min(255, damage))]);
    const hit = (c.playerAttacks ?? []).find(a => a.attacker === c.playerId && a.target === targetSlot);
    if (!hit) return this.output(c, reject(''));
    // DirectXClient modProcess.bas Case 49 "Player Hit You": the victim hears the hit (sound 2).
    (c.messages ??= []).push({player: targetSlot, sound: 2});
    return this.output(c, {ok: true, event: 'player-hit', actorEvent: 'player-hit-monster', message: ''});
  }
  // A projectile reaching another player (client pttProject → packet 79 kinds 3/4,
  // ProcessScriptProjectile): magic uses MagicAttackPlayer, other projectiles
  // ProjectileAttackPlayer (no melee range limit). Same guild/PK/safe-tile rules.
  projectileHitPlayer(session, map, targetSlot, damage, magic) {
    const reject = () => ({ok: false, event: 'blocked', message: ''});
    if (!Number.isInteger(damage) || damage < 0 || damage > 255 || this.ready(session) || session.death)
      return reject();
    const target = this.live.players()[targetSlot];
    if (!target || target === session || target.death || target.state.mapId !== map.id) return reject();
    const c = this.context(session);
    this.enter(c);
    c.projectileAttack = !magic;
    this.invoke(c, magic ? '__HOSTMAGICPVP' : '__HOSTPVP', [c.playerId, targetSlot, damage]);
    const hit = (c.playerAttacks ?? []).find(a => a.attacker === c.playerId && a.target === targetSlot);
    if (!hit) return this.output(c, reject());
    (c.messages ??= []).push({player: targetSlot, sound: 2}); // Case 49 "Player Hit You"
    return this.output(c, {ok: true, event: 'player-hit', message: ''});
  }
  // Players a projectile collides with (client pttProject): living, on the map,
  // not the shooter; a guild member's shot passes through guildless players
  // except on friendly or PK maps.
  projectileBlocker(session, map, x, y) {
    for (const [slot, p] of Object.entries(this.live.players())) {
      if (
        p === session ||
        p.death ||
        p.state.hp <= 0 ||
        p.state.mapId !== map.id ||
        p.state.x !== x ||
        p.state.y !== y
      )
        continue;
      const flags = zoneAt(map, x, y).flags;
      if (session.guild > 0 && !(p.guild > 0) && !(flags & 1) && !(flags & 64)) continue;
      return Number(slot);
    }
    return null;
  }
  // /god resetmap (modProcess.bas opcode 18 Case 8 → modServer.bas ResetMap).
  resetMap(session, _map) {
    const c = this.context(session);
    this.enter(c);
    const area = this.services.mapSlots.of(session);
    if (!area) return false;
    const {map: a, state} = this.mapState(c, area.id);
    this.services.resetMap(c, a, state, this.rng);
    this.sync(c);
    return true;
  }
  killPlayer(session, map, position) {
    if (!this.supported(session, map) || this.ready(session) || session.death || session.state.hp <= 0)
      return {ok: false, event: 'blocked', message: this.ready(session) || 'Invalid source death context.'};
    const c = this.context(session);
    this.enter(c);
    if (position) Object.assign(session.state, position);
    // Damage tile (modMovement.bas Case 9): SendAll packet 110, then PlayerDied.
    this.services.life.announceDeath(c, c.playerId);
    this.services.life.kill(c, c.playerId, -1, this.capabilities(c));
    return this.output(c, {ok: true, event: 'death', message: ''});
  }
  playerMoved(session, map) {
    if (!this.supported(session, map) || this.ready(session) || session.death) return false;
    const c = this.context(session);
    this.enter(c);
    let acquired = false;
    for (const area of this.areasInSight(map.id, session.state.x, session.state.y, LEASH)) {
      const current = this.mapState(c, area.id);
      if (this.fork(c).playerMoved(current.map, current.state, {index: c.playerId, session})) acquired = true;
    }
    this.sync(c);
    return acquired;
  }
  // A spell's impact on a monster: magic defence (and the caster's Concentration) applies.
  magicHit(session, map, monster, rawDamage) {
    return this.impact(session, map, monster, rawDamage, 'Invalid source magic impact.', (def, raw) =>
      Math.max(0, Math.min(255, raw + this.characters.config.world.StatConcentration - def.magicDefense)),
    );
  }
  // Non-magic projectile impact (arrows, thrown weapons): armour, not magic defence.
  physicalHit(session, map, monster, rawDamage) {
    return this.impact(session, map, monster, rawDamage, 'Invalid projectile impact.', (def, raw) =>
      Math.max(0, Math.min(255, raw) - def.armor),
    );
  }
  // A projectile or spell reaching a monster: checked, the monster's ATTACKMONSTER script asked,
  // then the hit (damageFor: the monster's record and the raw damage give the damage dealt).
  impact(session, map, monster, rawDamage, message, damageFor) {
    const reject = () => ({ok: false, event: 'blocked', message});
    if (
      !Number.isInteger(rawDamage) ||
      rawDamage < 0 ||
      rawDamage > 255 ||
      !this.supported(session, map) ||
      this.ready(session) ||
      session.death ||
      zoneAt(map, session.state.x, session.state.y).flags & 32
    )
      return reject();
    const c = this.context(session);
    this.enter(c);
    if (session.state.mapId !== map.id) return this.output(c, reject());
    const found = this.findMonster(c, map, m => m === monster);
    if (!found) return this.output(c, reject());
    const {area, state, monster: actor} = found;
    if (this.invoke(c, `ATTACKMONSTER${actor.monsterId}`, [c.playerId]) !== 0)
      return this.output(c, reject());
    const damage = damageFor(this.monsters.get(actor.monsterId), rawDamage);
    const at = {x: actor.x, y: actor.y},
      result = this.fork(c).playerHit(area, state, {index: c.playerId, session}, actor, damage);
    for (const f of [hitFloat(map.id, at.x, at.y, result), experienceFloat(map.id, result)])
      if (f) (c.floatTexts ??= []).push(f);
    return this.output(c, result);
  }
  capabilities(c) {
    return {
      stateAt: id => this.mapState(c, id),
      playerAt: (_c, p) => c.players[p],
      draw: this.rng,
      invoke: (name, args) => this.invoke(c, name, args),
    };
  }
  sync(c) {
    this.syncGround(c);
    const s = c.session,
      b = s.combat,
      id = s.state.mapId;
    b.mapId = id;
    b.monsters = b.maps[b.areaId]?.monsters ?? [];
    b.parameters = c.parameters;
    b.runtimeTimers = c.runtimeTimers;
    {
      this.shared.maps = c.monsterMaps;
      this.shared.parameters = c.parameters;
    }
    b.lastPlayer = {mapId: id, x: s.state.x, y: s.state.y, direction: s.state.direction};
  }
  // A player in a new area leaves the old one's occupancy and joins the new one's
  // (monster targets, vacancy reset); crossing zones or maps runs their hooks.
  enter(c) {
    const b = c.session.combat,
      session = c.session,
      area = this.services.mapSlots.of(session),
      areaId = area?.id ?? null,
      caps = this.capabilities(c);
    if (b.areaId !== areaId || b.areaId === undefined) {
      // Walking into another area of the same world map keeps the monsters chasing you.
      if (b.areaId !== null && b.areaId !== undefined) {
        const old = this.services.mapSlots.get(b.areaId);
        if (old)
          this.services.part(c, c.playerId, caps, old, {keepTargets: !!area && old.mapId === area.mapId});
      }
      if (area) this.services.join(c, c.playerId, caps, area);
      b.areaId = areaId;
      b.lastTick = c.now;
      b.playerTick ??= c.now;
      if (areaId !== null) this.shared.mapTicks[areaId] ??= c.now;
    }
    this.services.transition(c, c.playerId, caps, {
      mapId: session.state.mapId,
      x: session.state.x,
      y: session.state.y,
    });
    this.sync(c);
  }
  fork(c) {
    const sim = Object.assign(Object.create(this.simulation), {
      rng: this.rng,
      ground: this.shared.ground,
      hook: (name, args) => this.invoke(c, name, args),
      playerDied: (player, killer, info) => {
        this.services.life.announceDeath(c, player.index, {monsterId: info?.monsterId ?? 0});
        return this.services.life.kill(c, player.index, killer, this.capabilities(c));
      },
    });
    sim.motion = Object.assign(Object.create(this.simulation.motion), {rng: this.rng});
    return sim;
  }
  // One monster phase per live area, then independent player lifecycle phases.
  // MapTimer visits a map once per captured Tick (Server/frmMain.frm:745-783); the
  // world keeps every area within sight of a player live (docs/world-merge.md).
  advanceFrame(sessions, tick = this.now()) {
    if (!this.live) throw new Error('Shared monster frame requires a live world');
    const results = new Map(),
      hosts = new Map();
    for (const session of new Set(sessions)) {
      const map = this.maps.get(session.state.mapId);
      if (!this.supported(session, map) || this.ready(session)) {
        results.set(session, {ok: false, event: 'blocked', message: this.ready(session)});
        continue;
      }
      const c = this.context(session, tick);
      this.enter(c);
      for (const area of this.areasInSight(map.id, session.state.x, session.state.y, LEASH))
        if (!hosts.has(area.id)) hosts.set(area.id, session);
      results.set(session, {ok: true, event: 'tick', message: ''});
    }
    this.resetStale(hosts, tick);
    const merge = (a, b) => ({
      ...a,
      ...b,
      message: [a.message, b.message].filter(Boolean).join('\n'),
      notices: [...(a.notices ?? []), ...(b.notices ?? [])],
      deliveries: [...(a.deliveries ?? []), ...(b.deliveries ?? [])],
      monsterAttacks: [...(a.monsterAttacks ?? []), ...(b.monsterAttacks ?? [])],
      sourceEvents: [...(a.sourceEvents ?? []), ...(b.sourceEvents ?? [])],
      floatTexts: [...(a.floatTexts ?? []), ...(b.floatTexts ?? [])],
      visualEffects: [...(a.visualEffects ?? []), ...(b.visualEffects ?? [])],
    });
    for (const [areaId, session] of hosts) {
      const c = this.context(session, tick);
      const events = this.advanceArea(c, areaId, tick);
      results.set(
        session,
        merge(
          results.get(session),
          this.output(c, {ok: true, event: 'tick', message: '', sourceEvents: events}),
        ),
      );
      this.rebind();
    }
    for (const [session, previous] of results) {
      if (!previous.ok) continue;
      const c = this.context(session, tick),
        lifecycle = this.advancePlayer(c, tick);
      results.set(
        session,
        merge(previous, this.output(c, {ok: true, event: 'tick', message: '', ...lifecycle})),
      );
      this.rebind();
    }
    return results;
  }
  // modServer.bas ResetMap for an area left empty two minutes ago (simulation.join used to do it
  // when someone entered): once a second, every such area that no player can see is reset
  // (monsters cleared, or respawned for "monsters start on map"; its ground items and doors).
  // One in sight waits until it is out of sight, so nobody watches its monsters vanish.
  resetStale(hosts, tick) {
    if (tick - (this.staleCheckedAt ?? 0) < 1000 || !hosts.size) return;
    this.staleCheckedAt = tick;
    const session = hosts.values().next().value;
    let c = null;
    for (const [id, state] of Object.entries(this.shared.maps)) {
      if (
        state.occupants?.length ||
        !(state.resetAt > 0) ||
        tick - state.resetAt < 120000 ||
        hosts.has(Number(id))
      )
        continue;
      const area = this.services.mapSlots.get(Number(id));
      if (!area) {
        state.resetAt = 0;
        continue;
      }
      if (area.flags2 & 4) {
        state.resetAt = 0;
        continue;
      }
      c ??= this.context(session, tick);
      this.services.resetMap(c, area, state, null);
      this.rebind();
    }
  }
  advanceArea(c, areaId, tick) {
    const book = c.session.combat;
    const previousTick = this.shared.mapTicks[areaId] ?? tick;
    const elapsed = Math.min(250, Math.max(0, tick - previousTick)),
      steps = Math.floor(elapsed / 50),
      start = tick - elapsed,
      events = [];
    for (let step = 1; step <= steps; step++) {
      c.now = start + step * 50;
      const current = this.mapState(c, areaId),
        area = current.map;
      const occupied = Object.values(c.players).some(s => this.services.mapSlots.of(s)?.id === areaId);
      const frame = this.fork(c).step(
        area,
        current.state,
        Object.entries(c.players).map(([id, s]) => ({index: Number(id), session: s, playing: true})),
        c.now,
        {spawn: occupied},
      );
      for (const event of frame) {
        const target = event.targetPlayer
          ? {
              kind: 'player',
              player: event.targetPlayer,
              mapId: c.players[event.targetPlayer].state.mapId,
              x: c.players[event.targetPlayer].state.x,
              y: c.players[event.targetPlayer].state.y,
            }
          : {
              kind: 'monster',
              index: monsterIndex(area, event.targetIndex),
              instanceId: event.targetInstanceId,
            };
        (c.monsterAttacks ??= []).push({
          ...event,
          index: monsterIndex(area, event.index),
          id: `${book.runtimeId}:${++book.attackSerial}`,
          mapId: area.mapId,
          target,
        });
        // modMonsters.bas: the map sees the damage (packet 111) over the player hit, or "Miss!" (117).
        if (event.kind === 'monster-attack' && target.kind === 'player')
          (c.floatTexts ??= []).push(
            event.outcome === 'miss'
              ? {mapId: target.mapId, x: target.x, y: target.y, color: 14, text: 'Miss!'}
              : {
                  mapId: target.mapId,
                  x: target.x,
                  y: target.y,
                  color: 12,
                  text: String(event.damage),
                  kind: 'number',
                },
          );
      }
      events.push(...frame);
    }
    if (steps) {
      book.lastTick = start + steps * 50;
      this.shared.mapTicks[areaId] = book.lastTick;
    }
    c.now = tick;
    return events;
  }
  advancePlayer(c, tick) {
    const book = c.session.combat;
    let lifecycle = null;
    if (tick - book.playerTick >= 2000) {
      book.playerTick = tick;
      const caps = this.capabilities(c);
      const position = p => {
        const s = c.players[p] ?? c.session;
        return {mapId: s.state.mapId, x: s.state.x, y: s.state.y};
      };
      lifecycle = this.services.life.advance(c, c.playerId, {
        ...caps,
        part: p => this.services.part(c, p, caps),
        join: p => {
          this.services.join(c, p, caps);
          const b = (c.players[p] ?? c.session).combat;
          if (b) b.areaId = this.services.mapSlots.of(c.players[p] ?? c.session)?.id ?? null;
          this.services.transition(c, p, caps, position(p));
        },
      });
      for (const result of this.scripts.runDueTimers(c)) {
        const receipts = (book.sourceReceipts ??= []);
        receipts.push(result.provenance);
        if (receipts.length > 64) receipts.shift();
        (c.messages ??= []).push(...result.messages);
        (c.floatTexts ??= []).push(...result.floatTexts);
      }
    }
    return lifecycle;
  }
  advance(session, map, tick = this.now()) {
    if (!this.supported(session, map) || this.ready(session))
      return {ok: false, event: 'blocked', message: this.ready(session)};
    const c = this.context(session, tick);
    this.enter(c);
    const events = this.areasInSight(map.id, session.state.x, session.state.y, LEASH).flatMap(area =>
        this.advanceArea(c, area.id, tick),
      ),
      lifecycle = this.advancePlayer(c, tick);
    return this.output(c, {ok: true, event: 'tick', message: '', sourceEvents: events, ...lifecycle});
  }
  // How dangerous a monster definition is for this player (0 trivial … 4 deadly): the hits it
  // takes to kill it against the hits it takes to kill you, both at full health.
  dangerFor(session, supported = true) {
    // (the player's stats worked out at the first monster rated: most views - in towns - have none
    // in sight, and every view worked the whole character out for nothing)
    let attack, defense, life;
    return d => {
      if (life === undefined) {
        const st = supported ? this.characters.calculate(session) : null;
        attack = st?.physicalAttack ?? 1;
        defense = st?.totalDefense ?? 0;
        life = Math.max(1, session.state.maxHp ?? 1);
      }
      const toKill = Math.ceil(d.hp / Math.max(1, attack - d.armor)),
        toDie = Math.ceil(life / Math.max(1, d.strength - defense)),
        r = toKill / toDie;
      return r < 0.15 ? 0 : r < 0.5 ? 1 : r < 1 ? 2 : r < 2 ? 3 : 4;
    };
  }
  // The monsters a player can see: every area within sight, with script indices.
  describe(session, map) {
    const supported = this.supported(session, map),
      me = this.live ? this.live.slot(session) : 1,
      s = session.state;
    // How dangerous each monster is for this player (a web-port help, 0 trivial … 4 deadly):
    // the hits it takes to kill it against the hits it takes to kill you, both at full health.
    const danger = this.dangerFor(session, supported);
    const monsters = supported
      ? this.areasInSight(map.id, s.x, s.y, LEASH).flatMap(area =>
          (this.shared.maps[area.id]?.monsters ?? [])
            .filter(m => inSight(s.x, s.y, m.x, m.y))
            .map(m => {
              const d = this.monsters.get(m.monsterId);
              return {
                ...m,
                index: monsterIndex(area, m.index),
                name: d.name,
                sprite: d.sprite,
                maxHp: d.hp,
                danger: danger(d),
                targeted: m.target === me && !m.targetIsMonster,
              };
            }),
        )
      : [];
    return {supported, message: 'Original data-driven monster spawning, AI and script contexts.', monsters};
  }
}

// World flags and INI values (one server-wide table each).
function installLiveFlagNatives(self, {iniKey, registry, text}) {
  registry.set(
    'GETFLAG',
    Object.assign(
      ([index]) =>
        Number.isInteger(index) && index >= 0 && index <= 255 ? (self.scriptFlags[index] ?? 0) : 0,
      {routesPlayers: true},
    ),
  );
  registry.set(
    'SETFLAG',
    Object.assign(
      ([index, value]) => {
        if (Number.isInteger(index) && index >= 0 && index <= 255 && Number.isInteger(value)) {
          if (value === 0) delete self.scriptFlags[index];
          else self.scriptFlags[index] = value;
        }
        return 0;
      },
      {routesPlayers: true},
    ),
  );
  registry.set(
    'READINISTR',
    Object.assign(
      ([file, heading, name, fallback]) => {
        const k = iniKey(file, heading, name);
        if (!k) return '';
        const v = self.scriptIni[k[0]]?.[k[1]]?.[k[2]];
        return typeof v === 'string' ? v : text(fallback);
      },
      {routesPlayers: true},
    ),
  );
  registry.set(
    'WRITEINISTR',
    Object.assign(
      ([file, heading, name, data]) => {
        const k = iniKey(file, heading, name);
        if (!k) return 0;
        const value = text(data).slice(0, 254);
        const section = ((self.scriptIni[k[0]] ??= {})[k[1]] ??= {});
        if (value === '') delete section[k[2]];
        else section[k[2]] = value;
        return 0;
      },
      {routesPlayers: true},
    ),
  );
  registry.set(
    'READINIINT',
    Object.assign(
      ([file, heading, name, fallback]) => {
        // GetPrivateProfileInt: the value's leading integer; default when absent.
        const k = iniKey(file, heading, name);
        if (!k) return 0;
        const v = self.scriptIni[k[0]]?.[k[1]]?.[k[2]];
        if (typeof v !== 'string') return fallback | 0;
        const m = /^\s*[-+]?\d+/.exec(v);
        return m ? Number(m[0]) | 0 : 0;
      },
      {routesPlayers: true},
    ),
  );
}

// Messages and effects to players, a map or an area.
function installLiveMessageNatives(self, {broadcast, nearby, registry, slotsIn, text}) {
  // CreateMapFloatText (SendToMap): any map, not only the host's.
  registry.set(
    'CREATEMAPFLOATTEXT',
    Object.assign(
      ([id, x, y, message, color], c) => {
        const map = self.maps.get(id);
        if (!map || !inBounds(map, x, y)) return 0;
        const list = (c.floatTexts ??= []);
        if (list.length >= 100) return 0;
        list.push({mapId: id, x, y, text: text(message), color: ((color % 16) + 16) % 16});
        return 0;
      },
      {routesPlayers: true},
    ),
  );
  // CreatePlayerEffect (opcode 99 subtype 4): an effect travelling from one player to another.
  registry.set(
    'CREATEPLAYEREFFECT',
    Object.assign(
      ([id, from, to, sprite, speed, totalFrames, endSound], c) => {
        const source = c.players?.[from],
          target = c.players?.[to];
        if (!(id >= 1 && id <= 3000) || !source || !target) return 0;
        if (
          ![sprite, totalFrames, endSound].every(v => Number.isInteger(v) && v >= 0 && v <= 255) ||
          !Number.isInteger(speed) ||
          speed < 0 ||
          speed > 65535
        )
          return 0;
        if (!Object.values(c.players).some(s => s.state.mapId === id)) return 0;
        const list = (c.visualEffects ??= []);
        if (list.length >= 100) return 0;
        list.push({
          id: randomUUID(),
          at: c.now,
          kind: 'player',
          mapId: id,
          player: to,
          x: source.state.x,
          y: source.state.y,
          sprite,
          speed,
          totalFrames,
          loopCount: 0,
          endSound,
        });
        return 0;
      },
      {routesPlayers: true},
    ),
  );
  registry.set(
    'GLOBALMESSAGE',
    Object.assign(
      ([message, color], c) => {
        broadcast(c, {map: null, text: text(message), color: ((color % 16) + 16) % 16});
        return 0;
      },
      {routesPlayers: true},
    ),
  );
  registry.set(
    'MAPMESSAGE',
    Object.assign(
      ([id, message, color], c) => {
        if (id >= 1 && id <= 3000)
          broadcast(c, {map: id, text: text(message), color: ((color % 16) + 16) % 16});
        return 0;
      },
      {routesPlayers: true},
    ),
  );
  registry.set(
    'PLAYCUSTOMWAV',
    Object.assign(
      ([p, sound], c) => {
        if (c.players?.[p] && sound >= 1 && sound <= 255) broadcast(c, {map: null, player: p, sound});
        return 0;
      },
      {routesPlayers: true},
    ),
  );
  registry.set(
    'MAPAREAMESSAGE',
    Object.assign(
      ([id, x1, y1, x2, y2, message, color], c) => {
        for (const p of slotsIn(c, id, x1, y1, x2, y2))
          broadcast(c, {map: null, player: p, text: text(message), color: ((color % 16) + 16) % 16});
        return 0;
      },
      {routesPlayers: true},
    ),
  );
  registry.set(
    'MAPAREAMESSAGEALLBUT',
    Object.assign(
      ([id, x1, y1, x2, y2, but, message, color], c) => {
        for (const p of slotsIn(c, id, x1, y1, x2, y2))
          if (p !== but)
            broadcast(c, {map: null, player: p, text: text(message), color: ((color % 16) + 16) % 16});
        return 0;
      },
      {routesPlayers: true},
    ),
  );
  registry.set(
    'NEARBYMESSAGE',
    Object.assign(
      ([p, message, color], c) => {
        const near = nearby(c, p);
        if (near) broadcast(c, {map: null, near, text: text(message), color: ((color % 16) + 16) % 16});
        return 0;
      },
      {routesPlayers: true},
    ),
  );
  registry.set(
    'NEARBYMESSAGEALLBUT',
    Object.assign(
      ([p, but, message, color], c) => {
        const near = nearby(c, p);
        if (near)
          broadcast(c, {
            map: null,
            near,
            text: text(message),
            color: ((color % 16) + 16) % 16,
            except: [but],
          });
        return 0;
      },
      {routesPlayers: true},
    ),
  );
}

// Monsters in the live world: targets, base records.
function installLiveMonsterNatives(self, {liveMonster, registry}) {
  registry.set(
    'GETMONSTERTARGET',
    Object.assign(
      ([id, index], c) => {
        const m = liveMonster(c, id, index);
        if (!Number.isInteger(m?.target)) return 0;
        if (!m.targetIsMonster) return m.target;
        const at = self.services.mapSlots.monster(id, index);
        return monsterIndex(at.area, m.target);
      },
      {routesPlayers: true},
    ),
  );
  registry.set(
    'SETMONSTERTARGET',
    Object.assign(
      ([id, index, p], c) => {
        const m = liveMonster(c, id, index);
        if (m && Number.isInteger(p) && p >= 1 && p <= 80) {
          m.target = p;
          m.targetIsMonster = false;
        }
        return 0;
      },
      {routesPlayers: true},
    ),
  );
  for (const [name, field] of [
    ['GETMONSTERTYPE', 'monsterId'],
    ['GETMONSTERX', 'x'],
    ['GETMONSTERY', 'y'],
    ['GETMONSTERHP', 'hp'],
  ]) {
    const own = registry.get(name);
    if (!own) continue;
    registry.set(
      name,
      Object.assign(
        (args, c) => {
          const [id, index] = args;
          const m = liveMonster(c, id, index);
          return Number.isInteger(m?.[field]) ? m[field] : 0;
        },
        {routesPlayers: true},
      ),
    );
  }
  registry.set(
    'GETMONSTERBASE',
    Object.assign(
      ([id, x, y]) => {
        const a = self.services.mapSlots.at(id, x, y);
        return a ? monsterIndex(a, 0) : 0;
      },
      {routesPlayers: true},
    ),
  );
}

// Guilds: names, sprites, banks, halls, members.
function installLiveGuildNatives(self, {guild, registry}) {
  registry.set(
    'GETGUILDHALL',
    Object.assign(([id]) => guild(id)?.hall ?? 0, {routesPlayers: true}),
  );
  registry.set(
    'GETGUILDNAME',
    Object.assign(([id]) => guild(id)?.name ?? '', {routesPlayers: true}),
  );
  registry.set(
    'GETGUILDSPRITE',
    Object.assign(([id]) => guild(id)?.sprite ?? 0, {routesPlayers: true}),
  );
  registry.set(
    'GETGUILDBANK',
    Object.assign(([id]) => guild(id)?.bank ?? 0, {routesPlayers: true}),
  );
  registry.set(
    'SETGUILDBANK',
    Object.assign(
      ([id, bank]) => {
        const g = guild(id);
        if (g?.name && Number.isInteger(bank)) g.bank = bank | 0;
        return 0;
      },
      {routesPlayers: true},
    ),
  );
  registry.set(
    'GETGUILDMEMBERCOUNT',
    Object.assign(
      ([id]) => {
        const g = guild(id);
        return g ? Object.keys(g.members ?? {}).length : 0;
      },
      {routesPlayers: true},
    ),
  );
}

// Players in the live world: finding, counting, areas, banning and booting.
function installLivePlayerNatives(self, {broadcast, inRect, registry, slotsIn, text}) {
  // modScript.bas CanAttackPlayer: same map, both alive, not a friendly map, guilds or a PK map.
  registry.set(
    'CANATTACKPLAYER',
    Object.assign(
      ([p1, p2], c) => {
        const a = c.players?.[p1],
          b = c.players?.[p2];
        if (!a || !b) return 0;
        const map = self.maps.get(a.state.mapId);
        if (!map || a.state.mapId !== b.state.mapId || a.death || b.death) return 0;
        const fa = zoneAt(map, a.state.x, a.state.y).flags,
          fb = zoneAt(map, b.state.x, b.state.y).flags;
        if (fa & 1 || fb & 1) return 0;
        const pk = (fa & 64) !== 0 && (fb & 64) !== 0;
        return (a.guild > 0 || pk) && (b.guild > 0 || pk) ? -1 : 0;
      },
      {routesPlayers: true},
    ),
  );
  // Map(Index).NumPlayers / FindPlayer over the live roster.
  registry.set(
    'GETMAPPLAYERCOUNT',
    Object.assign(([id], c) => Object.values(c.players ?? {}).filter(s => s.state?.mapId === id).length, {
      routesPlayers: true,
    }),
  );
  registry.set(
    'FINDPLAYER',
    Object.assign(
      ([name], c) => {
        const n = text(name).toUpperCase();
        const hit = Object.entries(c.players ?? {}).find(([, s]) => String(s.name ?? '').toUpperCase() === n);
        return hit ? Number(hit[0]) : 0;
      },
      {routesPlayers: true},
    ),
  );
  // modSecurity.bas BanPlayer via the script wrapper: banner "Script Ban"; gods are exempt.
  registry.set(
    'BANPLAYER',
    Object.assign(
      ([p, days, reason], c) => {
        const target = c.players?.[p];
        if (!target || (target.access ?? 0) >= 4 || !Number.isInteger(days) || days < 0) return 0;
        const acc = self.shared.accounts?.accounts?.get(target.accountUsername);
        if (!acc) return 0;
        const today = new Date(c.now ?? self.now());
        today.setHours(0, 0, 0, 0);
        acc.ban = {
          until: today.getTime() + Math.min(days, 36500) * 86400000,
          reason: text(reason),
          by: 'Script Ban',
        };
        broadcast(c, {
          map: null,
          text: `${target.name} has been banned${reason ? `: ${reason}` : ''}`,
          color: 15,
        });
        const id = [...(self.live?.clients ?? [])].find(([, client]) => client.slot === p)?.[0];
        if (id)
          setImmediate(() => {
            try {
              if (acc.ban) self.live.evict(id, `You have been banned${reason ? `: ${reason}` : '.'}`);
            } catch (error) {
              console.error('Could not disconnect a banned player:', error);
            }
          });
        return 0;
      },
      {routesPlayers: true},
    ),
  );
  // modScript.bas BootPlayer → modSecurity.bas BootPlayer (booter 0, the script):
  // everyone else sees "<name> has been booted: <reason>"; access 4 cannot be booted.
  registry.set(
    'BOOTPLAYER',
    Object.assign(
      ([p, reason], c) => {
        const target = c.players?.[p];
        if (!target || (target.access ?? 0) >= 4) return 0;
        const why = text(reason);
        broadcast(c, {
          map: null,
          text: `${target.name} has been booted${why ? `: ${why}` : '!'}`,
          color: 15,
          except: [p],
        });
        const id = [...(self.live?.clients ?? [])].find(([, client]) => client.slot === p)?.[0];
        if (id)
          setImmediate(() => {
            try {
              self.live.evict(id, `You have been booted from The Odyssey${why ? `: ${why}` : '!'}`);
            } catch (error) {
              console.error('Could not disconnect a booted player:', error);
            }
          });
        return 0;
      },
      {routesPlayers: true},
    ),
  );
  registry.set(
    'GETPLAYERIP',
    Object.assign(
      ([p], c) => {
        const ip = c.players?.[p]?.ip;
        return typeof ip === 'string' && /^[\x20-\x7e]*$/.test(ip) ? ip : '';
      },
      {routesPlayers: true},
    ),
  );
  registry.set(
    'PLAYERINAREA',
    Object.assign(
      ([p, id, x1, y1, x2, y2], c) =>
        inRect(c.players?.[p] ?? (p === c.playerId ? c.session : null), id, x1, y1, x2, y2) ? -1 : 0,
      {routesPlayers: true},
    ),
  );
  registry.set(
    'GETAREAPLAYERCOUNT',
    Object.assign(([id, x1, y1, x2, y2], c) => slotsIn(c, id, x1, y1, x2, y2).length, {
      routesPlayers: true,
    }),
  );
  // The first script monster/object index of the area at (x, y): an original map's
  // slot k on a merged map is GetMonsterBase(...) + k.
  // The area a player stands in: its id is the original map number of that block.
  registry.set(
    'GETPLAYERAREA',
    Object.assign(
      ([p], c) => {
        const s = c.players?.[p] ?? (p === c.playerId ? c.session : null);
        return s ? (self.services.mapSlots.of(s)?.id ?? 0) : 0;
      },
      {routesPlayers: true},
    ),
  );
}

// Zones, map sizes, the outdoor light, doors, object records.
function installLiveWorldNatives(self, {registry, zone}) {
  registry.set(
    'GETZONENAME',
    Object.assign(([id, x, y]) => zone(id, x, y)?.name ?? '', {routesPlayers: true}),
  );
  registry.set(
    'GETZONEISFRIENDLY',
    Object.assign(([id, x, y]) => (zone(id, x, y)?.flags & 1 ? -1 : 0), {routesPlayers: true}),
  );
  registry.set(
    'GETZONEISPK',
    Object.assign(([id, x, y]) => (zone(id, x, y)?.flags & 64 ? -1 : 0), {routesPlayers: true}),
  );
  registry.set(
    'GETZONEISARENA',
    Object.assign(([id, x, y]) => (zone(id, x, y)?.flags & 128 ? -1 : 0), {routesPlayers: true}),
  );
  registry.set(
    'GETOBJECTBASE',
    Object.assign(
      ([id, x, y]) => {
        const a = self.services.mapSlots.at(id, x, y);
        return a ? objectIndex(a, 0) : 0;
      },
      {routesPlayers: true},
    ),
  );
  registry.set(
    'GETMAPWIDTH',
    Object.assign(([id]) => self.maps.get(id)?.width ?? 0, {routesPlayers: true}),
  );
  registry.set(
    'GETMAPHEIGHT',
    Object.assign(([id]) => self.maps.get(id)?.height ?? 0, {routesPlayers: true}),
  );
  // The light follows the world clock (server.mjs): onSetLight moves the clock to that light
  // (a GM's /light); without it (tests, the bare engine) the level is set as before.
  registry.set(
    'SETOUTDOORLIGHT',
    Object.assign(
      ([light]) => {
        if (!Number.isInteger(light)) return 0;
        if (self.onSetLight) self.onSetLight(light & 255);
        else self.outdoorLight = light & 255;
        return 0;
      },
      {routesPlayers: true},
    ),
  );
  // modScript.bas OpenDoor: any tile becomes passable for ten seconds for everyone on the map.
  registry.set(
    'OPENDOOR',
    Object.assign(
      ([id, x, y], c) => {
        const map = Number.isInteger(id) ? self.maps.get(id) : null;
        if (!map || !inBounds(map, x, y)) return 0;
        const r = self.shared.doors.openOrdinaryDoor(id, x, y, c.now ?? self.now());
        return r.ok ? 1 : 0;
      },
      {routesPlayers: true},
    ),
  );
}

// Quests (a web-port addition).
function installLiveQuestNatives(self, {broadcast, questPlayer, registry, text}) {
  registry.set(
    'COMPLETEQUEST',
    Object.assign(
      ([p, id], c) => {
        const s = questPlayer(c, p),
          quest = self.quests?.find(q => q.id === id);
        if (!s || !quest) return 0;
        const progress = s.quests ?? (s.quests = {completed: [], waypoint: 0});
        if (progress.completed.includes(id)) return 0;
        progress.completed.push(id);
        if (progress.waypoint === id) progress.waypoint = 0;
        broadcast(c, {map: null, player: p, text: text(`Quest complete: ${quest.name}!`), color: 14});
        return 0;
      },
      {routesPlayers: true},
    ),
  );
  registry.set(
    'QUESTCOMPLETED',
    Object.assign(([p, id], c) => (questPlayer(c, p)?.quests?.completed.includes(id) ? -1 : 0), {
      routesPlayers: true,
    }),
  );
}
