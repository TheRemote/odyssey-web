// A script's view of the player's bag (the original Inv array: slots 1-25, each a known object),
// checked before any native reads or changes it. objects: the object catalog (a Map by id).
export function contextBag(c, objects) {
  const items = c.session?.inventory?.items;
  if (
    !Array.isArray(items) ||
    items.length > 25 ||
    new Set(items.map(i => i?.slot)).size !== items.length ||
    items.some(
      i =>
        !Number.isInteger(i?.slot) ||
        i.slot < 1 ||
        i.slot > 25 ||
        typeof i.equipped !== 'boolean' ||
        !objects.has(i.objectId),
    )
  )
    throw new Error('Invalid inventory context');
  return items;
}
