# Five remaining world-stat natives — foreground implementation

Implemented exactly GetPlayerEndurance, GetPlayerIntelligence, GetPlayerConcentration, GetPlayerWisdom, GetPlayerConstitution. No background agents, main/client/save changes, browser grants, new saved fields or rollout.

## Read-only source evidence

All original handlers read server-wide World fields, not per-character trained/equipped stats. Fields are Byte: Server/modArrays.bas:389-394. Bindings capture each value at registry creation from the already-wired verified character-config.json world capability; validate integer0..255 when invoked. Zero is valid (actual StatConcentration0); missing/null/noninteger/out-of-range/config strings/Booleans error explicitly. Every getter enforces owning player authority. Session.stats and later host config mutations cannot alter the captured source value.

- GetPlayerEndurance: mbsc.inc:189 slot19; FunctionTable modScript.bas:1929 -> handler696-700 -> World.StatEndurance.
- GetPlayerIntelligence: mbsc.inc:190 slot20; FunctionTable1930 -> handler732-736 -> World.StatIntelligence.
- GetPlayerConcentration: mbsc.inc:192 slot140; FunctionTable2077 -> handler1489-1493 -> World.StatConcentration.
- GetPlayerWisdom: mbsc.inc:195 slot143; FunctionTable2080 -> handler1508-1512 -> World.StatWisdom.
- GetPlayerConstitution: mbsc.inc:193 slot141; FunctionTable2078 -> handler1496-1500 -> World.StatConstitution.

Minimal shared addWorldStat binder in game/script-runtime.mjs; no inferred stat formulas, no stat setter/recalculation/flag semantics silently implemented. Existing GetPlayerStrength and constant agility remain unchanged.

## TDD and integration

Per-native vertical RED/GREEN cycle: add one focused test, observe Unsupported native NAME, implement binding, verify all focused tests before next native. RED logs scratch/world-stats-{endurance,intelligence,concentration,wisdom,constitution}-red.log. tests/scripting/natives/world-stats.test.mjs validates all five with0/1/255, independently captured fields, session spoof resistance, absent/malformed config, foreign authority, invalid read after real TakeObj and external-bag alias rollback. Synthetic scripts run against both fresh isolated registry and actual scriptRuntime.registry to verify gameplay configuration wiring without altering the shared runtime/library.

Sixth test executes exact unchanged map231_9_7 with deterministic draws0.1/0.9. Both branches now reach unsupported PlayerWarp (rather than missing endurance), and roll back original HP/energy, randomIndex and all nested aliases. This is failed-execution atomicity evidence, NOT a successfully executable source or live map-hook migration. Calculatestats still needs flags/stat setters; Farsight still needs guild/flags/multiplayer; no success mocks or fake world lifecycle added.

## Fresh acceptance

277/277 Node tests,2/2 map tests;2826 parsed0 diagnostics.48/145 corpus-used natives implemented97 unsupported;49 total bindings (unused GetPlayerBank explains difference). Existing successful reference coverage unchanged38 scenarios20 unchanged sources2806 not behavior-verified. Failed crevice contexts intentionally excluded from successful-source totals. All five names independently checked in configured registry. Full logs scratch/five-world-stats-full.log and five-world-stats-maps.log. Audit/exercise artifacts refreshed. No main deployment change.
