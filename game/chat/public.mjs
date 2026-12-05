// Public chat: say, emote, yell, broadcast and guild chat (private tells are in
// tells.mjs; flood control for all of them in flood.mjs).
//   ChatSystem       say and broadcast (Server/modProcess.bas Say/Broadcast); hooks run
//                    through SourceCombat.runHook (ZONESAY<zone>, BROADCAST scripts)
//   GuildChatSystem  guild chat (modServer.bas guild commands; no GUILDCHAT script)
//   MapChat          emote and yell (modProcess.bas:1588-1620)
import {chatGate} from './flood.mjs';
import {zoneAt} from '../world/map.mjs';
import {SIGHT} from '../../public/viewport.mjs';

export class ChatSystem {
  constructor({hooks = null, now = Date.now} = {}) {
    this.hooks = hooks;
    this.now = now;
  }
  valid(text) {
    return typeof text === 'string' && text.length >= 1 && text.length <= 512 && !/[^\x20-\x7e]/.test(text);
  }
  canChat(session) {
    return !!(session.character && session.name);
  }

  // Server/modProcess.bas Case 6: MAPSAY<map> runs first; a nonzero (Stop)
  // result suppresses the public line. Script messages go to the speaker.
  // World merge: ZONESAY<zone> for each zone the speaker stands in (the original
  // map's MAPSAY became its zone's), and the line reaches everyone in sight.
  say(session, request, players, map) {
    const blocked = message => ({ok: false, event: 'blocked', message});
    if (!this.valid(request.text)) return blocked('Invalid chat text.');
    if (!this.canChat(session)) return blocked('Choose a class and public name before public chat.');
    const gate = chatGate(session, 'say', players, this.now());
    if (gate) return gate;
    if (!map || map.id !== session.state.mapId) return blocked('Chat map context unavailable.');
    const notices = [];
    // MAPSAY<map> (modProcess.bas Case 6) for the map spoken on, then ZONESAY<zone> for each zone
    // the speaker stands in (the original maps merged into world maps became zones): the first
    // nonzero result (Stop) keeps the line from being said aloud.
    {
      const hook = this.hooks
        ? this.hooks.run(session, `MAPSAY${map.id}`, [request.text])
        : {value: 0, notices: []};
      notices.push(...(hook.notices ?? []));
      if (hook.value !== 0) return {ok: true, event: 'say', notices};
    }
    for (const zone of zoneAt(map, session.state.x, session.state.y).ids) {
      const hook = this.hooks
        ? this.hooks.run(session, `ZONESAY${zone}`, [request.text])
        : {value: 0, notices: []};
      notices.push(...(hook.notices ?? []));
      if (hook.value !== 0) return {ok: true, event: 'say', notices};
    }
    return {
      ok: true,
      event: 'say',
      notices,
      chat: {
        channel: 'say',
        sender: {id: session.id, name: session.name},
        text: request.text,
        near: {mapId: map.id, x: session.state.x, y: session.state.y},
      },
    };
  }
  broadcast(session, request, players, map) {
    const blocked = message => ({ok: false, event: 'blocked', message});
    if (!this.valid(request.text)) return blocked('Invalid broadcast text.');
    if (!this.canChat(session)) return blocked('Choose a class and public name before broadcasting.');
    const gate = chatGate(session, 'broadcast', players, this.now());
    if (gate) return gate;
    if (!map || map.id !== session.state.mapId) return blocked('Broadcast map context unavailable.');
    const hook = this.hooks ? this.hooks.run(session, 'BROADCAST', [request.text]) : {value: 0, notices: []};
    if (hook.value !== 0) return {ok: true, event: 'broadcast', notices: hook.notices};
    // Server/modProcess.bas Case 15: a delivered broadcast costs 5 mana (floored at 0).
    if (Number.isFinite(session.state.mana)) session.state.mana = Math.max(0, session.state.mana - 5);
    return {
      ok: true,
      event: 'broadcast',
      notices: hook.notices,
      chat: {
        channel: 'broadcast',
        sender: {id: session.id, name: session.name},
        text: request.text,
        global: true,
      },
    };
  }
}

export class GuildChatSystem {
  constructor({now = Date.now} = {}) {
    this.now = now;
  }
  valid(text) {
    return typeof text === 'string' && text.length >= 1 && text.length <= 512 && !/[^\x20-\x7e]/.test(text);
  }
  chat(session, request, guildMembers, players = {}) {
    const blocked = message => ({ok: false, event: 'blocked', message});
    if (!session.guild) return blocked('You must be in a guild to use guild chat.');
    if (!this.valid(request.text)) return blocked('Invalid guild chat text.');
    const gate = chatGate(session, 'guild', players, this.now());
    if (gate) return gate;
    return {
      ok: true,
      event: 'guild_chat',
      chat: {
        channel: 'guild',
        sender: {id: session.id, name: session.name},
        text: request.text,
        guildId: session.guild,
      },
    };
  }
}

// Emote and yell. World merge: an emote reaches everyone in sight; a yell (which reached the
// neighbouring maps) reaches twice as far (docs/world-merge.md).
export class MapChat {
  valid(request) {
    return (
      ['emote', 'yell'].includes(request.channel) &&
      typeof request.text === 'string' &&
      request.text.length >= 1 &&
      request.text.length <= 512 &&
      !/[^\x20-\x7e]/.test(request.text)
    );
  }
  send(session, request, players, map, now = Date.now()) {
    const blocked = message => ({ok: false, event: 'blocked', message});
    if (!this.valid(request)) return blocked('Invalid public chat request.');
    if (!session.character || !session.name)
      return blocked('Choose a class and public name before public chat.');
    const sender = Object.entries(players).find(([, s]) => s === session);
    if (!sender) return blocked('Reconnect before using public chat.');
    if (!map || map.id !== session.state.mapId) throw new Error('Public chat map context unavailable.');
    const gate = chatGate(session, request.channel, players, now);
    if (gate) return gate;
    return {
      ok: true,
      event: request.channel,
      message: request.channel === 'yell' ? 'Yell sent.' : 'Emote sent.',
      chat: {
        channel: request.channel,
        sender: {id: Number(sender[0]), name: session.name},
        text: request.text,
        near: {
          mapId: map.id,
          x: session.state.x,
          y: session.state.y,
          ...(request.channel === 'yell' ? {range: 2 * SIGHT} : {}),
        },
      },
    };
  }
}
