// Server/modProcess.bas chat flood control. One FloodTimer per player
// (session.tellFloodAt, runtime only, never saved): each line adds its cost
// (say, tell, emote, guild 1000 ms; yell 1200; broadcast 1500). When the backlog
// runs more than 5 s ahead, the player is autosquelched: Flag(41) = 5 (the
// jailtimer script counts it down each minute and unsquelches them) and
// everyone sees "<name> has been autosquelched!". Staff are never squelched.
// Jailed (Flag 40), squelched (Flag 41) or dead players are told "Nobody hears
// your pitiful cries." (tells are allowed while dead).
export const FLOOD_COST = Object.freeze({
  say: 1000,
  tell: 1000,
  emote: 1000,
  guild: 1000,
  yell: 1200,
  broadcast: 1500,
});
export const PITIFUL = Object.freeze({text: 'Nobody hears your pitiful cries.', color: 7});

// Returns a blocked result when this line may not be said, or null after charging it.
// players: the live roster {slot: session}, for the autosquelch announcement.
export function chatGate(session, kind, players, now) {
  const staff = (session.access ?? 0) > 0;
  if (!staff && !((session.flags?.[41] ?? 0) > 0) && Math.max(session.tellFloodAt ?? 0, now) - now > 5000) {
    session.tellFloodAt = 0;
    (session.flags ??= {})[41] = 5;
    const text = `${session.name} has been autosquelched!`;
    const deliveries = Object.entries(players ?? {})
      .filter(([, s]) => s !== session)
      .map(([slot]) => ({player: Number(slot), text, color: 15}));
    return {ok: false, event: 'blocked', message: '', notices: [{text, color: 15}], deliveries};
  }
  if ((session.flags?.[40] ?? 0) > 0 || (session.flags?.[41] ?? 0) > 0 || (kind !== 'tell' && session.death))
    return {ok: false, event: 'blocked', message: '', notices: [{...PITIFUL}]};
  if (!staff) session.tellFloodAt = Math.max(session.tellFloodAt ?? 0, now) + FLOOD_COST[kind];
  return null;
}
