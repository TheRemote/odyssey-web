# Restorative consumables verification

Historical milestone report. Current pickup policy is stricter: the fresh
case-insensitive hook audit found GETOBJ7 and lowercase getobj48 ration hooks.
Wine/Sushi acquisition below now rejects unchanged rather than bypassing those
scripts. Already-held supported restorative use remains implemented. See
overnight-source-notes.md and overnight-report.md for current verification.

## Implemented

`game/consumables.mjs` handles type5 restore-only use through POST /api/inventory `{action:'use',slot}` and the existing Use button. Effects 0/2/4 select HP/mana/energy; Data(1) is the amount. Clamp to maximum and remove one physical slot even when already full. No client-provided healing amount/vitals are accepted. Scripted, harmful, class-restricted, malformed, dead or unclassed use rejects without consuming the item. No save schema change.

## Source anchors

- Server/modProcess.bas:1231-1240: USEOBJ hook gate and class mask before dispatch.
- :1259-1309: potion effects, amount, caps and consumption flag.
- :1406-1412: removes the entire physical inventory slot.
- DirectXClient/modProcess.bas:523: erase inventory object; :1075-1090: vital updates.
- Object loader/catalog data[0..3] mapping remains tools/export_catalog.py and server_schema.sql grounded.
- tools/export_consumable_policy.py derives only USEOBJ object IDs from schema-mapped private Scripts names. Output is server-only; names, source and compiled data are not exported or served. Rebuild with `python3 tools/export_consumable_policy.py`; --stdout is deterministic.

## Tests and live verification

- `node --test tests/`: 85 passed, zero failed.
- `npm run test:maps`: 2 passed; all 1520 decoded maps round-trip.
- Engine tests cover all three restoration targets, maximum clamp, full-vital consumption, replay rejection, script/effect/class/dead/malformed rejection with no mutation, and policy regeneration.
- Real HTTP test: empty starters → Knight → map203 right/up → original Wine at (6,4) → pickup/use → removal. Spoofed hp/amount do not alter effects. Other session remains unchanged, script/data/policy file routes return 404. Restart preserves empty pack and collected ground key; duplicate pickup/use fails.
- Isolated browser candidate on port8092 used a separate save. Actual controls picked up Wine, showed its original icon and Use button, then consumed it at full energy with success feedback.
- Actual healing without grants: jump map692; up/left/left/up/up/right → pick up Sushi48 at (4,2). Jump map90; up/up enters a 10-damage tile, Knight HP51→41. Use Sushi via button produces HP43, an empty pack and `Restored 2 HP` feedback. Screenshot inspected original map artwork and player.
- Candidate server process restarted; browser reload read back map90 (5,3), HP43/51 and empty pack.
- Before main rollout, a private non-overwriting save backup was created. Main restarted on loopback8091; read-back health returned 1520 maps/local persistence, new UI warning was present, and real Wine pickup/use succeeded through main browser controls. Temporary candidate stopped after verification.

## Deliberate boundaries

No USEOBJ VM, damage-causing consumables, class-restricted item use, animation/effect parity, invented grants, regeneration or changes to equipment combat. Unclassed/dead use is deliberately rejected. Atlas jumps used above are explicitly exploration tools; map scripts/monster content outside the supported Wolf Rat slice remain unported. Full HP/mana/energy still consumes a supported item, matching the source rather than adding a no-waste rule.
