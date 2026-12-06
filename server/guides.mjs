// Quest guides: worked out in the background, kept on disk between runs, and each player's route
// to their waypoint (searched in slices so the game keeps running).
import {OPENER} from '../game/quests/quests.mjs';
import path from 'node:path';
import {FileWriter} from './files.mjs';
import {ROOT} from './common.mjs';
import {createHash} from 'node:crypto';
import {noteText, buildGuide, needs as guideNeeds} from '../game/quests/guide.mjs';
import {readFileSync} from 'node:fs';
import {zoneAt} from '../game/world/map.mjs';

// Called once by createServer (server.mjs); returns what the rest of the server uses.
export function setupGuides(ctx) {
  const self = {ctx};
  const {inventoryEngine, maps, monsterCatalog, npcCatalog, quests, saveFile} = ctx;
  self.guideNames = {
    map: id => maps.get(id)?.name || `map ${id}`,
    object: id => inventoryEngine.objects.get(id)?.name ?? `object ${id}`,
    monster: id => monsterCatalog.monsters.find(m => m.id === id)?.name ?? `monster ${id}`,
    npc: id => npcCatalog.npcs.find(n => n.id === id)?.name ?? `NPC ${id}`,
    zone: (m, x, y) => {
      const map = maps.get(m);
      return map ? (zoneAt(map, x, y)?.name ?? '') : '';
    },
    monstersAt: (m, points) => {
      const map = maps.get(m),
        found = new Set();
      for (const sp of map?.spawns ?? [])
        if (points.some(([x, y]) => x >= sp.x1 && x <= sp.x2 && y >= sp.y1 && y <= sp.y2))
          for (const {monster} of sp.monsters ?? []) if (monster) found.add(self.guideNames.monster(monster));
      return [...found].slice(0, 6);
    },
  };
  self.GUIDE_START = {mapId: 1, x: 125, y: 89};
  // Per quest: a revision (bumped when an edit may change its way) and the guide for it.
  self.guideRev = new Map();
  self.guideCache = new Map();
  self.guideAll = 0;
  // The guides are kept on disk (<save>-guides.json) so a restart uses them as they were. Each is
  // kept with what it was made from: the route and guide code, the quests, scripts, objects, NPCs
  // and monsters, and the versions of the maps its way crosses and its notes name for keys (every
  // map, for a quest with no way yet). At start a guide is used again only when all of that is unchanged; an edit while
  // the server runs makes it again as before, and the new one replaces it on disk.
  self.guideFile = saveFile ? saveFile.replace(/\.json$/, '-guides.json') : null;
  self.GUIDE_CODE = createHash('sha256').update(JSON.stringify(self.GUIDE_START));
  for (const f of ['game/quests/quests.mjs', 'game/quests/guide.mjs'])
    self.GUIDE_CODE.update(readFileSync(path.join(ROOT, f)));
  self.guideCode = self.GUIDE_CODE.digest('hex');
  self.guideBasis = null;
  // Written on the thread pool a second after a guide is worked out (one write for a burst).
  self.guideWriter = new FileWriter(
    self.guideFile,
    () => {
      const out = [];
      for (const q of quests) {
        const e = self.guideCache.get(q.id);
        if (e?.ready && e.saved) out.push(e.saved);
      }
      return JSON.stringify({version: self.GUIDE_RULES, guides: out});
    },
    {label: 'the quest guides'},
  );
  // The guides' routing rules: saved guides made under other rules are worked out again.
  // (2: key doors need an object of type Key; guild-only script tiles are no way through.
  // 4: a guide also depends on the maps its notes name for keys; those saved before are redone.)
  self.GUIDE_RULES = 4;
  self.warming = null;
  // After edits the guides are worked out again once the editing pauses (20 s).
  self.warmTimer = null;
  // A map edit redoes the guides whose way uses that map (and any without a way yet); a script
  // or quest edit, all of them (scripts decide where quests end and where tiles lead).
  self.reachRev = 0;
  self.guidesKept = loadGuides(self);
  if (self.guidesKept)
    console.log(`Quest guides: ${self.guidesKept} of ${quests.length} kept from the last run.`);
  // Which maps can be reached from the centre of Crendale, and the ways into each (the
  // inspector's "Reachable from"): worked out once and again after an edit, in slices.
  self.reachWork = null;
  // The player's way: the rest of the quest's way when they stand on it; otherwise a short search
  // to the nearest point of it, then the rest; a full (capped) search only when there is no
  // way worked out yet or it can't be joined.
  // A route asked for again within a second from the same spot is the same answer (many players
  // with waypoints walking about would otherwise each start a search every request).
  // The search runs in slices (the event loop is free between them: a player with no way to their
  // quest froze the game ~0.3 s every few seconds); one at a time per player, the same spot reusing
  // the answer (no way found: for 15 s).
  self.recentRoutes = new WeakMap();
  return {
    busy: label => busy(self, label),
    describeNotes: found => describeNotes(self, found),
    guideCache: self.guideCache,
    guideChanged: mapId => guideChanged(self, mapId),
    guideKey: id => guideKey(self, id),
    guideWriter: self.guideWriter,
    guidesKept: self.guidesKept,
    playerRoute: (session, questId) => playerRoute(self, session, questId),
    questGuide: id => questGuide(self, id),
    reachOf: (...a) => reachOf(self, ...a),
    warmGuides: () => warmGuides(self),
    worldReach: () => worldReach(self),
  };
}

