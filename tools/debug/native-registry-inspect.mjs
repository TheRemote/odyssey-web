import {ScriptRuntime, createGameRegistry} from '../../game/scripting/runtime.mjs';
import {readFileSync} from 'node:fs';

const corpus = JSON.parse(readFileSync('data/game/scripts.json'));
const catalog = JSON.parse(readFileSync('data/game/catalog.json'));
const world = JSON.parse(readFileSync('data/game/character-config.json')).world;
const registry = createGameRegistry(catalog, {world});

console.log('GETOBJECTNAME fn:', registry.get('GETOBJECTNAME').toString());
console.log('GETOBJECTTYPE fn:', registry.get('GETOBJECTTYPE').toString());
console.log('GETPLAYERAGILITY fn:', registry.get('GETPLAYERAGILITY').toString());
console.log('GETPLAYERSTRENGTH fn:', registry.get('GETPLAYERSTRENGTH').toString());
