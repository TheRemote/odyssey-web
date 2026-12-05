// Gameplay POSTs: /api/repair, /api/cast, /api/click, /api/skill, /api/command, /api/bank, /api/trade.
// Called from gameRoutes (server/routes/game.mjs) with the request's locals (l).
import {HttpError} from '../../common.mjs';
import {NEXT} from '../../context.mjs';
import {inBounds, npcNear, tileAt} from '../../../game/world/map.mjs';
import {inSight} from '../../../public/viewport.mjs';

// NEXT if the request is none of these.
export async function actionRoutes(ctx, l) {
  const {data, execute, reply, session, url} = l;
  const {
    KEYWORDS,
    affixes,
    bankEngine,
    charactersEngine,
    combatEngine,
    durabilityText,
    guildService,
    guildVaultAction,
    inventoryEngine,
    maps,
    npcCatalog,
    parties,
    placeOf,
    repairs,
    rng,
    runLiveHook,
    shops,
    skillsEngine,
    spells,
    withHook,
  } = ctx;
  if (url.pathname === '/api/repair') return handleRepair(ctx, {data, execute, reply, session});
  if (url.pathname === '/api/cast') return handleCast(ctx, {data, execute, reply, session});
  if (url.pathname === '/api/click') return handleClick(ctx, {data, execute, reply, session});
  if (url.pathname === '/api/skill') return handleSkill(ctx, {data, execute, reply, session});
  if (url.pathname === '/api/command') return handleCommand(ctx, {data, execute, reply, session});
  if (url.pathname === '/api/bank') return handleBank(ctx, {data, execute, reply, session});
  if (url.pathname === '/api/trade') return handleTrade(ctx, {data, execute, reply, session});
  return NEXT;
}

// /api/repair
function handleRepair(ctx, {data, execute, reply, session}) {
  const {placeOf, repairs} = ctx;
  if (Object.keys(data).some(k => k !== 'sessionId'))
    throw new HttpError(400, 'Repair costs and owned items are server-selected.');
  const result = execute(() => repairs.repairAll(session, placeOf(session)));
  return reply(result);
}

// /api/cast
function handleCast(ctx, {data, execute, reply, session}) {
  const {charactersEngine, runLiveHook, spells, withHook} = ctx;
  if (Object.keys(data).some(k => !['sessionId', 'spellId'].includes(k)) || !Number.isInteger(data.spellId))
    throw new HttpError(400, 'Only spellId is accepted; effects, targets and costs are server-owned.');
  // modProcess.bas Case 84: class bit + level, 450 ms cast timer, then spell<n>.
  return reply(
    execute(() => {
      const d = spells.definitions.find(d => d.Number === data.spellId),
        now = Date.now();
      if (!d || !spells.eligible(session, d))
        return {ok: false, event: 'blocked', message: 'You cannot cast that spell.'};
      if (session.state.hp <= 0 || session.death)
        return {ok: false, event: 'blocked', message: 'You are dead!'};
      if (now <= (session.spellState?.readyAt ?? 0)) return {ok: false, event: 'cooldown', message: ''};
      session.spellState = {readyAt: now + 450};
      const r = runLiveHook(session, `SPELL${data.spellId}`, []);
      if (r.error)
        return withHook(
          {
            ok: false,
            event: 'blocked',
            message: `${d.Name} stopped with a script error; staff can see it in the server log.`,
          },
          r,
        );
      if (session.character) charactersEngine.apply(session);
      return withHook({ok: true, event: 'cast', spellId: data.spellId}, r);
    }),
  );
}

