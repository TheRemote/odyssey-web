// Gameplay POSTs: /api/jump (developer tool), /api/chat, /api/tell, /api/look, /api/description,
// /api/identity, /api/appearance, /api/character. Called from gameRoutes (server/routes/game.mjs).
import {HttpError} from '../../common.mjs';
import {NEXT} from '../../context.mjs';

// NEXT if the request is none of these.
export async function characterRoutes(ctx, l) {
  const {data, execute, reply, session, url} = l;
  const {
    appearance,
    characterConfig,
    charactersEngine,
    chatSystem,
    combatEngine,
    createdCharacters,
    devJump,
    enterGame,
    guildChat,
    guildService,
    identity,
    legacy,
    mapChat,
    maps,
    privateTells,
    sessions,
    sharedAccounts,
    startCharacter,
    world,
  } = ctx;
  if (url.pathname === '/api/jump') return handleJump(ctx, {data, execute, reply, session});
  if (url.pathname === '/api/chat') return handleChat(ctx, {data, execute, reply, session});
  if (url.pathname === '/api/tell') return handleTell(ctx, {data, execute, reply, session});
  if (url.pathname === '/api/look') return handleLook(ctx, {data, execute, reply, session});
  if (url.pathname === '/api/description') return handleDescription(ctx, {data, execute, reply, session});
  if (url.pathname === '/api/identity') return handleIdentity(ctx, {data, execute, reply, session});
  if (url.pathname === '/api/appearance') return handleAppearance(ctx, {data, execute, reply, session});
  if (url.pathname === '/api/character') return handleCharacter(ctx, {data, execute, reply, session});
  return NEXT;
}

// /api/jump
function handleJump(ctx, {data, execute, reply, session}) {
  const {charactersEngine, combatEngine, devJump, legacy, maps, world} = ctx;
  if (!devJump) throw new HttpError(403, 'Map jumping is a developer tool and is disabled on this server.');
  if (session.death) throw new HttpError(400, 'Await resurrection before exploration jump.');
  // An original map number lands in its block of the world map it became
  // (docs/world-merge.md); any other number is a map of its own.
  const block = Number.isInteger(data.mapId) ? legacy[data.mapId] : null,
    target = block ? {mapId: block.map, x: block.x + 5, y: block.y + 5} : {mapId: data.mapId, x: 5, y: 5};
  if (!Number.isInteger(target.mapId) || !maps.has(target.mapId)) throw new HttpError(400, 'Unknown map ID.');
  const oldMapId = session.state.mapId;
  execute(() => {
    session.state = world.createState(target.mapId, target.x, target.y);
    delete session.projectile;
    delete session.effect;
    // Jumping re-derives vitals for classed characters instead of
    // leaving exploration defaults behind.
    if (session.character !== undefined) charactersEngine.apply(session, {initialize: true});
    return {ok: true, event: 'jump', message: 'Exploration jump — not a gameplay ability.'};
  });
  if (combatEngine.shared?.world) combatEngine.shared.world.leave(session, oldMapId);
  if (combatEngine.shared?.world) combatEngine.shared.world.enter(session, session.state.mapId);
  return reply({ok: true, event: 'jump', message: 'Exploration jump — not a gameplay ability.'});
}

// /api/chat
function handleChat(ctx, {data, execute, reply, session}) {
  const {chatSystem, guildChat, guildService, mapChat, maps} = ctx;
  const {channel, text} = data;
  const map = maps.get(session.state.mapId);
  // MapChat channels (emote, yell)
  if (['emote', 'yell'].includes(channel)) {
    if (Object.keys(data).some(k => !['sessionId', 'channel', 'text'].includes(k)) || !mapChat.valid(data))
      throw new HttpError(400, 'Use a supported channel and 1–512 printable ASCII characters.');
    return reply(execute(() => mapChat.send(session, data, ctx.liveRuntime.players(), map)));
  }
  // New ChatSystem channels (say, broadcast, guild)
  if (['say', 'broadcast', 'guild'].includes(channel)) {
    if (!chatSystem.valid(text))
      throw new HttpError(400, 'Use a supported channel and 1–512 printable ASCII characters.');
    if (channel === 'guild') {
      const record = guildService.sync(session);
      if (!record) return reply({ok: false, event: 'blocked', message: 'You are not in a guild.'});
      const guildMembers = record.members;
      return reply(execute(() => guildChat.chat(session, {text}, guildMembers, ctx.liveRuntime.players())));
    }
    if (channel === 'say') {
      return reply(
        execute(() => {
          // The NPC's say lines (modProcess.bas Case 6 spoke one at random after a say) are
          // now the Talk button's (npcTalk), in order.
          return chatSystem.say(session, {text}, ctx.liveRuntime.players(), map);
        }),
      );
    }
    if (channel === 'broadcast') {
      return reply(execute(() => chatSystem.broadcast(session, {text}, ctx.liveRuntime.players(), map)));
    }
  }
  throw new HttpError(400, 'Unsupported chat channel.');
}

