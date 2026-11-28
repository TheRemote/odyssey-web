# Batch08 — bounded original scripting compatibility

Status: all three requested bounded deliverables completed in checkout and isolated candidate. NO rollout. Main8091/PID41897 remains frozen batch05. Full unchanged-original compatibility remains unfinished.

## 1. Genuine native bindings

Ranked117 unsupported used natives by original corpus script usage, status-prefix filtered. Private immutable initial ranking: .private/batch08/native-ranking.json. Selected dependencies AFTER reading exact spell and adapter:

- TakeObj:259 source users, unsupported rank7. Include/FunctionTable47 -> real first ascending unequipped bag slot, physical one-item removal or types6/11 stack subtraction, insufficient stack returns0 unchanged, exact exhaustion removes slot. No grants or success mocks.
- CreatePlayerFloatText:94 source users, rank17. Include/FunctionTable119 -> authoritative map/X/Y, text and color modulo16; transactional output delivered to real client renderer only after durable commit. It is single-player output, NOT multiplayer broadcast.

Success, insufficient/absent inventory, malformed values/slots, foreign player/map, missing position, ANSI restrictions, invalid amount/color and late-error alias rollback covered. Negative/zero TakeObj amount explicitly errors rather than reproducing original stack-creation bugs. Existing non-ASCII case mapping/modifier restrictions unchanged. No new saved fields.

Source/implementation evidence: qa/history/scripting-food-spell/source-notes.md, qa/history/scripting-food-spell/source-anchors.json; game/script-runtime.mjs:69 and :102. RED logs retained for TakeObj (3 failures), float text (1), migration spy (0 invocations before migration), renderer module. Final tests include tests/scripting/natives/item-consumption-float-text.test.mjs:11-49.

## 2. Unchanged-source behavioral coverage

node tools/exercise_scripts.mjs now asserts25 scenarios /12 distinct unchanged sources (previous10/8). Newly asserted real sources: spell255, resetpots, useobj477, getobj257. All nine food priority branches, exact healing/text/color, no-food Exit Sub, physical/stack While caps, position/facing gate, Stop with actual prior mutation, nested existing ration/energyration parameters and loop-budget atomicity are observable assertions, not parse counts.

The synthetic RunScript2 driver executes the exact unchanged resetpots helper, checks shared parameters [1,77,34,56,0,0] and rollback after helper effects. Driver is explicitly test-only and excluded from real-source counts. resetpots's real joingame caller remains blocked by unavailable account/flag/warp/lifecycle dependencies; no lifecycle migration is claimed. useobj477/getobj257 also remain test-only, not newly enabled game hooks.

Output provenance: audit/exercise retain their existing .private/batch06 and qa/batch06 generated destinations. qa/history/scripting-food-spell/coverage-summary.json and qa/history/scripting-food-spell/execution-summary.json are sanitized final snapshots; historical batch06/07 report claims remain historical. Source text is unchanged/private; synthetic/native/render fixtures do not inflate real-source counts.

## 3. SPELL255 migration and durable/UI evidence

Existing supported Use Health Pot now executes original spell255 via the generic runtime (game/spells.mjs:35). Manual priority/amount program removed. Runtime owns selection, TakeObj, HP addition/clamping and float-text emission. Adapter retains living/class/level/cooldown/valid-food safeguards and stages the ENTIRE context until interpretation AND adapter validation succeed. Malformed/equipped food, wrong player, runtime budget error and no-food denial leave owned state/aliases unchanged. No-food source message is preserved; no cooldown or consumption on denial.

Real HTTP forced durable rename failure returns500 without publishing float text, consuming food or advancing cooldown; retry succeeds, unrelated session remains equal, real server replacement reloads acknowledged state. tests/persistence/food-spell-atomicity.test.mjs:9 and existing batch03 atomic test pass. Synthetic test foods are labelled fixtures, never candidate grants.

SPELL175 was rejected early as a migration target because flags/warp/SpellCooldown/lifecycle context is unavailable; SPELL255 was selected instead. No fabricated defaults, progression or grants.

### Isolated candidate/browser

