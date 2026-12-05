import {SharedDoors} from './doors.mjs';
import {tileAt, inBounds, edgeAt, zoneAt, areaAt} from './map.mjs';
const DIRECTIONS = Object.freeze({
  up: {number: 0, dx: 0, dy: -1, enterBit: 3, leaveBit: 1},
  down: {number: 1, dx: 0, dy: 1, enterBit: 0, leaveBit: 2},
  left: {number: 2, dx: -1, dy: 0, enterBit: 6, leaveBit: 4},
  right: {number: 3, dx: 1, dy: 0, enterBit: 5, leaveBit: 7},
});
const result = (ok, message, event) => ({ok, message, event});

export class World {
  // doors: the shared door table every player sees (the live server passes its own).
  constructor(maps, {now = Date.now, doors = null} = {}) {
    this.maps = maps;
    this.now = now;
    this.doors = doors ?? new SharedDoors({now});
  }

  tile(mapId, x, y) {
    const map = this.maps.get(mapId);
    return map ? tileAt(map, x, y) : undefined;
  }

  // DirectXClient/modOdyssey.bas IsVacant, lines 805–825.
  blocked(tile) {
    const walls = [1, 3, 13, 14, 15, 16];
    return (
      !tile ||
      walls.includes(tile.att) ||
      walls.includes(tile.att2) ||
      (tile.att === 19 && (tile.attData[2] & 1) !== 0) ||
      (tile.att === 20 && (tile.attData[3] & 1) !== 0)
    );
  }

  safePosition(mapId, x, y) {
    const map = this.maps.get(mapId);
    if (!map) throw new Error(`Unknown map ${mapId}.`);
    // Spawn policy, not VB gameplay: avoid immediate warps, damage, doors,
    // scripts/plates and directional enclosures as well as collision tiles.
    const safe = t => !this.blocked(t) && ![2, 4, 8, 9, 11, 17].includes(t.att) && ![4, 11].includes(t.att2);
    if (safe(this.tile(mapId, x, y))) return {mapId, x, y};
    // As the original's row-by-row scan of the map: the 12x12 block (an original map)
    // holding the start, from its corner. A start off the map uses the first block.
    if (!inBounds(map, x, y)) {
      x = 0;
      y = 0;
    }
    const bx = Math.floor(x / 12) * 12,
      by = Math.floor(y / 12) * 12;
    for (let yy = by; yy < by + 12; yy++)
      for (let xx = bx; xx < bx + 12; xx++) {
        if (safe(this.tile(mapId, xx, yy))) return {mapId, x: xx, y: yy};
      }
    // Otherwise the nearest safe tile, ring by ring (world maps are large; stay close).
    for (let r = 1; r < Math.max(map.width ?? 12, map.height ?? 12); r++) {
      for (let yy = y - r; yy <= y + r; yy++)
        for (let xx = x - r; xx <= x + r; xx++) {
          if (Math.max(Math.abs(xx - x), Math.abs(yy - y)) !== r) continue;
          if (safe(this.tile(mapId, xx, yy))) return {mapId, x: xx, y: yy};
        }
    }
    throw new Error(`No safe starting tile on map ${mapId}.`);
  }

  createState(mapId = 1, x = 5, y = 5) {
    return {...this.safePosition(mapId, x, y), direction: 1, hp: 100, maxHp: 100};
  }

  // Simplified PlayerDied shared by damage tiles and monster kills:
  // immediate full HP at a safe death, boot, map-1 or current-map position.
  // VB PlayerDied instead runs scripts, a death timer, equipment drops and
  // other combat/account logic. Returns false when no candidate is safe.
  respawn(state, map) {
    const zone = zoneAt(map, state.x, state.y);
    // An original-format map's own death location (world maps keep it as the zone's boot).
    // Map 1 (5, 5) was the original fallback: on the world map it is original map 1's
    // block, whose zone (id 1) carries that boot location in world coordinates.
    const home = this.maps.get(1)?.zones?.find(z => z.id === 1)?.boot ?? {map: 1, x: 5, y: 5};
    const candidates = [
      map.death?.map > 0 ? map.death : null,
      zone.boot,
      home,
      {map: state.mapId, x: state.x, y: state.y},
    ];
    for (const location of candidates) {
      if (!location || !this.maps.has(location.map)) continue;
      let spawn;
      try {
        spawn = this.safePosition(location.map, location.x, location.y);
      } catch {
        continue;
      }
      Object.assign(state, spawn, {hp: state.maxHp});
      return true;
    }
    return false;
  }

