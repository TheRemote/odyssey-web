# Source-engine ordinary monster loot — delivered

## Result and defect

Deployed to **http://127.0.0.1:8091/** from
`/home/james/odyssey-web/.private/releases/monster-loot-20261128T045001Z/`.

The source kill path selected the correct loot slot but called the shared-ground engine with the legacy signature `drop(session, map, loot)`. SharedGroundItems expects `drop(map, loot)`. It interpreted the wrong arguments as the object and rejected the drop; the kill still completed, silently losing ordinary loot.

`MonsterSimulation.playerHit()` now dispatches to the correct shared signature in live mode and retains the three-argument per-session path in manual mode. This is a real missing integration in the previously claimed shared-loot feature, not another independent shared-ground implementation. Only `game/monster-simulation.mjs` changed among runtime/public files.

## Source fidelity and limits

- `Server/modProcess.bas:1794–1801`: choose exactly one of three ordinary loot entries, create it when nonzero, then invoke MONSTERDIE. The existing selection, timing, normalization, RNG, XP and hook order were preserved.
- `Server/modProcess.bas:1092–1149`: same-tile living pickup, authoritative object removal and shared map visibility.
- Empty loot entries are not rerolled. Full capacity still suppresses loot rather than cancelling a kill. Existing manual-mode tests remain green.
- This change covers ordinary catalog-selected player kills through the source simulation, including callers reusing `playerHit`; it does not add loot to monster-versus-monster kills.
- Script-created SpawnObject/rare-drop routing, natural Att7 exhaustion/reset semantics, durable ownership of uncollected ground objects and the complete monster/script contracts remain separate work. **Uncollected shared ground loot is runtime-only and can be lost on process restart. Picked-up inventory is durable.** No save schema or original source/script bytes were changed.

## Automated verification

- Baseline: **645 JavaScript passes**, zero failures.
- RED: real SourceCombat live-provider kill selected Hatchet27 but produced zero shared drops; assertion required one.
- GREEN: after signature dispatch fix, the same kill produces one Hatchet with original durability50, visible from the shared map, pickable once by the other connected player.
- Added real HTTP/SSE regression: natural Troll Scout kill creates one shared Hatchet; a lethal commit blocked by an actual rename-to-directory filesystem failure restores monster HP, XP and both players' ground lists; retry creates one drop and one XP reward. Two simultaneous pickup requests yield one winner and exactly one saved Hatchet.
- **647 JavaScript tests and 2 map tests pass**, actual command exit statuses0. Full suite run in the development tree, with runtime bytes verified against the pinned artifact.
- Additional pinned-bundle `npm test`: **43 passes**, zero failures. The release inventory includes a bounded test subset, not the whole development test tree; that subset count is not represented as647.

Logs: [full JavaScript](full-tests.log), [maps](map-tests.log), [pinned subset](pinned-tests.log).

## Isolated browser verification

Candidate: **127.0.0.1:8094**, separate complete save
`/home/james/.hermes/cache/scratch/monster-loot/candidate-save.json`.
Reused a complete previous candidate-only save unchanged, preserving legitimately earned QA progress. No main session or token was used.

Two explicit CDP browser contexts were created with separate local storage and distinct native player slots. This avoided ambiguous tab selection encountered with named helper sessions; final acceptance was performed on the explicit context/session handles.

- Natural Troll Scout on original map159: Amber used ordinary movement requests and rendered Attack buttons. Earned XP increased **220 → 440**; its ordinary catalog roll created **9 Gold Coins** at(9,4).
- Blue's independent streamed view received the exact same drop identity/value/coordinates.
- Blue walked to the drop and used the rendered **Pick up Gold Coins** button. Its bag received9 coins and the dynamic drop disappeared.
- Captured console/uncaught/rejection errors and world-error packets were empty for the final isolated contexts.
- No `/api/tick` requests; each distinct map downloaded once per context. Delta-event payloads contained neither tile arrays nor either candidate bearer token.
- Actual candidate process replacement **748536 → 750843**, same artifact/save. Both browsers automatically reconnected, then ordinary reload preserved identity, position, class, XP, inventory and vitals. Amber retained440 XP and Blue retained9 gold.
- An earlier multi-monster map30 QA approach ended in protected death without completing a kill; it was not counted as feature acceptance. The subsequent successful natural map159 kill/pickup and restart read-backs are the evidence above. No stats, items or monster grants were used.

Sanitized read-backs: [killer drop](browser-drop.json), [peer drop](browser-peer-drop.json), [rendered pickup](browser-pickup.json), [Amber restart](browser-restart-amber.json), [Blue restart](browser-restart-blue.json).

## Main rollout

- Verified exact previous main PID739659, argv/cwd, loopback HOST/PORT and explicit SAVE_FILE before stopping its tracked owner.
- Fresh non-overwriting mode0600 stopped-writer backup:
  `/home/james/odyssey-web/.saves/backups/pre-monster-loot-20261128T045749Z.json`.
- Complete main-save copy and actual stopped backup loaded through pinned source/live factory without writes.
- New persistent main PID **751516**, tracked owner **proc_9c0d2d52ac3b**; original save remains `/home/james/odyssey-web/.saves/sessions.json`.
- Read back all **21 prior session IDs retained**, no candidate IDs in main, old main process absent.
- All **3146** pinned manifest files verified; **28** public/artwork routes matched pinned bytes; **17** private paths returned404.
- Health reports multiplayer/source/server clock/SSE/local persistence and1520 maps.
- Main gameplay was not exercised for QA. User-operated save changes remain normal, not drift.

[Deployment read-back](deployment-verified.json).

Refresh existing tabs if needed. No traveler reset is required. This fixes ordinary monster loot delivery; it does not close whole-monster or whole-game acceptance.
