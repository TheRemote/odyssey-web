# Reward/Monster Five — native implementations

Batch: **Next 5** (reward + monster natives). Each TDD RED→GREEN; originals read-only;
main server (8091) frozen untouched. No grants to playable sessions — synthetic contexts only.

## Natives (5/5)
| Native | Source anchor | Semantics preserved |
| --- | --- | --- |
| `GiveObj` | modScript.bas:387-434 (slot 48) | Types 1/2/3/4/8 value=`data[0|1]*10` + durability; types 6/11 stack-merge into first un-equipped slot (sorted); other types quantity=1. Returns 0 always (original FUNCTION never assigns). Fail-closed: authority, positive amount, valid object context, inventory capacity 20 + Bank.validItems, LONG overflow (2147483647) on stack merge, full inventory → no-op. |
| `CanAttackMonster` | modScript.bas:167-177 (slot 64) | Predicate only: `!(map.flags & 32)` AND live actor present → True(-1), else 0. Does NOT add cooldown/range/full-attack-handler gates. Preserves the `ExamineBit`/bit5 numeric quirk by reading the raw bit. |
| `DespawnMonster` | modScript.bas:595-610 (slot 194) | Removes the live actor from `session.combat.monsters`. No loot, no XP, no other mutation. Returns 1 on removal, 0 if no actor / bad map. |
| `SetMonsterHP` | modScript.bas:290-300 (slot 177) | HP 1..32000, clamped to the monster definition HP; no-op on invalid index/hp/no actor. Header SUB (no return value used). |
| `GivePlayerExp` | modScript.bas:1020-1025 (slot 100) → modServer.bas:239-262 `GainExp` | `Exp<=50000` gate (else silent no-op), cap 2147483647, level-up at `floor(1000*level^1.3)` with carry discarded (Exp=0), at most one level per call, `CalculateStats`/`characters.apply` on level-up, emits original floating amount (color 13) at player x/y. Level-80 gate; float-text output budget 20. |

## Unchanged-source coverage added (2 test groups + 4 exercise scenarios)
- `MAP753_3_0` (wine cellar): 6 grants, real item objectId 7, exact message, no pickup-hook re-entry.
- `ctfweap`: `GetPlayerFlag(10)` + `HasObj(505)` guard grants Death Stick once; second run does not re-invoke `GiveObj`.
- `LEVEL` (target 3): one-level `GivePlayerExp(,50000)` grants, vitals (hp/mana/energy) restored on exit; `coverageScope` notes target-3-only (larger targets may exceed execution/output budgets).
- `getobj357` (Storage Key, map 555): `Stop` gate still commits the reward; held-key run does not re-grant.

## Verification
- `node --test tests/` → **343/343 pass, 0 fail**.
- `npm run test:maps` → **2/2 OK**.
- `tools/exercise_scripts.mjs` → **52 scenarios, 31 unique unchanged sources, 40 continue / 12 stop gates**, writes 0600 `.private/batch06/executions.json`.
- `tools/audit_scripts.mjs` → **2826/2826 lexed+parsed, 0 diagnostics, nativeImplemented 87 / nativeUnsupported 58** (145 used).
- Main server PID 41897, HTTP 200, untouched; no candidate procs.

## Fidelity notes / hypotheses
- `CanAttackMonster` bit5 (`& 32`) read as a raw flag bit; the original `ExamineBit`-vs-`False` numeric coercion quirk is preserved by not normalizing the bit result.
- `GivePlayerExp` "one level per call, discard carry" is the original `GainExp` behavior (no while-loop), preserved rather than "fixed".
- `GiveObj` ring (type 8) reads `data[1]`; stack merge picks the lowest slot among un-equipped matches.
