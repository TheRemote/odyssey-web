// Players' saves: validation and loading (with migrations of older saves), and commit(): every
// change runs inside it, is rolled back if it throws, and is written to the save journal
// (game/accounts/sessions.mjs) before the action is answered.
import {TTL} from './common.mjs';
import {inBounds} from '../game/world/map.mjs';
import {normalizeEquipment} from '../game/items/inventory.mjs';
import {validBounties} from '../game/players/bounties.mjs';
import {validProgress} from '../game/quests/quests.mjs';
import {validateScriptFlags} from '../game/scripting/flags.mjs';

// Called once by createServer (server.mjs), after the game systems exist.
export function setupPersistence(ctx) {
  const self = {ctx};
  const {
    applyClock,
    charactersEngine,
    combatEngine,
    exposeInternals,
    hourAt,
    hourFor,
    inventoryEngine,
    saveFile,
    setClock,
    sharedAccounts,
    store,
    worldData,
  } = ctx;
  self.sessions = store.load((...a) => validatePlayer(self, ...a));
  // One-time migration: equipped gear leaves the bag (original EquippedObject array).
  for (const s of self.sessions.values()) normalizeEquipment(s.inventory, inventoryEngine.objects);
  for (const s of self.sessions.values()) spared(self, s);
  // World.Flag used to be stored per session by mistake: seed the shared table once from them.
  if (Object.hasOwn(store.metadata, 'accounts')) {
    sharedAccounts.deserialize(store.metadata.accounts);
    for (const acc of sharedAccounts.accounts.values())
      if (acc.player) {
        normalizeEquipment(acc.player.inventory, inventoryEngine.objects);
        spared(self, acc.player);
      }
    for (const [name, acc] of sharedAccounts.accounts)
      if (acc.player && (!validatePlayer(self, acc.player) || acc.player.accountUsername !== name))
        throw new Error('Invalid saved account player.');
  }
  // Every position is now in world coordinates (validatePlayer migrated older saves).
  store.metadata.worldMerge = 1;
  combatEngine.scriptFlags =
    worldData.scriptFlags && typeof worldData.scriptFlags === 'object' ? {...worldData.scriptFlags} : {};
  combatEngine.scriptIni =
    worldData.scriptIni && typeof worldData.scriptIni === 'object'
      ? structuredClone(worldData.scriptIni)
      : {};
  // The clock resumes where it was (an older save: from LIGHTTIMER's light, flags 71 and 70).
  if (Number.isFinite(worldData.clockHour)) setClock(worldData.clockHour);
  else setClock(hourFor(combatEngine.scriptFlags[71] ?? 20, (combatEngine.scriptFlags[70] ?? 0) === 1));
  combatEngine.onSetLight = light => {
    if (ctx.scriptLight) return;
    setClock(hourFor(light, hourAt() < 12));
    applyClock();
  };
  applyClock();
  for (const [id, s] of self.sessions)
    if (
      !sharedAccounts.accounts.has(s.accountUsername) ||
      sharedAccounts.getSession(id)?.accountUsername !== s.accountUsername
    )
      throw new Error('Invalid saved account ownership.');
  for (const s of self.sessions.values()) s.user = sharedAccounts.getByUsername(s.accountUsername).username;
  // Sessions idle past the TTL end here (their progress is already in the account:
  // every commit mirrors sessions into it); the account's session is retired too.
  self.expiredAtLoad = 0;
  for (const [id, s] of self.sessions) {
    if (Date.now() - s.touched > TTL) {
      const acc = sharedAccounts.accounts.get(s.accountUsername);
      if (acc) acc.player = structuredClone(stripRuntime(self, s));
      sharedAccounts.logout(id);
      self.sessions.delete(id);
      self.expiredAtLoad++;
    } else s.lastMove = 0;
  }
  // Derived stats are recomputed on load, never trusted from disk.
  for (const s of self.sessions.values()) if (s.character !== undefined) charactersEngine.apply(s);
  self.durableCache = {sessions: new Map(), accounts: new Map(), auth: null, ids: ''};
  self.verifyScope =
    process.env.ODYSSEY_VERIFY_COMMITS === '1' ||
    (exposeInternals && process.env.ODYSSEY_VERIFY_COMMITS !== '0');
  // As loaded: the first commit saves only what it changes.
  for (const [sid, s] of self.sessions)
    self.durableCache.sessions.set(sid, JSON.stringify(stripRuntime(self, s)));
  for (const [lower, a] of sharedAccounts.accounts)
    self.durableCache.accounts.set(lower, accountJson(self, a));
  self.durableCache.auth = authJson(self);
  self.durableCache.ids = [...self.sessions.keys()].join();
  self.durableCache.meta = JSON.stringify((({accounts: _a, ...rest}) => rest)(store.metadata));
  // Sessions that expired while the server was down were ended above: written now, or the next
  // start would end them again from the old save (and copy their stale player over the account's).
  if (saveFile && self.expiredAtLoad) writeWholeSave(self);
  // scope: the session ids this commit can change (the live tick: the players online). Other
  // sessions, their accounts and the sign-in tokens are left out of the rollback snapshot,
  // the account mirror and the save check. Under tests a scoped commit that changes one of
  // them anyway fails, so the narrowing stays honest.
  // scope: the sessions a commit may change. By default the players in the game and the acting
  // session: scripts and game actions only ever reach players who are online, so offline ones
  // are neither copied for rollback nor re-checked for saving on every change (that cost grew
  // with every character ever made). 'all' for the account actions that can reach offline
  // sessions (sign-in, logout, password, registration).
  // Deferred saves of plain steps: one save of everything within half a second (and on shutdown).
  self.lazyTimer = null;
  return {
    commit: (...a) => commit(self, ...a),
    flushLazySave: () => flushLazySave(self),
    sessions: self.sessions,
    stripRuntime: s => stripRuntime(self, s),
    writeWholeSave: (...a) => writeWholeSave(self, ...a),
  };
}

