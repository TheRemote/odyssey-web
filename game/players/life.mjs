// Original PlayerDied / PlayerTimer lifecycle, operating on VM-staged state.
import {zoneAt} from '../world/map.mjs';
export class SourceLife {
  // areaAt(mapId, x, y): the ground-item area at a world position (set by the services).
  constructor({characters, ground, maps, worldConfig}) {
    Object.assign(this, {characters, ground, maps, worldConfig});
    this.monsterName = () => '';
    this.areaAt = null;
  }
  // Death announcements, sent once a death is allowed (after MONSTERKILL /
  // KILLPLAYER) and before PlayerDied, as the original client printed them:
  // victim 52/53, killer 45, everyone else 61/62 (the victim's map also sees
  // "Dead!" and hears sound 8), damage tile 110 (SendAll). The victim's own
  // death sound is played by the client when its HP reaches 0.
  announceDeath(c, p, {killer = 0, monsterId = 0} = {}) {
    const victim = c.players?.[p] ?? (p === c.playerId ? c.session : null);
    if (!victim) return;
    const name = victim.name ?? '',
      state = victim.state;
    // For the death screen: what killed them (kill() keeps it on the death).
    victim.deathCause = monsterId
      ? {kind: 'monster', name: this.monsterName(monsterId)}
      : killer >= 1
        ? {kind: 'player', name: (c.players?.[killer] ?? null)?.name ?? 'another player'}
        : null;
    const tell = (player, text) => (c.messages ??= []).push({player, text, color: 12});
    const others = (text, except) => (c.broadcasts ??= []).push({map: null, text, color: 12, except});
    // "The victim's map" is everyone who can see the victim (docs/world-merge.md).
    const fall = except => {
      (c.floatTexts ??= []).push({mapId: state.mapId, x: state.x, y: state.y, color: 12, text: 'Dead!'});
      (c.broadcasts ??= []).push({
        map: null,
        near: {mapId: state.mapId, x: state.x, y: state.y},
        sound: 8,
        except,
      });
    };
    if (monsterId) {
      const monster = this.monsterName(monsterId);
      tell(p, `The ${monster} has killed you!`);
      others(`${name} has been killed by a ${monster}!`, [p]);
      fall([p]);
      return;
    }
    if (killer >= 1) {
      const k = c.players?.[killer]?.name ?? '',
        justice = victim.status === 1;
      tell(p, justice ? `${k} has put you to justice!` : `${k} has murdered you in cold blood!`);
      tell(
        killer,
        justice
          ? `You have put the evil murderer ${name} to justice!`
          : `You have murdered ${name} in cold blood!`,
      );
      (c.broadcasts ??= []).push({player: killer, map: null, sound: 8});
      if (killer === p) {
        others(`${k} has died!`, [p]);
        return;
      }
      others(justice ? `${k} has put ${name} to justice!` : `${k} has murdered ${name} in cold blood!`, [
        p,
        killer,
      ]);
      fall([p, killer]);
      return;
    }
    tell(p, 'You have died!');
    others(`${name} has died!`, [p]);
  }
  // A saved death: when to respawn and the health to come back with, and (for the death
  // screen) what killed the player and where they will wake. The last two were left out of
  // this check, so a player dead at a restart stopped the server from starting.
  validate(death) {
    if (death === undefined) return true;
    if (!death || typeof death !== 'object' || Array.isArray(death)) return false;
    const keys = Object.keys(death);
    return (
      keys.every(k => ['respawnAt', 'sourceHp', 'cause', 'wake'].includes(k)) &&
      Number.isSafeInteger(death.respawnAt) &&
      death.respawnAt > 0 &&
      Number.isInteger(death.sourceHp) &&
      death.sourceHp >= 0 &&
      death.sourceHp <= 255 &&
      (death.cause === undefined ||
        death.cause === null ||
        (typeof death.cause === 'object' &&
          !Array.isArray(death.cause) &&
          JSON.stringify(death.cause).length <= 500)) &&
      (death.wake === undefined ||
        death.wake === null ||
        (typeof death.wake === 'string' && death.wake.length <= 200))
    );
  }
  advance(c, p, {playerAt, invoke, draw, part, join}) {
    const session = playerAt(c, p),
      dead = session?.death;
    if (!dead || c.now <= dead.respawnAt) return null;
    part(p);
    session.state.hp = dead.sourceHp;
    delete session.death;
    const guild = c.guilds?.[session.guild] ?? this.worldConfig.guilds.find(g => g.id === session.guild);
    let destination;
    if (guild?.hall > 0) destination = this.worldConfig.halls.find(h => h.id === guild.hall);
    else {
      let selected = Math.floor(draw() * 4);
      if (session.inventory.level <= 15) selected = 2;
      destination = this.worldConfig.starts[selected];
      // frmMain PlayerTimer: the start location's message ("You wake up at the Inn in Crendale.").
      if (destination?.message) (c.messages ??= []).push({player: p, text: destination.message, color: 15});
    }
    if (!destination) throw new Error('Unavailable original resurrection destination');
    const mapId = Math.max(1, Math.min(3000, destination.mapId)),
      map = this.maps.get(mapId);
    if (!map) throw new Error('Undecoded original resurrection map');
    Object.assign(session.state, {
      mapId,
      x: Math.min(map.width - 1, destination.x),
      y: Math.min(map.height - 1, destination.y),
    });
    if (p === c.playerId) c.mapId = mapId;
    join(p);
    if (session.death) session.death.sourceHp = session.state.maxHp;
    else session.state.hp = session.state.maxHp;
    session.state.mana = session.state.maxMana;
    session.state.energy = session.state.maxEnergy;
    invoke('PLAYERRESURRECT', [p]);
    return {ok: true, event: 'resurrect', message: ''}; // the original said nothing
  }
  kill(c, p, killer, {playerAt, invoke, draw}) {
    const session = playerAt(c, p);
    if (!session) return false;
    const sourceHp = session.death?.sourceHp ?? session.state.hp;
    // The death screen: the cause (announceDeath's, or the killing player, or the place) and
    // where they will wake (their guild hall, else the start location resurrect() picks).
    const cause =
      session.deathCause ??
      (killer >= 1 && killer !== p
        ? {kind: 'player', name: playerAt(c, killer)?.name ?? 'another player'}
        : {kind: 'place'});
    delete session.deathCause;
    const hall = (c.guilds?.[session.guild] ?? this.worldConfig.guilds.find(g => g.id === session.guild))
      ?.hall;
    const start =
      hall > 0
        ? this.worldConfig.halls.find(h => h.id === hall)
        : session.inventory.level <= 15
          ? this.worldConfig.starts[2]
          : null;
    const wake =
      hall > 0
        ? `your guild hall${start?.name ? ` (${start.name})` : ''}`
        : start
          ? this.maps.get(start.mapId)?.name || 'town'
          : 'one of the town inns';
    session.death = {respawnAt: c.now + this.worldConfig.deathTime * 1000, sourceHp, cause, wake};
    this.onDeath?.(session, cause);
    // IsDead/DeadTick are set BEFORE PLAYERDIE. Stop protects possessions;
    // it does not veto death or its six-second wait.
    // modServer.bas 1077: on an arena (map flag bit 7) the player dies but drops nothing and
    // PLAYERDIE does not run.
    const map0 = this.maps.get(session.state.mapId);
    if (map0 && zoneAt(map0, session.state.x, session.state.y).flags & 128) {
      session.state.hp = 0;
      return false;
    }
    const protectedDeath = invoke('PLAYERDIE', [p]) !== 0;
    session.state.hp = 0;
    if (protectedDeath) return false;
    if (killer !== p && session.status === 1) session.status = 0;
    const map = this.maps.get(session.state.mapId);
    if (!map) throw new Error('Unavailable source death map');
    const category = item => {
      const type = this.characters.objects.get(item.objectId).type;
      return type === 8 ? 5 : type;
    };
    const drop = item => {
      let transferred = false;
      const recipient = killer >= 1 && killer !== p ? playerAt(c, killer) : null;
      if (recipient) {
        const object = this.characters.objects.get(item.objectId),
          stack = [6, 11].includes(object.type),
          bag = recipient.inventory.items;
        const existing = stack ? bag.find(i => !i.equipped && i.objectId === item.objectId) : null;
        const slot =
          existing?.slot ??
          Array.from({length: 20}, (_, i) => i + 1).find(n => !bag.some(i => i.slot === n && !i.equipped));
        if (slot && invoke(`GETOBJ${item.objectId}`, [killer, item.value]) === 0) {
          if (existing) {
            existing.value += item.value;
            existing.quantity = existing.value;
          } else bag.push({...structuredClone(item), slot, equipped: false});
          transferred = true;
        }
      }
      // Otherwise it falls to the shared map ground where the player died.
      const area = this.areaAt?.(map.id, session.state.x, session.state.y) ?? map;
      if (!transferred) this.groundFor(c, draw)?.place(area, item, session.state.x, session.state.y);
      session.inventory.items.splice(session.inventory.items.indexOf(item), 1);
    };
    // Native selected ammo cursor is an Inv slot, not an object definition.
    const ammo = session.inventory.items.find(i => !i.equipped && i.slot === session.ammoSlot);
    if (ammo) {
      const gate = invoke(`DROPOBJ${ammo.objectId}`, [p, ammo.value]);
      if (!(this.characters.objects.get(ammo.objectId).flags & 4) && gate === 0) drop(ammo);
    }
    const chosen = Math.floor(draw() * 5) + 1,
      equipment = () =>
        session.inventory.items.filter(i => i.equipped).sort((a, b) => category(a) - category(b));
    const selected = equipment().find(i => category(i) === chosen);
    let dropped = false;
    if (selected) {
      const gate = invoke(`DROPOBJ${selected.objectId}`, [p, selected.value]);
      if (!(this.characters.objects.get(selected.objectId).flags & 4) && gate === 0) {
        drop(selected);
        dropped = true;
      }
    }
    if (!dropped)
      for (const item of equipment()) {
        const gate = invoke(`DROPOBJ${item.objectId}`, [p, item.value]);
        if (!(this.characters.objects.get(item.objectId).flags & 4) && gate === 0) {
          drop(item);
          break;
        }
      }
    for (const item of [...session.inventory.items]
      .filter(i => !i.equipped)
      .sort((a, b) => a.slot - b.slot)) {
      const rolled = draw() <= 0.3,
        gate = invoke(`DROPOBJ${item.objectId}`, [p, item.value]);
      if (rolled && gate === 0 && !(this.characters.objects.get(item.objectId).flags & 4)) drop(item);
    }
    this.characters.apply(session);
    return true;
  }
}
