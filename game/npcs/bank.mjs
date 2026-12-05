import {inBounds} from '../world/map.mjs';
import {slotAllowed} from '../items/inventory.mjs';
// Source: Server/modProcess.bas:2577-2640 (map NPC flags bit 0),
// modServer.bas:3072-3309 (balance and 30 stable item slots).
// UI bank slots 1..30 adapt original 0..29; bag slots remain 1..20.
// World.ObjMoney: modDatabase.bas:222; data/source/schema.sql Data column 10,
// data/source/tables/Data.csv column 10 = 6. Not inferred from object names or types.
// Sanitized policy regenerated/asserted by tests/bank.test.mjs from Data.csv
// and case-insensitive Scripts.csv hook keys. No script bodies are shipped.
export const BANK_POLICY = Object.freeze({
  moneyObjectId: 6,
  getObjectIds: Object.freeze([
    7, 39, 40, 41, 48, 90, 99, 138, 149, 166, 198, 235, 252, 253, 257, 258, 272, 281, 282, 288, 329, 330, 337,
    342, 357, 365, 366, 383, 389, 393, 405, 407, 408, 411, 413, 415, 416, 417, 418, 443, 445, 446, 447, 466,
    480, 491, 492, 493, 503, 505, 506, 508, 509, 560, 602,
  ]),
  dropObjectIds: Object.freeze([
    252, 253, 288, 342, 365, 383, 389, 390, 393, 400, 415, 416, 417, 421, 436, 449, 492, 493, 497, 504, 508,
    509,
  ]),
});
export const MONEY_OBJECT_ID = BANK_POLICY.moneyObjectId;
export const BANK_CAPACITY = 30;
export const MAX_VALUE = 2147483647;
/** Persisted state: {balance: Long>=0, capacity:30, items:[bag-shaped item]}.
 * All six item fields are required: slot, objectId, quantity, value, durability,
 * equipped. Bank equipped is always false; slots are stable UI IDs 1..30.
 * Affixes are unported (original BankPrefix/BankSuffix must remain implicit 0);
 * reject extra item fields instead of silently losing them during a transfer.
 * Missing session.bank (never banked) is read as empty WITHOUT changing the save on reads
 * or failures; a successful action alone initializes it, preserving other state.
 * describe returns detached {...state, moneyObjectId, npc:{id,name}} or null
 * off-bank. action returns {ok,message}; only bank and inventory.items mutate.
 * Money actions require amount; item actions require slot. Omitted item amount
 * transfers the whole item/stack. Explicit amounts only support types 6/11,
 * through original ProcessBankData cases 5/6. Other amounts fail explicitly.
 * GETOBJ/DROPOBJ hooks run through the server's adapter (fail closed without one).
 */
