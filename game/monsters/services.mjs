import {SharedGroundItems} from '../items/ground.mjs';
// Authoritative source monster natives. All mutations target staged VM context.
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {SourceLife} from '../players/life.mjs';
import {hitFloat} from './simulation.mjs';
import {SourceMapSlots} from './areas.mjs';
import {tileAt, zoneAt, inBounds, monsterIndex} from '../world/map.mjs';
const sourceWorld = JSON.parse(readFileSync(new URL('../../data/game/monster-world.json', import.meta.url)));
const playerIndex = n => Number.isInteger(n) && n >= 1 && n <= 80;
// modCombat.bas CombatAttackPlayer / ProjectileAttackPlayer / MagicAttackPlayer
// refusals, in the original order (error packets 9, 20, 6, 19). '' when allowed.
// World merge: the map flags are the zones' (docs/world-merge.md). A friendly zone under
// either player refuses; "anyone can fight" (PK) needs both players in a PK zone.
export function pvpRefusal(map, attacker, victim, {ranged = false} = {}) {
  const tile = s => tileAt(map, s.state.x, s.state.y),
    flags = s => zoneAt(map, s.state.x, s.state.y).flags;
  const pk = flags(attacker) & 64 && flags(victim) & 64;
  if (flags(attacker) & 1 || flags(victim) & 1 || tile(attacker)?.att === 6 || tile(victim)?.att === 6)
    return 'This is a friendly area, you cannot attack here!';
  if (!(attacker.guild > 0) && !pk) return 'You must be a member of a guild to attack other players.';
  if (!ranged && Math.hypot(attacker.state.x - victim.state.x, attacker.state.y - victim.state.y) > 2)
    return 'Player is too far away.';
  if (!(victim.guild > 0) && !pk)
    return 'That player is not in a guild -- you may not attack non-guild players.';
  return '';
}
// A Map whose values are copied the first time they are read: a script's view of the live ground
// items, copied map by map only where the script goes.
class CopyOnRead extends Map {
  copied = new Set();
  get(key) {
    if (!this.copied.has(key) && super.has(key)) {
      this.copied.add(key);
      super.set(key, structuredClone(super.get(key)));
    }
    return super.get(key);
  }
  set(key, value) {
    this.copied?.add(key);
    return super.set(key, value);
  }
  *values() {
    for (const key of this.keys()) yield this.get(key);
  }
  *entries() {
    for (const key of this.keys()) yield [key, this.get(key)];
  }
  [Symbol.iterator]() {
    return this.entries();
  }
  forEach(fn, thisArg) {
    for (const [k, v] of this.entries()) fn.call(thisArg, v, k, this);
  }
}

