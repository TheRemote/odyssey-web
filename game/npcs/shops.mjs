import {inBounds} from '../world/map.mjs';
import {slotAllowed} from '../items/inventory.mjs';
// Source: Server/modDatabase.bas:450-466; modProcess.bas:2487-2575.
// NPCs belong to maps, NOT positioned sprites: original trade checks Map.NPC
// only, with no distance/facing test. Stable equipped flags remain approximate.
const stackable = object => [6, 11].includes(object.type);
const MAX_VALUE = 2147483647;
const MONEY = 6; // World.ObjMoney (see bank.mjs BANK_POLICY)
// VB CLng: round half to even.
const vbRound = n => {
  const f = Math.floor(n),
    d = n - f;
  return d > 0.5 || (d === 0.5 && f % 2 !== 0) ? f + 1 : f;
};

const deepFreeze = v => {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const x of Object.values(v)) deepFreeze(x);
  }
  return v;
};
export class Shops {
  constructor(npcCatalog, objectCatalog, {hooks} = {}) {
    this.npcs = new Map(structuredClone(npcCatalog.npcs).map(n => [n.id, n]));
    this.objects = new Map(structuredClone(objectCatalog.objects).map(o => [o.id, o]));
    this.hooks = hooks;
    this.money = MONEY; // World.ObjMoney; the server keeps it in step with the world options
  }

  trade(session, map, offerIndex) {
    if (!Number.isInteger(offerIndex) || offerIndex < 0 || offerIndex > 9)
      return {ok: false, message: 'Offer index must be an integer from 0 to 9.'};
    const state = session?.state;
    if (!state || state.mapId !== map?.id || !(state.hp > 0) || !inBounds(map, state.x, state.y)) {
      return {ok: false, message: 'You must be alive on this NPC’s map to trade.'};
    }
    const shop = this.describe(map),
      offer = shop?.offers.find(o => o.index === offerIndex);
    if (!offer) return {ok: false, message: 'No such NPC offer.'};
    if (!offer.supported) return {ok: false, message: offer.unsupportedReason};
    const give = this.objects.get(offer.giveObjectId),
      take = this.objects.get(offer.takeObjectId);
    const bag = session.inventory?.items;
    const invalid =
      !Array.isArray(bag) ||
      bag.length > 25 ||
      new Set(bag.map(i => i.slot)).size !== bag.length ||
      bag.some(i => {
        const object = this.objects.get(i.objectId);
        return (
          !object ||
          !slotAllowed(i, object.type) ||
          typeof i.equipped !== 'boolean' ||
          !Number.isInteger(i.value) ||
          i.value < 0 ||
          i.value > MAX_VALUE ||
          (stackable(object) ? i.quantity !== i.value || i.value === 0 : i.quantity !== 1)
        );
      });
    if (invalid) return {ok: false, message: 'Invalid inventory state; exchange cancelled.'};
    const plan = items => {
      const payment = items.find(i => i.objectId === take.id && !i.equipped);
      if (!payment || (stackable(take) && payment.value < offer.takeQuantity))
        return {error: 'You cannot afford that exchange.'};
      const stack = stackable(give) && items.find(i => i.objectId === give.id && !i.equipped);
      const slot =
        stack?.slot ?? Array.from({length: 20}, (_, i) => i + 1).find(n => !items.some(i => i.slot === n));
      if (!slot) return {error: 'Your inventory is full!'};
      // Fail closed instead of original clamping: a clipped reward is not an exact exchange.
      if (stack && stack.value + offer.giveQuantity > MAX_VALUE)
        return {error: 'Resulting item stack exceeds the source Long limit.'};
      return {payment, stack, slot};
    };
    if (plan(bag).error) return {ok: false, message: plan(bag).error};
    // modProcess.bas Case 53: Parameter(1) = GiveValue, then
    // RunScript("GETOBJ"+give) = 0 And RunScript("DROPOBJ"+take) = 0 (VB And runs both).
    const context = {mapId: map.id, session, params: [offer.giveValue]};
    const got = this.hooks?.run(`GETOBJ${give.id}`, context) ?? {ok: true},
      dropped = this.hooks?.run(`DROPOBJ${take.id}`, context) ?? {ok: true};
    const notices = [...(got.notices ?? []), ...(dropped.notices ?? [])];
    if (!got.ok || !dropped.ok)
      return {
        ok: false,
        event: 'blocked',
        message: notices.length ? '' : [got.message, dropped.message].filter(Boolean).join('\n'),
        notices,
      };
    // The scripts may have changed the bag; trade against what is there now.
    const items = structuredClone(session.inventory.items),
      {payment, stack, slot, error} = plan(items);
    if (error) return {ok: false, event: 'blocked', message: error, notices};
    if (stackable(take) && payment.value > offer.takeQuantity) {
      payment.value -= offer.takeQuantity;
      payment.quantity = payment.value;
    } else items.splice(items.indexOf(payment), 1);
    // Same stackable object on both sides: the emptied slot is refilled (Inv(I) = Inv(G)).
    if (stack && !items.includes(stack)) {
      stack.value = 0;
      items.push(stack);
    }
    if (stack) {
      stack.value += offer.giveQuantity;
      stack.quantity = stack.value;
    } else {
      const value = [1, 2, 3, 4].includes(give.type)
        ? give.data[0] * 10
        : give.type === 8
          ? give.data[1] * 10
          : stackable(give)
            ? offer.giveQuantity
            : 0;
      items.push({
        slot,
        objectId: give.id,
        quantity: stackable(give) ? value : 1,
        value,
        durability: [1, 2, 3, 4, 8].includes(give.type) ? value : null,
        equipped: false,
      });
    }
    session.inventory.items = items;
    return {ok: true, event: 'trade', message: `Exchanged for ${give.name}.`, notices};
  }

