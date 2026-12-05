// /api/combat: melee attacks, shooting. Called from gameRoutes (server/routes/game.mjs).
import {HttpError} from '../../common.mjs';
import {NEXT} from '../../context.mjs';

// NEXT for any other request.
export async function combatRoutes(ctx, l) {
  const {data, execute, reply, session, url} = l;
  const {catalog, characterConfig, charactersEngine, combatEngine, maps, projectiles} = ctx;
  if (url.pathname === '/api/combat') {
    if (data.action === 'shoot') {
      // modProcess.bas Case 72 + modCombat.bas ProjectileDamage.
      if (Object.keys(data).some(k => !['sessionId', 'action'].includes(k)))
        throw new HttpError(400, 'Invalid combat request.');
      return reply(
        execute(() => {
          const no = m => ({ok: false, event: 'blocked', message: m}),
            now = Date.now(),
            items = session.inventory.items,
            object = i => catalog.objects.find(o => o.id === i?.objectId);
          if (session.state.hp <= 0 || session.death) return no('You are dead!');
          if (now <= (session.shootReadyAt ?? 0)) return {ok: false, event: 'cooldown', message: ''};
          const weapon = items.find(i => i.equipped && object(i)?.type === 10),
            ammo = items.find(i => i.equipped && object(i)?.type === 11);
          if (!weapon) return no('You need a projectile weapon.');
          if (!ammo) return no('You have no ammunition equipped.');
          const w = object(weapon),
            a = object(ammo),
            ring = items.find(i => i.equipped && object(i)?.type === 8);
          let damage = characterConfig.world.StatStrength + w.data[0] + a.data[0] + 1;
          if (ring && object(ring).data[0] === 0) damage += object(ring).data[2];
          const map = maps.get(session.state.mapId);
          const launched = projectiles.launch(session, map, {
            type: a.data[2] || 1,
            damage: Math.max(0, Math.min(255, damage)),
            magic: false,
          });
          if (!launched.ok) return no('');
          session.shootReadyAt = now + 850;
          if (ammo.value <= 1) session.inventory.items = items.filter(i => i !== ammo);
          else {
            ammo.value--;
            ammo.quantity = ammo.value;
          }
          return {ok: true, event: 'shoot', actorEvent: null};
        }),
      );
    }
    if (data.action === 'attackPlayer') {
      if (
        Object.keys(data).some(k => !['sessionId', 'action', 'playerId'].includes(k)) ||
        !Number.isInteger(data.playerId) ||
        data.playerId < 1 ||
        data.playerId > 80
      )
        throw new HttpError(400, 'Invalid combat request.');
      return reply(
        execute(() => combatEngine.attackPlayer(session, maps.get(session.state.mapId), data.playerId)),
      );
    }
    // instanceId: the monster's "<area runtime>:<serial>" (unique across the areas in sight).
    if (
      Object.keys(data).some(k => !['sessionId', 'action', 'instanceId'].includes(k)) ||
      data.action !== 'attack' ||
      typeof data.instanceId !== 'string' ||
      !/^[0-9a-f-]{36}:\d{1,15}$/.test(data.instanceId)
    )
      throw new HttpError(400, 'Invalid combat request.');
    const map = maps.get(session.state.mapId);
    const result = execute(() => {
      const result = combatEngine.attack(session, map, data.instanceId);
      if (result.ok && ['hit', 'kill'].includes(result.event)) result.actorEvent = 'player-hit-monster';
      if (result.ok && session.character) charactersEngine.apply(session);
      return result;
    });
    return reply(result);
  }
  return NEXT;
}
