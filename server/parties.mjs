// Parties, their chat lines, and how a kill's experience and loot are shared.
import {MonsterSimulation} from '../game/monsters/simulation.mjs';
import {Parties} from '../game/parties/parties.mjs';
import {countKill as guildKill} from '../game/guilds/goals.mjs';

// Called once by createServer (server.mjs).
export function setupParties(ctx) {
  const self = {ctx};
  const {bounties, characterConfig, charactersEngine, guildService, lastKilled, maps} = ctx;
  self.parties = new Parties({
    players: () => ctx.liveRuntime?.players() ?? {},
    slot: s => ctx.liveRuntime?.slot(s) ?? null,
    mapName: id => maps.get(id)?.name ?? '',
  });
  // Shared kill experience: granted at the kill, the "+N experience, shared" lines a moment later.
  self.partyLines = new Map();
  MonsterSimulation.splitKill = (killer, def) =>
    self.parties.splitKill(killer, def, {maxLevel: characterConfig.world.MaxLevel});
  MonsterSimulation.onKill = (killer, def, {lootKey = null, shares = null} = {}) => {
    // The monster book: kills by monster (game data id; at most 100,000 each).
    if (def?.id > 0) {
      const b = (killer.bestiary ??= {});
      b[def.id] = Math.min(100000, (b[def.id] ?? 0) + 1);
      lastKilled.set(def.id, Date.now());
    }
    const holder = self.parties.reserveLoot(killer, lootKey);
    if (holder && holder !== killer) {
      const sid = [...ctx.sessions].find(([, v]) => v === holder)?.[0];
      if (sid) {
        if (!self.partyLines.size) setImmediate((...a) => flushPartyLines(self, ...a));
        (self.partyLines.get(sid) ?? self.partyLines.set(sid, []).get(sid)).push({
          text: `Your turn: ${killer.name}'s kill dropped loot for you (30 seconds).`,
          color: 14,
        });
      }
    }
    // The other members' shares of the kill (the simulation gave the killer theirs); a kill made
    // elsewhere (scripts, tests) is split here.
    shares ??= self.parties.splitKill(killer, def, {maxLevel: characterConfig.world.MaxLevel}).others;
    // Guild goals (game/guilds/goals.mjs): the killer's guild counts the kill; reaching the week's
    // target pays the guild bank and tells its members who are online.
    {
      const g = guildService.lookup(killer)?.guild;
      if (g && def?.id > 0) {
        const paid = guildKill(g);
        if (paid)
          for (const [sid, s] of ctx.sessions)
            if (ctx.liveRuntime?.clients.has(sid) && guildService.lookup(s)?.guild === g) {
              if (!self.partyLines.size) setImmediate((...a) => flushPartyLines(self, ...a));
              (self.partyLines.get(sid) ?? self.partyLines.set(sid, []).get(sid)).push({
                text: `Your guild reached its weekly goal of ${g.weekly.target.toLocaleString()} monsters! ${paid.toLocaleString()} gold was paid into the guild bank.`,
                color: 14,
              });
            }
      }
    }
    // Bounties: the kill counts for the killer and for each member who shared it.
    if (def?.id > 0)
      for (const s of [killer, ...shares.map(x => x.session)]) {
        const done = bounties.count(s, def.id);
        if (!done.length) continue;
        const sid = [...ctx.sessions].find(([, v]) => v === s)?.[0];
        if (!sid) continue;
        if (!self.partyLines.size) setImmediate((...a) => flushPartyLines(self, ...a));
        (self.partyLines.get(sid) ?? self.partyLines.set(sid, []).get(sid)).push(...done);
      }
    for (const {session, amount} of self.parties.grantShares(shares, {
      maxLevel: characterConfig.world.MaxLevel,
      levelUp: s => charactersEngine.apply(s),
    })) {
      const sid = [...ctx.sessions].find(([, v]) => v === session)?.[0];
      if (!sid) continue;
      if (!self.partyLines.size) setImmediate((...a) => flushPartyLines(self, ...a));
      (self.partyLines.get(sid) ?? self.partyLines.set(sid, []).get(sid)).push({
        text: `+${amount} experience, shared (${killer.name}'s kill)`,
        color: 13,
      });
    }
  };
  return {
    parties: self.parties,
  };
}

function flushPartyLines(self) {
  const lines = self.partyLines;
  self.partyLines = new Map();
  self.ctx.commit(
    null,
    () =>
      new Map(
        [...lines]
          .filter(([sid]) => self.ctx.sessions.has(sid))
          .map(([sid, notices]) => [sid, {ok: true, event: 'party', notices}]),
      ),
  );
}
