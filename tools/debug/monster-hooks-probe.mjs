// Diagnostic execution only. Synthetic fresh contexts, NOT gameplay coverage.
// Do not print source bodies, messages, account data, sessions or bytecode.
import fs from 'node:fs';
import {MonsterScripts} from '../../game/monsters/scripts.mjs';
import {MonsterSimulation} from '../../game/monsters/simulation.mjs';
import {MonsterServices} from '../../game/monsters/services.mjs';
import {SourceCharacters} from '../../game/players/characters.mjs';
import {Affixes} from '../../game/items/affixes.mjs';
import {GroundItems} from '../../game/items/ground-rules.mjs';
import {scriptRuntime} from '../../game/scripting/library.mjs';
const root = new URL('../../', import.meta.url),
  read = p => JSON.parse(fs.readFileSync(new URL(p, root)));
const catalog = read('data/game/catalog.json'),
  monsters = read('data/game/monsters.json'),
  config = read('data/game/character-config.json'),
  affixes = new Affixes(read('data/game/extended-catalog.json'));
const maps = new Map(
  read('data/game/maps/index.json').map(r => [
    r.id,
    read(`data/game/maps/map_${String(r.id).padStart(4, '0')}.json`),
  ]),
);
const rng = () => 0.99,
  characters = new SourceCharacters(config, catalog, affixes),
  ground = new GroundItems(catalog, {rng, affixes, now: () => 1000}),
  simulation = new MonsterSimulation(monsters, {rng, characters, ground}),
  services = new MonsterServices({simulation, characters, ground, maps}),
  scripts = new MonsterScripts(scriptRuntime.registry, {rng, simulation, maps, services});
const roots = [...scripts.runtime.rows.keys()]
    .filter(n => /^(ATTACKMONSTER|MONSTERSEE|MONSTERKILL|MONSTERDIE|MVMSEE|MVMATTACK|MVMDIE)[0-9]*$/.test(n))
    .sort(),
  results = [];
for (const name of roots) {
  const session = {
    character: {classId: 1, experience: 0},
    gender: 0,
    sprite: 1,
    name: 'fixture',
    user: 'fixture',
    access: 0,
    status: 0,
    guild: 0,
    inventory: {capacity: 20, level: 1, items: []},
    state: {mapId: 30, x: 4, y: 4, direction: 3},
  };
  characters.apply(session, {initialize: true});
  const state = simulation.create(maps.get(30)),
    type = Number(name.match(/[0-9]+$/)?.[0]) || 1;
  if (simulation.definitions.has(type)) simulation.spawn(maps.get(30), state, 20, type, 5, 4);
  simulation.join(maps.get(30), state, 1, 1000);
  const c = {
    playerId: 1,
    mapId: 30,
    session,
    players: {1: session},
    guilds: {},
    monsterMaps: {30: state},
    parameters: name.startsWith('MONSTERKILL') ? [type, 20, 1, 0, 0, 0] : [1, 30, 20, 0, 0, 0],
    now: 1000,
    runtimeTimers: Array(20).fill(null),
  };
  try {
    const r = scripts.execute(name, c);
    results.push({
      name,
      status: 'one-context-execution',
      value: r.value,
      sources: r.provenance,
      scheduledTimers: c.runtimeTimers.filter(Boolean).map(t => ({name: t.name, due: t.due})),
    });
  } catch (e) {
    results.push({name, status: 'explicit-failure', error: e.message});
  }
}
fs.mkdirSync(new URL('qa/maintenance/monster-system/', root), {recursive: true});
const out = new URL('qa/maintenance/monster-system/services-hook-probe.json', root);
fs.writeFileSync(out, JSON.stringify(results, null, 2), {mode: 0o600});
console.log(
  JSON.stringify(
    {
      scope: 'one synthetic level1 non-guild context per root; not complete source coverage',
      roots: roots.length,
      executed: results.filter(r => r.status === 'one-context-execution').length,
      failures: results.filter(r => r.status === 'explicit-failure').map(({name, error}) => ({name, error})),
    },
    null,
    2,
  ),
);
