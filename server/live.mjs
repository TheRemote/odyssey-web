// Starts the live world (game/live/live-server.mjs): the world tick, streams to players, and what
// each player is sent.
import {LiveServer} from '../game/live/live-server.mjs';
import {SCRIPT_MINUTE_MS} from '../game/world/events.mjs';
import {LEASH} from '../game/monsters/motion.mjs';

// Called once by createServer (server.mjs), when everything else exists.
export function setupLive(ctx) {
  const {
    advanceSession,
    applyClock,
    combatEngine,
    commit,
    enterGame,
    greeting,
    guildService,
    leaveGame,
    perf,
    reconnectGrace,
    runLiveHook,
    runMinuteTimer,
    saveFile,
    saveWorldNow,
    sessions,
    sharedAccounts,
    snapshot,
    worldData,
  } = ctx;
  {
    ctx.liveRuntime = new LiveServer({
      leaveGrace: reconnectGrace,
      hpVisible: (viewer, target) =>
        target.guild > 0 &&
        ((viewer.access ?? 0) > 0 ||
          (viewer.guild > 0 &&
            (viewer.guild === target.guild ||
              (combatEngine.shared.guilds.get(target.guild)?.declarations ?? []).some(
                d => d.type === 0 && d.guild === viewer.guild,
              )))),
      spriteFor: s => {
        const g = guildService.lookup(s);
        return g?.guild.sprite > 0 ? g.guild.sprite : null;
      },
      session: id => sessions.get(id),
      view: (id, extra) => snapshot(id, sessions.get(id), extra),
      onJoin: id => {
        const s = sessions.get(id);
        if (s) commit(id, () => ({ok: true, event: 'join', notices: greeting(s)}));
        enterGame(id);
      },
      // A refreshed page resumes its session without rejoining: greet it again (only it).
      onResume: (id, slot, req) => {
        const s = sessions.get(id);
        if (s && new URL(req.url, 'http://local').searchParams.get('greet') === '1')
          commit(id, () => ({ok: true, event: 'join', notices: greeting(s)}));
      },
      onLeave: (id, slot) => {
        try {
          leaveGame(id);
          commit(id, () => combatEngine.disconnect(sessions.get(id), slot));
        } finally {
          combatEngine.release(slot);
        }
      },
      onEvict: id => leaveGame(id),
      advance: () => {
        const tick = Date.now(),
          groups = new Map();
        // frmMain.frm: once per calendar day, "A new day dawns…", DAYTIMER and guild upkeep.
        const today = Math.floor((tick - new Date(tick).getTimezoneOffset() * 60000) / 86400000);
        if (ctx.worldDay === null) ctx.worldDay = worldData.day ?? today;
        if (today > ctx.worldDay && ctx.liveRuntime.clients.size) {
          ctx.worldDay = today;
          try {
            commit(null, () => {
              const online = [...ctx.liveRuntime.clients.keys()].map(id => sessions.get(id)).filter(Boolean);
              const guildNotes = guildService.newDay(today, online);
              const daytimer = online.find(s => s.character && s.name);
              if (daytimer) runLiveHook(daytimer, 'DAYTIMER', []);
              return new Map(
                [...ctx.liveRuntime.clients.keys()].map(id => {
                  const s = sessions.get(id);
                  return [
                    id,
                    {
                      notices: [
                        {text: 'A new day dawns in the land of Odyssey!', color: 7},
                        ...guildNotes.filter(n => n.guild === s.guild).map(n => ({text: n.text, color: 15})),
                      ],
                    },
                  ];
                }),
              );
            });
          } catch (error) {
            ctx.liveRuntime.fault(error);
          }
        }
        // frmMain.frm MinuteTimer: the MINUTETIMER world script (day/night light, jail, lottery,
        // the timed events), every SCRIPT_MINUTE_MS (90 s: the original's 60 s ran the events too
        // often for a small player base). It needs a script context, so it is hosted by a
        // connected player; nobody online means nothing observes it.
        if (tick - ctx.lastMinute >= SCRIPT_MINUTE_MS) {
          ctx.lastMinute = tick;
          runMinuteTimer();
        }
        for (const id of ctx.liveRuntime.clients.keys()) {
          const mapId = sessions.get(id).state.mapId;
          if (!groups.has(mapId)) groups.set(mapId, []);
          groups.get(mapId).push(id);
        }
        // One commit (one rollback snapshot) for the whole tick: a commit per map with
        // players copied all shared state once per map, every 50 ms. If any map's frame
        // fails, the tick is rolled back and re-run map by map, so only that map's
        // players are faulted, as before.
        const frameOf = ids => {
          const frame = combatEngine.advanceFrame(
            ids.map(id => sessions.get(id)),
            tick,
          );
          const results = new Map(
            ids.map(id => {
              const session = sessions.get(id),
                result = advanceSession(session, tick, frame.get(session));
              delete result.sourceEvents;
              if (['tick', 'blocked'].includes(result.event)) {
                delete result.ok;
                result.event = 'state';
                result.message = '';
              }
              return [id, result];
            }),
          );
          const attacks = [...results.values()].flatMap(r => r.monsterAttacks ?? []);
          for (const r of results.values()) r.monsterAttacks = attacks;
          return results;
        };
        // The tick's rollback copy: the monster areas within sight and leash of a player online (the
        // only ones the frame advances), not every area of the world 20 times a second.
        const near = new Set();
        for (const id of ctx.liveRuntime.clients.keys()) {
          const st = sessions.get(id)?.state;
          if (st) for (const a of combatEngine.areasInSight(st.mapId, st.x, st.y, 2 * LEASH)) near.add(a.id);
        }
        // (its save waits up to half a second, as a step's does: the tick changes players 20 times a
        // second - regeneration, timers - and each change was written and fsynced on the game's thread)
        const online = {scope: [...ctx.liveRuntime.clients.keys()], areas: [...near], lazySave: true};
        if (groups.size)
          perf.timed(`game tick (${online.scope.length} online)`, () => {
            try {
              commit(
                null,
                () => {
                  applyClock();
                  const all = new Map();
                  for (const ids of groups.values()) for (const [id, r] of frameOf(ids)) all.set(id, r);
                  combatEngine.shared.world.advance(tick);
                  return all;
                },
                null,
                online,
              );
            } catch {
              for (const ids of groups.values())
                try {
                  commit(
                    null,
                    () => {
                      const results = frameOf(ids);
                      combatEngine.shared.world.advance(tick);
                      return results;
                    },
                    null,
                    online,
                  );
                } catch (error) {
                  ctx.liveRuntime.fault(error, ids);
                }
            }
          });
      },
      world: combatEngine.shared.world,
    });
    combatEngine.shareWorld(ctx.liveRuntime);
    combatEngine.shared.accounts = sharedAccounts;
    // Periodic world state save (every 30s) - only when explicit saveFile provided
    if (saveFile) {
      ctx.worldSaveInterval = setInterval(
        () => perf.timed('save shared world (ground, doors, flags)', saveWorldNow),
        30000,
      );
    }
    // Doors and map resets reach players in the stream's own update events
    // (game/live/events.mjs: door.open/door.close, entities leaving), like every other change.
  }
}
