// Quest guides: worked out in the background, kept on disk between runs, and each player's route
// to their waypoint (searched in slices so the game keeps running).
import path from 'node:path';
import {FileWriter} from './files.mjs';
import {ROOT} from './common.mjs';
import {createHash} from 'node:crypto';
import {noteText, buildGuide, needs as guideNeeds} from '../game/quests/guide.mjs';
import {readFileSync} from 'node:fs';
import {zoneAt} from '../game/world/map.mjs';

// Called once by createServer (server.mjs); returns what the rest of the server uses.
export function setupGuides(ctx) {
  const {
    catalog,
    inventoryEngine,
    mapVersions,
    maps,
    monsterCatalog,
    npcCatalog,
    perf,
    questRoutes,
    quests,
    saveFile,
    scriptRuntime,
    versionOf,
    warmQuestGuides,
  } = ctx;
  const guideNames = {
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
          for (const {monster} of sp.monsters ?? []) if (monster) found.add(guideNames.monster(monster));
      return [...found].slice(0, 6);
    },
  };
  const describeNotes = found =>
    found.notes.map(n => ({kind: n.kind, at: n.at ?? found.path[n.step], text: noteText(n, guideNames)}));
  const GUIDE_START = {mapId: 1, x: 125, y: 89};
  // Per quest: a revision (bumped when an edit may change its way) and the guide for it.
  const guideRev = new Map(),
    guideCache = new Map();
  let guideAll = 0;
  const guideKey = id => `${guideAll}:${guideRev.get(id) ?? 0}`;
  async function questGuide(id) {
    const quest = quests.find(q => q.id === id);
    if (!quest) return null;
    const key = guideKey(id),
      cached = guideCache.get(id);
    if (cached?.key === key) return cached.work;
    const entry = {key, work: null, ready: null, maps: new Set()};
    // What it is made from, taken before the search: an edit during it leaves it stale on disk.
    const basis = guideBase(),
      versions = new Map(mapVersions),
      everyMap = allMapsHash();
    entry.work = (async () => {
      const found = maps.has(GUIDE_START.mapId)
        ? await questRoutes.detailAsync(GUIDE_START, id, {limit: 2500000})
        : null;
      const steps = found ? buildGuide(found, GUIDE_START, guideNames) : [];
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
        needs: found ? guideNeeds(found, guideNames) : [],
        steps,
        maps: Object.fromEntries([...new Set(steps.map(s => s.mapId))].map(m => [m, versionOf(m)])),
        raw: found,
      };
      // The maps its way uses: an edit to one of them makes the guide again.
      for (const [m] of found?.path ?? []) entry.maps.add(m);
      entry.saved = {
        id,
        base: basis,
        used: Object.fromEntries([...entry.maps].map(m => [m, versions.get(m) ?? null])),
        allMaps: found ? null : everyMap,
        guide,
      };
      if (guideCache.get(id) === entry) {
        entry.ready = guide;
        saveGuidesSoon();
      }
      return guide;
    })();
    guideCache.set(id, entry);
    return entry.work;
  }
  // The guides are kept on disk (<save>-guides.json) so a restart uses them as they were. Each is
  // kept with what it was made from: the route and guide code, the quests, scripts, objects, NPCs
  // and monsters, and the versions of the maps its way crosses (every map, for a quest with no
  // way yet). At start a guide is used again only when all of that is unchanged; an edit while
  // the server runs makes it again as before, and the new one replaces it on disk.
  const guideFile = saveFile ? saveFile.replace(/\.json$/, '-guides.json') : null;
  const GUIDE_CODE = createHash('sha256').update(JSON.stringify(GUIDE_START));
  for (const f of ['game/quests/quests.mjs', 'game/quests/guide.mjs'])
    GUIDE_CODE.update(readFileSync(path.join(ROOT, f)));
  const guideCode = GUIDE_CODE.digest('hex');
  let guideBasis = null;
  function guideBase() {
    if (guideBasis?.all === guideAll) return guideBasis.hash;
    const h = createHash('sha256').update(guideCode).update(JSON.stringify(quests));
    for (const [k, row] of [...scriptRuntime.rows].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      h.update(`\0${k}\0`).update(row.source ?? '');
    h.update(JSON.stringify([catalog.objects, npcCatalog.npcs, monsterCatalog.monsters]));
    guideBasis = {all: guideAll, hash: h.digest('hex')};
    return guideBasis.hash;
  }
  function allMapsHash() {
    const h = createHash('sha256');
    for (const id of [...maps.keys()].sort((a, b) => a - b)) h.update(`${id}:${versionOf(id)};`);
    return h.digest('hex');
  }
  // Written on the thread pool a second after a guide is worked out (one write for a burst).
  const guideWriter = new FileWriter(
    guideFile,
    () => {
      const out = [];
      for (const q of quests) {
        const e = guideCache.get(q.id);
        if (e?.ready && e.saved) out.push(e.saved);
      }
      return JSON.stringify({version: GUIDE_RULES, guides: out});
    },
    {label: 'the quest guides'},
  );
  const saveGuidesSoon = () => guideWriter.soon();
  // The guides' routing rules: saved guides made under other rules are worked out again.
  // (2: key doors need an object of type Key; guild-only script tiles are no way through.)
  const GUIDE_RULES = 3; // 3: town gates with only the full-health rule for guild members are open
  function loadGuides() {
    if (!guideFile) return 0;
    let data;
    try {
      data = JSON.parse(readFileSync(guideFile, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') console.error('Quest guides on disk not used:', error.message);
      return 0;
    }
    if (data?.version !== GUIDE_RULES || !Array.isArray(data.guides)) return 0;
    const base = guideBase();
    let everyMap = null,
      kept = 0;
    for (const saved of data.guides) {
      if (!quests.some(q => q.id === saved?.id) || saved.base !== base || !saved.guide) continue;
      if (!Object.entries(saved.used ?? {}).every(([m, v]) => versionOf(Number(m)) === v)) continue;
      if (saved.allMaps !== null && saved.allMaps !== (everyMap ??= allMapsHash())) continue;
      const guide = saved.guide;
      guideCache.set(saved.id, {
        key: guideKey(saved.id),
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
  const busy = label => perf.busy(label);
  let warming = null;
  function warmGuides() {
    if (warming) return;
    warming = (async () => {
      try {
        for (let again = true; again;) {
          again = false;
          for (const q of [...quests]) {
            const before = guideKey(q.id);
            busy(`quest guide ${q.id}`);
            await questGuide(q.id);
            if (guideKey(q.id) !== before) again = true;
          }
        }
      } catch (error) {
        console.error(error);
      } finally {
        warming = null;
      }
    })();
  }
  // After edits the guides are worked out again once the editing pauses (20 s).
  let warmTimer = null;
  const warmSoon = () => {
    if (!warmQuestGuides) return;
    clearTimeout(warmTimer);
    warmTimer = setTimeout(warmGuides, 20000);
    warmTimer.unref?.();
  };
  // A map edit redoes the guides whose way uses that map (and any without a way yet); a script
  // or quest edit, all of them (scripts decide where quests end and where tiles lead).
  let reachRev = 0;
  const guideChanged = mapId => {
    reachRev++;
    if (mapId === undefined) guideAll++;
    else
      for (const q of quests) {
        const e = guideCache.get(q.id);
        if (!e?.ready?.raw || e.maps.has(mapId)) guideRev.set(q.id, (guideRev.get(q.id) ?? 0) + 1);
      }
    warmSoon();
  };
  const guidesKept = loadGuides();
  if (guidesKept) console.log(`Quest guides: ${guidesKept} of ${quests.length} kept from the last run.`);
  // Which maps can be reached from the centre of Crendale, and the ways into each (the
  // inspector's "Reachable from"): worked out once and again after an edit, in slices.
  let reachWork = null;
  function worldReach() {
    if (reachWork?.rev === reachRev) return reachWork.work;
    const rev = reachRev,
      entry = {rev, work: null};
    entry.work = (async () => {
      busy('map reach (inspector)');
      const run = questRoutes.reach(GUIDE_START);
      let r = run.next();
      while (!r.done) {
        await new Promise(f => setImmediate(f));
        r = run.next();
      }
      return r.value;
    })();
    entry.work.catch(() => {
      if (reachWork === entry) reachWork = null;
    });
    reachWork = entry;
    return entry.work;
  }
  function reachOf(id, {level, first, links}) {
    const name = m => guideNames.map(m);
    // The way from Crendale: the first way into each map, back to the start.
    const chain = [];
    for (
      let m = id, seen = new Set();
      m !== GUIDE_START.mapId && first.has(m) && !seen.has(m) && chain.length < 60;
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
            monster: l.monster ? guideNames.monster(l.monster) : null,
            requires:
              l.requires && (l.requires.level || l.requires.objects?.length)
                ? {level: l.requires.level, objects: l.requires.objects.map(o => guideNames.object(o))}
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
      start: {mapId: GUIDE_START.mapId, x: GUIDE_START.x, y: GUIDE_START.y, name: name(GUIDE_START.mapId)},
      status: id === GUIDE_START.mapId ? 1 : (level.get(id) ?? 0),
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
  // The player's way: the rest of the quest's way when they stand on it; otherwise a short search
  // to the nearest point of it, then the rest; a full (capped) search only when there is no
  // way worked out yet or it can't be joined.
  // A route asked for again within a second from the same spot is the same answer (many players
  // with waypoints walking about would otherwise each start a search every request).
  // The search runs in slices (the event loop is free between them: a player with no way to their
  // quest froze the game ~0.3 s every few seconds); one at a time per player, the same spot reusing
  // the answer (no way found: for 15 s).
  const recentRoutes = new WeakMap();
  async function playerRoute(session, questId) {
    const s0 = session.state,
      keyNow = `${questId}:${s0.mapId}:${s0.x}:${s0.y}:${reachRev}:${guideKey(questId)}`,
      last = recentRoutes.get(session);
    if (last && last.key === keyNow && (last.pending || Date.now() - last.at < (last.route ? 1000 : 15000)))
      return last.pending ?? last.route;
    const entry = {key: keyNow, at: Date.now(), route: null, pending: null};
    recentRoutes.set(session, entry);
    entry.pending = playerRouteFresh(session, questId)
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
  async function playerRouteFresh(session, questId) {
    busy(`quest route ${questId} for ${session.name}`);
    const s = session.state,
      from = {mapId: s.mapId, x: s.x, y: s.y},
      keys = [...new Set((session.inventory?.items ?? []).map(i => i.objectId))];
    const e = guideCache.get(questId),
      raw = e?.key === guideKey(questId) ? e.ready?.raw : null;
    if (raw) {
      const full = [[GUIDE_START.mapId, GUIDE_START.x, GUIDE_START.y], ...raw.path],
        last = new Map();
      full.forEach(([m, x, y], i) => last.set(`${m}:${x}:${y}`, i));
      const rest = j => ({path: full.slice(j + 1), notes: raw.notes.filter(n => n.step + 1 > j)});
      const here = last.get(`${from.mapId}:${from.x}:${from.y}`);
      if (here !== undefined) return {...rest(here), end: raw.end};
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
      if (join) {
        const j = join.end.i,
          r = rest(j);
        return {path: [...join.path, ...r.path], notes: [...join.notes, ...r.notes], end: raw.end};
      }
    }
    return questRoutes.detailAsync(from, questId, {keys, limit: 150000, rounds: 4, replan: false});
  }
  return {
    busy,
    describeNotes,
    guideCache,
    guideChanged,
    guideKey,
    guideWriter,
    guidesKept,
    playerRoute,
    questGuide,
    reachOf,
    warmGuides,
    worldReach,
  };
}
