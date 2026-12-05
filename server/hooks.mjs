// Running a script hook for a player in the live world (only hooks the corpus has).

// Called once by createServer (server.mjs).
export function setupHooks(ctx) {
  const self = {ctx};
  const {combatEngine, maps, presentHooks, projectiles} = ctx;
  self.NO_HOOK = Object.freeze({
    present: false,
    value: 0,
    notices: [],
    deliveries: [],
    floatTexts: [],
    visualEffects: [],
    projectiles: [],
  });
  return {
    runLiveHook: (...a) => runLiveHook(self, ...a),
  };
}

function runLiveHook(self, session, name, params = []) {
  const {combatEngine, maps, presentHooks, projectiles} = self.ctx;

  if (!presentHooks.has(String(name).toUpperCase())) return self.NO_HOOK;
  const r = combatEngine.runHook(session, name, params);
  if (r.error) console.error(`Script ${name} stopped with an error: ${r.error}`);
  for (const request of r.projectiles ?? []) {
    const caster = self.ctx.liveRuntime.players()[request.player];
    if (!caster) continue;
    projectiles.launch(caster, maps.get(caster.state.mapId), {
      type: request.type,
      damage: request.damage,
      direction: request.direction,
      magic: request.magic,
    });
  }
  return {...self.NO_HOOK, ...r};
}
