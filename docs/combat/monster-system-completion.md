# Monster subsystem completion milestone

## Goal and priority

Finish the original monster subsystem as a system, not a succession of hand-picked map releases. Keep this milestone active before starting unrelated statuses, NPC features or presentation work unless the user changes priority.

This is an acceptance contract, not an implementation-complete report. Main now runs the explicitly selected source engine; see [deployment evidence and limits](../../qa/combat/monster-system/deployment.md). The older reviewed encounter implementation remains the default for `npm start`, but is not the engine selected by the deployed main process. Neither the earlier bounded encounters nor the current source-engine deployment establishes whole-subsystem completion.

Safety gates may quarantine unfinished behavior during development. Adding entries to those gates is not completion, and removing them without implementing their dependencies is not a solution.

## Implementation checkpoint

The source-wide component work is recorded in [the historical component checkpoint](../../qa/combat/monster-system/script-context-checkpoint.md). Current [live-world foundation evidence](../../qa/multiplayer/live-world/report.md) records 539 JS passes, 2 map passes, isolated two-client push/shared-actor behavior and deployment. Neither those totals nor this foundational rollout closes any whole-subsystem completion box below. The broader target is the [full multiplayer game port](../multiplayer/full-game-port.md), not an offline single-player simulation.

The monster-family RunScript/Timer closure contains six authored sources with five-argument SpawnMonster calls against the four-argument include/server/compiler contract (`Compiler.cpp:2470-2474` requires an exact count): `khargres2`, `summoner1`, `summoner2`, `summonerspawn`, `summonercopy`, `monsterdie254` (two calls). Under user authorization (2026-11-26) the surplus fifth literal is removed at execution time by the port-only correction (`game/monsters/script-corrections.mjs`, manifest `game/monster-script-corrections.json`): the native ABI stays strict four-argument, the original private corpus stays byte-for-byte immutable, and each corrected script records both original and executed SHA-256 plus the exact removed literal. These sources now execute with valid four-argument calls and are counted as working in the completion accounting. The same authorized correction extends to 66 additional non-monster corpus scripts (map/spawn) — 72 scripts / 162 call sites corpus-wide. The original discrepancy manifest ([`original-arity-discrepancies.json`](../../qa/combat/monster-system/original-arity-discrepancies.json)) is retained for provenance and superseded for execution by the correction manifest.

## Completion criteria

- [ ] **Data-driven coverage:** all valid original monster definitions and original map spawn data feed the engine without hand-maintained map/species enablement lists. Preserve source-invalid references explicitly; never manufacture missing definitions or silently rewrite source data.
- [ ] **Full spawning:** original natural definition pairs and timers, reset/double-spawn flags, natural instance limits, the full explicitly spawned instance range, script-created/despawned monsters, and identity/occupancy semantics. Natural and explicit spawning must not be conflated.
- [ ] **Map lifecycle:** correct join/part behavior, target cleanup, vacancy/reset timers and source restart behavior. Do not replace this with unconditional per-session encounter deletion/recreation and call it native parity.
- [ ] **All original AI behaviors:** normal wandering/pursuit, friendly and criminal-status acquisition rules, supersight/retargeting, runner and fast-attack flags, target validity/loss, player versus monster targets, and monster-versus-monster combat. Preserve original distance conversions, RNG order, timing boundaries and quirks rather than substituting improved AI.
- [ ] **Combat closure:** player melee/projectiles, monster attacks, mitigation, equipment wear/destruction, retaliation, lethal branches and the player status/death dependencies actually required by monsters. Remove temporary restrictions only when the corresponding behavior is implemented and tested.
- [ ] **Rewards and cleanup:** original ordinary/elite XP branches, one-slot loot selection including empty slots, gear/value normalization, source modifiers/expiry/capacity, death hooks, removal and replenishment. Preserve source differences between player kills and monster-versus-monster kills.
- [ ] **Original script integration:** required attack/notice/kill/death/MvM hooks and their transitive helpers execute with original syntax, unchanged-source provenance and correct authoritative context. Implement the required native/context dependencies; successful no-ops, ignored hooks or a translation for a few named monsters do not establish completion.
- [ ] **Generic presentation and authority:** original monster sprites, movement/attack events and UI work for the data-driven population. HTTP clients cannot choose monster state, damage, rewards, spawn rules or RNG.
- [ ] **Verification and release:** behavioral tests for every distinct source branch/flag and affected hook family, catalog-wide coverage reconciliation, regression gates, isolated browser combat/loot, durable failure/retry, genuine process restart, save preservation and verified deployment. Counts of registered definitions or passing selected encounters are not a completion metric.

## Dependency rule

Monster-required script, status, death and world-context work is part of this milestone, not a reason to move to unrelated features or permanently exclude bosses/scripted creatures. When a genuinely unavailable dependency blocks progress, name the exact source path and behavior, retain an explicit incomplete status and resolve or report the blocker. Do not silently shrink the acceptance criteria or call blocked monsters implemented.

This does not equate monster completion with completed accounts or multiplayer transport. Any original monster behavior requiring shared player/map context must have its required authoritative context implemented and verified, or remain a clearly identified blocker to the monster-completion claim.

## Authoritative starting points

- `Server/modMonsters.bas`: AI cadence, target acquisition/retargeting, pursuit, attacks and MvM hooks.
- `Server/modServer.bas`: map loading/reset/vacancy, natural/explicit spawning, occupancy, objects, XP and death dependencies.
- `Server/modMovement.bas`: moving-player notice and acquisition.
- `Server/modProcess.bas`: player attacks, source validation, damage/rewards and hook ordering.
- `DirectXClient/modProcess.bas` and `modOdyssey.bas`: monster packets, identities, sprites and presentation timing.
- `docs/reference/combat-source-notes.md`: existing audit anchors and declared deviations; distinguish historical implemented slices from full parity.

Original source/databases stay read-only. Keep private script bodies and session identifiers private. Continue source-first RED/GREEN work in the foreground, using an isolated candidate and preserving the user's live main save.
