# Twenty state/persistence natives — foreground implementation

## Exact requested set20

1 GetMaxUsers (slot50, modScript.bas202-204 -> modServer.bas6 constant80)
2 IsPlaying (61,478-482)
3 GetMapPlayerCount (44,669-673)
4 GetPlayerIsDead (123,1230-1234)
5 OpenDoor (55,496-512)
6 GetPlayerFlag (79,787-791)
7 SetPlayerFlag (80,792-800)
8 GetFlag (77,275-279)
9 SetFlag (78,268-274)
10 GetItemPrefix (132,1398-1410)
11 GetItemSuffix (128,1263-1275)
12 SetInvObjectVal (107,1081-1085)
13 SetPlayerBank (91,928-936)
14 SetPlayerMaxHP (137,1453-1463)
15 SetPlayerMaxEnergy (138,1465-1475)
16 SetPlayerMaxMana (139,1477-1487)
17 GetPlayerStamina (142,1502-1506)
18 GetBootLocationMap (189,1731-1737)
19 GetBootLocationX (190,1739-1745)
20 GetBootLocationY (191,1747-1753)

Original include and FunctionTable mapping checked read-only; no bundled native execution. Manifest qa/scripting/natives/durable-state-progress.json independently verified20 unique names registered by configured scriptRuntime.

## Genuine effects and explicit boundaries

- Capacity80 is source constant, not online session count. IsPlaying reads actual isolated-world owner and known empty slots; dead owner remains playing. Map count derives that actual player's location. No invented accounts or shared-server multiplayer roster.
- IsDead uses existing canonical protected-death representation through actual Death validator, HP0, selected level1..15 and safe respawn. HP0 alone is NOT enough: absent/inconsistent death state errors. Alive/no-death returns0; canonical death returns-1. No unsupported resurrection/status state fabricated.
- OpenDoor uses real existing ordinaryDoors/keyDoors, inclusive wall-clock deadline now+10000, shared native10 slots/map, actual primary3/4 only, current owned map. Full capacity returns0. Arbitrary/floor attributes, unsafe secondary combinations and repeated active opens explicitly error; no silent slot/deadline repair. Actual World/Keys movement integration proves closed lock blocks, native opening permits movement through inclusive11000, strict11001 closes; no key consumed or raw map mutation. This is bounded native support, NOT all445 original callers: inspected short original door callers target current exported Att0 and are still unsupported on their positive branch. No newly authorized tile hooks.
- Player flags original0..1000 inclusive, Long nonnegative; negative SetPlayerFlag clears to0. World flags original0..255; negative SetFlag intentionally does nothing. Zero values canonicalize away without initializing absent tables; reads do not create state. Persisted optional sparse session.flags/session.worldFlags represent each isolated single-player world, not process-global shared flags. Other sessions cannot see them. Existing conservative legacy contexts that reject player flags still reject; no unknown flag effects implicitly applied.
- New game/script-flags.mjs validates canonical numeric keys, source ranges, nonnegative LONG values and plain/null-prototype objects. Reject present null/arrays/negative/Boolean/fraction/overflow/extra or zero-padded keys. server load validation now checks both optional fields. Keep version1 absent-only extension: no old-save read writes, resets or wholesale migration. Neither private field is newly exposed in public snapshots or accepted from client input.
- Bag prefix/suffix getters use native eligible types and separate bag/equipment identity. Absent Byte reads0 without field creation; malformed present values error.
- SetInvObjectVal changes existing unequipped slot raw value, syncs stack quantity or gear durability to keep current representation consistent. Empty/equipped slots not forged into objects. Negative values and zero live stacks explicitly reject instead of producing invalid save entries; otherwise source physical values preserved.
- SetPlayerBank uses real Bank validation/createState. Trusted script may set nonnegative LONG balance, preserves all stored items; only successful setter initializes absent bank. Negative balance/malformed bank/missing capability error. No client balance override route.
- Maximum setters preserve source clamp1..255 and modify MAXIMUM ONLY, not current vital. An interpreter frame may need subsequent source statements to restore a valid current<=maximum relation; no live caller is newly authorized. Existing selected-class reload recomputation remains unchanged. No silent clamping or permanent buff parity claim.
- Stamina captures actual world Byte with same frozen config/authority safeguards as other stat getters. Boot getters return raw stored map/X/Y fields, including0 or dangling targets; never invent a reachable destination or perform a warp.

## TDD, rollback and persistence

20 separate vertical RED Unsupported native <NAME> -> minimal implementation -> focused GREEN cycles; scratch/state20-<NAME>-red.log all20 verified. New native tests tests/scripting/natives/flags-presence-state.test.mjs; includes direct effects, bounds, foreign authority, error-after-real-TakeObj and nested aliases. Script-library now supplies real Death/Bank capabilities; no mocks.

GetMaxUsers previously served as missing-native fault sentinel. Updated ONLY synthetic failure-injection calls to sandboxed ReadIniInt, preserving private original source verbatim. Bare zero-arg syntax now returns80. Actual COLORS now reaches later strict player2 authority rejection, including timer rollback test; not counted as successful source. Historical RED evidence remains intact.

Durable tests tests/scripting/flags-durable.test.mjs: malformed present flag save initially failed Missing expected rejection before server validation was implemented (scratch/state20-flags-save-validation-red.log), then3/3 GREEN. Old absent-flag save is byte-identical after real server startup+GET. Malformed flags reject without overwriting. Flags generated by actual native execution are written with actual SessionStore; real HTTP SPELL255 save failure preserves them and other session/vitals/items, retry succeeds, actual server replacement loads them, native getter reads restored7. Forced EISDIR is intentional scratch-only failure injection, not operational failure. This proves native mutation persistence and preservation through current HTTP transactions; no new live endpoint executing flag mutations is claimed. Interpreter error rollback separately proves flag mutation atomicity.

Exact unchanged cooldown clears23 preserving7; stakereset clears world150 preserving151; debuff4 clears123, prints original text and performs real CalculateStats, with inactive branch checked. Exercise report adds these3 sources/4 scenarios as test-only contexts, not live timer/debuff authorization. Static scan199 dependency-complete candidates is NOT199 behavior-certified sources.

## Fresh acceptance

336/336 Node tests,2/2 map tests;2826 parsed0 diagnostics.83/145 corpus-used natives implemented62 unsupported;99 registry bindings total. Eleven of this requested set are declared but unused by stored sources, so native-used count rises by9, not20. Reference46 scenarios27 unchanged sources2799 not behavior-verified; prior partial-path caveats retained. Full logs scratch/state20-full.log/state20-maps.log; durability green scratch/state20-flags-durable-green.log.

All work foreground. No main request, process signal, save read/write/restore, rollout, background owner or browser grant. Scratch ephemeral test servers only; main user activity remains expected and unflagged.
