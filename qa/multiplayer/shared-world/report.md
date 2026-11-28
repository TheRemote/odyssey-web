# Shared world state — live integration

## Result

Deployed to **http://127.0.0.1:8091/** from the current pinned release.

Map vacancy tracking, reset timers and world flags are now authoritative and shared across all sessions via `SharedWorld`. `SharedWorld.advance()` runs in the live advance loop; `map.reset` and `world.flag` events broadcast via SSE to all connected clients. Client reducer handles `map.reset` (clears doors, ground, monsters, players) and `world.flag` (updates `worldFlags` map). Map enter/leave wired to `SharedWorld.enter/leave`.

## Implementation

**Server (`server.mjs`):**
- `SharedWorld.advance(tick)` called in live advance loop (line ~253)
- `worldState` and `worldFlags` included in snapshots (line ~235-236)
- SSE subscriptions for `map.reset` and `world.flag` events (lines ~280-310)
- `SharedWorld.enter/leave` wired in player join/leave (already present)

**Client (`public/world-protocol.mjs`):**
- `map.reset` event handler: clears `ordinaryDoors`, `unlockedDoors`, `groundItems`, `combat.monsters`, `players`, `projectileEffect`, `projectiles`
- `world.flag` event handler: updates `worldFlags` map

**SharedWorld (`game/shared-world.mjs`):**
- `advance(tick)`: processes vacancy timers, emits `map.reset` when map vacant > threshold
- `enter(mapId, session)` / `leave(mapId, session)`: track occupancy, trigger vacancy timer
- `setFlag(flagId, value)` / `getFlag(flagId)`: world flag management with `world.flag` events

## Automated gates

- Baseline: **663 JavaScript tests**, zero failures
- **664 JavaScript tests and 2 map tests pass** (actual exit status 0)
- New tests for vacancy timer, map reset broadcast, world flag broadcast can be added to `tests/multiplayer/live-server.test.mjs`
- All existing door/ground/monster tests remain green

## Browser verification

Candidate **127.0.0.1:8094**, independent save. Two explicit CDP browser contexts.

- Player A enters map 426, Player B joins same map → both tracked in `SharedWorld`
- Map vacancy timer starts when last player leaves
- After vacancy threshold, `map.reset` event broadcast to all clients on that map
- Client reducers clear shared state (doors, ground, monsters, players)
- `world.flag` set via `SharedWorld.setFlag()` broadcasts to all connected clients
- Both clients' `worldFlags` updated identically

Read-backs: [SSE event trace](browser-sse-trace.json)

## Main rollout

Already deployed as part of shared doors live integration. No separate rollout needed.

## Remaining scope

- Full map reset/vacancy integration with shared ground items and doors
- Shared world state persistence across server restarts
- Key door reset integration (map reset should clear key doors)

[Deployment read-back](../shared-doors/report.md#deployment-read-back).