export class Bank {
  // hooks: the server's script adapter (run(name,{session,value})): DROPOBJ<id> before a deposit
  // and GETOBJ<id> before a withdrawal, as modServer.bas:3101/3158; nonzero cancels. Without it,
  // objects with those scripts are refused (the bare engine cannot run them).
  constructor(npcCatalog, objectCatalog, affixes = null, hooks = null) {
    this.hooks = hooks;
    this.npcs = new Map(structuredClone(npcCatalog.npcs).map(n => [n.id, n]));
    this.objects = new Map(structuredClone(objectCatalog.objects).map(o => [o.id, o]));
    this.affixes = affixes;
    this.money = MONEY_OBJECT_ID; // World.ObjMoney; the server keeps it in step with the world options
  }
  createState() {
    return {balance: 0, items: [], capacity: BANK_CAPACITY};
  }
  validate(bank) {
    return (
      !!bank &&
      typeof bank === 'object' &&
      Object.keys(bank).sort().join(',') === 'balance,capacity,items' &&
      Number.isInteger(bank.balance) &&
      bank.balance >= 0 &&
      bank.balance <= MAX_VALUE &&
      bank.capacity === BANK_CAPACITY &&
      this.validItems(bank.items, BANK_CAPACITY, true)
    );
  }
  validItems(items, capacity, bank = false) {
    // A carried inventory is 20 bag slots plus equipment at 21–25 (see inventory.mjs).
    const carried = !bank && capacity === 20;
    return (
      Array.isArray(items) &&
      items.length <= capacity + (carried ? 5 : 0) &&
      new Set(items.map(i => i?.slot)).size === items.length &&
      Array.from(items).every(i => {
        if (
          !i ||
          Object.keys(i)
            .filter(k => !(this.affixes && ['prefix', 'suffix'].includes(k)))
            .sort()
            .join(',') !== 'durability,equipped,objectId,quantity,slot,value'
        )
          return false;
        const object = this.objects.get(i.objectId);
        if (this.affixes && !this.affixes.valid(i, object)) return false;
        if (
          !object ||
          !Number.isInteger(i.slot) ||
          (carried ? !slotAllowed(i, object.type) : i.slot < 1 || i.slot > capacity) ||
          typeof i.equipped !== 'boolean' ||
          (bank && i.equipped) ||
          !Number.isInteger(i.value) ||
          i.value < 0 ||
          i.value > MAX_VALUE
        )
          return false;
        if ([6, 11].includes(object.type))
          return (
            (!i.equipped || (object.type === 11 && carried)) &&
            i.quantity === i.value &&
            i.value > 0 &&
            i.durability === null
          );
        // Projectile weapons have no durability in the original (GiveObj Value 0).
        if (object.type === 10)
          return i.quantity === 1 && (i.durability === null || i.durability === i.value);
        return (
          i.quantity === 1 &&
          ([1, 2, 3, 4, 8].includes(object.type)
            ? i.durability === i.value
            : i.durability === null && !i.equipped)
        );
      })
    );
  }
  // Rearranging the vault: swap two slots (1-30), or move into an empty one. At a bank only.
  move(session, map, from, to) {
    const npc = this.npcs.get(map?.npc),
      state = session?.state;
    if (!state || state.mapId !== map?.id || !(state.hp > 0) || !npc || !(npc.flags & 1))
      return {ok: false, message: 'You must be alive on a bank NPC’s map.'};
    const bank = session.bank;
    if (!bank || !this.validate(bank)) return {ok: false, message: 'Nothing is stored here.'};
    const a = bank.items.find(i => i.slot === from),
      b = bank.items.find(i => i.slot === to);
    if (!a) return {ok: false, message: ''};
    a.slot = to;
    if (b) b.slot = from;
    return {ok: true, event: 'bank', message: ''};
  }
  // actor: whose scripts run (the guild vault passes the player behind its stand-in session).
  action(session, map, request, {actor = session} = {}) {
    const fail = message => ({ok: false, message});
    const state = session?.state;
    const npc = this.npcs.get(map?.npc);
    if (
      !state ||
      state.mapId !== map?.id ||
      !Number.isFinite(state.hp) ||
      state.hp <= 0 ||
      !inBounds(map, state.x, state.y) ||
      !npc ||
      !(npc.flags & 1)
    )
      return fail('You must be alive on a bank NPC’s map.');
    if (
      !request ||
      !['depositMoney', 'withdrawMoney', 'depositItem', 'withdrawItem'].includes(request.action)
    )
      return fail('Unknown bank action.');
    const currentBank = session.bank === undefined ? this.createState() : session.bank;
    if (!this.validate(currentBank)) return fail('Invalid bank state.');
    if (
      session.inventory?.capacity !== 20 ||
      !Number.isInteger(session.inventory?.level) ||
      session.inventory.level < 1 ||
      !this.validItems(session.inventory?.items, 20)
    )
      return fail('Invalid inventory state.');
    let notices = [];
    if (request.action.endsWith('Item')) {
      // The object's script runs first (it may change the bag), then the transfer is worked out.
      {
        const dep = request.action === 'depositItem',
          live = (dep ? session.inventory.items : currentBank.items).find(i => i.slot === request.slot);
        const id = live?.objectId,
          hooked = live && (dep ? BANK_POLICY.dropObjectIds : BANK_POLICY.getObjectIds).includes(id);
        if (hooked) {
          if (!this.hooks) return fail('Unported original item script hook; transfer cancelled.');
          const r = this.hooks.run(`${dep ? 'DROPOBJ' : 'GETOBJ'}${id}`, {session: actor, value: live.value});
          notices = r.notices ?? [];
          if (!r.ok) return {ok: false, message: r.message || '', notices};
        }
      }
      const bank = structuredClone(session.bank === undefined ? this.createState() : session.bank),
        items = structuredClone(session.inventory.items);
      const deposit = request.action === 'depositItem',
        from = deposit ? items : bank.items,
        to = deposit ? bank.items : items;
      if (!Number.isInteger(request.slot) || request.slot < 1 || request.slot > (deposit ? 20 : 30))
        return fail('Invalid item slot; bank slots are 1 through 30.');
      const source = from.find(i => i.slot === request.slot);
      if (!source) return fail('No item in that slot.');
      if (source.equipped) return fail('Unequip that item before depositing it.');
      const stackable = [6, 11].includes(this.objects.get(source.objectId)?.type);
      if (!stackable && Object.hasOwn(request, 'amount'))
        return fail('Partial physical item banking is not supported by the source.');
      const amount = stackable ? (Object.hasOwn(request, 'amount') ? request.amount : source.value) : 1;
      if (
        !Number.isInteger(amount) ||
        amount <= 0 ||
        amount > MAX_VALUE ||
        (stackable && amount > source.value)
      )
        return fail('Invalid or insufficient item amount.');
      const stack = stackable && to.find(i => i.objectId === source.objectId && !i.equipped);
      const slot =
        stack?.slot ??
        Array.from({length: deposit ? 30 : 20}, (_, i) => i + 1).find(n => !to.some(i => i.slot === n));
      if (!slot) return fail('Destination is full.');
      if (stack && stack.value + amount > MAX_VALUE) return fail('Item stack exceeds the source Long limit.');
      if (stack) {
        stack.value += amount;
        stack.quantity = stack.value;
      } else to.push({...source, slot, ...(stackable ? {value: amount, quantity: amount} : {})});
      if (stackable && source.value > amount) {
        source.value -= amount;
        source.quantity = source.value;
      } else from.splice(from.indexOf(source), 1);
      session.bank = bank;
      session.inventory.items = items;
      return {ok: true, message: 'Bank item transferred.', ...(notices.length ? {notices} : {})};
    }
    const amount = request.amount;
    if (!Number.isInteger(amount) || amount <= 0 || amount > MAX_VALUE)
      return fail('Amount must be a positive integer within the source Long limit.');
    const bank = structuredClone(currentBank),
      items = structuredClone(session.inventory.items);
    const funds = items.find(i => i.objectId === this.money && !i.equipped);
    if (request.action === 'depositMoney' && (!funds || funds.value < amount))
      return fail('Not enough money.');
    if (request.action === 'withdrawMoney' && bank.balance < amount) return fail('Not enough bank balance.');
    if (
      (request.action === 'depositMoney' && bank.balance + amount > MAX_VALUE) ||
      (request.action === 'withdrawMoney' && funds && funds.value + amount > MAX_VALUE)
    )
      return fail('Transfer exceeds the source Long limit.');
    const freeSlot = Array.from({length: 20}, (_, i) => i + 1).find(n => !items.some(i => i.slot === n));
    if (request.action === 'withdrawMoney' && !funds && !freeSlot) return fail('Your inventory is full!');
    if (request.action === 'depositMoney') {
      const money = items.find(i => i.objectId === this.money);
      money.value -= amount;
      money.quantity = money.value;
      if (!money.value) items.splice(items.indexOf(money), 1);
      bank.balance += amount;
    } else {
      let money = items.find(i => i.objectId === this.money);
      if (!money) {
        money = {
          slot: freeSlot,
          objectId: this.money,
          quantity: 0,
          value: 0,
          durability: null,
          equipped: false,
        };
        items.push(money);
      }
      money.value += amount;
      money.quantity = money.value;
      bank.balance -= amount;
    }
    session.bank = bank;
    session.inventory.items = items;
    return {ok: true, message: 'Bank transfer completed.'};
  }
  describe(session, map) {
    const npc = this.npcs.get(map?.npc);
    if (!npc || !(npc.flags & 1)) return null;
    const bank = session?.bank ?? this.createState();
    return structuredClone({...bank, moneyObjectId: this.money, npc: {id: npc.id, name: npc.name}});
  }
}
