// World content editing for the /inspector staff tools (the original client's
// map, object, monster, NPC, magic, prefix/suffix and hall editors, which wrote
// straight into server.dat). Edits are kept as an overlay next to the save so
// the exported game data stays untouched and any record can be reverted.
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  openSync,
  closeSync,
  fsyncSync,
  renameSync,
  unlinkSync,
  promises as fsp,
} from 'node:fs';

export const KINDS = Object.freeze([
  'maps',
  'objects',
  'monsters',
  'npcs',
  'magic',
  'prefix',
  'suffix',
  'halls',
  'quests',
]);
// Scripts are kept by name: {NAME:{name,source}} or {NAME:{name,deleted:true}}.
// world: the edited World options ({Key:value}), applied over data/game/world-options.json.
const EMPTY = () => ({...Object.fromEntries(KINDS.map(k => [k, {}])), scripts: {}, world: {}});
const MAX_BYTES = 32 * 1024 * 1024;

export class ContentStore {
  constructor(file = null) {
    this.file = file;
    this.edits = EMPTY();
    this.generation = 0;
    this.written = 0;
    this.pending = null;
    this.inflight = null;
    this.writing = false;
    this.background = false;
  }
  load() {
    if (!this.file) return this.edits;
    let text;
    try {
      text = readFileSync(this.file, 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') return this.edits;
      throw e;
    }
    if (Buffer.byteLength(text) > MAX_BYTES) throw new Error('Content edits exceed size limit.');
    const data = JSON.parse(text);
    if (data?.version !== 1) throw new Error('Invalid content edits file.');
    for (const k of [...KINDS, 'scripts', 'world'])
      this.edits[k] = data[k] && typeof data[k] === 'object' && !Array.isArray(data[k]) ? data[k] : {};
    return this.edits;
  }
  // Saving: the edits as text at once (so they are fixed as of this change); the write itself
  // (a 6 MB file, then fsync) goes on in the background when `background` is on (the running
  // game server), so players don't wait on the disk. Writes keep their order; only the newest
  // pending text is written, and an older write never replaces a newer file. flush() writes
  // what is pending at once (on shutdown). Tools that save and exit keep the immediate write.
  save() {
    if (!this.file) return;
    const text = JSON.stringify({version: 1, ...this.edits}) + '\n',
      gen = ++this.generation;
    if (!this.background) {
      this.writeNow(text, gen);
      return;
    }
    this.pending = {text, gen};
    if (!this.writing) this.drain();
  }
  writeNow(text, gen) {
    const dir = path.dirname(this.file);
    mkdirSync(dir, {recursive: true, mode: 0o700});
    const tmp = path.join(dir, `.content-${randomUUID()}.tmp`);
    let fd;
    try {
      fd = openSync(tmp, 'wx', 0o600);
      writeFileSync(fd, text);
      fsyncSync(fd);
      closeSync(fd);
      fd = undefined;
      renameSync(tmp, this.file);
      this.written = Math.max(this.written, gen);
    } catch (e) {
      if (fd !== undefined) closeSync(fd);
      try {
        unlinkSync(tmp);
      } catch {}
      throw e;
    }
  }
  async drain() {
    this.writing = true;
    try {
      while (this.pending) {
        const {text, gen} = this.pending;
        this.pending = null;
        this.inflight = {text, gen};
        const dir = path.dirname(this.file),
          tmp = path.join(dir, `.content-${randomUUID()}.tmp`);
        let fh;
        try {
          await fsp.mkdir(dir, {recursive: true, mode: 0o700});
          fh = await fsp.open(tmp, 'wx', 0o600);
          await fh.writeFile(text);
          await fh.sync();
          await fh.close();
          fh = null;
          if (gen > this.written) {
            await fsp.rename(tmp, this.file);
            this.written = gen;
          } else await fsp.unlink(tmp);
        } catch (e) {
          if (fh) await fh.close().catch(() => {});
          await fsp.unlink(tmp).catch(() => {});
          console.error('Could not save content edits:', e.message);
          this.notify(e);
          if (!this.pending) this.pending = {text, gen};
          await new Promise(r => setTimeout(r, 2000));
        }
      }
    } finally {
      this.writing = false;
      this.inflight = null;
      this.notify(null);
    }
  }
  // Resolves once every save so far is on disk (the inspector replies after it: a save it
  // reports is written), without holding up the server meanwhile.
  // Resolves (with the write error, if the write failed) once the saves so far have been tried.
  settled() {
    if (!this.writing && !this.pending) return Promise.resolve(null);
    return new Promise(r => (this.waiters ??= []).push(r));
  }
  notify(error) {
    const w = this.waiters ?? [];
    this.waiters = [];
    for (const r of w) r(error);
  }
  // On shutdown: the newest edits not yet on disk - pending, or a background write still under way
  // (it took them off the queue: it would be lost when the process exits) - written at once.
  flush() {
    const p = [this.pending, this.inflight].filter(Boolean).sort((a, b) => b.gen - a.gen)[0];
    this.pending = null;
    if (p && p.gen > this.written) this.writeNow(p.text, p.gen);
  }
}

// Replace or add records by id in an array of records.
export function overlay(records, edits, key = 'id') {
  for (const [id, record] of Object.entries(edits ?? {})) {
    const i = records.findIndex(r => r[key] === Number(id));
    if (i >= 0) records[i] = structuredClone(record);
    else records.push(structuredClone(record));
  }
  records.sort((a, b) => a[key] - b[key]);
  return records;
}

const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const text = (v, max) => typeof v === 'string' && v.length <= max && !/[^\x20-\x7e]/.test(v);
// Map and zone names: the original's Windows-1252 text (some original maps use symbols
// and accented letters).
const CP1252 =
  '\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178';
const latin = (v, max) =>
  typeof v === 'string' &&
  v.length <= max &&
  [...v].every(c => (c >= ' ' && c <= '~') || (c >= '\xa0' && c <= '\xff') || CP1252.includes(c));

// A record must keep the exact shape of the original schema: same keys, same
// value kinds, integer numbers, bounded printable strings, same array lengths.
export function sameShape(value, template, where = 'record') {
  if (typeof template === 'number') {
    if (!int(value, -2147483648, 2147483647)) throw new Error(`${where} must be a whole number.`);
    return;
  }
  if (typeof template === 'string') {
    if (!text(value, 1024)) throw new Error(`${where} must be printable text.`);
    return;
  }
  if (typeof template === 'boolean') {
    if (typeof value !== 'boolean') throw new Error(`${where} must be true or false.`);
    return;
  }
  if (template === null) {
    if (value !== null && !int(value, -2147483648, 2147483647) && !text(value, 1024))
      throw new Error(`${where} has an invalid value.`);
    return;
  }
  if (Array.isArray(template)) {
    if (!Array.isArray(value)) throw new Error(`${where} must be a list.`);
    if (template.length && typeof template[0] !== 'object' && value.length !== template.length)
      throw new Error(`${where} must have ${template.length} entries.`);
    if (value.length > 64) throw new Error(`${where} has too many entries.`);
    value.forEach(
      (v, i) => template.length && sameShape(v, template[Math.min(i, template.length - 1)], `${where}[${i}]`),
    );
    return;
  }
  if (typeof template === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error(`${where} must be an object.`);
    const a = Object.keys(template).sort().join(','),
      b = Object.keys(value).sort().join(',');
    if (a !== b) throw new Error(`${where} fields must be: ${Object.keys(template).join(', ')}.`);
    for (const k of Object.keys(template)) sameShape(value[k], template[k], `${where}.${k}`);
  }
}

const LAYERS = ['ground', 'ground2', 'bg1', 'bg2', 'fg1', 'fg2'];
// World map record (docs/world-merge.md), in the compact stored form of data/game/maps:
// 12x12 chunks of packed tiles plus zones, NPC placements, spawn areas and edges.
//   taken.zones / taken.areas  zone and area ids used by the other maps (ids are
//                              unique across the world: hooks and saves use them)
//   retired(n)                 an original map number merged into a bigger map
// Area ids up to MaxMaps must be the map's own number or a merged-away original map
// number: any other number is a map of its own (a blank map's one area has its number).
export const MAX_WORLD = 1200,
  MAX_REGIONS = 4096;
export function validateWorldMap(
  map,
  id,
  {
    tileCount,
    maxMap = 3000,
    npcIds,
    monsterIds,
    knownMonsters = new Set(),
    taken = {zones: new Set(), areas: new Set()},
    retired = () => false,
  },
) {
  const fail = m => {
    throw new Error(m);
  };
  if (!map || typeof map !== 'object' || Array.isArray(map)) fail('Map data required.');
  if (map.id !== id) fail('Map id mismatch.');
  if (!latin(map.name, 60)) fail('Name: up to 60 printable characters.');
  if (!int(map.width, 12, MAX_WORLD) || !int(map.height, 12, MAX_WORLD) || map.width % 12 || map.height % 12)
    fail(`Width and height are whole blocks of 12 tiles, up to ${MAX_WORLD}.`);
  const W = map.width,
    H = map.height,
    inside = (x, y) => int(x, 0, W - 1) && int(y, 0, H - 1);
  const rect = (r, what) => {
    if (!inside(r?.x1, r?.y1) || !inside(r?.x2, r?.y2) || r.x1 > r.x2 || r.y1 > r.y2)
      fail(`${what}: the rectangle must be inside the map (x1 ≤ x2, y1 ≤ y2).`);
  };
  const list = (v, what, max = MAX_REGIONS) => {
    if (!Array.isArray(v) || v.length > max) fail(`${what}: a list of up to ${max} entries required.`);
    return v;
  };
  const location = (b, what) => {
    if (b === null) return null;
    if (!int(b?.map, 1, maxMap) || !int(b?.x, 0, MAX_WORLD - 1) || !int(b?.y, 0, MAX_WORLD - 1))
      fail(`${what}: map 1–${maxMap} and a position, or none.`);
    return {map: b.map, x: b.x, y: b.y};
  };
  // Tiles
  const seen = new Set(),
    chunks = list(map.chunks, 'Chunks', (W / 12) * (H / 12))
      .map(c => {
        if (!int(c?.x, 0, W / 12 - 1) || !int(c?.y, 0, H / 12 - 1))
          fail('Every chunk must lie inside the map.');
        const key = `${c.x},${c.y}`;
        if (seen.has(key)) fail(`Chunk ${key} appears twice.`);
        seen.add(key);
        if (!int(c.source ?? 0, 0, maxMap)) fail(`Chunk ${key}: source must be an original map number or 0.`);
        if (!Array.isArray(c.tiles) || c.tiles.length !== 144) fail(`Chunk ${key}: 144 tiles required.`);
        c.tiles.forEach((t, i) => {
          const where = `Tile ${c.x * 12 + (i % 12)},${c.y * 12 + Math.floor(i / 12)}`;
          if (!Array.isArray(t) || t.length !== 12) fail(`${where}: 12 values required.`);
          for (let l = 0; l < 6; l++)
            if (!int(t[l], 0, Math.max(tileCount, 65535))) fail(`${where} ${LAYERS[l]} is out of range.`);
          // Attribute data holds bytes, except that warps (and other positions) now hold world
          // coordinates (tools/stitch_world.mjs), which can exceed 255.
          if (!int(t[6], 0, 255) || !int(t[11], 0, 255)) fail(`${where} attributes are invalid.`);
          for (let l = 7; l < 11; l++)
            if (!int(t[l], 0, 65535)) fail(`${where} attribute data is out of range.`);
        });
        return {x: c.x, y: c.y, source: c.source ?? 0, tiles: c.tiles.map(t => [...t])};
      })
      .sort((a, b) => a.y - b.y || a.x - b.x);
  if (!chunks.length) fail('A map needs at least one block of tiles.');
  const grid = Array.from({length: H / 12}, () => Array(W / 12).fill(0));
  for (const c of chunks) grid[c.y][c.x] = c.source;
  // Zones: name, music, flags, flags2, boot; null inherits from the zones below.
  const zoneIds = new Set(),
    zones = list(map.zones, 'Zones').map((z, i) => {
      const what = `Zone ${z?.id ?? i + 1}`;
      if (!int(z?.id, 1, 65535)) fail(`${what}: id 1–65535 required.`);
      if (zoneIds.has(z.id) || taken.zones.has(z.id)) fail(`${what}: another zone has that id.`);
      zoneIds.add(z.id);
      rect(z, what);
      if (z.name !== null && !latin(z.name, 60))
        fail(`${what}: name up to 60 printable characters, or inherited.`);
      if (z.music !== null && !int(z.music, 0, 255)) fail(`${what}: music 0–255, or inherited.`);
      if (z.flags !== null && !int(z.flags, 0, 255)) fail(`${what}: flags 0–255, or inherited.`);
      if (z.flags2 !== null && !int(z.flags2, 0, 255)) fail(`${what}: weather flags 0–255, or inherited.`);
      return {
        id: z.id,
        name: z.name,
        x1: z.x1,
        y1: z.y1,
        x2: z.x2,
        y2: z.y2,
        music: z.music,
        flags: z.flags,
        flags2: z.flags2,
        boot: z.boot === null || z.boot === undefined ? null : location(z.boot, `${what} boot location`),
      };
    });
  // NPC placements: talk/trade within `radius` tiles.
  const npcIdsSeen = new Set(),
    npcs = list(map.npcs, 'NPC placements').map((n, i) => {
      const what = `NPC placement ${n?.id ?? i + 1}`;
      if (!int(n?.id, 1, 65535) || npcIdsSeen.has(n.id)) fail(`${what}: a unique id 1–65535 required.`);
      npcIdsSeen.add(n.id);
      if (!int(n.npc, 1, 65535) || !npcIds.has(n.npc)) fail(`${what}: choose an existing NPC.`);
      if (!inside(n.x, n.y)) fail(`${what}: position must be inside the map.`);
      if (!int(n.radius, 0, 64)) fail(`${what}: radius 0–64 tiles.`);
      return {id: n.id, npc: n.npc, x: n.x, y: n.y, radius: n.radius};
    });
  // Spawn areas: monsters, 21 monster and 80 object slots, doors and resets each.
  const areaIds = new Set(),
    spawns = list(map.spawns, 'Spawn areas', 2048).map((a, i) => {
      const what = `Spawn area ${a?.id ?? i + 1}`;
      if (!int(a?.id, 1, 65535)) fail(`${what}: id 1–65535 required.`);
      if (areaIds.has(a.id) || taken.areas.has(a.id)) fail(`${what}: another area has that id.`);
      if (a.id <= maxMap && a.id !== id && !retired(a.id))
        fail(
          `${what}: ids up to ${maxMap} are map numbers; use this map's number, a merged original map number, or a number above ${maxMap}.`,
        );
      areaIds.add(a.id);
      rect(a, what);
      if (
        !Array.isArray(a.monsters) ||
        a.monsters.length !== 10 ||
        a.monsters.some(
          s =>
            !int(s?.monster, 0, 65535) ||
            (s.monster && monsterIds && !monsterIds.has(s.monster) && !knownMonsters.has(s.monster)) ||
            !int(s?.rate, 0, 255),
        )
      )
        fail(`${what}: ten monster slots (an existing monster or none, rate 0–255) required.`);
      if (!int(a.flags ?? 0, 0, 255) || (a.flags ?? 0) & ~(8 | 16))
        fail(`${what}: flags are Monsters Start (8) and Double Monsters (16).`);
      if (!int(a.flags2 ?? 0, 0, 255) || (a.flags2 ?? 0) & ~4)
        fail(`${what}: the only reset flag is Don't Reset (4).`);
      return {
        id: a.id,
        x1: a.x1,
        y1: a.y1,
        x2: a.x2,
        y2: a.y2,
        monsters: a.monsters.map(s => ({monster: s.monster, rate: s.rate})),
        flags: a.flags ?? 0,
        flags2: a.flags2 ?? 0,
      };
    });
  // Edges: walking off a strip of tiles warps (`to`) or is blocked.
  const edges = list(map.edges, 'Edges').map((e, i) => {
    const what = `Edge ${i + 1}`;
    if (!['up', 'down', 'left', 'right'].includes(e?.dir))
      fail(`${what}: direction up, down, left or right.`);
    const vertical = e.dir === 'left' || e.dir === 'right';
    // The strip is the tiles a player stands on when stepping `dir` (all inside the map).
    if (
      !int(e.length, 1, MAX_WORLD) ||
      !inside(e.x, e.y) ||
      !inside(e.x + (vertical ? 0 : e.length - 1), e.y + (vertical ? e.length - 1 : 0))
    )
      fail(`${what}: the strip must lie inside the map.`);
    if (e.block === true && e.to === undefined)
      return {x: e.x, y: e.y, dir: e.dir, length: e.length, block: true};
    if (e.block !== undefined && e.block !== false) fail(`${what}: block is true or absent.`);
    if (!int(e.to?.map, 1, maxMap) || !int(e.to?.x, 0, MAX_WORLD - 1) || !int(e.to?.y, 0, MAX_WORLD - 1))
      fail(`${what}: choose a destination map and position, or block it.`);
    return {x: e.x, y: e.y, dir: e.dir, length: e.length, to: {map: e.to.map, x: e.to.x, y: e.to.y}};
  });
  return {
    id,
    name: map.name,
    version: int(map.version, 0, 2 ** 32 - 1) ? map.version : 0,
    width: W,
    height: H,
    grid,
    chunks,
    zones,
    npcs,
    spawns,
    edges,
    ...(Object.hasOwn(map, 'sha256') ? {sha256: map.sha256} : {}),
  };
}
// A new world map: one blank block, one zone and one spawn area with the map's number.
export function blankWorldMap(id) {
  return {
    id,
    name: `New map ${id}`,
    version: 0,
    width: 12,
    height: 12,
    grid: [[0]],
    chunks: [{x: 0, y: 0, source: 0, tiles: Array.from({length: 144}, () => Array(12).fill(0))}],
    zones: [
      {id, name: `New map ${id}`, x1: 0, y1: 0, x2: 11, y2: 11, music: 0, flags: 0, flags2: 0, boot: null},
    ],
    npcs: [],
    spawns: [
      {
        id,
        x1: 0,
        y1: 0,
        x2: 11,
        y2: 11,
        monsters: Array.from({length: 10}, () => ({monster: 0, rate: 0})),
        flags: 0,
        flags2: 0,
      },
    ],
    edges: [],
  };
}
// A zero-valued record with an existing record's shape (new object/monster/NPC slot).
export function blankLike(template, patch) {
  const zero = v =>
    typeof v === 'number'
      ? 0
      : typeof v === 'string'
        ? ''
        : typeof v === 'boolean'
          ? false
          : v === null
            ? null
            : Array.isArray(v)
              ? typeof v[0] === 'object'
                ? []
                : v.map(zero)
              : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, zero(x)]));
  return {...zero(template), ...patch};
}
