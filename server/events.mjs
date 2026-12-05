// World events (the schedule board) and the minute timer that runs them.
import {eventBoard, carnageGame, runSchedule, WAITING_ROOM} from '../game/world/events.mjs';

// Called once by createServer (server.mjs).
export function setupEvents(ctx) {
  const self = {ctx};
  const {applyClock, combatEngine, hourAt, runLiveHook} = ctx;
  self.eventSchedule = {carnageAt: null, warned: null};
  self.eventHour = null;
  self.boardCache = null;
  return {
    eventSchedule: self.eventSchedule,
    runMinuteTimer: () => runMinuteTimer(self),
    worldEvents: () => worldEvents(self),
  };
}

function worldEvents(self) {
  const {combatEngine, hourAt} = self.ctx;

  const now = Date.now();
  if (self.boardCache && now - self.boardCache.at < 1000) return self.boardCache.board;
  const board = eventBoard(combatEngine.scriptFlags ?? {}, {
    hour: hourAt(),
    guildName: id => combatEngine.shared.guilds.get(id)?.name ?? '',
    game: self.eventSchedule.game ?? carnageGame(Math.floor(now / (48 * 60000))),
    carnageIn: self.eventSchedule.carnageAt ? self.eventSchedule.carnageAt - now : null,
  });
  self.boardCache = {at: now, board};
  return board;
}

function runMinuteTimer(self) {
  const {applyClock, combatEngine, hourAt, runLiveHook} = self.ctx;

  const hostId = [...(self.ctx.liveRuntime?.clients.keys() ?? [])].find(
    id => self.ctx.sessions.get(id)?.character && self.ctx.sessions.get(id)?.name,
  );
  if (!hostId) return false;
  try {
    self.ctx.commit(null, () => {
      const host = self.ctx.sessions.get(hostId);
      let result;
      self.ctx.scriptLight = true;
      try {
        result = self.ctx.withHook({}, runLiveHook(host, 'MINUTETIMER', []));
      } finally {
        self.ctx.scriptLight = false;
        applyClock();
      }
      const notices = [],
        hour = hourAt();
      runSchedule(self.eventSchedule, {
        flags: combatEngine.scriptFlags,
        hour,
        before: self.eventHour,
        now: Date.now(),
        run: name => {
          result = self.ctx.withHook(result, runLiveHook(host, name, []));
        },
        waiting: () =>
          [...self.ctx.liveRuntime.clients.keys()].filter(
            id => self.ctx.sessions.get(id)?.state?.mapId === WAITING_ROOM,
          ).length,
        announce: text => notices.push({text, color: 11}),
      });
      self.eventHour = hour;
      self.boardCache = null;
      const out = new Map([[hostId, result]]);
      if (notices.length)
        for (const id of self.ctx.liveRuntime.clients.keys()) {
          const r = out.get(id) ?? {ok: true};
          out.set(id, {...r, notices: [...(r.notices ?? []), ...notices]});
        }
      return out;
    });
  } catch (error) {
    self.ctx.scriptLight = false;
    self.ctx.liveRuntime.fault(error);
    return false;
  }
  return true;
}
