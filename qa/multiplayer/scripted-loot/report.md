# Shared script-created loot — deployed

## Result

Deployed to **http://127.0.0.1:8091/** from
`/home/james/odyssey-web/.private/releases/scripted-loot-20261128T052911Z/`.

Unchanged original `SpawnObject` calls in the source hook/timer engine now create loot in the shared destination map instead of the invoking player's private `groundLoot` record. This includes the original `MONSTERDIE1 → RareDrop → SpawnObject` path. Ordinary catalog loot and script-created loot coexist; neither overwrites the other.

## Implementation and source contract

- `Server/modScript.bas:612–616`: five-argument SpawnObject, native bounds and return from NewMapObject.
- `Server/modServer.bas:992–1025`: authoritative map allocation, source value/durability normalization, expiry jitter, modifier providers and successful LONG-1 return.
- Original source receipts assert MONSTERDIE1 SHA256 `5c7cb9ccc9ff63299e08fd68a72734fa664e6b5482225a92db6f6d8bb6a57bdc`, RareDrop `6f061fd686f1258d7b8285433b12a7d11a7709c0df50c0b18cea5466393fdde2`, and remote timer helper DodgeballSpawn2 `e708d28e76e8dfe9b64cbab4da76007246b495b8017d622b955dba6a1323af0c`.
- The VM receives only a plain data table of shared map state. Ground methods, catalog/affix providers and RNG remain outside its structured-cloned context.
- A transaction-local shared-ground adapter uses the staged map table and current script clock/RNG. Outer hooks refresh from authoritative ground before executing, so an ordinary drop created immediately before MONSTERDIE is included. Successful hook/timer completion reconciles staged ground under the existing outer transaction.
- Native AttackMonster/MagicAttackMonster ordinary-drop writers use that same staged adapter; later script errors cannot leak their loot into the live map.
- Only runtime changes: `game/source-combat.mjs`, `game/monster-services.mjs`. No public QA endpoint, credential changes, save-schema changes, original script edits or rarity changes.

## Automated gates

- Baseline: **647 JavaScript tests**, zero failures.
- RED: a real live-provider source kill ran unchanged MONSTERDIE1/RareDrop but only the ordinary item appeared in shared ground; the scripted rare remained private.
- GREEN: the same deterministic source branch produces both ordinary Gold Coins and a Troll Vest with durability500. The authored PRIMARY-attribute fallback places the rare on the player when the facing tile is obstructed.
- Five focused tests cover that branch, post-SpawnObject failure with external aliases, native lethal-attack rollback, unchanged remote-map timer dispatch and combined eighty-dynamic-slot capacity/zero-on-full behavior. Manual-mode native-service regressions remain green.
- Added real HTTP/SSE kill regression: injected filesystem EISDIR blocks the lethal durable commit; both observers retain their original ground lists/monster and no XP. Restoring the exact save and retrying yields one ordinary item, one scripted rare and one220-XP reward.
- **653 JavaScript tests and 2 map tests pass**, actual exit status0. Full development-tree runtime bytes match the pinned artifact.
- Additional pinned-bundle subset: **49 tests pass**. The bundle intentionally does not include the entire development test tree;49 is not represented as653.

Logs: [full JavaScript](full-tests.log), [maps](map-tests.log), [pinned subset](pinned-tests.log).

## Browser branch exercise and restart

Candidate **127.0.0.1:8094**, complete independent save
`/home/james/.hermes/cache/scratch/scripted-loot/candidate-save.json`.
Two explicit CDP browser contexts had separate local storage and distinct authoritative player slots. The complete prior candidate-only save was copied unchanged; no main token/session was used.

**Rarity disclosure:** the initial browser candidate used an external test-only attack RNG wrapper to deterministically exercise the original1/20000 branch. It did not change scripts, item/stat records, monster definitions or native arguments. This is a deterministic branch/presentation exercise, **not naturally earned rare-item or drop-rate evidence**. The wrapper is outside the pinned release and was never deployed on main.

- Amber moved normally and used rendered Attack buttons against a natural Troll Scout on original map159. The original hook produced ordinary8 Gold Coins plus a Troll Vest at(9,3); XP increased440→660.
- Blue's independent streamed map received the identical item identities, values and coordinates.
- Blue walked to the drop and used rendered **Pick up Gold Coins**, then **Pick up Troll Vest** controls. Bag read-back held17 gold (prior9+new8) and one Troll Vest with value/durability500 and prefix/suffix0. Dynamic drops disappeared.
- Both contexts had zero captured console/uncaught/rejection errors and no world-error packets. No client tick requests; one download per distinct map. Delta events contained neither map tiles nor either candidate bearer token.
- Actual process replacement **778736 → 779724** restarted the same pinned bundle using its **unmodified production CLI and normal RNG**, with the same candidate save. Both existing browsers automatically reconnected; ordinary reload retained identity, position, class, vitals, XP and inventory, including the picked-up vest.

Read-backs: [rare branch](browser-rare-drop.json), [peer view](browser-peer-drop.json), [rendered pickup](browser-rare-pickup.json), [Amber restart](browser-restart-amber.json), [Blue restart](browser-restart-blue.json).

## Main deployment and preservation

- Verified exact previous main owner PID751516, argv/cwd, loopback HOST/PORT and original SAVE_FILE before stopping the tracked process.
- Fresh non-overwriting stopped-writer backup, mode0600:
  `/home/james/odyssey-web/.saves/backups/pre-scripted-loot-20261128T053252Z.json`.
- Complete main-save copy and actual stopped backup loaded through pinned source/live factory without writes.
- New persistent main PID **780214**, tracked owner **proc_7e80f878d292**, using original save `/home/james/odyssey-web/.saves/sessions.json`.
- Read back all **21 previous session IDs retained** and no candidate IDs in main. Old main process absent.
- All **3147** manifest files hash-verified; **28** public/artwork routes matched pinned bytes; **17** private-path probes returned404.
- Health: multiplayer/source/server clock/SSE/local persistence,1520 maps. Original corpus bytes match the previous pinned release. QA RNG wrapper absent from manifest.
- Main gameplay was not used for QA. Normal user-operated save changes remain expected.

[Deployment read-back](deployment-verified.json).

## Remaining scope

This finishes shared SpawnObject writes through source hooks/timers, not every ground native or event system. Shared ground getters/destructors, full reset/natural-object exhaustion integration, death-item ownership and complete original-script/game parity remain separate work. Uncollected shared loot remains runtime-only and may be lost on process restart; picked-up inventory is durable. No traveler reset is required.
