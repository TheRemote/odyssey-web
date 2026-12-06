// What a player is sent: the welcome lines, the state snapshot, and the per-tick advance of a
// session (regeneration, projectiles, combat).
import {HttpError, TTL} from './common.mjs';
import {eventSummary} from '../game/world/events.mjs';
import {inSight, SIGHT} from '../public/viewport.mjs';
import {npcNear, zoneAt} from '../game/world/map.mjs';

// Called once by createServer (server.mjs).
export function setupViews(ctx) {
  const self = {ctx};
  return {
    advanceSession: (...a) => advanceSession(self, ...a),
    getSession: id => getSession(self, id),
    greeting: session => greeting(self, session),
    placeOf: session => placeOf(self, session),
    snapshot: (...a) => snapshot(self, ...a),
  };
}

function welcome(self, session) {
  const names = Object.values(self.ctx.liveRuntime.players())
    .filter(o => o !== session && o.name && o.status !== 25)
    .map(o => o.name);
  return {
    text: names.length
      ? `Welcome to The Odyssey Online Classic II!  There are ${names.length} other players online: ${names.join(', ')}`
      : 'Welcome to The Odyssey Online Classic II!  There are no other users currently online.',
    color: 15,
  };
}

function greeting(self, session) {
  const {worldOptions} = self.ctx;

  return [
    welcome(self, session),
    ...(worldOptions.MOTD ? [{text: `MOTD: ${worldOptions.MOTD}`, color: 14}] : []),
  ];
}

function getSession(self, id) {
  const {combatEngine, commit, leaveGame, sessions, sharedAccounts, stripRuntime} = self.ctx;

  const session = sessions.get(id),
    tick = Date.now();
  if (!session) throw new HttpError(404, 'Session expired. Please log in again.');
  const auth = sharedAccounts.getSession(id);
  if (
    tick - session.touched > TTL ||
    !auth ||
    auth.accountUsername !== session.accountUsername ||
    tick - auth.touched > TTL
  ) {
    // Revoke under the same durable transaction as logout, before ending SSE.
    try {
      leaveGame(id);
    } catch (error) {
      console.error(error);
    }
    commit(
      null,
      () => {
        const slot = self.ctx.liveRuntime.clients.get(id)?.slot;
        if (slot) combatEngine.disconnect(session, slot);
        const account = sharedAccounts.accounts.get(session.accountUsername);
        if (account) account.player = structuredClone(stripRuntime(session));
        sharedAccounts.logout(id);
        sessions.delete(id);
      },
      null,
      {scope: 'all'},
    );
    self.ctx.liveRuntime.evict(id);
    throw new HttpError(404, 'Session expired. Please log in again.');
  }
  auth.touched = tick;
  session.touched = tick;
  return session;
}

// The player's map as the NPC services see it: `npc` is the NPC placement within
// reach of the player (docs/world-merge.md), not a map-wide NPC.
function placeOf(self, session) {
  const {maps} = self.ctx;

  const map = maps.get(session.state.mapId);
  if (!map) return map;
  const n = npcNear(map, session.state.x, session.state.y);
  return Object.assign(Object.create(map), {npc: n?.npc ?? 0, npcPlacement: n ?? null});
}