function describeNotes(self, found) {
  return found.notes.map(n => ({
    kind: n.kind,
    at: n.at ?? found.path[n.step],
    text: noteText(n, self.guideNames),
    // For following it step by step: the item a step gets (not a plate's way), and whose drop.
    ...(n.key && n.key < OPENER && ['key', 'loot', 'npc'].includes(n.kind) && !n.opens ? {key: n.key} : {}),
    ...(n.kind === 'loot' && n.monster ? {monster: n.monster} : {}),
    ...(n.kind === 'npc' && n.npc ? {npc: n.npc, ...(n.cost ? {cost: n.cost} : {})} : {}),
    // What a touch plate or lever opens (it shuts again after a while).
    ...(n.kind === 'key' && n.opens
      ? {targets: (n.targets ?? [n.target]).filter(Boolean).map(t => (t.length === 2 ? [n.at[0], ...t] : t))}
      : {}),
    // A door's key (what using it takes from the bag).
    ...(n.kind === 'door' && n.key && n.key < OPENER ? {key: n.key} : {}),
  }));
}

function guideKey(self, id) {
  return `${self.guideAll}:${self.guideRev.get(id) ?? 0}`;
}

async function questGuide(self, id) {
  const {mapVersions, maps, questRoutes, quests, versionOf} = self.ctx;

  const quest = quests.find(q => q.id === id);
  if (!quest) return null;
  const key = guideKey(self, id),
    cached = self.guideCache.get(id);
  if (cached?.key === key) return cached.work;
  const entry = {key, work: null, ready: null, maps: new Set()};
  // What it is made from, taken before the search: an edit during it leaves it stale on disk.
  const basis = guideBase(self),
    versions = new Map(mapVersions),
    everyMap = allMapsHash(self);
  entry.work = (async () => {
    const found = maps.has(self.GUIDE_START.mapId)
      ? await questRoutes.detailAsync(self.GUIDE_START, id, {limit: 2500000})
      : null;
    const steps = found ? buildGuide(found, self.GUIDE_START, self.guideNames) : [];
    const guide = {
      quest: {
        id: quest.id,
        name: quest.name,
        description: quest.description,
        minLevel: quest.minLevel,
        pk: quest.pk,
      },
      found: !!found,
      partial: !!found?.partial,
      needs: found ? guideNeeds(found, self.guideNames) : [],
      steps,
      maps: Object.fromEntries([...new Set(steps.map(s => s.mapId))].map(m => [m, versionOf(m)])),
      raw: found,
    };
    // The maps its way uses, and those its notes send players to for a key (an NPC that trades
    // it, monsters that drop it): an edit to one of them, or deleting it, makes the guide again.
    for (const [m] of found?.path ?? []) entry.maps.add(m);
    for (const n of found?.notes ?? []) for (const s of n.sources ?? []) entry.maps.add(s.mapId);
    entry.saved = {
      id,
      base: basis,
      used: Object.fromEntries([...entry.maps].map(m => [m, versions.get(m) ?? null])),
      allMaps: found ? null : everyMap,
      guide,
    };
    if (self.guideCache.get(id) === entry) {
      entry.ready = guide;
      saveGuidesSoon(self);
    }
    return guide;
  })();
  self.guideCache.set(id, entry);
  return entry.work;
}

