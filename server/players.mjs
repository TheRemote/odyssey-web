// Entering and leaving the game, NPC greetings and talk, using an object, hook results, and the
// staff log (errors, deaths, valuable items).
import path from 'node:path';
import {npcNear} from '../game/world/map.mjs';
import {readdirSync} from 'node:fs';

// Called once by createServer (server.mjs).
export function setupPlayers(ctx) {
  const self = {ctx};
  const {
    catalog,
    charactersEngine,
    combatEngine,
    createdCharacters,
    guildService,
    inventoryEngine,
    joinGame,
    keys,
    maps,
    npcDef,
    otherSlots,
    parties,
    runLiveHook,
    saveFile,
  } = ctx;
  // The staff dashboard's recent events (newest first, kept in memory): script errors, deaths,
  // and valuable items picked up or dropped.
  self.staffLog = {errors: [], deaths: [], items: []};
  combatEngine.onScriptError = (name, message, s) =>
    logStaff(self, self.staffLog.errors, {
      script: name,
      message: String(message).slice(0, 300),
      player: s?.name ?? null,
    });
  combatEngine.services.life.onDeath = (s, cause) =>
    logStaff(
      self,
      self.staffLog.deaths,
      {
        player: s.name,
        level: s.inventory?.level,
        cause:
          cause?.kind === 'monster'
            ? cause.name
            : cause?.kind === 'player'
              ? `${cause.name} (player)`
              : 'surroundings',
        map: maps.get(s.state.mapId)?.name ?? '',
        x: s.state.x,
        y: s.state.y,
      },
      30,
    );
  // NPCs greet a player who comes within their range (the NPC's radius): once, then not again
  // for that player until NPC_GREET_COOLDOWN has passed, however often they step in and out.
  self.NPC_GREET_COOLDOWN = 5 * 60 * 1000;
  // GUILDJOIN / GUILDLEAVE / GUILDINVITE run as the acting player (game/guilds/guilds.mjs script()).
  guildService.runHook = (s, name) => runLiveHook(s, name, []);
  return {
    KEYWORDS: text => KEYWORDS(self, text),
    backupList: () => backupList(self),
    enterGame: id => enterGame(self, id),
    leaveGame: id => leaveGame(self, id),
    logItem: (s, objectId, what) => logItem(self, s, objectId, what),
    npcGreeting: session => npcGreeting(self, session),
    npcTalk: session => npcTalk(self, session),
    staffLog: self.staffLog,
    useObject: (session, slot) => useObject(self, session, slot),
    withHook: (result, r) => withHook(self, result, r),
  };
}

function enterGame(self, id) {
  const {createdCharacters, joinGame, otherSlots, parties, runLiveHook} = self.ctx;

  const client = self.ctx.liveRuntime?.clients.get(id),
    s = self.ctx.sessions.get(id);
  if (!client || client.joined || !s?.character || !s.name) return;
  client.joined = true;
  const fresh = createdCharacters.has(s);
  createdCharacters.delete(s);
  self.ctx.commit(id, () => {
    const text = fresh
      ? `All hail ${s.name}, a new adventurer in this land!`
      : `${s.name} has joined the game!`;
    const result = {
      ok: true,
      event: 'join',
      deliveries: s.status === 25 ? [] : otherSlots(client.slot).map(player => ({player, text, color: 3})),
    };
    if (fresh) s.status = 2;
    parties.join(s);
    return joinGame ? withHook(self, result, runLiveHook(s, 'JOINGAME', [])) : result;
  });
}

// CloseSocket: PARTGAME, status 2 ends, everyone else sees "<name> has left the game!".
// The newest backup folders next to the save (for the dashboard).
function backupList(self) {
  const {saveFile} = self.ctx;

  if (!saveFile) return [];
  try {
    const d = path.join(path.dirname(saveFile), 'backups');
    return readdirSync(d).sort().reverse().slice(0, 6);
  } catch {
    return [];
  }
}

