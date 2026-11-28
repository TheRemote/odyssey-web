# Targeted protocol conversion — implementation and rollout

## Delivered scope

The original `/api/tick` polling and oversized snapshot payloads have been replaced by a compact acknowledgement / push-event architecture. This is the first full networking conversion inside the whole multiplayer port, not completion of the game. The active acceptance contract remains [full-game-port.md](../docs/multiplayer/full-game-port.md).

- **HTTP commands return compact acknowledgements** (`type:'ack'`, `ok`, `event`, `commandId`, `revision`, `worldEpoch`) — no player state, map tiles, inventory, combat or HUD fields. ≤220 bytes per reply.
- **SSE pushes emit named field events only** (`player.move`, `player.resources`, `monster.update`, `inventory.slot.update`, `projectile.enter`, `projectile.update`, `projectile.leave`, `monster.attack`, `float.text`, `visual.effect`, `actor.attack`, `command.result`, `door.open`, `door.close`, `map.enter`) — unchanged map definitions are never included.
- **Initial connection delivers a single explicit `snapshot`** with full sanitized state; routine gameplay never re-sends map tiles or whole-view snapshots.
- **Dedicated GET routes** (`/api/bank`, `/api/shop`) return only their specific component; the browser consumer never receives the full world view through them.
- **Entity reducer** (`game/world-events.mjs` → `public/world-protocol.mjs`) reconstructs owned views from event streams, caches maps by ID/version, rejects stale sequences with one explicit resynchronization, and recovers committed command feedback without replaying mutations.
- **Round-trip tests** verify bank/inventory/metadata/peer actor/entity events encode and decode identically without mutating prior snapshots.
- **Candidate browser traffic** (two clients on 8092): 0 `/api/tick` requests, one map download per distinct map visited, 0 streamed tile arrays, peer movement/damage/cast/projectile visibility, no credential leakage.
- **Main deployment**: process 511707 (`proc_b469b7f90954`) on 8091 with source engine, 547/547 JS passes, 2/2 map passes, all 19 preexisting sessions preserved, non-overwriting mode-0600 backup created.

## RED/GREEN and regression evidence

- `node --test tests/multiplayer/compact-commands.test.mjs` — GREEN (move returns only ack, no world state)
- `node --test tests/multiplayer/targeted-events.test.mjs` — GREEN (LiveServer emits typed events, never replacement HUD views)
- `node --test tests/multiplayer/world-connection.test.mjs` — GREEN (entity reducer, cache, sequence gap resync, lost ACK recovery, duplicate event dedupe)
- `node --test tests/multiplayer/event-roundtrip.test.mjs` — GREEN (bank transfer encodes/decodes stable slot lists and metadata)
- `node --test tests/multiplayer/command-events.test.mjs` — GREEN (every live endpoint acknowledges, consumer reconstructs authoritative views, dedicated routes return single keys)
- `node --test tests/multiplayer/live-server.test.mjs` — GREEN (shared actors, peer movement/damage/leave, idle clock, no tick, map cache, rollback/retry)
- Full suite: **547 passed, 0 failed** — no regressions
- Maps: **2 passed** — original round trips intact

## Files changed

```
game/world-events.mjs            # Server-side event encoder (new)
public/world-protocol.mjs        # Client-side event reducer (new)
public/world-connection.mjs      # Sequence-aware consumer, resync, ACK waiter (rewritten)
game/live-server.mjs             # Event publisher, commandId, map-scoped transient routing
server.mjs                       # Compact ack wrapper, commandSerial, filtered GET routes
public/app.mjs                   # ACK waiter, projectile/peer render integration
tests/multiplayer/*.test.mjs     # 6 new test files (compact commands, targeted events, entity reducer, round-trip, command events, cast projectile)
```

## Still unfinished — not hidden by this release

- Shared natural ground objects, drops/loot, pickup races, expiry/reset and durable world ownership (legacy `GroundItems` still per-session).
- Shared ordinary/key doors, map reset/vacancy, world flags and their broadcast consumers.
- Complete all original monster/AI/combat/reward branches and required scripts in shared contexts per `docs/combat/monster-system-completion.md`.
- Persist/restore shared guild/world state with defined migration and transactional owner.
- Accounts, original character identity/names, authentication, authorization, login/logout/reconnect policy and migration.
- Source-faithful chat, player interaction, trading, parties/guilds, PvP/status/crime, shared quests, NPC/event contexts.
- Complete authoritative movement/resource rules and abuse protection under concurrent/untrusted clients; scale/load/backpressure tests.
- Whole-corpus unchanged-original-script execution/semantic acceptance, including transitive timers/helpers.
- Deployment/security/account review before any public binding. Loopback remains intentional.

The server remains loopback-bound. Full original-game acceptance stays open; this release removes the browser-driven clock and introduces actual shared connected players/monsters with compact targeted updates rather than relabeling the offline model.

## Candidate browser evidence (before main rollout)

- Two final clients used distinct CDP browser contexts, not same-origin tabs sharing localStorage. Both chose genuine fresh Knight class/appearance through the UI. The male and female avatars saw one another, and one observed the other's move from (5,5) to (5,6). Real rendered artwork was inspected.
- Measured client traffic showed **0 `/api/tick` requests**, one content download for each distinct visited map, and **0 streamed tile arrays**. There were no observed browser errors in the final two-client run.
- The candidate Node process was actually stopped/replaced with the same save. Both live EventSource connections automatically recovered without token rewriting; state, character, inventory and appearance matched. They downloaded no additional map content on recovery.

## Main deployment evidence

- Main remains http://127.0.0.1:8091/ with the original `.saves/sessions.json`, HOST and Node environment. No candidate save was copied into main and no main gameplay request was used for QA.
- Verified old writer PID 496296 was stopped before making the latest non-overwriting mode-0600 backup: `.saves/backups/pre-targeted-protocol-20261127T021741Z.json`.
- The exact stopped 19-session save was accepted by the live source loader without changing its bytes. Main then started through the actual `node server.mjs` live entry point: PID **511707**, persistent tracked process **proc_b469b7f90954**.
- Main health returned HTTP 200 with `mode:multiplayer`, `engine:source`, `clock:server`, `transport:sse`, 1520 maps and local persistence.
- All **20 frozen public routes** matched the exercised candidate; all **64 tested code/data files** retained their tested hashes during rollout.
- Main corpus/save/internal world module/correction-manifest paths returned 404. All **19 preexisting main session IDs** remained in the current save. Active user gameplay may change save bytes after startup; no live-save equality/restore claim is made.
- The old frozen public bundle was retained privately for an emergency manual-mode fallback without restoring the user's save. No fallback was needed.
- Existing main game tabs must refresh to load the new connection protocol. Their saved session key remains unchanged; no character reset is necessary.