  // Server/modProcess.bas ProcessSellItem (opcode 97). NPC flag bit 2 buys
  // anything with a SellPrice; durable gear is prorated by remaining durability
  // (VB CLng rounding), currency/ammo sells one or the whole stack. The sold
  // slot is cleared before GiveObj, so a full bag can still receive gold.
  sell(session, map, slot, mode = 'one') {
    const state = session?.state;
    if (!state || state.mapId !== map?.id || !(state.hp > 0))
      return {ok: false, event: 'blocked', message: 'You must be alive on this NPC’s map to sell.'};
    const npc = this.npcs.get(map?.npc);
    if (!npc || !(npc.flags & 4))
      return {ok: false, event: 'blocked', message: 'You cannot sell items here!'};
    if (!['one', 'all'].includes(mode) || !Number.isInteger(slot) || slot < 1 || slot > 20)
      return {ok: false, event: 'blocked', message: 'Invalid sale.'};
    const items = structuredClone(session.inventory?.items ?? []);
    const item = items.find(i => i.slot === slot),
      object = item && this.objects.get(item.objectId);
    if (!item || !object) return {ok: false, event: 'blocked', message: 'No such object.'};
    if (item.equipped)
      return {ok: false, event: 'blocked', message: 'You must unequip an item before you can sell it.'};
    if (!(object.sellPrice > 0))
      return {
        ok: false,
        event: 'blocked',
        message: `${npc.name} has no interest in buying your ${object.name}.`,
      };
    const remove = () => items.splice(items.indexOf(item), 1);
    let gold;
    if (stackable(object)) {
      if (mode === 'all' || item.value <= 1) {
        gold = object.sellPrice * Math.max(1, item.value);
        remove();
      } else {
        gold = object.sellPrice;
        item.value -= 1;
        item.quantity = item.value;
      }
    } else {
      if (mode === 'all')
        return {ok: false, event: 'blocked', message: 'Only stacks can be sold all at once.'};
      const max =
        ([1, 2, 3, 4].includes(object.type) ? object.data[0] : object.type === 8 ? object.data[1] : 0) * 10;
      if ([1, 2, 3, 4, 8].includes(object.type)) {
        if (!(max > 0))
          return {
            ok: false,
            event: 'blocked',
            message: `${npc.name} has no interest in buying your ${object.name}.`,
          };
        gold = vbRound((item.value / max) * object.sellPrice);
      } else gold = object.sellPrice;
      remove();
    }
    if (gold > 0) {
      const money = items.find(i => i.objectId === this.money && !i.equipped);
      if (money) {
        if (money.value + gold > MAX_VALUE)
          return {ok: false, event: 'blocked', message: 'You cannot carry that much gold.'};
        money.value += gold;
        money.quantity = money.value;
      } else {
        const free = Array.from({length: 20}, (_, i) => i + 1).find(n => !items.some(i => i.slot === n));
        if (!free) return {ok: false, event: 'blocked', message: 'Your inventory is full!'};
        items.push({
          slot: free,
          objectId: this.money,
          quantity: gold,
          value: gold,
          durability: null,
          equipped: false,
        });
      }
    }
    session.inventory.items = items;
    return {ok: true, event: 'sell', message: `You sold ${object.name} for ${gold} gold.`};
  }

  // The shop as players see it. Every view of every player in a town asked for it, so it is made
  // once per shop (frozen: shared by all views) and made again only when the NPC or one of the
  // objects it trades is replaced (an inspector edit replaces the record).
  describe(map) {
    const npc = this.npcs.get(map?.npc);
    if (!npc) return null;
    const cached = (this.described ??= new Map()).get(npc.id);
    if (cached && cached.npc === npc && cached.objects.every(([id, o]) => this.objects.get(id) === o))
      return cached.view;
    const view = deepFreeze(this.build(npc));
    const ids = new Set(npc.offers.flatMap(o => [o.giveObjectId, o.takeObjectId]));
    this.described.set(npc.id, {npc, objects: [...ids].map(id => [id, this.objects.get(id)]), view});
    return view;
  }
  build(npc) {
    const {offers, ...dialogue} = npc;
    return structuredClone({
      npc: dialogue,
      offers: offers.map(offer => {
        const give = this.objects.get(offer.giveObjectId),
          take = this.objects.get(offer.takeObjectId);
        let unsupportedReason = null;
        if (!give || !take) unsupportedReason = 'Original offer references an unknown object.';
        else if (
          !Number.isInteger(offer.giveValue) ||
          offer.giveValue < 0 ||
          offer.giveValue > MAX_VALUE ||
          !Number.isInteger(offer.takeValue) ||
          offer.takeValue < 0 ||
          offer.takeValue > MAX_VALUE ||
          (stackable(give) && offer.giveValue === 0) ||
          (stackable(take) && offer.takeValue === 0)
        ) {
          unsupportedReason = 'Unsupported zero or invalid currency/ammo quantity; no guessed price.';
        }
        return {
          ...offer,
          giveName: give?.name ?? 'Unknown object',
          takeName: take?.name ?? 'Unknown object',
          giveQuantity: give ? (stackable(give) ? offer.giveValue : 1) : null,
          takeQuantity: take ? (stackable(take) ? offer.takeValue : 1) : null,
          supported: !unsupportedReason,
          unsupportedReason,
        };
      }),
    });
  }
}