function validatePlayer(self, s) {
  const {
    appearance,
    bankEngine,
    characterConfig,
    charactersEngine,
    clampLevel,
    combatEngine,
    identity,
    maps,
    objects,
    spells,
    store,
    toWorld,
    validMagic,
    validSkills,
  } = self.ctx;

  // A save from before the world merge: original positions -> world coordinates.
  if (!store.metadata.worldMerge && s?.state) toWorld(s.state);
  clampLevel(s);
  if (s && Object.hasOwn(s, 'gender')) appearance.repair(s);
  const p = s.state,
    bag = s.inventory;
  return (
    typeof s.accountUsername === 'string' &&
    s.accountUsername.length > 0 &&
    p &&
    maps.has(p.mapId) &&
    inBounds(maps.get(p.mapId), p.x, p.y) &&
    Number.isInteger(p.direction) &&
    p.direction >= 0 &&
    p.direction < 4 &&
    Number.isFinite(p.hp) &&
    Number.isFinite(p.maxHp) &&
    p.hp >= 0 &&
    p.hp <= p.maxHp &&
    p.maxHp > 0 &&
    bag &&
    bag.capacity === 20 &&
    Number.isInteger(bag.level) &&
    bag.level >= 1 &&
    bag.level <= 255 &&
    Array.isArray(bag.items) &&
    bag.items.length <= 25 &&
    new Set(bag.items.map(i => i?.slot)).size === bag.items.length &&
    bankEngine.validItems(bag.items, 20) &&
    bag.items.every(
      i =>
        i &&
        Number.isInteger(i.slot) &&
        i.slot >= 1 &&
        i.slot <= 25 &&
        objects.has(i.objectId) &&
        Number.isSafeInteger(i.quantity) &&
        i.quantity > 0 &&
        typeof i.equipped === 'boolean' &&
        Number.isSafeInteger(i.value) &&
        i.value >= 0 &&
        (i.durability == null || (Number.isSafeInteger(i.durability) && i.durability >= 0)),
    ) &&
    Number.isFinite(s.touched) &&
    s.touched > 0 &&
    (s.bank === undefined || bankEngine.validate(s.bank)) &&
    (s.character === undefined ||
      (charactersEngine.validate(s.character) && bag.level <= characterConfig.world.MaxLevel)) &&
    spells.validate(s.spellState) &&
    !Object.hasOwn(s, 'projectile') &&
    !Object.hasOwn(s, 'effect') &&
    combatEngine.services.life.validate(s.death) &&
    (s.death === undefined || (p.hp === 0 && s.character !== undefined)) &&
    validateScriptFlags(s) &&
    validSkills(s.skills) &&
    validMagic(s.magic) &&
    validProgress(s.quests) &&
    appearance.validate(s) &&
    identity.validStored(s) &&
    validBounties(s.bounties) &&
    (s.bestiary === undefined ||
      (s.bestiary &&
        typeof s.bestiary === 'object' &&
        !Array.isArray(s.bestiary) &&
        Object.entries(s.bestiary).every(
          ([k, v]) => /^\d{1,5}$/.test(k) && Number.isSafeInteger(v) && v >= 0,
        ))) &&
    !Object.hasOwn(s, 'stats') &&
    !Object.hasOwn(s, 'combat') &&
    !Object.hasOwn(s, 'regenAt') &&
    !Object.hasOwn(s, 'tellFloodAt')
  );
}

