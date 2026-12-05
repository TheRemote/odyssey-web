// Read-only routes (catalog, maps, guides, quests, player cards, bounties, routes for walking,
// state) and the stream ticket. Called by the server's request handler (server.mjs) with its
// context (ctx) and the request's locals (h).
import path from 'node:path';
import {HttpError, acceptsBr, ROOT, body, checkOrigin} from '../common.mjs';
import {NEXT} from '../context.mjs';
import {guildRanking, weekly as guildWeekly} from '../../game/guilds/goals.mjs';
import {inSight} from '../../public/viewport.mjs';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';

// GET routes; NEXT if the request is none of them.
export async function infoRoutes(ctx, h) {
  const {json, req, res, sessionParam, url} = h;
  const {
    BUILD,
    bankEngine,
    bounties,
    catalog,
    characterConfig,
    charactersEngine,
    clientIp,
    prefs,
    combatEngine,
    describeNotes,
    devJump,
    getSession,
    guildService,
    index,
    inventoryEngine,
    itemSources,
    landmarkCache,
    lastKilled,
    mapBody,
    maps,
    mapsVersion,
    monsterCatalog,
    npcCatalog,
    npcDef,
    parties,
    playerRoute,
    questGuide,
    questRoutes,
    quests,
    rewardsFor,
    saveFile,
    sharedAccounts,
    shops,
    snapshot,
    streamTickets,
    versionOf,
    worldClock,
    worldEvents,
    worldOptions,
  } = ctx;
  if (req.method === 'GET' && url.pathname === '/api/catalog')
    return json(200, {...catalog, moneyObjectId: bankEngine.money});
  if (req.method === 'GET' && url.pathname === '/api/maps') return json(200, index);
  if (req.method === 'GET' && url.pathname === '/api/guilds') return json(200, {guilds: guildService.list()});
  if (req.method === 'GET' && url.pathname === '/api/guild-ranking')
    return getGuildRanking(ctx, {json, sessionParam});
  if (req.method === 'GET' && url.pathname === '/api/health')
    return json(200, {
      build: BUILD,
      ok: true,
      maps: maps.size,
      mode: 'multiplayer',
      engine: 'source',
      clock: 'server',
      transport: 'sse',
      persistence: saveFile ? 'local' : 'memory',
      devTools: !!devJump,
    });
  if (req.method === 'GET' && url.pathname === '/api/map') return await getMap(ctx, {req, res, url});
  if (req.method === 'GET' && url.pathname === '/api/events')
    return getEvents(ctx, {req, res, sessionParam, url});
  if (req.method === 'GET' && url.pathname === '/api/character-config')
    return getCharacterConfig(ctx, {json});
  // Quests: the list with this character's progress; with route=1 also the path to the
  // waypoint quest ([[map, x, y], ...], the next step first; [] when there; null when
  // no Quest tile can be reached).
  // The login screen: players online, the message of the day and news (public).
  if (req.method === 'GET' && url.pathname === '/api/welcome') return getWelcome(ctx, {json});
  // Written guides for the /quests pages: public, no sign-in.
  if (req.method === 'GET' && url.pathname === '/api/quest-guides')
    return json(200, {
      quests: quests.map(q => ({
        id: q.id,
        name: q.name,
        description: q.description,
        minLevel: q.minLevel,
        pk: q.pk,
        located: questRoutes.located(q.id),
      })),
    });
  if (req.method === 'GET' && url.pathname === '/api/quest-guide')
    return await getQuestGuide(ctx, {json, url});
  if (req.method === 'GET' && url.pathname === '/api/quests')
    return await getQuests(ctx, {json, sessionParam, url});
  // The character's settings kept on the server (GET; POST /api/prefs saves them).
  // The account's own recovery email (Options), never anyone else's.
  if (req.method === 'GET' && url.pathname === '/api/account-email')
    return getAccountEmail(ctx, {json, sessionParam});
  if (req.method === 'GET' && url.pathname === '/api/prefs') return getPrefs(ctx, {json, sessionParam});
  // The monster book: the monsters this character has killed, with where they live, how
  // dangerous they are now, and (after 10 kills) what they drop.
  // The player card shown on hovering a player (a web-port addition): what the inspect window
  // shows, without running CLICKPLAYER; only for a player on your map in sight, not hidden staff.
  if (req.method === 'GET' && url.pathname === '/api/player-card')
    return getPlayerCard(ctx, {json, sessionParam, url});
  if (req.method === 'GET' && url.pathname === '/api/bounties') return getBounties(ctx, {json, sessionParam});
  if (req.method === 'GET' && url.pathname === '/api/world-events')
    return getWorldEvents(ctx, {json, sessionParam});
  if (req.method === 'GET' && url.pathname === '/api/bestiary') return getBestiary(ctx, {json, sessionParam});
  // Where an object comes from (item tooltips).
  if (req.method === 'GET' && url.pathname === '/api/item-sources')
    return getItemSources(ctx, {json, sessionParam, url});
  // The map's landmarks for the minimap and map: NPCs and what they offer, quest entrances.
  if (req.method === 'GET' && url.pathname === '/api/landmarks')
    return getLandmarks(ctx, {json, sessionParam});
  // Click to walk (minimap and map window): the way to a tile with the quest guides' router
  // (doors, warps, map edges), [[map, x, y], ...] with the next step first; null: no way.
  if (req.method === 'GET' && url.pathname === '/api/walk-route')
    return await getWalkRoute(ctx, {json, sessionParam, url});
  if (req.method === 'GET' && ['/api/state', '/api/shop', '/api/bank'].includes(url.pathname))
    return getStateView(ctx, {json, sessionParam, url});
  // A one-time ticket (60 s) for opening the event stream without the session in the address.
  if (req.method === 'POST' && url.pathname === '/api/stream-ticket')
    return await postStreamTicket(ctx, {json, req});
  return NEXT;
}

