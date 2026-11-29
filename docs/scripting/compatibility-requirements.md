# Required scripting compatibility — architectural correction

> Phase clarification: the user now accepts feature-driven single-player work on
> the green, bounded foundation, completing native/context dependencies as each
> feature needs them. The corpus-wide criteria below remain the final fidelity
> goal, not a prerequisite for every next feature. See the root ROADMAP and the
> supported-release report for the verified live boundary.

The user requires a true port with original scripting syntax compatibility, not hand-translated gameplay hooks. This supersedes earlier batch briefs allowing per-hook translations and substitute features when scripts are unsupported.

## Current state: NOT fully syntax/behavior-compatible

Batch06 adds a generic unchanged-source parser/interpreter foundation:2826 sources lex,2820 parse, six diagnostics remain; six distinct sources have deterministic reference-state execution assertions. USEOBJ1/GETOBJ7/getobj48 plus energyration/ration helpers now run generically in the checkout (candidate verified, not rolled out). Other game/script-hooks.mjs, game/players/spells.mjs and related source-hash-pinned translations remain temporary manual implementations. Hash pins provide provenance/drift detection, not language compatibility.19 bounded native implementations of145 corpus-used APIs and successful selected-hook tests are NOT universal compatibility. See qa/history/scripting-runtime/report.md. All corpus-wide acceptance gates below remain mandatory and unchanged.

Original runtime discovery: Server/modScript.bas declares RunASMScript from script.dll and RunScript loads stored compiled Data into that native execution path. Prior source audit traces client frmScript.frm compiler invocation with MBSC.INC, SCRIPT.ASM/BIN/LOG. The compiled artifacts are native32-bit code, not assumed portable bytecode. Reconfirm original compiler/include/parser availability before selecting architecture. Never treat translating named known hooks as an implementation of the scripting language.

## Priority and acceptance

Pause unrelated feature batches. Implement a compatible parser/interpreter for the original scripting language; porting MBVC itself is NOT required. The acceptance target is ALL existing scripts running correctly UNCHANGED through the generic runtime, not a selected allowlist and not syntax-only acceptance. Original compiler/runtime/include material is reference evidence for semantics, not a required implementation technology. Compatibility is evaluated by script behavior, not whether engine internals were directly ported.

### Corpus-wide completion gate

- Inventory and validate every existing stored script source, including empty scripts, helpers, hooks and case variants; report exact collected/parsed/executed/blocked counts from code.
- Parse the complete unchanged source corpus. Preserve original syntax, identifiers, comments, source text and semantics; never rewrite scripts to fit the parser or dispatch hardcoded behavior by name/hash.
- Inventory all native functions referenced by the corpus and implement their actual game semantics. Parser success alone does not establish runnable behavior. No successful no-op bindings, fabricated game state or mocks count as gameplay compatibility.
- Test execution with real stateful game bindings, control flow, helper calls, timers, Stop/Continue and side effects. Context-dependent or multiplayer scripts require their real compatible context; log remaining dependencies explicitly, not a claim that parsing means they work.
- Track staged milestones separately from final acceptance. Any unsupported script, language construct or required binding is an outstanding compatibility item. The target is all existing scripts, even if delivering that requires several bounded batches.

1. Discover original compiler/include/runtime sources and script input representation. Document exact grammar, types, operator precedence, numeric/string conversion and overflow, identifiers/case rules, comments, declarations, branching/loops, functions/calls/includes, return/Continue/Stop behavior and diagnostics from source/evidence. Mark unsupported/unknown constructs explicitly instead of guessing.
2. Build lexer/parser/execution semantics and registered game-native API bindings. Original hook names, parameters, helper recursion, world/player state, timers and script return gates must execute through the generic runtime, not hardcoded branches selected by script name or source hash.
3. Execute unchanged original script fixtures through the generic engine with deterministic inputs and observable state/call traces. Cover nested helpers, control flow, state and timers; test diagnostics and limits. Then route representative real gameplay hooks through it and retire their manual translations. Coverage matrix must distinguish language constructs, native bindings and real scripts tested; no full compatibility claim until verified.

## Isolation without changing syntax

Execute game scripts server-side inside a bounded capability runtime. Never give them host filesystem/process/network/credential access or invoke original native executable blobs on the host. Preserve game-visible native APIs through validated bindings. Enforce instruction/memory/recursion/time limits and transaction rollback without rewriting original scripts. Clearly document any safety limits or intentional compatibility differences. Original account tables and script sources remain outside public static routes.

Existing game/saves/QA artifacts are salvageable and must be preserved. Existing hand translations may remain temporary until their runtime replacements pass regression tests, but are not the deliverable. No unnecessary progression grinding, invented grants or wide unrelated subsystem expansion. Keep work in focused three-item batches, with syntax compatibility the primary objective rather than five-feature throughput.
