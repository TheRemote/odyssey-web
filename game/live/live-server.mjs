import {worldEvents, resultEvents} from './events.mjs';
import {inSight} from '../../public/viewport.mjs';
// World maps (docs/world-merge.md): a client sees the players, monsters and events
// within sight on its map, not the whole map.
const seen = (me, mapId, x, y) =>
  me.state.mapId === mapId &&
  (!Number.isInteger(x) || !Number.isInteger(y) || inSight(me.state.x, me.state.y, x, y));
// One server clock and bounded, same-origin push connections. No client clock input.
// Where a step's onlookers may see its player: the tile and the four beside it.
const NEAR_OFFSETS = Object.freeze([
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]);

export class LiveServer {
  // leaveGrace: a player whose last stream closes stays in the world this long (ms), so
  // a reconnect (network blip, resynchronisation) keeps its slot without leaving and
  // rejoining the game.
  constructor({
    view,
    advance,
    session,
    onLeave = () => {},
    onJoin = () => {},
    onResume = () => {},
    onEvict = () => {},
    onError = console.error,
    world = null,
    spriteFor = () => null,
    hpVisible = () => false,
    leaveGrace = 5000,
  }) {
    Object.assign(this, {
      view,
      advance,
      session,
      onLeave,
      onJoin,
      onResume,
      onEvict,
      onError,
      world,
      spriteFor,
      hpVisible,
      leaveGrace,
    });
    this.clients = new Map();
    this.faults = new Set();
    this.revision = 0;
    this.timer = null;
    this.heartbeat = null;
  }
  // During a publish the roster is built once and reused (each client's view asked for it again:
  // work that grew with the square of the players online).
  players() {
    return (
      this.roster ??
      Object.fromEntries([...this.clients].map(([id, c]) => [c.slot, this.session(id)]).filter(([, s]) => s))
    );
  }
  slot(session) {
    if (this.slots) return this.slots.get(session) ?? null;
    // Remembered (session -> client id), checked on use: still connected, still that session (a
    // rollback replaces session objects). The combat frame asks for every player's slot per tick: a
    // scan of every client each time grew with the square of the players online.
    const known = this.slotMemo?.get(session);
    if (known !== undefined && this.clients.has(known) && this.session(known) === session)
      return this.clients.get(known).slot;
    this.slotMemo = new Map();
    let found = null;
    for (const [id, c] of this.clients) {
      const s = this.session(id);
      if (s) this.slotMemo.set(s, id);
      if (s === session) found = c.slot;
    }
    return found;
  }
  // The roster by map, once per publish: a view only looks through the players on its own map.
  onMap(mapId) {
    if (!this.roster) return Object.entries(this.players()).filter(([, s]) => s.state.mapId === mapId);
    this.byMap ??= (() => {
      const m = new Map();
      for (const e of Object.entries(this.roster)) {
        const id = e[1].state.mapId;
        if (!m.has(id)) m.set(id, []);
        m.get(id).push(e);
      }
      return m;
    })();
    return this.byMap.get(mapId) ?? [];
  }
  peers(session) {
    const own = this.slot(session);
    return this.onMap(session.state.mapId)
      .filter(([slot, s]) => Number(slot) !== own && seen(session, s.state.mapId, s.state.x, s.state.y))
      .map(([slot, s]) => ({
        id: Number(slot),
        mapId: s.state.mapId,
        x: s.state.x,
        y: s.state.y,
        direction: s.state.direction,
        sprite: s.spriteOverride || this.spriteFor(s) || s.sprite || 1,
        name: s.name ?? null,
        dead: !!s.death,
        guild: s.guild > 0 ? s.guild : 0,
        status: s.status ?? 0,
        ...(this.hpVisible(session, s) ? {hp: s.state.hp, maxHp: s.state.maxHp} : {}),
      }));
  }
  // Projectile effects in flight: worked out once per publish (each view asked every player again).
  effects(session, engine) {
    const all = this.roster
      ? (this.effectList ??= Object.values(this.roster).flatMap(s => {
          const effect = engine.describe(s);
          return effect ? [{s, effect: {...effect, owner: this.slot(s)}}] : [];
        }))
      : Object.values(this.players()).flatMap(s => {
          const effect = engine.describe(s);
          return effect ? [{s, effect: {...effect, owner: this.slot(s)}}] : [];
        });
    return all.filter(({s}) => seen(session, s.state.mapId, s.state.x, s.state.y)).map(({effect}) => effect);
  }
  open(id, req, res) {
    let client = this.clients.get(id);
    const joining = !client;
    if (client?.leaveTimer) {
      clearTimeout(client.leaveTimer);
      client.leaveTimer = null;
    }
    if (!client) {
      const used = new Set([...this.clients.values()].map(c => c.slot)),
        slot = Array.from({length: 80}, (_, i) => i + 1).find(n => !used.has(n));
      if (!slot) {
        const e = new Error('The world is full.');
        e.status = 503;
        throw e;
      }
      this.clients.set(id, (client = {slot, streams: new Set()}));
    }
    if (client.streams.size >= 2) {
      const e = new Error('Too many connections for this session.');
      e.status = 429;
      throw e;
    }
    const stream = {res, last: null, sequence: 0};
    client.streams.add(stream);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
    });
    res.flushHeaders();
    const leave = () => {
      client.leaveTimer = null;
      if (client.streams.size || this.clients.get(id) !== client) return;
      try {
        this.onLeave(id, client.slot);
      } catch (error) {
        this.onError(error);
      }
      if (this.world && this.session(id)) this.world.leave(this.session(id), this.session(id).state.mapId);
      this.clients.delete(id);
      this.revision++;
      this.publish();
    };
    res.on('close', () => {
      client.streams.delete(stream);
      if (client.streams.size || this.clients.get(id) !== client || client.leaveTimer) return;
      if (this.leaveGrace > 0) {
        client.leaveTimer = setTimeout(leave, this.leaveGrace);
        client.leaveTimer.unref?.();
      } else leave();
    });
    this.revision++;
    this.publish();
    // Original JOINGAME runs once the player is in the world (modServer.bas:494).
    if (joining)
      try {
        this.onJoin(id, client.slot);
      } catch (error) {
        this.onError(error);
      }
    // A stream for a player already in the game (a refreshed page within the leave grace).
    else
      try {
        this.onResume(id, client.slot, req);
      } catch (error) {
        this.onError(error);
      }
  }
  // message: shown to the player on the sign-in screen (booted, banned…).
  evict(id, message = 'This session has ended. Log in again.') {
    const client = this.clients.get(id);
    if (!client) return;
    if (client.leaveTimer) {
      clearTimeout(client.leaveTimer);
      client.leaveTimer = null;
    }
    // Boot, ban, logout and revoked sessions leave the game like a closed socket.
    try {
      this.onEvict(id, client.slot);
    } catch (error) {
      this.onError(error);
    }
    this.clients.delete(id);
    for (const stream of client.streams) {
      this.write(stream, 'auth-expired', {message});
      stream.res.end();
    }
    this.revision++;
    this.publish();
  }
  write(stream, type, value) {
    if (stream.res.destroyed) return;
    if (stream.res.writableLength > 262144) {
      stream.res.destroy();
      return;
    }
    stream.res.write(`event: ${type}\ndata: ${JSON.stringify(value)}\n\n`);
    stream.wroteAt = Date.now();
  }
  // Onlookers of plain actions are brought up to date together, within 50 ms (one publish for
  // every step taken meanwhile, however many).
  // Only the onlookers held back are updated (everyone's view was built every 50 ms while anyone
  // walked, players far away included).
  deferPeers(id) {
    (this.peerDirty ??= new Set()).add(id);
    if (this.peerTimer) return;
    this.peerTimer = setTimeout(() => {
      this.peerTimer = null;
      const only = this.peerDirty;
      this.peerDirty = null;
      try {
        this.publish(null, {}, null, null, only);
      } catch (error) {
        this.onError(error);
      }
    }, 50);
    this.peerTimer.unref?.();
  }
  publish(owner = null, result = {}, updates = null, commandId = null, only = null) {
    if (this.roster) return this.publishNow(owner, result, updates, commandId, only); // nested: the outer one's roster stands
    this.roster = Object.fromEntries(
      [...this.clients].map(([id, c]) => [c.slot, this.session(id)]).filter(([, s]) => s),
    );
    this.slots = new Map(Object.entries(this.roster).map(([slot, s]) => [s, Number(slot)]));
    try {
      return this.publishNow(owner, result, updates, commandId, only);
    } finally {
      this.roster = null;
      this.slots = null;
      this.byMap = null;
      this.effectList = null;
    }
  }
  publishNow(owner = null, result = {}, updates = null, commandId = null, only = null) {
    const results =
      updates ?? new Map(owner !== null && result && !(result instanceof Map) ? [[owner, result]] : []);
    // One player's action changes what that player and those who can see them see, plus anyone a
    // result names (deliveries, tells; chat goes wider): only they are brought up to date now.
    // Everyone else is on the next world tick (every 50 ms), which publishes to all - building
    // every client's view on every step made each move cost as much as the number of players.
    const actor = owner !== null && updates === null ? this.session(owner) : null;
    const wide = [...results.values()].some(r => r?.chat);
    const named = new Set();
    for (const r of results.values()) {
      for (const d of r?.deliveries ?? []) named.add(d.player);
      if (r?.tell) named.add(r.tell.recipient?.id);
    }
    // (players on other maps first: nothing to work out; the offsets made once, not per client)
    const near = me =>
      me.state.mapId === actor.state.mapId &&
      NEAR_OFFSETS.some(([dx, dy]) => seen(me, actor.state.mapId, actor.state.x + dx, actor.state.y + dy));
    // A plain step (marked stepOnly by the move route: nothing said, shown or delivered to anyone
    // else) goes to its player now; onlookers are brought up to date together within 50 ms
    // (deferPeers) - in a crowd every step rebuilt every onlooker's view at once. Every other
    // action reaches the players near it immediately, as before.
    const plain =
      actor &&
      !wide &&
      !named.size &&
      [...results.values()].every(
        r =>
          r?.stepOnly === true &&
          !r.floatTexts?.length &&
          !r.visualEffects?.length &&
          !r.monsterAttacks?.length &&
          !r.actorEvent &&
          !r.notices?.length &&
          !r.deliveries?.length,
      );
    // World ticks (20 a second): a player whose tick brought nothing of its own (no blow, effect,
    // notice or message) is brought up to date every other tick - 10 times a second; anything that
    // happens to them goes out at once. (Every view on every tick was most of the server's work.)
    const tick = updates !== null && owner === null;
    if (tick) this.tickParity = (this.tickParity ?? 0) ^ 1;
    const quiet = r =>
      !r ||
      (!r.floatTexts?.length &&
        !r.visualEffects?.length &&
        !r.monsterAttacks?.length &&
        !r.notices?.length &&
        !r.deliveries?.length &&
        !r.actorEvent &&
        !r.chat &&
        !r.tell &&
        !r.inspection &&
        (r.event === undefined || r.event === 'tick'));
    for (const [id, client] of this.clients) {
      // A player between connections (the reconnect grace) has no stream to send to: no view.
      const me = this.session(id);
      if (!me || !client.streams.size) continue;
      if (tick && this.tickParity === 1 && quiet(results.get(id)) && !named.has(client.slot) && !wide)
        continue;
      if (only && !only.has(id)) continue;
      if (
        actor &&
        !wide &&
        id !== owner &&
        !results.has(id) &&
        !named.has(client.slot) &&
        (plain || !near(me))
      ) {
        if (plain && near(me)) this.deferPeers(id);
        continue;
      }
      try {
        const value = this.view(id, {}),
          mapId = value.state.mapId;
        const extra = results.get(id) ?? {};
        const transient = resultEvents(extra, id === owner ? commandId : null);
        if (extra.inspection) transient.push({type: 'player.inspect', inspection: extra.inspection});
        const seenAttacks = new Set();
        for (const [source, r] of results) {
          const me = this.session(id);
          if (r.chat && me.character && me.name) {
            const {mapIds = [], global = false, guildId = null, near = null, ...message} = r.chat;
            const base = `${value.worldEpoch}:${this.revision}:public:${message.sender.id}:${message.channel}`;
            if (near) {
              // Say/emote/yell: everyone on the map within range of the speaker.
              const range = near.range ?? null,
                inRange =
                  me.state.mapId === near.mapId &&
                  (range === null
                    ? inSight(me.state.x, me.state.y, near.x, near.y)
                    : Math.max(Math.abs(me.state.x - near.x), Math.abs(me.state.y - near.y)) <= range);
              if (source === id || inRange)
                transient.push({
                  type: 'chat.public',
                  message: {id: `${base}:0`, ...message, direction: source === id ? 'outgoing' : 'incoming'},
                });
            } else if (global || guildId !== null) {
              // Broadcast reaches everyone; guild chat reaches current members only.
              if (source === id || global || (guildId > 0 && me.guild === guildId))
                transient.push({
                  type: 'chat.public',
                  message: {id: `${base}:0`, ...message, direction: source === id ? 'outgoing' : 'incoming'},
                });
            } else if (source === id || mapIds.includes(mapId)) {
              // Preserve the source's repeated/self-exit yell sends, with distinct IDs.
              for (const [route, targetMap] of mapIds.entries())
                if (targetMap === mapId)
                  transient.push({
                    type: 'chat.public',
                    message: {
                      id: `${base}:${route}`,
                      ...message,
                      direction: source === id && route === 0 ? 'outgoing' : 'incoming',
                    },
                  });
            }
          }
          if (r.tell) {
            const emit = direction =>
              transient.push({
                type: 'chat.tell',
                message: {id: `${value.worldEpoch}:${this.revision}:${direction}`, ...r.tell, direction},
              });
            if (source === id) emit('outgoing');
            if (r.tell.recipient.id === client.slot) emit('incoming');
          }
          for (const d of r.deliveries ?? [])
            if (d.player === client.slot && source !== id)
              transient.push({
                type: 'notice',
                notice: d.sound ? {sound: d.sound} : {text: d.text, color: d.color},
              });
          for (const event of r.monsterAttacks ?? [])
            if (seen(me, event.mapId, event.target?.x, event.target?.y) && !seenAttacks.has(event.id)) {
              seenAttacks.add(event.id);
              transient.push({type: 'monster.attack', event});
            }
          for (const event of r.floatTexts ?? [])
            if (seen(me, event.mapId, event.x, event.y)) transient.push({type: 'float.text', event});
          for (const event of r.visualEffects ?? [])
            if (seen(me, event.mapId, event.x, event.y) || event.player === client.slot)
              transient.push({type: 'visual.effect', event});
          // modSkills.bas sends the same Player Attack swing (packet 42) for a skill success.
          const actor = this.session(source);
          if (
            ['player-hit-monster', 'player-skill'].includes(r.actorEvent) &&
            actor &&
            seen(me, actor.state.mapId, actor.state.x, actor.state.y)
          )
            transient.push({
              type: 'actor.attack',
              id: this.clients.get(source)?.slot,
              kind: r.actorEvent === 'player-skill' ? 'skill' : 'melee',
            });
        }
        // The view as text, once: unchanged since the last send (most clients on most ticks) means
        // no diff and no copy; changed, the diff runs and the copy kept is parsed from that text
        // (a structured clone of every view on every tick was most of the server's work).
        // Per section (players, monsters, inventory, ...): each is made text once; only the sections
        // that changed are parsed back into the kept copy (one whole parse per changed view was the
        // largest remaining cost).
        let texts = null;
        for (const stream of client.streams) {
          if (updates?.has(id) && stream.fault) {
            stream.fault = null;
            stream.last = null;
            stream.lastTexts = null;
          }
          texts ??= Object.fromEntries(Object.keys(value).map(k => [k, JSON.stringify(value[k])]));
          if (!stream.last) {
            this.write(stream, 'snapshot', {
              sequence: ++stream.sequence,
              revision: this.revision,
              snapshot: {...value, revision: this.revision},
            });
            stream.last = Object.fromEntries(
              Object.entries(texts).map(([k, t]) => [k, t === undefined ? undefined : JSON.parse(t)]),
            );
            stream.lastTexts = {...texts};
            continue;
          }
          const old = stream.lastTexts ?? {},
            changed = Object.keys(texts).filter(k => old[k] !== texts[k]),
            gone = Object.keys(old).filter(k => !Object.hasOwn(texts, k));
          const same = !changed.length && !gone.length;
          const events = same
            ? transient
            : [...worldEvents(stream.last, value, new Set([...changed, ...gone])), ...transient];
          if (events.length)
            this.write(stream, 'events', {sequence: ++stream.sequence, revision: this.revision, events});
          if (!same) {
            const last = {...stream.last};
            for (const k of gone) delete last[k];
            for (const k of changed) last[k] = texts[k] === undefined ? undefined : JSON.parse(texts[k]);
            stream.last = last;
            stream.lastTexts = {...texts};
          }
        }
      } catch (error) {
        this.onError(error);
      }
    }
  }
  fault(error, ids = [...this.clients.keys()]) {
    const key = `${error.sourceName ?? ''}:${error.message}`;
    if (!this.faults.has(key)) {
      this.faults.add(key);
      this.onError(error);
    }
    for (const id of ids)
      for (const s of this.clients.get(id)?.streams ?? [])
        if (s.fault !== key) {
          s.fault = key;
          this.write(s, 'world-error', {
            message: 'A server world update failed; progress was not committed.',
          });
        }
  }
  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      try {
        this.advance();
      } catch (error) {
        this.fault(error);
      }
    }, 50);
    this.timer.unref();
    this.heartbeat = setInterval(() => {
      for (const c of this.clients.values())
        for (const s of c.streams) {
          if (s.res.writableLength > 262144) s.res.destroy();
          else if (Date.now() - (s.wroteAt ?? 0) >= 14000) s.res.write(': heartbeat\n\n');
        }
    }, 15000); // a stream that sent something lately needs no keep-alive
    this.heartbeat.unref();
  }
  stop() {
    clearInterval(this.timer);
    clearInterval(this.heartbeat);
    clearTimeout(this.peerTimer);
    this.peerTimer = null;
    this.timer = null;
    for (const c of this.clients.values()) {
      if (c.leaveTimer) clearTimeout(c.leaveTimer);
      for (const s of c.streams) s.res.end();
    }
    this.clients.clear();
  }
}
