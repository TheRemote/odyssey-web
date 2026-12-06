// Quests (a web-port addition; the original had none). A quest is edited in the inspector:
//   {id, name, description, minLevel, pk}
// where minLevel is the recommended minimum level and pk says whether the quest area is a
// player-killing area. Its entrance is marked by map tiles with the Quest attribute (23, in
// either attribute slot) whose AttData 0-1 hold the quest number. A script marks a quest
// complete for a player with CompleteQuest(Player, Quest); the tile or zone whose script does
// is where the waypoint (and the written guide, /quests) leads, through the whole quest.
//
// A player's progress, stored on the character: {completed: [ids], waypoint: id | 0}.
import {tileAt, inBounds, edgeAt, zoneAt} from '../world/map.mjs';

export const QUEST_ATT = 23,
  MAX_QUEST = 65535,
  MAX_QUESTS = 4096;
const printable = (v, max, lines = false) =>
  typeof v === 'string' &&
  v.length <= max &&
  [...v].every(c => (c >= ' ' && c <= '~') || (c >= '\xa0' && c <= '\xff') || (lines && c === '\n'));

export function blankQuest(id) {
  return {id, name: `New quest ${id}`, description: '', minLevel: 1, pk: false};
}

// Throws with a message an editor can show.
export function validateQuest(record, id) {
  const fail = m => {
    throw new Error(m);
  };
  if (!record || typeof record !== 'object' || Array.isArray(record)) fail('Quest data required.');
  const keys = Object.keys(record).sort().join(',');
  if (keys !== 'description,id,minLevel,name,pk')
    fail('Quest fields must be: id, name, description, minLevel, pk.');
  if (record.id !== id || !Number.isInteger(id) || id < 1 || id > MAX_QUEST) fail('Quest id mismatch.');
  if (!printable(record.name, 60) || !record.name.trim()) fail('Name: 1–60 printable characters.');
  const description = String(record.description ?? '').replace(/\r\n?/g, '\n');
  if (!printable(description, 2000, true)) fail('Description: up to 2000 printable characters.');
  if (!Number.isInteger(record.minLevel) || record.minLevel < 1 || record.minLevel > 255)
    fail('Minimum recommended level: 1–255.');
  if (typeof record.pk !== 'boolean') fail('PK area must be yes or no.');
  return {id, name: record.name.trim(), description, minLevel: record.minLevel, pk: record.pk};
}

export function validProgress(q) {
  if (q === undefined) return true;
  if (!q || typeof q !== 'object' || Array.isArray(q)) return false;
  const keys = Object.keys(q);
  if (keys.some(k => !['completed', 'waypoint'].includes(k))) return false;
  if (
    !Array.isArray(q.completed) ||
    q.completed.length > MAX_QUESTS ||
    !q.completed.every(n => Number.isInteger(n) && n >= 1 && n <= MAX_QUEST) ||
    new Set(q.completed).size !== q.completed.length
  )
    return false;
  return Number.isInteger(q.waypoint) && q.waypoint >= 0 && q.waypoint <= MAX_QUEST;
}
export const progressOf = session => session.quests ?? (session.quests = {completed: [], waypoint: 0});

const DIRS = [
  ['up', 0, -1, 3, 1],
  ['down', 0, 1, 0, 2],
  ['left', -1, 0, 6, 4],
  ['right', 1, 0, 5, 7],
]; // name, dx, dy, enterBit, leaveBit
const WALLS = new Set([1, 13, 14, 15, 16]); // doors (4) open; key doors (3) need their key
const KEY_DOOR = 3,
  WARP = 2,
  OBJECT = 7,
  SCRIPT = 11,
  CLICK = 12;

