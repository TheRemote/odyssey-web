// The world options (World.ini's settings, edited in the inspector): applied to the running game,
// saved, and a new character's start.
import path from 'node:path';
import {ROOT, HttpError} from './common.mjs';
import {readFile} from 'node:fs/promises';
import {validateWorldOptions, startLocations, startingObjects} from '../game/world/options.mjs';

// Called once by createServer (server.mjs).
export async function setupWorldOptions(ctx) {
  const self = {ctx};
  const {
    bankEngine,
    characterConfig,
    charactersEngine,
    combatEngine,
    contentEdits,
    contentStore,
    groundItems,
    guildService,
    inventoryEngine,
    regeneration,
    repairs,
    shops,
    skillsEngine,
    worldData,
  } = ctx;
  self.worldDefaults = JSON.parse(
    await readFile(path.join(ROOT, 'data/game/world-options.json'), 'utf8'),
  ).options;
  self.worldOptions = (() => {
    const merged = {...self.worldDefaults, ...contentEdits.world};
    if (!Object.hasOwn(contentEdits.world, 'MOTD') && typeof worldData.motd === 'string')
      merged.MOTD = worldData.motd;
    const r = validateWorldOptions(merged, {objects: inventoryEngine.objects});
    if (r.ok) return r.options;
    console.error('World option edits ignored:', r.errors.map(e => e.message).join(' '));
    return {
      ...self.worldDefaults,
      MOTD: typeof merged.MOTD === 'string' ? merged.MOTD : self.worldDefaults.MOTD,
    };
  })();
  // Every consumer holds its own copy; keep them in step (frmOptions btnOk_Click).
  self.lifeConfig = structuredClone(combatEngine.services.worldConfig);
  combatEngine.services.worldConfig = self.lifeConfig;
  combatEngine.services.life.worldConfig = self.lifeConfig;
  guildService.rules = {...guildService.rules};
  self.WORLD_STATS = [
    'MaxLevel',
    'StatStrength',
    'StatEndurance',
    'StatIntelligence',
    'StatConcentration',
    'StatConstitution',
    'StatStamina',
    'StatWisdom',
  ];
  applyWorldOptions(self);
  return {
    clampLevel: s => clampLevel(self, s),
    saveWorldOptions: next => saveWorldOptions(self, next),
    setWorldOption: (key, value) => setWorldOption(self, key, value),
    startCharacter: s => startCharacter(self, s),
    worldDefaults: self.worldDefaults,
    worldOptions: self.worldOptions,
  };
}

function applyWorldOptions(self) {
  const {
    bankEngine,
    characterConfig,
    charactersEngine,
    combatEngine,
    groundItems,
    guildService,
    regeneration,
    repairs,
    shops,
    skillsEngine,
  } = self.ctx;

  const o = self.worldOptions;
  for (const target of new Set([
    characterConfig.world,
    charactersEngine.config.world,
    combatEngine.characters.config.world,
    regeneration.world,
  ]))
    for (const k of self.WORLD_STATS) target[k] = o[k];
  self.lifeConfig.deathTime = o.DeathTime;
  self.lifeConfig.starts = startLocations(o);
  for (const g of new Set([
    groundItems,
    combatEngine.ground,
    combatEngine.sharedGround,
    combatEngine.sharedGround.ground,
    combatEngine.shared.world,
  ]))
    g.resetTime = o.ObjResetTime;
  Object.assign(guildService.rules, {
    joinLevel: o.GuildJoinLevel,
    joinPrice: o.GuildJoinPrice,
    newLevel: o.GuildNewLevel,
    newPrice: o.GuildNewPrice,
    maxMembers: o.GuildMaxMembers,
    upkeepMembers: o.GuildUpkeepMembers,
    upkeepSprite: o.GuildUpkeepSprite,
    money: o.ObjMoney,
  });
  bankEngine.money = shops.money = repairs.money = o.ObjMoney;
  skillsEngine.options = o;
}

// modProcess.bas Create New Character: the character starts at StartLocation(0)
// with World.StartObjects in bag slots 1–8 (weapons/armour at full durability,
// money with its amount).
function startCharacter(self, s) {
  const {charactersEngine, combatEngine, inventoryEngine} = self.ctx;

  const at = startLocations(self.worldOptions)[0],
    old = s.state.mapId;
  Object.assign(s.state, {mapId: at.mapId, x: at.x, y: at.y});
  if (old !== at.mapId && self.ctx.liveRuntime?.slot(s)) {
    combatEngine.shared.world.leave(s, old);
    combatEngine.shared.world.enter(s, at.mapId);
  }
  for (const {slot, objectId, value} of startingObjects(self.worldOptions)) {
    const object = inventoryEngine.objects.get(objectId);
    if (!object || s.inventory.items.some(i => i.slot === slot)) continue;
    const stack = [6, 11].includes(object.type),
      worn = [1, 2, 3, 4].includes(object.type)
        ? object.data[0] * 10
        : object.type === 8
          ? object.data[1] * 10
          : null;
    if (stack && !(value > 0)) continue;
    s.inventory.items.push({
      slot,
      objectId,
      value: stack ? value : (worn ?? 0),
      quantity: stack ? value : 1,
      durability: worn,
      equipped: false,
      prefix: 0,
      suffix: 0,
    });
  }
  charactersEngine.apply(s);
}

// Store the options that differ from the original data, apply them, and recalculate
// everyone online (SendServerOptions + CalculateStats).
function saveWorldOptions(self, next) {
  const {charactersEngine, contentEdits, contentStore} = self.ctx;

  const before = contentEdits.world;
  contentEdits.world = Object.fromEntries(
    Object.entries(next).filter(([k, v]) => self.worldDefaults[k] !== v),
  );
  try {
    contentStore.save();
  } catch (error) {
    contentEdits.world = before;
    throw error;
  }
  Object.assign(self.worldOptions, next);
  applyWorldOptions(self);
  if (self.ctx.liveRuntime)
    self.ctx.commit(
      null,
      () =>
        new Map(
          [...self.ctx.liveRuntime.clients.keys()].map(id => {
            const s = self.ctx.sessions.get(id);
            clampLevel(self, s);
            if (s?.character) charactersEngine.apply(s);
            return [id, {ok: true, event: 'state'}];
          }),
        ),
    );
}

function setWorldOption(self, key, value) {
  const {inventoryEngine} = self.ctx;

  const r = validateWorldOptions({...self.worldOptions, [key]: value}, {objects: inventoryEngine.objects});
  if (!r.ok) throw new HttpError(400, r.errors[0].message);
  saveWorldOptions(self, r.options);
}

// modProcess.bas Log On: a level above World.MaxLevel is lowered to it.
function clampLevel(self, s) {
  if (s?.inventory && Number.isInteger(s.inventory.level) && s.inventory.level > self.worldOptions.MaxLevel)
    s.inventory.level = self.worldOptions.MaxLevel;
}
