# Single-task syntax blocker audit

Scope: investigate the six remaining original-corpus parser diagnostics, add precise regression diagnostics, do not broaden runtime/bindings or deploy. No background worker or browser/progression activity.

## Findings

- Four map1578 rune scripts execute `SELECT CASE a`, then place `a = Random(n)` BEFORE the first CASE. Moving that assignment before SELECT or executing it as a preamble changes evaluation/side-effect order. Neither transformation is justified by current compiler evidence. Retain the original source and reject with UNVERIFIED_SELECT_PREAMBLE at line6,column1.
- map593_2_3 contains literal spaced `> =` at line3,column25. Treating it as >= requires evidence of original tokenizer behavior, not ordinary BASIC intuition. Reject with UNVERIFIED_COMPARISON.
- BLOCKERCHECK contains literal `=<` at line7,column44. Reordering it to <= is likewise not established by current language evidence. Reject with UNVERIFIED_COMPARISON.
- The checkout has DirectXClient/SCRIPT.ASM but the compiler source was not located; existing ASM is not a conformance reference for these six specific constructs. No bundled compiler/native script code was executed. No source token was repaired or stripped.

## Changes

ScriptDiagnostic now carries a stable code. Generic parser-context checks classify these two unresolved constructs without script-name exceptions. tools/audit_scripts.mjs carries the code into machine-readable coverage. tests/scripting/syntax-blockers.test.mjs checks all six original sources, exact original error positions and unchanged SHA256 provenance.

RED observed: new test failed on missing diagnostic code. GREEN targeted1/1, then full196 JS tests and2 map tests passed. Full audit remains2826 collected/lexed,2820 parsed,6 failed. Native binding coverage unchanged19/145,126 unsupported. This is diagnostic/conformance groundwork, NOT six syntax fixes or new executable compatibility. Existing prior batch06 coverage-summary artifact regenerated with new codes; source corpus untouched.

## Outcome and next dependency

Investigation completed; syntax acceptance is still blocked by missing reference semantics. To resolve rather than guess, obtain compiler/parser source or equivalent trusted conformance evidence for pre-CASE statements and alternate/spaced comparisons. A future isolated reference harness would need separate safe design; do not execute original native output on host. Do not silently normalize the originals to inflate parse coverage.

Main stable game/saves untouched; experimental runtime stays undeployed. No unrelated task started. Logs: scratch script-syntax-audit.log and script-syntax-tests.log.
