# Banking and combat-data QA

## Implemented milestone

Source-grounded gold and item banking is live at loopback8091. Bank eligibility
uses the current map's actual NPC flag bit0. Bank slots1–30 adapt the original
0–29; inventory remains1–20. Physical durability and currency/ammo quantities
are preserved. Item buttons transfer a whole item/stack; API/engine also allow
source-supported partial value-item amounts. Equipped and scripted transfers
reject rather than lose equipment or bypass original hooks.

The existing original maps, NPC dialogue and trade systems still run. This does
not implement original accounts or their saved banks.

## Automated verification

54 JavaScript tests pass,0 failures/skips;2 Python map tests pass.

Coverage added:
- Nine bank-engine tests: source policy regeneration, old missing-bank state,
  strict stored-state validation, transfer conservation, independent sessions,
  slot capacity, overflow, equipped items, partial currency/ammo transfers,
  physical durability and directional GETOBJ/DROPOBJ rejection.
- Real HTTP old-version1 save loading, deposit/withdraw gold and Sapphire ring,
  restart recovery, non-bank rejection, malformed requests and session isolation.
  Invalid persisted bank data rejects startup without changing file bytes.
- Static-bundle regression: change a copied candidate file while serving;
  running build remains byte-identical and a new server sees the update.
- Four monster-catalog tests compare every field against schema-mapped source,
  validate deterministic export, sprite/loot references, original spawn counts
  and known missing monster references.
- Existing HTTP security tests still deny account/script exports, save files,
  private backup, engine modules, source audit notes and raw catalog paths.

## Browser verification on the candidate and main build

A copied private save was used for candidate8092, separate from main's save.
The existing700 coins and Sapphire ring loaded without change; missing bank
state appeared as zero/empty instead of resetting the character.

On the actual updated main8091:
1. Resumed that same original saved character; confirmed unchanged inventory.
2. At map5, Banker Tyler, deposited200 gold, then withdrew50.
3. Deposited the Sapphire ring. Snapshot showed wallet550, bank150, one stored
   ring with quantity1/value0/durabilitynull.
4. Stopped and restarted only the owned main game process. Reload restored
   bank150, stored ring and wallet550 through the same browser session.
5. Withdrew the stored ring and verified it returned to inventory, then moved
   to non-bank map4. Bank panel correctly became unavailable.
6. Bypassed the UI and directly requested a bank withdrawal off-bank. Server
   returned ok:false and inventory was unchanged.
7. Returned to map5 and redeposited the ring. Wallet+bank still totaled700;
   no duplicate ring was created.
8. At390px mobile viewport document width was390px, with no horizontal overflow.
   Browser error/unhandled-rejection hooks were empty.

Screenshot `qa/banking/banking-desktop.png` is the actual main build showing bank150,
stored ring and wallet550. A private pre-upgrade save backup remains outside
HTTP routes at `.saves/pre-bank-backup.json`, mode0600; do not publish it.

## Rollout defect caught and fixed

Initially, editing the live public directory introduced an import of bank.mjs
before the old running backend's file allowlist knew that module, yielding404
and preventing client startup. Candidate checks exposed this before banking
was claimed complete. Main was restarted after candidate/integration tests.

To prevent recurrence, createServer now loads the complete allowlisted public
bundle into memory at startup. Subsequent candidate edits do not change a
running process's HTML/JS/CSS. The copied-fixture regression proves old/new
bundle behavior; no production public files were changed by that test.

## Combat groundwork, not implemented combat

Verified278 original monster definitions, IDs preserved with gaps. Source audit
in docs/reference/combat-source-notes.md traces natural spawning, shared timers, AI, melee,
loot, XP and script gates. Current HP100/level1 exploration state lacks original
class/world-derived attack and defense, so no invented combat was enabled.
Missing definitions363/364 referenced by original maps remain explicit gaps.

## Remaining limits

No monster simulation/fighting, class creation, quest VM, legacy chat commands,
original account migration or multiplayer. Full original equipment-array and
prefix/suffix behavior is unported. JSON saves are a private single-process
local-game mechanism, not a multi-process database. Existing item script hooks
remain unsupported; gold/item banks do not imply a working /bank chat parser.