// A player a script spared at 0 HP (KILLPLAYER "God Death", minigames) before that left
// them 1 HP was stuck: alive, but 0 HP reads as dead. They get 1 HP back.
function spared(self, s) {
  if (s?.state && s.state.hp <= 0 && !s.death) s.state.hp = 1;
}

function stripRuntime(self, s) {
  const {
    stats,
    combat,
    regenAt,
    projectile,
    effect,
    tellFloodAt,
    ip,
    moveClock,
    nearNpc,
    npcGreeted,
    npcTalked,
    deathCause,
    walkRouting,
    walkRoutedAt,
    ...rest
  } = s;
  return rest;
}

// A session's combat.maps/parameters/monsters alias the shared monster state, which is
// snapshotted once below; copying them with every session cost a copy of all hosted
// areas per player per commit (the world maps host many more areas at once).
function snapshotSession(self, s, light = false) {
  // A plain step (light) changes only the player's position and pace, their combat book and a few
  // runtime notes: those are copied; inventory, bank, quests and the rest are the same objects (the
  // mover's whole session was copied on every step).
  if (light) {
    const copy = {...s, state: structuredClone(s.state)};
    if (s.combat) {
      const {maps: _maps, parameters: _parameters, monsters: _monsters, ...combat} = s.combat;
      copy.combat = structuredClone(combat);
    }
    for (const k of ['npcGreeted', 'npcTalked', 'nearNpc', 'walkRouting'])
      if (s[k] && typeof s[k] === 'object') copy[k] = structuredClone(s[k]);
    return copy;
  }
  if (!s.combat) return structuredClone(s);
  const {maps: _maps, parameters: _parameters, monsters: _monsters, ...combat} = s.combat;
  return structuredClone({...s, combat});
}

// Durable state as JSON, per saved session and per account, as last saved (or loaded):
// a commit compares only what it may have changed against these instead of serialising
// every session and account twice (the 50 ms tick commits, and the save grows with
// every account ever made, online or not).
function accountJson(self, acc) {
  return JSON.stringify({...acc, activeSessions: [...(acc.activeSessions ?? [])]});
}

function authJson(self) {
  const {sharedAccounts} = self.ctx;
  return JSON.stringify([...sharedAccounts.sessions]);
}

// The whole save (base file) from saved JSON: sessionJson/accountJson give a commit's newer
// text where it has one, else the last saved. Folds the journal in.
function writeWholeSave(
  self,
  sessionText = () => undefined,
  accountText = () => undefined,
  metaJson = self.durableCache.meta,
  metaRest = JSON.parse(self.durableCache.meta),
) {
  const {sharedAccounts, store} = self.ctx;

  const entries = [...self.sessions].map(([sid, s]) => [
    sid,
    sessionText(sid) ?? self.durableCache.sessions.get(sid) ?? JSON.stringify(stripRuntime(self, s)),
  ]);
  const accountsText = `{"accounts":{${[...sharedAccounts.accounts].map(([lower, a]) => `${JSON.stringify(lower)}:${accountText(lower) ?? self.durableCache.accounts.get(lower) ?? accountJson(self, a)}`).join(',')}},"sessions":${JSON.stringify(Object.fromEntries(sharedAccounts.sessions))}}`;
  store.saveText(
    entries,
    metaJson === '{}'
      ? `{"accounts":${accountsText}}`
      : `${metaJson.slice(0, -1)},"accounts":${accountsText}}`,
    metaRest,
  );
}

function scheduleLazySave(self) {
  if (self.lazyTimer) return;
  self.lazyTimer = setTimeout(() => {
    self.lazyTimer = null;
    try {
      commit(self, null, () => ({ok: true, event: 'save'}), null, {scope: 'all', saveOnly: true});
    } catch (error) {
      console.error('Deferred save failed:', error.message);
      scheduleLazySave(self);
    }
  }, 500);
  self.lazyTimer.unref?.();
}

