// Gameplay POSTs: /api/bounties, /api/report, /api/party, /api/prefs, /api/npc, /api/guild, /api/info.
// Called from gameRoutes (server/routes/game.mjs).
import {HttpError} from '../../common.mjs';
import {NEXT} from '../../context.mjs';
import {giveObject} from '../../../game/items/inventory.mjs';

// NEXT if the request is none of these.
export async function socialRoutes(ctx, l) {
  const {data, execute, json, reply, session, url} = l;
  const {
    PREFS_MAX,
    bounties,
    characterConfig,
    charactersEngine,
    prefs,
    guildService,
    inventoryEngine,
    maps,
    npcTalk,
    parties,
    reports,
    rng,
    sessions,
    sharedAccounts,
    withHook,
    worldOptions,
  } = ctx;
  if (url.pathname === '/api/bounties') return handleBounties(ctx, {data, execute, reply, session});
  // Reporting a player or a bug: kept for staff (the inspector's Reports); staff online are told.
  if (url.pathname === '/api/report') return handleReport(ctx, {data, execute, reply, session});
  // The party panel's buttons (the same as /party <word>).
  if (url.pathname === '/api/party') return handleParty(ctx, {data, execute, reply, session});
  if (url.pathname === '/api/prefs') return handlePrefs(ctx, {data, json, session});
  if (url.pathname === '/api/npc') return handleNpc(ctx, {data, execute, reply, session});
  if (url.pathname === '/api/guild') return handleGuild(ctx, {data, execute, reply, session});
  // Read-only lookups for /who, /guild who, /motd and /ping (frmMain.frm).
  if (url.pathname === '/api/info') return handleInfo(ctx, {data, json, session});
  return NEXT;
}

// /api/bounties
function handleBounties(ctx, {data, execute, reply, session}) {
  const {bounties, characterConfig, charactersEngine, inventoryEngine} = ctx;
  if (
    data.action !== 'claim' ||
    typeof data.key !== 'string' ||
    data.key.length > 20 ||
    Object.keys(data).some(k => !['sessionId', 'action', 'key'].includes(k))
  )
    throw new HttpError(400, 'Invalid bounty request.');
  return reply(
    execute(() => {
      const gold = inventoryEngine.objects.get(6);
      const r = bounties.claim(session, data.key);
      if (!r.ok) return {ok: false, event: 'blocked', message: r.message};
      if (r.reward.gold > 0 && !giveObject(session.inventory.items, 6, gold, r.reward.gold)) {
        session.bounties.claimed = session.bounties.claimed.filter(k => k !== data.key);
        return {ok: false, event: 'blocked', message: 'Make room in your bag for the gold first.'};
      }
      const max = characterConfig.world.MaxLevel;
      let level = session.inventory.level,
        xp = 0;
      if (level < max) {
        xp = r.reward.experience;
        session.character.experience = Math.min(2147483647, session.character.experience + xp);
        // As a kill's experience: reaching the next level starts it at 0 (GainExp).
        if (session.character.experience >= Math.floor(1000 * level ** 1.3)) {
          session.inventory.level++;
          session.character.experience = 0;
        }
        charactersEngine.apply(session);
      }
      return {
        ok: true,
        event: 'bounty',
        message: `Bounty claimed: ${r.reward.gold.toLocaleString()} gold${xp ? ` and ${xp.toLocaleString()} experience` : ''}.`,
      };
    }),
  );
}

