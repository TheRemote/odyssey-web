// The world maps as served: positions from original maps, content hashes and versions, the NPC
// index, and each map's compressed body (cached per version).
import {createHash} from 'node:crypto';
import {gzip as gzipAsync, brotliCompress, constants as zlibConstants} from 'node:zlib';
import {packMap} from '../game/world/map.mjs';

// Called once by createServer (server.mjs).
export function setupMaps(ctx) {
  const self = {ctx};
  const {World, legacy, maps, npcCatalog} = ctx;
  // A map's version: the hash of its compact text (what players download), kept with that text
  // so the download needn't make it again (hashing the expanded map took ~30 ms on the world map).
  self.mapTexts = new Map();
  self.mapVersions = new Map([...maps].map(([id, map]) => [id, mapHash(self, map, false)]));
  // Bumped by every map edit; the minimap's NPC marks (/api/landmarks) are kept until it changes.
  self.landmarkCache = new Map();
  // NPC definitions by number (rebuilt after an NPC edit, which bumps mapEdits): every view
  // looked each NPC in sight up by searching the whole list.
  self.npcIndex = null;
  self.npcIndexAt = -1;
  self.world = new World(maps);
  self.mapBodies = new Map();
  return {
    landmarkCache: self.landmarkCache,
    mapBody: id => mapBody(self, id),
    mapHash: (...a) => mapHash(self, ...a),
    mapTexts: self.mapTexts,
    mapVersions: self.mapVersions,
    mapsVersion: () => mapsVersion(self),
    npcDef: id => npcDef(self, id),
    toWorld: p => toWorld(self, p),
    versionOf: id => versionOf(self, id),
    world: self.world,
  };
}

function toWorld(self, p) {
  const {legacy} = self.ctx;

  const at = legacy[p.mapId];
  if (at && p.mapId !== undefined) {
    p.mapId = at.map;
    p.x += at.x;
    p.y += at.y;
  }
  return p;
}

// keep: hold the text for the download (an edited map, fetched by everyone at once); at startup
// only the hashes are kept (the texts of all 451 maps were held, most never asked for).
function mapHash(self, map, keep = true) {
  const text = JSON.stringify(packMap(map)),
    hash = createHash('sha256').update(text).digest('hex');
  if (keep) self.mapTexts.set(hash, text);
  return hash;
}

function mapsVersion(self) {
  return self.ctx.mapEdits;
}

function npcDef(self, id) {
  const {npcCatalog} = self.ctx;

  if (
    self.npcIndexAt !== self.ctx.mapEdits ||
    !self.npcIndex ||
    self.npcIndex.size !== npcCatalog.npcs.length
  ) {
    self.npcIndex = new Map(npcCatalog.npcs.map(n => [n.id, n]));
    self.npcIndexAt = self.ctx.mapEdits;
  }
  return self.npcIndex.get(id);
}

// Blank maps get their version the first time a player is there.
function versionOf(self, id) {
  const {maps} = self.ctx;

  if (!self.mapVersions.has(id) && maps.has(id)) self.mapVersions.set(id, mapHash(self, maps.get(id)));
  return self.mapVersions.get(id);
}

function mapBody(self, id) {
  const {maps} = self.ctx;

  const version = versionOf(self, id),
    cached = self.mapBodies.get(id);
  if (cached?.version === version) return cached;
  const text = self.mapTexts.get(version) ?? JSON.stringify(packMap(maps.get(id)));
  self.mapTexts.delete(version);
  // Compressed on the thread pool; a request that comes before it is done waits for it.
  const body = {version, text, gzip: null, br: null};
  body.zipping = Promise.all([
    new Promise(done =>
      gzipAsync(text, (error, z) => {
        body.gzip = error ? null : z;
        done();
      }),
    ),
    new Promise(done =>
      brotliCompress(text, {params: {[zlibConstants.BROTLI_PARAM_QUALITY]: 9}}, (error, z) => {
        body.br = error ? null : z;
        done();
      }),
    ),
  ]);
  self.mapBodies.set(id, body);
  return body;
}
