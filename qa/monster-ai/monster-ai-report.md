# Wolf Rat AI verification

Historical first-slice report. Current build also supports plain melee weapons
and map20 Sand Nymphs. The fresh case-insensitive audit found lowercase PLAYERDIE;
lethal monster hits now explicitly reject rather than running the earlier
simplified respawn in this report. See overnight-source-notes.md and
overnight-report.md for current boundaries and verification.

## Exercised build

- `node --test tests/`: 80 passed, zero failed.
- `npm run test:maps`: 2 passed, including all 1520 original map round-trips.
- Loopback build restarted and health read back: 1520 maps, local persistence.
- Real browser: Knight selected, exploration jump to map119, then right/right/down/down around the blocked house tiles. Natural rats spawned; a subsequent successful move acquired a target. The encounter panel displayed `hunting you`, rats pursued, and HP was observed falling from 51 through 44 and 22.
- Browser screenshot inspected: original map artwork, player and two Wolf Rat sprites visible near the path.
- Leaving the targeted Knight stationary eventually produced immediate simplified respawn on map1 at (5,5), HP51/51. The same state and class survived a real server restart and browser reload.
- Actual recursive scan of the private save found no `stats` or `combat` keys. No session identifiers or raw save content are included here.

## Fixes covered

- HTTP movement uses the validated direction string to compute monster occupancy, avoiding the earlier undefined array-index destructuring.
- AI tests retain a shared RNG counter; respawn fixtures pass the player state directly, matching World.respawn.
- Strict move/attack timers, stationary non-aggro, move-based sight, chase and alternate-axis behavior, walls, hit/miss threshold and death are deterministic tests.
- New regressions were observed failing before fixes: missing derived defense caused an inbound attack crash; equipped gear was not excluded from inbound damage; failed respawn left lethal HP unchanged. Incoming unsupported combat now returns without damage and lethal damage sets HP0 before attempting respawn.

## Scope and deviations

Only monster2 on map119; no drops, spells, MvM, supersight, equipment mitigation/wear or script VM. Normal non-supersight notice is player-move-triggered: monster movement notice in modMonsters.bas:540 is MvM-only. Raw Euclidean sight differs from source Long-rounded distance. Timer constants are due thresholds, not guaranteed hit intervals; misses and client polling delay damage. Immediate safe respawn is not full PlayerDied parity. Equipped characters and explorers without derived defense are deliberately excluded from inbound damage.

Next expansion requires source-audited ground-drop conversion/expiry and supported equipment/death policies before enabling additional loot-bearing monsters.
