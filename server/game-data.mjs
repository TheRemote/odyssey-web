// Loading the game: content edits, catalogs, policies, item and NPC engines, and the world maps
// (the exported data with the inspector's edits laid over it).
import path from 'node:path';
import {ContentStore, overlay} from '../game/editor/content.mjs';
import {MapTable} from '../game/world/map-table.mjs';
import {PerfTrace} from '../game/live/perf.mjs';
import {ROOT} from './common.mjs';
import {expandMap} from '../game/world/map.mjs';
import {readFile} from 'node:fs/promises';

// Called once by createServer (server.mjs), first.
export async function setupGameData(ctx) {
  const {Bank, GroundItems, Inventory, Shops, rng, saveFile} = ctx;
  const perf = new PerfTrace();
  perf.start();
  console.log(`[start] ${new Date().toISOString()} server starting`);
  const contentStore = new ContentStore(saveFile ? saveFile.replace(/\.json$/, '-content.json') : null);
  {
    const save = contentStore.save.bind(contentStore);
    contentStore.save = (...a) => perf.timed('save world content (maps, scripts...)', () => save(...a));
  }
  const contentEdits = contentStore.load();
  const catalog = JSON.parse(await readFile(path.join(ROOT, 'data/game/catalog.json'), 'utf8'));
  overlay(catalog.objects, contentEdits.objects);
  const extendedCatalog = JSON.parse(
    await readFile(path.join(ROOT, 'data/game/extended-catalog.json'), 'utf8'),
  );
  for (const [kind, table] of [
    ['magic', 'Magic'],
    ['prefix', 'Prefix'],
    ['suffix', 'Suffix'],
  ])
    overlay(extendedCatalog.tables[table], contentEdits[kind], 'Number');

  const consumablePolicy = JSON.parse(
    await readFile(path.join(ROOT, 'data/game/consumable-policy.json'), 'utf8'),
  );
  const hookPolicy = JSON.parse(await readFile(path.join(ROOT, 'data/game/hook-policy.json'), 'utf8'));
  // Original script hooks present in the private corpus (GETOBJ/DROPOBJ/USEOBJ/…).
  const presentHooks = new Set(hookPolicy.present.map(n => n.toUpperCase()));
  // Hook adapter for the item engines (inventory, shops, ground): each hook runs
  // as the acting player through runLiveHook, with the original Parameter() list.
  const hooks = {
    present: presentHooks,
    run(name, context = {}) {
      name = String(name).toUpperCase();
      if (!presentHooks.has(name) || !context.session) return {ok: true, message: ''};
      const r = ctx.runLiveHook(
        context.session,
        name,
        context.params ?? (name.startsWith('GETOBJ') ? [context.value ?? 0] : []),
      );
      if (r.error)
        return {
          ok: false,
          message: 'That object’s script stopped with an error; staff can see it in the server log.',
        };
      return {ok: r.value === 0, message: r.notices.map(n => n.text).join('\n'), notices: r.notices};
    },
  };
  const {Affixes} = await import('../game/items/affixes.mjs');
  const affixes = new Affixes(structuredClone(extendedCatalog));
  const inventoryEngine = new Inventory(catalog, consumablePolicy, hooks, affixes);
  const groundItems = new GroundItems(catalog, {rng, hooks, affixes, resetTime: hookPolicy.objectResetTime});
  const npcCatalog = JSON.parse(await readFile(path.join(ROOT, 'data/game/npcs.json'), 'utf8'));
  // A deleted NPC ({deleted:true, name}) is left out of the catalog (the inspector's Delete).
  overlay(
    npcCatalog.npcs,
    Object.fromEntries(Object.entries(contentEdits.npcs).filter(([, r]) => !r?.deleted)),
  );
  {
    const gone = new Set(
      Object.entries(contentEdits.npcs)
        .filter(([, r]) => r?.deleted)
        .map(([id]) => Number(id)),
    );
    if (gone.size) npcCatalog.npcs.splice(0, Infinity, ...npcCatalog.npcs.filter(n => !gone.has(n.id)));
  }
  const shops = new Shops(npcCatalog, catalog, {hooks});
  const bankEngine = new Bank(npcCatalog, catalog, affixes, hooks);
  const {Repairs} = await import('../game/npcs/repairs.mjs');
  const repairs = new Repairs(npcCatalog, catalog, {bank: bankEngine});
  const index = JSON.parse(await readFile(path.join(ROOT, 'data/game/maps/index.json'), 'utf8'));
  // World maps (docs/world-merge.md): the original maps stitched by tools/stitch_world.mjs.
  // legacy.json maps each original map number to its world map and block offset; the
  // numbers merged into a bigger map are no longer maps of their own.
  const legacy = JSON.parse(await readFile(path.join(ROOT, 'data/game/legacy.json'), 'utf8')).maps;
  const retired = new Map(
    Object.entries(legacy)
      .filter(([old, at]) => Number(old) !== at.map)
      .map(([old, at]) => [Number(old), at]),
  );
  // Every map number 1–3000 exists; unsaved numbers are blank maps (game/world/map-table.mjs).
  const maps = new MapTable(
    await Promise.all(
      index.map(async entry => [
        entry.id,
        expandMap(
          JSON.parse(
            await readFile(
              path.join(ROOT, `data/game/maps/map_${String(entry.id).padStart(4, '0')}.json`),
              'utf8',
            ),
          ),
        ),
      ]),
    ),
    {retired},
  );
  if (maps.size !== index.length) throw new Error('Duplicate map IDs.');
  for (const [id, edited] of Object.entries(contentEdits.maps)) {
    // Inspector edits are stored compactly; edits from before the world merge (12x12
    // original-format maps) no longer apply and are ignored.
    const n = Number(id);
    // A deleted map ({deleted:true, name}): its number is blank, as if never saved.
    if (edited?.deleted === true) {
      maps.delete(n);
      const at = index.findIndex(e => e.id === n);
      if (at >= 0) index.splice(at, 1);
      continue;
    }
    if (!Array.isArray(edited?.chunks)) {
      console.error(`Map ${id} edit predates the world merge; ignored.`);
      continue;
    }
    maps.set(n, expandMap(edited));
    const entry = {
      id: n,
      name: edited.name,
      width: edited.width,
      height: edited.height,
      sources: edited.chunks.map(c => c.source ?? 0),
      sha256: edited.sha256 ?? null,
    };
    const at = index.findIndex(e => e.id === n);
    if (at >= 0) index[at] = entry;
    else {
      index.push(entry);
      index.sort((a, b) => a.id - b.id);
    }
  }
  return {
    affixes,
    bankEngine,
    catalog,
    contentEdits,
    contentStore,
    extendedCatalog,
    groundItems,
    hookPolicy,
    hooks,
    index,
    inventoryEngine,
    legacy,
    maps,
    npcCatalog,
    perf,
    presentHooks,
    repairs,
    shops,
  };
}
