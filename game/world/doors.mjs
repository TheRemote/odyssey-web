// Shared doors engine: map-scoped timed doors visible to all players on the same map.
// Original behavior: modServer.bas OpenDoor/ResetMap, modProcess.bas opcode13 movement.
// World merge: door keys are "map:x:y" in world coordinates; the original ten door
// slots per map are ten per area (areaOf, set by the engine; null = the whole map).
import {tileAt} from './map.mjs';
export class SharedDoors {
  constructor({now = Date.now, rng = Math.random, world = null} = {}) {
    this.maps = new Map(); // mapId -> {ordinary:{key:{until,timer}}, key:{key:{until,timer}}, version}
    this.now = now;
    this.rng = rng;
    this.listeners = [];
    this._now = now;
    this.world = world;
    this.areaOf = null;
    if (this.world)
      this.world.onEvent(e => {
        if (e.type === 'map.reset' && this.maps.has(e.mapId)) {
          this.maps.delete(e.mapId);
        }
      });
  }
  onEvent(listener) {
    this.listeners.push(listener);
  }
  _emit(event) {
    for (const l of this.listeners) l(event);
  }
  _getMap(mapId) {
    let map = this.maps.get(mapId);
    if (!map) {
      map = {ordinary: {}, key: {}, version: 0};
      this.maps.set(mapId, map);
    }
    return map;
  }
  // frmMain.frm MapTimer: a door closes once Tick - Door.T > 10000 (open at exactly 10 s).
  _cleanExpired(map) {
    const now = this.now();
    let changed = false;
    for (const [key, door] of Object.entries(map.ordinary)) {
      if (door.until < now) {
        delete map.ordinary[key];
        changed = true;
        this._emit({type: 'door.close', kind: 'ordinary', key, mapId: map.id});
      }
    }
    for (const [key, door] of Object.entries(map.key)) {
      if (door.until < now) {
        delete map.key[key];
        changed = true;
        this._emit({type: 'door.close', kind: 'key', key, mapId: map.id});
      }
    }
    if (changed) map.version++;
    return changed;
  }
  cleanExpired() {
    for (const map of this.maps.values()) this._cleanExpired(map);
  }
  _capacity(mapId, x, y) {
    const map = this._getMap(mapId);
    this._cleanExpired(map);
    const keys = [...Object.keys(map.ordinary), ...Object.keys(map.key)];
    const area = this.areaOf && Number.isInteger(x) ? this.areaOf(mapId, x, y) : null;
    if (!area) return keys.length;
    return keys.filter(k => {
      const [, kx, ky] = k.split(':').map(Number);
      return kx >= area.x1 && kx <= area.x2 && ky >= area.y1 && ky <= area.y2;
    }).length;
  }
  listOpen(mapId) {
    this.cleanExpired();
    const map = this._getMap(mapId);
    const doors = [];
    for (const [key, door] of Object.entries(map.ordinary))
      doors.push({key, until: door.until, type: 'ordinary'});
    for (const [key, door] of Object.entries(map.key)) doors.push({key, until: door.until, type: 'key'});
    return doors;
  }
  isOpen(mapId, key) {
    this.cleanExpired();
    const map = this._getMap(mapId);
    return !!map.ordinary[key] || !!map.key[key];
  }
  tryOpenOrdinary(session, map, x, y) {
    const key = `${map.id}:${x}:${y}`,
      tile = tileAt(map, x, y);
    if (!tile || tile.att !== 4) return {ok: false, message: 'No ordinary door here.'};
    const mapState = this._getMap(map.id);
    this._cleanExpired(mapState);
    if (mapState.ordinary[key]) return {ok: true, message: 'Door already open.'};
    if (this._capacity(map.id, x, y) >= 10)
      return {ok: false, message: 'All ten native door slots are occupied.'};
    const until = this.now() + 10000;
    mapState.ordinary[key] = {until};
    mapState.version++;
    this._emit({type: 'door.open', kind: 'ordinary', key, mapId: map.id, until});
    return {ok: true, message: 'You open the door for ten seconds.'};
  }
  openOrdinaryDoor(mapId, x, y, now) {
    const key = `${mapId}:${x}:${y}`;
    const mapState = this._getMap(mapId);
    this._cleanExpired(mapState);
    if (mapState.ordinary[key]) return {ok: true, key};
    if (this._capacity(mapId, x, y) >= 10)
      return {ok: false, message: 'All ten native door slots are occupied.'};
    const until = now + 10000;
    mapState.ordinary[key] = {until};
    mapState.version++;
    this._emit({type: 'door.open', kind: 'ordinary', key, mapId, until});
    return {ok: true, key, until};
  }
  tryOpenKey(session, map, x, y, keyId) {
    const key = `${map.id}:${x}:${y}`,
      tile = tileAt(map, x, y);
    if (!tile || tile.att !== 3) return {ok: false, message: 'No key door here.'};
    if (tile.attData[0] + tile.attData[1] * 256 !== keyId)
      return {ok: false, message: 'This key does not fit a closed door directly ahead.'};
    const mapState = this._getMap(map.id);
    this._cleanExpired(mapState);
    if (mapState.key[key]) return {ok: true, message: 'Door already open.'};
    if (this._capacity(map.id, x, y) >= 10)
      return {ok: false, message: 'All ten native door slots are occupied.'};
    const until = this.now() + 10000;
    mapState.key[key] = {until};
    mapState.version++;
    this._emit({type: 'door.open', kind: 'key', key, mapId: map.id, until});
    return {ok: true, message: `Key opens the door for ten seconds.`};
  }
  getVersion(mapId) {
    const map = this.maps.get(mapId);
    return map?.version ?? 0;
  }
  serialize(mapId) {
    this.cleanExpired();
    const map = this._getMap(mapId);
    return {ordinary: map.ordinary, key: map.key, version: map.version};
  }
  deserialize(mapId, data) {
    if (!data) return;
    const map = this._getMap(mapId);
    map.ordinary = data.ordinary ?? {};
    map.key = data.key ?? {};
    map.version = data.version ?? 0;
  }
  serializeAll() {
    const out = {};
    for (const mapId of this.maps.keys()) out[mapId] = this.serialize(mapId);
    return out;
  }
}
