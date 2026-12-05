// Original equipment positions (Server/modServer.bas EquipObject): 1 weapon or
// projectile weapon, 2 shield, 3 armour, 4 helmet, 5 ring. An equipped item LEAVES
// the 20-slot bag and is stored at slot 20 + position. Ammunition (position 6) is
// a reference to a bag slot in the original, so equipped ammo stays in the bag.
export const EQUIP_POSITION = Object.freeze({1: 1, 10: 1, 2: 2, 3: 3, 4: 4, 8: 5});
export function slotAllowed(item, type) {
  if (item.equipped && EQUIP_POSITION[type])
    return (
      item.slot === 20 + EQUIP_POSITION[type] ||
      (Number.isInteger(item.slot) && item.slot >= 1 && item.slot <= 20)
    );
  return Number.isInteger(item.slot) && item.slot >= 1 && item.slot <= 20;
}
export const freeBagSlot = items =>
  Array.from({length: 20}, (_, i) => i + 1).find(n => !items.some(i => i.slot === n));
// Server/modScript.bas GiveObj (387-434), used by scripts and by the server's own
// grants (skills): money and ammunition stack onto the first unequipped stack of
// the same object, anything else takes the first free bag slot; a full bag or a
// zero money/ammo amount receives nothing. Returns whether the bag changed.
export function giveObject(items, id, object, amount) {
  if (!object || !Number.isInteger(object.type) || object.type < 0 || object.type > 255)
    throw new Error('Invalid GiveObj object context');
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('GiveObj requires a non-negative amount');
  const stack = [6, 11].includes(object.type);
  if (stack && amount === 0) return false;
  const existing = stack
    ? items.filter(i => i.objectId === id && !i.equipped).sort((a, b) => a.slot - b.slot)[0]
    : undefined;
  if (existing) {
    if (existing.value + amount > 2147483647) throw new Error('GiveObj stack LONG overflow');
    existing.value += amount;
    existing.quantity = existing.value;
    return true;
  }
  const slot = freeBagSlot(items);
  if (!slot) return false;
  let value = 0,
    durability = null;
  if ([1, 2, 3, 4, 8].includes(object.type)) {
    const data = object.data?.[object.type === 8 ? 1 : 0];
    if (!Number.isInteger(data) || data < 0 || data > 255)
      throw new Error('Invalid GiveObj object data context');
    value = data * 10;
    durability = value;
  } else if (stack) value = amount;
  items.push({
    slot,
    objectId: id,
    value,
    quantity: stack ? value : 1,
    durability,
    equipped: false,
    prefix: 0,
    suffix: 0,
  });
  return true;
}
// Older saves kept equipped gear in its bag slot; move it to the equipment area.
export function normalizeEquipment(inventory, objects) {
  let changed = false;
  for (const item of inventory?.items ?? []) {
    const pos = item.equipped ? EQUIP_POSITION[objects.get(item.objectId)?.type] : 0;
    if (pos && item.slot <= 20) {
      if (inventory.items.some(o => o !== item && o.slot === 20 + pos)) item.equipped = false;
      else item.slot = 20 + pos;
      changed = true;
    }
  }
  return changed;
}

/** Minimal inventory state, not a combat/item-script implementation.
 * Original: modProcess.bas:816-846 initializes empty arrays and GiveStartingEQ;
 * modServer.bas:2254-2279 assigns configured starters (all zero in this world).
 * Slot identity remains stable here: equipped booleans approximate the original
 * separate 20-slot bag and 6-slot equipped arrays. Do not claim storage parity.
 */
export class Inventory {
  constructor(catalog, policy = {useScriptObjectIds: []}, hooks = null, affixes = null) {
    this.catalog = structuredClone(catalog);
    this.objects = new Map(this.catalog.objects.map(object => [object.id, object]));
    this.useHooks = new Set(policy.useScriptObjectIds);
    this.hooks = hooks;
    this.affixes = affixes;
  }