// /api/report
function handleReport(ctx, {data, execute, reply, session}) {
  const {maps, reports} = ctx;
  if (Object.keys(data).some(k => !['sessionId', 'kind', 'target', 'text'].includes(k)))
    throw new HttpError(400, 'Invalid report.');
  if (!session.name) throw new HttpError(409, 'Choose a name first.');
  const s = session.state,
    r = reports.add(
      {kind: data.kind, target: data.target ?? '', text: data.text},
      {account: session.accountUsername, name: session.name},
      {mapId: s.mapId, map: maps.get(s.mapId)?.name ?? '', x: s.x, y: s.y},
    );
  if (!r.ok) return reply({ok: false, event: 'blocked', message: r.message});
  const self = ctx.liveRuntime.slot(session),
    what =
      r.report.kind === 'player'
        ? `${session.name} reported ${r.report.target}`
        : `${session.name} reported a bug`;
  const staffOnline = Object.entries(ctx.liveRuntime.players()).filter(
    ([slot, p]) => (p.access ?? 0) >= 1 && Number(slot) !== self,
  );
  return reply(
    execute(() => ({
      ok: true,
      event: 'report',
      message: 'Thank you. Your report has been sent to the staff.',
      deliveries: staffOnline.map(([slot]) => ({
        player: Number(slot),
        text: `[Report] ${what} (see the inspector's Reports).`,
        color: 13,
      })),
    })),
  );
}

// /api/party
function handleParty(ctx, {data, execute, reply, session}) {
  const {parties, rng} = ctx;
  const actions = [
    'invite',
    'join',
    'decline',
    'leave',
    'leader',
    'boot',
    'roll',
    'chat',
    'who',
    'list',
    'loot',
  ];
  if (
    !actions.includes(data.action) ||
    Object.keys(data).some(k => !['sessionId', 'action', 'playerId', 'text'].includes(k)) ||
    (data.playerId !== undefined &&
      (!Number.isInteger(data.playerId) || data.playerId < 1 || data.playerId > 80)) ||
    (data.text !== undefined && (typeof data.text !== 'string' || data.text.length > 255))
  )
    throw new HttpError(400, 'Invalid party request.');
  const target = data.playerId ? (ctx.liveRuntime.players()[data.playerId] ?? null) : null;
  return reply(
    execute(() => {
      switch (data.action) {
        case 'invite':
          return parties.invite(session, target);
        case 'join':
          return parties.accept(session);
        case 'decline':
          return parties.decline(session);
        case 'leave':
          return parties.leave(session);
        case 'leader':
          return parties.lead(session, target);
        case 'boot':
          return parties.boot(session, target);
        case 'roll':
          return parties.roll(session, rng);
        case 'chat':
          return parties.chat(session, data.text);
        case 'loot':
          return parties.setLoot(session, String(data.text ?? ''));
        case 'who':
          return parties.who(session);
        default:
          return parties.list(session);
      }
    }),
  );
}

// /api/prefs
function handlePrefs(ctx, {data, json, session}) {
  const {PREFS_MAX, prefs} = ctx;
  if (
    Object.keys(data).some(k => !['sessionId', 'data'].includes(k)) ||
    typeof data.data !== 'string' ||
    data.data.length > PREFS_MAX
  )
    throw new HttpError(400, 'Settings are JSON text up to 200,000 characters.');
  try {
    const v = JSON.parse(data.data);
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw 0;
  } catch {
    throw new HttpError(400, 'Settings must be a JSON object.');
  }
  if (!session.name) throw new HttpError(409, 'Choose a name first.');
  prefs.set(session, data.data);
  return json(200, {ok: true});
}

// /api/npc
function handleNpc(ctx, {data, execute, reply, session}) {
  const {npcTalk} = ctx;
  if (data.action !== 'talk' || Object.keys(data).some(k => !['sessionId', 'action'].includes(k)))
    throw new HttpError(400, 'Invalid NPC request.');
  if (session.state.hp <= 0 || session.death)
    return reply({ok: false, event: 'blocked', message: 'You are dead!'});
  return reply(execute(() => npcTalk(session)));
}

