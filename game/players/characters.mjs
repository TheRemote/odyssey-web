// Character stats and equipment from the original source (modCombat.bas
// PlayerDamage/PlayerArmor/MagicArmor, class Start/Max tables, ring modes).
// VB6 CInt: nearest integer, exact .5 ties round to the even integer.
const cInt = x => {
  const rounded = Math.round(x);
  const frac = x - Math.trunc(x);
  if (frac === 0.5 || frac === -0.5) return rounded % 2 === 0 ? rounded : rounded - 1;
  return rounded;
};
export class SourceCharacters {
  constructor(config, objectCatalog, affixes = null) {
    // Items worn out since the last combat output ("Your X breaks!", packet 57);
    // SourceCombat.fanout turns them into chat lines for their owners.
    this.broken = [];
    this.config = structuredClone(config);
    this.classes = new Map(this.config.classes.map(c => [c.id, c]));
    this.objects = new Map(structuredClone(objectCatalog.objects).map(o => [o.id, o]));
    this.affixes = affixes;
  }

  validate(character) {
    if (character === undefined) return true; // No class chosen yet (new account in the creator).
    return (
      character !== null &&
      !Array.isArray(character) &&
      typeof character === 'object' &&
      // exactly these two keys (checked directly: this runs for every view, and sorting and joining
      // the keys each time showed in the server's profile)
      Object.keys(character).length === 2 &&
      Object.hasOwn(character, 'classId') &&
      Object.hasOwn(character, 'experience') &&
      Number.isInteger(character.classId) &&
      this.classes.has(character.classId) &&
      Number.isInteger(character.experience) &&
      character.experience >= 0 &&
      character.experience <= 2147483647
    );
  }

  baseStats(session) {
    if (!this.validate(session.character)) throw new Error('Invalid character.');
    if (session.character === undefined) return null;
    if (
      !Number.isInteger(session.inventory?.level) ||
      session.inventory.level < 1 ||
      session.inventory.level > this.config.world.MaxLevel
    )
      throw new Error('Invalid character level.');
    const c = this.classes.get(session.character.classId);
    const world = this.config.world;
    const max = (kind, stat) =>
      Math.min(
        255,
        c[`Start${kind}`] +
          cInt((c[`Max${kind}`] - c[`Start${kind}`]) * (session.inventory.level / world.MaxLevel)) +
          world[stat],
      );
    const gear = this.combatEquipmentSupported(session)
      ? session.inventory.items.filter(i => i.equipped)
      : [];
    const weapon = gear.find(i => this.objects.get(i.objectId).type === 1);
    const ring = gear.find(i => this.objects.get(i.objectId).type === 8);
    const armor = gear.filter(i => [3, 4].includes(this.objects.get(i.objectId).type));
    const mods = gear.map(i => this.affixes?.effects(i) ?? {}),
      bonus = k => mods.reduce((n, m) => n + (m[k] ?? 0), 0);
    return {
      physicalAttack: Math.min(
        255,
        world.StatStrength +
          (weapon ? this.objects.get(weapon.objectId).data[1] : 0) +
          (ring ? this.objects.get(ring.objectId).data[2] : 0) +
          bonus('physicalAttack'),
      ),
      totalDefense: Math.min(
        255,
        armor.reduce((n, i) => n + this.objects.get(i.objectId).data[1], 0) + bonus('totalDefense'),
      ),
      magicDefense: Math.min(
        255,
        armor.reduce((n, i) => n + this.objects.get(i.objectId).data[2], 0) + bonus('magicDefense'),
      ),
      maxHp: Math.min(255, max('HP', 'StatConstitution') + bonus('maxHp')),
      maxMana: Math.min(255, max('Mana', 'StatWisdom') + bonus('maxMana')),
      maxEnergy: Math.min(255, max('Energy', 'StatStamina') + bonus('maxEnergy')),
    };
  }