function snapshot(self, sessionId, session, extra = {}) {
  const {
    affixes,
    appearance,
    bankEngine,
    charactersEngine,
    combatEngine,
    guildService,
    guildVaultView,
    identity,
    inventoryEngine,
    maps,
    npcDef,
    parties,
    projectiles,
    repairs,
    saveFile,
    sharedAccounts,
    shops,
    skillsEngine,
    spells,
    versionOf,
    worldClock,
    worldEpoch,
    worldEvents,
  } = self.ctx;

  const map = maps.get(session.state.mapId),
    place = placeOf(self, session),
    {x, y} = session.state;
  let combat = combatEngine.describe(session, map);
  combat = {
    ...combat,
    monsters: combat.monsters.map(({moveTimer, attackTimer, target, targetIsMonster, ...actor}) => actor),
  };
  const inventory = {
    ...session.inventory,
    items: session.inventory.items.map(i => ({
      ...i,
      ...(i.prefix || i.suffix
        ? {
            displayName: affixes.name(i, inventoryEngine.objects.get(i.objectId)),
            modifierEffects: affixes.effects(i),
            bonuses: affixes.bonuses(i),
          }
        : {}),
    })),
  };
  // Ground items of every area within sight, then only the visible ones.
  const ground = combatEngine
    .areasInSight(map.id, x, y)
    .flatMap(area => combatEngine.shared.ground.list(area))
    .filter(i => inSight(x, y, i.x, i.y));
  const zone = zoneAt(map, x, y),
    npcName = id => npcDef(id)?.name ?? '';
  const open = combatEngine.shared.doors.listOpen(session.state.mapId);
  const ordinaryDoors = open.filter(d => d.type === 'ordinary').map(d => d.key),
    unlockedDoors = open.filter(d => d.type === 'key').map(d => d.key);
  const worldState = combatEngine.shared.world.getState(session.state.mapId);
  // Script tiles in sight that have a script: the client waits for the server on those only (a
  // script tile with none - 262 of 1089 - is walked over like any floor, without a pause).
  // (from the blocks in sight only: the whole map's list, hundreds on the Overworld, was filtered
  // for every view)
  const scriptTiles = [];
  const blocks = scriptedTiles(self, map);
  for (let by = Math.floor((y - SIGHT) / 12); by <= Math.floor((y + SIGHT) / 12); by++)
    for (let bx = Math.floor((x - SIGHT) / 12); bx <= Math.floor((x + SIGHT) / 12); bx++)
      for (const t of blocks.get(bx * 65536 + by) ?? []) if (inSight(x, y, t[0], t[1])) scriptTiles.push(t);
  return {
    identity: {...identity.describe(session), status: session.status ?? 0},
    ...{
      account: session.accountUsername
        ? {username: sharedAccounts.getByUsername(session.accountUsername)?.username}
        : null,
      ok: true,
      event: 'state',
      inspection: null,
      tells: [],
      mapChat: [],
      floatTexts: [],
      visualEffects: [],
      monsterAttacks: [],
      actorEvent: null,
      moveStep: null,
    },
    sessionId,
    ...{
      revision: Math.max(self.ctx.revision, self.ctx.liveRuntime?.revision ?? 0),
      worldEpoch,
      self: self.ctx.liveRuntime?.slot(session),
      players: self.ctx.liveRuntime?.peers(session) ?? [],
      projectiles: self.ctx.liveRuntime?.effects(session, projectiles) ?? [],
      mapRef: {id: map.id, version: versionOf(map.id)},
      worldState,
      guild: guildService.describe(session),
      outdoorLight: combatEngine.outdoorLight ?? 0,
      clock: worldClock(),
      nextEvent: eventSummary(worldEvents()),
      spriteOverride: session.spriteOverride || 0,
    },
    state: session.state,
    ordinaryDoors,
    scriptTiles,
    projectileEffect: projectiles.describe(session),
    repair: repairs.describe(session, place),
    unlockedDoors,
    spells: spells.describe(session),
    skills: skillsEngine.describe(session),
    access: session.access ?? 0,
    death: session.death
      ? {...session.death, seconds: Math.max(0, Math.ceil((session.death.respawnAt - Date.now()) / 1000))}
      : null,
    inventory,
    groundItems: ground,
    shop: shops.describe(place),
    bank: (b => b && guildVaultView(session, b))(bankEngine.describe(session, place)),
    zone: {name: zone.name, music: zone.music, flags: zone.flags, flags2: zone.flags2},
    party: parties.describe(session),
    questState: {
      version: self.ctx.questsVersion,
      completed: session.quests?.completed.length ?? 0,
      waypoint: session.quests?.waypoint ?? 0,
    },
    npcs: (map.npcs ?? [])
      .filter(n => inSight(x, y, n.x, n.y))
      .map(n => {
        const def = npcDef(n.npc);
        return {
          id: n.id,
          npc: n.npc,
          name: npcName(n.npc),
          x: n.x,
          y: n.y,
          radius: n.radius,
          greeting: def?.greeting ?? '',
          talk: (def?.sayings ?? []).filter(t => typeof t === 'string' && t.trim()).length,
        };
      }),
    character: charactersEngine.describe(session),
    appearance: appearance.describe(session),
    combat,
    persistence: saveFile ? 'local' : 'memory',
    message: '',
    ...extra,
  };
}

function advanceSession(self, session, tick = Date.now(), frameCombat = null) {
  const {charactersEngine, combatEngine, maps, projectiles, regeneration} = self.ctx;

  const shot = projectiles.advance(session, maps.get(session.state.mapId));
  const combat = frameCombat ?? combatEngine.advance(session, maps.get(session.state.mapId), tick);
  const regen = regeneration.advance(session);
  if (shot?.ok && session.character) charactersEngine.apply(session);
  const base = shot ?? (regen && (!combat.ok || combat.event === 'tick') ? regen : combat);
  // A shot or regeneration result leads, but the tick's script output still goes out.
  const merged =
    base === combat
      ? {}
      : Object.fromEntries(
          ['notices', 'deliveries', 'floatTexts', 'visualEffects'].map(k => [
            k,
            [...(base[k] ?? []), ...(combat[k] ?? [])],
          ]),
        );
  return {...base, ...merged, monsterAttacks: combat.monsterAttacks ?? []};
}

// The script tiles (attribute 11, either slot) of a map that have a script, worked out again when
// a map or the scripts change.
function scriptedTiles(self, map) {
  const rows = self.ctx.scriptRuntime?.rows;
  if (!rows || !map) return new Map();
  const key = `${self.ctx.mapEdits}:${rows.size}`;
  self.scripted ??= new Map();
  const cached = self.scripted.get(map.id);
  if (cached?.key === key) return cached.list;
  // by 12x12 block, in map order
  const list = new Map();
  for (const t of map.tiles)
    if (t && (t.att === 11 || t.att2 === 11) && rows.has(`MAP${map.id}_${t.x}_${t.y}`)) {
      const k = Math.floor(t.x / 12) * 65536 + Math.floor(t.y / 12);
      if (!list.has(k)) list.set(k, []);
      list.get(k).push([t.x, t.y]);
    }
  self.scripted.set(map.id, {key, list});
  return list;
}