// /api/guild-ranking (GET)
function getGuildRanking(ctx, {json, sessionParam}) {
  const {combatEngine, getSession, guildService} = ctx;
  const session = getSession(sessionParam()),
    f = combatEngine.scriptFlags ?? {},
    mine = guildService.lookup(session)?.guild;
  const ranking = guildRanking(combatEngine.shared.guilds.guilds.values(), {
    fortHolder: (f[193] | 0) > 0 ? f[186] | 0 : 0,
  });
  return json(200, {
    ranking,
    mine: mine ? {id: mine.id, ...guildWeekly(mine, Date.now(), {write: false})} : null,
  });
}

// /api/map (GET)
async function getMap(ctx, {req, res, url}) {
  const {mapBody, maps, versionOf} = ctx;
  const id = Number(url.searchParams.get('id')),
    map = maps.get(id);
  if (!map) throw new HttpError(404, 'Unknown map.');
  const version = url.searchParams.get('version');
  if (version && version !== versionOf(id)) throw new HttpError(409, 'Map version changed. Reconnect.');
  // Compact (12x12 chunks of packed tiles), gzipped and cached per map version.
  const body = mapBody(id);
  if (!body.gzip || !body.br) await body.zipping;
  const br = !!body.br && acceptsBr(req),
    gzip = !br && !!body.gzip && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
  // A request naming the current version can be kept: an edit makes a new version (and URL).
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': version ? 'private, max-age=86400, immutable' : 'no-store',
    Vary: 'Accept-Encoding',
    ...(br ? {'Content-Encoding': 'br'} : gzip ? {'Content-Encoding': 'gzip'} : {}),
  });
  return res.end(br ? body.br : gzip ? body.gzip : body.text);
}