  calculate(session) {
    const stats = this.baseStats(session);
    if (!stats) return stats;
    const gear = this.combatEquipmentSupported(session)
        ? session.inventory.items.filter(i => i.equipped)
        : [],
      ring = gear.find(i => this.objects.get(i.objectId).type === 8);
    if (!ring) return stats;
    const r = this.objects.get(ring.objectId),
      weapon = gear.find(i => this.objects.get(i.objectId).type === 1),
      mods = gear.map(i => this.affixes?.effects(i) ?? {});
    stats.physicalAttack = Math.min(
      255,
      this.config.world.StatStrength +
        (weapon ? this.objects.get(weapon.objectId).data[1] : 0) +
        (r.data[0] === 0 ? r.data[2] : 0) +
        mods.reduce((n, m) => n + (m.physicalAttack ?? 0), 0),
    );
    if (r.data[0] === 1) stats.totalDefense = Math.min(255, stats.totalDefense + r.data[2]);
    if (r.data[0] === 2) stats.magicDefense = Math.min(255, stats.magicDefense + r.data[2]);
    return stats;
  }
  combatEquipmentSupported(session) {
    // Weapon slot holds a weapon (1) or projectile weapon (10); slot 6 an ammunition stack (11).
    const gear = session.inventory?.items?.filter(i => i.equipped),
      slot = t => (t === 10 ? 1 : t);
    return (
      Array.isArray(gear) &&
      gear.length <= 6 &&
      new Set(gear.map(i => slot(this.objects.get(i.objectId)?.type))).size === gear.length &&
      gear.every(i => {
        const o = this.objects.get(i.objectId);
        if (o?.type === 11)
          return Number.isInteger(i.value) && i.value > 0 && i.quantity === i.value && i.durability == null;
        // Projectile weapons never wear in the original (Value 0, no durability).
        if (o?.type === 10)
          return (
            i.quantity === 1 &&
            (i.durability == null || i.durability === i.value) &&
            o.levelRequired <= session.inventory.level &&
            (o.classRestrictionMask === 0 ||
              !(o.classRestrictionMask & (1 << (session.character.classId - 1))))
          );
        return (
          [1, 2, 3, 4, 8, 10].includes(o?.type) &&
          Number.isInteger(i.value) &&
          i.value > 0 &&
          i.value <= 2550 &&
          i.durability === i.value &&
          i.quantity === 1 &&
          (this.affixes ? this.affixes.valid(i, o) : !i.prefix && !i.suffix) &&
          o.levelRequired <= session.inventory.level &&
          (o.classRestrictionMask === 0 || !(o.classRestrictionMask & (1 << (session.character.classId - 1))))
        );
      })
    );
  }
  playerDamage(session) {
    if (!this.combatEquipmentSupported(session)) throw new Error('Invalid source combat equipment');
    for (const type of [1, 8]) {
      const item = session.inventory.items.find(
        i => i.equipped && this.objects.get(i.objectId).type === type,
      );
      if (item && (type === 1 || this.objects.get(item.objectId).data[0] === 0)) this.wear(session, item);
    }
    return this.apply(session).physicalAttack;
  }
  wear(session, item) {
    const o = this.objects.get(item.objectId);
    item.value = o.flags & 2 ? 1 : item.value - 1;
    item.durability = item.value;
    if (item.value <= 0) {
      session.inventory.items.splice(session.inventory.items.indexOf(item), 1);
      this.broken.push({account: session.accountUsername, name: o.name});
    }
    this.apply(session);
  }
  playerArmor(session, damage, rng) {
    return this.armor(session, damage, rng, false);
  }
  magicArmor(session, damage, rng) {
    return this.armor(session, damage, rng, true);
  }
  armor(session, damage, rng, magic) {
    if (!this.combatEquipmentSupported(session)) throw new Error('Invalid source combat equipment');
    const find = type =>
      session.inventory.items.find(i => i.equipped && this.objects.get(i.objectId).type === type);
    const wear = item => this.wear(session, item);
    const shield = find(2);
    if (shield && Math.floor(rng() * 100) < 30) {
      damage -= this.objects.get(shield.objectId).data[magic ? 2 : 1];
      wear(shield);
    }
    const ring = find(8);
    if (ring && this.objects.get(ring.objectId).data[0] === (magic ? 2 : 1)) {
      wear(ring);
      if (ring.value <= 0 && !magic) {
        const inv5 = session.inventory.items.find(i => i.slot === 5 && !i.equipped);
        if (inv5) session.inventory.items.splice(session.inventory.items.indexOf(inv5), 1);
      }
    }
    for (const type of [3, 4]) {
      const item = find(type);
      if (item) wear(item);
    }
    return damage - this.apply(session)[magic ? 'magicDefense' : 'totalDefense'];
  }
  describe(session) {
    const stats = this.calculate(session);
    if (!stats) return null;
    return {
      ...session.character,
      className: this.classes.get(session.character.classId).name,
      level: session.inventory.level,
      stats,
    };
  }

  select(session, classId) {
    if (session.character !== undefined)
      return {ok: false, message: 'Character class is already selected or invalid.'};
    if (!Number.isInteger(classId) || !this.classes.has(classId))
      return {ok: false, message: 'Invalid character class.'};
    if (
      !Number.isInteger(session.inventory?.level) ||
      session.inventory.level < 1 ||
      session.inventory.level > this.config.world.MaxLevel
    )
      return {ok: false, message: 'Invalid character level.'};
    session.character = {classId, experience: 0};
    this.apply(session, {initialize: true});
    return {ok: true, message: 'Class selected.'};
  }

  apply(session, {initialize = false} = {}) {
    const stats = this.calculate(session);
    if (!stats) return null;
    session.stats = stats;
    for (const [current, maximum] of [
      ['hp', 'maxHp'],
      ['mana', 'maxMana'],
      ['energy', 'maxEnergy'],
    ]) {
      session.state[maximum] = stats[maximum];
      session.state[current] = initialize ? stats[maximum] : Math.min(session.state[current], stats[maximum]);
    }
    return stats;
  }
}