// /api/guild
function handleGuild(ctx, {data, execute, reply, session}) {
  const {guildService, sessions, sharedAccounts, withHook} = ctx;
  const fields = {
    create: ['name'],
    invite: ['target'],
    join: [],
    decline: [],
    leave: [],
    kick: ['slot'],
    rank: ['slot', 'rank'],
    pay: ['amount'],
    declare: ['targetGuildId', 'type'],
    undeclare: ['targetGuildId'],
    buyHall: [],
    leaveHall: [],
    disband: [],
    motd: ['text'],
    balance: [],
    hallInfo: [],
    viewMotd: [],
    restoreSprite: [],
    sprite: ['sprite'],
    resetStats: [],
    clearSprite: [],
  }[data.action];
  if (!fields) throw new HttpError(400, 'Invalid guild action.');
  if (Object.keys(data).some(k => !['sessionId', 'action', ...fields].includes(k)))
    throw new HttpError(400, 'Unsupported guild fields.');
  if (session.state.hp <= 0 || session.death)
    return reply({ok: false, event: 'blocked', message: 'You are dead!'});
  const online = Object.values(ctx.liveRuntime.players());
  // A guild hook's output (messages, effects) joins the action's reply.
  const hooked = r => {
    if (!r?.hook) return r;
    const {hook, ...rest} = r;
    return withHook(rest, hook);
  };
  return reply(
    execute(() => {
      switch (data.action) {
        case 'create':
          return guildService.create(session, data.name, {
            players: [...sessions.values()],
            accounts: [...sharedAccounts.accounts.values()],
          });
        case 'invite': {
          if (typeof data.target !== 'string' || data.target.length > 15)
            return {ok: false, event: 'blocked', message: 'Enter a character name.'};
          const target = online.find(
            s => s.name && s.name.toUpperCase() === data.target.trim().toUpperCase(),
          );
          const r = guildService.invite(session, target);
          delete r.notify;
          return hooked(r);
        }
        case 'join':
          return hooked(guildService.join(session));
        case 'decline':
          return guildService.decline(session);
        case 'leave':
          return hooked(guildService.leave(session, online));
        case 'kick':
          return guildService.kick(session, data.slot, online);
        case 'rank':
          return guildService.setRank(session, data.slot, data.rank, online);
        case 'pay':
          return guildService.payBank(session, data.amount);
        case 'declare':
          return guildService.declare(session, data.targetGuildId, data.type);
        case 'undeclare':
          return guildService.undeclare(session, data.targetGuildId);
        case 'buyHall':
          return guildService.buyHall(session);
        case 'leaveHall':
          return guildService.leaveHall(session);
        case 'disband':
          return guildService.disband(session, online);
        case 'motd':
          return guildService.setMotd(session, data.text);
        case 'sprite':
          return guildService.chooseSprite(session, data.sprite);
        case 'balance':
          return guildService.balance(session);
        case 'hallInfo':
          return guildService.hallReport(session);
        case 'viewMotd':
          return guildService.viewMotd(session);
        case 'resetStats':
          return guildService.resetStats(session);
        case 'clearSprite':
          return guildService.clearSprite(session);
        case 'restoreSprite':
          return guildService.restoreSprite(session);
      }
    }),
  );
}

// /api/info
function handleInfo(ctx, {data, json, session}) {
  const {worldOptions} = ctx;
  if (
    Object.keys(data).some(k => !['sessionId', 'topic'].includes(k)) ||
    !['who', 'guildwho', 'motd', 'ping'].includes(data.topic)
  )
    throw new HttpError(400, 'Invalid info request.');
  const others = Object.values(ctx.liveRuntime.players()).filter(s => s !== session && s.name);
  if (data.topic === 'who')
    return json(200, {ok: true, names: others.filter(s => s.status !== 25).map(s => s.name)});
  if (data.topic === 'guildwho')
    return json(200, {
      ok: true,
      inGuild: session.guild > 0,
      names: session.guild > 0 ? others.filter(s => s.guild === session.guild).map(s => s.name) : [],
    });
  if (data.topic === 'motd') return json(200, {ok: true, motd: worldOptions.MOTD});
  return json(200, {ok: true});
}
