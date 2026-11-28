# Next five natives — catalog, world stats and direction

Exactly five implemented in foreground. No background worker, main process/save writes, live hook authorization or rollout.

## Source contracts

- GetObjectName: DirectXClient/mbsc.inc:113 slot103 -> Server/modScript.bas:2038 FunctionTable -> handler1033-1037/NewString96-102. STRING result is exact exported original name, not numeric pointer emulation. Unknown/missing/malformed catalog names fail explicitly instead of inventing names or guessing null-pointer semantics. Tests cover real catalog names passed to PlayerMessage and alias-safe rollback after prior consumption.
- GetObjectType: mbsc.inc:115 slot105 -> FunctionTable2040 -> handler1047-1051. Returns actual catalog type including0. Tests read every exported object and verify no state mutation. Unknown/malformed entries fail closed; do not fabricate original empty/unexported array slots.
- GetPlayerAgility: mbsc.inc:191 slot21 -> FunctionTable1931 -> handler680-684 -> modConstants.bas:35 statPlayerAgility=30. Literal30 is source constant, not placeholder or derived player stat. Tests prove changing level/session agility cannot alter it; foreign player errors.
- GetPlayerStrength: mbsc.inc:188 slot18 -> FunctionTable1928 -> handler812-816 World.StatStrength; Byte field modArrays.bas:388. Added explicit world option to createGameRegistry, captured primitive snapshot, validate0..255 when invoked, never read session-provided override. Missing/malformed world capability errors rather than default. script-library.mjs injects verified game/character-config.json world used by Characters (current StatStrength10). Tests include0/10/255, frozen config, malformed inputs and foreign authority.
- SetPlayerDirection: mbsc.inc:63 slot168 -> FunctionTable2109 -> handler1657-1668. Sets authoritative state.direction only for0..3; invalid LONG direction is original intentional no-change branch. Requires actual consistent map/facing context and owning player; absent/foreign/malformed context errors. State snapshot communicates new facing in supported single-player port, not simulated opcode146 map broadcast. Tests all4 directions, invalid values, exact inventory/position preservation, subsequent native failure rollback including external state/bag aliases.

## TDD and real source execution

Each native's focused tests initially failed Unsupported native NAME before minimal implementation. Logs scratch/next-five-{name,type,agility,strength,direction}-red.log. Additional integration RED scratch/next-five-config-red.log demonstrated gameplay interpreter missing world capability before wiring. Corrected a test trace assertion: trace records call args, not native result; did not alter runtime trace to satisfy mistaken fixture.

Eight groups tests/scripting/natives/catalog-stats.test.mjs GREEN. Exact unchanged map177_8_5 sets Up from all4 starting directions without movement or consumption (test-only interpreter context, not live tile hook). MONSTERDIE130 with actual strength and level1 executes no-warp branch; custom zero-world fixture emits original training prompt. Level11 still fails Unsupported native PlayerWarp atomically; no full-source or high-level warp compatibility claim. Extended exercise runner with these2 reference paths and explicit branch-only restriction for MONSTERDIE130.

## Fresh acceptance

Full271/271 JS,2/2 maps. Audit2826 parsed0 diagnostics,43/145 corpus-used natives implemented102 unsupported. Registry44 total (GetPlayerBank remains declared but unused by corpus). Exercise38 scenarios20 distinct original sources2806 not behavior-verified, including explicitly restricted branches. All5 API names independently checked in registry. Logs scratch/next-five-catalog-stats-full.log and next-five-catalog-stats-maps.log. No browser/main rollout claimed for native-only extension.
