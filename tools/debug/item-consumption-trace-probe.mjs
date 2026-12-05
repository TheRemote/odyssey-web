import {ScriptRuntime, createGameRegistry} from '../../game/scripting/runtime.mjs';
import {Affixes} from '../../game/items/affixes.mjs';
import {readFileSync} from 'node:fs';

const corpus = JSON.parse(readFileSync('data/game/scripts.json'));
const catalog = JSON.parse(readFileSync('data/game/catalog.json'));
const monsterCatalog = JSON.parse(readFileSync('data/game/monsters.json'));
const affixes = new Affixes(JSON.parse(readFileSync('data/game/extended-catalog.json')));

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

// Override TakeObj with debug version
const originalTakeObj = registry.get('TAKEOBJ');
registry.set('TAKEOBJ', function (p, id, amount, c) {
  console.log('TakeObj called with:', p, id, amount);
  console.log('objects.has(99):', registry.get('TAKEOBJ').toString().includes('objects'));
  const objects = new Map(catalog.objects.map(o => [o.id, o]));
  console.log('object 99 exists:', objects.has(99));
  console.log('object 48 exists:', objects.has(48));
  return originalTakeObj(p, id, amount, c);
});

const c = {
  playerId: 1,
  mapId: 119,
  parameters: [1, 0, 0, 0, 0, 0],
  randomValues: [0.5, 0.3, 0.7],
  session: {
    state: {mapId: 119, x: 5, y: 5, direction: 1, hp: 20},
    inventory: {
      level: 1,
      items: [
        {slot: 1, objectId: 48, value: 0, quantity: 5, durability: null, equipped: false},
        {slot: 2, objectId: 48, value: 0, quantity: 3, durability: null, equipped: false},
      ],
    },
    combat: {
      mapId: 119,
      monsters: [
        {
          index: 2,
          instanceId: '119:1',
          monsterId: 2,
          x: 4,
          y: 6,
          direction: 3,
          hp: 1,
          target: false,
          moveTimer: 0,
          attackTimer: 0,
        },
      ],
    },
  },
};

try {
  const r = new ScriptRuntime(
    {
      ...corpus,
      rows: [
        {
          name: 'test-only',
          source: `Function Main(p As Long) As Long\nTakeObj(p,48,1)\nMain = TakeObj(p,99,1)\nEnd Function`,
        },
      ],
    },
    registry,
  ).execute('test-only', c);
  console.log('Result:', r.value);
  console.log('No error thrown!');
} catch (e) {
  console.log('Error thrown:', e.message);
}