- Exclusive complete unchanged copy of latest legitimate .saves/batch07-candidate.json into fresh .saves/batch08-candidate.json; COPYFILE_EXCL, byte equality checked between stopped candidate copies only. Initial private non-overwriting backup retained0600. Existing earned Rogue/gear reused without edits to levels/items/character. No main save/token reused.
- Verified PID164533 cwd /home/james/odyssey-web, PORT8092 and exact candidate SAVE_FILE before browser actions. Separate batch08 browser session, origin http://127.0.0.1:8092 only. Initial private earned-token recovery is labelled recovery, NOT automatic resume.
- Original Cast Use Health Pot with no food gave source denial. Original exploration atlas jump692 (explicit exploration-only), directional movement and Pick up acquired real Sushi at(4,9). Cast button consumed that item17->16 total items at full60HP; HP stayed60 by source clamp, not claimed as a measured6HP increase. No grinding/grants. A blocked move was observed during navigation.
- Explicit ownership-checked stop164533 then replacement165278. Ordinary location.reload() without any browser-token/storage rewriting automatically resumed identical state/inventory/character/map. Full target saved gameplay including equipment, collected keys and cooldowns also compares equal across replacement after excluding touched/lastMove. qa/batch08-browser-{before-restart,restart,final}.json.
- Original opcode112 client discards single-character strings (Len(St)>4); Sushi native output "6" therefore intentionally does NOT draw. New canvas renderer preserves this quirk, max20, QB colors and38-frame rise using web26ms cadence. Original font/frame timing parity is NOT claimed. Separate clearly labelled synthetic canvas renders green "20" with shadow, visually inspected in qa/history/scripting-food-spell/synthetic-render.png; this is NOT an earned item, gameplay action or corpus execution count.
- Post-restart original no-food denial again preserved state/inventory. Error/unhandled-rejection listeners observed0 during that final denial/polling window only; full earlier browser history was not instrumented. Original four artwork resources and new renderer module loaded. Five private-route probes all404.
- All13 original candidate IDs preserved;12 unrelated gameplay states equal excluding touched/lastMove. Final14 includes one extra empty explorer from first isolated browser startup. qa/history/scripting-food-spell/session-preservation.json. No preexisting candidate progress erased.
- Replacement165278 was already exited by SIGTERM when a later final health probe ran (ECONNREFUSED; signal origin not established). It exited AFTER recorded successful restart/UI checks. This was not treated as a rollback or main-save issue. Final verification used owned candidate167288 with the same candidate save, confirmed health200/new renderer200, then explicitly stopped it with ownership checks. All candidate PIDs now absent;8092 no listener.

## Final gates (fresh)

- node --test tests/ ->237/237 pass,0 failures (fresh baseline227/227).
- npm run test:maps ->2/2 pass, all1520 map round trips.
- node tools/audit_scripts.mjs ->2826 collected/lexed/parsed,0 diagnostics;145 used native APIs,30 implemented/115 explicitly unsupported.
- node tools/exercise_scripts.mjs ->25 reference scenarios,12 distinct unchanged sources,20 Continue/5 Stop,1 additional error-atomicity assertion;2814 corpus sources NOT behavior-verified.
- Six gameplay entry hooks migrated in checkout, plus existing two ration helpers. restore/resetpots/useobj477/getobj257 remain reference-only contexts.
- Logs qa/batch08-final-{js,maps,audit,exercise}.log. EISDIR lines are expected durable-failure injections, not unhandled test failures.

## Main and remaining boundaries

Main http://127.0.0.1:8091 remains PID41897, cwd /home/james/odyssey-web, node server.mjs, original SAVE_FILE .saves/sessions.json. Final health200; served app does NOT import FloatTexts and new module route404, whereas candidate had import/module200. qa/history/scripting-food-spell/deployment-isolation.json. No main gameplay QA, signal, restart, rollout, save modification or restoration. User actively plays/tests main: its live save changes are expected, not drift blockers; no hash-based attribution claim. ROADMAP/README corrected; explanatory note preserves batch07 report provenance.

No requested bounded item remains unfinished. Universal compatibility is still outstanding:115 unsupported APIs,2814 sources without behavior assertions, other manual translations, account/world/guild/party/multiplayer/timer lifecycle contexts and ANSI/modifier restrictions. Parse completeness is not behavioral parity. No config/dependency/provider/profile changes, new worker or original native execution. No git metadata exists here, so no git diff/commit was available or performed.
