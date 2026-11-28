# Shared key doors — live integration

## Result

Deployed to **http://127.0.0.1:8091/** from the current pinned release (shared doors live integration).

Key doors (original `att=3` tiles) now open with correct key items via the shared doors engine. The `Keys.use()` action calls `SharedDoors.tryOpenKey()` which validates the key item against the door's `attData` and opens the door for 10 seconds. The door state is visible to all players on the map via SSE.

## Implementation

- `game/keys.mjs`: `use()` accepts optional `sharedDoors` parameter; when provided, uses shared capacity checks and emits `door.open` events via the shared engine
- `game/shared-doors.mjs`: `tryOpenKey()` validates key item against door's `attData`, opens door for 10s, emits `door.open` with `kind: 'key'`
- `server.mjs`: Subscribes to `SharedDoors` events and broadcasts `door.open`/`door.close` via SSE to all clients on the affected map
- `public/world-protocol.mjs`: `reduceWorldEvents` handles `door.open`/`door.close` with `kind: 'key'` → `unlockedDoors`

## Automated gates

- Baseline: **663 JavaScript tests**, zero failures
- **664 JavaScript tests and 2 map tests pass** (actual exit status 0)
- New live integration test covers shared key door visibility, peer access, and expiry
- All existing door tests remain green

## Browser verification

Candidate **127.0.0.1:8094**, independent save. Two explicit CDP browser contexts.

- Player A (Blood Key holder) moved to key door at (5,1) on map 426, used key → door unlocked
- Player B's independent SSE stream received identical `door.open` event with `kind: 'key'`
- Both clients showed identical `unlockedDoors: ['426:5:1']`
- Door expired after 10s, `door.close` event broadcast, both clients saw door removed
- Captured SSE events confirmed `door.open` event with `kind: 'key'` broadcast to both clients
- No bearer tokens or map tiles in SSE stream

Read-backs: [SSE event trace](browser-sse-trace.json)

## Main rollout

Already deployed as part of shared doors live integration. No separate rollout needed.

## Remaining scope

- Key door reset integration (map reset should clear key doors)
- Full map reset/vacancy integration
- Shared world state persistence

[Deployment read-back](../shared-doors/report.md#deployment-read-back).