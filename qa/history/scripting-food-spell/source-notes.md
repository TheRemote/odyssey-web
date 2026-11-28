# Batch08 source contracts and evidence

## Read-only source anchors

Original root /home/james/Downloads/OdysseyClassic-master. Compiler root /home/james/Downloads/mbsc_source read-only, no executable/DLL/native blobs invoked. Completed language/compiler discovery reused, not repeated.

- DirectXClient/mbsc.inc:46 declares TakeObj(Player LONG,Object LONG,Amount LONG)->LONG slot47; Server/modScript.bas:1967-1969 FunctionTable47 maps TakeObj. Handler :436-472 checks player/mode/object, FindInvObject then types6/11 stack subtraction only if sufficient (returns Amount), zero clears object/value/modifiers; physical items clear ONE slot and return1 regardless requested positive count. Server/modServer.bas:154-163 FindInvObject scans1..20 ascending and excludes separate EquippedObject. Web unified equipped bag entries therefore excluded. Deliberate fail-closed deviation: amount<=0 errors rather than original zero/negative quantity bugs; malformed/foreign/missing context errors, no fabricated identity. Stack value/quantity synchronized, physical slots removed; opcode17/18 equivalent is authoritative web snapshot (DirectXClient/modProcess.bas:504-523).
- mbsc.inc:131 CreatePlayerFloatText(Player LONG,Message STRING,MsgColor LONG) SUB slot119; FunctionTable at modScript.bas:2054. Handler :1183-1186 sends opcode112 to player's current map with color Mod16 and authoritative X/Y. Single-player-only transactional floatTexts output goes through HTTP only after durable save success, never persisted fields. Explicit errors for foreign authority, inconsistent map, missing/bad position, negative color, non-ASCII ANSI text and >20 outputs. No pretend multiplayer broadcast.
- DirectXClient/modProcess.bas:1979-1984 original opcode112 checks Len(St)>4 (3 header bytes + text): one-character strings are discarded! Port preserves this client quirk (e.g. Sushi "6" effect exists in native output but is not drawn). modOdyssey.bas:1858-1871 draws centered tile rectangle X*32-32..X*32+64, Y*32-32+FloatY, QBColor and shadow; decrements FloatY until-38. :3001-3015 initializes at0, :3051-3059 first free slot; modConstants.bas:32 max20. Browser uses existing26ms animation cadence and canvas sans-serif/shadow, not claimed original font/frame timing parity.

## Exact unchanged-source behavior (private verified corpus)

Source text remains unchanged and private; row/source hashes in sanitized summary establish provenance, not executable dispatch.

- SPELL255:1-55 selects nine health objects by nested HasObj branches, TakeObj1, Health local, no-food PlayerMessage/Exit Sub. Final SetPlayerHP(GetPlayerHP+Health), max clamp and CreatePlayerFloatText(Str(Health),BrightGreen). Manual PRIORITY/effect branch retired; adapter retains original supported-slice living/class/level/map/food validation and450ms cooldown safety policy. Runtime owns actual priority/heal/clamp/output.
- resetpots: repeated While HasObj caps3 apples, combined apples/tomes3, potions5, powder5, dust3, water5, essence2. Genuine physical and stack effects exercised. Equipped-only physical counts can make original loop nonterminating: bounded instruction error rolls back context/aliases rather than hiding it.
- useobj477: Stop default; only map1971, X5/6,Y2,facingUp consumes Landlords Key477. Both real mutation and foreign-map no-consumption Stop asserted. NOT installed as live hook.
- getobj257: message "No Pac-Treats for you!", TakeObj257 then Stop and Exit Function. Stop is not a universal rollback: test-only native execution preserves the source mutation; hook not newly authorized in gameplay.
- resetpots actual joingame caller remains blocked by account/flags/status/warp etc. Synthetic RunScript2 driver tests shared six parameters and alias rollback through the exact unchanged helper; synthetic driver excluded from corpus counts. No claim of joingame/lifecycle migration.
- SPELL175 rejected as migration candidate early: flags/warp/SpellCooldown/timer context unavailable. SPELL255 was achievable without persisted schema expansion.

## TDD and checkpoints

- qa/history/scripting-food-spell/red-takeobj.log:3/3 RED Unsupported native TakeObj; green3/3.
- qa/history/scripting-food-spell/red-floattext.log:1 RED Unsupported native CreatePlayerFloatText; native group green4/4.
- qa/history/scripting-food-spell/red-migration.log: direct unchanged SPELL255 succeeds after bindings, adapter spy fails0!=1 before migration. qa/history/scripting-food-spell/green-migration.log green2/2. Initial budget60 fixture did not exhaust; corrected to30 to actually inject execution failure (not production workaround).
- qa/history/scripting-food-spell/red-render.log: new renderer module missing before implementation. New native/render/nested/durable integration8/8 passes.
- Fresh baseline227/227 JS,2/2 maps. First full implementation milestone235/235 JS,2/2 maps; audit2826 parsed0 diagnostics,30/145 bindings115 unsupported; exercise25 scenarios12 distinct sources2814 unverified. Final gates pending.

## Final evidence

Fresh final237/237 Node tests,2/2 maps,2826 parsed0 diagnostics,30/145 natives115 unsupported;25 scenarios12 distinct unchanged sources2814 not behavior-verified. qa/history/scripting-food-spell/source-anchors.json records exact original row ordinal/hash/line anchors without source text. Native implementation game/script-runtime.mjs:69 (TakeObj), :102 (CreatePlayerFloatText); adapter game/spells.mjs:35; renderer public/float-text.mjs:5. Durable HTTP test tests/persistence/food-spell-atomicity.test.mjs:9, original-source/adapter tests tests/scripting/food-spell.test.mjs:13/:24, native/nested tests tests/scripting/natives/item-consumption-float-text.test.mjs:11-49.

## Candidate isolation checkpoint

Exclusive COPYFILE_EXCL complete unchanged .saves/batch07-candidate.json -> .saves/batch08-candidate.json; byte equality verified only for these stopped candidate copies. Private non-overwriting initial backup .private/batch08/initial-candidate.json (0600). No main save read/write/restore for comparison. Main PID41897 old8091 deployment remains running; live user activity expected. Candidate launched PID164533 PORT8092 explicit candidate SAVE_FILE; verify /proc ownership before UI/signals.
