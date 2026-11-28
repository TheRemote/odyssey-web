# Batch07 recovery — remaining native bindings and hook migration

> Batch08 explanatory note (historical report retained): the user confirms
> actively moving/testing MAIN during porting. Its live save changes below are
> expected user activity, not unexplained drift or a preservation failure. The
> former caveat is resolved by that explanation; hashes cannot provide perfect
> attribution. Future QA verifies exclusive candidate process/save/origin
> ownership and never compares/restores the live main save. The original wording
> below records what batch07 knew then, not a current unresolved blocker.

Status: original items2 and3 completed as bounded checkout/candidate work. No main rollout. Full original-script behavioral compatibility remains unfinished. The main live-save preservation caveat below is unresolved and is not hidden by the feature checklist.

## 1. Salvaged language work (not redone)

Recovery baseline freshly passed219/219. Existing18 batch07 operator regressions and interpreter implementation were retained; no operator rediscovery or interpreter rewrite. Earlier provider failure was not treated as a rollback. Original/compiler/corpus inputs remained read-only; no native blobs, configuration changes, extra worker, packages or unrelated gameplay features.

## 2. Nine real bounded native bindings — DONE

Programmatically ranked original126 unsupported natives by coverage natives[].scripts.length, filtering by status (there is no implemented Boolean). Exact original backlog rank/selection retained privately at .private/batch07/native-ranking.json (0600). Read unchanged getobj407/useobj56 first: powder needs existing HasObj/PlayerMessage plus correct Value argument; ring needs GetPlayerInvObject/SetItemSuffix.

New signatures, original usage counts and backlog ranks:

| Binding | Scripts | Rank |
| --- | ---: | ---: |
| StrCmp |972|2|
| GetPlayerDirection |356|7|
| StrCat |226|12|
| GetPlayerX |184|15|
| GetPlayerY |184|16|
| Str |144|17|
| GetPlayerInvObject |64|30|
| SetItemSuffix |35|38|
| InStr |4|85|

Real effects: case-insensitive ASCII VB Boolean comparison, ordered concatenation, signed decimal strings, 1-based substring position; authoritative position/facing getters; real unequipped bag slot lookup and suffix mutation. Original include signature and FunctionTable slot were traced to Server handlers and the inventory serializer/client opcode17 consumer; exact file:line citations in qa/history/scripting-semantics-hooks/source-notes.md and binding comments.

Fail-closed bounds remain: unknown ANSI locale/case mapping outside ASCII, unavailable or unsupported nonzero affix effects, foreign players/missing authoritative context, Byte overflow. Empty/out-of-range/equipped original Inv slots and ineligible object types follow the handler's genuine conditional no-change paths, not fabricated successful capability stubs. Nonzero affix effects require the actual Affixes catalog/capability. Types7/10 nonzero effects remain unsupported. Higher-use warp/user/door/flag APIs were deferred because required lifecycle/identity/persisted context is not fully available.

Five new native test groups initially failed5/5 (qa/history/scripting-semantics-hooks/red-natives.log), then passed. Additional shared HasObj validation preserves the retired powder fallback's rejection of impossible equipped currency/ammo stacks; RED evidence qa/history/scripting-semantics-hooks/red-powder-context.log. No new saved fields.

## 3. GETOBJ407 + USEOBJ56 unchanged-source migration — DONE

Both hooks now run through the generic interpreter; both manual translations were retired only after direct unchanged-source dependency execution passed. Policy exporter regenerates matching provenance-only metadata with empty translations. The adapter passes powder Value as Main's second argument, preserves owned bag aliases for ring mutation, rejects foreign/extra authority and invalid Value, and reports unsupported runtime errors explicitly.

Regression evidence:

- Runtime-spy RED showed0 generic invocations before migration; qa/history/scripting-semantics-hooks/red-hooks.log.
- Ring original20-slot scan clears every unequipped matching ring's suffix, preserves equipped rings/prefixes; eligible equipment succeeds and class/level denial leaves state unchanged.
- Powder over-cap path warns but CONTINUES (default Main0); no invented cap denial. Invalid input/context denies atomically.
- Instruction-budget failure does not leak mutation through external item aliases.
- Real HTTP forced durable rename failures roll back ring suffix/equipment and powder inventory/ground-removal state; successful retries and server replacement preserve acknowledged results. Test-only affix fixtures are clearly labelled, never candidate grants.

