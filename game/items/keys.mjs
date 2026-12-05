// Native type7 key use: modProcess.bas1310-1353. No arbitrary unlock endpoint.
// Opens the shared door slot for every player on the map (Map.Door, ten seconds).
import {tileAt, inBounds} from '../world/map.mjs';
export class Keys {
  constructor(catalog, policy, {now = Date.now} = {}) {
    this.objects = new Map(catalog.objects.map(o => [o.id, o]));
    this.present = new Set(policy.present.map(n => n.toUpperCase()));
    this.now = now;
  }
  use(s, map, slot, sharedDoors, {skipHook = false} = {}) {
    const no = message => ({ok: false, event: 'blocked', message});
    if (
      !Number.isInteger(slot) ||
      slot < 1 ||
      slot > 20 ||
      !Number.isInteger(s.state?.hp) ||
      s.state.hp <= 0 ||
      !map ||
      !inBounds(map, s.state?.x, s.state?.y) ||
      map.id !== s.state?.mapId
    )
      return no('Invalid living key context.');
    const i = s.inventory?.items?.find(i => i.slot === slot),
      o = this.objects.get(i?.objectId),
      p = s.state;
    // skipHook: the live host already ran USEOBJ and checked ClassReq (modProcess.bas Case 10).
    if (
      o?.type !== 7 ||
      i.equipped ||
      i.quantity !== 1 ||
      i.value !== 0 ||
      (!skipHook &&
        (o.levelRequired > s.inventory.level || o.classRestrictionMask || this.present.has(`USEOBJ${o.id}`)))
    )
      return no('Unsupported key or present USEOBJ hook.');
    const d = [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ][p.direction];
    if (!d) return no('Invalid facing.');
    const x = p.x + d[0],
      y = p.y + d[1],
      tile = tileAt(map, x, y),
      key = `${map.id}:${x}:${y}`,
      now = this.now();
    if (!tile || tile.att !== 3 || tile.attData[0] + tile.attData[1] * 256 !== o.id)
      return no('This key does not fit a closed door directly ahead.');
    if (sharedDoors.isOpen(map.id, key)) return {ok: true, message: 'Door already open.'};
    if (sharedDoors._capacity(map.id, x, y) >= 10) return no('All ten native door slots are occupied.');
    const until = now + 10000;
    sharedDoors._getMap(map.id).key[key] = {until};
    sharedDoors._getMap(map.id).version++;
    sharedDoors._emit({type: 'door.open', kind: 'key', key, mapId: map.id, until});
    if (o.data[0] === 0) s.inventory.items.splice(s.inventory.items.indexOf(i), 1);
    return {
      ok: true,
      event: 'unlock',
      message: `${o.name} opens the door for ten seconds.${o.data[0] === 0 ? ' Key consumed.' : ''}`,
    };
  }
}
