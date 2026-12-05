import http from 'node:http';
import {randomUUID, createHash} from 'node:crypto';
import {Reports} from './game/reports/reports.mjs';
import {PerfTrace} from './game/live/perf.mjs';
import {readFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {gzip as gzipAsync, brotliCompress, constants as zlibConstants} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {ROOT, PUBLIC, body, acceptsBr, HttpError} from './server/common.mjs';
import path from 'node:path';
import {QuestRoutes} from './game/quests/quests.mjs';
import {Appearance} from './game/players/appearance.mjs';
import {CharacterIdentity} from './game/players/identity.mjs';
import {PrivateTells} from './game/chat/tells.mjs';
import {MapChat} from './game/chat/public.mjs';
import {ChatSystem} from './game/chat/public.mjs';
import {GuildChatSystem} from './game/chat/public.mjs';
import {GuildService} from './game/guilds/guilds.mjs';
import {ContentStore, overlay} from './game/editor/content.mjs';
import {MapTable} from './game/world/map-table.mjs';
import {expandMap, packMap} from './game/world/map.mjs';
import {checkScript} from './game/scripting/check.mjs';
import {infoRoutes} from './server/routes/info.mjs';
import {accountRoutes} from './server/routes/account.mjs';
import {inspectorRoutes} from './server/routes/inspector.mjs';
import {gameRoutes} from './server/routes/game.mjs';
import {staticRoutes} from './server/routes/static.mjs';
import {NEXT, bindings} from './server/context.mjs';
import {setupGuides} from './server/guides.mjs';
import {setupClock} from './server/clock.mjs';
import {setupContent} from './server/content.mjs';
import {setupEvents} from './server/events.mjs';
import {setupPersistence} from './server/persistence.mjs';
import {setupViews} from './server/views.mjs';
import {setupWorldOptions} from './server/world-options.mjs';
import {setupParties} from './server/parties.mjs';
import {setupPlayers} from './server/players.mjs';
import {setupLive} from './server/live.mjs';
import {setupStaticFiles} from './server/static-files.mjs';
import {PlayerPrefs} from './server/prefs.mjs';
import {RateLimit} from './server/limits.mjs';

export async function createServer({
  warmQuestGuides = false,
  saveFile = null,
  publicRoot = path.join(ROOT, 'public'),
  random = () => Math.random(),
  testGrants = false,
  devJump = false,
  exposeInternals = false,
  joinGame = true,
  admins = {},
  reconnectGrace = 5000,
  trustProxy = false,
} = {}) {
  // The server's own bindings, for its modules (server/*.mjs): read live, lets also written.
  const ctx = bindings({
    BUILD: () => BUILD,
    KEYWORDS: () => KEYWORDS,
    PREFS_MAX: () => PREFS_MAX,
    PUBLIC_URL: () => PUBLIC_URL,
    SharedGuilds: () => SharedGuilds,
    admins: () => admins,
    advanceSession: () => advanceSession,
    affixes: () => affixes,
    appearance: () => appearance,
    applyClock: () => applyClock,
    applyContent: () => applyContent,
    applyScript: () => applyScript,
    backupList: () => backupList,
    bankEngine: () => bankEngine,
    bounties: () => bounties,
    busy: () => busy,
    catalog: () => catalog,
    characterConfig: () => characterConfig,
    charactersEngine: () => charactersEngine,
    chatSystem: () => chatSystem,
    clampLevel: () => clampLevel,
    clientIp: () => clientIp,
    clockEpoch: [() => clockEpoch, v => (clockEpoch = v)],
    combatEngine: () => combatEngine,
    commandSerial: [() => commandSerial, v => (commandSerial = v)],
    commit: () => commit,
    contentEdits: () => contentEdits,
    contentKey: () => contentKey,
    contentList: () => contentList,
    contentStore: () => contentStore,
    createdCharacters: () => createdCharacters,
    describeNotes: () => describeNotes,
    devJump: () => devJump,
    durabilityText: () => durabilityText,
    enterGame: () => enterGame,
    exposeInternals: () => exposeInternals,
    extendedCatalog: () => extendedCatalog,
    getSession: () => getSession,
    greeting: () => greeting,
    groundItems: () => groundItems,
    guideCache: () => guideCache,
    guideChanged: () => guideChanged,
    guideKey: () => guideKey,
    guildChat: () => guildChat,
    guildService: () => guildService,
    guildVaultAction: () => guildVaultAction,
    guildVaultView: () => guildVaultView,
    halls: () => halls,
    hourAt: () => hourAt,
    hourFor: () => hourFor,
    identity: () => identity,
    index: () => index,
    inspectorContent: () => inspectorContent,
    inventoryEngine: () => inventoryEngine,
    itemSourceCache: [() => itemSourceCache, v => (itemSourceCache = v)],
    itemSources: () => itemSources,
    joinGame: () => joinGame,
    keys: () => keys,
    landmarkCache: () => landmarkCache,
    lastKilled: () => lastKilled,
    lastMinute: [() => lastMinute, v => (lastMinute = v)],
    leaveGame: () => leaveGame,
    legacy: () => legacy,
    liveRuntime: [() => liveRuntime, v => (liveRuntime = v)],
    logItem: () => logItem,
    loginFailures: () => loginFailures,
    mapBody: () => mapBody,
    mapChat: () => mapChat,
    mapEdits: [() => mapEdits, v => (mapEdits = v)],
    mapHash: () => mapHash,
    mapTexts: () => mapTexts,
    mapVersions: () => mapVersions,
    maps: () => maps,
    mapsVersion: () => mapsVersion,
    monsterCatalog: () => monsterCatalog,
    monsterHomes: [() => monsterHomes, v => (monsterHomes = v)],
    monsterRates: [() => monsterRates, v => (monsterRates = v)],
    npcCatalog: () => npcCatalog,
    npcDef: () => npcDef,
    npcGreeting: () => npcGreeting,
    npcTalk: () => npcTalk,
    objects: () => objects,
    originalRecord: () => originalRecord,
    originalScripts: () => originalScripts,
    otherSlots: () => otherSlots,
    parties: () => parties,
    perf: () => perf,
    placeOf: () => placeOf,
    playerMovementStep: () => playerMovementStep,
    playerRoute: () => playerRoute,
    prefs: () => prefs,
    presentHooks: () => presentHooks,
    privateTells: () => privateTells,
    projectiles: () => projectiles,
    publicBundle: () => publicBundle,
    questGuide: () => questGuide,
    questRoutes: () => questRoutes,
    quests: () => quests,
    questsVersion: [() => questsVersion, v => (questsVersion = v)],
    randomDraws: [() => randomDraws, v => (randomDraws = v)],
    randomReplay: () => randomReplay,
    reachOf: () => reachOf,
    reconnectGrace: () => reconnectGrace,
    recoveries: () => recoveries,
    regeneration: () => regeneration,
    registrations: () => registrations,
    repairs: () => repairs,
    reports: () => reports,
    requestBudget: () => requestBudget,
    revision: [() => revision, v => (revision = v)],
    rewardCache: [() => rewardCache, v => (rewardCache = v)],
    rewardsFor: () => rewardsFor,
    rng: () => rng,
    runLiveHook: () => runLiveHook,
    runMinuteTimer: () => runMinuteTimer,
    saveContent: () => saveContent,
    saveFile: () => saveFile,
    saveWorldNow: () => saveWorldNow,
    saveWorldOptions: () => saveWorldOptions,
    scriptCheckOptions: () => scriptCheckOptions,
    scriptLight: [() => scriptLight, v => (scriptLight = v)],
    scriptRuntime: () => scriptRuntime,
    scriptSource: () => scriptSource,
    sessions: () => sessions,
    setClock: () => setClock,
    setWorldOption: () => setWorldOption,
    sharedAccounts: () => sharedAccounts,
    shops: () => shops,
    skillsEngine: () => skillsEngine,
    snapshot: () => snapshot,
    spells: () => spells,
    staffLog: () => staffLog,
    startCharacter: () => startCharacter,
    staticEntry: () => staticEntry,
    store: () => store,
    streamTickets: () => streamTickets,
    stripRuntime: () => stripRuntime,
    testGrants: () => testGrants,
    toWorld: () => toWorld,
    trustProxy: () => trustProxy,
    useObject: () => useObject,
    validMagic: () => validMagic,
    validSkills: () => validSkills,
    versionOf: () => versionOf,
    warmQuestGuides: () => warmQuestGuides,
    withHook: () => withHook,
    world: () => world,
    worldClock: () => worldClock,
    worldData: () => worldData,
    worldDay: [() => worldDay, v => (worldDay = v)],
    worldDefaults: () => worldDefaults,
    worldEpoch: () => worldEpoch,
    worldEvents: () => worldEvents,
    worldOptions: () => worldOptions,
    worldReach: () => worldReach,
    worldSaveInterval: [() => worldSaveInterval, v => (worldSaveInterval = v)],
  });

  // The client's address. Behind a reverse proxy on this machine (Apache in front, the
  // game on 127.0.0.1) every request comes from loopback: with trustProxy, a loopback
  // request's address is the last X-Forwarded-For entry, the one the proxy added (a
  // client cannot forge it; earlier entries can be). Used for login throttling and IP bans.
  const clientIp = req => {
    const socket = String(req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
    if (!trustProxy || !['127.0.0.1', '::1'].includes(socket)) return socket;
    const forwarded = String(req.headers['x-forwarded-for'] ?? '')
      .split(',')
      .map(a => a.trim())
      .filter(Boolean)
      .at(-1);
    return forwarded && /^[0-9a-fA-F.:]{2,45}$/.test(forwarded) ? forwarded.replace(/^::ffff:/, '') : socket;
  };
  const streamTickets = new Map();
  let liveRuntime = null,
    revision = 0,
    commandSerial = 0,
    worldDay = null,
    lastMinute = Date.now();
  const worldEpoch = randomUUID();
  let worldSaveInterval = null;
  const randomReplay = [];
  let randomDraws = null;
  const rng = () => {
    const value = randomReplay.length ? randomReplay.shift() : random();
    randomDraws?.push(value);
    return value;
  };
  // Freeze the public bundle per process so candidate edits cannot mix new
  // HTML/modules with the API of a still-running older build.
  const publicBundle = new Map(
    await Promise.all(
      [...PUBLIC].map(async ([route, [file]]) => [
        route,
        await readFile(path.join(publicRoot, path.relative('public', file))),
      ]),
    ),
  );
  const {World, playerMovementStep} = await import('./game/world/movement.mjs');
  const {SessionStore} = await import('./game/accounts/sessions.mjs');
  const {Inventory} = await import('./game/items/inventory.mjs');
  const {GroundItems} = await import('./game/items/ground-rules.mjs');
  const {SharedGuilds} = await import('./game/guilds/state.mjs');
  const {SharedAccounts} = await import('./game/accounts/accounts.mjs');
  const {Shops} = await import('./game/npcs/shops.mjs');
  const {Bank} = await import('./game/npcs/bank.mjs');
  // Staff edits from /inspector are an overlay on the exported data (see game/editor/content.mjs).
  const perf = new PerfTrace();
  perf.start();
  console.log(`[start] ${new Date().toISOString()} server starting`);
  const contentStore = new ContentStore(saveFile ? saveFile.replace(/\.json$/, '-content.json') : null);
  {
    const save = contentStore.save.bind(contentStore);
    contentStore.save = (...a) => perf.timed('save world content (maps, scripts...)', () => save(...a));
  }
  const contentEdits = contentStore.load();
  const catalog = JSON.parse(await readFile(path.join(ROOT, 'data/game/catalog.json'), 'utf8'));
  overlay(catalog.objects, contentEdits.objects);
  const extendedCatalog = JSON.parse(
    await readFile(path.join(ROOT, 'data/game/extended-catalog.json'), 'utf8'),
  );
  for (const [kind, table] of [
    ['magic', 'Magic'],
    ['prefix', 'Prefix'],
    ['suffix', 'Suffix'],
  ])
    overlay(extendedCatalog.tables[table], contentEdits[kind], 'Number');

  const consumablePolicy = JSON.parse(
    await readFile(path.join(ROOT, 'data/game/consumable-policy.json'), 'utf8'),
  );
  const hookPolicy = JSON.parse(await readFile(path.join(ROOT, 'data/game/hook-policy.json'), 'utf8'));
  // Original script hooks present in the private corpus (GETOBJ/DROPOBJ/USEOBJ/…).
  const presentHooks = new Set(hookPolicy.present.map(n => n.toUpperCase()));
  // Hook adapter for the item engines (inventory, shops, ground): each hook runs
  // as the acting player through runLiveHook, with the original Parameter() list.
  const hooks = {
    present: presentHooks,
    run(name, context = {}) {
      name = String(name).toUpperCase();
      if (!presentHooks.has(name) || !context.session) return {ok: true, message: ''};
      const r = runLiveHook(
        context.session,
        name,
        context.params ?? (name.startsWith('GETOBJ') ? [context.value ?? 0] : []),
      );
      if (r.error)
        return {
          ok: false,
          message: 'That object’s script stopped with an error; staff can see it in the server log.',
        };
      return {ok: r.value === 0, message: r.notices.map(n => n.text).join('\n'), notices: r.notices};
    },
  };
  const {Affixes} = await import('./game/items/affixes.mjs');
  const affixes = new Affixes(structuredClone(extendedCatalog));
  const inventoryEngine = new Inventory(catalog, consumablePolicy, hooks, affixes);
  const groundItems = new GroundItems(catalog, {rng, hooks, affixes, resetTime: hookPolicy.objectResetTime});
  const npcCatalog = JSON.parse(await readFile(path.join(ROOT, 'data/game/npcs.json'), 'utf8'));
  // A deleted NPC ({deleted:true, name}) is left out of the catalog (the inspector's Delete).
  overlay(
    npcCatalog.npcs,
    Object.fromEntries(Object.entries(contentEdits.npcs).filter(([, r]) => !r?.deleted)),
  );
  {
    const gone = new Set(
      Object.entries(contentEdits.npcs)
        .filter(([, r]) => r?.deleted)
        .map(([id]) => Number(id)),
    );
    if (gone.size) npcCatalog.npcs.splice(0, Infinity, ...npcCatalog.npcs.filter(n => !gone.has(n.id)));
  }
  const shops = new Shops(npcCatalog, catalog, {hooks});
  const bankEngine = new Bank(npcCatalog, catalog, affixes, hooks);
  const {Repairs} = await import('./game/npcs/repairs.mjs');
  const repairs = new Repairs(npcCatalog, catalog, {bank: bankEngine});
  const index = JSON.parse(await readFile(path.join(ROOT, 'data/game/maps/index.json'), 'utf8'));
  // World maps (docs/world-merge.md): the original maps stitched by tools/stitch_world.mjs.
  // legacy.json maps each original map number to its world map and block offset; the
  // numbers merged into a bigger map are no longer maps of their own.
  const legacy = JSON.parse(await readFile(path.join(ROOT, 'data/game/legacy.json'), 'utf8')).maps;
  const retired = new Map(
    Object.entries(legacy)
      .filter(([old, at]) => Number(old) !== at.map)
      .map(([old, at]) => [Number(old), at]),
  );
  // Every map number 1–3000 exists; unsaved numbers are blank maps (game/world/map-table.mjs).
  const maps = new MapTable(
    await Promise.all(
      index.map(async entry => [
        entry.id,
        expandMap(
          JSON.parse(
            await readFile(
              path.join(ROOT, `data/game/maps/map_${String(entry.id).padStart(4, '0')}.json`),
              'utf8',
            ),
          ),
        ),
      ]),
    ),
    {retired},
  );
  if (maps.size !== index.length) throw new Error('Duplicate map IDs.');
  for (const [id, edited] of Object.entries(contentEdits.maps)) {
    // Inspector edits are stored compactly; edits from before the world merge (12x12
    // original-format maps) no longer apply and are ignored.
    const n = Number(id);
    // A deleted map ({deleted:true, name}): its number is blank, as if never saved.
    if (edited?.deleted === true) {
      maps.delete(n);
      const at = index.findIndex(e => e.id === n);
      if (at >= 0) index.splice(at, 1);
      continue;
    }
    if (!Array.isArray(edited?.chunks)) {
      console.error(`Map ${id} edit predates the world merge; ignored.`);
      continue;
    }
    maps.set(n, expandMap(edited));
    const entry = {
      id: n,
      name: edited.name,
      width: edited.width,
      height: edited.height,
      sources: edited.chunks.map(c => c.source ?? 0),
      sha256: edited.sha256 ?? null,
    };
    const at = index.findIndex(e => e.id === n);
    if (at >= 0) index[at] = entry;
    else {
      index.push(entry);
      index.sort((a, b) => a.id - b.id);
    }
  }
  // An original position (map, x, y) in world coordinates; unchanged if the map is not an original one.
  const toWorld = p => {
    const at = legacy[p.mapId];
    if (at && p.mapId !== undefined) {
      p.mapId = at.map;
      p.x += at.x;
      p.y += at.y;
    }
    return p;
  };
  // A map's version: the hash of its compact text (what players download), kept with that text
  // so the download needn't make it again (hashing the expanded map took ~30 ms on the world map).
  const mapTexts = new Map();
  // keep: hold the text for the download (an edited map, fetched by everyone at once); at startup
  // only the hashes are kept (the texts of all 451 maps were held, most never asked for).
  const mapHash = (map, keep = true) => {
    const text = JSON.stringify(packMap(map)),
      hash = createHash('sha256').update(text).digest('hex');
    if (keep) mapTexts.set(hash, text);
    return hash;
  };
  const mapVersions = new Map([...maps].map(([id, map]) => [id, mapHash(map, false)]));
  // Bumped by every map edit; the minimap's NPC marks (/api/landmarks) are kept until it changes.
  const landmarkCache = new Map();
  let mapEdits = 0;
  const mapsVersion = () => mapEdits;
  // NPC definitions by number (rebuilt after an NPC edit, which bumps mapEdits): every view
  // looked each NPC in sight up by searching the whole list.
  let npcIndex = null,
    npcIndexAt = -1;
  const npcDef = id => {
    if (npcIndexAt !== mapEdits || !npcIndex || npcIndex.size !== npcCatalog.npcs.length) {
      npcIndex = new Map(npcCatalog.npcs.map(n => [n.id, n]));
      npcIndexAt = mapEdits;
    }
    return npcIndex.get(id);
  };
  // Blank maps get their version the first time a player is there.
  const versionOf = id => {
    if (!mapVersions.has(id) && maps.has(id)) mapVersions.set(id, mapHash(maps.get(id)));
    return mapVersions.get(id);
  };
  const world = new World(maps);
  const mapBodies = new Map();
  const mapBody = id => {
    const version = versionOf(id),
      cached = mapBodies.get(id);
    if (cached?.version === version) return cached;
    const text = mapTexts.get(version) ?? JSON.stringify(packMap(maps.get(id)));
    mapTexts.delete(version);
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
    mapBodies.set(id, body);
    return body;
  };
  const characterConfig = JSON.parse(
    await readFile(path.join(ROOT, 'data/game/character-config.json'), 'utf8'),
  );
  const monsterCatalog = JSON.parse(await readFile(path.join(ROOT, 'data/game/monsters.json'), 'utf8'));
  overlay(monsterCatalog.monsters, contentEdits.monsters);
  const {SourceCharacters} = await import('./game/players/characters.mjs');
  const charactersEngine = new SourceCharacters(characterConfig, catalog, affixes);
  const appearance = new Appearance();
  const identity = new CharacterIdentity({npcs: npcCatalog.npcs});
  const privateTells = new PrivateTells();
  const mapChat = new MapChat();
  // Original MAPSAY/BROADCAST scripts run in the live world.
  const chatSystem = new ChatSystem({
    hooks: {run: (session, name, args) => combatEngine.runHook(session, name, args)},
    now: Date.now,
  });
  // GuildChatSystem instantiated after combatEngine
  const {Spells} = await import('./game/players/spells.mjs');
  const spells = new Spells(
    structuredClone(extendedCatalog),
    JSON.parse(await readFile(path.join(ROOT, 'data/game/spell-policy.json'), 'utf8')),
  );
  spells.present = presentHooks; // includes scripts staff add in the inspector
  const {Skills, validSkills, validMagic} = await import('./game/players/skills.mjs');
  const skillsEngine = new Skills({world, objects: inventoryEngine.objects, rng});
  const {Keys} = await import('./game/items/keys.mjs');
  const keys = new Keys(catalog, hookPolicy);
  const {Regeneration} = await import('./game/players/regeneration.mjs');
  const regeneration = new Regeneration(characterConfig, hookPolicy);
  const {SourceCombat} = await import('./game/combat/combat.mjs');
  const combatEngine = new SourceCombat(monsterCatalog, maps, {
    rng,
    bank: bankEngine,
    characters: charactersEngine,
    ground: groundItems,
    hooks,
    catalog,
    magicName: n => spells.definitions.find(d => d.Number === n)?.Name ?? '',
  });
  const sharedAccounts = new SharedAccounts({now: Date.now});
  combatEngine.shared.accounts = sharedAccounts;
  world.doors = combatEngine.shared.doors;
  const guildChat = new GuildChatSystem({now: Date.now});
  // Guild halls (exported from the original Halls table by tools/export_halls.py).
  const halls = overlay(
    JSON.parse(await readFile(path.join(ROOT, 'data/game/halls.json'), 'utf8')),
    contentEdits.halls,
  );
  // Quests (game/quests/quests.mjs): data/game/quests.json with the inspector's edits.
  const quests = overlay(
    JSON.parse(await readFile(path.join(ROOT, 'data/game/quests.json'), 'utf8')),
    contentEdits.quests,
  );
  const questRoutes = new QuestRoutes(maps, {
    monsters: id => monsterCatalog.monsters.find(m => m.id === id),
    npcs: () => npcCatalog.npcs,
    objects: id => inventoryEngine.objects.get(id),
  });
  combatEngine.quests = quests;
  let questsVersion = 1;
  const guildService = new GuildService(combatEngine.shared.guilds, {
    npcNames: npcCatalog.npcs.map(n => n.name),
    halls,
    maps,
  });
  const store = new SessionStore(saveFile);
  const worldStore = new (await import('./game/world/store.mjs')).WorldStore(
    saveFile ? saveFile.replace(/\.json$/, '-world.json') : null,
  );
  // Load shared world state
  const worldData = worldStore.load();
  // A world save from before the world merge positions ground items, doors and map
  // vacancy in original coordinates: those reset (items and monsters respawn).
  if (Object.keys(worldData).length && !worldData.worldMerge) {
    for (const key of ['ground', 'doors', 'world', 'monsters']) delete worldData[key];
  }
  // ---- World options (the original Data row / frmOptions) -----------------------
  // data/game/world-options.json with the inspector's edits over it. The MOTD
  // used to live only in the world save (/god motd); that value is kept until the
  // MOTD is edited here.
  const {clampLevel, saveWorldOptions, setWorldOption, startCharacter, worldDefaults, worldOptions} =
    await setupWorldOptions(ctx);
  if (worldData.ground) combatEngine.shared.ground.deserialize(worldData.ground);
  if (worldData.doors) combatEngine.shared.doors.deserialize(worldData.doors);
  if (worldData.world) combatEngine.shared.world.deserialize(worldData.world);
  if (worldData.guilds) combatEngine.shared.guilds.deserialize(worldData.guilds);
  const {Projectiles} = await import('./game/combat/projectiles.mjs');
  const projectiles = new Projectiles({combat: combatEngine});

  // ---- /inspector content helpers ------------------------------------------
  const contentKey = kind => (['magic', 'prefix', 'suffix'].includes(kind) ? 'Number' : 'id');
  function contentList(kind) {
    return {
      objects: catalog.objects,
      monsters: monsterCatalog.monsters,
      npcs: npcCatalog.npcs,
      magic: extendedCatalog.tables.Magic,
      prefix: extendedCatalog.tables.Prefix,
      suffix: extendedCatalog.tables.Suffix,
      halls,
      quests,
    }[kind];
  }
  // ---- Scripts (original EDITSCRIPT / opcode 59–60) -----------------------------
  // The live runtime's rows are what runs; staff edits overlay the original corpus.
  const scriptRuntime = combatEngine.scripts.runtime;
  const originalScripts = new Map([...scriptRuntime.rows].filter(([, row]) => !row.host));
  const scriptCheckOptions = () => ({
    natives: scriptRuntime.natives,
    constants: scriptRuntime.constants,
    available: new Set(scriptRuntime.registry.keys()),
  });
  function applyScript(key, edit) {
    scriptRuntime.asts.delete(key);
    if (edit && !edit.deleted) {
      scriptRuntime.rows.set(key, {
        name: edit.name,
        source: edit.source,
        sourceSha256: createHash('sha256').update(edit.source).digest('hex'),
        edited: true,
      });
      presentHooks.add(key);
      return;
    }
    const original = edit?.deleted ? null : originalScripts.get(key);
    if (original) {
      scriptRuntime.rows.set(key, original);
      presentHooks.add(key);
    } else {
      scriptRuntime.rows.delete(key);
      presentHooks.delete(key);
    }
  }
  for (const [key, edit] of Object.entries(contentEdits.scripts)) applyScript(key, edit);
  // Quest routes read the scripts (CompleteQuest, script warps); a script edit re-reads them.
  questRoutes.setScripts(() => scriptRuntime.rows);
  // Each quest's way from the centre of Crendale: the written guide (/quests) and the spine the
  // in-game waypoint joins. Worked out in the background, one quest at a time, after the server
  // starts and after any map, script or quest edit (the search gives the event loop back).
  // The client build: a hash of the files the page loads, so an open page can tell the server
  // has been updated since it loaded.
  const BUILD = (() => {
    const h = createHash('sha256');
    // Every page, script and style sheet served (public/ and public/client/).
    for (const file of [...PUBLIC.values()]
      .map(([f]) => f)
      .filter(f => /\.(mjs|html|css)$/.test(f))
      .sort())
      h.update(file).update(readFileSync(path.join(ROOT, file)));
    return h.digest('hex').slice(0, 12);
  })();
  // Names for route notes and the written guides (/quests).
  const {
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
  } = setupGuides(ctx);
  // The world clock drives the daylight (a web-port change: the LIGHTTIMER script stepped the
  // light 5 a minute and the clock was read back from it). The light is a darkness level (0 is
  // full light): 20 at noon, 140 at midnight, as the script's range, changing smoothly. One day
  // lasts 48 minutes, as the script's cycle did. Flags 71 (light) and 70 (0 while it darkens,
  // 1 while it brightens) are kept as LIGHTTIMER kept them for the scripts that read them.
  // LIGHTTIMER still runs each minute; whatever it sets is replaced by the clock in the same
  // change. A GM's /light N moves the clock to that light.
  let clockEpoch = 0,
    scriptLight = false;
  const {applyClock, hourAt, hourFor, setClock, worldClock} = setupClock(ctx);
  // Quest rewards (game/quests/rewards.mjs), worked out again after a script or object edit.
  let rewardCache = null;
  let itemSourceCache = null,
    monsterHomes = null,
    monsterRates = null;
  const {
    applyContent,
    bounties,
    inspectorContent,
    itemSources,
    lastKilled,
    originalRecord,
    rewardsFor,
    saveContent,
    scriptSource,
  } = setupContent(ctx);
  // ---- Unchanged original script hooks in the live world ----------------------
  // Each hook runs through SourceCombat.runHook with the parameters the original
  // server passed (Server/modProcess.bas, modMovement.bas, modServer.bas). A hook
  // that needs an unported native fails closed and is reported, never faked.
  const NO_HOOK = Object.freeze({
    present: false,
    value: 0,
    notices: [],
    deliveries: [],
    floatTexts: [],
    visualEffects: [],
    projectiles: [],
  });
  function runLiveHook(session, name, params = []) {
    if (!presentHooks.has(String(name).toUpperCase())) return NO_HOOK;
    const r = combatEngine.runHook(session, name, params);
    if (r.error) console.error(`Script ${name} stopped with an error: ${r.error}`);
    for (const request of r.projectiles ?? []) {
      const caster = liveRuntime.players()[request.player];
      if (!caster) continue;
      projectiles.launch(caster, maps.get(caster.state.mapId), {
        type: request.type,
        damage: request.damage,
        direction: request.direction,
        magic: request.magic,
      });
    }
    return {...NO_HOOK, ...r};
  }
  // Fold a hook's output into an action result for the event stream.
  // Shared world (ground, doors, guilds, World.Flag, script INI…) on disk:
  // every 30 seconds and once more on shutdown.
  function saveWorldNow() {
    if (!saveFile || !liveRuntime) return;
    const worldData = {
      ground: combatEngine.shared.ground.serializeAll(),
      doors: combatEngine.shared.doors.serializeAll(),
      world: combatEngine.shared.world.serialize(),
      guilds: combatEngine.shared.guilds.serialize(),
      day: worldDay,
      clockHour: hourAt(),
      motd: worldOptions.MOTD,
      scriptFlags: combatEngine.scriptFlags ?? {},
      scriptIni: combatEngine.scriptIni ?? {},
      // Monster actors respawn from original map definitions after restart.
      monsters: {},
      worldMerge: 1,
    };
    try {
      worldStore.save(worldData);
    } catch (error) {
      console.error('World save failed:', error);
    }
  }
  // The guild vault (a web-port addition): 30 slots of items shared by a guild, used at any bank.
  // Every member may deposit; veterans, lords and founders may take out. Kept on the guild record.
  function guildVaultView(session, bank) {
    const found = guildService.lookup(session);
    if (!found) return bank;
    return {
      ...bank,
      guild: {
        name: found.guild.name,
        canWithdraw: found.rank >= 1,
        items: structuredClone(found.guild.vault ?? []),
      },
    };
  }
  function guildVaultAction(session, place, {action, slot, amount}) {
    const found = guildService.lookup(session);
    if (!found) return {ok: false, event: 'blocked', message: 'You are not in a guild.'};
    const take = action === 'guildWithdraw';
    if (take && found.rank < 1)
      return {
        ok: false,
        event: 'blocked',
        message: 'Only veterans, lords and founders may take from the guild vault.',
      };
    const proxy = {
      state: session.state,
      inventory: session.inventory,
      bank: {balance: 0, capacity: 30, items: structuredClone(found.guild.vault ?? [])},
    };
    const r = bankEngine.action(
      proxy,
      place,
      {action: take ? 'withdrawItem' : 'depositItem', slot, ...(amount !== undefined ? {amount} : {})},
      {actor: session},
    );
    if (!r.ok)
      return {
        ok: false,
        event: 'blocked',
        message: r.message.replace(
          'Destination is full.',
          take ? 'Your bag is full.' : 'The guild vault is full (30 kinds of item).',
        ),
        ...(r.notices ? {notices: r.notices} : {}),
      };
    found.guild.vault = proxy.bank.items;
    return {
      ok: true,
      event: 'bank',
      message: take ? 'Taken from the guild vault.' : 'Deposited into the guild vault.',
      ...(r.notices ? {notices: r.notices} : {}),
    };
  }
  // World events (game/world/events.mjs): the schedule runs with the minute timer, in its change.
  const {eventSchedule, runMinuteTimer, worldEvents} = setupEvents(ctx);
  // modServer.bas JoinGame: everyone else sees "<name> has joined the game!"
  // ("All hail <name>, a new adventurer in this land!" for a character created
  // this session, status 2), then JOINGAME runs. Once per connection, when the
  // stream opens with a finished character or when the creator finishes.
  // DirectXClient modOdyssey.bas GetDurStringFromValue.
  function durabilityText(value, maxDur) {
    if (!(maxDur > 0)) return '';
    const percent = Math.min(100, Math.floor((value / (maxDur * 10)) * 100));
    return `${percent >= 85 ? 'Excellent' : percent >= 60 ? 'Fair' : percent >= 45 ? 'Average' : percent >= 20 ? 'Seen Better Days' : 'About to Break'} (${percent}%)`;
  }
  const otherSlots = slot =>
    Object.keys(liveRuntime.players())
      .map(Number)
      .filter(n => n !== slot);
  const loginFailures = new Map(); // throttle key -> {count, first, until}
  const registrations = new Map(); // address -> times of the accounts it made in the last hour
  // Requests per player: gameplay POSTs 40 a second on average, bursts of 120 (play stays far
  // below; staff running through walls moves about 25 times a second). Reads (GETs): 10 a second
  // per player, 20 per address without a session, bursts of 120/240 (the page asks for a few a
  // minute). Over budget a client is refused (429) for a moment instead of tying up the server.
  const requestBudget = new RateLimit({burst: 120, perSecond: 40}),
    readBudget = new RateLimit({burst: 120, perSecond: 10}),
    anonymousReadBudget = new RateLimit({burst: 240, perSecond: 20});
  const createdCharacters = new WeakSet(); // characters created since this server started (original status 2 at creation)
  // Parties (game/parties/parties.mjs): who is grouped with whom lives only while they play.
  const {parties} = setupParties(ctx);
  const {
    KEYWORDS,
    backupList,
    enterGame,
    leaveGame,
    logItem,
    npcGreeting,
    npcTalk,
    staffLog,
    useObject,
    withHook,
  } = setupPlayers(ctx);
  const objects = new Set(catalog.objects.map(o => o.id));
  // Every player belongs to an account (login with a username and password).
  // A character's browser settings kept on the server (options, keys, explored map, …): JSON
  // text in their own file (<save>-prefs.json), out of the saved sessions so the per-change
  // save checks stay small. Keyed by account and character name; written 2 s after a change.
  const recoveries = new Map(),
    PUBLIC_URL = (process.env.PUBLIC_URL || 'https://odysseyclassic.com').replace(/\/+$/, '');
  // Player and bug reports (/api/report), reviewed in the inspector.
  const reports = new Reports(saveFile ? saveFile.replace(/\.json$/, '-reports.json') : null);
  const PREFS_MAX = 200000,
    prefs = new PlayerPrefs(saveFile, {max: PREFS_MAX});
  const {commit, flushLazySave, sessions, stripRuntime, writeWholeSave} = setupPersistence(ctx);
  // modProcess.bas (entering the game): the original greeting with the other players
  // online (staff hidden by status 25 are not counted), in white, before the MOTD.
  const {advanceSession, getSession, greeting, placeOf, snapshot} = setupViews(ctx);
  setupLive(ctx);
  // Static files in memory: bytes, a content ETag and (text) a gzipped copy. The public bundle is
  // fixed for the running build; an asset is re-read when its file changes (size or time).
  const {staticEntry} = setupStaticFiles(ctx);
  const server = http.createServer(async (req, res) => {
    busy(`${req.method} ${(req.url ?? '').split('?')[0]}`);
    res.once('finish', () => perf.idle());
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    // The page policy is for documents; API replies (JSON, the event stream) don't need it (it was
    // ~200 bytes on every move's reply).
    if (!(req.url ?? '').startsWith('/api/'))
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      );
    // Larger replies (the catalog, map list, inspector data) go out gzipped when the browser
    // accepts it; small ones aren't worth compressing.
    function json(status, value) {
      // An inspector reply waits until its saves are on disk (written in the background).
      if ((req.url ?? '').startsWith('/api/inspector/') && (contentStore.writing || contentStore.pending)) {
        contentStore.settled().then(error =>
          error && status < 400
            ? json(500, {
                error: `The change is made in the game but could not be written to disk yet (${error.message}); it is retried, and kept until it is.`,
              })
            : json(status, value),
        );
        return;
      }
      const text = JSON.stringify(value),
        gzip = text.length >= 4096 && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
      // A larger GET reply (the map list, catalog, quests) carries an ETag: unchanged, the browser's
      // copy is used (304) instead of sending it again.
      if (req.method === 'GET' && status === 200 && text.length >= 4096) {
        const etag = `"${createHash('sha1').update(text).digest('base64url').slice(0, 22)}"`;
        if (req.headers['if-none-match'] === etag) {
          res.writeHead(304, {'Cache-Control': 'private, no-cache', ETag: etag, Vary: 'Accept-Encoding'});
          res.end();
          return;
        }
        res.setHeader('ETag', etag);
        res.setHeader('Cache-Control', 'private, no-cache');
      }
      const head = enc =>
        res.writeHead(status, {
          'Content-Type': 'application/json; charset=utf-8',
          ...(res.hasHeader('Cache-Control') ? {} : {'Cache-Control': 'no-store'}),
          ...(enc ? {'Content-Encoding': enc === true ? 'gzip' : enc, Vary: 'Accept-Encoding'} : {}),
        });
      // Compressed on the thread pool (a large reply compressed here held up the whole game).
      if (!gzip) {
        head(false);
        res.end(text);
        return;
      }
      const done = enc => (error, zipped) => {
        if (res.headersSent || res.destroyed) return;
        if (error) {
          head(false);
          res.end(text);
        } else {
          head(enc);
          res.end(zipped);
        }
      };
      if (acceptsBr(req))
        brotliCompress(text, {params: {[zlibConstants.BROTLI_PARAM_QUALITY]: 5}}, done('br'));
      else gzipAsync(text, done('gzip'));
    }
    try {
      const url = new URL(req.url, 'http://localhost');
      // A GET names its session in the X-Session-Id header only: a session in the address would be
      // written to proxy access logs (the event stream uses a one-time ticket instead).
      const sessionParam = () =>
        typeof req.headers['x-session-id'] === 'string' && req.headers['x-session-id']
          ? req.headers['x-session-id']
          : null;
      // moneyObjectId: World.ObjMoney (Gold Coins); other type-6 objects are stackable goods, not money.
      if (req.method === 'GET' && url.pathname.startsWith('/api/')) {
        // (Staff are not limited: the inspector reads many maps and records at once.)
        const sid = sessionParam(),
          staff = sid && (sessions.get(sid)?.access ?? 0) >= 1;
        if (!staff && !(sid ? readBudget.take(sid) : anonymousReadBudget.take(clientIp(req))))
          throw new HttpError(429, 'Too many requests. Slow down.');
      }
      // Each route module answers its own requests; NEXT passes the request on to the next one.
      const request = {json, req, res, sessionParam, url};
      for (const routes of [infoRoutes, accountRoutes, inspectorRoutes, gameRoutes, staticRoutes]) {
        const answer = await routes(ctx, request);
        if (answer !== NEXT) return answer;
      }
      return json(404, {error: 'Not found.'});
    } catch (error) {
      if (!res.headersSent)
        json(error.status || 500, {error: error.status ? error.message : 'Server error.'});
      else res.end();
      if (!error.status) console.error(error);
    }
  });
  // Keep idle connections (Apache's to this server, browsers' between moves) open a minute rather
  // than Node's 5 s, so they are reused instead of set up again; headers must arrive within it.
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
  {
    const close = server.close.bind(server);
    server.close = (...args) => {
      flushLazySave();
      // The journal folded into the base on a clean stop (a quick start, and a complete base file).
      try {
        if (store.records > 0) writeWholeSave();
      } catch (error) {
        console.error('Could not write the whole save:', error.message);
      }
      // Settings and reports changed in the last moments (their writes wait a second or two).
      prefs.flushSync();
      try {
        reports.flushSync();
      } catch (error) {
        console.error('Could not save reports:', error.message);
      }

      liveRuntime.stop();
      perf.stop();
      try {
        contentStore.flush();
        contentStore.background = false;
      } catch (error) {
        console.error('Could not save content edits:', error.message);
      }
      return close(...args);
    };
    server.on('listening', () => {
      contentStore.background = true;
      liveRuntime.start();
      if (warmQuestGuides) setTimeout(warmGuides, 3000).unref?.();
    });
    server.on('close', () => {
      liveRuntime.stop();
      try {
        guideWriter.flushSync();
      } catch (error) {
        console.error('Could not save the quest guides:', error.message);
      }
    });
    if (worldSaveInterval) {
      server.on('close', () => {
        if (worldSaveInterval) {
          clearInterval(worldSaveInterval);
          perf.stop();
          worldSaveInterval = null;
          saveWorldNow();
        }
      });
    }
  }
  // Test/tooling only: never enabled by the production entry point.
  // For content tools: save a script edit as the inspector does (checked; an unchanged original
  // drops the edit). Returns {ok, errors}.
  function saveScriptEdit(name, source) {
    const key = String(name).toUpperCase();
    source = source.replace(/\r\n?/g, '\r\n');
    const check = checkScript(source, {name: key, ...scriptCheckOptions()});
    if (!check.ok) return {ok: false, errors: check.errors};
    const edit = originalScripts.get(key)?.source === source ? undefined : {name: key, source},
      before = contentEdits.scripts[key];
    if (edit === undefined) delete contentEdits.scripts[key];
    else contentEdits.scripts[key] = edit;
    try {
      contentStore.save();
    } catch (error) {
      if (before === undefined) delete contentEdits.scripts[key];
      else contentEdits.scripts[key] = before;
      throw error;
    }
    applyScript(key, edit);
    return {ok: true};
  }
  const scriptText = name => scriptRuntime.rows.get(String(name).toUpperCase())?.source ?? null;
  if (exposeInternals)
    server.internals = {
      saveScriptEdit,
      scriptText,
      eventSchedule,
      worldEvents,
      clock: {
        hour: () => hourAt(),
        set: h => {
          setClock(h);
          applyClock();
        },
        view: () => worldClock(),
      },
      scriptRows: () => scriptRuntime.rows,
      questRoutes,
      parties,
      guideFor: id => questGuide(id),
      combatEngine,
      sessions,
      skills: skillsEngine,
      bank: bankEngine,
      guildService: guildService,
      get liveRuntime() {
        return liveRuntime;
      },
      maps,
      catalog,
      commit,
      guildService,
      sharedAccounts,
      runMinuteTimer,
      saveWorldNow,
      guidesKept,
      saveGuides: () => guideWriter.flushSync(),
      saveContent,
      packMap: id => packMap(maps.get(id)),
    };
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Teleporting between maps is a developer tool; enable with ODYSSEY_DEV=1.
  const server = await createServer({
    warmQuestGuides: true,
    saveFile: process.env.SAVE_FILE || path.join(ROOT, '.saves/sessions.json'),
    devJump: process.env.ODYSSEY_DEV === '1',
    trustProxy: process.env.TRUST_PROXY === '1',
    // ODYSSEY_ADMINS="alice:4,bob:2" grants staff access levels (1–4) to those accounts.
    admins: Object.fromEntries(
      (process.env.ODYSSEY_ADMINS ?? '')
        .split(',')
        .map(e => e.trim().split(':'))
        .filter(([n, l]) => n && Number.isInteger(Number(l)))
        .map(([n, l]) => [n.toLowerCase(), Math.max(0, Math.min(4, Number(l)))]),
    ),
  });
  const port = Number(process.env.PORT || 8091),
    host = process.env.HOST || '127.0.0.1';
  server.listen(port, host, () => console.log(`Odyssey Classic: http://${host}:${server.address().port}`));
  // Save the shared world before exiting (restarts, Ctrl+C).
  for (const signal of ['SIGTERM', 'SIGINT'])
    process.once(signal, () => {
      server.closeAllConnections?.();
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 3000).unref();
    });
}
