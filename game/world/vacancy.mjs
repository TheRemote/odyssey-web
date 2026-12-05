// Shared world state: map vacancy and reset (World.Flag lives on SourceCombat.scriptFlags).
// Original behavior: modServer.bas ResetMap/Partmap, MapTimer, frmMain.frm MapTimer.
export class SharedWorld {
  constructor({now = Date.now, rng = Math.random, resetTime = 300000, maxVacant = 60000} = {}) {
    this.maps = new Map(); // mapId -> {vacantSince:0, resetTimer:null, playerCount:0, version:0}
    this.now = now;
    this.rng = rng;
    this.resetTime = resetTime;
    this.maxVacant = maxVacant;
    this.listeners = [];
    this._now = now;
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
      map = {vacantSince: 0, playerCount: 0, version: 0};
      this.maps.set(mapId, map);
    }
    return map;
  }
  enter(session, mapId) {
    const map = this._getMap(mapId);
    map.playerCount++;
    if (map.playerCount === 1) {
      if (map.resetTimer) {
        clearTimeout(map.resetTimer);
        map.resetTimer = null;
      }
      map.vacantSince = 0;
    }
    map.version++;
    return {playerCount: map.playerCount, vacant: false};
  }
  leave(session, mapId) {
    const map = this.maps.get(mapId);
    if (!map) return;
    map.playerCount = Math.max(0, map.playerCount - 1);
    if (map.playerCount === 0) {
      map.vacantSince = this.now();
      // No setTimeout; reset is driven by advance() calls.
    }
    map.version++;
    return {playerCount: map.playerCount, vacant: true, resetIn: this.maxVacant};
  }
  _resetMap(mapId) {
    const map = this.maps.get(mapId);
    if (!map || map.playerCount > 0) return;
    map.version++;
    map.vacantSince = 0;
    map.resetTimer = null;
    this._emit({type: 'map.reset', mapId, resetAt: this.now()});
    // Ground items and doors will be cleared by their engines on version bump
  }
  advance(now) {
    this._now = now;
    for (const [mapId, map] of this.maps.entries()) {
      if (map.playerCount === 0 && map.vacantSince > 0 && now - map.vacantSince >= this.maxVacant) {
        this._resetMap(mapId);
      }
    }
  }
  getVacant(mapId) {
    const map = this.maps.get(mapId);
    return map
      ? {
          vacantSince: map.vacantSince,
          playerCount: map.playerCount,
          resetIn: map.resetTimer ? this.maxVacant - (this.now() - map.vacantSince) : 0,
        }
      : {vacantSince: 0, playerCount: 0, resetIn: 0};
  }
  getVersion(mapId) {
    const map = this.maps.get(mapId);
    return map?.version ?? 0;
  }
  serialize() {
    const mapData = {};
    for (const [mapId, map] of this.maps) {
      if (map.playerCount > 0 || map.vacantSince > 0) {
        mapData[mapId] = {vacantSince: map.vacantSince, playerCount: map.playerCount, version: map.version};
      }
    }
    return {maps: mapData};
  }
  deserialize(data) {
    if (!data) return;
    for (const [mapId, map] of Object.entries(data.maps ?? {})) {
      const m = this._getMap(Number(mapId));
      m.vacantSince = map.vacantSince ?? 0;
      m.playerCount = map.playerCount;
      m.version = map.version;
      if (m.playerCount === 0 && m.vacantSince > 0) {
        // No timer; reset driven by advance() calls.
      }
    }
  }
  destroy() {
    this.maps.clear();
  }
  getState(mapId) {
    const map = this.maps.get(mapId);
    return map
      ? {
          vacantSince: map.vacantSince,
          playerCount: map.playerCount,
          version: map.version,
          resetTimer: !!map.resetTimer,
        }
      : {vacantSince: 0, playerCount: 0, version: 0, resetTimer: false};
  }
}