export class MonsterServices {
  constructor({simulation, characters, ground, sharedGround = null, maps, worldConfig = sourceWorld}) {
    Object.assign(this, {simulation, characters, ground, sharedGround, maps, worldConfig});
    this.mapSlots = new SourceMapSlots(maps);
    this.life = new SourceLife({characters, ground, maps, worldConfig});
    this.life.areaAt = (id, x, y) => this.mapSlots.at(id, x, y);
    this.life.monsterName = id => this.simulation.definitions?.get(id)?.name ?? '';
    this.life.groundFor = (c, draw) => this.groundFor(c, draw);
  }
  groundFor(c, draw) {
    if (!Object.hasOwn(c, 'sharedGroundMaps') || !this.sharedGround)
      throw new Error('Shared script ground context unavailable');
    // Data only enters the VM. Methods/providers stay outside structuredClone.
    // (the script's context holds the live maps by reference: each is copied the first time the
    // script reaches it, so its changes stay in the staged copy until the script succeeds)
    const maps = new CopyOnRead(Object.entries(c.sharedGroundMaps).map(([id, state]) => [Number(id), state]));
    const ground = Object.assign(Object.create(this.sharedGround), {
      maps,
      rng: draw,
      now: () => c.now,
    });
    for (const method of ['drop', 'slot', 'destroy', 'place', 'setValue'])
      ground[method] = (...args) => {
        const result = this.sharedGround[method].apply(ground, args);
        // (the maps as they stand - copied where the script changed them, live elsewhere)
        c.sharedGroundMaps = Object.fromEntries(Map.prototype.entries.call(ground.maps));
        return result;
      };
    return ground;
  }
  call(vm, c, name, parameters) {
    parameters.forEach((value, index) => (c.parameters[index] = value));
    return vm.run(name, c.parameters);
  }
  // Monster areas (docs/world-merge.md): occupancy and the reset timer are per area, as
  // they were per map. `area` defaults to the one at the player's position.
  occupantsOf(c, playerAt, area) {
    return Array.from({length: 80}, (_, i) => i + 1).filter(i => {
      const s = playerAt(c, i);
      return s && this.mapSlots.of(s)?.id === area.id;
    });
  }
  part(c, p, {stateAt, playerAt}, area = null, options = {}) {
    const session = playerAt(c, p);
    area ??= session && this.mapSlots.of(session);
    if (!area) return;
    const {map, state} = stateAt(area.id);
    state.occupants = this.occupantsOf(c, playerAt, area);
    if (!state.occupants.includes(p)) state.occupants.push(p);
    this.simulation.part(map, state, p, c.now, options);
  }
  join(c, p, {stateAt, playerAt, draw}, area = null) {
    const session = playerAt(c, p);
    area ??= session && this.mapSlots.of(session);
    if (!area) return;
    const {map, state} = stateAt(area.id);
    state.occupants = this.occupantsOf(c, playerAt, area).filter(i => i !== p);
    // The merged world resets a stale area out of sight (SourceCombat.resetStale), not as someone
    // walks in: they have been watching its monsters, which would vanish in front of them.
    if (state.occupants.length === 0) state.resetAt = 0;
    const sim = Object.assign(Object.create(this.simulation), {
      reset: (map, state) => this.resetMap(c, map, state, draw),
    });
    sim.join(map, state, p, c.now);
  }
  // Zone and world-map hooks for a player who moved (or appeared: from null, or left:
  // to null): PARTZONE<z> for each zone left, PARTMAP<map> when leaving a world map,
  // then JOINMAP<map> and JOINZONE<z>. The player's book remembers its zones.
  transition(c, p, {playerAt, invoke}, to) {
    const session = playerAt(c, p);
    if (!session?.combat) return;
    const book = session.combat,
      map = to && this.maps.get(to.mapId),
      zones = map ? zoneAt(map, to.x, to.y).ids : [];
    const fromMap = book.zoneMap ?? null,
      fromZones = book.zoneIds ?? [];
    const toMap = to ? to.mapId : null,
      same = fromMap === toMap;
    if (same && fromZones.length === zones.length && fromZones.every((z, i) => z === zones[i])) return;
    book.zoneMap = toMap;
    book.zoneIds = zones;
    for (const z of fromZones) if (!same || !zones.includes(z)) invoke(`PARTZONE${z}`, [p]);
    if (!same && fromMap !== null) invoke(`PARTMAP${fromMap}`, [p]);
    if (!same && toMap !== null) invoke(`JOINMAP${toMap}`, [p]);
    for (const z of zones) if (!same || !fromZones.includes(z)) invoke(`JOINZONE${z}`, [p]);
  }
  resetMap(c, map, state, _draw) {
    this.simulation.reset(map, state);
    // Ground items and doors are shared by every player in the area.
    // (copied first: the script's ground maps are the live ones until changed)
    if (c.sharedGroundMaps[map.id]) c.sharedGroundMaps[map.id] = structuredClone(c.sharedGroundMaps[map.id]);
    const ground = c.sharedGroundMaps[map.id];
    if (ground) SharedGroundItems.resetState(ground, map);
    this.resetDoors?.(map);
  }
  install(bindings, {stateAt, playerAt, draw}) {
    const guildAt = (c, id) => c.guilds?.[id] ?? this.worldConfig.guilds.find(g => g.id === id);
    const emitEffect = (c, effect) => {
      if (effect.mapId < 1 || effect.mapId > 3000) return 0;
      if (
        ![effect.sprite, effect.totalFrames, effect.loopCount ?? 0, effect.endSound].every(
          v => Number.isInteger(v) && v >= 0 && v <= 255,
        ) ||
        !Number.isInteger(effect.speed) ||
        effect.speed < 0 ||
        effect.speed > 65535
      )
        throw new Error('Effect packet Byte/Integer overflow');
      if (!Array.from({length: 80}, (_, i) => i + 1).some(p => playerAt(c, p)?.state.mapId === effect.mapId))
        return 0;
      if ((c.visualEffects ??= []).length >= 100) return 0;
      c.visualEffects.push({id: randomUUID(), at: c.now, ...effect});
      return 0;
    };
    // ResetMap: every area of the world map. ResetMapArea: the areas overlapping a
    // rectangle (an original map converted to world coordinates is exactly one area).
    const resetAreas = (c, list) => {
      for (const area of list) {
        const {map, state} = stateAt(c, area.id);
        this.resetMap(c, map, state, draw);
      }
      return 0;
    };
    // modCombat.bas CombatAttackPlayer (melee: LagHitDistance, PlayerArmor) and
    // MagicAttackPlayer (no range limit; damage + StatConcentration, MagicArmor).
    const playerAttack =
      magic =>
      ([p, target, raw], c, vm) => {
        if (!playerIndex(p) || !playerIndex(target)) return 0;
        const attacker = playerAt(c, p),
          victim = playerAt(c, target);
        if (!attacker || !victim || victim.death) return 0;
        const map = this.maps.get(attacker.state.mapId);
        if (attacker.death || !map || victim.state.mapId !== map.id) return -1;
        const refusal = pvpRefusal(map, attacker, victim, {ranged: magic || !!c.projectileAttack});
        if (refusal) {
          (c.messages ??= []).push({player: p, text: refusal, color: 7});
          return -1;
        }
        if (this.call(vm, c, 'ATTACKPLAYER', [p, target]) !== 0) return -1;
        const base = Math.max(0, Math.min(255, raw));
        const damage = Math.max(
          0,
          Math.min(
            255,
            magic
              ? this.characters.magicArmor(
                  victim,
                  base + (this.characters.config.world.StatConcentration ?? 0),
                  draw,
                )
              : this.characters.playerArmor(victim, base, draw),
          ),
        );
        victim.state.hp = Math.max(0, victim.state.hp - damage);
        if (victim.state.hp === 0 && this.call(vm, c, 'KILLPLAYER', [p, target]) === 0) {
          const oldStatus = victim.status,
            oldXp = victim.character.experience;
          if (!(zoneAt(map, victim.state.x, victim.state.y).flags & 128)) {
            for (const [session, key] of [
              [attacker, 'kills'],
              [victim, 'deaths'],
            ]) {
              if (!(attacker.guild > 0 && victim.guild > 0)) break; // kill tallies only between guild members
              const record = (c.guilds ??= {})[session.guild];
              if (!record) throw new Error('Missing authoritative guild combat record');
              record[key] = (record[key] ?? 0) + 1;
              const member = ((record.members ??= {})[session.guildSlot ?? 0] ??= {});
              member[key] = (member[key] ?? 0) + 1;
              for (const declaration of record.declarations ?? [])
                if (
                  declaration.type === 1 &&
                  declaration.guild === (session === attacker ? victim.guild : attacker.guild)
                )
                  declaration[key] = (declaration[key] ?? 0) + 1;
            }
          }
          this.life.announceDeath(c, target, {killer: p});
          const died = this.life.kill(c, target, p, {
            playerAt,
            draw,
            invoke: (name, args) => this.call(vm, c, name, args),
          });
          if (died) {
            if (oldStatus !== 1) attacker.status = 1;
            const gained = oldXp - victim.character.experience;
            if (gained !== 0) bindings.get('GIVEPLAYEREXP')([p, gained], c, vm);
          }
        }
        // KILLPLAYER can stop the kill (staff can't die: "God Death"; minigames handle their
        // own). The original then leaves the victim alive at 0 HP, harmless there because death
        // is the separate IsDead flag; here 0 HP reads as dead (no moving or regeneration, the
        // death screen), so the survivor keeps 1 HP.
        if (victim.state.hp === 0 && !victim.death) victim.state.hp = 1;
        (c.playerAttacks ??= []).push({attacker: p, target, damage, at: c.now, magic});
        // modCombat.bas: the damage number floats over the victim for the whole map.
        (c.floatTexts ??= []).push({
          mapId: map.id,
          x: victim.state.x,
          y: victim.state.y,
          color: 12,
          text: String(damage),
          kind: 'number',
        });
        return -1;
      };
    const monsterHit =
      magic =>
      ([id, index, p, raw], c, vm) => {
        const at = this.mapSlots.monster(id, index);
        if (!playerIndex(p) || !at) return 0;
        const session = playerAt(c, p);
        if (!session || session.death || session.state.mapId !== id) return 0;
        const {state} = stateAt(c, at.area.id),
          actor = state.monsters.find(m => m.index === at.slot);
        if (!actor) return 0;
        const damage = Math.max(
          0,
          Math.min(
            255,
            this.characters[magic ? 'magicArmor' : 'playerArmor'](
              session,
              Math.max(0, Math.min(255, raw)),
              draw,
            ),
          ),
        );
        if (damage >= session.state.hp) {
          if (
            this.call(vm, c, `MONSTERKILL${actor.monsterId}`, [
              actor.monsterId,
              monsterIndex(at.area, actor.index),
              p,
            ]) === 0
          ) {
            actor.target = 0;
            this.life.announceDeath(c, p, {monsterId: actor.monsterId});
            this.life.kill(c, p, -1, {playerAt, draw, invoke: (name, args) => this.call(vm, c, name, args)});
          }
        } else session.state.hp -= damage;
        (c.monsterAttacks ??= []).push({
          id: `${randomUUID()}:1`,
          mapId: id,
          index: monsterIndex(at.area, actor.index),
          instanceId: actor.instanceId,
          monsterId: actor.monsterId,
          direction: actor.direction,
          target: {kind: 'player', mapId: id, x: session.state.x, y: session.state.y},
          damage,
          outcome: session.death ? 'death' : 'hit',
          at: c.now,
        });
        (c.floatTexts ??= []).push({
          mapId: id,
          x: session.state.x,
          y: session.state.y,
          color: 12,
          text: String(damage),
          kind: 'number',
        });
        return 0;
      };

    // The natives by theme (below the class); each gets the helpers above that it uses.
    const helpers = {
      bindings,
      draw,
      emitEffect,
      guildAt,
      monsterHit,
      playerAt,
      playerAttack,
      resetAreas,
      stateAt,
    };
    installObjectServices(this, helpers);
    installCombatServices(this, helpers);
    installGuildServices(this, helpers);
    installEffectServices(this, helpers);
    installMapServices(this, helpers);
  }
}

