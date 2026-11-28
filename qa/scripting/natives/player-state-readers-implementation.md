# Five native bindings — foreground implementation

Completed EXACTLY five new bindings with real state reads, source contracts and per-native RED/GREEN tests. No extra native API added, schema fields, background worker or rollout.

## Source contracts and bounded behavior

- GetPlayerExperience: mbsc.inc:25 slot23; FunctionTable modScript.bas:1933; handler712-716. Reads session.character.experience in0..LONG_MAX; missing/malformed/foreign authority errors.
- GetPlayerBank: mbsc.inc:24 slot22; FunctionTable1932; handler686-690. Reads session.bank.balance. Existing absent-only old-save bank view returns0 without initializing/writing. Present null/invalid/out-of-range balance errors, missing session/foreign authority errors. No bank-NPC requirement invented for original pure getter. This native is declared but UNUSED by the stored corpus.
- GetPlayerInvValue: mbsc.inc:30 slot28; FunctionTable1939; handler742-746. Raw .Value, not physical quantity; supports durability and money/ammo quantity through original same field. Original Inv slots1..20, empty/out-of-range returns0; excludes port unified-bag equipped entries which represent separate native EquippedObject. Malformed selected value/duplicate bag slots errors.
- GetPlayerEquipped: mbsc.inc:31 slot29; FunctionTable1940; handler706-710. Slot mapping from EquipObject modServer.bas:2887-3001: types1..4 to slots1..4, ring8 to5. Slot6 returns0 for currently representable saves with no ammo equipment; ammo/type10 equipped states are unsupported and reject rather than fabricate pointers/slots. Duplicate/unsupported equipped categories error. Bag position never treated as equipment index; empty/out-of-range original index returns0.
- StrLen: mbsc.inc:5 slot174; FunctionTable2118; handler1815-1819 decodes via StrConv(vbUnicode) then Len. Non-NUL ASCII-only support (including empty string) has exact character length. Non-ASCII/embeddedNUL explicitly reject pending native ANSI/string-bridge evidence; no guessed Unicode length/locale. Numeric argument fails native signature type checks.

## Tests and exact coverage

Seven groups tests/scripting/natives/state-readers.test.mjs. Each native individually observed Unsupported native <name> before its production addition, then green before proceeding. RED logs scratch/five-natives-{experience,bank,invvalue,equipped,strlen}-red.log. Test-only state fixtures; invalid getter/encoding paths follow real TakeObj so context and external inventory alias rollback is exercised. Boundaries0/LONG_MAX, foreign authority, absent/malformed state, equipment mapping, bag/gear exclusion, empty/boundary strings. No fake player/account state grants in browser.

Three additional unchanged-source reference paths: ctfwarp rejects experience1234 without calling unsupported warp/flag branch; USEOBJ196 with value40 returns normally, value41 punitive branch still rejects unsupported GetPlayerName and rolls back; magicarmour2 with no matching equipment returns normally, modifier255 effect NOT enabled. These are BRANCH-ONLY coverage, explicitly labelled in regenerated private and sanitized execution reports. No new gameplay hooks authorized.

Fresh full263/263 JS,2/2 maps; audit2826 parsed0 diagnostics. Registry has39 implementations total;38 of145 corpus-used natives implemented107 unsupported, because GetPlayerBank has zero corpus callers. Exercise36 scenarios18 sources2808 not behavior-verified; sampled branches do not establish full source compatibility. Logs scratch/five-natives-full.log, five-natives-maps.log. Audit/exercise summaries regenerated with source hashes and branch restrictions. Main process/client/save untouched.