### Isolated candidate browser and process replacement

- Initial candidate PID155360 on8092 loaded an exclusive COMPLETE byte-identical copy of .saves/batch06-candidate.json. No class/level/XP/item edits to candidate save. Existing legitimate level15 Rogue and earned gear/reagents were recovered privately.
- Original UI ring Unequip/Equip acknowledged equipment changes; existing suffix0 stayed0 (not claimed as newly earned nonzero-affix clearing). Original powder Drop1/Pick up changed4->3->4. Actual keyboard Left moved678(5,5)->(4,5); original art resources loaded, no rendering changes or screenshot needed.
- Actual process replacement155360->156483 followed by ordinary location.reload(), WITHOUT changing browser storage, automatically resumed identical position/vitals/inventory/character/map. Ring action succeeded again after replacement. Evidence qa/history/scripting-semantics-hooks/browser-before-restart.json and qa/history/scripting-semantics-hooks/browser-restart.json.
- Final defensive HasObj validation was additionally exercised on candidate PID158728 through original powder Drop/Pick up controls. Browser harness had lost its context and returned about:blank before this last check, so private earned-session recovery was used and is NOT counted as another automatic resume. Evidence qa/history/scripting-semantics-hooks/browser-final.json. No invented grants or grinding.
- Browser errors0 in action checks. Five candidate private paths returned404 (corpus, ranking, candidate save, runtime module, CSV).
- All11 original candidate session IDs preserved;10 unrelated original gameplay states equal after excluding touched/lastMove metadata. Final13 sessions include two extra empty QA explorers from initial startup/context recovery; existing sessions were not replaced or erased. qa/history/scripting-semantics-hooks/session-preservation.json.
- Every owned candidate PID was verified by cwd/cmdline before signaling. Final candidate158728 stopped;8092 has no listener. No rollout.

## Final gates

- node --test tests/ ->227/227 pass,0 failures (recovery baseline219).
- npm run test:maps ->2/2 pass; all1520 map round trips.
- node tools/audit_scripts.mjs ->2826 collected/lexed/parsed,0 diagnostics;145 used natives,28 implemented/117 unsupported.
- node tools/exercise_scripts.mjs ->10 deterministic scenarios,8 distinct unchanged sources,8 Continue/2 Stop,2818 corpus sources NOT behavior-verified. Eight sources: USEOBJ1, GETOBJ7, getobj48, energyration, ration, restore, getobj407, useobj56. Five migrated gameplay entry hooks plus two helpers; restore remains test-only context.
- Exact logs qa/batch07-final-{js,maps,audit,exercise}.log. Expected EISDIR messages are deliberate durable-failure injections.
- README/ROADMAP updated with verified bounded results; scripting skill records signature/FunctionTable tracing and bag-vs-equipped rules, not a claim of full parity.

## Main frozen-process status and unresolved save caveat

Main http://127.0.0.1:8091 remains original PID41897, cwd /home/james/odyssey-web, node server.mjs; final health200,1520 maps/local persistence. It was never restarted, deployed, signaled or given gameplay actions by this recovery. No tool wrote or restored .saves/sessions.json. Main still has19 sessions.

Read-only hash checks nonetheless show main's live save changed between pre-candidate and final checks, and changed again between later checks. The cause is not established; other live activity is possible but unproven. A hash alone cannot distinguish touched timestamps from gameplay drift, and no complete fresh starting snapshot was retained, so byte-identical main-save/gameplay preservation cannot be claimed. The live file was deliberately NOT restored or altered. Private start/end hashes and sanitized preservation report retain the observation. This remains an explicit verification limitation, not a claimed successful preservation gate.

## Exact unfinished scope

No requested binding/migration implementation or candidate action/restart task remains. Main live-save byte/state preservation verification is unresolved as above. Universal compatibility remains far from complete:117 used native APIs explicitly unsupported,2818 sources lack behavior assertions, additional modules still contain temporary translations, non-ASCII ANSI semantics and unsupported modifier effects are closed, and timer lifecycle/multiplayer/world/account/guild/party contexts remain unavailable. Parse2826/2826 does not establish those scripts run correctly. Main rollout was not requested and was not performed.