// Objects on the ground: reading, changing, destroying and spawning them.
function installObjectServices(self, {bindings, draw, stateAt}) {
  for (const [name, field] of [
    ['GETOBJNUM', 'objectId'],
    ['GETOBJX', 'x'],
    ['GETOBJY', 'y'],
    ['GETOBJVAL', 'value'],
  ]) {
    bindings.set(name, ([id, index], c) => {
      const at = self.mapSlots.object(id, index);
      if (!at) return 0;
      const ground = self.groundFor(c, draw);
      const {map} = stateAt(c, at.area.id);
      return ground.slot(map, at.slot)[field];
    });
  }
  // GetMapObjVal / SetMapObjVal (modScript.bas 1791-1814): the Value of the object in a map's
  // object slot, read or set only when an object lies there.
  bindings.set('GETMAPOBJVAL', ([id, index], c) => {
    const at = self.mapSlots.object(id, index);
    if (!at) return 0;
    const ground = self.groundFor(c, draw),
      {map} = stateAt(c, at.area.id),
      item = ground.slot(map, at.slot);
    return item.objectId > 0 ? item.value : 0;
  });
  bindings.set('SETMAPOBJVAL', ([id, index, value], c) => {
    const at = self.mapSlots.object(id, index);
    if (!at) return 0;
    const ground = self.groundFor(c, draw),
      {map} = stateAt(c, at.area.id);
    ground.setValue(map, at.slot, value);
    return 0;
  });
  bindings.set('DESTROYOBJECT', ([id, index], c) => {
    const at = self.mapSlots.object(id, index);
    if (!at) return 0;
    const ground = self.groundFor(c, draw);
    const {map} = stateAt(c, at.area.id);
    return ground.destroy(map, at.slot);
  });
  bindings.set('SPAWNOBJECT', ([id, objectId, value, x, y], c) => {
    const world = self.maps.get(id),
      area = world && inBounds(world, x, y) ? self.mapSlots.at(id, x, y) : null;
    if (!area || objectId < 1 || objectId > 1000 || value < 0) return 0;
    const {map} = stateAt(c, area.id),
      result = self.groundFor(c, draw).drop(map, {objectId, value, x, y});
    if (!result.ok && !/full/i.test(result.message)) throw new Error(result.message);
    return result.ok ? -1 : 0;
  });
}

