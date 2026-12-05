// The game's engines: characters, chat, spells, skills, keys, regeneration, combat, accounts,
// guilds, quests and routes, the save stores, projectiles.
import path from 'node:path';
import {Appearance} from '../game/players/appearance.mjs';
import {CharacterIdentity} from '../game/players/identity.mjs';
import {GuildService} from '../game/guilds/guilds.mjs';
import {MapChat, ChatSystem, GuildChatSystem} from '../game/chat/public.mjs';
import {PrivateTells} from '../game/chat/tells.mjs';
import {QuestRoutes} from '../game/quests/quests.mjs';
import {ROOT} from './common.mjs';
import {overlay} from '../game/editor/content.mjs';
import {readFile} from 'node:fs/promises';

// Called once by createServer (server.mjs), after the data is loaded.
export async function setupEngines(ctx) {
  const {
    SessionStore,
    SharedAccounts,
    affixes,
    bankEngine,
    catalog,
    contentEdits,
    extendedCatalog,
    groundItems,
    hookPolicy,
    hooks,
    inventoryEngine,
    maps,
    npcCatalog,
    presentHooks,
    rng,
    saveFile,
    world,
  } = ctx;
  const characterConfig = JSON.parse(
    await readFile(path.join(ROOT, 'data/game/character-config.json'), 'utf8'),
  );
  const monsterCatalog = JSON.parse(await readFile(path.join(ROOT, 'data/game/monsters.json'), 'utf8'));
  overlay(monsterCatalog.monsters, contentEdits.monsters);
  const {SourceCharacters} = await import('../game/players/characters.mjs');
  const charactersEngine = new SourceCharacters(characterConfig, catalog, affixes);
  const appearance = new Appearance();
  const identity = new CharacterIdentity({npcs: npcCatalog.npcs});
  const privateTells = new PrivateTells();
  const mapChat = new MapChat();
  // Original MAPSAY/BROADCAST scripts run in the live world.
  const chatSystem = new ChatSystem({
    hooks: {run: (session, name, args) => combatEngine.runHook(session, name, args)},
    now: Date.now,
  });
  // GuildChatSystem instantiated after combatEngine
  const {Spells} = await import('../game/players/spells.mjs');
  const spells = new Spells(
    structuredClone(extendedCatalog),
    JSON.parse(await readFile(path.join(ROOT, 'data/game/spell-policy.json'), 'utf8')),
  );
  spells.present = presentHooks; // includes scripts staff add in the inspector
  const {Skills, validSkills, validMagic} = await import('../game/players/skills.mjs');
  const skillsEngine = new Skills({world, objects: inventoryEngine.objects, rng});
  const {Keys} = await import('../game/items/keys.mjs');
  const keys = new Keys(catalog, hookPolicy);
  const {Regeneration} = await import('../game/players/regeneration.mjs');
  const regeneration = new Regeneration(characterConfig, hookPolicy);
  const {SourceCombat} = await import('../game/combat/combat.mjs');
  const combatEngine = new SourceCombat(monsterCatalog, maps, {
    rng,
    bank: bankEngine,
    characters: charactersEngine,
    ground: groundItems,
    hooks,
    catalog,
    magicName: n => spells.definitions.find(d => d.Number === n)?.Name ?? '',
  });
  const sharedAccounts = new SharedAccounts({now: Date.now});
  combatEngine.shared.accounts = sharedAccounts;
  world.doors = combatEngine.shared.doors;
  const guildChat = new GuildChatSystem({now: Date.now});
  // Guild halls (exported from the original Halls table by tools/export_halls.py).
  const halls = overlay(
    JSON.parse(await readFile(path.join(ROOT, 'data/game/halls.json'), 'utf8')),
    contentEdits.halls,
  );
  // Quests (game/quests/quests.mjs): data/game/quests.json with the inspector's edits.
  const quests = overlay(
    JSON.parse(await readFile(path.join(ROOT, 'data/game/quests.json'), 'utf8')),
    contentEdits.quests,
  );
  const questRoutes = new QuestRoutes(maps, {
    monsters: id => monsterCatalog.monsters.find(m => m.id === id),
    npcs: () => npcCatalog.npcs,
    objects: id => inventoryEngine.objects.get(id),
  });
  combatEngine.quests = quests;
  /* questsVersion : kept in createServer (used outside this module) */
  const guildService = new GuildService(combatEngine.shared.guilds, {
    npcNames: npcCatalog.npcs.map(n => n.name),
    halls,
    maps,
  });
  const store = new SessionStore(saveFile);
  const worldStore = new (await import('../game/world/store.mjs')).WorldStore(
    saveFile ? saveFile.replace(/\.json$/, '-world.json') : null,
  );
  // Load shared world state
  const worldData = worldStore.load();
  // A world save from before the world merge positions ground items, doors and map
  // vacancy in original coordinates: those reset (items and monsters respawn).
  if (Object.keys(worldData).length && !worldData.worldMerge) {
    for (const key of ['ground', 'doors', 'world', 'monsters']) delete worldData[key];
  }
  return {
    SourceCombat,
    appearance,
    characterConfig,
    charactersEngine,
    chatSystem,
    combatEngine,
    guildChat,
    guildService,
    halls,
    identity,
    keys,
    mapChat,
    monsterCatalog,
    privateTells,
    questRoutes,
    quests,
    regeneration,
    sharedAccounts,
    skillsEngine,
    spells,
    store,
    validMagic,
    validSkills,
    worldData,
    worldStore,
  };
}
