// /api/god: staff commands (Server/modProcess.bas ProcessGodCommand), by access level.
// Called from gameRoutes (server/routes/game.mjs).
import {HttpError} from '../../common.mjs';
import {NEXT} from '../../context.mjs';
import {inBounds} from '../../../game/world/map.mjs';

// NEXT for any other request.
export async function staffRoutes(ctx, l) {
  const {data, execute, reply, session, url} = l;
  const {
    KEYWORDS,
    appearance,
    applyClock,
    characterConfig,
    charactersEngine,
    combatEngine,
    guildService,
    hourAt,
    identity,
    maps,
    sessions,
    setClock,
    setWorldOption,
    sharedAccounts,
  } = ctx;
  if (url.pathname === '/api/god') {
    // Server/modProcess.bas ProcessGodCommand (opcode 18): staff only, per-command access.
    if (
      Object.keys(data).some(k => !['sessionId', 'text'].includes(k)) ||
      typeof data.text !== 'string' ||
      data.text.length > 255 ||
      /[^\x20-\x7e]/.test(data.text)
    )
      throw new HttpError(400, 'Invalid staff command.');
    const access = session.access ?? 0;
    if (access < 1)
      return reply({ok: false, event: 'blocked', message: 'You do not have access to that command.'});
    // frmMain.frm /god: the original's abbreviations and aliases.
    const GOD_ALIASES = {
      warpm: 'warpme',
      warptom: 'warptome',
      warpto: 'warptome',
      warpt: 'warptome',
      warplo: 'warploc',
      warpl: 'warploc',
      mot: 'motd',
      mo: 'motd',
      m: 'motd',
      globa: 'global',
      glob: 'global',
      glo: 'global',
      gl: 'global',
      delete: 'disband',
      remove: 'disband',
    };
    const words = KEYWORDS(data.text.trim());
    let sub = (w => GOD_ALIASES[w] ?? w)((words.shift() ?? '').toLowerCase());
    const rest = data.text.trim().slice(data.text.trim().indexOf(' ') + 1);
    // SETMY<x> is SET<x> on yourself; SETMYNAME needs access 2 where SETNAME needs 3.
    const onSelf = /^setmy(name|status|sprite|class)$/.test(sub);
    if (onSelf) {
      words.unshift(session.name);
      sub = sub.replace('setmy', 'set');
    }
    const online = Object.entries(ctx.liveRuntime.players()).map(([slot, s]) => ({slot: Number(slot), s}));
    const find = name =>
      online.find(o => o.s.name && o.s.name.toUpperCase() === String(name ?? '').toUpperCase()) ??
      online.find(
        o => o.s.name && o.s.name.toUpperCase().startsWith(String(name ?? '').toUpperCase()) && name,
      );
    const need = (level, run) =>
      access >= level
        ? run()
        : {ok: false, event: 'blocked', message: 'You do not have access to that command.'};
    const toAll = (text, color) => online.map(o => ({player: o.slot, text, color}));
    const warp = (s, mapId, x, y) => {
      if (!maps.has(mapId) || !inBounds(maps.get(mapId), x, y)) return false;
      const old = s.state.mapId;
      Object.assign(s.state, {mapId, x, y});
      if (old !== mapId) {
        combatEngine.shared.world.leave(s, old);
        combatEngine.shared.world.enter(s, mapId);
      }
      return true;
    };
    const self = ctx.liveRuntime.slot(session);
    return reply(
      execute(() => {
        const deliver = (list, own) => ({
          ok: true,
          event: 'god',
          notices: own ? [own] : [],
          deliveries: list.filter(d => d.player !== self),
        });
        switch (sub) {
          case 'g':
          case 'global': {
            if (!rest) return {ok: false, event: 'blocked', message: 'Usage: /god global <message>'};
            const note = {text: `Server Message: [${session.name}] ${rest}`, color: 9};
            return deliver(toAll(note.text, 9), note);
          }
          case 'chat': {
            const note = {text: `${session.name} (god): ${rest}`, color: 13};
            return deliver(
              online.filter(o => (o.s.access ?? 0) > 0).map(o => ({player: o.slot, ...note})),
              note,
            );
          }
          // FLOAT (access 3): /god float <color> <x> <y> <text>; FLOATME (2): at your own tile.
          case 'float':
            return need(3, () => {
              const [color, x, y] = words.map(Number),
                text = words.slice(3).join(' ');
              if (
                !text ||
                ![color, x, y].every(Number.isInteger) ||
                !inBounds(maps.get(session.state.mapId), x, y)
              )
                return {ok: false, event: 'blocked', message: 'Usage: /god float <color> <x> <y> <text>'};
              return {
                ok: true,
                event: 'god',
                floatTexts: [{mapId: session.state.mapId, x, y, text, color: ((color % 16) + 16) % 16}],
              };
            });
          case 'floatme':
            return need(2, () => {
              const color = Number(words[0]),
                text = words.slice(1).join(' ');
              if (!text || !Number.isInteger(color))
                return {ok: false, event: 'blocked', message: 'Usage: /god floatme <color> <text>'};
              return {
                ok: true,
                event: 'god',
                floatTexts: [
                  {
                    mapId: session.state.mapId,
                    x: session.state.x,
                    y: session.state.y,
                    text,
                    color: ((color % 16) + 16) % 16,
                  },
                ],
              };
            });
          // DISBAND/DELETE/REMOVE (access 2): modServer.bas DeleteGuild.
          case 'disband':
            return need(2, () => {
              const name = words.join(' ').toUpperCase(),
                g = [...combatEngine.shared.guilds.guilds.values()].find(g => g.name.toUpperCase() === name);
              if (!g) return {ok: false, event: 'blocked', message: 'No such guild!'};
              console.log(`[god] ${session.name} (Delete Guild) ${g.name}`);
              guildService.remove(
                g,
                online.map(o => o.s),
              );
              return {ok: true, event: 'god', message: `Guild ${g.name} disbanded!`};
            });
          // SETGUILDSPRITE (access 2): the guild uniform; 0 restores class sprites.
          case 'setguildsprite':
            return need(2, () => {
              const n = Number(words.at(-1)),
                name = words.slice(0, -1).join(' ').toUpperCase(),
                g = [...combatEngine.shared.guilds.guilds.values()].find(g => g.name.toUpperCase() === name);
              if (!g || !Number.isInteger(n) || n < 0 || n > 643)
                return {ok: false, event: 'blocked', message: 'Usage: /god setguildsprite <guild> <sprite>'};
              g.sprite = n;
              return {ok: true, event: 'god', message: `${g.name}'s sprite is now ${n}.`};
            });
          // SAVEWARP / WARPLOC: named staff warp points (the original kept them in the client INI).
          case 'savewarp': {
            const name = String(words[0] ?? '').toLowerCase();
            if (!name)
              return {
                ok: false,
                event: 'blocked',
                message: 'You must specify a name for this warp location.',
              };
            (session.savedWarps ??= {})[name] = {
              map: session.state.mapId,
              x: session.state.x,
              y: session.state.y,
            };
            return {ok: true, event: 'god', message: 'Warp location saved.'};
          }
          case 'warploc': {
            const name = String(words[0] ?? '').toLowerCase();
            if (!name) return {ok: false, event: 'blocked', message: 'You must specify a warp location.'};
            const w = session.savedWarps?.[name];
            if (!w || !warp(session, w.map, w.x, w.y))
              return {ok: false, event: 'blocked', message: 'No such warp location.'};
            return {ok: true, event: 'warp', message: 'You have been warped.'};
          }
          case 'nextmap':
          case 'prevmap': {
            const step = sub === 'nextmap' ? 1 : -1;
            let id = session.state.mapId + step;
            while (id >= 1 && id <= 3000 && !maps.has(id)) id += step;
            if (!maps.has(id)) return {ok: false, event: 'blocked', message: 'There is no map that way.'};
            // The same position, kept inside the next map (world maps differ in size).
            const next = maps.get(id);
            warp(
              session,
              id,
              Math.min(session.state.x, next.width - 1),
              Math.min(session.state.y, next.height - 1),
            );
            return {ok: true, event: 'warp'};
          }
          case 'resetmap':
            return need(2, () => {
              const map = maps.get(session.state.mapId);
              combatEngine.resetMap(session, map);
              console.log(
                `[god] ${session.name} (ResetMap) Map: ${map.id} - ${online
                  .filter(o => o.s.state.mapId === map.id)
                  .map(o => o.s.name)
                  .join(', ')}`,
              );
              return {ok: true, event: 'god', message: `Map ${map.id} has been reset.`};
            });
          case 'warp': {
            const [m, x, y] = words.map(Number);
            // An original map number merged into a bigger map: say where it went.
            const moved = maps.retiredTo(m);
            if (moved)
              return {
                ok: false,
                event: 'blocked',
                message: `Map ${m} is now part of map ${moved.map} (its corner is at ${moved.x}, ${moved.y}).`,
              };
            return warp(session, m, x ?? 5, y ?? 5)
              ? {ok: true, event: 'warp'}
              : {ok: false, event: 'blocked', message: 'Usage: /god warp <map> <x> <y>'};
          }
          case 'warpme': {
            const t = find(words[0]);
            if (!t || t.s === session) return {ok: false, event: 'blocked', message: 'No such player.'};
            warp(session, t.s.state.mapId, t.s.state.x, t.s.state.y);
            return {ok: true, event: 'warp'};
          }
          case 'warptome': {
            const t = find(words[0]);
            if (!t || t.s === session) return {ok: false, event: 'blocked', message: 'No such player.'};
            warp(t.s, session.state.mapId, session.state.x, session.state.y);
            return {ok: true, event: 'warp', message: `${t.s.name} has been warped to you.`};
          }
          case 'boot': {
            const t = find(words[0]);
            if (!t) return {ok: false, event: 'blocked', message: 'No such player.'};
            if ((t.s.access ?? 0) >= 4)
              return {ok: false, event: 'blocked', message: 'You cannot boot that player.'};
            const reason = words.slice(1).join(' ');
            const id = [...sessions].find(([, s]) => s === t.s)?.[0];
            setImmediate(() => {
              if (id)
                ctx.liveRuntime.evict(
                  id,
                  `You have been booted from The Odyssey by ${session.name}${reason ? `: ${reason}` : '!'}`,
                );
            });
            return deliver(
              toAll(`${t.s.name} has been booted by ${session.name}${reason ? `: ${reason}` : ''}`, 15),
              {text: `You booted ${t.s.name}.`, color: 15},
            );
          }
          case 'ban': {
            const t = find(words[0]),
              days = Number(words[1]);
            if (!t || !Number.isInteger(days) || days < 1)
              return {ok: false, event: 'blocked', message: 'Usage: /god ban <player> <days> <reason>'};
            if ((t.s.access ?? 0) >= 4)
              return {ok: false, event: 'blocked', message: 'You cannot ban that player.'};
            const acc = sharedAccounts.accounts.get(t.s.accountUsername);
            if (!acc) return {ok: false, event: 'blocked', message: 'That player has no account.'};
            const reason = words.slice(2).join(' ');
            acc.ban = {until: Date.now() + days * 86400000, reason, by: session.name};
            const id = [...sessions].find(([, s]) => s === t.s)?.[0];
            setImmediate(() => {
              if (id)
                ctx.liveRuntime.evict(
                  id,
                  `You have been banned by ${session.name}${reason ? `: ${reason}` : '.'}`,
                );
            });
            return deliver(
              toAll(`${t.s.name} has been banned by ${session.name}${reason ? `: ${reason}` : ''}`, 15),
              {text: `You banned ${t.s.name} for ${days} day(s).`, color: 15},
            );
          }
          case 'unban': {
            const acc = sharedAccounts.accounts.get(String(words[0] ?? '').toLowerCase());
            if (!acc?.ban)
              return {ok: false, event: 'blocked', message: 'No such ban (use the account name).'};
            delete acc.ban;
            return {ok: true, event: 'god', message: `${acc.username} has been unbanned.`};
          }
          // frmBan / opcode 58 (Change Ban): set an account's ban length (days from
          // now; 0 lifts it) and reason, online or not. Staff accounts are exempt.
          case 'editban': {
            const acc = sharedAccounts.accounts.get(String(words[0] ?? '').toLowerCase()),
              days = Number(words[1]);
            if (!acc || !Number.isInteger(days) || days < 0 || days > 255)
              return {
                ok: false,
                event: 'blocked',
                message: 'Usage: /god editban <account> <days 0–255> [reason]',
              };
            if ((acc.access ?? 0) >= 4)
              return {ok: false, event: 'blocked', message: 'You cannot ban that account.'};
            if (days === 0) {
              delete acc.ban;
              return {ok: true, event: 'god', message: `${acc.username} has been unbanned.`};
            }
            acc.ban = {
              until: Date.now() + days * 86400000,
              reason: words.slice(2).join(' '),
              by: acc.ban?.by ?? session.name,
            };
            const id = [...sessions].find(([, s]) => s.accountUsername === acc.username.toLowerCase())?.[0];
            if (id)
              setImmediate(() =>
                ctx.liveRuntime.evict(
                  id,
                  `You have been banned${acc.ban.reason ? `: ${acc.ban.reason}` : '.'}`,
                ),
              );
            return {
              ok: true,
              event: 'god',
              message: `${acc.username} is banned for ${days} day${days === 1 ? '' : 's'}.`,
            };
          }
          case 'bans': {
            const list = [...sharedAccounts.accounts.values()]
              .filter(a => a.ban && a.ban.until > Date.now())
              .map(
                a =>
                  `${a.username} until ${new Date(a.ban.until).toUTCString()} (${a.ban.by}: ${a.ban.reason || 'no reason'})`,
              );
            return {
              ok: true,
              event: 'god',
              notices: (list.length ? list : ['There are no active bans.']).map(text => ({text, color: 15})),
            };
          }
          case 'motd':
            return need(3, () => {
              const motd = (rest === 'motd' ? '' : rest).slice(0, 255);
              setWorldOption('MOTD', motd, session);
              return {
                ok: true,
                event: 'god',
                message: motd ? 'Message of the day set.' : 'Message of the day cleared.',
              };
            });
          case 'setname':
            return need(onSelf ? 2 : 3, () => {
              const t = find(words[0]),
                name = words.slice(1).join(' ');
              if (!t || identity.normalize(name) === null)
                return {ok: false, event: 'blocked', message: 'Usage: /god setname <player> <new name>'};
              t.s.name = identity.normalize(name);
              return {ok: true, event: 'god', message: `Renamed to ${t.s.name}.`};
            });
          case 'setsprite':
            return need(2, () => {
              const t = find(words[0]),
                n = Number(words[1]);
              if (!t || !Number.isInteger(n) || n < 1 || n > 643)
                return {ok: false, event: 'blocked', message: 'Usage: /god setsprite <player> <sprite>'};
              t.s.spriteOverride = n;
              return {ok: true, event: 'god', message: `${t.s.name}'s sprite is now ${n}.`};
            });
          // frmMain.frm SETMYSTATUS: any staff, a number above 0, capped at 25; SETSTATUS: access 2, 0-100.
          case 'setstatus':
            return need(onSelf ? 1 : 2, () => {
              const t = find(words[0]);
              let n = Number(words[1]);
              if (onSelf) {
                if (!(n > 0))
                  return {ok: false, event: 'blocked', message: 'Usage: /god setmystatus <status 1-25>'};
                n = Math.min(25, Math.trunc(n));
              }
              if (!t || !Number.isInteger(n) || n < 0 || n > 100)
                return {ok: false, event: 'blocked', message: 'Usage: /god setstatus <player> <status>'};
              t.s.status = n;
              return {
                ok: true,
                event: 'god',
                message: onSelf ? `Your status is now ${n}.` : `${t.s.name}'s status is now ${n}.`,
              };
            });
          case 'setclass':
            return need(2, () => {
              const t = find(words[0]),
                n = Number(words[1]);
              if (!t?.s.character || !Number.isInteger(n) || n < 1 || n > 4)
                return {ok: false, event: 'blocked', message: 'Usage: /god setclass <player> <1-4>'}; // modProcess.bas Set Class: class, full HP/energy/mana, sprite back to the class look, CalculateStats.
              t.s.character.classId = n;
              appearance.repair(t.s);
              delete t.s.spriteOverride;
              charactersEngine.apply(t.s);
              Object.assign(t.s.state, {
                hp: t.s.state.maxHp,
                energy: t.s.state.maxEnergy,
                mana: t.s.state.maxMana,
              });
              return {
                ok: true,
                event: 'god',
                message: `${t.s.name} is now a ${characterConfig.classes[n - 1].name}.`,
              };
            });
          // /god time [hh[:mm] | dawn | noon | dusk | midnight]: shows, or sets, the world clock
          // (the daylight follows it at once; everyone sees it change).
          case 'time':
            return need(1, () => {
              const show = h =>
                `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
              const arg = (words[0] ?? '').toLowerCase();
              if (!arg) return {ok: true, event: 'god', message: `The world time is ${show(hourAt())}.`};
              const named = {dawn: 6, morning: 8, noon: 12, dusk: 18, evening: 20, midnight: 0, night: 0};
              let hour = named[arg];
              if (hour === undefined) {
                const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(arg);
                if (m && Number(m[1]) < 24 && Number(m[2] ?? 0) < 60)
                  hour = Number(m[1]) + Number(m[2] ?? 0) / 60;
              }
              if (hour === undefined)
                return {
                  ok: false,
                  event: 'blocked',
                  message: 'Usage: /god time [hh[:mm] | dawn | noon | dusk | midnight]',
                };
              setClock(hour);
              applyClock();
              if (ctx.liveRuntime) {
                ctx.liveRuntime.revision++;
                ctx.liveRuntime.publish();
              }
              console.log(`[god] ${session.name ?? session.user} set the time to ${show(hour)}`);
              return {ok: true, event: 'god', message: `The world time is now ${show(hour)}.`};
            });
          default:
            return {
              ok: false,
              event: 'blocked',
              message:
                'Staff commands: global, chat, warp, warpme, warptome, boot, ban, unban, editban, bans, motd, setname, setsprite, setstatus, setclass, time.',
            };
        }
      }),
    );
  }
  return NEXT;
}
