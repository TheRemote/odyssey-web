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
import {NEXT} from './server/context.mjs';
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
import {setupGameData} from './server/game-data.mjs';
import {setupMaps} from './server/maps.mjs';
import {setupEngines} from './server/engines.mjs';
import {setupScripts} from './server/scripts.mjs';
import {setupHooks} from './server/hooks.mjs';
import {setupWorldSave} from './server/world-save.mjs';
import {setupGuildVault} from './server/guild-vault.mjs';
import {setupHttp} from './server/http.mjs';
import {setupLifecycle} from './server/lifecycle.mjs';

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
  // The server's shared state and services, for its modules (server/*.mjs): filled in as the
  // start-up below runs, in order; a module reads what it needs from it when it needs it.
  const ctx = {
    warmQuestGuides,
    saveFile,
    publicRoot,
    random,
    testGrants,
    devJump,
    exposeInternals,
    joinGame,
    admins,
    reconnectGrace,
    trustProxy,
  };

  // The client's address. Behind a reverse proxy on this machine (Apache in front, the
  // game on 127.0.0.1) every request comes from loopback: with trustProxy, a loopback
  // request's address is the last X-Forwarded-For entry, the one the proxy added (a
  // client cannot forge it; earlier entries can be). Used for login throttling and IP bans.
  ctx.clientIp = req => {
    const socket = String(req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
    if (!trustProxy || !['127.0.0.1', '::1'].includes(socket)) return socket;
    const forwarded = String(req.headers['x-forwarded-for'] ?? '')
      .split(',')
      .map(a => a.trim())
      .filter(Boolean)
      .at(-1);
    return forwarded && /^[0-9a-fA-F.:]{2,45}$/.test(forwarded) ? forwarded.replace(/^::ffff:/, '') : socket;
  };
  ctx.streamTickets = new Map();
  ctx.liveRuntime = null;
  ctx.revision = 0;
  ctx.commandSerial = 0;
  ctx.worldDay = null;
  ctx.lastMinute = Date.now();
  ctx.worldEpoch = randomUUID();
  ctx.worldSaveInterval = null;
  ctx.randomReplay = [];
  ctx.randomDraws = null;
  ctx.rng = () => {
    const value = ctx.randomReplay.length ? ctx.randomReplay.shift() : random();
    ctx.randomDraws?.push(value);
    return value;
  };
  // Freeze the public bundle per process so candidate edits cannot mix new
  // HTML/modules with the API of a still-running older build.
  ctx.publicBundle = new Map(
    await Promise.all(
      [...PUBLIC].map(async ([route, [file]]) => [
        route,
        await readFile(path.join(publicRoot, path.relative('public', file))),
      ]),
    ),
  );
  {
    const {World, playerMovementStep} = await import('./game/world/movement.mjs');
    Object.assign(ctx, {World, playerMovementStep});
  }
  {
    const {SessionStore} = await import('./game/accounts/sessions.mjs');
    Object.assign(ctx, {SessionStore});
  }
  {
    const {Inventory} = await import('./game/items/inventory.mjs');
    Object.assign(ctx, {Inventory});
  }
  {
    const {GroundItems} = await import('./game/items/ground-rules.mjs');
    Object.assign(ctx, {GroundItems});
  }
  {
    const {SharedGuilds} = await import('./game/guilds/state.mjs');
    Object.assign(ctx, {SharedGuilds});
  }
  {
    const {SharedAccounts} = await import('./game/accounts/accounts.mjs');
    Object.assign(ctx, {SharedAccounts});
  }
  {
    const {Shops} = await import('./game/npcs/shops.mjs');
    Object.assign(ctx, {Shops});
  }
  {
    const {Bank} = await import('./game/npcs/bank.mjs');
    Object.assign(ctx, {Bank});
  }
  // Staff edits from /inspector are an overlay on the exported data (see game/editor/content.mjs).
  Object.assign(ctx, await setupGameData(ctx));
  // An original position (map, x, y) in world coordinates; unchanged if the map is not an original one.
  ctx.mapEdits = 0;
  Object.assign(ctx, setupMaps(ctx));
  ctx.questsVersion = 1;
  Object.assign(ctx, await setupEngines(ctx));
  // ---- World options (the original Data row / frmOptions) -----------------------
  // data/game/world-options.json with the inspector's edits over it. The MOTD
  // used to live only in the world save (/god motd); that value is kept until the
  // MOTD is edited here.
  Object.assign(ctx, await setupWorldOptions(ctx));
  if (ctx.worldData.ground) ctx.combatEngine.shared.ground.deserialize(ctx.worldData.ground);
  if (ctx.worldData.doors) ctx.combatEngine.shared.doors.deserialize(ctx.worldData.doors);
  if (ctx.worldData.world) ctx.combatEngine.shared.world.deserialize(ctx.worldData.world);
  if (ctx.worldData.guilds) ctx.combatEngine.shared.guilds.deserialize(ctx.worldData.guilds);
  {
    const {Projectiles} = await import('./game/combat/projectiles.mjs');
    Object.assign(ctx, {Projectiles});
  }
  ctx.projectiles = new ctx.Projectiles({combat: ctx.combatEngine});

  // ---- /inspector content helpers ------------------------------------------
  Object.assign(ctx, setupScripts(ctx));
  // Each quest's way from the centre of Crendale: the written guide (/quests) and the spine the
  // in-game waypoint joins. Worked out in the background, one quest at a time, after the server
  // starts and after any map, script or quest edit (the search gives the event loop back).
  // The client build: a hash of the files the page loads, so an open page can tell the server
  // has been updated since it loaded.
  ctx.BUILD = (() => {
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
  Object.assign(ctx, setupGuides(ctx));
  // The world clock drives the daylight (a web-port change: the LIGHTTIMER script stepped the
  // light 5 a minute and the clock was read back from it). The light is a darkness level (0 is
  // full light): 20 at noon, 140 at midnight, as the script's range, changing smoothly. One day
  // lasts 48 minutes, as the script's cycle did. Flags 71 (light) and 70 (0 while it darkens,
  // 1 while it brightens) are kept as LIGHTTIMER kept them for the scripts that read them.
  // LIGHTTIMER still runs each minute; whatever it sets is replaced by the clock in the same
  // change. A GM's /light N moves the clock to that light.
  ctx.clockEpoch = 0;
  ctx.scriptLight = false;
  Object.assign(ctx, setupClock(ctx));
  // Quest rewards (game/quests/rewards.mjs), worked out again after a script or object edit.
  ctx.rewardCache = null;
  ctx.itemSourceCache = null;
  ctx.monsterHomes = null;
  ctx.monsterRates = null;
  Object.assign(ctx, setupContent(ctx));
  // ---- Unchanged original script hooks in the live world ----------------------
  // Each hook runs through SourceCombat.runHook with the parameters the original
  // server passed (Server/modProcess.bas, modMovement.bas, modServer.bas). A hook
  // that needs an unported native fails closed and is reported, never faked.
  Object.assign(ctx, setupHooks(ctx));
  // Fold a hook's output into an action result for the event stream.
  // Shared world (ground, doors, guilds, World.Flag, script INI…) on disk:
  // every 30 seconds and once more on shutdown.
  Object.assign(ctx, setupWorldSave(ctx));
  // The guild vault (a web-port addition): 30 slots of items shared by a guild, used at any bank.
  // Every member may deposit; veterans, lords and founders may take out. Kept on the guild record.
  Object.assign(ctx, setupGuildVault(ctx));
  // World events (game/world/events.mjs): the schedule runs with the minute timer, in its change.
  Object.assign(ctx, setupEvents(ctx));
  // modServer.bas JoinGame: everyone else sees "<name> has joined the game!"
  // ("All hail <name>, a new adventurer in this land!" for a character created
  // this session, status 2), then JOINGAME runs. Once per connection, when the
  // stream opens with a finished character or when the creator finishes.
  // DirectXClient modOdyssey.bas GetDurStringFromValue.
  ctx.durabilityText = function durabilityText(value, maxDur) {
    if (!(maxDur > 0)) return '';
    const percent = Math.min(100, Math.floor((value / (maxDur * 10)) * 100));
    return `${percent >= 85 ? 'Excellent' : percent >= 60 ? 'Fair' : percent >= 45 ? 'Average' : percent >= 20 ? 'Seen Better Days' : 'About to Break'} (${percent}%)`;
  };
  ctx.otherSlots = slot =>
    Object.keys(ctx.liveRuntime.players())
      .map(Number)
      .filter(n => n !== slot);
  ctx.loginFailures = new Map(); // throttle key -> {count, first, until}
  ctx.registrations = new Map(); // address -> times of the accounts it made in the last hour
  // Requests per player: gameplay POSTs 40 a second on average, bursts of 120 (play stays far
  // below; staff running through walls moves about 25 times a second). Reads (GETs): 10 a second
  // per player, 20 per address without a session, bursts of 120/240 (the page asks for a few a
  // minute). Over budget a client is refused (429) for a moment instead of tying up the server.
  ctx.requestBudget = new RateLimit({burst: 120, perSecond: 40});
  ctx.readBudget = new RateLimit({burst: 120, perSecond: 10});
  ctx.anonymousReadBudget = new RateLimit({burst: 240, perSecond: 20});
  ctx.createdCharacters = new WeakSet(); // characters created since this server started (original status 2 at creation)
  // Parties (game/parties/parties.mjs): who is grouped with whom lives only while they play.
  Object.assign(ctx, setupParties(ctx));
  Object.assign(ctx, setupPlayers(ctx));
  ctx.objects = new Set(ctx.catalog.objects.map(o => o.id));
  // Every player belongs to an account (login with a username and password).
  // A character's browser settings kept on the server (options, keys, explored map, …): JSON
  // text in their own file (<save>-prefs.json), out of the saved sessions so the per-change
  // save checks stay small. Keyed by account and character name; written 2 s after a change.
  ctx.recoveries = new Map();
  ctx.PUBLIC_URL = (process.env.PUBLIC_URL || 'https://odysseyclassic.com').replace(/\/+$/, '');
  // Player and bug reports (/api/report), reviewed in the inspector.
  ctx.reports = new Reports(saveFile ? saveFile.replace(/\.json$/, '-reports.json') : null);
  ctx.PREFS_MAX = 200000;
  ctx.prefs = new PlayerPrefs(saveFile, {max: ctx.PREFS_MAX});
  Object.assign(ctx, setupPersistence(ctx));
  // modProcess.bas (entering the game): the original greeting with the other players
  // online (staff hidden by status 25 are not counted), in white, before the MOTD.
  Object.assign(ctx, setupViews(ctx));
  setupLive(ctx);
  // Static files in memory: bytes, a content ETag and (text) a gzipped copy. The public bundle is
  // fixed for the running build; an asset is re-read when its file changes (size or time).
  Object.assign(ctx, setupStaticFiles(ctx));
  const {server} = setupHttp(ctx);
  ctx.server = server;
  setupLifecycle(ctx);
  // Test/tooling only: never enabled by the production entry point.
  // For content tools: save a script edit as the inspector does (checked; an unchanged original
  // drops the edit). Returns {ok, errors}.
  ctx.saveScriptEdit = function saveScriptEdit(name, source) {
    const key = String(name).toUpperCase();
    source = source.replace(/\r\n?/g, '\r\n');
    const check = checkScript(source, {name: key, ...ctx.scriptCheckOptions()});
    if (!check.ok) return {ok: false, errors: check.errors};
    const edit = ctx.originalScripts.get(key)?.source === source ? undefined : {name: key, source},
      before = ctx.contentEdits.scripts[key];
    if (edit === undefined) delete ctx.contentEdits.scripts[key];
    else ctx.contentEdits.scripts[key] = edit;
    try {
      ctx.contentStore.save();
    } catch (error) {
      if (before === undefined) delete ctx.contentEdits.scripts[key];
      else ctx.contentEdits.scripts[key] = before;
      throw error;
    }
    ctx.applyScript(key, edit);
    return {ok: true};
  };
  ctx.scriptText = name => ctx.scriptRuntime.rows.get(String(name).toUpperCase())?.source ?? null;
  if (exposeInternals)
    server.internals = {
      saveScriptEdit: ctx.saveScriptEdit,
      scriptText: ctx.scriptText,
      eventSchedule: ctx.eventSchedule,
      worldEvents: ctx.worldEvents,
      clock: {
        hour: () => ctx.hourAt(),
        set: h => {
          ctx.setClock(h);
          ctx.applyClock();
        },
        view: () => ctx.worldClock(),
      },
      scriptRows: () => ctx.scriptRuntime.rows,
      questRoutes: ctx.questRoutes,
      parties: ctx.parties,
      guideFor: id => ctx.questGuide(id),
      combatEngine: ctx.combatEngine,
      sessions: ctx.sessions,
      skills: ctx.skillsEngine,
      bank: ctx.bankEngine,
      guildService: ctx.guildService,
      get liveRuntime() {
        return ctx.liveRuntime;
      },
      maps: ctx.maps,
      catalog: ctx.catalog,
      commit: ctx.commit,
      guildService: ctx.guildService,
      sharedAccounts: ctx.sharedAccounts,
      runMinuteTimer: ctx.runMinuteTimer,
      saveWorldNow: ctx.saveWorldNow,
      guidesKept: ctx.guidesKept,
      saveGuides: () => ctx.guideWriter.flushSync(),
      saveContent: ctx.saveContent,
      packMap: id => packMap(ctx.maps.get(id)),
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
