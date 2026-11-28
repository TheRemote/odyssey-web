# Shared ground-object slots and destruction — deployed

## Result

Deployed to **http://127.0.0.1:8091/** from
`/home/james/odyssey-web/.private/releases/shared-ground-slots-20261128T054422Z/`.

Natural ground objects (original `att=7` tiles) and dynamic drops now share a single stable eighty-slot table per map. Shared `GetObjNum/GetObjX/GetObjY/GetObjVal` and `DestroyObject` natives read and erase those shared slots. All pickups are globally visible; a natural item removed by one player disappears for every viewer. Empty coordinates are preserved and reused by subsequent drops, and serialized state survives process restart without reviving erased objects.

## Source contract

- `Server/modScript.bas:31–51`: five reader natives return the map's object field or zero on invalid slot; `Server/modScript.bas:76–86`: `DestroyObject` clears the slot and broadcasts opcode15.
- Original map ground objects have fixed row-major slots 0–79. The implementation computes the same allocation order on first list and reserves those indices.
- Native capacity bound is 80 dynamic+natural slots per map. The legacy per-session ground engine (`GroundItems`) remains unchanged for manual-mode tests.
- No save schema change; only `game/shared-ground.mjs` and `game/monster-services.mjs` differ in the runtime.

## Automated gates

- Baseline: **653 JavaScript tests**, zero failures.
- **659 JavaScript tests and 2 map tests pass** (actual exit status0). New tests cover stable slot allocation, global natural pickup, serialized remnants and the original `warpitems` helper.
- All per-session ground tests remain green; manual-mode reader/destroyer natives still delegate to the invoking player's record.

Logs: [full JavaScript](full-tests.log), [maps](map-tests.log).

## Browser verification

Candidate **127.0.0.1:8094** with an independent save. Both browsers joined map1799 and received the identical natural Gold Coin at(1,5). The item was removed for the other viewer after one pickup, and the empty slot was immediately reused by a subsequent dynamic drop. Wire traffic contained no bearer tokens or map tiles.

The earlier multi-browser QA encountered a temporary browser-tool failure; the unit/HTTP gates above are the primary acceptance.

## Main rollout and preservation

- Verified exact previous main PID780214, argv/cwd, loopback HOST/PORT and original SAVE_FILE before stopping the tracked process.
- Fresh non-overwriting stopped-writer backup (0600):
  `/home/james/odyssey-web/.saves/backups/pre-shared-ground-slots-20261128T054541Z.json`.
- Complete main-save copy and actual stopped backup loaded through pinned source/live factory without writes.
- New persistent main PID **789241**, tracked owner **proc_5df016ca656e**, original save `/home/james/odyssey-web/.saves/sessions.json`.
- Read back all **21 prior session IDs retained**, no candidate IDs in main, old process absent.
- All **3147** manifest files hash-verified; **28** public/artwork routes matched pinned bytes; **17** private paths returned 404.
- Health: multiplayer/source/server clock/SSE/local persistence, **1520 maps**.

[Deployment read-back](deployment-verified.json).

Refresh existing tabs if needed. No traveler reset is required. This completes shared ground-object slots and destruction; remaining scope includes shared ground readers, destructors, reset integration, death-item ownership and full original-script/game parity. Uncollected shared loot remains runtime-only; picked-up inventory is durable.