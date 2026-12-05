import {ScriptRuntime, createGameRegistry} from '../../game/scripting/runtime.mjs';
import {readFileSync} from 'node:fs';

const corpus = JSON.parse(readFileSync('data/game/scripts.json'));
const catalog = JSON.parse(readFileSync('data/game/catalog.json'));
const world = JSON.parse(readFileSync('data/game/character-config.json')).world;
const registry = createGameRegistry(catalog, {world});

console.log('Registry has GETOBJECTNAME:', registry.has('GETOBJECTNAME'));
console.log('Registry has GETOBJECTTYPE:', registry.has('GETOBJECTTYPE'));
console.log('Registry has GETPLAYERAGILITY:', registry.has('GETPLAYERAGILITY'));
console.log('Registry has GETPLAYERSTRENGTH:', registry.has('GETPLAYERSTRENGTH'));

const c = {
  playerId: 1,
  mapId: 678,
  parameters: [1, 0, 0, 0, 0, 0],
  session: {
    state: {mapId: 678, x: 4, y: 5, direction: 2},
    inventory: {
      level: 1,
      items: [{slot: 1, objectId: 48, value: 0, quantity: 1, durability: null, equipped: false}],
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
          source: `Function Main(p As Long) As Long\nMain = GetObjectName(48)\nEnd Function`,
        },
      ],
    },
    registry,
  ).execute('test-only', c);
  console.log('GetObjectName(48):', r.value);
} catch (e) {
  console.log('Error:', e.message);
}

try {
  const r = new ScriptRuntime(
    {
      ...corpus,
      rows: [
        {
          name: 'test-only',
          source: `Function Main(p As Long) As Long\nMain = GetObjectType(48)\nEnd Function`,
        },
      ],
    },
    registry,
  ).execute('test-only', c);
  console.log('GetObjectType(48):', r.value);
} catch (e) {
  console.log('Error:', e.message);
}

try {
  const r = new ScriptRuntime(
    {
      ...corpus,
      rows: [
        {
          name: 'test-only',
          source: `Function Main(p As Long) As Long\nMain = GetPlayerAgility(p)\nEnd Function`,
        },
      ],
    },
    registry,
  ).execute('test-only', c);
  console.log('GetPlayerAgility:', r.value);
} catch (e) {
  console.log('Error:', e.message);
}

try {
  const r = new ScriptRuntime(
    {
      ...corpus,
      rows: [
        {
          name: 'test-only',
          source: `Function Main(p As Long) As Long\nMain = GetPlayerStrength(p)\nEnd Function`,
        },
      ],
    },
    registry,
  ).execute('test-only', c);
  console.log('GetPlayerStrength:', r.value);
} catch (e) {
  console.log('Error:', e.message);
}