function flushLazySave(self) {
  if (self.lazyTimer) {
    clearTimeout(self.lazyTimer);
    self.lazyTimer = null;
    try {
      commit(self, null, () => ({ok: true, event: 'save'}), null, {scope: 'all', saveOnly: true});
    } catch (error) {
      console.error('Deferred save failed:', error.message);
    }
  }
}

// areas: the shared areas the change can touch (a plain step: those around the mover); only they
// are copied for rollback (the whole world's monsters were copied for every command).
// Every change runs inside commit: a copy of what it may touch is taken first, the change runs,
// what changed is saved (the save journal) and published to the players; if anything throws,
// the copy is put back and the error passes on (nothing is saved or published).
function commit(
  self,
  id,
  mutate,
  commandId = null,
  {scope, lazySave = false, areas = null, light = false, saveOnly = false} = {},
) {
  const {combatEngine, randomReplay} = self.ctx;
  const {inScope, scopedAccounts} = commitScope(self, id, scope);
  const outside = scopeGuard(self, inScope, scopedAccounts);
  const outsideBefore = outside?.();
  // (saveOnly: a deferred save, which changes nothing - no rollback copy of every session and
  // account for it)
  const previous = saveOnly ? null : takeSnapshot(self, inScope, scopedAccounts, areas, light);
  let result;
  self.ctx.randomDraws = [];
  try {
    result = mutate();
    combatEngine.rebind();
    if (outside && outside() !== outsideBefore)
      throw new Error('A scoped commit changed a session or account outside its scope.');
    saveChanges(self, inScope, scopedAccounts, lazySave);
    self.ctx.randomDraws = null;
  } catch (error) {
    randomReplay.unshift(...self.ctx.randomDraws);
    self.ctx.randomDraws = null;
    if (previous) restoreSnapshot(self, previous, inScope);
    throw error;
  }
  publishCommit(self, id, result, commandId);
  return result;
}

// The sessions a commit may change: by default the players in the game and the acting session
// (null: all of them, for account actions that can reach offline sessions), and their accounts.
function commitScope(self, id, scope) {
  if (scope === undefined) scope = self.ctx.liveRuntime ? [...self.ctx.liveRuntime.clients.keys()] : 'all';
  if (scope === 'all') scope = null;
  const inScope = scope
    ? new Set([...scope, ...(id === null ? [] : [id])].filter(sid => self.sessions.has(sid)))
    : null;
  const scopedAccounts = inScope
    ? new Set([...inScope].map(sid => self.sessions.get(sid).accountUsername))
    : null;
  return {inScope, scopedAccounts};
}

// Under tests: everything outside a scoped commit's scope, as text, to check it didn't change.
function scopeGuard(self, inScope, scopedAccounts) {
  const {sharedAccounts} = self.ctx;
  const outside =
    self.verifyScope && inScope
      ? () =>
          JSON.stringify([
            [...self.sessions]
              .filter(([sid]) => !inScope.has(sid))
              .map(([sid, s]) => [sid, stripRuntime(self, s)]),
            [...sharedAccounts.accounts]
              .filter(([lower]) => !scopedAccounts.has(lower))
              .map(([, a]) => accountJson(self, a)),
            authJson(self),
          ])
      : null;
  return outside;
}

// A copy of what the commit may change (only the areas a plain step can touch, when given).
// areas: the monster areas the change can reach (others are not copied); light: a plain step or a
// no-op reply, which changes no guild, ground item, door, script flag or setting either.
function takeSnapshot(self, inScope, scopedAccounts, areas, light = false) {
  const {combatEngine, sharedAccounts} = self.ctx;
  const previous = {
    sessions: [...self.sessions]
      .filter(([sid]) => !inScope || inScope.has(sid))
      .map(([sid, s]) => [sid, snapshotSession(self, s, light)]),
    shared: {
      maps: areas
        ? {
            ...combatEngine.shared.maps,
            ...Object.fromEntries(
              areas
                .filter(a => Object.hasOwn(combatEngine.shared.maps, a))
                .map(a => [a, structuredClone(combatEngine.shared.maps[a])]),
            ),
          }
        : structuredClone(combatEngine.shared.maps),
      parameters: structuredClone(combatEngine.shared.parameters),
      // (a light commit - a plain step - changes no guild, ground item, door, script flag or setting:
      // those whole-world copies were most of a step's cost; they are left as they are on rollback)
      guilds: light ? null : combatEngine.shared.guilds.serialize(),
      mapTicks: structuredClone(combatEngine.shared.mapTicks),
      ground: {
        maps: light ? null : structuredClone(combatEngine.shared.ground.maps),
        now: combatEngine.shared.ground.now,
        rng: combatEngine.shared.ground.rng,
        resetTime: combatEngine.shared.ground.resetTime,
      },
      doors: {
        maps: light ? null : structuredClone(combatEngine.shared.doors.maps),
        now: combatEngine.shared.doors.now,
        rng: combatEngine.shared.doors.rng,
        listeners: [],
      },
      accounts: inScope ? null : combatEngine.shared.accounts.serialize(),
      scopedAccounts: inScope
        ? [...scopedAccounts]
            .map(lower => [lower, sharedAccounts.accounts.get(lower)])
            .filter(([, a]) => a)
            .map(([lower, a]) => [
              lower,
              {
                ...structuredClone({...a, activeSessions: [...a.activeSessions]}),
                activeSessions: new Set(a.activeSessions),
              },
            ])
        : null,
      scriptFlags: light ? null : structuredClone(combatEngine.scriptFlags ?? {}),
      scriptIni: light ? null : structuredClone(combatEngine.scriptIni ?? {}),
      outdoorLight: combatEngine.outdoorLight ?? 0,
    },
  };
  return previous;
}