// /api/click
function handleClick(ctx, {data, execute, reply, session}) {
  const {
    affixes,
    combatEngine,
    durabilityText,
    guildService,
    inventoryEngine,
    maps,
    npcCatalog,
    runLiveHook,
    withHook,
  } = ctx;
  if (
    Object.keys(data).some(k => !['sessionId', 'x', 'y'].includes(k)) ||
    ![data.x, data.y].every(Number.isInteger)
  )
    throw new HttpError(400, 'Click a tile.');
  {
    const here = maps.get(session.state.mapId);
    if (
      !here ||
      !inBounds(here, data.x, data.y) ||
      !inSight(session.state.x, session.state.y, data.x, data.y)
    )
      throw new HttpError(400, 'Click a tile you can see.');
  }
  // frmMain picViewport_MouseDown (left button): what is on the tile, and
  // packet 91 (MAPCLICK<map>_<x>_<y>) on an attribute-12 tile.
  return reply(
    execute(() => {
      const map = maps.get(session.state.mapId),
        {x, y} = data,
        lines = [];
      for (const [slot, s] of Object.entries(ctx.liveRuntime.players())) {
        if (
          s === session ||
          !s.name ||
          s.state.mapId !== map.id ||
          s.state.x !== x ||
          s.state.y !== y ||
          [9, 25].includes(s.status)
        )
          continue;
        const guild = guildService.lookup(s)?.guild;
        void slot;
        lines.push(guild ? `You see ${s.name}, member of the guild "${guild.name}"!` : `You see ${s.name}!`);
      }
      // World merge: clicking an NPC's tile opens its menu when the player is within reach.
      const npc = (map.npcs ?? []).find(n => n.x === x && n.y === y);
      if (npc) {
        const def = npcCatalog.npcs.find(n => n.id === npc.npc),
          near = npcNear(map, session.state.x, session.state.y);
        if (def && near?.id === npc.id)
          return {
            ok: true,
            event: 'npc',
            notices: [{text: `${def.name} says, "${def.greeting ?? ''}"`, color: 15}],
            npcMenu: {
              id: npc.id,
              name: def.name,
              greeting: def.greeting ?? '',
              talk: (def.sayings ?? []).filter(t => typeof t === 'string' && t.trim()).length,
              shop: (def.offers ?? []).some(o => o.giveObjectId > 0),
              bank: !!(def.flags & 1),
              repair: !!(def.flags & 2),
              sell: !!(def.flags & 4),
            },
          };
        if (def)
          return {ok: true, event: 'look', notices: [{text: `${def.name} is too far away.`, color: 7}]};
      }
      const monster = combatEngine.monsterOn(session, x, y);
      if (monster?.monsterId > 0)
        lines.push(`You see a ${combatEngine.monsters.get(monster.monsterId)?.name ?? ''}!`);
      const area = combatEngine.services.mapSlots.at(map.id, x, y);
      for (const item of area ? combatEngine.shared.ground.list(area) : []) {
        if (item.x !== x || item.y !== y) continue;
        const object = inventoryEngine.objects.get(item.objectId);
        if (!object) continue;
        const named = affixes.name(item, object);
        if ([6, 11].includes(object.type)) lines.push(`You see ${item.value} ${object.name}!`);
        else if ([1, 2, 3, 4].includes(object.type))
          lines.push(
            `You see a ${named}!  Condition: ${object.flags & 2 ? 'Indestructible' : durabilityText(item.value, object.data?.[0] ?? 0)}`,
          );
        else if (object.type === 7) lines.push(`You see a ${named}!!`);
        else lines.push(`You see a ${object.name}!`);
      }
      const tile = tileAt(map, x, y);
      let result = {ok: true, event: 'look', notices: lines.map(text => ({text, color: 7}))};
      if (tile && (tile.att === 12 || tile.att2 === 12))
        return withHook(result, runLiveHook(session, `MAPCLICK${map.id}_${x}_${y}`, []));
      if (!lines.length) result.notices.push({text: 'You see nothing special.', color: 7});
      return result;
    }),
  );
}

// /api/skill
function handleSkill(ctx, {data, execute, reply, session}) {
  const {runLiveHook, skillsEngine, withHook} = ctx;
  if (
    Object.keys(data).some(k => !['sessionId', 'skillId'].includes(k)) ||
    !Number.isInteger(data.skillId) ||
    data.skillId < 1 ||
    data.skillId > 10
  )
    throw new HttpError(400, 'Only skillId 1–10 is accepted; tiles, rolls and rewards are server-owned.');
  // modProcess.bas Case 78 → modSkills.bas ProcessSkillData (game/players/skills.mjs):
  // level-up line, then the script's own lines, then the catch/find line.
  return reply(
    execute(() => {
      const {
        hook,
        after = [],
        ...result
      } = skillsEngine.use(session, data.skillId, {
        runHook: (name, params) => runLiveHook(session, name, params),
      });
      const merged = withHook(result, hook);
      return {...merged, notices: [...(merged.notices ?? []), ...after]};
    }),
  );
}