  // free: a staff member's normal move (DirectXClient/modOdyssey.bas CheckKeys, IsVacant and
  // NoDirectionalWalls skip their checks for staff): walls and directional walls don't
  // block, damage tiles don't hurt; map edges, warps and the other arrival effects still apply.
  move(state, direction, {onLethal, doors = this.doors, running = false, free = false} = {}) {
    const d = Object.hasOwn(DIRECTIONS, direction) && DIRECTIONS[direction];
    if (!d) return result(false, 'Unknown direction.', 'blocked');
    if (state.hp <= 0) return result(false, 'You cannot move while dead.', 'blocked');
    const previousDirection = state.direction;
    state.direction = d.number;
    const x = state.x + d.dx,
      y = state.y + d.dy;
    const map = this.maps.get(state.mapId);
    if (!map || !this.tile(state.mapId, state.x, state.y))
      return result(false, 'Invalid player location.', 'blocked');
    // Server/modProcess.bas opcode 13, lines 1469–1532: an exit that is not a
    // seamless join is an edge strip (docs/world-merge.md). Warping edges bypass
    // ordinary tile collision/events and keep the other axis, like the exits did.
    const edge = edgeAt(map, state.x, state.y, direction);
    if (edge?.block) return result(false, 'The way is blocked.', 'blocked');
    if (edge?.to) {
      const target = edge.to;
      if (!this.maps.has(target.map) || !this.tile(target.map, target.x, target.y))
        return result(false, 'No available map exit.', 'blocked');
      Object.assign(state, {mapId: target.map, x: target.x, y: target.y});
      return result(true, `Entered ${this.maps.get(target.map).name || `map ${target.map}`}.`, 'exit');
    }
    if (!inBounds(map, x, y) || !this.tile(state.mapId, x, y))
      return result(false, 'No available map exit.', 'blocked');
    const from = this.tile(state.mapId, state.x, state.y);
    const original = this.tile(state.mapId, x, y);
    const key = `${state.mapId}:${x}:${y}`,
      opened = doors.isOpen(state.mapId, key);
    // An opened door slot clears the primary attribute of whatever tile it holds
    // (key doors, doors, touch-plate targets and script OpenDoor walls alike).
    // A door in the second layer over nothing (map 1542 at 8,0) is an ordinary door: the native
    // branch wrote the door into the primary Att; here it is read as one, the map left as it is.
    const plainDoor = original?.att === 0 && original?.att2 === 4 ? {...original, att: 4, att2: 0} : original;
    const to = opened && plainDoor?.att > 0 ? {...plainDoor, att: 0} : plainDoor;
    // Native secondary-door branch over another attribute overwrites PRIMARY Att and allocates
    // repeated slots. Do not emulate this corrupting mixed-layer path (no map has one).
    if (to?.att2 === 4 || (original?.att === 4 && to?.att2 === 11))
      return result(false, 'Secondary door/script combinations are not supported.', 'blocked');
    // DirectXClient/modOdyssey.bas NoDirectionalWalls, lines 3276–3349.
    if (
      !free &&
      (this.blocked(to) ||
        (from.att === 17 && from.attData[0] & (1 << d.leaveBit)) ||
        (to.att === 17 && to.attData[0] & (1 << d.enterBit)))
    ) {
      return result(false, 'The way is blocked.', 'blocked');
    }
    // Client CheckKeys chooses step4 only with positive energy; native server
    // modMovement:20-29 charges one on a real tile entry, not turns/exits.
    const step = playerMovementStep(state, running);
    const spend = () => {
      if (step === 4) state.energy--;
    };
    // Server/modMovement.bas 131–137: warp destination is mapBE + x/y.
    // Do not chain landing events or relocate a legitimate warp destination.
    if (to.att === 2) {
      const [hi, lo, wx, wy] = to.attData;
      const target = hi * 256 + lo;
      if (!target || !this.tile(target, wx, wy))
        return result(false, 'Warp destination is unavailable.', 'blocked');
      spend();
      Object.assign(state, {mapId: target, x: wx, y: wy});
      return result(true, `Warped to ${this.maps.get(target).name || `map ${target}`}.`, 'warp');
    }
    // Damage tiles don't hurt staff moving freely (free movement skips step scripts too).
    if (to.att === 9 && !free && to.attData[0] >= state.hp && onLethal) {
      state.direction = previousDirection;
      const energy = state.energy;
      spend();
      const outcome = onLethal(map, {x, y, direction: d.number});
      if (!outcome.ok && step === 4) state.energy = energy;
      return outcome;
    }
    spend();
    state.x = x;
    state.y = y;
    // Damage is exactly AttData(0), once per step (modMovement.bas 196–208).
    // Respawn is explicitly simplified: immediate full HP at a safe death,
    // boot, map-1 or current-map position. VB PlayerDied instead runs scripts,
    // a death timer, equipment drops and other combat/account logic.
    if (to.att === 9 && !free) {
      const damage = to.attData[0];
      state.hp = Math.max(0, state.hp - damage);
      if (state.hp > 0) return result(true, `You take ${damage} damage.`, 'damage');
      return result(
        true,
        this.respawn(state, map)
          ? 'You died and respawned (simplified death rules).'
          : 'You died; no safe respawn is available.',
        'death',
      );
    }
    // Ordinary doors are passable on entry even closed/full; keys remain walls.
    // Native primary Att4 ->0 until strict >10000ms, no deadline refresh.
    if (to.att === 4 && doors._capacity(map.id, x, y) < 10) {
      doors.openOrdinaryDoor(map.id, x, y, this.now());
      return result(true, 'You open the door for ten seconds.', 'door');
    }
    return result(true, '', 'move');
  }
}

export function playerMovementStep(state, running = false) {
  return running === true && Number.isInteger(state.energy) && state.energy > 0 && state.energy <= 255
    ? 4
    : 2;
}
