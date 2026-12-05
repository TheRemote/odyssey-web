// Object table, affix roller and reset time shared by the map-ground engines.
// Ground items themselves live in the shared map ground (game/items/ground.mjs,
// modServer.bas NewMapObject/ResetMap, modProcess.bas opcode 8/9).
export class GroundItems {
  constructor(
    catalog,
    {now = Date.now, rng = Math.random, resetTime = 300000, hooks = null, affixes = null} = {},
  ) {
    this.objects = new Map(catalog.objects.map(o => [o.id, o]));
    if (!Number.isInteger(resetTime) || resetTime < 30000 || resetTime > 2147483647)
      throw new Error('Invalid source object reset time.');
    this.now = now;
    this.rng = rng;
    this.resetTime = resetTime;
    this.hooks = hooks;
    this.affixes = affixes;
  }
}
