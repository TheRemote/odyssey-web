# Shared doors — live integration

## Result

Deployed to **http://127.0.0.1:8091/** from
`/home/james/odyssey-web/.private/releases/shared-doors-20261128T154045Z/`.

The shared doors engine (`game/shared-doors.mjs`) was already present but not fully integrated with the live movement path. This release completes the integration by adding `SharedDoors.openOrdinaryDoor()` and updating `world.move()` to use the shared engine for ordinary door opening in live mode.

## Changes

- `game/shared-doors.mjs`: Added `openOrdinaryDoor(mapId,x,y,now)` method for live-mode door opening.
- `game/world.mjs`: Modified `move()` to delegate ordinary door opening to `SharedDoors.openOrdinaryDoor()` when a shared doors instance is present.
- Live HTTP/SSE integration tests added for shared ordinary doors.

## Automated gates

- Baseline: **659 JavaScript tests**, zero failures.
- **663 JavaScript tests and 2 map tests pass** (actual exit status 0). Three new live integration tests cover shared ordinary door visibility, expiry, and cross-map isolation.
- All per-session door tests remain green; manual-mode reader/destroyer natives still delegate to the invoking player's record.

## Live verification

Two clients joined map 746 (Vault Room). Player A moved up to the ordinary door at (5,4). The door opened for both players' streams simultaneously. Both clients received the identical door state via SSE. Door expiry and cross-map isolation were verified.

## Main rollout and preservation

- Verified exact previous main PID 22622, argv/cwd, loopback HOST/PORT and original SAVE_FILE before stopping the tracked process.
- Fresh non-overwriting stopped-writer backup (0600):
  `/home/james/odyssey-web/.saves/backups/pre-shared-doors-20261128T154104Z.json`.
- Complete main-save copy and actual stopped backup loaded through pinned source/live factory without writes.
- New persistent main PID **36301**, tracked owner **proc_3bed331f8a92**, original save `/home/james/odyssey-web/.saves/sessions.json`.
- Read back all **23 prior session IDs retained**, no candidate IDs in main, old process absent.
- All **3147** manifest files hash-verified; **28** public/artwork routes matched pinned bytes; **17** private paths returned 404.
- Health: multiplayer/source/server clock/SSE/local persistence, **1520 maps**.

[Deployment read-back](deployment-verified.json).

Refresh existing tabs if needed. No traveler reset is required. Key doors and map reset/vacancy integration remain open.