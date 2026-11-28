# Inventory, equipment and ground-pickup QA

## Result

25 JavaScript tests pass, 0 failed/skipped; both Python map regression tests pass.
Live health readback on loopback8091: {"ok":true,"maps":1520,"mode":"exploration"}.
The original source/database were not edited.

## Source-grounded findings

- All eight original world StartingObj/StartingVal pairs are zero: characters
  really start with no items. No equipment was granted just to populate the UI.
- Exporter validates Objects.csv/Data.csv columns against server_schema.sql and
  yields542 sanitized object definitions, with deterministic regeneration tested.
- Object pictures are a single column of32px cells, not the map's seven-column
  sheet. Client modProcess.bas:1997 and modInterface.bas confirm the icon formula.
- ResetMap at Server/modServer.bas:1495–1500 reads Att7 ground-object spawns:
  objectID = AttData[1]*256 + AttData[0] (little endian within those two attribute
  bytes), value = AttData[2]*256 + AttData[3]. Do not swap these two conventions.
- NewMapObject:992–1021 initializes equipment durability from object Data0*10,
  ring durability Data1*10, currency/ammo quantities at least1.
- Pickup requires the same tile, per opcode8 modProcess.bas:1092–1149. Bag slots
  are1–20. Currency/ammo stack; equipment must not turn durability into quantity.

## Actual browser flow

1. Started a fresh session: empty pack displayed accurately, zero browser errors.
2. Used the clearly labeled exploration atlas jump to map206, The Armory.
3. Moved up from (5,5) to (5,4), the source-defined Rusty Dagger spawn.
4. Pickup button identified Rusty Dagger; clicked it. Server snapshot and UI
   showed one dagger with quantity1, value/durability100, initially unequipped.
5. Clicked Equip: authoritative snapshot equipped=true and UI showed Unequip.
6. Reloaded page: map206 position and equipped item resumed from live session.
7. Clicked Unequip then Equip again; checked corresponding boolean transitions.
8. Original dagger icon had nonzero pixels and visibly rendered correctly.
9. No error or unhandled rejection was captured. At390px mobile width document
   width also390px, no horizontal overflow.

Screenshot: qa/inventory/inventory-desktop.png, showing original Armory, explorer and
collected/equipped Rusty Dagger. This is an actual browser capture, not a mockup.

## Automated coverage

- Empty starters, independent state, level/class restrictions, same-type equipment
  exclusivity, durability vs quantity, invalid actions and unsupported use.
- Real map206 pickup range and duplicate prevention; real bank-map coin quantity
  and stacking; full bag and forged key rejection without mutation.
- HTTP catalog, real move/pickup/equip/unequip, readback, session isolation,
  jump-preserved inventory, repeat pickup denial and no client-side grants.
- Existing HTTP private-file/security checks and all movement/map tests still pass.

## Limits

Items are isolated per session rather than shared multiplayer ground state.
Random affixes, GETOBJ item scripts, timed map reset/spawn, combat bonuses,
consumables, classes and persistent saves are not implemented. Equipment uses
stable bag slots/equipped booleans rather than original separate bag/equipment
arrays. Unsupported item uses reject without consuming the item. Current state
survives reload but not server restart. This milestone does not claim economy,
combat or script parity.