// Attacks between players and monsters, armor, HP and death.
function installCombatServices(self, {bindings, draw, monsterHit, playerAt, playerAttack, stateAt}) {
  // GetPlayerArmor / GetPlayerMagicArmor (modScript.bas): the damage left after the player's
  // armour, through the same PlayerArmor / MagicArmor rolls combat uses; 0 outside 1-255.
  for (const [name, magic] of [
    ['GETPLAYERARMOR', false],
    ['GETPLAYERMAGICARMOR', true],
  ])
    bindings.set(name, ([p, damage], c) => {
      if (!Number.isInteger(damage) || damage < 1 || damage > 255) return 0;
      const session = playerAt(c, p);
      if (!session) return 0;
      return magic
        ? self.characters.magicArmor(session, damage, draw)
        : self.characters.playerArmor(session, damage, draw);
    });
  bindings.set('ATTACKPLAYER', playerAttack(false));
  bindings.set('MAGICATTACKPLAYER', playerAttack(true));
  bindings.set('MONSTERATTACKPLAYER', monsterHit(false));
  bindings.set('MONSTERMAGICATTACKPLAYER', monsterHit(true));
  bindings.set('SETPLAYERHP', ([p, hp], c) => {
    if (!playerIndex(p)) return 0;
    const session = playerAt(c, p);
    if (!session) return 0;
    const value = Math.max(1, Math.min(255, hp));
    if (session.death) session.death.sourceHp = value;
    else session.state.hp = value;
    return 0;
  });
  bindings.set('GETPLAYERHP', ([p], c) =>
    playerIndex(p) ? (playerAt(c, p)?.death?.sourceHp ?? playerAt(c, p)?.state.hp ?? 0) : 0,
  );
  bindings.set('GETPLAYERISDEAD', ([p], c) => (playerIndex(p) && playerAt(c, p)?.death ? -1 : 0));
  bindings.set('MAGICATTACKMONSTER', ([p, index, rawDamage], c, vm) => {
    if (!playerIndex(p) || !Number.isInteger(index)) return 0;
    const session = playerAt(c, p);
    if (!session) return 0;
    const at = self.mapSlots.monster(session.state.mapId, index);
    if (!at) return 0;
    const {map, state} = stateAt(c, at.area.id),
      actor = state.monsters.find(m => m.index === at.slot);
    if (!actor) return 0;
    if (session.death || zoneAt(map, session.state.x, session.state.y).flags & 32) return -1;
    if (self.call(vm, c, `ATTACKMONSTER${actor.monsterId}`, [p]) !== 0) return -1;
    const def = self.simulation.definitions.get(actor.monsterId),
      damage = Math.max(
        0,
        Math.min(
          255,
          Math.max(0, Math.min(255, rawDamage)) +
            self.characters.config.world.StatConcentration -
            def.magicDefense,
        ),
      );
    const sim = Object.assign(Object.create(self.simulation), {
      rng: draw,
      sharedGround: self.groundFor(c, draw),
      hook: (name, args) => self.call(vm, c, name, args),
    });
    const f = hitFloat(
      map.mapId,
      actor.x,
      actor.y,
      sim.playerHit(map, state, {index: p, session}, actor, damage),
    );
    if (f) (c.floatTexts ??= []).push(f);
    return -1;
  });
  bindings.set('ATTACKMONSTER', ([p, index, rawDamage], c, vm) => {
    if (!playerIndex(p) || !Number.isInteger(index)) return 0;
    const session = playerAt(c, p);
    if (!session) return 0;
    const at = self.mapSlots.monster(session.state.mapId, index);
    if (!at) return 0;
    const {map, state} = stateAt(c, at.area.id),
      actor = state.monsters.find(m => m.index === at.slot);
    if (!actor) return 0;
    if (self.call(vm, c, `ATTACKMONSTER${actor.monsterId}`, [p]) !== 0) return 0;
    const def = self.simulation.definitions.get(actor.monsterId),
      damage = Math.max(0, Math.min(255, rawDamage)) - def.armor;
    const sim = Object.assign(Object.create(self.simulation), {
      rng: draw,
      sharedGround: self.groundFor(c, draw),
      hook: (name, args) => self.call(vm, c, name, args),
    });
    const where = {x: actor.x, y: actor.y},
      result = sim.playerHit(map, state, {index: p, session}, actor, Math.max(0, damage));
    const f = hitFloat(map.mapId, where.x, where.y, result);
    if (f) (c.floatTexts ??= []).push(f);
    return result.event === 'kill' ? -1 : 0;
  });
}

