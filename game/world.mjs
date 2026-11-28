import {SharedDoors} from './shared-doors.mjs';
const DIRECTIONS = Object.freeze({
  up: { number: 0, dx: 0, dy: -1, enterBit: 3, leaveBit: 1 },
  down: { number: 1, dx: 0, dy: 1, enterBit: 0, leaveBit: 2 },
  left: { number: 2, dx: -1, dy: 0, enterBit: 6, leaveBit: 4 },
  right: { number: 3, dx: 1, dy: 0, enterBit: 5, leaveBit: 7 },
});
const result = (ok, message, event) => ({ ok, message, event });

export class World {
  // doors: the shared door table every player sees (the live server passes its own).
  constructor(maps, {now=Date.now,doors=null}={}) { this.maps = maps; this.now=now; this.doors=doors??new SharedDoors({now}); }

  tile(mapId, x, y) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x > 11 || y < 0 || y > 11) return undefined;
    return this.maps.get(mapId)?.tiles.find(t => t.x === x && t.y === y);
  }

  // DirectXClient/modOdyssey.bas IsVacant, lines 805–825.
  blocked(tile) {
    const walls = [1, 3, 13, 14, 15, 16];
    return !tile || walls.includes(tile.att) || walls.includes(tile.att2)
      || (tile.att === 19 && (tile.attData[2] & 1) !== 0)
      || (tile.att === 20 && (tile.attData[3] & 1) !== 0);
  }

  safePosition(mapId, x, y) {
    const map = this.maps.get(mapId);
    if (!map) throw new Error(`Unknown map ${mapId}.`);
    // Spawn policy, not VB gameplay: avoid immediate warps, damage, doors,
    // scripts/plates and directional enclosures as well as collision tiles.
    const safe = t => !this.blocked(t) && ![2, 4, 8, 9, 11, 17].includes(t.att) && ![4, 11].includes(t.att2);
    if (safe(this.tile(mapId, x, y))) return { mapId, x, y };
    for (let yy = 0; yy < 12; yy++) for (let xx = 0; xx < 12; xx++) {
      if (safe(this.tile(mapId, xx, yy))) return { mapId, x: xx, y: yy };
    }
    throw new Error(`No safe starting tile on map ${mapId}.`);
  }

  createState(mapId = 1, x = 5, y = 5) {
    return { ...this.safePosition(mapId, x, y), direction: 1, hp: 100, maxHp: 100 };
  }

  // Simplified PlayerDied shared by damage tiles and monster kills:
  // immediate full HP at a safe death, boot, map-1 or current-map position.
  // VB PlayerDied instead runs scripts, a death timer, equipment drops and
  // other combat/account logic. Returns false when no candidate is safe.
  respawn(state, map) {
    const candidates = [map.death, map.boot, { map: 1, x: 5, y: 5 }, { map: state.mapId, x: 5, y: 5 }];
    for (const location of candidates) {
      if (!location || !this.maps.has(location.map)) continue;
      let spawn;
      try { spawn = this.safePosition(location.map, location.x, location.y); }
      catch { continue; }
      Object.assign(state, spawn, { hp: state.maxHp });
      return true;
    }
    return false;
  }

  move(state, direction, {onLethal,doors=this.doors,running=false}={}) {
    const d = Object.hasOwn(DIRECTIONS, direction) && DIRECTIONS[direction];
    if (!d) return result(false, 'Unknown direction.', 'blocked');
    if (state.hp <= 0) return result(false, 'You cannot move while dead.', 'blocked');
    const previousDirection=state.direction;
    state.direction = d.number;
    const x = state.x + d.dx, y = state.y + d.dy;
    const map = this.maps.get(state.mapId);
    if (!map || !this.tile(state.mapId, state.x, state.y)) return result(false, 'Invalid player location.', 'blocked');
    // Server/modProcess.bas opcode 13, lines 1469–1532: exits bypass
    // ordinary tile collision/events, preserve the other axis and wrap to 0/11.
    if (x < 0 || x > 11 || y < 0 || y > 11) {
      const target = map.exits[direction];
      if (!target || !this.maps.has(target)) return result(false, 'No available map exit.', 'blocked');
      Object.assign(state, { mapId: target, x: (x + 12) % 12, y: (y + 12) % 12 });
      return result(true, `Entered ${this.maps.get(target).name || `map ${target}`}.`, 'exit');
    }
    const from = this.tile(state.mapId, state.x, state.y);
    const original = this.tile(state.mapId, x, y);
    const key=`${state.mapId}:${x}:${y}`,opened=doors.isOpen(state.mapId,key);
    // An opened door slot clears the primary attribute of whatever tile it holds
    // (key doors, doors, touch-plate targets and script OpenDoor walls alike).
    const to = opened && original?.att>0 ? {...original,att:0} : original;
    // Native secondary-door branch overwrites PRIMARY Att, leaves Att2=4 and
    // allocates repeated slots. Do not emulate this corrupting mixed-layer path.
    if(to?.att2===4 || (original?.att===4 && to?.att2===11))return result(false,'Secondary door/script combinations are not supported.','blocked');
    // DirectXClient/modOdyssey.bas NoDirectionalWalls, lines 3276–3349.
    if (this.blocked(to)
      || (from.att === 17 && (from.attData[0] & (1 << d.leaveBit)))
      || (to.att === 17 && (to.attData[0] & (1 << d.enterBit)))) {
      return result(false, 'The way is blocked.', 'blocked');
    }
    // Client CheckKeys chooses step4 only with positive energy; native server
    // modMovement:20-29 charges one on a real tile entry, not turns/exits.
    const step=playerMovementStep(state,running);
    const spend=()=>{if(step===4)state.energy--;};
    // Server/modMovement.bas 131–137: warp destination is mapBE + x/y.
    // Do not chain landing events or relocate a legitimate warp destination.
    if (to.att === 2) {
      const [hi, lo, wx, wy] = to.attData;
      const target = hi * 256 + lo;
      if (!target || !this.tile(target, wx, wy)) return result(false, 'Warp destination is unavailable.', 'blocked');
      spend();
      Object.assign(state, { mapId: target, x: wx, y: wy });
      return result(true, `Warped to ${this.maps.get(target).name || `map ${target}`}.`, 'warp');
    }
    if(to.att===9 && to.attData[0]>=state.hp && onLethal) {
      state.direction=previousDirection;
      const energy=state.energy;spend();
      const outcome=onLethal(map,{x,y,direction:d.number});
      if(!outcome.ok&&step===4)state.energy=energy;
      return outcome;
    }
    spend();
    state.x = x;
    state.y = y;
    // Damage is exactly AttData(0), once per step (modMovement.bas 196–208).
    // Respawn is explicitly simplified: immediate full HP at a safe death,
    // boot, map-1 or current-map position. VB PlayerDied instead runs scripts,
    // a death timer, equipment drops and other combat/account logic.
    if (to.att === 9) {
      const damage = to.attData[0];
      state.hp = Math.max(0, state.hp - damage);
      if (state.hp > 0) return result(true, `You take ${damage} damage.`, 'damage');
      return result(true, this.respawn(state, map) ? 'You died and respawned (simplified death rules).' : 'You died; no safe respawn is available.', 'death');
    }
    // Ordinary doors are passable on entry even closed/full; keys remain walls.
    // Native primary Att4 ->0 until strict >10000ms, no deadline refresh.
    if (to.att === 4 && doors._capacity(map.id)<10) {
      doors.openOrdinaryDoor(map.id,x,y,this.now());
      return result(true, 'You open the door for ten seconds.', 'door');
    }
    return result(true, '', 'move');
  }
}

export function playerMovementStep(state,running=false){
  return running===true&&Number.isInteger(state.energy)&&state.energy>0&&state.energy<=255?4:2;
}
