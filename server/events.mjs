// World events (the schedule board) and the minute timer that runs them.
import {eventBoard, carnageGame, runSchedule, WAITING_ROOM} from '../game/world/events.mjs';

// Called once by createServer (server.mjs).
export function setupEvents(ctx) {
  const {applyClock, combatEngine, hourAt, runLiveHook} = ctx;
  const eventSchedule = {carnageAt: null, warned: null};
  let eventHour = null,
    boardCache = null;
  function worldEvents() {
    const now = Date.now();
    if (boardCache && now - boardCache.at < 1000) return boardCache.board;
    const board = eventBoard(combatEngine.scriptFlags ?? {}, {
      hour: hourAt(),
      guildName: id => combatEngine.shared.guilds.get(id)?.name ?? '',
      game: eventSchedule.game ?? carnageGame(Math.floor(now / (48 * 60000))),
      carnageIn: eventSchedule.carnageAt ? eventSchedule.carnageAt - now : null,
    });
    boardCache = {at: now, board};
    return board;
  }
  function runMinuteTimer() {
    const hostId = [...(ctx.liveRuntime?.clients.keys() ?? [])].find(
      id => ctx.sessions.get(id)?.character && ctx.sessions.get(id)?.name,
    );
    if (!hostId) return false;
    try {
      ctx.commit(null, () => {
        const host = ctx.sessions.get(hostId);
        let result;
        ctx.scriptLight = true;
        try {
          result = ctx.withHook({}, runLiveHook(host, 'MINUTETIMER', []));
        } finally {
          ctx.scriptLight = false;
          applyClock();
        }
        const notices = [],
          hour = hourAt();
        runSchedule(eventSchedule, {
          flags: combatEngine.scriptFlags,
          hour,
          before: eventHour,
          now: Date.now(),
          run: name => {
            result = ctx.withHook(result, runLiveHook(host, name, []));
          },
          waiting: () =>
            [...ctx.liveRuntime.clients.keys()].filter(
              id => ctx.sessions.get(id)?.state?.mapId === WAITING_ROOM,
            ).length,
          announce: text => notices.push({text, color: 11}),
        });
        eventHour = hour;
        boardCache = null;
        const out = new Map([[hostId, result]]);
        if (notices.length)
          for (const id of ctx.liveRuntime.clients.keys()) {
            const r = out.get(id) ?? {ok: true};
            out.set(id, {...r, notices: [...(r.notices ?? []), ...notices]});
          }
        return out;
      });
    } catch (error) {
      ctx.scriptLight = false;
      ctx.liveRuntime.fault(error);
      return false;
    }
    return true;
  }
  return {eventSchedule, runMinuteTimer, worldEvents};
}
