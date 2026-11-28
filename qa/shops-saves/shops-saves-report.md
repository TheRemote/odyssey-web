# NPC dialogue, trading and durable-local-save QA

## Result

39 JavaScript tests passed, 0 failures/skips; both Python map tests passed.
Latest screenshot: qa/shops-saves/shops-saves-desktop.png (actual main-build browser capture).
Live loopback8091 health: {"ok":true,"maps":1520,"mode":"exploration","persistence":"local"}.
Candidate8092 was stopped after main-build verification; unrelated services were untouched.

## Export and original behavior

- Regeneration validates196 NPCs and421 active offers against original schema and
  modDatabase.bas:450–466. Runtime describe() independently counted304 supported
  offers;103 require scripts. Unsupported/class-restricted/dangling/same-object
  offers remain explicit failures, not guessed transactions.
- Server/modProcess.bas:2487–2575 grounds trade payment/reward semantics.
  Give means player receives; Take means player pays. Physical objects count1
  regardless of stored offer Value; money6/ammo11 use quantity. Equipment rewards
  use source durability, not shop quantities.
- NPC trade availability is map-wide via Map.NPC, not an invented sprite radius.
  Destination inventory space is reserved before payment, as in the source.
- Original greeting and sayings are shown as text. The UI explicitly warns that
  mentioned commands such as /bank are not implemented storage features.
- Conservative class/level restrictions and unsupported-script rejection remain
  port policies; this does not claim complete original client/server parity.

## Browser verification, candidate then actual main build

1. Atlas-jumped to map206 (labeled exploration tool), walked right/right/up from
   (5,5) to(7,4), and picked up the original Quarterstaff. No grants/seed money.
2. Atlas-jumped to map4. Garad's actual offer6 consumed the Quarterstaff and
   produced800 Gold Coins. Verified authoritative inventory and UI feedback.
3. Jumped to map5. Banker Tyler offer0 consumed100 coins and produced one Sapphire
   ring, leaving700 coins. Object66 really is type0; no equipment type invented.
4. Jumped to map7. Granny Korgins scripted offer0 was disabled in the UI.
5. Bypassed the disabled UI deliberately through the same browser's fetch to
   /api/trade. Server returned ok:false, 'Unported GETOBJ/DROPOBJ script semantics.';
   inventory readback was unchanged.
6. At390px mobile viewport, document width was390px: no horizontal overflow.
7. Returned to map5, stopped only the owned main server, started it again, then
   reloaded browser. Verified map5,700 coins, Sapphire ring and local-save status
   survived the actual process restart. Browser error hooks remained empty.
8. Prior independent candidate restart also restored equipped dagger and position.

## Save mechanism

The default main server uses .saves/sessions.json: directory0700, file0600,
verified on the actual file. Stores versioned sessions with positions, health,
equipment/inventory, opened doors and collected ground-object keys. It does not
copy original account data. Browser localStorage retains a private resume token.

Each mutation is synchronously saved through a private temporary file, file fsync
and atomic rename before acknowledgment. A failed commit restores the pre-mutation
in-memory session. Invalid/corrupt/incompatible saves stop startup and preserve the
original bytes. Idle-session expiry is30 days. Not a multi-process database.

Tests cover real HTTP server recreation and failed-save rollback (destination
replaced by a directory to force rename failure), private permissions, malformed
save preservation, schema validation and in-memory testing mode. Original tests
remain isolated; no tests share the main save file.

## HTTP/security checks

New /api/shop and /api/trade use session state and the current map's NPC only;
client-supplied NPC IDs, funding or prices do not grant anything. Bad indexes,
insufficient payment, unavailable inventory space and unsupported scripts reject
without partial exchange. Independent sessions stay isolated; successful trades
persist across server recreation. Full suite still rejects private account,
script, raw Memo, NPC catalog and save-file filesystem routes.

## Remaining scope

No combat, NPC quest/script execution, bank deposits/withdrawals, character/account
migration, multi-process persistence or multiplayer. Class selection, timers,
random affixes and full original bag/equipment storage are still unported.
Save files contain bearer-session identifiers and must remain private; preserving
the file alone is not an account-recovery system if browser site data is lost.
