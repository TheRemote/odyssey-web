// Source-wide monster simulation. Not connected to the live encounter facade
// until script/combat/lifecycle integration passes the completion contract.
// Server/modConstants.bas:21-22; modServer.bas:1552-1564.
import {randomUUID} from 'node:crypto';
import {MonsterMotion, LEASH, leashBounds} from './motion.mjs';
// Double Monsters (flags bit 4, 16): set on the spawn area, or on the zone at its centre.
// An area's flags: its own, with those of the zone at its centre (world maps).
const zoneFlags = map =>
  (map.flags ?? 0) |
  (map.world
    ? (zoneAt(map.world, Math.floor((map.x1 + map.x2) / 2), Math.floor((map.y1 + map.y2) / 2)).flags ?? 0)
    : 0);
const doubleMonsters = map => !!(zoneFlags(map) & 16);
// A monster may roam up to LEASH tiles outside its area (game/monsters/motion.mjs).
const LOST = 12; // a screen: farther than this, a chased player is out of sight
const withinLeash = (map, x, y) =>
  map.world
    ? x >= map.x1 - LEASH &&
      x <= map.x2 + LEASH &&
      y >= map.y1 - LEASH &&
      y <= map.y2 + LEASH &&
      x >= 0 &&
      y >= 0 &&
      x < (map.world.width ?? 12) &&
      y < (map.world.height ?? 12)
    : inArea(map, x, y);
