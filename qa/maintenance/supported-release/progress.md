# Supported gameplay release

Scope: stabilize the existing supported single-player paths, not finish every native.
User authorizes feature work with explicitly deferred stubs and integration into main after checks.

- [x] Fresh baseline: 422 tests, 414 pass, 8 fail.
- [x] Root causes: missing guildSprite helper; malformed physical/stack state accepted by HasObj/TakeObj; globally relaxed arity; one stale unchanged-ground-hook unsupported expectation.
- [x] Repair source-backed roots with focused RED/GREEN tests; correct invalid synthetic fixtures rather than changing source semantics.
- [x] Characterize and enforce the existing reviewed live hook/native dependency closure; experimental registered bodies do not authorize new hooks.
- [x] Full JS/maps/audit/exercise gates (426/426 stabilized; 432/432 with appearance).
- [x] Candidate full-save isolation, real browser actions and actual restart/resume.
- [x] Back up main privately, replace only its verified process and read back health/served bundle.
- [x] Implement original class/gender appearance as the next feature, including schema/API/rendering, rollback/restart and candidate browser verification. Lighting dependencies were documented and deferred. No full scripting-completion claim.

Source anchors: Server/modScript.bas:323-350 (HasObj physical slots versus stack values), :436-472 (TakeObj), :899-926 (sprite reset), :948-974 (guild), :1642-1655 (class change); Compiler.cpp:2470-2500 requires exact argument count. Source and private corpus remain read-only.
