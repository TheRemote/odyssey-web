// Saving the shared world (ground items, doors, guilds, flags, the clock) beside the save.

// Called once by createServer (server.mjs).
export function setupWorldSave(ctx) {
  const self = {ctx};
  const {combatEngine, hourAt, saveFile, worldOptions, worldStore} = ctx;
  return {
    saveWorldNow: () => saveWorldNow(self),
  };
}

function saveWorldNow(self) {
  const {combatEngine, hourAt, saveFile, worldOptions, worldStore} = self.ctx;

  if (!saveFile || !self.ctx.liveRuntime) return;
  const worldData = {
    ground: combatEngine.shared.ground.serializeAll(),
    doors: combatEngine.shared.doors.serializeAll(),
    world: combatEngine.shared.world.serialize(),
    guilds: combatEngine.shared.guilds.serialize(),
    day: self.ctx.worldDay,
    clockHour: hourAt(),
    motd: worldOptions.MOTD,
    scriptFlags: combatEngine.scriptFlags ?? {},
    scriptIni: combatEngine.scriptIni ?? {},
    // Monster actors respawn from original map definitions after restart.
    monsters: {},
    worldMerge: 1,
  };
  try {
    worldStore.save(worldData);
  } catch (error) {
    console.error('World save failed:', error);
  }
}
