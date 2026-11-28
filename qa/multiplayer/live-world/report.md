# Live multiplayer foundation — implementation and rollout

## Delivered scope

The production entry point now starts a live source-engine world. This is the first integrated foundation for the whole multiplayer port, not completion of the game. The active acceptance contract is [full-game-port.md](../../../docs/multiplayer/full-game-port.md).

- `game/live-server.mjs`: server-owned 50 ms scheduling, bounded same-origin SSE connections, map-scoped public player presence, changed-field publication, heartbeat/backpressure and isolated fault reporting.
- `game/source-combat.mjs`: shared map/monster state, actual connected native player slots/roster, once-per-map frame time, disconnect target/occupancy cleanup, and real multi-player target positions in attack events. The simulation is not advanced once per observer.
- `game/monster-scripts.mjs` and `game/script-runtime.mjs`: authoritative roster validation and routing of supported player-first native calls to the correct record instead of assuming every player is slot 1. World/multi-actor services retain explicit routing. Original script bodies and ABI are not rewritten or weakened by this work.
- `server.mjs`: live source mode in the actual CLI, map content references/versions, authenticated same-origin event endpoint, shared-state transaction rollback/RNG replay, publication after commit, and no unchanged-save rewrite on every frame. Live `/api/tick` returns 410; gameplay without a live stream receives an explicit 409 refresh/reconnect response. HTTP commands remain intent requests.
- `public/world-connection.mjs` and `public/app.mjs`: push-state reducer, revision/server-epoch reconciliation, cached map fetches, automatic stream recovery, peer artwork/movement and removal of browser tick polling. Tile animation remains on the independent local rendering clock.

Push deltas currently replace changed top-level fields, not native binary per-entity packets. Actor timing internals are excluded from live public monster descriptions. This foundation does not claim original wire-protocol identity or final networking efficiency.

## RED/GREEN and regression evidence

Fresh final runs:

- `node --test tests/`: **539 passed, 0 failed**. Full output: [javascript.log](javascript.log).
- `npm run test:maps`: **2 passed**, including all original map round trips. [maps.log](maps.log).
- New multiplayer/transport tests cover independent idle monster advancement without ticks; one shared monster population/HP; peer movement and leave; actual non-first native slots; unknown-session/foreign-origin rejection; disconnected-gameplay rejection; revision/epoch/map caching; and whole-shared-state durable kill/XP rollback with retry.
- The new-source event endpoint first failed with HTTP 404, shared-population reconciliation first failed against per-player actors, and the roster path exposed the old player-1 runtime guard before implementation.
- Real browser testing caught raw transaction Maps being mistaken for frame-result Maps during session creation. The regression first failed on a missing sanitized character stats record; explicitly tagged frame updates fixed it. Internal session/world records are not used as public snapshots.
- Real browser traffic inspection also caught empty transient fields being set/unset by different map groups. A quiet-multiple-map regression first failed, then passed after canonical no-event frame output was introduced. The server does not send empty clock/status changes merely because its clock runs.
- The forced `EISDIR` save failure in the test log is deliberate. The lethal hit, XP and shared actor removal roll back; retry succeeds once, with the other player retaining the authoritative shared view and its own possessions/XP.

## Candidate browser and restart evidence

Only candidate 8092 and its complete independent private save were used for gameplay QA. The initial 19-session main copy was re-keyed to candidate-only identifiers. No main browser token was reused. The restored copied character moved on its actual saved map 97 and entered original map 2 through the live, non-first-slot context, retaining its 180 XP and inventory.

Two final clients used distinct CDP browser contexts, not same-origin tabs sharing a localStorage token. Both chose a genuine fresh Knight class/appearance through the UI. The male and female avatars saw one another, and one observed the other's move from (5,5) to (5,6). Real rendered artwork was inspected: [two-players.png](two-players.png).

Measured client traffic showed **0 `/api/tick` requests**, one content download for each distinct visited map, and **0 streamed tile arrays**. There were no observed browser errors in the final two-client run. Low-rate NPC/monster movement updates while the player stands still are genuine gameplay changes, not tile animation requests.

The candidate Node process was actually stopped/replaced with the same save. Both live EventSource connections automatically recovered without token rewriting; state, character, inventory and appearance matched. They downloaded no additional map content on recovery. Ordinary `Page.reload` was then verified separately in each browser context and resumed the same saved character. Exact two-client assertions are retained in [reconnect-results.json](reconnect-results.json) and [reload-results.json](reload-results.json).

All 18 unplayed legacy-copy sessions retained gameplay exactly, ignoring touched/lastMove bookkeeping; the one explicitly exercised restored copy retained its character/XP and inventory. The stopped candidate save was also byte-preserved by startup before gameplay resumed.

## Main deployment

Read-back evidence: [deployment-verification.json](deployment-verification.json).

- Main remains http://127.0.0.1:8091/ with the original `.saves/sessions.json`, HOST and Node environment. No candidate save was copied into main and no main gameplay request was used for QA.
- Verified old writer PID 486789 was stopped before making the latest non-overwriting mode-0600 backup: `.saves/backups/pre-live-world-20261127T013224557482Z.json`.
- The exact stopped 19-session save was accepted by the live source loader without changing its bytes. Main then started through the actual `node server.mjs` live entry point: PID **496296**, persistent tracked process **proc_4cd91cb78b5f**.
- Main health returned HTTP 200 with `mode:multiplayer`, `engine:source`, `clock:server`, `transport:sse`, 1520 maps and local persistence.
- All **20 frozen public routes** matched the exercised candidate; all **64 tested code/data files** retained their tested hashes during rollout.
- Main corpus/save/internal world module/correction-manifest paths returned 404. All **19 preexisting main session IDs** remained in the current save. Active user gameplay may change save bytes after startup; no live-save equality/restore claim is made.
- The old frozen public bundle was retained privately for an emergency manual-mode fallback without restoring the user's save. No fallback was needed.
- Existing main game tabs must refresh to load the new connection protocol. Their saved session key remains unchanged; no character reset is necessary.

## Still unfinished — not hidden by this release

Ground objects, collected history, loot/drop ownership and door state still use legacy per-session storage and need an explicit shared-world migration. Complete guild/world persistence, accounts/names/authentication, chat, player trade, parties/guilds/PvP/status rules, every original script context and whole-monster behavior coverage are not established. Shared runtime actors are rebuilt on server restart. Synchronous local persistence and an 80-slot admission bound are not a multiplayer load/security certification. The atlas remains a labelled exploration tool, not an original gameplay ability.

Both owned candidate browser contexts were confirmed absent/closed and the candidate server on 8092 was stopped after QA. Main remains running.

The server remains loopback-bound. Full original-game acceptance stays open; this release removes the browser-driven clock and introduces actual shared connected players/monsters rather than relabeling the offline model.