// Guild banks and sprites.
function installGuildServices(self, {bindings, guildAt}) {
  bindings.set('GETGUILDBANK', ([id], c) => {
    if (id < 1 || id > 255) return 0;
    const guild = guildAt(c, id);
    if (!guild) return 0;
    if (!Number.isInteger(guild.bank) || guild.bank < -2147483648 || guild.bank > 2147483647)
      throw new Error('Invalid source guild bank');
    return guild.bank;
  });
  bindings.set('SETGUILDBANK', ([id, bank], c) => {
    if (id < 1 || id > 255) return 0;
    const guild = guildAt(c, id);
    if (!guild?.name) return 0;
    if (!Number.isInteger(bank) || bank < -2147483648 || bank > 2147483647)
      throw new Error('Guild bank LONG overflow');
    ((c.guilds ??= {})[id] ??= structuredClone(guild)).bank = bank;
    return 0;
  });
  bindings.set('GETGUILDSPRITE', ([id], c) => (id >= 1 && id <= 255 ? (guildAt(c, id)?.sprite ?? 0) : 0));
}

// Tile, character and monster effects.
function installEffectServices(self, {bindings, emitEffect, playerAt}) {
  bindings.set('CREATETILEEFFECT', ([id, x, y, sprite, speed, totalFrames, loopCount, endSound], c) => {
    const map = self.maps.get(id);
    if (!map) return 0;
    return emitEffect(c, {
      kind: 'tile',
      mapId: id,
      x: Math.max(0, Math.min(map.width - 1, x)),
      y: Math.max(0, Math.min(map.height - 1, y)),
      sprite,
      speed,
      totalFrames,
      loopCount,
      endSound,
    });
  });
  bindings.set(
    'CREATECHARACTEREFFECT',
    ([id, player, sprite, speed, totalFrames, loopCount, endSound], c) => {
      if (!playerIndex(player)) return 0; // Chr$(Player) of a bad index draws nothing
      return emitEffect(c, {
        kind: 'character',
        mapId: id,
        player,
        sprite,
        speed,
        totalFrames,
        loopCount,
        endSound,
      });
    },
  );
  bindings.set('CREATEMONSTEREFFECT', ([id, player, index, sprite, speed, _totalFrames, endSound], c) => {
    if (!playerIndex(player) || !self.mapSlots.monster(id, index))
      throw new Error('Invalid monster effect target');
    const source = playerAt(c, player)?.state;
    if (!source) throw new Error('Unavailable monster effect source');
    // Opcode99 subtype3 reads total frames from speed's LOW BYTE, not its
    // transmitted frame-count byte (DirectXClient/modProcess.bas:1895).
    return emitEffect(c, {
      kind: 'monster',
      mapId: id,
      index,
      x: source.x,
      y: source.y,
      sprite,
      speed,
      totalFrames: speed & 255,
      loopCount: 0,
      endSound,
    });
  });
}