// What the scripts say, read without running them: literal PlayerWarp destinations,
// CompleteQuest numbers, GiveObj objects and simple requirements (a level check, HasObj).
const literals = (source, re) => [...String(source ?? '').matchAll(re)];
export const scriptWarps = source =>
  literals(source, /PlayerWarp\s*\(\s*\w+\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/gi).map(m => ({
    mapId: +m[1],
    x: +m[2],
    y: +m[3],
  }));
export const scriptCompletes = source =>
  literals(source, /CompleteQuest\s*\(\s*\w+\s*,\s*(\d+)\s*\)/gi).map(m => +m[1]);
// A script that checks the player's guild (only for guild members, or one guild).
// The towns' gates and walls (Crendale's, and others): "If GetPlayerGuild(Player) > 0 Then
// If GetPlayerHP(Player) <> GetPlayerMaxHP(Player) Then PlayerWarp(<the next tile out>)". A guild
// member must be at full health to pass; nobody else is stopped. Such a script is plain floor
// for a guide (treated as guild-only, it shut both of Crendale's gates and sent every way out of
// town through Lord Bob's basement, the sewers and the Keep).
const HEALTH_RULE =
  /If\s+GetPlayerHP\s*\(\s*\w+\s*\)\s*<>\s*GetPlayerMaxHP\s*\(\s*\w+\s*\)\s*Then\s+PlayerWarp\s*\([^()]*\)\s*(?:PlayerMessage\s*\((?:[^()]|\([^()]*\))*\)\s*)?(?:End\s+If)?/gi;
export const healthRuleOnly = source => {
  const s = String(source ?? '');
  if (!/GetPlayerGuild\s*\(/i.test(s) || !HEALTH_RULE.test(s)) return false;
  HEALTH_RULE.lastIndex = 0;
  const rest = s
    .replace(HEALTH_RULE, ' ')
    .replace(/'[^\n]*/g, ' ')
    .replace(/(?:Sub|Function)\s+Main\s*\([^)]*\)(?:\s*As\s+Long)?/i, ' ')
    .replace(/End\s+(?:Sub|Function)/i, ' ')
    .replace(/If\s+GetPlayerGuild\s*\(\s*\w+\s*\)\s*(?:>|<>)\s*0\s*Then/gi, ' ')
    .replace(/End\s+If/gi, ' ');
  return rest.trim() === '';
};
const guildOnly = source => /GetPlayerGuild\s*\(/i.test(String(source ?? '')) && !healthRuleOnly(source);
const scriptOpens = source =>
  literals(source, /OpenDoor\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/gi).map(m => ({
    mapId: +m[1],
    x: +m[2],
    y: +m[3],
  }));
// A wall that a trigger opens (a script's OpenDoor, a touch plate) is handled like a key door:
// the "key" is having passed the trigger.
export const OPENER = 1e9,
  openerId = (m, x, y) => OPENER + (m * 1200 + y) * 1200 + x;
const TOUCH_PLATE = 8;
const scriptGives = source => literals(source, /GiveObj\s*\(\s*\w+\s*,\s*(\d+)\s*,/gi).map(m => +m[1]);
export function scriptRequires(source) {
  const level = literals(source, /GetPlayerLevel\s*\(\s*\w+\s*\)\s*(>=|>)\s*(\d+)/gi).map(
    m => +m[2] + (m[1] === '>' ? 1 : 0),
  );
  return {
    level: level.length ? Math.max(...level) : 0,
    objects: [...new Set(literals(source, /HasObj\s*\(\s*\w+\s*,\s*(\d+)\s*\)/gi).map(m => +m[1]))],
  };
}
const always = source => !/\bIf\b/i.test(String(source ?? '')); // no condition: the warp always happens

// Routes to quests across the world, for the waypoint and the written guides. A quest's way
// ends where it is completed: a tile whose step script calls CompleteQuest for it, or a zone
// whose JOINZONE script does (a quest without either ends at its Quest tiles, the entrance
// marker). The way follows what players do: walking (walls and directional walls block),
// map edges, warp tiles, script tiles and click tiles that warp the player, monsters whose
// death warps them (MONSTERDIE), and key doors, for which it first goes to get the key: an
// object on the floor, a script that gives it, a monster that drops it or an NPC that trades it.
// The searches run in slices (the server awaits between them): a slice ends after about 8 ms of
// work, so other players' moves are handled between them (a count of steps made slices of
// 150 ms and more on the large world maps).
let sliceStart = 0;
const sliceOver = () => {
  const now = performance.now();
  if (now - sliceStart < 8) return false;
  sliceStart = now;
  return true;
};
// Gold Coins: a trade that costs gold needs no fetching (the player brings money).
const MONEY_OBJECT = 6;
export class QuestRoutes {
  constructor(maps, {scripts = null, monsters = () => null, npcs = () => [], objects = () => null} = {}) {
    Object.assign(this, {maps, scripts, lookup: {monsters, npcs, objects}});
    this.targets = new Map();
    this.goals = new Map();
    this.info = new Map();
    this.doorKeys = new Map();
    this.openable = new Map();
    for (const [id] of maps) this.index(id);
  }
  // Scripts arrive after the maps (the runtime loads later); a script edit re-reads them all.
  setScripts(scripts) {
    this.scripts = scripts;
    this.reindex();
  }
  reindex() {
    for (const [id] of this.maps) this.index(id);
  }
  // A script edit: only the maps that read that script (a tile or click script names its map, a
  // zone's join script its zone, a monster's death script the maps it spawns on); other scripts
  // (commands, spells, NPC talk...) are not read by the index.
  scriptChanged(name) {
    const n = String(name).toUpperCase();
    let m;
    if ((m = /^MAP(?:CLICK)?(\d+)_\d+_\d+$/.exec(n))) {
      this.index(Number(m[1]));
      return;
    }
    if ((m = /^JOINZONE(\d+)$/.exec(n))) {
      const z = Number(m[1]);
      for (const [id, map] of this.maps) if (map?.zones?.some(zone => zone.id === z)) this.index(id);
      return;
    }
    if ((m = /^MONSTERDIE(\d+)$/.exec(n))) {
      const k = Number(m[1]);
      for (const [id, map] of this.maps)
        if (map?.spawns?.some(sp => sp.monsters?.some(e => e?.monster === k))) this.index(id);
      return;
    }
  }
  source(name) {
    const row = this.scripts?.()?.get(name);
    return row?.source ?? null;
  }
  // (Re)index one map: its Quest tiles, quest ends, key doors and the script/monster/NPC ways.
  // A key door opens only to an object of type Key used on it (modProcess.bas: the Key case
  // of using an object); one keyed to anything else (a weapon) never opens that way.
  isKey(id) {
    const o = this.lookup.objects?.(id);
    return !o || o.type == null || o.type === 7;
  }
  // A tile a guild-only script turns people back from (see index).
  shutAt(mapId, x, y) {
    const info = this.info.get(mapId),
      map = this.maps.get(mapId);
    return !!(info && map && info.shut.has(y * map.width + x));
  }
  index(mapId) {
    for (const store of [this.targets, this.goals])
      for (const [q, list] of store) {
        const kept = list.filter(t => t.mapId !== mapId);
        if (kept.length) store.set(q, kept);
        else store.delete(q);
      }
    for (const [k, list] of this.doorKeys) {
      const kept = list.filter(t => t.mapId !== mapId);
      if (kept.length) this.doorKeys.set(k, kept);
      else this.doorKeys.delete(k);
    }
    for (const [k, t] of this.openable) if (t.by === mapId) this.openable.delete(k);
    this.info.delete(mapId);
    const map = this.maps.stored?.(mapId) === false ? null : this.maps.get(mapId);
    if (!map?.tiles) return;
    const info = {steps: new Map(), clicks: new Map(), keys: new Map(), kills: [], loot: [], shut: new Set()};
    this.info.set(mapId, info);
    const idx = (x, y) => y * map.width + x,
      add = (m, k, v) => {
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(v);
      };
    for (const t of map.tiles) {
      if (!t) continue;
      // The Quest attribute in either slot: as attribute 2 it shares a tile with one that uses
      // no AttData (No monster before a door, so monsters still keep away).
      if (t.att === QUEST_ATT || t.att2 === QUEST_ATT) {
        const q = t.attData[0] + t.attData[1] * 256;
        if (q >= 1) add(this.targets, q, {mapId, x: t.x, y: t.y});
      }
      if (t.att === KEY_DOOR && this.isKey(t.attData[0] + t.attData[1] * 256))
        add(this.doorKeys, t.attData[0] + t.attData[1] * 256, {mapId, x: t.x, y: t.y});
      if (t.att === OBJECT)
        add(info.keys, idx(t.x, t.y), {key: t.attData[0] + t.attData[1] * 256, kind: 'object'});
      const opens = (at, target, kind, click = null) => {
        const id = openerId(target.mapId, target.x, target.y);
        this.openable.set(id, {...target, by: mapId});
        add(info.keys, at, {key: id, kind, target: [target.mapId, target.x, target.y], click});
      };
      // A guild hall's plate (AttData(2): the hall) opens only for that guild's members
      // (movement, server.mjs): it is no way through for anyone else, so routes don't use it.
      if (t.att === TOUCH_PLATE && !(t.attData[2] > 0) && inBounds(map, t.attData[0], t.attData[1]))
        opens(idx(t.x, t.y), {mapId, x: t.attData[0], y: t.attData[1]}, 'plate');
      if (!this.scripts) continue;
      if (t.att === SCRIPT || t.att2 === SCRIPT) {
        const name = `MAP${mapId}_${t.x}_${t.y}`,
          src = this.source(name);
        if (src === null) continue;
        for (const q of scriptCompletes(src)) add(this.goals, q, {mapId, x: t.x, y: t.y, kind: 'tile'});
        // A script that asks for the player's guild (a guild fort's gates and levers, a guild
        // room) lets guild members by and turns everyone else back: no way through.
        if (healthRuleOnly(src)) continue;
        if (guildOnly(src)) {
          info.shut.add(idx(t.x, t.y));
          continue;
        }
        const to = scriptWarps(src).filter(d => d.mapId !== mapId || d.x !== t.x || d.y !== t.y);
        if (to.length)
          info.steps.set(idx(t.x, t.y), {to, always: always(src), requires: scriptRequires(src), name});
        for (const key of scriptGives(src)) add(info.keys, idx(t.x, t.y), {key, kind: 'script'});
        for (const target of scriptOpens(src)) opens(idx(t.x, t.y), target, 'lever');
      }
      if (t.att === CLICK || t.att2 === CLICK) {
        const name = `MAPCLICK${mapId}_${t.x}_${t.y}`,
          src = this.source(name),
          to = src === null || guildOnly(src) ? [] : scriptWarps(src);
        if (src !== null && guildOnly(src)) continue;
        for (const target of src === null ? [] : scriptOpens(src))
          for (const [dx, dy] of [
            [0, -1],
            [0, 1],
            [-1, 0],
            [1, 0],
          ])
            if (inBounds(map, t.x + dx, t.y + dy))
              opens(idx(t.x + dx, t.y + dy), target, 'click', [t.x, t.y]);
        if (to.length)
          for (const [dx, dy] of [
            [0, -1],
            [0, 1],
            [-1, 0],
            [1, 0],
            [0, 0],
          ])
            if (inBounds(map, t.x + dx, t.y + dy))
              add(info.clicks, idx(t.x + dx, t.y + dy), {
                x: t.x,
                y: t.y,
                to,
                requires: scriptRequires(src),
                name,
              });
      }
    }
    if (!this.scripts) return;
    for (const z of map.zones ?? []) {
      const src = this.source(`JOINZONE${z.id}`);
      if (src === null) continue;
      for (const q of scriptCompletes(src))
        for (let y = z.y1; y <= z.y2; y++)
          for (let x = z.x1; x <= z.x2; x++)
            if (inBounds(map, x, y)) add(this.goals, q, {mapId, x, y, kind: 'zone', zone: z.name});
    }
    for (const sp of map.spawns ?? [])
      for (const {monster} of sp.monsters ?? []) {
        if (!monster) continue;
        const rect = {x1: sp.x1, y1: sp.y1, x2: sp.x2, y2: sp.y2, monster},
          to = scriptWarps(this.source(`MONSTERDIE${monster}`));
        if (to.length) info.kills.push({...rect, to});
        for (const l of this.lookup.monsters(monster)?.loot ?? [])
          if (l.objectId) info.loot.push({...rect, key: l.objectId});
      }
    for (const n of map.npcs ?? []) {
      const offers = this.lookup.npcs().find(c => c.id === n.npc)?.offers ?? [],
        r = Math.max(1, n.radius ?? 1);
      for (const o of offers)
        if (o.giveObjectId)
          for (let y = n.y - r; y <= n.y + r; y++)
            for (let x = n.x - r; x <= n.x + r; x++)
              if (inBounds(map, x, y))
                add(info.keys, idx(x, y), {
                  key: o.giveObjectId,
                  kind: 'npc',
                  npc: n.npc,
                  // What the NPC takes for it (not gold, which the way can't fetch).
                  cost: o.takeObjectId > 0 && o.takeObjectId !== MONEY_OBJECT ? o.takeObjectId : 0,
                });
    }
  }
  located(questId) {
    return this.targets.has(questId) || this.goals.has(questId);
  }
  // A plate or lever may open a key door on the way, except in a guild hall (a guild's own
  // rooms are not a way through for others).
  triggerOpens(m, x, y) {
    if (!this.openable.has(openerId(m, x, y))) return false;
    const map = this.maps.get(m);
    if (/guild\s*hall/i.test(map?.name ?? '')) return false;
    try {
      return !/guild\s*hall/i.test(zoneAt(map, x, y)?.name ?? '');
    } catch {
      return true;
    }
  }
  passable(tile) {
    return (
      !!tile &&
      !WALLS.has(tile.att) &&
      !WALLS.has(tile.att2) &&
      !(tile.att === 19 && tile.attData[2] & 1) &&
      !(tile.att === 20 && tile.attData[3] & 1)
    );
  }
  // The way from `from` ({mapId,x,y}) to the quest's end: [[mapId,x,y], ...] starting with the
  // next step (empty when already there), or null.
  route(from, questId, options = {}) {
    return this.detail(from, questId, options)?.path ?? null;
  }
  ends(questId) {
    return this.goals.get(questId) ?? this.targets.get(questId) ?? null;
  }
  // The way and its notes: what happens where (a warp, a script tile, a key to pick up, a door to
  // unlock...). keys: object numbers the player carries. First the way with every key door open;
  // then, for the doors that way passes, the way that fetches their keys first (again if that
  // way meets other doors), so only keys that matter are looked for. A door whose key can't be
  // found on the way is passed anyway, with a note that the key is needed.
  detail(from, questId, options = {}) {
    const was = this.allow;
    this.allow = options.allowMaps ?? null;
    try {
      const run = this.plan(from, questId, options);
      let r = run.next();
      while (!r.done) r = run.next();
      return r.value;
    } finally {
      this.allow = was;
    }
  }
  // The same, giving the event loop back between slices of the search (for the guides).
  async detailAsync(from, questId, options = {}) {
    const run = this.plan(from, questId, options);
    let r = run.next();
    while (!r.done) {
      await new Promise(f => setImmediate(f));
      r = run.next();
    }
    return r.value;
  }
  // Which maps can be reached from `from` (the centre of Crendale), and every way into each map.
  // The world is flooded twice with the waypoint's rules: first on foot (warps, edges, script and
  // click warps without a requirement, monsters whose death warps), then also through key doors,
  // walls a lever or touch plate opens and script requirements (HasObj, a level). A generator so
  // the server can give the event loop back between slices.
  // Gives {level: Map(mapId -> 1 on foot | 2 past something locked), first: Map(mapId -> the way
  // that first reached it), links: Map(mapId -> ways in, each {kind, from:[m,x,y], to:[m,x,y],
  // level of the tile it starts from (0: not reachable)})}.
  *reach(from) {
    const W = 1200,
      P = (m, x, y) => (m * W + y) * W + x,
      level = new Map(),
      first = new Map(),
      seen = new Map(),
      landed = new Set();
    const grid = (m, map) => {
      let g = seen.get(m);
      if (!g) {
        g = new Uint8Array(map.width * map.height);
        seen.set(m, g);
      }
      return g;
    };
    let work = 0;
    for (const pass of [1, 2]) {
      const locked = pass === 2,
        queue = [];
      const offer = (m, x, y, via) => {
        const map = this.maps.get(m);
        if (!map?.tiles || !this.info.has(m) || !inBounds(map, x, y)) return;
        const g = grid(m, map),
          i = y * map.width + x;
        if (g[i]) return;
        g[i] = pass;
        if (via && via.landed) landed.add(P(m, x, y));
        if (!level.has(m)) {
          level.set(m, pass);
          if (via) first.set(m, {kind: via.kind, from: via.from, to: [m, x, y]});
        }
        queue.push(P(m, x, y));
      };
      // The second pass starts again from everything the first reached.
      if (locked) {
        for (const [m, g] of seen) {
          const map = this.maps.get(m);
          for (let i = 0; i < g.length; i++)
            if (g[i] === 1) queue.push(P(m, i % map.width, Math.floor(i / map.width)));
        }
      } else offer(from.mapId, from.x, from.y, null);
      const ok = req => locked || !(req?.objects?.length || req?.level);
      for (let q = 0; q < queue.length; q++) {
        if ((++work & 1023) === 0 && sliceOver()) yield;
        const pk = queue[q],
          m = Math.floor(pk / (W * W)),
          y = Math.floor((pk % (W * W)) / W),
          x = pk % W;
        const map = this.maps.get(m),
          info = this.info.get(m),
          here = tileAt(map, x, y);
        if (!here) continue;
        // Past locked ways, a warp tile a plate or lever opens counts as opened (plain floor).
        const i = y * map.width + x,
          start = m === from.mapId && x === from.x && y === from.y,
          arrivedHere =
            start || landed.has(pk) || (locked && here.att === WARP && this.openable.has(openerId(m, x, y)));
        const go = (tm, tx, ty, kind, land = true) =>
          offer(tm, tx, ty, {kind, from: [m, x, y], landed: land});
        // Landing on a warp or script tile doesn't set it off, but stepping off and back on does.
        if (here.att === WARP) {
          const [hi, lo, wx, wy] = here.attData;
          go(hi * 256 + lo, wx, wy, 'warp');
          if (!arrivedHere) continue;
        }
        const step = info?.steps.get(i);
        if (step) {
          if (ok(step.requires)) for (const d of step.to) go(d.mapId, d.x, d.y, 'script');
          if (step.always && !arrivedHere) continue;
        }
        for (const k of info?.kills ?? [])
          if (x >= k.x1 && x <= k.x2 && y >= k.y1 && y <= k.y2)
            for (const d of k.to) go(d.mapId, d.x, d.y, 'kill');
        for (const k of info?.clicks.get(i) ?? [])
          if (ok(k.requires)) for (const d of k.to) go(d.mapId, d.x, d.y, 'click');
        for (const [dir, dx, dy, enterBit, leaveBit] of DIRS) {
          if (here.att === 17 && here.attData[0] & (1 << leaveBit)) continue;
          const edge = edgeAt(map, x, y, dir);
          if (edge?.block) continue;
          let tm = m,
            tx = x + dx,
            ty = y + dy,
            to;
          if (edge?.to) {
            tm = edge.to.map;
            tx = edge.to.x;
            ty = edge.to.y;
            const tmap = this.maps.get(tm);
            to = tmap && tileAt(tmap, tx, ty);
          } else {
            if (!inBounds(map, tx, ty)) continue;
            to = tileAt(map, tx, ty);
          }
          if (!to || (to.att === 17 && to.attData[0] & (1 << enterBit)) || this.shutAt(tm, tx, ty)) continue;
          // A key door opens with its key, or with a touch plate or lever that opens it (Garden
          // Quest, map 806: a door no key exists for, opened by a plate in the next room).
          if (to.att === KEY_DOOR) {
            if (
              !locked ||
              !(this.isKey(to.attData[0] + to.attData[1] * 256) || this.triggerOpens(tm, tx, ty))
            )
              continue;
          } else if (
            !this.passable(to) &&
            !(locked && this.openable.has(openerId(tm, tx, ty)) && this.passable({...to, att: 0}))
          )
            continue;
          offer(tm, tx, ty, {kind: tm !== m ? 'edge' : 'walk', from: [m, x, y], landed: false});
        }
      }
    }
    // Every way into each map, from anywhere, with how far its starting tile can be reached.
    const links = new Map(),
      add = (to, link) => {
        if (to === link.from[0]) return;
        (links.get(to) ?? links.set(to, []).get(to)).push(link);
      };
    const at = (m, x, y) => {
      const map = this.maps.get(m),
        g = seen.get(m);
      return g && map && inBounds(map, x, y) ? g[y * map.width + x] : 0;
    };
    for (const [m, map] of this.maps) {
      const info = this.info.get(m);
      if (!info || !map?.tiles) continue;
      if (++work % 50 === 0) yield;
      for (const t of map.tiles) {
        if (!t) continue;
        if (t.att === WARP) {
          const [hi, lo, wx, wy] = t.attData;
          add(hi * 256 + lo, {
            kind: 'warp',
            from: [m, t.x, t.y],
            to: [hi * 256 + lo, wx, wy],
            level: at(m, t.x, t.y),
          });
        }
      }
      for (const [i, step] of info.steps)
        for (const d of step.to)
          add(d.mapId, {
            kind: 'script',
            from: [m, i % map.width, Math.floor(i / map.width)],
            to: [d.mapId, d.x, d.y],
            level: at(m, i % map.width, Math.floor(i / map.width)),
            name: step.name,
            requires: step.requires,
          });
      const clicked = new Set();
      for (const [i, list] of info.clicks)
        for (const k of list) {
          if (clicked.has(k.name)) continue;
          // A click tile works from beside it: its level is the best of the tiles around it.
          let lv = 0;
          for (const [dx, dy] of [
            [0, -1],
            [0, 1],
            [-1, 0],
            [1, 0],
            [0, 0],
          ])
            lv = Math.max(lv, at(m, k.x + dx, k.y + dy));
          if (lv || i === k.y * map.width + k.x) {
            clicked.add(k.name);
            for (const d of k.to)
              add(d.mapId, {
                kind: 'click',
                from: [m, k.x, k.y],
                to: [d.mapId, d.x, d.y],
                level: lv,
                name: k.name,
                requires: k.requires,
              });
          }
        }
      for (const k of info.kills) {
        let lv = 0;
        for (let y = k.y1; y <= k.y2 && lv < 2; y++)
          for (let x = k.x1; x <= k.x2; x++) lv = Math.max(lv, at(m, x, y));
        for (const d of k.to)
          add(d.mapId, {
            kind: 'kill',
            from: [m, k.x1, k.y1],
            to: [d.mapId, d.x, d.y],
            level: lv,
            monster: k.monster,
          });
      }
      for (const e of map.edges ?? []) {
        if (e.block || !e.to) continue;
        const vertical = e.dir === 'left' || e.dir === 'right';
        let lv = 0;
        for (let n = 0; n < e.length && lv < 2; n++)
          lv = Math.max(lv, at(m, e.x + (vertical ? 0 : n), e.y + (vertical ? n : 0)));
        add(e.to.map, {
          kind: 'edge',
          dir: e.dir,
          length: e.length,
          from: [m, e.x, e.y],
          to: [e.to.map, e.to.x, e.to.y],
          level: lv,
        });
      }
    }
    return {level, first, links};
  }
  *plan(from, questId, {keys = [], limit = 600000, ends, rounds = 16, replan = true} = {}) {
    if (ends) return yield* this.planTo(from, ends, keys, limit, rounds, replan);
    const goals = this.goals.get(questId),
      entrance = this.targets.get(questId);
    const full = goals ? yield* this.planTo(from, goals, keys, limit, rounds, replan) : null;
    if (full || !entrance) return full;
    // No way to the quest's end: as far as its entrance (its Quest tiles), marked partial.
    const part = yield* this.planTo(from, entrance, keys, limit, rounds, replan);
    return part && {...part, partial: !!goals};
  }
  *planTo(from, ends, keys, limit, rounds, replan) {
    if (!ends?.length) return null;
    // A fetched key that the way then never uses is left out and the way planned again.
    // The new plan is kept only if it is no worse: no more doors left locked and a goal reached.
    const locked = r => r.notes.filter(n => n.kind === 'locked').length + (r.end ? 0 : 1000);
    let avoid = new Set(),
      best = yield* this.planOnce(from, ends, new Set(keys), limit, avoid, rounds);
    if (!best) return null;
    for (let again = 0; again < (replan ? 1 : 0); again++) {
      const used = new Set([
        ...best.notes.filter(n => n.kind === 'door' || n.kind === 'opened').map(n => n.key),
        ...best.notes.flatMap(n => n.requires?.objects ?? []),
      ]);
      const unused = best.notes.filter(n => n.fetched && !used.has(n.key)).map(n => n.key);
      if (!unused.length) break;
      avoid = new Set([...avoid, ...unused]);
      const next = yield* this.planOnce(from, ends, new Set(keys), limit, avoid, rounds);
      if (!next || locked(next) > locked(best)) break;
      best = next;
    }
    return best;
  }
  // One thing at a time: the way to the end with key doors and lever gates open; if it passes
  // one the player can't open yet, first the way to the nearest place that opens it (with that
  // door shut; if that way meets another such door, that one is fetched first), then on from
  // there. Each search keeps a single set of keys. avoid: doors not to be opened (shut).
  *planOnce(from, ends, held, limit, avoid, rounds) {
    const collected = new Set(),
      path = [],
      notes = [];
    let at = from;
    const shut = extra => new Set([...collected, ...avoid, ...extra]);
    const append = (leg, extra = []) => {
      const base = path.length;
      path.push(...leg.path);
      for (const n of leg.notes) notes.push({...n, step: n.step + base});
      for (const n of extra) notes.push({...n, step: path.length - 1, fetched: true});
    };
    for (let round = 0; round < rounds; round++) {
      const leg = yield* this.search(at, ends, new Set([...held, ...collected]), limit, shut([]));
      if (!leg) return round ? {path, notes, end: null} : null;
      // Everything the way needs is collected before setting off along it, in the order the way
      // meets the doors, so the player doesn't walk back out of a dungeon for the next key.
      const needs = [
        ...new Set(leg.notes.filter(n => n.kind === 'locked' && !collected.has(n.key)).map(n => n.key)),
      ];
      if (!needs.length) {
        append(leg);
        return {path, notes, end: leg.end};
      }
      // Of the next few things needed, the nearest is fetched first (so items outside a
      // dungeon are collected together before going in, instead of in and out for each).
      let progress = false;
      const pending = [...needs];
      while (pending.length) {
        const known = new Set([...held, ...collected]);
        let best = null;
        for (const need of pending.slice(0, 3)) {
          const fetch = yield* this.fetch(at, need, known, limit, shut, collected);
          if (fetch && (!best || fetch.found.path.length < best.found.path.length)) best = fetch;
        }
        if (!best) break;
        append(best.found, [best.found.end.note]);
        collected.add(best.target);
        progress = true;
        at = {mapId: best.found.end.mapId, x: best.found.end.x, y: best.found.end.y};
        for (let i = pending.length - 1; i >= 0; i--) if (collected.has(pending[i])) pending.splice(i, 1);
      }
      if (!progress) {
        append(leg);
        return {path, notes, end: leg.end};
      }
    }
    return {path, notes, end: null};
  }
  // The way to what opens `need`. If that way passes another such door, that one is fetched
  // first, unless it was already chased (two gates each behind the other) or the chain runs deep.
  *fetch(at, need, known, limit, shut, collected) {
    let target = need,
      fetch = null;
    const chased = new Set();
    for (let depth = 0; target !== undefined && depth < 6; depth++) {
      chased.add(target);
      const sources = this.sourceTiles(target);
      if (!sources.length) break;
      const found = yield* this.search(at, sources, known, limit, shut([target]));
      if (!found) break;
      fetch = {found, target};
      const inner = found.notes.find(
        n => n.kind === 'locked' && !collected.has(n.key) && !chased.has(n.key),
      )?.key;
      // A trade (the Dirt Hermit's Mud Key for a Day Flower): what the NPC takes is fetched first.
      const end = found.end?.note,
        cost = end?.kind === 'npc' ? end.cost : 0,
        price = cost && !known.has(cost) && !collected.has(cost) && !chased.has(cost) ? cost : undefined;
      if (inner === undefined && price === undefined) break;
      target = inner ?? price;
    }
    return fetch;
  }
  // The tiles where a key (or a lever gate's trigger) can be had, each with the note for it.
  sourceTiles(key) {
    const out = [],
      name = this.lookup.objects(key)?.name ?? `object ${key}`,
      opener = key >= OPENER;
    for (const [mapId, info] of this.info) {
      const map = this.maps.get(mapId);
      if (!map) continue;
      for (const [i, list] of info.keys)
        for (const k of list)
          if (k.key === key) {
            const x = i % map.width,
              y = Math.floor(i / map.width);
            out.push({
              mapId,
              x,
              y,
              note:
                k.kind === 'npc'
                  ? {
                      kind: 'npc',
                      key,
                      npc: k.npc,
                      keyName: name,
                      at: [mapId, x, y],
                      ...(k.cost
                        ? {cost: k.cost, costName: this.lookup.objects(k.cost)?.name ?? `object ${k.cost}`}
                        : {}),
                    }
                  : {
                      kind: 'key',
                      key,
                      from: k.kind,
                      at: [mapId, x, y],
                      target: k.target,
                      click: k.click,
                      ...(opener ? {opens: true} : {keyName: name}),
                    },
            });
          }
      for (const l of info.loot)
        if (l.key === key)
          for (let y = l.y1; y <= l.y2; y++)
            for (let x = l.x1; x <= l.x2; x++)
              out.push({
                mapId,
                x,
                y,
                note: {kind: 'loot', key, monster: l.monster, keyName: name, at: [mapId, x, y]},
              });
    }
    return out;
  }
  // Where a key can be had (for a note when the way can't fetch it): map numbers and how.
  keySources(key) {
    const out = [],
      clean = m =>
        /^[ -~]{2,40}$/.test(this.maps.get(m)?.name ?? '') && !/[{}]/.test(this.maps.get(m)?.name ?? '');
    for (const [mapId, info] of this.info) {
      for (const list of info.keys.values())
        for (const k of list)
          if (k.key === key) {
            out.push({mapId, kind: k.kind, npc: k.npc});
            break;
          }
      for (const l of info.loot) if (l.key === key) out.push({mapId, kind: 'loot', monster: l.monster});
    }
    return out.sort((a, b) => clean(b.mapId) - clean(a.mapId)).slice(0, 3);
  }
  // A cheapest-way search (Dijkstra over small whole-number costs): a step, a map edge or a warp
  // tile costs 1; a script tile, a click tile or a monster's death costs 25, so the way uses
  // them only where there is no plain way (a gate a script opens), not as shortcuts (the guards'
  // push-back scripts). wanted: the key doors that need their key (and the keys worth picking
  // up); other key doors are passed as open, with a 'locked' note. Yields every 4000 states.
  *search(from, ends, held, limit, wanted) {
    // A door the player can't open yet costs as much as a long detour (a lever gate, a short
    // one), so the way goes round doors where it reasonably can and fetches keys where it can't.
    const SPECIAL = 25,
      DOOR = 60,
      GATE = 10,
      W = 1200,
      PM = W * W;
    const P = (m, x, y) => (m * W + y) * W + x,
      goal = new Map(ends.map(g => [P(g.mapId, g.x, g.y), g]));
    const sets = [[]],
      setId = new Map([['', 0]]);
    const withKey = (si, k) => {
      const list = [...sets[si], k].sort((a, b) => a - b),
        name = list.join(',');
      if (!setId.has(name)) {
        if (sets.length >= 1024) return si;
        setId.set(name, sets.length);
        sets.push(list);
      }
      return setId.get(name);
    };
    const has = (si, k) => held.has(k) || sets[si].includes(k);
    const start = P(from.mapId, from.x, from.y) * 1024;
    if (goal.has(P(from.mapId, from.x, from.y)))
      return {path: [], notes: [], end: goal.get(P(from.mapId, from.x, from.y))};
    const cost = new Map([[start, 0]]),
      prev = new Map(),
      notes = new Map(),
      done = new Set(),
      buckets = [[start]];
    let found = null,
      popped = 0;
    // Guild hall maps (closed) are no way through, except the walker's own hall (allow).
    const shut = m => this.closed?.has(m) && !this.allow?.has(m) && m !== from.mapId;
    const offer = (m, x, y, si, parent, c, note) => {
      if (shut(m)) return;
      const sk = P(m, x, y) * 1024 + si,
        old = cost.get(sk);
      if (old !== undefined && old <= c) return;
      cost.set(sk, c);
      prev.set(sk, parent);
      const list = [note].flat().filter(Boolean);
      if (list.length) notes.set(sk, list);
      else notes.delete(sk);
      (buckets[c] ??= []).push(sk);
    };
    for (let c = 0; c < buckets.length && found === null; c++) {
      const bucket = buckets[c];
      if (!bucket) continue;
      for (let b = 0; b < bucket.length; b++) {
        const sk = bucket[b];
        if (done.has(sk) || cost.get(sk) !== c) continue;
        done.add(sk);
        if (++popped > limit) return null;
        if ((popped & 255) === 0 && sliceOver()) yield;
        const si = sk % 1024,
          pk = (sk - si) / 1024,
          m = Math.floor(pk / PM),
          y = Math.floor((pk % PM) / W),
          x = pk % W;
        if (goal.has(pk)) {
          found = sk;
          break;
        }
        const map = this.maps.get(m),
          info = this.info.get(m);
        if (!map) continue;
        const here = tileAt(map, x, y);
        if (!here) continue;
        const i = y * map.width + x;
        // A warp tile or a script tile that always warps moves the player on: no walking from it.
        const arrived = (notes.get(sk) ?? []).at(-1);
        const landed =
          arrived?.kind === 'warp' ||
          arrived?.kind === 'script' ||
          (m === from.mapId && x === from.x && y === from.y);
        // A warp tile a touch plate or lever opens is plain floor while open (movement.mjs: an
        // opened door slot clears the tile's attribute); the way reaches it as such only then.
        const openWarp = here.att === WARP && this.openable.has(openerId(m, x, y));
        if (here.att === WARP && (!openWarp || (landed && !has(si, openerId(m, x, y))))) {
          // Landing on a warp tile doesn't set it off; stepping off and back on does (2 steps).
          const [hi, lo, wx, wy] = here.attData,
            wm = hi * 256 + lo,
            wmap = this.maps.get(wm);
          if (wmap?.tiles && inBounds(wmap, wx, wy))
            offer(
              wm,
              wx,
              wy,
              si,
              sk,
              c + (landed ? 3 : 1),
              landed
                ? [
                    {kind: 'retrigger', at: [m, x, y]},
                    {kind: 'warp', at: [m, x, y], to: [wm, wx, wy]},
                  ]
                : {kind: 'warp', at: [m, x, y], to: [wm, wx, wy]},
            );
          if (!landed) continue;
        }
        const step = info?.steps.get(i),
          entered = !(m === from.mapId && x === from.x && y === from.y) && arrived?.kind !== 'script';
        // A script's HasObj check is a door too: the object is fetched like a key.
        const needs = req => {
          let extra = 0;
          const locked = [];
          for (const o of req?.objects ?? [])
            if (!has(si, o)) {
              if (wanted.has(o)) return null;
              locked.push({kind: 'locked', key: o, at: [m, x, y], requirement: true});
              extra = DOOR;
            }
          return {extra, locked};
        };
        if (step) {
          const n = needs(step.requires);
          if (n)
            for (const d of step.to)
              if (this.maps.get(d.mapId)?.tiles)
                offer(d.mapId, d.x, d.y, si, sk, c + SPECIAL + n.extra + (entered ? 0 : 2), [
                  ...n.locked,
                  ...(entered ? [] : [{kind: 'retrigger', at: [m, x, y]}]),
                  {kind: 'script', at: [m, x, y], to: [d.mapId, d.x, d.y], requires: step.requires},
                ]);
          if (step.always && entered) continue;
        }
        // Keys: one lying here or given by a script here, a monster here that drops one, an NPC.
        for (const k of info?.keys.get(i) ?? [])
          if (wanted.has(k.key) && !has(si, k.key)) {
            const ni = withKey(si, k.key);
            if (ni !== si)
              offer(
                m,
                x,
                y,
                ni,
                sk,
                c,
                k.kind === 'npc'
                  ? {kind: 'npc', key: k.key, npc: k.npc, at: [m, x, y]}
                  : {kind: 'key', key: k.key, from: k.kind, at: [m, x, y], target: k.target, click: k.click},
              );
          }
        for (const l of info?.loot ?? [])
          if (wanted.has(l.key) && x >= l.x1 && x <= l.x2 && y >= l.y1 && y <= l.y2 && !has(si, l.key)) {
            const ni = withKey(si, l.key);
            if (ni !== si)
              offer(m, x, y, ni, sk, c + SPECIAL, {
                kind: 'loot',
                key: l.key,
                monster: l.monster,
                at: [m, x, y],
              });
          }
        // A monster whose death warps the player on; a click tile next to the player.
        for (const k of info?.kills ?? [])
          if (x >= k.x1 && x <= k.x2 && y >= k.y1 && y <= k.y2)
            for (const d of k.to)
              offer(d.mapId, d.x, d.y, si, sk, c + SPECIAL, {
                kind: 'kill',
                monster: k.monster,
                at: [m, x, y],
                to: [d.mapId, d.x, d.y],
              });
        for (const k of info?.clicks.get(i) ?? []) {
          const n = needs(k.requires);
          if (n)
            for (const d of k.to)
              offer(d.mapId, d.x, d.y, si, sk, c + SPECIAL + n.extra, [
                ...n.locked,
                {kind: 'click', at: [m, k.x, k.y], to: [d.mapId, d.x, d.y], requires: k.requires},
              ]);
        }
        for (const [dir, dx, dy, enterBit, leaveBit] of DIRS) {
          if (here.att === 17 && here.attData[0] & (1 << leaveBit)) continue;
          let to,
            tm = m,
            tx = x + dx,
            ty = y + dy;
          const edge = edgeAt(map, x, y, dir);
          if (edge?.block) continue;
          if (edge?.to) {
            tm = edge.to.map;
            tx = edge.to.x;
            ty = edge.to.y;
            const tmap = this.maps.get(tm);
            to = tmap && tileAt(tmap, tx, ty);
          } else {
            if (!inBounds(map, tx, ty)) continue;
            to = tileAt(map, tx, ty);
          }
          if (!to || (to.att === 17 && to.attData[0] & (1 << enterBit)) || this.shutAt(tm, tx, ty)) continue;
          const edgeNote = edge?.to ? {kind: 'edge', dir, at: [m, x, y], to: [tm, tx, ty]} : null;
          let note = null,
            extra = 0;
          if (to.att === KEY_DOOR) {
            const k = to.attData[0] + to.attData[1] * 256,
              trig = openerId(tm, tx, ty),
              at = [tm, tx, ty];
            // Its key in hand: through. Else either way that may open it is tried, the shorter
            // wins: its key (if one can be had), or a touch plate or lever that opens it (as for a
            // wall it opens). Garden Quest, map 806: a door no key exists for, opened by a plate.
            // (Only a key opens one: a door whose number is a weapon's - Small Clearing's edge,
            // object 1, the Rusty Dagger everyone carries - stays shut; the way is the teleport.)
            if (this.isKey(k) && has(si, k)) {
              offer(tm, tx, ty, si, sk, c + 1, [edgeNote, {kind: 'door', key: k, at}]);
              continue;
            }
            if (this.isKey(k) && !wanted.has(k))
              offer(tm, tx, ty, si, sk, c + 1 + DOOR, [edgeNote, {kind: 'locked', key: k, at}]);
            if (this.triggerOpens(tm, tx, ty)) {
              if (has(si, trig))
                offer(tm, tx, ty, si, sk, c + 1, [edgeNote, {kind: 'opened', key: trig, at}]);
              else if (!wanted.has(trig))
                offer(tm, tx, ty, si, sk, c + 1 + DOOR, [edgeNote, {kind: 'locked', key: trig, at}]);
            } // as costly as its key: neither is preferred
            continue;
          } else if (to.att === WARP && this.openable.has(openerId(tm, tx, ty))) {
            // Closed, it warps at once; opened (after its plate or lever), it is plain floor.
            const k = openerId(tm, tx, ty),
              [hi, lo, wx, wy] = to.attData,
              wm = hi * 256 + lo;
            if (!has(si, k) && this.maps.get(wm)?.tiles && inBounds(this.maps.get(wm), wx, wy))
              offer(wm, wx, wy, si, sk, c + 2, [
                edgeNote,
                {kind: 'warp', at: [tm, tx, ty], to: [wm, wx, wy]},
              ]);
            if (wanted.has(k) && !has(si, k)) continue;
            note = {kind: has(si, k) ? 'opened' : 'locked', key: k, at: [tm, tx, ty]};
            if (!has(si, k)) extra = GATE;
          } else if (!this.passable(to)) {
            // A wall a lever or touch plate opens: passable once the way has passed the trigger.
            const k = openerId(tm, tx, ty);
            if (!this.openable.has(k) || !this.passable({...to, att: 0})) continue;
            if (wanted.has(k) && !has(si, k)) continue;
            note = {kind: has(si, k) ? 'opened' : 'locked', key: k, at: [tm, tx, ty]};
            if (!has(si, k)) extra = GATE;
          }
          offer(tm, tx, ty, si, sk, c + 1 + extra, [edgeNote, note]);
        }
      }
      buckets[c] = null;
    }
    if (found === null) return null;
    const chain = [];
    for (let k = found; k !== start; k = prev.get(k)) chain.push(k);
    chain.reverse();
    const keyName = k => this.lookup.objects(k)?.name ?? `object ${k}`;
    const path = [],
      out = [];
    for (const k of chain) {
      const si = k % 1024,
        pk = (k - si) / 1024,
        pos = [Math.floor(pk / PM), pk % W, Math.floor((pk % PM) / W)],
        last = path.at(-1);
      if (!last || last[0] !== pos[0] || last[1] !== pos[1] || last[2] !== pos[2]) path.push(pos);
      for (const note of notes.get(k) ?? []) {
        const n = {...note, step: path.length - 1, at: note.at ?? pos};
        if (note.key >= OPENER) n.opens = true;
        else if (note.key) {
          n.keyName = keyName(note.key);
          if (note.kind === 'locked') n.sources = this.keySources(note.key);
        }
        out.push(n);
      }
    }
    const fk = found % 1024,
      fp = (found - fk) / 1024;
    return {path, notes: out, end: goal.get(fp)};
  }
}
