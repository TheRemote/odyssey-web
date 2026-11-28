# Batch07 progress (recovery point)

## Gates verified (2026-11-25, after If/Else+SELECT fall-through fix)
- node --test tests/ -> 219/219 pass (201 pre-batch07 + 18 operator tests)
- npm run test:maps -> 2/2 OK
- node tools/audit_scripts.mjs -> 2826 collected/lexed/parsed, 0 diagnostics, natives 145 used/19 impl/126 unsupported
- node tools/exercise_scripts.mjs -> 7 scenarios / 6 unchanged sources (5 continue / 2 stop)
- main 8091 PID 41897 FROZEN (pre-batch06 build); candidate 8092 down; 8080 unrelated

## Checklist
- [x] 1. Operator/semantics completion from MBSC compiler evidence (TDD RED->GREEN per family)
- [x] 2. Native backlog bindings (nine bounded evidence-backed bindings)
- [x] 3. GETOBJ407 + USEOBJ56 generic migration, atomic rollback, candidate browser/restart (main live-save drift disclosed below)

## Status: deliverable 1 DONE (2026-11-25)
Tests: tests/scripting/operator-semantics.test.mjs (18 tests, synthetic fixtures + corpus
lines; citations in qa/history/scripting-semantics-hooks/source-notes.md). RED log: qa/history/scripting-semantics-hooks/red-operators.log
(first iteration) and qa/history/scripting-semantics-hooks/red-fallthrough.log (fall-through regression).
Implemented in game/script-language.mjs (operator tiers/precedence, $ ! symbols,
STEP rejected, NEXT var ignored, SELECT CASE two-keyword syntax) and
game/script-runtime.mjs (wrap32, /, %, &, |, $, NOT, unary -, ^ constant-fold,
string concat/cmp, STRING locals init "", GOTO/labels flat-PC, local CONST,
right-operand-first eval, right-to-left call args, FOR no pre-check with
static EXIT binding, IF/ELSE + SELECT CASE end-jumps).

Regression found and fixed 2026-11-25 (this session): the flat-PC rewrite had
dropped the branch end-jumps, so If/Else fell through the taken branch into the
other branch and SELECT CASE case bodies fell into the next case (and a
non-matching SELECT executed case 1). Fixed with explicit 'jump' IR items:
if-emit jumps over the untaken branch (IfCondition, Definitions.cpp:285-314);
each SELECT case body jumps to the endselect label (CaseStatement/EndSelect,
Definitions.cpp:1439-1520); non-match jumps to end (executes nothing). This
un-broke batch06-hooks Wine/ration (GETOBJ7 cap denial). RED log kept:
qa/history/scripting-semantics-hooks/red-fallthrough.log.

SEMANTICS CORRECTION (earlier note was wrong): % runtime codegen is
XOR EDX,EDX + IDIV (Definitions.cpp:262-283) — the dividend is ZERO-extended,
so the remainder is 0..|divisor|-1 (unsigned dividend); only the compile-time
C fold (Val1%Val2, :256-260) is dividend-sign. Both paths are tested in
script-batch07-operators.test.mjs (constant '-7 % 3' = -1 vs runtime x=-7,y=3
= 0). INT_MIN % -1 = 0 on both paths; quotient overflow is an IDIV #DE error.

## Recovery checkpoints (latest first)
FINAL: requested items2/3 implemented and candidate-verified. Final report:
qa/history/scripting-semantics-hooks/report.md. Latest candidate158728 ran final malformed-context guard
and original powder UI4->3->4, errors0, then verified/stopped;8092 no listener.
Harness lost its context before that extra check; private earned-token recovery
was explicitly NOT counted as automatic resume (earlier155360->156483 true
automatic resume evidence remains valid). Original11 candidate sessions all
preserved,10 unrelated gameplay states unchanged excluding touched/lastMove;
final13 includes two extra empty QA explorers. Final full227/227, maps2/2,
audit2826 parsed/0 diagnostics,28 implemented/117 unsupported, exercise10
scenarios/8 sources/2818 unverified. Logs qa/batch07-final-*.log.
Main41897 frozen/not signaled/not deployed, health200; main live save still19
sessions but hashes continue changing. Cause unestablished; no main write or
restore by recovery, byte/gameplay preservation cannot be certified without a
fresh complete starting snapshot. This verification limitation remains OPEN.
No additional implementation work scheduled; no worker/candidate left running.

Final malformed-context seam: generic HasObj now rejects impossible equipped
currency/ammo stacks, preserving the retired powder fallback's fail-closed
behavior. Regression RED true!=false retained qa/history/scripting-semantics-hooks/red-powder-context.log;
shared native fix covers both type6 and11, not a new per-hook translation.
Final gates227/227 Node,2/2 maps,2826 parsed/0 diagnostics,28 implemented/
117 unsupported,10 scenarios/8 original sources pass in qa/batch07-final-*.log.
NEXT: brief final candidate check of this tightened validation, stop candidate,
write final report (no main rollout). README/ROADMAP and skill reflect only
verified bounded behavior; main save drift remains explicitly unresolved.