import {tileAt, zoneAt, inArea, monsterIndex} from '../world/map.mjs';
// Hooks get the world map and the script monster index (area ordinal * 21 + slot).
const hookIndex = (map, slot) => (map.world ? monsterIndex(map, slot) : slot);
const hookMap = map => map.mapId ?? map.id; // an area's world map, or a plain map's own id
// World merge: `map` here is a monster area (game/world/map.mjs areas()): its id is
// the area id (the state's mapId), map.mapId is its world map, and monsters stay
// inside its rectangle. Players are on the area's world map.
const integer = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
// DirectXClient modProcess.bas packet 44 (player hit monster) and 111/117
// (floating number / "Miss!"): everyone on the map sees the damage in bright red
// over the one hit, or "Miss!" in yellow. kind 'number' lets a one-digit number
// through (script float text shorter than two characters is dropped, as in the original).
// modServer.bas GainExp: the experience gained floats over the player in colour 13
// (light magenta), seen by everyone on the map.
export function experienceFloat(mapId, result) {
  return result?.ok && result.gained > 0 && result.at
    ? {mapId, x: result.at.x, y: result.at.y, color: 13, text: String(result.gained), kind: 'number'}
    : null;
}
export function hitFloat(mapId, x, y, result) {
  if (!result?.ok) return null;
  return result.event === 'miss'
    ? {mapId, x, y, color: 14, text: 'Miss!'}
    : {mapId, x, y, color: 12, text: String(result.damage ?? 0), kind: 'number'};
}
// The original kept a monster slot's last values after it died (Map().Monster() is a
// fixed array); scripts can still read them. Only slots that held a monster store a
// remnant; an untouched slot reads as the empty record (most of an area's state was
// 21 empty records, copied in every rollback snapshot).
export const emptyRemnant = index => ({
  index,
  monsterId: 0,
  x: 0,
  y: 0,
  hp: 0,
  direction: 0,
  target: 0,
  targetIsMonster: false,
  moveTimer: 0,
  attackTimer: 0,
});
const missingSpawns = new Set();
export class MonsterSimulation {
  constructor(
    catalog,
    {
      rng = Math.random,
      hook = null,
      characters = null,
      playerDied = null,
      ground = null,
      sharedGround = null,
    } = {},
  ) {
    this.definitions = new Map(catalog.monsters.map(m => [m.id, structuredClone(m)]));
    this.rng = rng;
    this.hook = hook;
    this.characters = characters;
    this.playerDied = playerDied;
    this.ground = ground;
    this.sharedGround = sharedGround;
    this.motion = new MonsterMotion(rng);
    // othersAt(area, x, y): a monster of another area there (monsters roam past their area).
    this.motion.occupied = (ctx, x, y) =>
      ctx.state.monsters.some(m => m.x === x && m.y === y) ||
      !!this.othersAt?.(ctx.map, x, y) ||
      ctx.players.some(
        p =>
          p.session.state.mapId === hookMap(ctx.map) &&
          !p.session.death &&
          p.session.state.x === x &&
          p.session.state.y === y,
      );
  }
  update(map, s, players, m, tick, events) {
    if (tick <= m.moveTimer) return;
    const def = this.definitions.get(m.monsterId);
    m.moveTimer = tick + (def.flags & 4 ? 240 : 440);
    const ctx = {state: s, players, map};
    if (m.target === 0 && !m.targetIsMonster) {
      const x = m.x,
        y = m.y;
      this.motion.wander(ctx, map, m);
      if (x !== m.x || y !== m.y) this.noticeMonster(map, s, m);
      return;
    }
    const player = players.find(p => p.index === m.target),
      victim = m.targetIsMonster ? s.monsters.find(a => a.index === m.target) : null;
    const target = m.targetIsMonster ? victim : player?.session.state;
    // A target beyond the monster's leash (one zone past its own) cannot be reached, and one more
    // than a screen away (LOST tiles) is out of its sight: it gives up and wanders home. On the way
    // a player it sees (its sight range) or who hits it is chased again (playerMoved, playerHit).
    const b = leashBounds(map),
      reachable = t =>
        t.x >= b.x1 &&
        t.x <= b.x2 &&
        t.y >= b.y1 &&
        t.y <= b.y2 &&
        (!map.world || Math.max(Math.abs(t.x - m.x), Math.abs(t.y - m.y)) <= LOST);
    const valid = m.targetIsMonster
      ? !!victim
      : !!player &&
        player.playing !== false &&
        target.mapId === hookMap(map) &&
        !player.session.death &&
        reachable(target);
    // Invalid target clears only. Source does NOT wander in this same tick.
    if (!valid) {
      m.target = 0;
      m.targetIsMonster = false;
      return;
    }
    const F = (target.x - m.x) ** 2,
      G = (target.y - m.y) ** 2,
      I = target.x,
      J = target.y;
    let H = 0,
      moving = false;
    if (Math.sqrt(F + G) > 1) {
      H = F > G ? 0 : G > F ? 1 : this.rng() < 0.5 ? 1 : 0;
      if (H === 0) {
        if (m.y < J && this.motion.isVacant(ctx, map, m.x, m.y + 1) && this.motion.walls(map, m.x, m.y, 1))
          H = 1;
        else if (
          m.y > J &&
          this.motion.isVacant(ctx, map, m.x, m.y - 1) &&
          this.motion.walls(map, m.x, m.y, 0)
        )
          H = 1;
      } else if (
        m.x < I &&
        this.motion.isVacant(ctx, map, m.x + 1, m.y) &&
        this.motion.walls(map, m.x, m.y, 3)
      )
        H = 0;
      else if (m.x > I && this.motion.isVacant(ctx, map, m.x - 1, m.y) && this.motion.walls(map, m.x, m.y, 2))
        H = 0;
      moving = true;
    }
    if (!moving) {
      if (m.x < I && m.direction !== 3) m.direction = 3;
      else if (m.x > I && m.direction !== 2) m.direction = 2;
      else if (m.y < J && m.direction !== 1) m.direction = 1;
      else if (m.y > J && m.direction !== 0) m.direction = 0;
      if (!this.motion.walls(map, m.x, m.y, m.direction)) moving = true;
    }
    if (moving) {
      const x = m.x,
        y = m.y,
        direction = m.direction;
      this.motion.aiStep(ctx, map, m, H, I, J);
      if (x !== m.x || y !== m.y || direction !== m.direction) this.noticeMonster(map, s, m);
    } else this.attack(map, s, players, m, tick, events);
  }
  // Player opcode26:1737-1804; hooks PRECEDE cooldown, wear and damage.
  playerMelee(map, s, player, index, tick) {
    const m = s.monsters.find(m => m.index === index),
      p = player.session.state;
    // why: a reason the web port tells the player (the original refused silently): 'zone' for a
    // "Can't attack monsters" zone, 'script' when an ATTACKMONSTER script stopped it.
    const reject = why => ({ok: false, event: 'blocked', ...(why ? {why} : {})});
    if (m && !player.session.death && p.mapId === hookMap(map) && zoneAt(map, p.x, p.y).flags & 32)
      return reject('zone');
    if (
      !m ||
      player.session.death ||
      p.mapId !== hookMap(map) ||
      tick <= (player.nextAttack ?? 0) ||
      Math.hypot(p.x - m.x, p.y - m.y) > 2 ||
      !this.motion.walls(map, p.x, p.y, p.direction)
    )
      return reject();
    if (!this.hook || !this.characters) throw new Error('Monster player-combat context unavailable');
    if (this.hook(`ATTACKMONSTER${m.monsterId}`, [player.index], {map, state: s}) !== 0)
      return reject('script');
    if (
      this.hook('ATTACKMONSTER', [player.index, player.session.state.mapId, hookIndex(map, index)], {
        map,
        state: s,
      }) !== 0
    )
      return reject('script');
    player.nextAttack = tick + 850;
    const def = this.definitions.get(m.monsterId),
      miss = Math.floor(this.rng() * 100) <= Math.max(def.agility - 30, 0);
    const damage = miss
      ? 0
      : Math.max(0, Math.min(255, this.characters.playerDamage(player.session) - def.armor));
    return this.playerHit(map, s, player, m, damage, miss);
  }
  playerHit(map, s, player, m, damage, miss = false) {
    const def = this.definitions.get(m.monsterId),
      session = player.session;
    m.target = player.index;
    m.targetIsMonster = false;
    if (m.hp > damage) {
      m.hp -= damage;
      return {ok: true, event: miss ? 'miss' : 'hit', damage};
    }
    const level = session.inventory.level,
      max = this.characters.config.world.MaxLevel;
    let gained = 0;
    // A party splits the experience among the members near the killer (set by the server).
    const split = MonsterSimulation.splitKill?.(session, def) ?? null;
    if (def.flags & 16 ? level < max : level < 80) {
      gained = split ? split.mine : def.experience;
      session.character.experience = Math.min(2147483647, session.character.experience + gained);
      if (session.character.experience >= Math.floor(1000 * level ** 1.3) && level < max) {
        session.inventory.level++;
        session.character.experience = 0;
        this.characters.apply(session);
      }
    }
    const loot = def.loot[Math.floor(this.rng() * 3)];
    let lootKey = null;
    if (loot.objectId > 0) {
      if (!this.sharedGround) throw new Error('Monster ground-object context unavailable');
      lootKey = (d => (d?.ok ? `loot:${map.id}:${d.item.id}` : null))(
        this.sharedGround.drop(map, {...loot, x: m.x, y: m.y}),
      );
    }
    // Parties share the kill's experience and may hold its drop for a member (set by the server).
    MonsterSimulation.onKill?.(session, def, {lootKey, shares: split?.others ?? []});
    this.hook(`MONSTERDIE${m.monsterId}`, [player.index], {map, state: s});
    this.remove(map, s, m.index);
    return {
      ok: true,
      event: 'kill',
      damage,
      experience: def.experience,
      ...(gained > 0 ? {gained, at: {x: session.state.x, y: session.state.y}} : {}),
    };
  }
  // MonsterAttack:419-538, including the deliberately separate MvM path.
  attack(map, s, players, m, tick, events) {
    if (tick <= m.attackTimer) return;
    const def = this.definitions.get(m.monsterId);
    const victim = m.targetIsMonster
      ? s.monsters.find(a => a.index === m.target)
      : players.find(p => p.index === m.target)?.session.state;
    if (!victim) return;
    if (m.x < victim.x && m.direction !== 3) m.direction = 3;
    else if (m.x > victim.x && m.direction !== 2) m.direction = 2;
    else if (m.y < victim.y && m.direction !== 1) m.direction = 1;
    else if (m.y > victim.y && m.direction !== 0) m.direction = 0;
    if (!this.motion.walls(map, m.x, m.y, m.direction)) return;
    // modMonsters.bas 449-453: a monster with flag bit 5 (fast attack) attacks every 440 ms.
    m.attackTimer = tick + ((def.flags ?? 0) & 32 ? 440 : 800);
    if (!m.targetIsMonster) {
      const player = players.find(p => p.index === m.target);
      if (Math.floor(this.rng() * 100) <= Math.max(30 - def.agility, 0)) {
        events.push({
          kind: 'monster-attack',
          index: m.index,
          instanceId: m.instanceId,
          monsterId: m.monsterId,
          direction: m.direction,
          targetPlayer: player.index,
          damage: 0,
          outcome: 'miss',
          at: tick,
        });
        return;
      }
      if (!this.characters) throw new Error('Monster player-defense context unavailable');
      const damage = Math.max(
        0,
        Math.min(255, this.characters.playerArmor(player.session, def.strength, this.rng)),
      );
      if (!this.hook) throw new Error('Monster script context unavailable');
      let outcome = 'hit';
      if (damage >= victim.hp) {
        if (
          this.hook(`MONSTERKILL${m.monsterId}`, [m.monsterId, hookIndex(map, m.index), player.index], {
            map,
            state: s,
          }) !== 0
        )
          outcome = 'veto';
        else {
          if (!this.playerDied) throw new Error('Monster player-death context unavailable');
          this.playerDied(player, -1, {map, state: s, tick, monsterId: m.monsterId});
          m.target = 0;
          m.targetIsMonster = false;
          outcome = 'death';
        }
      } else victim.hp -= damage;
      events.push({
        kind: 'monster-attack',
        index: m.index,
        instanceId: m.instanceId,
        monsterId: m.monsterId,
        direction: m.direction,
        targetPlayer: player.index,
        damage,
        outcome,
        at: tick,
      });
      return;
    }
    if (!this.hook) throw new Error('Monster script context unavailable');
    const parameters = [hookMap(map), hookIndex(map, m.index), hookIndex(map, m.target)];
    if (this.hook(`MVMATTACK${victim.monsterId}`, parameters, {map, state: s}) !== 0) return;
    const other = this.definitions.get(victim.monsterId);
    const damage = Math.max(0, Math.min(255, def.strength - other.armor));
    victim.target = m.index;
    victim.targetIsMonster = true;
    const lethal = victim.hp <= damage;
    if (!lethal) victim.hp -= damage;
    events.push({
      kind: 'monster-attack',
      index: m.index,
      instanceId: m.instanceId,
      targetIndex: victim.index,
      targetInstanceId: victim.instanceId,
      damage,
      targetHp: victim.hp,
      outcome: lethal ? 'death' : 'hit',
      at: tick,
    });
    if (lethal) {
      this.hook(`MVMDIE${victim.monsterId}`, parameters, {map, state: s});
      this.remove(map, s, victim.index);
      m.target = 0;
      m.targetIsMonster = false;
    }
  }
  // CheckIfMonstersNotice:540-568. A target of monster0 has Target=0;
  // the source still considers that hunter eligible for reacquisition.
  noticeMonster(map, s, moving) {
    for (let index = 0; index <= 20; index++) {
      const hunter = s.monsters.find(m => m.index === index);
      if (!hunter || hunter === moving || hunter.target !== 0 || hunter.monsterId === moving.monsterId)
        continue;
      const def = this.definitions.get(hunter.monsterId);
      if (!(def.flags & 64)) continue;
      const d = Math.hypot(moving.x - hunter.x, moving.y - hunter.y),
        lo = Math.floor(d),
        f = d - lo;
      const distance = f < 0.5 ? lo : f > 0.5 ? lo + 1 : lo % 2 === 0 ? lo : lo + 1;
      if (distance <= def.sight) {
        if (!this.hook) throw new Error('Monster script context unavailable');
        if (
          this.hook(
            `MVMSEE${moving.monsterId}`,
            [hookMap(map), hookIndex(map, moving.index), hookIndex(map, index)],
            {map, state: s},
          ) === 0
        ) {
          hunter.target = moving.index;
          hunter.targetIsMonster = true;
        }
      }
    }
  }
  // Server/modMovement.bas:76-104. H is LONG, not raw Euclidean distance.
  playerMoved(map, s, player) {
    const p = player.session;
    if ((p.access ?? 0) !== 0 || p.state.mapId !== hookMap(map)) return false;
    let acquired = false;
    for (let index = 0; index <= 20; index++) {
      const m = s.monsters.find(m => m.index === index);
      if (!m) continue;
      const d = this.definitions.get(m.monsterId);
      // modMovement.bas:80-82: friendly (bit 3) and supersight (bit 1, scanned
      // every tick in step()) never acquire here; guards (bit 0) only see criminals.
      if (d.flags & 8 || d.flags & 2) continue;
      if (d.flags & 1 && p.status !== 1) continue;
      const distance = Math.hypot(p.state.x - m.x, p.state.y - m.y),
        low = Math.floor(distance),
        fraction = distance - low;
      const rounded = fraction < 0.5 ? low : fraction > 0.5 ? low + 1 : low % 2 === 0 ? low : low + 1;
      if (rounded <= d.sight) {
        if (!this.hook) throw new Error('Monster script context unavailable');
        if (
          this.hook(`MONSTERSEE${m.monsterId}`, [player.index], {map, state: s}) === 0 &&
          m.target !== player.index
        ) {
          m.target = player.index;
          m.targetIsMonster = false;
          acquired = true;
        }
      }
    }
    return acquired;
  }
  create(map) {
    return {
      mapId: map.id,
      runtimeId: randomUUID(),
      serial: 0,
      monsters: [],
      spawnTimers: [0, 0, 0, 0, 0],
      occupants: [],
      resetAt: 0,
      remnants: Array(21).fill(null),
    };
  }
  validate(map, s) {
    return (
      !!s &&
      s.mapId === map.id &&
      Number.isSafeInteger(s.serial) &&
      s.serial >= 0 &&
      Array.isArray(s.spawnTimers) &&
      s.spawnTimers.length === 5 &&
      s.spawnTimers.every(t => Number.isFinite(t) && t >= 0) &&
      Array.isArray(s.monsters) &&
      s.monsters.length <= 21 &&
      s.monsters.every(
        m =>
          this.definitions.has(m.monsterId) &&
          integer(m.index, 0, 20) &&
          Number.isInteger(m.x) &&
          Number.isInteger(m.y) &&
          withinLeash(map, m.x, m.y) &&
          integer(m.direction, 0, 3) &&
          integer(m.hp, 0, 65535) &&
          integer(m.target, 0, m.targetIsMonster ? 20 : 255) &&
          typeof m.targetIsMonster === 'boolean' &&
          typeof m.instanceId === 'string' &&
          [m.moveTimer, m.attackTimer].every(t => Number.isFinite(t) && t >= 0),
      ) &&
      new Set(s.monsters.map(m => m.index)).size === s.monsters.length &&
      new Set(s.monsters.map(m => m.instanceId)).size === s.monsters.length
    );
  }
  join(map, s, player, tick) {
    if (!integer(player, 1, 255) || s.occupants.includes(player))
      throw new Error('Invalid/duplicate map join');
    if (s.occupants.length === 0 && s.resetAt > 0 && tick - s.resetAt >= 120000 && !(map.flags2 & 4))
      this.reset(map, s);
    s.occupants.push(player);
  }
  // ResetMap:1476-1504. Byte=True bit3 is false; actors clear,
  // source spawn timers survive. Object/door reset belongs to the host.
  // modServer.bas ResetMap 1476-1490: with flag bit 3 (Monsters start on map) every natural slot
  // (0-9) gets a new monster at once and script-spawned ones stay; otherwise all are cleared.
  reset(map, s) {
    if (zoneFlags(map) & 8)
      for (let index = 0; index <= 9; index++) {
        this.remove(map, s, index);
        this.naturalSpawn(map, s, index);
      }
    else for (const m of [...s.monsters]) this.remove(map, s, m.index);
    s.resetAt = 0;
  }
  remove(map, s, index) {
    if (!integer(index, 0, 20) || s.mapId !== map.id) return 0;
    const at = s.monsters.findIndex(m => m.index === index);
    if (at < 0) return 0;
    const m = s.monsters[at];
    m.monsterId = 0;
    s.remnants[index] = structuredClone(m);
    s.monsters.splice(at, 1);
    return 1;
  }
  // keepTargets: the player only crossed into another area of the same world map, so
  // monsters chasing them keep going (up to their leash; see update()).
  part(map, s, player, tick, {keepTargets = false} = {}) {
    const at = s.occupants.indexOf(player);
    if (at < 0) throw new Error('Player is not on this map');
    s.occupants.splice(at, 1);
    if (!keepTargets)
      for (const m of s.monsters)
        if (m.target === player && !m.targetIsMonster) {
          m.target = 0;
          m.targetIsMonster = false;
        }
    if (s.occupants.length === 0) s.resetAt = tick;
  }
  // Source MoveMonsters visits all 21 live slots but replenishes only 0..9.
  // spawn: false for an area that is only in sight (nobody inside): its monsters act,
  // but only areas with players spawn, as only maps with players did (MapTimer).
  step(map, s, players, tick, {spawn = true} = {}) {
    if (!this.validate(map, s) || !Number.isFinite(tick) || tick < 0)
      throw new Error('Invalid monster simulation state/tick');
    const events = [];
    for (let index = 0; index <= 20; index++) {
      const m = s.monsters.find(m => m.index === index);
      if (m) {
        this.update(map, s, players, m, tick, events);
        continue;
      }
      if (index > 9 || !spawn) continue;
      const slot = Math.floor(index / 2),
        def = map.monsterSpawns[slot];
      if (def?.monster > 0 && tick > s.spawnTimers[slot]) {
        if (Math.floor(this.rng() * def.rate) === 0) this.naturalSpawn(map, s, index);
        s.spawnTimers[slot] = tick + 500;
      }
    }
    // modMonsters.bas MonsterHasNoTarget / target refresh: supersight (bit 1)
    // monsters re-scan for the closest visible player every tick. Friendly
    // (bit 3) never acquires; guards (bit 0) only acquire criminals (Status 1).
    for (let index = 0; index <= 20; index++) {
      const m = s.monsters.find(m => m.index === index);
      if (!m || m.targetIsMonster) continue;
      const def = this.definitions.get(m.monsterId);
      if (!(def.flags & 2) || def.flags & 8) continue;
      const current = m.target ? players.find(p => p.index === m.target) : null;
      let best = current ? Math.hypot(current.session.state.x - m.x, current.session.state.y - m.y) : 1000;
      for (const p of players) {
        const ps = p.session;
        if (
          p.index === m.target ||
          !p.playing ||
          ps.death ||
          ps.state.mapId !== hookMap(map) ||
          (ps.access ?? 0) !== 0
        )
          continue;
        if (def.flags & 1 && ps.status !== 1) continue;
        const d = Math.hypot(ps.state.x - m.x, ps.state.y - m.y);
        if (d <= def.sight && d < best) {
          if (!this.hook) throw new Error('Monster script context unavailable');
          if (this.hook(`MONSTERSEE${m.monsterId}`, [p.index], {map, state: s}) === 0) {
            m.target = p.index;
            m.targetIsMonster = false;
            best = d;
          }
        }
      }
    }
    return events;
  }
  // NewMapMonster:969-990: coordinate draw BEFORE the twenty retries;
  // no player/monster occupancy test, unlike the old encounter facade.
  naturalSpawn(map, s, index) {
    if (!integer(index, 0, 9)) throw new Error('Invalid natural monster index');
    // modServer.bas:973: odd slots spawn only with Double Monsters (flags bit 4): an area's own
    // flags or those of the zone over it.
    if (index % 2 && !doubleMonsters(map)) return null;
    const id = map.monsterSpawns[Math.floor(index / 2)]?.monster;
    if (!id) return null;
    // Ancient Battlegrounds (original maps 2120, 2129) spawn monsters 363 and 364, which are
    // not in the original monster table: nothing spawns there (logged once) rather than
    // failing the whole tick for everyone on the map.
    if (!this.definitions.has(id)) {
      const key = `${map.id}:${id}`;
      if (!missingSpawns.has(key)) {
        missingSpawns.add(key);
        console.warn(`Area ${map.id} spawns undefined monster ${id}; skipped.`);
      }
      return null;
    }
    // An area's rectangle; a plain map (original format) is one 12x12 block.
    const r = map.world
      ? {x: map.x1, y: map.y1, w: map.width, h: map.height}
      : {x: 0, y: 0, w: map.width ?? 12, h: map.height ?? 12};
    const draw = () => [r.x + Math.floor(this.rng() * r.w), r.y + Math.floor(this.rng() * r.h)];
    let [x, y] = draw(),
      tries = 20;
    const blocked = () => {
      const t = tileAt(map, x, y);
      return !t || t.att > 0 || t.att2 > 0;
    };
    while (tries > 0 && blocked()) {
      [x, y] = draw();
      tries--;
    }
    return tries > 0 ? this.spawn(map, s, index, id, x, y) : null;
  }
  spawn(map, s, index, monsterId, x, y) {
    if (!integer(index, 0, 20)) throw new Error('Invalid monster instance index');
    if (!this.definitions.has(monsterId)) throw new Error('Undefined original monster definition');
    if (!Number.isInteger(x) || !Number.isInteger(y) || !inArea(map, x, y) || s.mapId !== map.id)
      throw new Error('Invalid monster spawn position/map');
    const actor = {
      index,
      instanceId: `${s.runtimeId}:${++s.serial}`,
      monsterId,
      x,
      y,
      direction: Math.floor(this.rng() * 4),
      hp: this.definitions.get(monsterId).hp,
      target: 0,
      targetIsMonster: false,
      moveTimer: 0,
      attackTimer: 0,
    };
    const old = s.monsters.findIndex(m => m.index === index);
    if (old < 0) s.monsters.push(actor);
    else s.monsters[old] = actor;
    return actor;
  }
  serialize(mapId) {
    const map = this.maps.get(mapId);
    if (!map) return null;
    return {
      mapId: map.mapId,
      runtimeId: map.runtimeId,
      serial: map.serial,
      monsters: map.monsters.map(m => ({...m})),
      spawnTimers: [...map.spawnTimers],
      occupants: [...map.occupants],
      resetAt: map.resetAt,
      remnants: Array.from({length: 21}, (_, index) =>
        map.remnants[index] ? {...map.remnants[index]} : null,
      ),
    };
  }
  deserialize(mapId, data) {
    if (!data) return;
    const map = this.maps.get(mapId) || this.create(data.mapId);
    map.runtimeId = data.runtimeId;
    map.serial = data.serial;
    map.monsters = data.monsters ?? [];
    map.spawnTimers = data.spawnTimers ?? [0, 0, 0, 0, 0];
    map.occupants = data.occupants ?? [];
    map.resetAt = data.resetAt ?? 0;
    for (let i = 0; i < 21; i++) {
      const r = data.remnants?.[i];
      map.remnants[i] = r && (r.monsterId || r.x || r.y || r.hp || r.instanceId) ? structuredClone(r) : null;
    }
    this.maps.set(mapId, map);
  }
}