// /api/tell
function handleTell(ctx, {data, execute, reply, session}) {
  const {privateTells} = ctx;
  if (Object.keys(data).some(k => !['sessionId', 'target', 'text'].includes(k)) || !privateTells.valid(data))
    throw new HttpError(400, 'Use a recipient character name and 1–512 printable ASCII characters.');
  return reply(execute(() => privateTells.send(session, data, ctx.liveRuntime.players())));
}

// /api/look
function handleLook(ctx, {data, execute, reply, session}) {
  const {charactersEngine, combatEngine, guildService} = ctx;
  if (
    Object.keys(data).some(k => !['sessionId', 'playerId'].includes(k)) ||
    !Number.isInteger(data.playerId) ||
    data.playerId < 1 ||
    data.playerId > 80
  )
    throw new HttpError(400, 'Select a connected public player slot (1–80).');
  // The inspect window: the CLICKPLAYER lines and description (still said in chat), and
  // what the player looks like up close: class, level, guild and what they wear.
  return reply(
    execute(() => {
      const r = combatEngine.inspectPlayer(session, data.playerId),
        t = ctx.liveRuntime.players()[data.playerId];
      if (!r?.inspection || !t) return r;
      const guild = guildService.lookup(t)?.guild,
        cls = t.character ? charactersEngine.classes.get(t.character.classId) : null;
      const equipment = (t.inventory?.items ?? [])
        .filter(i => i.equipped)
        .map(i => ({objectId: i.objectId, name: i.displayName ?? null, value: i.value ?? 0}));
      // Shown in the window instead of chat (sounds still play).
      return {
        ...r,
        notices: (r.notices ?? []).filter(n => n.sound),
        inspection: {
          ...r.inspection,
          level: t.inventory?.level ?? 0,
          className: cls?.name ?? '',
          guild: guild?.name ?? '',
          equipment,
        },
      };
    }),
  );
}

// /api/description
function handleDescription(ctx, {data, execute, reply, session}) {
  const {identity} = ctx;
  if (
    Object.keys(data).some(k => !['sessionId', 'description'].includes(k)) ||
    !identity.validDescription(data.description)
  )
    throw new HttpError(400, 'Use 1–255 printable ASCII characters.');
  return reply(execute(() => identity.setDescription(session, data.description)));
}

// /api/identity
function handleIdentity(ctx, {data, execute, reply, session}) {
  const {combatEngine, enterGame, identity, sessions, sharedAccounts} = ctx;
  if (
    Object.keys(data).some(k => !['sessionId', 'name'].includes(k)) ||
    identity.normalize(data.name) === null
  )
    throw new HttpError(
      400,
      'Invalid character name. Use 3–15 ASCII letters, numbers, spaces or underscores.',
    );
  const named = execute(() =>
    identity.choose(session, data.name, {
      players: [...sessions.values()],
      accounts: [...sharedAccounts.accounts.values()],
      guilds: [...combatEngine.shared.guilds.guilds.values()],
    }),
  );
  const answer = reply(named);
  if (named?.ok !== false) enterGame(data.sessionId);
  return answer;
}

// /api/appearance
function handleAppearance(ctx, {data, execute, reply, session}) {
  const {appearance, enterGame} = ctx;
  if (Object.keys(data).some(k => !['sessionId', 'gender'].includes(k)) || ![0, 1].includes(data.gender))
    throw new HttpError(400, 'Only original gender 0 or 1 is accepted; sprite and class are server-owned.');
  const result = execute(() => appearance.choose(session, data.gender));
  const answer = reply(result);
  if (result?.ok !== false) enterGame(data.sessionId);
  return answer;
}

// /api/character
function handleCharacter(ctx, {data, execute, reply, session}) {
  const {characterConfig, charactersEngine, createdCharacters, enterGame, startCharacter} = ctx;
  if (!Number.isInteger(data.classId) || data.classId < 1 || data.classId > characterConfig.classes.length)
    throw new HttpError(400, 'Invalid character class.');
  const result = execute(() => {
    const r = charactersEngine.select(session, data.classId);
    if (r?.ok !== false) startCharacter(session);
    return r;
  });
  if (result?.ok !== false) createdCharacters.add(session);
  const answer = reply(result);
  if (result?.ok !== false) enterGame(data.sessionId);
  return answer;
}