// A failed commit: everything back as it was (and every session's combat view re-aliased).
function restoreSnapshot(self, previous, inScope) {
  const {SharedGuilds, combatEngine, sharedAccounts} = self.ctx;
  if (inScope) {
    for (const sid of inScope) self.sessions.delete(sid);
  } else self.sessions.clear();
  for (const [sid, s] of previous.sessions) self.sessions.set(sid, s);
  combatEngine.shared.maps = previous.shared.maps;
  combatEngine.shared.parameters = previous.shared.parameters;
  if (previous.shared.scriptFlags) combatEngine.scriptFlags = previous.shared.scriptFlags;
  if (previous.shared.scriptIni) combatEngine.scriptIni = previous.shared.scriptIni;
  combatEngine.outdoorLight = previous.shared.outdoorLight;
  if (previous.shared.guilds) {
    const guilds = new SharedGuilds({now: combatEngine.now});
    guilds.deserialize(previous.shared.guilds);
    combatEngine.shared.guilds = guilds;
  }
  if (inScope) {
    for (const [lower, a] of previous.shared.scopedAccounts) sharedAccounts.accounts.set(lower, a);
  } else sharedAccounts.deserialize(previous.shared.accounts);
  combatEngine.shared.accounts = sharedAccounts;
  combatEngine.shared.mapTicks = previous.shared.mapTicks;
  if (previous.shared.ground.maps) combatEngine.shared.ground.maps = previous.shared.ground.maps;
  combatEngine.shared.ground.now = previous.shared.ground.now;
  combatEngine.shared.ground.rng = previous.shared.ground.rng;
  combatEngine.shared.ground.resetTime = previous.shared.ground.resetTime;
  if (previous.shared.doors.maps) combatEngine.shared.doors.maps = previous.shared.doors.maps;
  combatEngine.shared.doors.now = previous.shared.doors.now;
  combatEngine.shared.doors.rng = previous.shared.doors.rng;
  // Re-alias every restored session's combat view onto the restored shared state.
  for (const s of self.sessions.values())
    if (s.combat) {
      s.combat.maps = combatEngine.shared.maps;
      s.combat.parameters = combatEngine.shared.parameters;
      s.combat.monsters = combatEngine.shared.maps[s.combat.areaId]?.monsters ?? [];
    }
  combatEngine.rebind();
}

