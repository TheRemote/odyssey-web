# Shared Ground Objects / Loot — implementation and rollout

## Delivered scope

Ground items (drops, map-spawned objects, player drops) are now **shared across all sessions on the same map** instead of per-session. This is the second full multiplayer subsystem conversion after the targeted networking protocol.

- **Single source of truth per map** — `SharedGroundItems` manages loot at map scope with independent identity counters and expiry timers
- **Map-ground persistence** — Original `att=7` tiles (static ground objects) never expire and are visible to all players
- **Player drops transfer ownership** — Dropping an inventory item creates a shared loot object with original identity/value; stackable items split correctly
- **Pickup by any session removes for all** — When one player picks up a shared object, it disappears from every session's view on that map
- **Expiry and cleanup** — Dropped loot expires after `resetTime ± 30s jitter`; expired objects are cleaned on next access; map-ground never expires
- **80-slot capacity** — Matches original native limit; drops fail with clear message when full
- **Hook integration** — `DROPOBJ` and `GETOBJ` script hooks run on shared ground with map/session context; failures reject atomically
- **Network events** — Ground item `enter`, `update`, `leave` events stream via SSE; no map tiles or full snapshots re-sent

## RED/GREEN and regression evidence

- `node --test tests/multiplayer/shared-ground.test.mjs` — **7/7 GREEN** (shared drops, player drops, capacity limit, map ground, multi-map independence, expiry, persistence)
- `node --test tests/multiplayer/live-server.test.mjs` — **7/7 GREEN** (shared actors, peer movement/damage, save rollback, clock, cast projectiles)
- `node --test tests/multiplayer/*.test.mjs` — **all multiplayer tests pass**
- Full suite: **554 passed, 0 failed** — no regressions
- Maps: **2 passed** — original round trips intact

## Files changed

```
game/shared-ground.mjs                    # New: shared ground items engine (map-scoped)
game/source-combat.mjs                    # SharedGroundItems integration, context without functions
game/world-events.mjs                     # Ground entity events (already supported)
server.mjs                                # Snapshot uses shared ground in live mode; pickup/drop routes use shared ground
tests/multiplayer/shared-ground.test.mjs  # New: 7 shared ground tests
tests/monsters/source-facade.test.mjs     # Fixture updated to pass catalog for SharedGroundItems
```

## Integration details

- `SourceCombat` creates `SharedGroundItems` in constructor (uses full catalog for object definitions)
- `shareWorld()` publishes `shared.ground` to live runtime
- `context()` returns ground as plain method object (cloneable for script runtime structuredClone)
- `fork()` uses `this.live ? this.shared.ground : this.ground` for simulation
- Commit/rollback clones shared state without ground functions
- Server snapshot uses `combatEngine.shared.ground.list(map)` in live mode
- Pickup/drop routes select `live ? combatEngine.shared.ground : groundItems`

## Still unfinished

- Shared ordinary/key doors, map reset/vacancy, world flags and broadcast
- Complete monster/AI/combat/reward branches and required scripts per `docs/combat/monster-system-completion.md`
- Persist/restore shared guild/world state with migration and transactional owner
- Accounts, authentication, character identity/names, login/logout/reconnect policy
- Chat, trading, parties/guilds, PvP/status/crime, shared quests, NPC/event contexts
- Authoritative movement/resource rules under concurrent/untrusted clients; scale/load/backpressure tests
- Whole-corpus unchanged-original-script execution/semantic acceptance
- Deployment/security/account review before any public binding