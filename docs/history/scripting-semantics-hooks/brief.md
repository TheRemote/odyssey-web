# Batch07 — scripting semantics completion, native backlog, remaining hook migration

User requires a syntax-compatible scripting port (docs/scripting/compatibility-requirements.md).
Batch06 foundation plus six-syntax-blocker resolution via supplied MBSC compiler
C++ is complete (qa/history/scripting-runtime/report.md, qa/scripting/mbsc-reference-notes.md). This batch
continues the same target: ALL existing scripts must ultimately run correctly
UNCHANGED. Work ONLY on generic script compatibility, not gameplay slices. One
integration owner; no other writer active.

## Environment and invariants

Project /home/james/odyssey-web. Original /home/james/Downloads/OdysseyClassic-master
STRICTLY READ ONLY incl server.dat and sources. MBSC compiler source
/home/james/Downloads/mbsc_source is STRICTLY READ-ONLY reference; never execute
bundled mbsc.exe, DLLs or native blobs on host. Private data input read-only; no
accounts/scripts/source/bytecode exposed to static HTTP. Load skill
odyssey-classic-port (references scripting-foundations, browser-exploration) and
TDD/systematic-debugging skills as relevant. No npm deps, Python stdlib, Node v26.
Not a git repository unless actually needed. No unnecessary installs or
config/model/provider changes.

Current acceptance gates (verify first; do not re-derive): node --test tests/
-> 201/201 pass; npm run test:maps -> 2/2; node tools/audit_scripts.mjs ->
2826 collected/lexed/parsed, 0 diagnostics, natives 145 used/19 implemented/
126 unsupported; node tools/exercise_scripts.mjs -> 7 scenarios/6 unchanged
sources. Main http://127.0.0.1:8091 owned PID41897 (node server.mjs, cwd
project) stays FROZEN on its pre-batch06 build; candidate port 8092 stopped;
8080 unrelated. .saves/sessions.json is main's live save; one session drifted
from the pre-batch06 backup (index1 map119(5,4)->map118(7,11), recorded in
qa/scripting/mbsc-reference-notes.md) — do NOT restore or edit main saves.

## Three deliverables (bounded ~240 tool turns; checkpoint after each)

1. OPERATOR/SEMANTICS COMPLETION from compiler evidence. Mine MBSC C++
   (EVAL.C, INSNS*.C/INSNSI.H, Definitions.cpp, ASSEMBLE.C, FLOAT.C, LABELS.C,
   MACROS.C) for codegen of the currently fail-closed set: signed division /,
   MOD/%, bitwise AND/OR/XOR, unary NOT, GOTO/labels, local CONST, string
   concatenation and comparison, uninitialized STRING locals, signed overflow
   (wrap vs trap), and numeric/string coercion in comparisons/assignments. TDD
   RED->GREEN per operator family: conformance fixtures (labelled test-only)
   with expected values read from compiler source and file:line citations, plus
   real corpus lines where a construct appears. Keep fail-closed for whatever
   the compiler does NOT evidence; record precise gaps. Never guess VB6/Basic
   intuition where the compiler differs. Update runtime error wording so
   remaining gaps are explicit.
2. NATIVE BACKLOG BINDINGS (genuine, evidence-backed). Rank the 126
   unsupported natives by corpus usage from qa/scripting/coverage-summary.json
   nativeStatus. Implement the next highest-usage bounded set where mbsc.inc
   signature + original Server handlers (read-only) + authoritative session
   state fully determine semantics; each with real state effects and reference
   tests (success + fail-closed edges). No success no-ops/mocks; unknown stays
   an explicit error. Refresh implemented count via node tools/audit_scripts.mjs.
3. REMAINING HOOK MIGRATION. Route the two remaining manual translations
   (GETOBJ407, USEOBJ56 in game/script-hooks.mjs) through the generic runtime
   using UNCHANGED source with stateful reference tests (success + denial +
   atomic rollback under forced durable save failure); retire the manual
   translations only after those tests pass. If their source needs an item-2
   binding, implement that binding first and note the dependency. Real-browser
   candidate verification: one migrated hook action via original UI on
   candidate 8092, assert actual state change; no screenshot unless rendering
   changes.

## Safety and integration acceptance

TDD RED->GREEN at each new seam; keep RED logs. Unknown operator/coercion/
overflow/native behavior throws explicit compatibility errors until evidenced —
never fabricated success. Scripts stay original text; corpus SHA256 provenance
tests must stay green. Interpreter only game-capability bindings; no
FS/process/network/credentials to scripts. No new persisted save fields;
old-save byte-unchanged load and malformed-save no-overwrite tests stay green.
Private outputs 0600 under .private/batch07/, outside public routes.

Candidate: copy COMPLETE .saves/batch06-candidate.json unchanged to private
.saves/batch07-candidate.json; never edit class/level/XP/items; run candidate
on 8092 with that SAVE_FILE only. Real browser: original artwork, movement,
migrated-hook action, explicit state assertions. Candidate process restart
auto-resume + runtime availability after restart. Stop candidate at end.

No rollout: main41897 stays frozen untouched; verify owned PID/cwd before and
after; all main sessions preserved; candidate evidence only. Do not stop main
unless required; if ever required, restore byte-identical saves first.

Checkpoints: maintain qa/history/scripting-semantics-hooks/progress.md (three-item checklist, exact
commands/results, next step) after EVERY deliverable — that file is the
recovery point if context/provider fails; a resuming session reads it and this
brief, does not replay from scratch. Source contracts with file:line citations
in qa/history/scripting-semantics-hooks/source-notes.md. Final qa/history/scripting-semantics-hooks/report.md states what works vs
parse-only vs unsupported precisely, separates salvaged vs new work, lists
exact remaining work toward ALL scripts. Full node --test tests/ +
npm run test:maps at each checkpoint and final. Update README/ROADMAP and the
skill (skill_manage patch, do not rewrite whole skill) at the end.

Budget: ~240 tool turns. If near exhaustion, checkpoint
qa/history/scripting-semantics-hooks/progress.md with exact coverage and leave main healthy; honest
partial milestone beats fabricated compatibility. No unbounded continuation,
no extra feature goals. Final report concise THREE items with measured
coverage, exact tests, main/candidate status. Execute now.