  action(inventory, request, character, state, {skipHook = false} = {}) {
    if (!request || !['equip', 'unequip', 'use'].includes(request.action)) {
      return {ok: false, message: 'Unknown inventory action.'};
    }
    if (!Number.isInteger(request.slot) || request.slot < 1 || request.slot > 25) {
      return {ok: false, message: 'Inventory slot must be an integer from 1 to 25.'};
    }
    const item = inventory.items.find(item => item.slot === request.slot);
    if (!item) return {ok: false, message: 'No item in that slot.'};
    const object = this.objects.get(item.objectId);
    if (this.affixes && !this.affixes.valid(item, object))
      return {ok: false, message: 'Unsupported or malformed item modifiers.'};
    if (!object || ![1, 2, 3, 4, 8, 10, 11].includes(object.type)) {
      return {ok: false, message: `${object?.name ?? 'That item'} cannot be equipped.`};
    }
    if (request.action === 'equip' || request.action === 'use') {
      if (item.equipped) return {ok: false, message: `${object.name} is already equipped.`};
      if (object.levelRequired > inventory.level) {
        return {ok: false, message: `${object.name} requires level ${object.levelRequired}.`};
      }
      // modProcess.bas:1237-1239: a SET bit excludes that selected class.
      if (
        object.classRestrictionMask !== 0 &&
        (!Number.isInteger(character?.classId) ||
          character.classId < 1 ||
          character.classId > 4 ||
          object.classRestrictionMask & (1 << (character.classId - 1)))
      ) {
        return {ok: false, message: `${object.name}: this class cannot use the equipment.`};
      }
      // Conservative atomic rejection: authorize class/level before a known
      // mutative USEOBJ translation. Native may run its hook before rejection.
      const hook = skipHook
        ? {ok: true, message: ''}
        : this.hooks
          ? this.hooks.run(`USEOBJ${object.id}`, {mapId: state?.mapId, inventory})
          : {
              ok: !this.useHooks.has(object.id),
              message: this.useHooks.has(object.id) ? 'Unported USEOBJ hook: equipment unchanged.' : '',
            };
      if (!hook.ok) return hook;
      // modProcess.bas Case 11 (Ammo): only with an equipped projectile weapon (type 10)
      // whose Data(1..3) lists this ammunition.
      if (object.type === 11) {
        const launcher = inventory.items
          .map(i => (this.objects.get(i.objectId) && i.equipped ? this.objects.get(i.objectId) : null))
          .find(o => o && [1, 10].includes(o.type));
        if (!launcher || launcher.type !== 10)
          return {ok: false, message: 'This ammo must be used with a projectile weapon!'};
        if (![launcher.data[1], launcher.data[2], launcher.data[3]].includes(object.id))
          return {ok: false, message: 'This ammo is not used with this weapon!'};
      }
      const typeOf = i => this.objects.get(i.objectId)?.type;
      if (object.type === 11) {
        // Ammo stays in its bag slot; only one ammunition stack is loaded.
        for (const other of inventory.items)
          if (other !== item && typeOf(other) === 11) other.equipped = false;
        item.equipped = true;
        return {ok: true, message: hook.message || 'Equipped.'};
      }
      // EquipObject: the item leaves the bag for its equipment position; whatever
      // was there goes back to the first free bag slot (which may be the one just
      // vacated). Weapons of either kind also unload the ammunition.
      const position = EQUIP_POSITION[object.type];
      const previous = inventory.items.find(
        i => i !== item && i.equipped && (i.slot === 20 + position || EQUIP_POSITION[typeOf(i)] === position),
      );
      item.slot = 20 + position;
      item.equipped = true;
      if (previous) {
        previous.equipped = false;
        previous.slot = freeBagSlot(inventory.items);
      }
      if (position === 1)
        for (const other of inventory.items) if (typeOf(other) === 11) other.equipped = false;
      return {ok: true, message: hook.message || 'Equipped.'};
    }
    if (!item.equipped) return {ok: false, message: `${object.name} is not equipped.`};
    // UnEquipObject: back to the first free bag slot, or refuse when the bag is full.
    if (item.slot > 20) {
      const free = freeBagSlot(inventory.items);
      if (!free) return {ok: false, message: 'Your inventory is full!'};
      item.slot = free;
    }
    item.equipped = false;
    if (object.type === 10)
      for (const other of inventory.items)
        if (this.objects.get(other.objectId)?.type === 11) other.equipped = false;
    return {ok: true, message: 'Unequipped.'};
  }

  createState() {
    return {items: structuredClone(this.catalog.startingItems ?? []), capacity: 20, level: 1};
  }
}