// /api/events (GET)
function getEvents(ctx, {req, res, sessionParam, url}) {
  const {clientIp, getSession, streamTickets} = ctx;
  checkOrigin(req, 'connections');
  // The event stream (EventSource can't send headers) is opened with a one-time ticket
  // from POST /api/stream-ticket instead of the session token.
  const ticket = url.searchParams.get('ticket');
  let id;
  if (ticket !== null) {
    const t = streamTickets.get(ticket);
    streamTickets.delete(ticket);
    if (!t || t.expires < Date.now()) throw new HttpError(401, 'Stream ticket expired. Reconnect.');
    id = t.id;
  } else id = sessionParam();
  const session = getSession(id);
  // Player.IP for GetPlayerIP (staff MULECHECK); runtime only, never saved.
  session.ip = clientIp(req);
  return ctx.liveRuntime.open(id, req, res);
}

// /api/character-config (GET)
function getCharacterConfig(ctx, {json}) {
  const {characterConfig} = ctx;
  return json(200, {classes: characterConfig.classes, world: characterConfig.world});
}

// /api/welcome (GET)
function getWelcome(ctx, {json}) {
  const {worldOptions} = ctx;
  let news = [];
  try {
    news = JSON.parse(readFileSync(path.join(ROOT, 'data/game/news.json'), 'utf8')).slice(0, 6);
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('The news file could not be read:', error.message);
  }
  const online = ctx.liveRuntime
    ? Object.values(ctx.liveRuntime.players()).filter(s => s.name && s.status !== 25).length
    : 0;
  return json(200, {online, motd: worldOptions.MOTD ?? '', news});
}

// /api/quest-guide (GET)
async function getQuestGuide(ctx, {json, url}) {
  const {questGuide, quests} = ctx;
  const id = Number(url.searchParams.get('id'));
  if (!Number.isInteger(id) || id < 1 || id > 65535) throw new HttpError(400, 'Invalid quest.');
  // A guide still being worked out (after a restart or an edit) answers 202 within a few
  // seconds rather than holding the request (the page asks again).
  const work = questGuide(id);
  if (!quests.some(q => q.id === id)) throw new HttpError(404, 'No such quest.');
  const guide = await Promise.race([work, new Promise(r => setTimeout(() => r(null), 8000).unref?.())]);
  if (!guide) return json(202, {pending: true});
  const {raw, ...page} = guide;
  return json(200, page);
}

// /api/quests (GET)
async function getQuests(ctx, {json, sessionParam, url}) {
  const {describeNotes, getSession, playerRoute, questRoutes, quests, rewardsFor} = ctx;
  const session = getSession(sessionParam()),
    progress = session.quests ?? {completed: [], waypoint: 0};
  // Sorted from the lowest recommended level up; each with what it gives.
  const rewards = rewardsFor();
  const list = quests
    .map(q => ({
      id: q.id,
      name: q.name,
      description: q.description,
      minLevel: q.minLevel,
      pk: q.pk,
      completed: progress.completed.includes(q.id),
      located: questRoutes.located(q.id),
      rewards: rewards.get(q.id)?.text ?? [],
      rewardObjects: (rewards.get(q.id)?.objects ?? []).map(o => ({
        id: o.id,
        name: o.name,
        min: o.min ?? 1,
        max: o.max ?? 1,
      })),
    }))
    .sort((a, b) => a.minLevel - b.minLevel || a.name.localeCompare(b.name));
  let route = null;
  if (url.searchParams.get('route') === '1' && progress.waypoint > 0) {
    const s = session.state,
      found = await playerRoute(session, progress.waypoint);
    route = {
      quest: progress.waypoint,
      from: [s.mapId, s.x, s.y],
      path: found?.path ?? null,
      notes: found ? describeNotes(found) : [],
    };
  }
  return json(200, {version: ctx.questsVersion, quests: list, waypoint: progress.waypoint, route});
}

// /api/account-email (GET)
function getAccountEmail(ctx, {json, sessionParam}) {
  const {getSession, sharedAccounts} = ctx;
  const id = sessionParam();
  getSession(id);
  return json(200, {email: sharedAccounts.emailOf(id)});
}

