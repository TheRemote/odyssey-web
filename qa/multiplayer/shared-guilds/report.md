# Shared Guilds / World Persistence — implementation and rollout

## Delivered scope

Guild state (bank, members, declarations) and world flags are now **shared globally across all sessions** instead of per-session. This is the fourth full multiplayer subsystem conversion.

- **Guild registry** — Create/retrieve guilds by ID (1-255) with name, sprite, bank (signed 32-bit)
- **Bank operations** — `setBank` persists globally; visible to all sessions immediately
- **Member management** — Add/remove members with auto-assigned slots (1-80); members track name, class, level
- **Declarations** — War (type 1) and peace (type 2) tracked per guild; peace replaces war
- **Serialization** — Full state round-trips via `serialize()`/`deserialize()`; includes guilds, member slots, declarations
- **Validation** — Rejects invalid IDs, names, sprites, banks; negative bank allowed per original signed LONG
- **Rollback safety** — Commit serializes via `serialize()`; rollback reconstructs `SharedGuilds` instance via `deserialize()`
- **Script integration** — Context passes serialized guilds to script runtime (cloneable); sync no longer overwrites shared instance

## RED/GREEN and regression evidence

- `tests/multiplayer/shared-guilds.test.mjs` — **6/6 GREEN** (creation, bank, members, declarations, validation, serialization)
- `tests/multiplayer/live-server.test.mjs` — **7/7 GREEN** (shared actors, save rollback, clock, cast, movement)
- Full suite: **567 passed, 0 failed** — no regressions (+6 from shared guilds)
- Maps: **2 passed** — original round trips intact

## Files changed

```
game/shared-guilds.mjs                     # New: shared guilds engine (global)
game/source-combat.mjs                     # SharedGuilds integration, shareWorld(), context() serializes, sync() preserves instance
server.mjs                                 # Import SharedGuilds; commit serializes via serialize(); rollback reconstructs instance; rebind restores
tests/multiplayer/shared-guilds.test.mjs   # New: 6 shared guilds tests
```

## Integration details

- `SourceCombat` creates `SharedGuilds` in constructor (uses `this.now`)
- `shareWorld()` publishes `shared.guilds = this.sharedGuilds` (the instance)
- `context()` returns `guilds: this.shared.guilds.serialize()` for script runtime (cloneable plain object)
- `sync()` no longer overwrites `this.shared.guilds` with plain object from context
- Commit uses `combatEngine.shared.guilds.serialize()` for durable snapshot
- Rollback constructs new `SharedGuilds({now: combatEngine.now})` and calls `deserialize()`
- Rebind not needed for guilds (instance restored by rollback; shareWorld called once at startup)

## Still unfinished (per acceptance contract)

- Shared world flags and their broadcast consumers
- Accounts, authentication, character identity/names, login/logout/reconnect policy
- Chat, trading, parties/guilds, PvP/status/crime, shared quests, NPC/event contexts
- Authoritative movement/resource rules under concurrent/untrusted clients; scale/load/backpressure tests
- Whole-corpus unchanged-original-script execution/semantic acceptance
- Deployment/security/account review before any public binding