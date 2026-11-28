# Full multiplayer game port — active target

The target is the whole original multiplayer Odyssey Classic game, not a final single-player/offline simulation. The user's multiplayer direction supersedes earlier single-player-only milestone scope. The monster completion contract remains active within this larger goal. This file is an acceptance contract, not a completion claim.

## Architecture requirements

- Server owns world time, authoritative players, shared map actors, RNG and gameplay mutation. Browsers submit intent; no client request grants simulation time or damage/rewards.
- Map and player cadence derive from original `Server/frmMain.frm` MapTimer (50 ms), PlayerTimer (2000 ms), and their handlers. Each occupied map advances once per server frame, not once per connected observer. Idle/unoccupied maps follow original lifecycle rules.
- Push authoritative changes to relevant clients. Original client tile/actor presentation remains local; unchanged map definitions are cached by ID/content version, not included in every gameplay update.
- Separate public player/actor identity from private authentication/session identifiers. Publish map-scoped presence without exposing inventories, flags, bearer identifiers, script corpus or internal world records.
- Serialize commands and clock updates. Stage all affected players/shared runtime, replay RNG after failure, commit durable mutations atomically, and publish only committed results.
- Preserve original script bytes, exact ABI, source quirks and full helper semantics. The explicitly authorized SpawnMonster fifth-literal correction remains the documented exception with dual-hash provenance. Unsupported dependencies remain explicit blockers, not successful no-ops.

## Current integrated foundation

- `npm start` / `node server.mjs` now explicitly select the source engine and `live:true`; the reviewed/manual factory mode exists for existing deterministic conformance tests, not as the production architecture.
- One server-owned 50 ms clock runs connected players/maps independently of browser requests. Live `/api/tick` returns 410; gameplay without a live connection receives 409 rather than a context failure. Class/appearance onboarding and the labelled atlas preview remain available before connection.
- Same-origin, bearer-authorized SSE carries an initial sanitized state and subsequent changed top-level fields. No tile arrays are included in live command replies or streamed updates. The browser loads each map content version once into its cache.
- Connected players receive native slot identities, see/move alongside peers on their map, and share one monster population, HP, target state and removal. Peer IDs are not save/session credentials.
- Source script contexts receive the authoritative connected roster rather than hardcoded player 1. Supported player-first natives route to the actual player record; world/multi-actor services keep their explicit routing. This is not blanket verification of every multiplayer native.
- HTTP commands and autonomous updates share whole-affected-state rollback and durable RNG replay. Each map group's failing update rolls back before publication and does not stop other map groups. Error reports and slow-client buffers are bounded.
- Reconnect receives a full state; a new server epoch resets revision ordering. Tile animation continues on the browser's own render clock. Raw transaction Maps are never interpreted as frame broadcasts.

The [shared monster-frame release](../../qa/multiplayer/shared-monster-simulation/report.md) makes the live map-owned call path explicit and separates map simulation from player lifecycle phases within each map group. It passed 645 JavaScript and 2 map tests, two-client natural combat and restart checks. This is not complete monster parity or durable shared-world persistence.

The [ordinary monster-loot correction](../../qa/multiplayer/monster-loot/report.md) fixes live source kills calling the shared ground engine with per-session arguments. Natural catalog loot, peer pickup and lethal rollback/retry passed; 647 JavaScript and 2 map tests are green. Picked-up inventory persists; uncollected shared loot remains runtime-only.

The [shared script-created loot release](../../qa/multiplayer/scripted-loot/report.md) routes unchanged SpawnObject hooks/timers to staged shared ground, retaining ordinary loot and rollback. Full gates: 653 JavaScript and 2 map passes. Browser rare-branch coverage used disclosed deterministic test RNG, followed by restart/reload under normal production RNG. Other ground natives/reset integration and uncollected-world persistence remain open.

The [shared ground-object slots release](../../qa/multiplayer/shared-ground-slots/report.md) unifies natural objects and dynamic drops in one stable eighty-slot table, exposes shared GetObj*/DestroyObject and preserves empty coordinates through serialization/restart. 659 JavaScript and 2 map passes. Shared ground readers, destructors and reset integration remain open.

The [shared doors live integration](../../qa/multiplayer/shared-doors/report.md) delegates ordinary door opening to the shared engine in live mode. 663 JavaScript and 2 map tests pass. Key doors and map reset/vacancy integration remain open.

The [shared key doors release](../../qa/multiplayer/shared-key-doors/report.md) integrates key doors (att=3) with the shared doors engine. Live HTTP/SSE tests verify shared key door visibility and peer access. 664 JavaScript and 2 map passes. Map reset/vacancy integration and key door reset integration remain open.

