# Twenty source-backed natives — foreground implementation

## Exact requested set (20)

1. GetMapName (include173, modScript.bas:1723-1729)
2. GetTileAtt (95, :52-56)
3. GetTileAtt2 (170, :58-62)
4. GetMapIsFriendly (180, :1755-1765)
5. GetMapIsPK (181, :1767-1777)
6. GetTileNoDirectionalWalls (172, :70-74 -> modServer.bas:3388-3465)
7. GetTileIsVacant (171, :64-68 -> modServer.bas:353-416)
8. GetMonsterType (65, :205-209)
9. GetMonsterX (66, :302-306)
10. GetMonsterY (67, :307-311)
11. GetMonsterHP (176, :210-214)
12. GetMonsterDirection (125, :313-317)
13. GetObjectData (104, :1039-1045)
14. GetPrefixName (135, :1441-1445)
15. GetEquippedItemPrefix (134, :1427-1439)
16. SetItemPrefix (131, :1384-1396)
17. SetEquippedItemPrefix (133, :1412-1425)
18. SetEquippedItemSuffix (129, :1277-1290)
19. CalculateStats (160 -> native modServer.bas:2397-2875)
20. GetPlayerDamage (126, :1099-1103 -> audited modCombat.bas PlayerDamage)

Declarations and FunctionTable slots read from original include/modScript, no native binary execution. New game/script-native-expansion.mjs registers the exact set through createGameRegistry. Configured script-library supplies trusted Characters/Affixes/catalog capabilities and lazy cached map lookup restricted to exported numeric IDs; scripts receive no FS/network/process objects or callback handles. Lazy map cache avoids loading1520 decoded maps in every test process. Manifest qa/scripting/natives/world-equipment-progress.json records20 unique completed names; each verified in actual configured registry.

## Fidelity and safety boundaries

- Map/tile reads use real decoded maps. Primary GetTileAtt overlays existing timed ordinary/key-door state without changing shared maps; matching runtime doors require a valid interpreter clock. Secondary attribute remains independent.
- NoDirectionalWalls preserves source PRIMARY-only checks, all8 directional bits and edge behavior, not broader client collision rules.
- Vacancy follows PlayerIsVacant blocking layers/primary light bits and actual player/live-monster occupancy. Bounded nonguild/status-free SINGLE-PLAYER actor context only. Missing combat/remote-map ownership is not treated as empty.
- Actor getters use original live index, not monster definition ID, array position or public serial. Validate actual monster definition, map, index uniqueness, position, direction and HP. Type of a known empty slot is0. Empty-slot X/Y/HP/direction throw because port does not retain original stale slot fields; never invent zero remnants.
- Source quirk corrected during review: GetMapIsFriendly/PK use `ExamineBit(flags,bit) = True`. ExamineBit returns BYTE255 (modServer.bas:1690-1692), True is Boolean-1 and VB numeric comparison does not equate them. Preserve the source's false result rather than repair to normal bit semantics. Regression RED/green captured scratch/twenty-mapflag-source-quirk-red.log. Supporting comparison reference https://learn.microsoft.com/en-us/office/vba/language/reference/user-interface-help/comparison-operators; Boolean representation https://learn.microsoft.com/en-us/office/vba/language/reference/user-interface-help/boolean-data-type. This is a concrete original bug, not a success stub.
- Object data reads raw4 Byte fields; unknown catalog IDs fail closed, out-of-range data column follows original0 default. Prefix name comes from complete exported table, valid unconfigured prefix slot gives original empty string.
- Equipment getters/setters translate separate native equipment categories to current unified bag. Bag prefix changes do NOT recalculate stats; equipped modifiers do. Nonzero modifiers require genuine existing Affixes effects; unknown modifier types/IDs and unrepresented ammo/type10 equipment error, not pretend success.
- CalculateStats uses actual audited Characters formulas/maxima/clamping. Native CALCULATESTATS script invocation in modServer.bas:2839-2840 is COMMENTED OUT; do not mistakenly invent that dependency or run a distinct stored script. Selected class, valid stats/equipment capability required. No new persisted fields: stats already runtime-only.
- GetPlayerDamage performs actual source wear/destruction/recalculation. Hatchet27 chosen for destruction test; Rusty Dagger1 has flagbit1 and follows source value1 behavior instead. Later execution failure restores equipment, stats/vitals and external aliases.

## TDD and observed corrections

tests/scripting/natives/world-equipment-stats.test.mjs22 groups:20 native contracts, actual configured capability wiring, unchanged-source/helper rollback. Each native added sequentially after observed Unsupported native NAME, before next native test. Scratch logs twenty-<NAME>-red.log (all20), plus twenty-configured-capabilities-red.log before main library wiring. Two test-fixture mistakes were corrected before implementation: escaped newline in SetItemPrefix fixture; wear/destruction fixture switched from flag-protected Dagger1 to breakable Hatchet27. An unsupported-modifier fixture uses level0 Hero's Guard608 rather than an armour above test character level. No production behavior weakened to satisfy fixtures.

Fresh full299/299 Node,2/2 maps;2826 parsed0 diagnostics.67 of145 CORPUS-USED natives implemented78 unsupported. Registry69 total: GetPlayerBank and new GetObjectData are declared but unused by stored sources. Twenty new names independently counted/deduped and checked in configured registry.

Private/sanitized exercise report39 scenarios21 unchanged sources2805 not behavior-verified. Exact unchanged useobj608 now applies actual supported prefix100 to bag Hero's Guard608, excludes equipped item and preserves bag-only stats; nested RunScript1 then unsupported native rolls changes back. Original testbuff modifier251 remains explicit error. Static dependency scan found11 newly dependency-complete candidates, NOT11 behavior-certified scripts: most still request unsupported modifiers/context. Only useobj608 added to successful reference totals, test-only context not live hook authorization.

Logs scratch/twenty-natives-full.log and twenty-natives-maps.log. Original corpus hashes retained. No background agent, main request/process/save mutation, candidate/browser grant or rollout. Main user activity remains expected and unflagged.