// /api/prefs (GET)
function getPrefs(ctx, {json, sessionParam}) {
  const {getSession, prefs} = ctx;
  const session = getSession(sessionParam()),
    saved = prefs.get(session);
  return json(200, {data: saved?.data ?? null, at: saved?.at ?? 0});
}

// /api/player-card (GET)
function getPlayerCard(ctx, {json, sessionParam, url}) {
  const {charactersEngine, getSession, guildService, parties} = ctx;
  const session = getSession(sessionParam()),
    slot = Number(url.searchParams.get('id'));
  if (!Number.isInteger(slot) || slot < 1 || slot > 80) throw new HttpError(400, 'Invalid player.');
  const t = ctx.liveRuntime?.players()[slot],
    me = session.state;
  if (!t || t.status === 25 || t.state?.mapId !== me.mapId || !inSight(me.x, me.y, t.state.x, t.state.y))
    throw new HttpError(404, 'Not in sight.');
  const guild = guildService.lookup(t),
    cls = t.character ? charactersEngine.classes.get(t.character.classId) : null;
  const equipment = (t.inventory?.items ?? [])
    .filter(i => i.equipped)
    .sort((a, b) => a.slot - b.slot)
    .map(i => ({objectId: i.objectId, name: i.displayName ?? null}));
  return json(200, {
    id: slot,
    name: t.name,
    level: t.inventory?.level ?? 0,
    className: cls?.name ?? '',
    guild: guild?.guild.name ?? '',
    rank: guild ? guildService.rankName(guild.rank) : '',
    description: String(t.description ?? '').slice(0, 140),
    equipment,
    party: !!parties.of(session) && parties.of(session) === parties.of(t),
    dead: (t.state?.hp ?? 1) <= 0 || !!t.death,
  });
}

// /api/bounties (GET)
function getBounties(ctx, {json, sessionParam}) {
  const {bounties, getSession} = ctx;
  const session = getSession(sessionParam());
  return json(200, bounties.describe(session));
}

// /api/world-events (GET)
function getWorldEvents(ctx, {json, sessionParam}) {
  const {getSession, worldClock, worldEvents} = ctx;
  getSession(sessionParam());
  return json(200, {events: worldEvents(), clock: worldClock()});
}

