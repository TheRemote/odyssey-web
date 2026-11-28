# Source notes — supported release and original appearance

## Scripting stabilization (not corpus-wide completion)

- `Server/modScript.bas:323-350`: HasObj reads the first ascending Inv stack value for types6/11; physical bag/equipment entries count one per slot.
- `Server/modScript.bas:436-472`, `Server/modServer.bas:154-163`: TakeObj consumes the first unequipped Inv slot; physical objects remove one slot and return1, regardless of a larger positive amount. Physical quantity>1 is invalid port state, not a source feature.
- `Server/modScript.bas:548-575,948-974,1642-1655`: reset sprites use supplied class/gender and trusted guild sprite. The port had a missing private guildSprite accessor, not a missing guild system to invent.
- `MBSC/Compiler.cpp:2470-2494`: exact declared argument count and parameter types. Current include/catalog declares BootPlayer(Player AS LONG, Reason AS STRING) and Random(NumChoices AS LONG); no permissive arity/type bypass is evidenced.
- BootPlayer now explicitly rejects its unavailable disconnect lifecycle. Original helper/visual/admin/INI stubs remain deferred outside reviewed live hook closure. No new original hooks were authorized.
- Replaced an obsolete getobj443 expected-unsupported assertion with source-derived healing, tile-match erasure, nonmatching-tile and injected-failure rollback assertions. Corrected synthetic stacked-food/variadic-StrCat fixtures, not original source.

## Original character appearance

- `DirectXClient/frmNewCharacter.frm:37-58`: Female index1; Male index0 is the original form default.
- `DirectXClient/frmNewCharacter.frm:418,498-503`: selected gender is serialized; original male/female preview rows are class-index*64 and +32.
- `Server/modProcess.bas:787-792`: original Class and Gender determine Sprite = Class*2+Gender-1.
- `DirectXClient/modProcess.bas:139-146`: character packet carries Class, Gender and 16-bit Sprite separately from stats.
- `DirectXClient/modOdyssey.bas:1467-1478`: actor crop is direction*3+walk frame, source row (Sprite-1)*32, destination feet offset minus16. Existing animation renderer is reused.

## Deliberate web boundary

Existing characters may choose appearance once, without reselecting class or resetting progress. This is a legacy-web-save bridge to source base sprites, not arbitrary appearance editing or a port of account creation. Absent paired gender/sprite fields retain legacy sprite1 without writing defaults. Present malformed fields reject saved-state loading. Only the eight base class/gender sprites are authorized; guild/admin transforms and full accounts are not enabled. The server accepts only gender0/1 and derives the sprite. Choice changes no gameplay stats, XP, items, banks, collected keys or position.

## Deferred lighting investigation

`DirectXClient/modLighting.bas:35-39,80-110` defines ambient and player lights; `OdysseyDLL/MainDll.cpp:422-570` contains actual integer shading/falloff and a last-pixel loop-bound quirk. `DirectXClient/modMap.bas:399-409` compares Byte-returning ExamineBit to Boolean True, so map-flag fidelity needs explicit handling, not a guessed conventional dark overlay. Outdoor conditions arrive via opcode143 (`modProcess.bas:2355-2360`) and the original lighttimer depends on world flags/timer lifecycle. No lighting code, custom art or invented day/night cycle was enabled in this task.

Original source, compiler and DLL were inspected as data only; no bundled native binaries were executed.