function logStaff(self, list, entry, max = 50) {
  list.unshift({at: Date.now(), ...entry});
  if (list.length > max) list.length = max;
}

function logItem(self, s, objectId, what) {
  const {inventoryEngine, maps} = self.ctx;

  const o = inventoryEngine.objects.get(objectId);
  if (o && (o.sellPrice ?? 0) >= 5000)
    logStaff(
      self,
      self.staffLog.items,
      {player: s.name, item: o.name, worth: o.sellPrice, what, map: maps.get(s.state.mapId)?.name ?? ''},
      30,
    );
}

function npcGreeting(self, session) {
  const {maps, npcDef} = self.ctx;

  const map = maps.get(session.state.mapId),
    near = map ? npcNear(map, session.state.x, session.state.y) : null,
    key = near ? `${map.id}:${near.id}` : null;
  if (key === session.nearNpc) return null;
  session.nearNpc = key;
  if (!key) return null;
  const def = npcDef(near.npc),
    now = Date.now(),
    seen = (session.npcGreeted ??= {});
  for (const [k, at] of Object.entries(seen)) if (now - at >= self.NPC_GREET_COOLDOWN) delete seen[k];
  if (!def?.greeting || seen[key]) return null;
  seen[key] = now;
  return {text: `${def.name} says, "${def.greeting}"`, color: 15};
}

// Talk: the NPC in range says its say lines (SayText 1-5) one after another, to this player.
function npcTalk(self, session) {
  const {maps, npcDef} = self.ctx;

  const map = maps.get(session.state.mapId),
    near = map ? npcNear(map, session.state.x, session.state.y) : null;
  const def = near && npcDef(near.npc),
    lines = (def?.sayings ?? []).filter(t => typeof t === 'string' && t.trim());
  if (!def) return {ok: false, event: 'blocked', message: 'There is nobody here to talk to.'};
  if (!lines.length) return {ok: false, event: 'blocked', message: `${def.name} has nothing more to say.`};
  const key = `${map.id}:${near.id}`,
    said = (session.npcTalked ??= {}),
    i = ((said[key] ?? -1) + 1) % lines.length;
  said[key] = i;
  return {
    ok: true,
    event: 'npc',
    notices: [{text: `${def.name} says, "${lines[i]}"`, color: 15}],
    npcLine: {npc: near.id, text: lines[i], index: i, count: lines.length},
  };
}

function leaveGame(self, id) {
  const {joinGame, otherSlots, parties, runLiveHook} = self.ctx;

  const client = self.ctx.liveRuntime?.clients.get(id),
    s = self.ctx.sessions.get(id);
  if (!client?.joined || client.left || !s) return;
  client.left = true;
  self.ctx.commit(id, () => {
    // modServer.bas CloseSocket 1708-1714: every timer the player still has pending runs now,
    // in slot order (each cleared first), then PARTGAME.
    let result = {ok: true, event: 'leave'};
    const timers = s.combat?.runtimeTimers;
    if (joinGame && Array.isArray(timers))
      for (let slot = 0; slot < timers.length; slot++) {
        const t = timers[slot];
        if (!t) continue;
        timers[slot] = null;
        result = withHook(self, result, runLiveHook(s, String(t.name), []));
      }
    // Leaving the game leaves the party (the original's PARTGAME did it on flags).
    const partyLeft = parties.remove(s);
    if (partyLeft.length)
      result.deliveries = [...(result.deliveries ?? []), ...partyLeft.filter(l => l.player !== client.slot)];
    if (joinGame) result = withHook(self, result, runLiveHook(s, 'PARTGAME', []));
    if (s.status === 2) s.status = 0;
    if (s.status !== 25)
      result.deliveries = [
        ...(result.deliveries ?? []),
        ...otherSlots(client.slot).map(player => ({
          player,
          text: `${s.name} has left the game!`,
          color: 3,
        })),
      ];
    return result;
  });
}

