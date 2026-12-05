import {ScriptRuntime, createGameRegistry} from '../../game/scripting/runtime.mjs';
import {readFileSync} from 'node:fs';

const corpus = JSON.parse(readFileSync('data/game/scripts.json'));
const catalog = JSON.parse(readFileSync('data/game/catalog.json'));
const monsterCatalog = JSON.parse(readFileSync('data/game/monsters.json'));
const affixes = JSON.parse(readFileSync('data/game/extended-catalog.json'));

const map = {
  id: 119,
  name: 'Native conformance map',
  flags: 0,
  tiles: Array.from({length: 144}, (_, n) => ({
    x: n % 12,
    y: Math.floor(n / 12),
    att: 0,
    att2: 0,
    attData: [0, 0, 0, 0],
  })),
};
const registry = createGameRegistry(catalog, {maps: new Map([[119, map]]), affixes, monsterCatalog});

console.log('Registry has TAKEOBJ:', registry.has('TAKEOBJ'));
const takeobj = registry.get('TAKEOBJ');
console.log('TakeObj fn:', takeobj.toString());
