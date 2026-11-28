# Monster script-context checkpoint

## Status

Historical component checkpoint inside the whole-monster milestone; **not subsystem completion**. At this component checkpoint no main/candidate process was replaced, no main gameplay/save was used for QA, and the reviewed encounter facade remained live. The subsequent user-authorized source-engine main rollout, isolated browser/restart checks and remaining limits are recorded separately in [deployment.md](deployment.md); the component evidence below does not itself establish those release checks.

## Verified implementation

- `game/monster-scripts.mjs` executes the unchanged `MONSTERDIE406` → timed `FORTWATCHER2` path through the generic interpreter and real 21-slot source simulation. The callback populates original map2117 with original type406. Deadline comparison is inclusive and a consumed callback does not repeat.
- Scheduling is per registered world player:20 first-free slots, seconds clamped0..86400, full-table silent discard, source staff warning after slot15, ascending player/slot dispatch and Parameter0 replacement. Newly scheduled callbacks retain source scan-order semantics. These are manually clocked runtime contexts, not a wired server player-timer loop.
- Timer frames stage their entire context, share instruction/logical-memory budgets across callbacks and commit only after all callbacks succeed. The failing-budget regression checks pending timers and external actor-array aliases before retrying. The outer server transaction still needs to own durable persistence and RNG replay when this host is integrated.
- Original `MONSTERDIE220` → timed `KHARGRES` announcements route to actual supplied world/map recipients rather than rejecting remote-map broadcasts. No actual multiplayer transport is claimed.
- Original `PUSHTIMER` clears its target player's flag109 without mutating the owner or unrelated flags. Explicit supplied inactive flag records can be read/written without making them playing recipients. Unknown inactive write context rejects explicitly.
- Script Random and explicit monster-facing initialization share one validated authoritative RNG stream without mutating the shared simulation capability.
- Pending legacy combat/death/reset/warp/guild/effect bindings fail explicitly in this new host instead of inheriting experimental successful/no-op bodies. This is temporary quarantine, not implemented support or a completion metric.

## Source arity discrepancy (user-authorized correction)

`original-arity-discrepancies.json` records a static scan of104 monster hook roots and their117-script literal RunScript/Timer helper closure: six source scripts contain five-argument SpawnMonster calls while the include/catalog and server wrapper declare four arguments, and the original compiler `Compiler.cpp:2470-2474` requires an exact count. Under user authorization (2026-11-26) the surplus fifth literal is removed at execution time by the port-only correction (`game/monster-script-corrections.mjs`, manifest `game/monster-script-corrections.json`): the original private corpus stays byte-for-byte immutable, the native ABI stays strict four-argument, and each corrected script records both original and executed SHA-256 plus the exact removed literal.

Affected monster-family sources: `khargres2`, `summoner1`, `summoner2`, `summonerspawn`, `summonercopy`, `monsterdie254` (two calls). The same authorized correction extends to 66 additional non-monster corpus scripts (map/spawn) — 72 scripts / 162 call sites corpus-wide. The regression exercises the corrected `MONSTERDIE254` (strict four-argument ABI, both source hashes recorded) and the corrected spawn callers, which still reject missing world capabilities and preserve pending timer state. These sources now execute and are counted as working. The117-script closure excludes additional lifecycle/context dependencies; it is not a whole-game compatibility count.

## Fresh gates

- `npm test`:531 passed,0 failed. Log:`corrected-spawn-js.log`.
- `npm run test:maps`:2 passed. Log:`continuation-maps.log`.
- `node tools/exercise_scripts.mjs`:64 scenarios,39 unique unchanged sources,51 continue,13 stop,2787 corpus sources not behavior-verified,1 atomicity assertion. This is the existing foundation exercise, not coverage of the new117-script monster closure. Log:`continuation-scripts.log`.
- Read-only main `/api/health` on8091 returned200 with1520 maps and local persistence. No main gameplay request, deployment or save replacement was performed.

## Remaining work / resume point

1. Keep the whole-monster completion contract active. Do not add curated rosters or move to an unrelated feature.
2. Complete source native attack/magic/monster-to-player paths, generic death/status/equipment dependencies, map reset/warp and actual effect consumers; remove each temporary quarantine only with behavior tests and authoritative context integration.
3. Preserve live actor identity when original hooks modify map runtime arrays; verify callback-induced spawn/despawn/reset under the source combat transaction before wiring the server.
4. Retain per-map actors/targets/vacancy timing through the authoritative session/world lifecycle. Wire source cadence, original shared Parameter slots, timers and output publication into the real API rather than constructing a fresh execution context per hook.
5. Complete catalog/source-branch reconciliation, isolated8092 browser gameplay, durable failure/retry/RNG, real process replacement, save preservation and verified main rollout. None of those release checks is established by these prototype tests.

Relevant tests:`tests/monsters/original-hooks.test.mjs`, `tests/monsters/simulation.test.mjs`. The14 simulation tests and15 hook/context tests are component/contract tests, not29 playable features or full-script behavioral coverage.