function withHook(self, result, r) {
  if (!r?.present) return result;
  return {
    ...result,
    notices: [...(result.notices ?? []), ...r.notices],
    deliveries: [...(result.deliveries ?? []), ...r.deliveries],
    floatTexts: [...(result.floatTexts ?? []), ...r.floatTexts],
    visualEffects: [...(result.visualEffects ?? []), ...r.visualEffects],
  };
}

function KEYWORDS(self, text) {
  const words = [];
  let q = false,
    w = '';
  for (const ch of text) {
    if (ch === '"') {
      q = !q;
      continue;
    }
    if (ch === ' ' && !q) {
      if (w) words.push(w);
      w = '';
      continue;
    }
    w += ch;
  }
  if (w) words.push(w);
  return words;
}

// Server/modProcess.bas Case 10 (Use Object): USEOBJ<id> first; a nonzero result
// means the script handled it. Otherwise the object type decides.
function useObject(self, session, slot) {
  const {catalog, charactersEngine, combatEngine, inventoryEngine, keys, maps, runLiveHook} = self.ctx;

  const no = message => ({ok: false, event: 'blocked', message});
  if (session.state.hp <= 0 || session.death) return no('You are dead!');
  let item = session.inventory.items.find(i => i.slot === slot);
  if (!item) return no('No such object.');
  const objectId = item.objectId,
    object = catalog.objects.find(o => o.id === objectId);
  if (!object) return no('No such object.');
  const r = runLiveHook(session, `USEOBJ${objectId}`, []);
  if (r.error)
    return withHook(
      self,
      no('That object’s script stopped with an error; staff can see it in the server log.'),
      r,
    );
  if (r.present && r.value !== 0) {
    if (session.character) charactersEngine.apply(session);
    return withHook(self, {ok: true, event: 'use'}, r);
  }
  item = session.inventory.items.find(i => i.slot === slot && i.objectId === objectId);
  if (!item) return withHook(self, {ok: true, event: 'use'}, r);
  const classId = session.character?.classId;
  if (object.classRestrictionMask && (!classId || object.classRestrictionMask & (1 << (classId - 1))))
    return withHook(self, no('Your class cannot use this object!'), r);
  let result;
  switch (object.type) {
    case 1:
    case 2:
    case 3:
    case 4:
    case 8:
    case 10:
    case 11:
      result = inventoryEngine.action(
        session.inventory,
        {action: 'equip', slot},
        session.character,
        session.state,
        {skipHook: true},
      );
      break;
    case 5: {
      const amount = object.data[1] ?? 0,
        kind = object.data[0],
        st = session.state;
      const set = (key, max, delta) => {
        st[key] = Math.max(0, Math.min(st[max], (st[key] ?? 0) + delta));
      };
      const effects = {
        0: ['hp', 'maxHp', amount, 10],
        1: ['hp', 'maxHp', -amount, null],
        2: ['mana', 'maxMana', amount, 9],
        3: ['mana', 'maxMana', -amount, null],
        4: ['energy', 'maxEnergy', amount, 14],
        5: ['energy', 'maxEnergy', -amount, null],
      }[kind];
      if (!effects) {
        result = no('You cannot use that object.');
        break;
      }
      set(effects[0], effects[1], effects[2]);
      session.inventory.items = session.inventory.items.filter(i => i !== item);
      result = {
        ok: true,
        event: 'use',
        message: `You use the ${object.name}.`,
        ...(effects[3] !== null
          ? {floatTexts: [{mapId: st.mapId, x: st.x, y: st.y, color: effects[3], text: String(amount)}]}
          : {}),
      };
      break;
    }
    case 7:
      result = keys.use(session, maps.get(session.state.mapId), slot, combatEngine.shared.doors, {
        skipHook: true,
      });
      break;
    case 9:
      result = {
        ok: true,
        event: 'use',
        message:
          session.guild > 0
            ? 'You are already in a guild.'
            : 'Open the Guilds window to found a guild with this deed.',
      };
      break;
    default:
      result = no('You cannot use that object.');
  }
  if (result.ok && session.character) charactersEngine.apply(session);
  return withHook(self, result, r);
}