// /api/bestiary (GET)
function getBestiary(ctx, {json, sessionParam}) {
  const {combatEngine, getSession, inventoryEngine, lastKilled, maps, monsterCatalog} = ctx;
  const session = getSession(sessionParam()),
    killed = session.bestiary ?? {};
  if (!ctx.monsterHomes) {
    ctx.monsterHomes = new Map();
    for (const [mid, m] of maps)
      for (const a of m.spawns ?? [])
        for (const sl of a.monsters ?? [])
          if (sl.monster > 0) {
            const set =
              ctx.monsterHomes.get(sl.monster) ?? ctx.monsterHomes.set(sl.monster, new Set()).get(sl.monster);
            if (set.size < 6) set.add(m.name || `map ${mid}`);
          }
  }
  if (!ctx.monsterRates) {
    ctx.monsterRates = new Map();
    for (const [, m] of maps)
      for (const a of m.spawns ?? [])
        for (const sl of a.monsters ?? [])
          if (sl.monster > 0)
            ctx.monsterRates.set(
              sl.monster,
              Math.min(ctx.monsterRates.get(sl.monster) ?? Infinity, Math.max(1, sl.rate ?? 1)),
            );
  }
  const danger = combatEngine.dangerFor(session),
    now = Date.now();
  const list = Object.entries(killed)
    .map(([id, kills]) => {
      const d = monsterCatalog.monsters.find(m => m.id === Number(id));
      if (!d) return null;
      const drops =
        kills >= 10
          ? [
              ...new Set(
                (d.loot ?? [])
                  .filter(l => l.objectId > 0)
                  .map(l => inventoryEngine.objects.get(l.objectId)?.name)
                  .filter(Boolean),
              ),
            ]
          : null;
      return {
        id: d.id,
        name: d.name,
        sprite: d.sprite,
        kills,
        hp: d.hp,
        danger: danger(d),
        experience: d.experience,
        homes: [...(ctx.monsterHomes.get(d.id) ?? [])],
        drops,
        respawn: ctx.monsterRates.has(d.id) ? Math.max(1, Math.round(ctx.monsterRates.get(d.id) / 2)) : null,
        lastDefeated: lastKilled.has(d.id) ? now - lastKilled.get(d.id) : null,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
  return json(200, {monsters: list, known: monsterCatalog.monsters.length});
}

// /api/item-sources (GET)
function getItemSources(ctx, {json, sessionParam, url}) {
  const {getSession, itemSources} = ctx;
  getSession(sessionParam());
  const id = Number(url.searchParams.get('id'));
  if (!Number.isInteger(id) || id < 1 || id > 65535) throw new HttpError(400, 'Invalid object.');
  const all = itemSources(id),
    order = ['npc', 'floor', 'drop', 'script'];
  return json(200, {
    id,
    sources: [...all].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)).slice(0, 6),
    more: Math.max(0, all.length - 6),
  });
}

// /api/landmarks (GET)
function getLandmarks(ctx, {json, sessionParam}) {
  const {bankEngine, getSession, landmarkCache, maps, mapsVersion, npcCatalog, npcDef, questRoutes, quests} =
    ctx;
  const session = getSession(sessionParam()),
    map = maps.get(session.state.mapId);
  const servicesOf = n => {
    const d = npcDef(n.npc);
    if (!d) return null;
    // shop: sells (or buys) for gold; trade: only swaps one item for another (quest trades).
    const offers = (d.offers ?? []).filter(o => o.giveObjectId > 0),
      gold = o => o.takeObjectId === bankEngine.money || o.giveObjectId === bankEngine.money;
    const services = [
      offers.some(gold) && 'shop',
      offers.length && !offers.some(gold) && 'trade',
      d.flags & 4 && 'sell',
      d.flags & 1 && 'bank',
      d.flags & 2 && 'repair',
    ].filter(Boolean);
    return {x: n.x, y: n.y, name: d.name, services};
  };
  // The NPC marks change only with the map or the NPCs (an edit replaces those objects): kept
  // per map, not worked out again (a scan of every tile of the overworld) on each map change.
  let cached = landmarkCache.get(map?.id);
  if (!cached || cached.map !== map || cached.catalog !== npcCatalog.npcs || cached.maps !== mapsVersion()) {
    const npcs = (map?.npcs ?? []).map(servicesOf).filter(Boolean);
    // One warp away: what the NPCs behind each warp tile offer (a bank inside a building),
    // marked at the warp (one mark per map it leads to, at its first warp tile).
    const behind = new Map();
    for (const t of map?.tiles ?? []) {
      if (!t || t.att !== 2) continue;
      const to = t.attData[0] * 256 + t.attData[1];
      if (to === map.id || behind.has(to)) continue;
      const inside = maps.get(to);
      if (!inside) continue;
      const offers = (inside.npcs ?? []).map(servicesOf).filter(n => n?.services.length);
      if (offers.length)
        behind.set(to, {
          x: t.x,
          y: t.y,
          via: inside.name,
          name: offers.map(n => n.name).join(', '),
          services: [...new Set(offers.flatMap(n => n.services))],
        });
    }
    cached = {map, catalog: npcCatalog.npcs, maps: mapsVersion(), npcs: [...npcs, ...behind.values()]};
    landmarkCache.set(map?.id, cached);
  }
  const npcs = cached.npcs;
  const questStarts = [];
  // One mark per quest not yet completed: its first Quest tile on this map.
  const done = new Set(session.quests?.completed ?? []);
  for (const q of quests) {
    if (done.has(q.id)) continue;
    const t = (questRoutes.targets.get(q.id) ?? []).find(t => t.mapId === map?.id);
    if (t) questStarts.push({x: t.x, y: t.y, quest: q.id, name: q.name, minLevel: q.minLevel});
  }
  return json(200, {mapId: map?.id ?? 0, npcs, quests: questStarts});
}

// /api/walk-route (GET)
async function getWalkRoute(ctx, {json, sessionParam, url}) {
  const {getSession, maps, questRoutes} = ctx;
  const session = getSession(sessionParam()),
    s = session.state,
    map = maps.get(s.mapId);
  const x = Number(url.searchParams.get('x')),
    y = Number(url.searchParams.get('y'));
  if (
    !map ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    y < 0 ||
    x >= map.width ||
    y >= map.height
  )
    throw new HttpError(400, 'Invalid place.');
  const keys = [...new Set((session.inventory?.items ?? []).map(i => i.objectId))];
  // A long search runs in slices (the server keeps serving everyone meanwhile); one at a
  // time per player, at most one a second.
  const now = Date.now();
  if (session.walkRouting || now - (session.walkRoutedAt ?? 0) < 1000)
    throw new HttpError(429, 'Still working out the last way; try again in a moment.');
  session.walkRouting = true;
  session.walkRoutedAt = now;
  let found;
  try {
    found = await questRoutes.detailAsync({mapId: s.mapId, x: s.x, y: s.y}, 0, {
      keys,
      ends: [{mapId: s.mapId, x, y}],
      limit: 600000,
      rounds: 4,
      replan: false,
    });
  } finally {
    session.walkRouting = false;
  }
  // Walking does what stepping does: plates and lever tiles on the way open their gates
  // as the walker crosses them. A way that needs more (picking up a key, clicking
  // something, a key door without its key) is not walked: the reply says why.
  // (A key door needs its key used on it, so it isn't walked through either.)
  const walkable = n =>
    ['edge', 'warp', 'script'].includes(n.kind) ||
    (n.kind === 'key' && ['plate', 'lever', 'script'].includes(n.from)) ||
    (n.kind === 'locked' && n.opens);
  const needsHands = n => !walkable(n);
  if (found?.end && found.notes.some(needsHands))
    return json(200, {
      path: null,
      reason:
        'The way there needs keys found or doors opened on the way: follow a quest guide, or walk on yourself.',
    });
  return json(200, {path: found?.end ? found.path : null});
}

// /api/state, /api/shop, /api/bank (GET)
function getStateView(ctx, {json, sessionParam, url}) {
  const {bankEngine, getSession, maps, shops, snapshot} = ctx;
  const id = sessionParam();
  const session = getSession(id);
  const map = maps.get(session.state.mapId);
  if (url.pathname === '/api/bank') return json(200, {bank: bankEngine.describe(session, map)});
  if (url.pathname === '/api/shop') return json(200, {shop: shops.describe(map)});
  return json(200, snapshot(id, session));
}

// /api/stream-ticket (POST)
async function postStreamTicket(ctx, {json, req}) {
  const {getSession, streamTickets} = ctx;
  checkOrigin(req);
  const data = await body(req);
  if (Object.keys(data).some(k => k !== 'sessionId')) throw new HttpError(400, 'Invalid ticket request.');
  getSession(data.sessionId);
  const now = Date.now();
  if (streamTickets.size > 4096)
    for (const [k, t] of streamTickets) if (t.expires < now) streamTickets.delete(k);
  // At most 4 unused tickets per player (an older one is dropped): one player asking for tickets
  // in a loop could otherwise fill the table and keep everyone else from connecting.
  const mine = [...streamTickets].filter(([, t]) => t.id === data.sessionId && t.expires >= now);
  for (const [k] of mine.slice(0, Math.max(0, mine.length - 3))) streamTickets.delete(k);
  if (streamTickets.size > 8192) throw new HttpError(503, 'Too many connections are opening. Try again.');
  const ticket = randomUUID();
  streamTickets.set(ticket, {id: data.sessionId, expires: now + 60000});
  return json(200, {ticket});
}