// What changed, and its save: one journal line with only the change (or the whole save when the
// journal has outgrown it); a plain step's save waits for the next (lazySave).
function saveChanges(self, inScope, scopedAccounts, lazySave) {
  const {perf, sharedAccounts, store} = self.ctx;
  // The account keeps a copy of its player for the next sign-in.
  // (The account's copy of its player, for the next sign-in, is taken when a session ends:
  // logout, sign-in elsewhere, expiry. Copying every player on every change was most of the
  // server's time with many players.)
  const seen = {
    sessions: new Map(),
    accounts: new Map(),
    auth: inScope ? self.durableCache.auth : authJson(self),
    ids: inScope ? self.durableCache.ids : [...self.sessions.keys()].join(),
  };
  let changed = seen.auth !== self.durableCache.auth || seen.ids !== self.durableCache.ids;
  for (const [sid, s] of self.sessions)
    if (!inScope || inScope.has(sid)) {
      const json = JSON.stringify(stripRuntime(self, s));
      seen.sessions.set(sid, json);
      if (json !== self.durableCache.sessions.get(sid)) changed = true;
    }
  for (const [lower, a] of sharedAccounts.accounts)
    if (!scopedAccounts || scopedAccounts.has(lower)) {
      const json = accountJson(self, a);
      seen.accounts.set(lower, json);
      if (json !== self.durableCache.accounts.get(lower)) changed = true;
    }
  if (
    !inScope &&
    (self.durableCache.sessions.size !== seen.sessions.size ||
      self.durableCache.accounts.size !== seen.accounts.size)
  )
    changed = true;
  const {accounts: _accounts, ...metaRest} = store.metadata,
    metaJson = JSON.stringify(metaRest);
  if (metaJson !== self.durableCache.meta) changed = true;
  // A plain step (lazySave) only moves the player: its save waits up to half a second and goes
  // with the next one. Its sessions stay "changed" until then, so any other commit saves them.
  const deferred = changed && lazySave;
  if (deferred) scheduleLazySave(self);
  // Removed sessions and accounts (sign-out, expiry) within what this commit could change.
  const goneSessions =
    changed && !deferred
      ? (inScope ? [...inScope] : [...self.durableCache.sessions.keys()]).filter(
          sid => !self.sessions.has(sid) && self.durableCache.sessions.has(sid),
        )
      : [];
  const goneAccounts =
    changed && !deferred
      ? (scopedAccounts ? [...scopedAccounts] : [...self.durableCache.accounts.keys()]).filter(
          k => !sharedAccounts.accounts.has(k) && self.durableCache.accounts.has(k),
        )
      : [];
  if (changed && !deferred) {
    if (store.wantsCompaction()) {
      // The whole save, from the JSON the change check already has (this commit's, else the
      // last), so untouched players and accounts are not serialised again.
      perf.timed('save players and accounts (whole)', () =>
        writeWholeSave(
          self,
          sid => seen.sessions.get(sid),
          lower => seen.accounts.get(lower),
          metaJson,
          metaRest,
        ),
      );
    } else {
      // Only the change, as one journal line (game/accounts/sessions.mjs).
      const key = JSON.stringify,
        changedSessions = [],
        changedAccounts = [];
      for (const [sid, json] of seen.sessions)
        if (json !== self.durableCache.sessions.get(sid)) changedSessions.push(`${key(sid)}:${json}`);
      for (const sid of goneSessions) changedSessions.push(`${key(sid)}:null`);
      for (const [lower, json] of seen.accounts)
        if (json !== self.durableCache.accounts.get(lower)) changedAccounts.push(`${key(lower)}:${json}`);
      for (const lower of goneAccounts) changedAccounts.push(`${key(lower)}:null`);
      const parts = [];
      if (changedSessions.length) parts.push(`"s":{${changedSessions.join(',')}}`);
      if (changedAccounts.length) parts.push(`"a":{${changedAccounts.join(',')}}`);
      if (seen.auth !== self.durableCache.auth)
        parts.push(`"t":${JSON.stringify(Object.fromEntries(sharedAccounts.sessions))}`);
      if (metaJson !== self.durableCache.meta) parts.push(`"m":${metaJson}`);
      if (parts.length) perf.timed('save players and accounts', () => store.append(`{${parts.join(',')}}`));
    }
  }
  if (!deferred) {
    if (!inScope) {
      self.durableCache.sessions = seen.sessions;
      self.durableCache.accounts = seen.accounts;
    } else {
      for (const [k, v] of seen.sessions) self.durableCache.sessions.set(k, v);
      for (const [k, v] of seen.accounts) self.durableCache.accounts.set(k, v);
    }
    for (const sid of goneSessions) self.durableCache.sessions.delete(sid);
    for (const lower of goneAccounts) self.durableCache.accounts.delete(lower);
    self.durableCache.auth = seen.auth;
    self.durableCache.ids = seen.ids;
    self.durableCache.meta = metaJson;
  }
}

// The players are told: the world revision moves on and the live runtime publishes the change.
function publishCommit(self, id, result, commandId) {
  self.ctx.revision = Math.max(self.ctx.revision, self.ctx.liveRuntime?.revision ?? 0) + 1;
  if (self.ctx.liveRuntime) {
    self.ctx.liveRuntime.revision = self.ctx.revision;
    self.ctx.liveRuntime.publish(
      id,
      id === null ? {} : result,
      id === null && result instanceof Map ? result : null,
      commandId,
    );
  }
}
