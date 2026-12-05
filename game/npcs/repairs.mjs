// Native RepairAll modServer3359, GetRepairCost2280; opcode65/case3.
// Deliberately require current repair-NPC for case3 (native omits authorization).
const vb = x => {
  const n = Math.round(x);
  return x % 1 === 0.5 && n % 2 ? n - 1 : n;
};
export class Repairs {
  constructor(npcs, catalog, {bank}) {
    this.npcs = new Map(npcs.npcs.map(n => [n.id, n]));
    this.objects = new Map(catalog.objects.map(o => [o.id, o]));
    this.bank = bank;
    this.money = 6;
  } // money: World.ObjMoney
  cost(item) {
    const o = this.objects.get(item?.objectId);
    if (!o || ![1, 2, 3, 4, 8].includes(o.type) || o.flags & 3 || !o.sellPrice) return 0;
    const base = o.data[o.type === 8 ? 1 : 0];
    if (base <= 0) return 0;
    // Preserve the original BAG missing parentheses: value/base*10, not value/(base*10).
    return Math.max(
      0,
      vb(
        o.sellPrice -
          (item.value / (item.equipped ? base * 10 : base)) * (item.equipped ? 1 : 10) * o.sellPrice,
      ),
    );
  }
  describe(s, map) {
    const npc = this.npcs.get(map?.npc);
    if (!(npc?.flags & 2) || s.state.mapId !== map.id) return null;
    return {
      npc: {id: npc.id, name: npc.name},
      items: s.inventory.items.map(i => ({slot: i.slot, cost: this.cost(i)})).filter(i => i.cost > 0),
      note: 'Repair all eligible items, source slot order. Bag repair cost retains the native parentheses quirk; zero-cost items are skipped.',
    };
  }
  repairAll(s, map) {
    const reject = message => ({ok: false, event: 'blocked', message});
    if (s.state.hp <= 0 || s.death || !this.describe(s, map) || !this.bank.validItems(s.inventory?.items, 20))
      return reject('Living owner on a repair NPC map with valid items required.');
    const items = structuredClone(s.inventory.items);
    let paid = 0,
      count = 0;
    // Native bag1..20 then equipped positions1..5, NOT web bag ordering for gear.
    const order = [
      ...items.filter(i => !i.equipped).sort((a, b) => a.slot - b.slot),
      ...items
        .filter(i => i.equipped)
        .sort((a, b) => this.objects.get(a.objectId).type - this.objects.get(b.objectId).type),
    ];
    for (const i of order) {
      const cost = this.cost(i);
      if (cost <= 0) continue;
      const money = items.find(i => i.objectId === this.money && !i.equipped);
      if (!money || money.value < cost) continue;
      money.value -= cost;
      money.quantity = money.value;
      if (!money.value) items.splice(items.indexOf(money), 1);
      const o = this.objects.get(i.objectId);
      i.value = o.data[o.type === 8 ? 1 : 0] * 10;
      i.durability = i.value;
      paid += cost;
      count++;
    }
    if (!count) return reject('No affordable, repairable worn equipment (native zero-cost items skipped).');
    s.inventory.items = items;
    return {
      ok: true,
      event: 'repair',
      paid,
      count,
      message: `Repaired ${count} item(s) for ${paid} Gold Coins.`,
    };
  }
}