function guideBase(self) {
  const {catalog, monsterCatalog, npcCatalog, quests, scriptRuntime} = self.ctx;

  if (self.guideBasis?.all === self.guideAll) return self.guideBasis.hash;
  const h = createHash('sha256').update(self.guideCode).update(JSON.stringify(quests));
  for (const [k, row] of [...scriptRuntime.rows].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
    h.update(`\0${k}\0`).update(row.source ?? '');
  h.update(JSON.stringify([catalog.objects, npcCatalog.npcs, monsterCatalog.monsters]));
  self.guideBasis = {all: self.guideAll, hash: h.digest('hex')};
  return self.guideBasis.hash;
}

function allMapsHash(self) {
  const {maps, versionOf} = self.ctx;

  const h = createHash('sha256');
  for (const id of [...maps.keys()].sort((a, b) => a - b)) h.update(`${id}:${versionOf(id)};`);
  return h.digest('hex');
}

function saveGuidesSoon(self) {
  return self.guideWriter.soon();
}

function loadGuides(self) {
  const {quests, versionOf} = self.ctx;

  if (!self.guideFile) return 0;
  let data;
  try {
    data = JSON.parse(readFileSync(self.guideFile, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Quest guides on disk not used:', error.message);
    return 0;
  }
  if (data?.version !== self.GUIDE_RULES || !Array.isArray(data.guides)) return 0;
  const base = guideBase(self);
  let everyMap = null,
    kept = 0;
  for (const saved of data.guides) {
    if (!quests.some(q => q.id === saved?.id) || saved.base !== base || !saved.guide) continue;
    if (!Object.entries(saved.used ?? {}).every(([m, v]) => versionOf(Number(m)) === v)) continue;
    if (saved.allMaps !== null && saved.allMaps !== (everyMap ??= allMapsHash(self))) continue;
    const guide = saved.guide;
    self.guideCache.set(saved.id, {
      key: guideKey(self, saved.id),
      work: Promise.resolve(guide),
      ready: guide,
      maps: new Set(Object.keys(saved.used).map(Number)),
      saved,
    });
    kept++;
  }
  return kept;
}

// Performance tracing (game/live/perf.mjs): the work running now (a label), slow work, and any
// freeze of the event loop over 100 ms with what was running; the dashboard shows them.
function busy(self, label) {
  const {perf} = self.ctx;
  return perf.busy(label);
}

function warmGuides(self) {
  const {quests} = self.ctx;

  if (self.warming) return;
  self.warming = (async () => {
    try {
      for (let again = true; again;) {
        again = false;
        for (const q of [...quests]) {
          const before = guideKey(self, q.id);
          busy(self, `quest guide ${q.id}`);
          await questGuide(self, q.id);
          if (guideKey(self, q.id) !== before) again = true;
        }
      }
    } catch (error) {
      console.error(error);
    } finally {
      self.warming = null;
    }
  })();
}

function warmSoon(self) {
  const {warmQuestGuides} = self.ctx;

  if (!warmQuestGuides) return;
  clearTimeout(self.warmTimer);
  self.warmTimer = setTimeout((...a) => warmGuides(self, ...a), 20000);
  self.warmTimer.unref?.();
}

function guideChanged(self, mapId) {
  const {quests} = self.ctx;

  self.reachRev++;
  if (mapId === undefined) self.guideAll++;
  else
    for (const q of quests) {
      const e = self.guideCache.get(q.id);
      if (!e?.ready?.raw || e.maps.has(mapId)) self.guideRev.set(q.id, (self.guideRev.get(q.id) ?? 0) + 1);
    }
  warmSoon(self);
}

function worldReach(self) {
  const {questRoutes} = self.ctx;

  if (self.reachWork?.rev === self.reachRev) return self.reachWork.work;
  const rev = self.reachRev,
    entry = {rev, work: null};
  entry.work = (async () => {
    busy(self, 'map reach (inspector)');
    const run = questRoutes.reach(self.GUIDE_START);
    let r = run.next();
    while (!r.done) {
      await new Promise(f => setImmediate(f));
      r = run.next();
    }
    return r.value;
  })();
  entry.work.catch(() => {
    if (self.reachWork === entry) self.reachWork = null;
  });
  self.reachWork = entry;
  return entry.work;
}

function reachOf(self, id, {level, first, links}) {
  const {maps} = self.ctx;

  const name = m => self.guideNames.map(m);
  // The way from Crendale: the first way into each map, back to the start.
  const chain = [];
  for (
    let m = id, seen = new Set();
    m !== self.GUIDE_START.mapId && first.has(m) && !seen.has(m) && chain.length < 60;
  ) {
    seen.add(m);
    const f = first.get(m);
    chain.unshift({kind: f.kind, from: f.from, fromName: name(f.from[0]), to: f.to, toName: name(m)});
    m = f.from[0];
  }
  const groups = new Map();
  for (const l of links.get(id) ?? []) {
    const k = `${l.from[0]}:${l.kind}:${l.level}:${l.dir ?? ''}`;
    const g =
      groups.get(k) ??
      groups
        .set(k, {
          kind: l.kind,
          map: l.from[0],
          mapName: name(l.from[0]),
          level: l.level,
          dir: l.dir ?? null,
          count: 0,
          at: [],
          to: [l.to[1], l.to[2]],
          monster: l.monster ? self.guideNames.monster(l.monster) : null,
          requires:
            l.requires && (l.requires.level || l.requires.objects?.length)
              ? {level: l.requires.level, objects: l.requires.objects.map(o => self.guideNames.object(o))}
              : null,
        })
        .get(k);
    g.count++;
    if (g.at.length < 8) g.at.push([l.from[1], l.from[2]]);
  }
  const rank = v => (v === 1 ? 0 : v === 2 ? 1 : 2);
  const ways = [...groups.values()].sort((a, b) => rank(a.level) - rank(b.level) || a.map - b.map);
  return {
    id,
    name: name(id),
    start: {
      mapId: self.GUIDE_START.mapId,
      x: self.GUIDE_START.x,
      y: self.GUIDE_START.y,
      name: name(self.GUIDE_START.mapId),
    },
    status: id === self.GUIDE_START.mapId ? 1 : (level.get(id) ?? 0),
    totals: {
      maps: maps.size,
      onFoot: [...level.values()].filter(v => v === 1).length,
      locked: [...level.values()].filter(v => v === 2).length,
    },
    chain,
    ways: ways.slice(0, 300),
    more: Math.max(0, ways.length - 300),
  };
}

async function playerRoute(self, session, questId) {
  const s0 = session.state,
    keyNow = `${questId}:${s0.mapId}:${s0.x}:${s0.y}:${self.reachRev}:${guideKey(self, questId)}`,
    last = self.recentRoutes.get(session);
  if (last && last.key === keyNow && (last.pending || Date.now() - last.at < (last.route ? 1000 : 15000)))
    return last.pending ?? last.route;
  const entry = {key: keyNow, at: Date.now(), route: null, pending: null};
  self.recentRoutes.set(session, entry);
  entry.pending = playerRouteFresh(self, session, questId)
    .then(route => {
      entry.route = route;
      entry.at = Date.now();
      return route;
    })
    .finally(() => {
      entry.pending = null;
    });
  return entry.pending;
}

async function playerRouteFresh(self, session, questId) {
  const {questRoutes} = self.ctx;

  busy(self, `quest route ${questId} for ${session.name}`);
  const s = session.state,
    from = {mapId: s.mapId, x: s.x, y: s.y},
    keys = [...new Set((session.inventory?.items ?? []).map(i => i.objectId))];
  const e = self.guideCache.get(questId),
    raw = e?.key === guideKey(self, questId) ? e.ready?.raw : null;
  if (raw) {
    const full = [[self.GUIDE_START.mapId, self.GUIDE_START.x, self.GUIDE_START.y], ...raw.path],
      last = new Map();
    full.forEach(([m, x, y], i) => last.set(`${m}:${x}:${y}`, i));
    const rest = j => ({path: full.slice(j + 1), notes: raw.notes.filter(n => n.step + 1 > j)});
    // The rest of the guide assumes everything before it was picked up. A player who went on
    // without something (a key, or what an NPC trade takes) is planned for afresh from where
    // they are with what they carry, which goes back for it.
    const held = new Set(keys),
      carries = r => {
        const got = new Set(held);
        for (const n of r.notes) {
          // A door needs its key in the bag (a plate or lever's way, keys from OPENER up, doesn't).
          if (['locked', 'door'].includes(n.kind) && n.key && n.key < OPENER && !got.has(n.key)) return false;
          if (n.kind === 'npc' && n.cost && !got.has(n.cost) && !held.has(n.key)) return false;
          if (['key', 'loot', 'npc'].includes(n.kind) && n.key) got.add(n.key);
        }
        return true;
      };
    // Nor if a touch plate or lever before the player's place opens something still ahead
    // (its way shuts again: a player warped back in front of the Underground door by the maze
    // was sent through it, shut, with no word of the plate). Planned afresh, the plate is in it.
    const opensAhead = j => {
      const ahead = new Set(full.slice(j + 1).map(p => p.join(':')));
      return raw.notes.some(
        n =>
          n.kind === 'key' &&
          n.opens &&
          n.step + 1 <= j &&
          (n.targets ?? [n.target]).some(
            t => t && ahead.has((t.length === 2 ? [n.at[0], ...t] : t).join(':')),
          ),
      );
    };
    const here = last.get(`${from.mapId}:${from.x}:${from.y}`);
    if (here !== undefined && carries(rest(here)) && !opensAhead(here)) return {...rest(here), end: raw.end};
    const ends = [...last].map(([k, i]) => {
      const [mapId, x, y] = k.split(':').map(Number);
      return {mapId, x, y, i};
    });
    const join = await questRoutes.detailAsync(from, questId, {
      keys,
      ends,
      limit: 150000,
      rounds: 4,
      replan: false,
    });
    if (join && !opensAhead(join.end.i)) {
      const j = join.end.i,
        r = rest(j);
      if (carries({notes: [...join.notes, ...r.notes]}))
        return {path: [...join.path, ...r.path], notes: [...join.notes, ...r.notes], end: raw.end};
    }
  }
  return questRoutes.detailAsync(from, questId, {keys, limit: 150000, rounds: 4, replan: false});
}