// /api/command
function handleCommand(ctx, {data, execute, reply, session}) {
  const {KEYWORDS, bankEngine, parties, placeOf, rng, runLiveHook, withHook} = ctx;
  if (typeof data.command !== 'string' || data.command.length > 255 || /[^\x20-\x7e]/.test(data.command))
    throw new HttpError(400, 'Commands are 1–255 printable ASCII characters.');
  if (data.command.trim().toLowerCase() !== '/bank') {
    // Client sends unknown /commands as opcode 62; the COMMAND script decides (modProcess.bas Case 62).
    // /party is the party system's (it was the COMMAND script's, on player flags).
    const typed = data.command.trim().replace(/^\//, '').split(/\s+/);
    if (typed[0].toLowerCase() === 'party')
      return reply(execute(() => parties.command(session, typed.slice(1), rng)));
    // /quests: the Quests panel (the browser opens it) replaced the QuestLog script's list.
    if (typed[0].toLowerCase() === 'quests') return reply({ok: true, event: 'quests'});
    const words = KEYWORDS(data.command.trim().replace(/^\//, '')).slice(0, 4);
    while (words.length < 4) words.push('');
    return reply(
      execute(() => {
        const r = runLiveHook(session, 'COMMAND', words);
        if (r.error)
          return withHook(
            {
              ok: false,
              event: 'blocked',
              message: 'That command’s script stopped with an error; staff can see it in the server log.',
            },
            r,
          );
        return withHook(
          r.value === 0
            ? {ok: false, event: 'blocked', message: 'Invalid command.'}
            : {ok: true, event: 'command'},
          r,
        );
      }),
    );
  }
  // Client frmMain.frm:3671-3679; server opcode56:2629-2640.
  // This opens an authorized view, never transfers money or items.
  const allowed = session.state.hp > 0 && bankEngine.describe(session, placeOf(session)) !== null;
  return reply({
    ok: allowed,
    event: allowed ? 'openBank' : 'blocked',
    message: allowed ? 'Bank vault opened.' : 'This is not a bank!',
  });
}

// /api/bank
function handleBank(ctx, {data, execute, reply, session}) {
  const {bankEngine, guildVaultAction, placeOf} = ctx;
  if (data.action === 'moveItem') {
    if (![data.slot, data.to].every(n => Number.isInteger(n) && n >= 1 && n <= 30) || data.slot === data.to)
      throw new HttpError(400, 'Invalid bank item slot.');
    return reply(execute(() => bankEngine.move(session, placeOf(session), data.slot, data.to)));
  }
  if (data.action === 'guildDeposit' || data.action === 'guildWithdraw') {
    if (
      !Number.isInteger(data.slot) ||
      data.slot < 1 ||
      data.slot > (data.action === 'guildDeposit' ? 20 : 30) ||
      (Object.hasOwn(data, 'amount') &&
        (!Number.isInteger(data.amount) || data.amount < 1 || data.amount > 2147483647))
    )
      throw new HttpError(400, 'Invalid guild vault request.');
    return reply(
      execute(() =>
        guildVaultAction(session, placeOf(session), {
          action: data.action,
          slot: data.slot,
          amount: data.amount,
        }),
      ),
    );
  }
  if (!['depositMoney', 'withdrawMoney', 'depositItem', 'withdrawItem'].includes(data.action))
    throw new HttpError(400, 'Invalid bank action.');
  const item = data.action.endsWith('Item');
  if (
    item &&
    (!Number.isInteger(data.slot) || data.slot < 1 || data.slot > (data.action === 'depositItem' ? 20 : 30))
  )
    throw new HttpError(400, 'Invalid bank item slot.');
  if (
    (!item || Object.hasOwn(data, 'amount')) &&
    (!Number.isInteger(data.amount) || data.amount < 1 || data.amount > 2147483647)
  )
    throw new HttpError(400, 'Invalid bank amount.');
  const request = {action: data.action};
  if (item) request.slot = data.slot;
  if (Object.hasOwn(data, 'amount')) request.amount = data.amount;
  const result = execute(() => bankEngine.action(session, placeOf(session), request));
  return reply(result);
}

// /api/trade
function handleTrade(ctx, {data, execute, reply, session}) {
  const {placeOf, shops} = ctx;
  if (!Number.isInteger(data.offerIndex) || data.offerIndex < 0 || data.offerIndex > 9)
    throw new HttpError(400, 'Invalid NPC offer index.');
  const result = execute(() => shops.trade(session, placeOf(session), data.offerIndex));
  return reply(result);
}
