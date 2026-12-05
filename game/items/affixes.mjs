// modServer.bas:3604-3668. Preserve first-gap scan and post-loop INDEX check
// (not selected ID). Current source has no row1 => both natural rolls are zero.
const KEYS = {
  8: 'maxHp',
  9: 'maxEnergy',
  10: 'maxMana',
  11: 'physicalAttack',
  12: 'totalDefense',
  13: 'magicDefense',
};
export class Affixes {
  constructor(catalog) {
    this.tables = {
      prefix: new Map(catalog.tables.Prefix.map(r => [r.Number, structuredClone(r)])),
      suffix: new Map(catalog.tables.Suffix.map(r => [r.Number, structuredClone(r)])),
    };
  }
  valid(item, object) {
    if (!item || Object.hasOwn(item, 'itemPrefix') || Object.hasOwn(item, 'itemSuffix')) return false;
    // Any Byte is a valid modifier (the original's ItemPrefix/ItemSuffix arrays are 0-255): a
    // number with no row, or a row whose ModificationType isn't one of 8-13, adds nothing
    // (modServer.bas 2420-2550 Select Case has no other cases). Scripts set such numbers as
    // markers (USEOBJ230, the Guardian Plate, sets suffix 255).
    return ['prefix', 'suffix'].every(
      k =>
        !Object.hasOwn(item, k) ||
        (Number.isInteger(item[k]) &&
          item[k] >= 0 &&
          item[k] <= 255 &&
          (item[k] === 0 || [1, 2, 3, 4, 7, 8, 10].includes(object?.type))),
    );
  }
  roll(rng) {
    const one = k => {
      if (Math.floor(rng() * 100) > 40) return 0;
      const t = this.tables[k];
      let count = 0;
      while (count < 255 && t.get(count + 1)?.Name.length) count++;
      if (!count) return 0;
      let selected = 0,
        index = 1;
      for (; index <= 5; index++) {
        selected = Math.floor(rng() * count) + 1;
        if (t.get(selected)?.OccursNaturally) break;
      }
      return t.get(index)?.OccursNaturally ? selected : 0;
    };
    return {prefix: one('prefix'), suffix: one('suffix')};
  }
  effects(item) {
    const result = {physicalAttack: 0, totalDefense: 0, magicDefense: 0, maxHp: 0, maxMana: 0, maxEnergy: 0};
    for (const k of ['prefix', 'suffix'])
      if (item[k]) {
        const r = this.tables[k].get(item[k]);
        if (r && Object.hasOwn(KEYS, r.ModificationType))
          result[KEYS[r.ModificationType]] += r.ModificationValue;
      }
    return result;
  }
  // The original's bonus line order: prefix first, then suffix (modInterface.bas).
  bonuses(item) {
    const LABEL = {8: 'HP', 9: 'Energy', 10: 'Mana', 11: 'Damage', 12: 'Defense', 13: 'Magic Defense'};
    return ['prefix', 'suffix']
      .map(k => (item[k] ? this.tables[k].get(item[k]) : null))
      .filter(r => r && LABEL[r.ModificationType])
      .map(r => ({stat: LABEL[r.ModificationType], value: r.ModificationValue}));
  }
  name(item, object) {
    return [this.tables.prefix.get(item.prefix)?.Name, object.name, this.tables.suffix.get(item.suffix)?.Name]
      .filter(v => v !== undefined)
      .join(' ');
  }
}
