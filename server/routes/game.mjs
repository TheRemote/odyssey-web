// Gameplay POST routes: movement, combat, items, trade, chat, guilds, parties, quests, staff
// commands. Each runs as one commit (rolled back if it fails).
import {HttpError, body, DIRECTIONS, checkOrigin} from '../common.mjs';
import {NEXT} from '../context.mjs';
import {tileAt, edgeAt} from '../../game/world/map.mjs';
import {actionRoutes} from './game/actions.mjs';
import {staffRoutes} from './game/staff.mjs';
import {socialRoutes} from './game/social.mjs';
import {itemRoutes} from './game/items.mjs';
import {characterRoutes} from './game/character.mjs';
import {combatRoutes} from './game/combat.mjs';

// Gameplay POSTs; NEXT for any other request.
export async function gameRoutes(ctx, h) {
  const {json, req, url} = h;
  const {
    combatEngine,
    commit,
    getSession,
    guildService,
    maps,
    npcGreeting,
    playerMovementStep,
    requestBudget,
    runLiveHook,
    withHook,
    world,
    worldEpoch,
  } = ctx;
  if (
    req.method === 'POST' &&
    [
      '/api/quests',
      '/api/report',
      '/api/bounties',
      '/api/move',
      '/api/jump',
      '/api/inventory',
      '/api/pickup',
      '/api/trade',
      '/api/bank',
      '/api/character',
      '/api/identity',
      '/api/description',
      '/api/look',
      '/api/tell',
      '/api/chat',
      '/api/appearance',
      '/api/combat',
      '/api/command',
      '/api/cast',
      '/api/skill',
      '/api/click',
      '/api/repair',
      '/api/sell',
      '/api/guild',
      '/api/god',
      '/api/info',
      '/api/npc',
      '/api/party',
      '/api/prefs',
    ].includes(url.pathname)
  ) {
    checkOrigin(req);
    const data = await body(req);
    const session = getSession(data.sessionId);
    const commandId = ++ctx.commandSerial;
    let executed = false;
    const execute = (mutate, options) => {
      const result = commit(data.sessionId, mutate, commandId, options);
      executed = true;
      return result;
    };
    function reply(result = {}) {
      // (nothing was executed: the answer changes nothing, so its commit - which still publishes it -
      // needs a rollback copy of this player alone, not of everyone online: a refused step, sent at
      // a walker's pace by every client, copied every player's session)
      if (!executed) execute(() => result, {scope: [data.sessionId], lazySave: true, areas: [], light: true});
      // An NPC click's menu (world merge) rides on the ack: it is for the clicking player only.
      return json(200, {
        type: 'ack',
        ok: result?.ok !== false,
        event: result?.event ?? 'ack',
        ...(result?.npcMenu ? {npcMenu: result.npcMenu} : {}),
        ...(result?.npcLine ? {npcLine: result.npcLine} : {}),
        ...(result?.inspection ? {inspection: result.inspection} : {}),
        commandId,
        revision: Math.max(ctx.revision, ctx.liveRuntime.revision),
        worldEpoch,
      });
    }
    if (
      !['/api/character', '/api/identity', '/api/appearance', '/api/jump'].includes(url.pathname) &&
      !ctx.liveRuntime.clients.has(data.sessionId)
    )
      throw new HttpError(409, 'Refresh/reconnect to join the live world before gameplay.');
    // Requests per player (requestBudget, server.mjs): a client sending far more than play needs
    // is refused for a moment.
    if (!requestBudget.take(data.sessionId)) throw new HttpError(429, 'Too many requests. Slow down.');
    // The other gameplay routes, by theme (server/routes/game/); NEXT passes the request on.
    const request = {data, execute, json, reply, session, url};
    for (const routes of [
      actionRoutes,
      staffRoutes,
      socialRoutes,
      itemRoutes,
      characterRoutes,
      combatRoutes,
    ]) {
      const answer = await routes(ctx, request);
      if (answer !== NEXT) return answer;
    }
    if (!DIRECTIONS.has(data.direction)) throw new HttpError(400, 'Invalid direction.');
    if (Object.hasOwn(data, 'running') && typeof data.running !== 'boolean')
      throw new HttpError(400, 'Running must be a boolean.');
    if (Object.hasOwn(data, 'free') && typeof data.free !== 'boolean')
      throw new HttpError(400, 'Free must be a boolean.');
    // Staff move a tile in two frames through walls and monsters (CWalkStep 16, no
    // energy); holding Shift they move like players (the original used Alt, which is
    // the browser's Back shortcut). Players can't ask for it.
    const free = data.free === true && (session.access ?? 0) > 0;
    // The client streams its moves (up to a few awaiting answers, as the original client
    // wrote them to its socket) so the pace doesn't depend on the round trip. Each is a
    // step from wherever the player is when it arrives: two the network swaps still end
    // where the client put the player.
    // Pace: each accepted step moves the earliest-next-step clock on by the time a step takes
    // (a walking step is 416 ms, a running one 208 ms - animation.mjs; 40 ms for staff),
    // a little less for timer jitter; a step is refused only while that clock is more than
    // five steps ahead. The average speed is held to the game's, but steps the network
    // delivers bunched together aren't refused (a refused step snaps the client back a tile).
    // (It was 90 ms for everyone: a modified client could walk four times as fast.)
    // A running request gets a run's pace even as the energy runs out: the client (which hears
    // of the energy a moment late) keeps sending at a run, and refusing those steps snapped
    // players back (rubber banding, also when a staff member let go of free movement).
    const now = Date.now(),
      interval = free ? 40 : data.running === true ? 195 : 395;
    if (!session.lastMove) session.moveClock = 0; // lastMove 0: no wait owed (login, tests)
    const clock = Math.max(session.moveClock ?? 0, now);
    // Five steps' grace: the client keeps up to four moves in flight (MOVES_AHEAD), and a
    // network stall can deliver all of them at once (three steps' grace refused the last one
    // when a little was already owed: a snap back). The average pace still holds.
    if (clock - now > interval * 5) return reply({ok: false, event: 'cooldown', message: ''});
    // A plain step (open ground on this map: no warp, door, plate, damage, script or click
    // tile, no map edge) changes only the mover and the shared world, which commit copies
    // anyway: its rollback copy needs only the mover's session (every online player's was
    // copied for every step - work that grew with the square of the players online).
    const plainStep = (() => {
      const m = maps.get(session.state.mapId),
        [ddx, ddy] = {up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0]}[data.direction];
      if (!m || edgeAt(m, session.state.x, session.state.y, data.direction)) return false;
      const t = tileAt(m, session.state.x + ddx, session.state.y + ddy);
      // (A damage tile does nothing to staff moving freely: a plain step for them.)
      const special = free ? [2, 3, 4, 8, 11, 12] : [2, 3, 4, 8, 9, 11, 12];
      return !!t && !special.includes(t.att) && !special.includes(t.att2);
    })();
    // IsVacant (modServer.bas) counts live monsters as occupied, and the
    // aggro scan (modMovement.bas:76-104) runs only after a tile move.
    const result = execute(
      () => {
        const map = maps.get(session.state.mapId);
        const [dx, dy] = {up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0]}[data.direction];
        if (!free && combatEngine.monsterAt(session, session.state.x + dx, session.state.y + dy)) {
          session.state.direction = {up: 0, down: 1, left: 2, right: 3}[data.direction];
          return {ok: false, event: 'blocked', message: 'A monster is in the way.'};
        }
        session.lastMove = now;
        session.lastMoveFree = free;
        session.moveClock = clock + interval;
        const moveStep = free ? 16 : playerMovementStep(session.state, data.running);
        const oldMapId = session.state.mapId;
        const moved = world.move(session.state, data.direction, {
          running: !free && data.running === true,
          free,
          onLethal: (map, position) => combatEngine.killPlayer(session, map, position),
        });
        if (moved.ok && moved.event === 'move') combatEngine.playerMoved(session, map);
        let stepped = {...moved};
        if (moved.ok && ['move', 'door'].includes(moved.event) && session.state.mapId === oldMapId) {
          const tile = tileAt(map, session.state.x, session.state.y);
          // modMovement.bas Case 8: a touch plate opens the tile at AttData(0..1);
          // AttData(2)>0 restricts it to rank>=1 members of the guild owning that hall.
          if (tile?.att === 8) {
            const [tx, ty, hall] = tile.attData,
              guild = guildService.lookup(session);
            const allowed = !(hall > 0) || (guild && guild.rank >= 1 && guild.guild.hall === hall);
            const target = tileAt(map, tx, ty);
            if (allowed && target && target.att > 0)
              combatEngine.shared.doors.openOrdinaryDoor(map.id, tx, ty, Date.now());
          }
          // modMovement.bas Case 11: script tiles run MAP<map>_<x>_<y>.
          // Free (staff) movement passes over step scripts as it passes through walls (hold Shift to
          // walk like a player and trigger them): the client then needn't wait on each script tile.
          if (tile && (tile.att === 11 || tile.att2 === 11) && !free)
            stepped = withHook(stepped, runLiveHook(session, `MAP${map.id}_${tile.x}_${tile.y}`, []));
        }
        if (moved.ok && session.state.mapId !== oldMapId) {
          if (combatEngine.shared?.world) combatEngine.shared.world.leave(session, oldMapId);
          if (combatEngine.shared?.world) combatEngine.shared.world.enter(session, session.state.mapId);
        }
        if (moved.ok) {
          const greeting = npcGreeting(session);
          if (greeting) stepped = {...stepped, notices: [...(stepped.notices ?? []), greeting]};
        }
        return {
          ...stepped,
          moveStep,
          ...(plainStep && stepped.ok && stepped.event === 'move' ? {stepOnly: true} : {}),
        };
      },
      plainStep
        ? {
            scope: [data.sessionId],
            lazySave: true,
            light: true,
            areas: combatEngine
              .areasInSight(session.state.mapId, session.state.x, session.state.y, 14)
              .map(a => a.id),
          }
        : undefined,
    );
    return reply(result);
  }
  return NEXT;
}