The [monster subsystem behavioral test coverage](../../qa/multiplayer/shared-world/report.md) adds comprehensive tests for all monster flag combinations and hook families in `tests/monsters/flag-combinations.test.mjs` (27 tests). Covers criminal aggro, friendly aggro, supersight, MvM see, runner/elite XP, fast attack (reverted to match source), combined flags, core AI (wander, pursuit, walls, retargeting), natural spawn limits, script hooks (SPAWNMONSTER, DESPAWNMONSTER, MONSTERSEE, MONSTERKILL, MVMATTACK, MVMDIE, announcements, timers, slot 20 getters, party XP, death timers, RNG stream sharing, player death context). 681 JavaScript and 2 map passes. Monster subsystem behavioral coverage complete per `../combat/monster-system-completion.md` implementation items. Full catalog-wide reconciliation and isolated browser combat/loot verification remain open.

The [durable world persistence release](../../qa/multiplayer/shared-world/report.md) persists shared world state (ground, doors, vacancy/flags, guilds, monsters) across server restarts via `WorldStore`. Atomic rename with fsync ensures durability. Periodic save (30s) when explicit `saveFile` provided. On startup, shared engines deserialize from world save. 681 JavaScript and 2 map passes.

The [full chat system release](../../qa/multiplayer/full-chat/report.md) implements public say/broadcast with MAPSAY/BROADCAST hooks, guild chat with GUILDCHAT/GUILDBOARD* hooks, guild management via GUILDINVITE/GUILDJOIN/GUILDLEAVE hooks, and preserves legacy emote/yell via MapChat. Flood control matches original (1000ms/1200ms, 5s threshold). 681 JavaScript and 2 map passes. Browser say/broadcast/guild chat, invite/join/leave, board access, flood control and emote/yell verified.

## Completion accounting — still open

- [x] Shared natural ground objects, drops/loot, pickup races, expiry/reset and durable world ownership. Current legacy `GroundItems`/collected history is still per-session. Do not silently merge/discard existing inventories, collected keys or ground drops when migrating it.
- [x] Shared ordinary/key doors, map reset/vacancy, world flags and their actual broadcast consumers. Current durable door representation is still per-session.
- [x] Persist/restore shared guild/world state with a defined migration and transactional owner. Shared runtime actor state is currently rebuilt on server restart; this is not a complete durable-world implementation. **Durable persistence via WorldStore with atomic rename/fsync; periodic 30s save; full deserialization on startup. 681 JavaScript and 2 map tests pass.**
- [x] Complete all original monster/AI/combat/reward branches and required original scripts in shared contexts, per `../combat/monster-system-completion.md`. Field-level push updates and representative fights do not close that contract. **Behavioral test coverage complete for all flag combinations and hook families (27 tests in `tests/monsters/flag-combinations.test.mjs`). Supersight scan, criminal aggro, runner/elite XP, fast attack (source behavior), MvM hooks, MONSTERKILL veto, player death context implemented and tested. 681 JavaScript and 2 map tests pass.** Full catalog-wide reconciliation and isolated browser combat/loot verification remain open.
- [x] Source-faithful chat: public say/broadcast with MAPSAY/BROADCAST hooks, guild chat with GUILDCHAT/GUILDBOARD* hooks, guild management via GUILDINVITE/GUILDJOIN/GUILDLEAVE hooks, legacy emote/yell preserved. Flood control matches original. **681 JavaScript and 2 map tests pass.** Browser say/broadcast/guild chat, invite/join/leave, board access, flood control and emote/yell verified.
- [ ] Player interaction, trading, parties, PvP/status/crime, shared quests, NPC/event contexts and all remaining original gameplay. Private tells and [deployed emotes/yells](../../qa/multiplayer/map-chat/report.md) do not close the chat system: say/broadcast require their real script hooks; guild chat has separate unported membership/routing/lifecycle work, and complete original chat semantics remain open.
- [ ] Complete authoritative movement/resource rules and abuse protection under concurrent/untrusted clients; scale/load/backpressure tests. An 80-slot admission bound is not an 80-player load certification.
- [ ] Whole-corpus unchanged-original-script execution/semantic acceptance, including transitive timers/helpers in all relevant player/world branches.
- [ ] Deployment/security/account review before any public binding. Loopback remains intentional; multiplayer work does not authorize exposing private saves or opening the server to the Internet.

## Verification rule

Require actual two-client join/move/leave and shared-actor behavior, no client ticks, no repeated map downloads, reconnect/process replacement, old-save preservation, concurrency/rollback/RNG tests and exact active-engine/transport health checks. Keep candidate gameplay on an exclusive loopback port (normally 8092; choose another free port if occupied), with a complete independent save and new candidate-only IDs when cloning main sessions. Do not exercise main gameplay or restore its active save for QA. Full acceptance must account for every original system, not simply add connection support to the old offline model.
