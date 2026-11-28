# Shared monster simulation — map-owned frames

## Result

Deployed to **http://127.0.0.1:8091/** from
`/home/james/odyssey-web/.private/releases/shared-monster-frame-20261128T024053Z/`.

The previous build already had shared actors, a server clock and per-map elapsed-time guards. The interrupted turn's claim that each player still had an independent live population was incorrect. Its three tests never enabled live mode, never spawned an actor and could pass with empty lists.

This release makes the live call path explicitly map-owned: `SourceCombat.advanceFrame()` prepares the connected roster, advances each represented map once, then runs its player lifecycle phases. `server.mjs` invokes that frame inside the existing map-group transaction instead of invoking monster advance separately for each observer. The manual `advance()` seam remains for legacy deterministic tests. Existing per-map rollback/fault isolation remains in place; this is not a new cross-map global transaction.

## Source and scope

- `Server/frmMain.frm:745–783`: capture one Tick, use Map.LastUpdate to visit each occupied map once, then MoveMonsters.
- Retain 50 ms simulation steps and the existing 250 ms catch-up bound.
- Keep original AI, acquisition hooks, combat/rewards and shared actor identities; no original scripts, maps, catalogs or native ABI were changed.
- Map simulation precedes player lifecycle callbacks **within each map-group frame**. Separate map groups still have independent transactions. This does not establish all cross-map script/timer ordering branches.
- No new save schema. Shared monster runtime populations still rebuild after restart; saved characters and earned progress survive. Full durable world ownership and the whole-monster completion contract remain open.

## Automated gates

- Baseline: **643 JavaScript tests**, zero failures.
- Final: **645 JavaScript tests**, zero failures; **2 map tests**, zero failures. Commands returned actual exit status 0 without filtering pipelines.
- RED: new frame test failed because `advanceFrame` did not exist. GREEN after the map/player phase extraction.
- RED: HTTP host test failed because the clock never called the map-owned frame API. GREEN after server integration.
- Replaced the three empty-population checks with three genuine live-provider tests:
  - Nonempty actor attacks its actual target once, shared HP/identity across observers, repeated timestamp cannot repeat damage.
  - Two occupied maps each receive five bounded catch-up steps; duplicate observer references do not duplicate player callbacks; repeated/backward timestamps do not replay steps.
  - Real `playerMoved()` acquisition and disconnect clear the shared actor target without deleting the remaining observer's population.
- HTTP integration verifies live clock uses the map-owned API and never the legacy per-session monster advance.
- A real filesystem commit failure (save path temporarily replaced by a directory) on a lethal shared kill returns HTTP 500, restores monster HP and XP for both observers, then retry commits one kill and exactly 60 XP. Runtime monster books do not leak into saved players.
- Existing SSE population/movement/damage, no-client-tick, quiet-map, projectile, privacy, account and original-script tests remain green.

Logs: [JavaScript](full-tests.log), [maps](map-tests.log). The new engine test lives at `tests/multiplayer/shared-monster-simulation.test.mjs` in the development tree; the runtime bundle uses the prior release's file inventory and includes the updated HTTP test but not that newly created test file. No new runtime dependency is omitted.

## Isolated browser verification

Candidate origin: **127.0.0.1:8094**, separate save
`/home/james/.hermes/cache/scratch/monster-feature/candidate-save.json`.
Two candidate-only travelers were created through test provisioning; no main session/token was exercised or copied.

- Both browsers joined natural Troll Scout population on map 30.
- Actual keyboard movement caused acquisition; real rendered Attack buttons changed the same actor from **14 to 5 HP** in both browsers, then removed it for both on a kill. Amber earned **220 XP**.
- Original canvas rendering remained active (384 × 384 canvas; nonempty pixel read-back).
- Captured browser error/rejection lists and server world-error events remained empty during gameplay.
- No browser `/api/tick` requests. Amber downloaded maps 119 and 30 once each before restart; no streamed tile arrays were observed in Blue's captured packets.
- Actual candidate process replacement: PID **737822 → 738918**, same pinned artifact and candidate save. Both existing browsers automatically reconnected, then ordinary reload retained identity, position, class, XP, inventory and vitals. Amber's earned 220 XP remained.
- These checks do not claim an 80-player load certification or exhaustive combat/script parity.

Sanitized read-backs: [peer damage](browser-damage.json), [kill](browser-kill.json), [Amber restart](browser-restart-a.json), [Blue restart](browser-restart-b.json).

## Main rollout and preservation

- Verified exact old main owner PID **686308**, argv, cwd, loopback HOST/PORT and explicit original SAVE_FILE before stopping it.
- Non-overwriting stopped-writer backup (0600):
  `/home/james/odyssey-web/.saves/backups/pre-shared-monster-frame-20261128T024548Z.json`.
- Both a complete main-save copy and the actual stopped backup loaded through the pinned source/live factory without writes.
- New persistent main PID **739659**, tracked process **proc_5d2b63e99564**, retains original SAVE_FILE `/home/james/odyssey-web/.saves/sessions.json`.
- Verified all **21 prior session IDs retained**, no candidate IDs present in main, old process absent.
- All **3145** manifest files hash-verified. Only `game/source-combat.mjs`, `server.mjs` and the existing HTTP test differ from the prior pinned bundle.
- Read back all **28 public/artwork routes** against pinned bytes and **17 private-path probes** returning 404. Route counts were derived from the actual allowlists, not copied from older reports.
- Health: multiplayer/source/server clock/SSE/local persistence, **1520 maps**.
- Main gameplay was not used for QA. Normal user-operated save changes are expected.

[Deployment read-back](deployment-verified.json).

Refresh existing main tabs to reconnect. No traveler reset is required. Full monster-system, all-script and whole-game acceptance remain open; this release finishes the explicit shared-frame feature, not those larger milestones.
