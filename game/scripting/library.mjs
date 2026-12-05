import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {ScriptRuntime, createGameRegistry} from './runtime.mjs';
import {Affixes} from '../items/affixes.mjs';
import {SourceCharacters} from '../players/characters.mjs';
import {Bank} from '../npcs/bank.mjs';
import {GroundItems} from '../items/ground-rules.mjs';
import {expandMap} from '../world/map.mjs';
const corpus = JSON.parse(readFileSync(new URL('../../data/game/scripts.json', import.meta.url), 'utf8'));
for (const row of corpus.rows) {
  if (createHash('sha256').update(row.source).digest('hex') !== row.sourceSha256)
    throw new Error('Private script corpus provenance mismatch');
}
const catalog = JSON.parse(readFileSync(new URL('../../data/game/catalog.json', import.meta.url), 'utf8'));
const affixes = new Affixes(
  JSON.parse(readFileSync(new URL('../../data/game/extended-catalog.json', import.meta.url), 'utf8')),
);
const characterConfig = JSON.parse(
  readFileSync(new URL('../../data/game/character-config.json', import.meta.url), 'utf8'),
);
const world = characterConfig.world,
  characters = new SourceCharacters(characterConfig, catalog, affixes);
const monsterCatalog = JSON.parse(
  readFileSync(new URL('../../data/game/monsters.json', import.meta.url), 'utf8'),
);
// Trusted capability: only exported numeric map IDs, cached on first access.
// Neither this lookup nor FS APIs are exposed to original script values.
const mapIds = new Set(
  JSON.parse(readFileSync(new URL('../../data/game/maps/index.json', import.meta.url), 'utf8')).map(
    r => r.id,
  ),
);
const mapCache = new Map();
// Test harness: an original map number merged into a world map falls back to the
// original 12x12 map (data/source/game/maps), so unit tests can use original maps.
const originalIds = new Set(
  JSON.parse(readFileSync(new URL('../../data/source/game/maps/index.json', import.meta.url), 'utf8')).map(
    r => r.id,
  ),
);
const maps = {
  get(id) {
    if (!mapIds.has(id) && !originalIds.has(id)) return undefined;
    if (!mapCache.has(id)) {
      const map = mapIds.has(id)
        ? expandMap(
            JSON.parse(
              readFileSync(
                new URL(`../../data/game/maps/map_${String(id).padStart(4, '0')}.json`, import.meta.url),
                'utf8',
              ),
            ),
          )
        : JSON.parse(
            readFileSync(
              new URL(`../../data/source/game/maps/map_${String(id).padStart(4, '0')}.json`, import.meta.url),
              'utf8',
            ),
          );
      if (map.id !== id) throw new Error('Decoded map identity mismatch');
      mapCache.set(id, map);
    }
    return mapCache.get(id);
  },
};
const bank = new Bank(
  JSON.parse(readFileSync(new URL('../../data/game/npcs.json', import.meta.url), 'utf8')),
  catalog,
  affixes,
);
const ground = new GroundItems(catalog, {
  affixes,
  resetTime: JSON.parse(readFileSync(new URL('../../data/game/hook-policy.json', import.meta.url), 'utf8'))
    .objectResetTime,
});
export const scriptRuntime = new ScriptRuntime(
  corpus,
  createGameRegistry(catalog, {affixes, world, maps, characters, monsterCatalog, bank, ground}),
);
