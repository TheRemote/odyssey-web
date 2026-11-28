# MBSC compiler reference — six syntax blockers resolved (recovery note)

Status: RESOLVED. Records work completed 2026-11-24 after the single-task
blocker audit (qa/scripting/script-syntax-blocker-audit.md, historical). Compiler
evidence was located: user-supplied MBSC compiler C++ source at
/home/james/Downloads/mbsc_source (MSVC project: Compiler.cpp, Definitions.cpp,
EVAL.C, FLOAT.C, ASSEMBLE.C, INSNS*.C/INSNSI.H, LABELS.C, MACROS.C).
Strictly read-only; no bundled mbsc.exe, DLL or native blob executed on host.

## Evidence used (file:line)

- Definitions.cpp:726 — Dim creates variable with New==0 => NeedsInit=1;
  Definitions.cpp:443 — function results AddVariable(NeedsInit);
  Token.cpp:358-377 — emits XOR EAX,EAX; MOV [addr],EAX.
  => MBSC zero-initializes LONG locals and LONG function results at entry.
- Definitions.cpp registers both spellings of each comparison; Compiler::Trim
  removes expression whitespace next to symbols.
  => `=<`, `=>`, `><` and spaced forms (`> =`, `< =`) are valid tokens.
- Definitions.cpp:1399-1509 — SELECT CASE leaves the selector in EAX.
  => pre-CASE statements execute in place; a non-constant RHS clobbers the
  selector (the assignment result becomes the selector); a constant RHS writes
  memory directly and does not clobber.
- Signed comparisons, true=-1, nonzero-branch: consistent with existing
  DirectXClient/SCRIPT.ASM evidence.

## Changes

- game/script-language.mjs: comparison-alias lexer rule (both spellings,
  optional inner whitespace, canonicalized op); SELECT preamble captured as
  first-class AST field (kind:'select'.preamble).
- game/script-runtime.mjs: LONG locals and function results zero-initialized;
  SELECT preamble executes in place with the EAX clobber model; non-assign or
  non-LONG preamble effects throw 'preamble register effects unsupported';
  comparison operators implemented in operation().
- Tests: tests/scripting/mbsc-reference.test.mjs (new, 4 tests);
  tests/scripting/language.test.mjs (corpus assertion now 2826/2826);
  tests/scripting/syntax-blockers.test.mjs (rewritten: six former blocker sources
  parse unchanged with SHA256 provenance and exact positions).

## Measured results

- node tools/audit_scripts.mjs: 2826 collected/lexed/parsed, 0 diagnostics,
  145 natives used / 19 implemented / 126 unsupported, 0 unresolved calls.
  qa/scripting/coverage-summary.json regenerated with these counts.
- node --test tests/: 201/201 pass; npm run test:maps: 2/2 (1520 maps).

## Main-save drift (recorded, not rolled back)

.saves/sessions.json (main 8091, owned PID 41897, frozen pre-batch06 build)
differs from .saves/pre-batch06-main.json in exactly one session (index 1):
state mapId 119(5,4) -> 118(7,11); direction/HP/mana/energy identical; no
inventory/level/XP change; lastMove ~2026-11-24 20:39 MST. Attributed to
browser activity during the interrupted session or to the user. Main process,
build, and the other 18 sessions are unchanged. Recorded per the no-rollback
rule; do not "repair" or restore it.

## Remaining (batch07 scope)

- Operator set still fail-closed in the runtime: /, MOD/%, AND/OR/XOR, NOT,
  GOTO/labels, local CONST, string concatenation/comparison, uninitialized
  STRING locals, signed overflow semantics (wrap vs trap).
- 126 unsupported natives (exact list: qa/scripting/coverage-summary.json).
- Timer scheduler remains isolated-deterministic-test only; no server lifecycle.
- GETOBJ407/USEOBJ56 remain manual translations in game/script-hooks.mjs.