// Resetting maps and areas, warping players.
function installMapServices(self, {bindings, draw, playerAt, resetAreas, stateAt}) {
  bindings.set('RESETMAP', ([id], c) => resetAreas(c, self.mapSlots.all(id)));
  bindings.set('RESETMAPAREA', ([id, x1, y1, x2, y2], c) =>
    resetAreas(
      c,
      self.mapSlots.all(id).filter(a => a.x1 <= x2 && a.x2 >= x1 && a.y1 <= y2 && a.y2 >= y1),
    ),
  );
  bindings.set('PLAYERWARP', ([p, id, x, y], c, vm) => {
    if (!playerIndex(p) || !Number.isInteger(id) || id < 1 || id > 3000) return 0;
    const destination = self.maps.get(id);
    if (!destination) throw new Error('Unavailable original warp map');
    if (!inBounds(destination, x, y)) return 0;
    const session = playerAt(c, p);
    if (!session) return 0;
    const caps = {
      stateAt: id => stateAt(c, id),
      playerAt,
      draw,
      invoke: (name, args) => self.call(vm, c, name, args),
    };
    const from = self.mapSlots.of(session);
    if (from) self.part(c, p, caps, from);
    Object.assign(session.state, {mapId: id, x, y});
    if (p === c.playerId) c.mapId = id;
    const to = self.mapSlots.of(session);
    if (to) self.join(c, p, caps, to);
    if (session.combat) session.combat.areaId = to?.id ?? null;
    self.transition(c, p, caps, {mapId: id, x, y});
    return 0;
  });
}
