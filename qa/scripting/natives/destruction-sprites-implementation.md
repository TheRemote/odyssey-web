# DestroyObject and GetPlayerSprite checkpoint

## Delivered

Exactly two new bounded interpreter bindings: DestroyObject and GetPlayerSprite.
Selected next by capability after the documented reset/effect/PvP/INI blockers,
with12 and11 active lexical call sites respectively. Separate focused
Unsupported-native RED logs:
~/.hermes/cache/scratch/destroy-sprite-{DestroyObject,GetPlayerSprite}-red.log.

### DestroyObject (include SUB87 -> server Function DestroyObj)

Read-only source anchors: DirectXClient/mbsc.inc107, Server/modScript.bas
FunctionTable(87) at2022, handler76–86. Map1..MaxMaps3000 and slot0..79;
sets Object/Value/ItemPrefix/ItemSuffix to0, then sends erase opcode15.
Server function does not assign a return value; default0. No pickup/death/loot/
XP/item-script hook is called. It is not a player pickup or inventory reward.

Port erases an actual represented owned ground slot: static Att7 spawns are
recorded in existing collected history; dynamic loot record is removed, including
value/modifiers. Other slots/identities are preserved. Repeated deletion or an
empty represented slot has no state effect. Out-of-bounds arguments no-op.
Static map data, inventory, XP and other sessions are unchanged.

GetObjNum and DestroyObject share ownedGroundObjects validation: playing owner,
current decoded map, actual GroundItems capability, injected clock, valid loot/
collected storage and unique ground slots. Unsupported remote or ambiguous
snapshots error, never silently delete a guessed item. Reusing a freed dynamic
slot preserves monotonic nextId and creates a fresh identity, not a stale key.

Restrictions inherited from GroundItems: per-session map state, original static
spawn history and wall-clock expiry adaptation, not shared-map/reset lifecycle
parity. Empty-slot X/Y remnants are not retained for removed dynamic objects;
future coordinate readers must not invent those remnants. No new network erase
broadcast, hook authorization, save schema or browser removal route is claimed.

### GetPlayerSprite

Source: mbsc.inc21 slot9 AS LONG; FunctionTable(9) at1919; handler782–786;
modArrays123 Player.Sprite As Integer. Reads stored sprite as signed16-bit
Integer -32768..32767, independently from SetPlayerSprite's0..643 input bound.
Never derives an absent sprite from class/gender, clamps to setter bounds, or
changes status/class/stats. Valid owner requires supplied integral sprite;
missing/malformed state errors. Out-of-range player returns0; a valid foreign
player remains an explicit single-player authority error. No modePlaying gate
is invented for the read, matching source. No new renderer integration.

## Tests and unchanged-source behavior

Six focused groups in tests/scripting/natives/destroy-sprite.test.mjs:
- actual original-map static deletion, holes, repeated/empty/bounds no-ops,
  immutable maps, no reward and external-alias rollback;
- raw signed sprite reads, setter/read sequencing, missing/type/bounds checks;
- dynamic deletion, preservation of unrelated record, identity-safe reuse,
  isolated sessions and later-error rollback through retained loot-array aliases;
- strict missing/remote/ambiguous map contexts;
- both bindings against configured script-library registry;
- unchanged PARTMAP305: owned playercount1 clears only world flag40, resets
  status9 to0 and sprite255 via actual SetPlayerSprite0 (Knight/gender0 ->1).
  Status3/sprite17 remains unchanged. A later missing-sprite error restores
  earlier flag/status changes, including the external flags alias.

PARTMAP305 adds two reference scenarios and one distinct unchanged source;
these supplied contexts do not authorize live PARTMAP lifecycle execution.
DestroyObject's direct state effects are verified with synthetic interpreter
scripts; no complete original destruction hook is claimed when surrounding
coordinate/multiplayer/map-reset dependencies remain blocked. Matching getobj443
still fails on GetObjX, not on this now-implemented erase binding.

Signature-dependency analysis finds12 newly native-signature-complete rows:
CheckInvis, map70_1_6, joinmap305, map78_10_6, PARTMAP305, map355_9_9,
map1551_1_2, spell121, spell176, spell177, spell178, ctfresetflags.
NOT12 newly working scripts: typed STRING entry, foreign-player queries,
remote-map snapshots and other context restrictions still apply.

## Fresh final gates

All commands exit0:
- Node379/379 pass, fail0.
- Maps2/2 pass, byte-preserving original map round trips.
- Audit2826 collected/lexed/parsed, diagnostics0; used145,
  bounded implementations106, unsupported39.
- Exercise64 scenarios,39 distinct unchanged sources, Continue51/Stop13;
  2787 corpus sources not behavior-verified.
- Main PID41897 node server.mjs remains HTTP200 on8091, untouched.

Logs: ~/.hermes/cache/scratch/destroy-sprite-final-{full,maps,audit,exercise}.log.
Engine file changed: game/script-native-expansion.mjs. Test/tool/QA/generated
coverage reports updated. Corpus source hashes passed on load. No original
source/compiler/corpus text, main server entry, public asset or main save edit.
No candidate deployment, live grant/removal, persistence migration or restart
acceptance claimed.