Restart checkpoint: actual candidate155360->156483; ordinary location.reload()
with NO token rewrite automatically resumed identical state/inventory/character/
mapId. Original ring Unequip->Equip reran successfully AFTER replacement.
Five private paths404; browser errors0. qa/history/scripting-semantics-hooks/browser-restart.json.
Candidate156483 verified then stopped;8092 no listener. Main41897 still alive,
health200/1520 maps. Full suite and maps rerun to checkpoint logs.
IMPORTANT: read-only final main-save hash check differs from hash captured before
candidate launch. No tool wrote .saves/sessions.json, main was never restarted
or signaled; do NOT restore live saves. Investigate bounded read-only metadata
and disclose drift rather than claiming unchanged main-save bytes. Candidate
unrelated-session comparisons completed before this assertion without failure.

Browser checkpoint: candidate PID155360 on8092 started with COMPLETE exclusive
byte-identical batch06 save copy. Legitimate level15 Rogue recovered privately
(initial startup raced token recovery and created an extra empty explorer;
correct recovery then succeeded; not counted as automatic resume).
Original UI ring Unequip->Equip acknowledged; existing suffix0 stayed0 (not
claimed fresh affix acquisition). Powder original UI Drop1 changed4->3, Pick up
changed3->4 via migrated GET hook. Keyboard Left678(5,5)->(4,5) observed;
four original art resources loaded with nonzero decoded bytes; no rendering
changes or screenshot requested. Browser errors0. Sanitized evidence:
qa/history/scripting-semantics-hooks/browser-before-restart.json. Fresh full227/227 + maps2/2 gates pass.
Verified PID/cwd then stopped candidate155360 only for replacement; main
health200/1520 maps unchanged. NEXT: restart8092 same save, ordinary browser
reload WITHOUT token changes; assert automatic resume and rerun hook, stop.

Hook checkpoint: GETOBJ407 and USEOBJ56 now invoke unchanged generic sources;
manual translations removed only after direct runtime dependency tests passed.
Adapter spy RED (0 runtime calls) retained qa/history/scripting-semantics-hooks/red-hooks.log; GREEN
node --test tests/227/227, npm run test:maps2/2. Real HTTP forced durable rename
failure rolls back ring suffix/equipment and powder bag/ground removal; successful
retry persists after server replacement. Denial/class/level/malformed/authority
and instruction-budget alias rollback pass. Policy exporter matches generated
metadata; no executable manual programs remain in script-hooks.mjs.
Audit2826/2826 parsed,0 diagnostics,28/145 natives implemented,117 unsupported.
Exercise10 scenarios/8 unchanged sources,8 Continue/2 Stop,2818 unverified.
Original126-native rank and9 selections retained .private/batch07/native-ranking.json.
NEXT: copy complete batch06 candidate save unchanged (exclusive nonoverwrite),
candidate8092 browser ring unequip/equip and powder drop/pickup if practical,
real process replacement and same-origin automatic resume, stop candidate.

Native checkpoint: nine new corpus-used bindings verified; node --test tests/
224/224, npm run test:maps2/2. Audit2826 parsed/0 diagnostics;145 used,
28 implemented/117 unsupported. Exercise still7 scenarios/6 sources (migration
coverage extension next). RED5/5 recorded qa/history/scripting-semantics-hooks/red-natives.log; GREEN
qa/history/scripting-semantics-hooks/natives-full.log. StrCmp/StrCat/Str/InStr, X/Y/Direction,
GetPlayerInvObject/SetItemSuffix implemented. ASCII-only case mapping and
supported affix effects only; unavailable foreign-player/context fails closed.
Manual hooks deliberately retained pending adapter/HTTP rollback proof.

Recovery discovery (baseline freshly 219/219; main HTTP200, PID41897 unchanged):
unchanged GETOBJ407 requires HasObj + PlayerMessage (already bound) and its
second Main argument Value (currently missing at the hook boundary).
Unchanged USEOBJ56 requires GetPlayerInvObject + SetItemSuffix; scans slots1..20.
Next implementation: source-trace and RED/GREEN these two inventory bindings,
then bounded high-use StrCmp(972), StrCat(226), Str(144) and position getters
(Direction356, X184, Y184) if authoritative fields match original semantics.
Rank was computed from coverage natives filtered by unsupported status, sorted
by scripts.length (not nonexistent implemented field). Higher context-dependent
PlayerWarp1237/GetPlayerUser842/OpenDoor445/flags remain deferred, explicit errors.
No interpreter rewrite; preserve manual fallback until migration regressions pass.

1. Rank the 126 unsupported natives by corpus usage from
   .private/batch06/coverage.json (natives[].scripts) + mbsc.inc signatures.
2. Choose the bounded set where mbsc.inc + Server handlers + session state
   fully determine semantics; TDD RED tests tests/scripting/natives/strings-position-inventory.test.mjs;
   implement bindings in game/ (real state effects, explicit errors otherwise).
3. Deliverable 3: GETOBJ407/USEOBJ56 migration (read corpus rows first).

## Rules reminder
- RED->GREEN at each seam; keep RED logs in qa/history/scripting-semantics-hooks/.log
- Unknown behavior stays explicit error; no fabricated success
- Candidate: copy .saves/batch06-candidate.json -> .saves/batch07-candidate.json (byte-identical), port 8092, SAVE_FILE only, stop at end
- Main 41897 untouched; verify PID/cwd before+after
- Private outputs 0600 under .private/batch07/
