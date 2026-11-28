# QA evidence

## Current verification

- [Supported release: stable foundation and main rollout](maintenance/supported-release/report.md)
- [Original character appearance: engine/API/browser/restart/rollout](characters/appearance/report.md)
- [Movement/map animation: rapid taps, original alternate buffers, circle removal and rollout](rendering/movement-map-animation/report.md)
- [Held-key polling: continuous movement without OS repeat, release/focus handling and rollout](rendering/held-movement/report.md)
- [Shift running: modifier transitions, original speed/energy, rollback and rollout](rendering/shift-running/report.md)
- [Forest/peaks encounters: mixed natural rosters, original loot/XP, spells and rollout](combat/forest-peaks/report.md)
- [Effective native support audit](scripting/native-support-audit.json) — confirmed unsupported/stubbed/disconnected/broken versus partial/provisional

- [Directory cleanup: tests, preservation and known failures](maintenance/directory-cleanup/report.md)
- [Scripting coverage summary](scripting/coverage-summary.json) — registered names, not proof of behavior
- [Unchanged-script execution summary](scripting/execution-summary.json)
- [Native binding reports](scripting/natives/)

Generate current scripting summaries from the project root with
`node tools/audit_scripts.mjs` and `node tools/script_coverage.mjs` (every script in the live world).
Source-bearing detailed reports stay in the existing private corpus directory.

## Feature reports

- [banking: banking-report](banking/banking-report.md)
- [combat: combat-report](combat/combat-report.md)
- [consumables: consumables-report](consumables/consumables-report.md)
- [exploration: report](exploration/report.md)
- [inventory: inventory-report](inventory/inventory-report.md)
- [monster-ai: monster-ai-report](monster-ai/monster-ai-report.md)
- [shops-saves: shops-saves-report](shops-saves/shops-saves-report.md)

## Historical integrated milestones

Reports, source notes, progress files, logs, screenshots and restart evidence are
grouped by the features they exercised. Old counts and rollout/PID claims are
historical. Paths were renamed, not old verification rerun or retroactively changed.
The original work labels inside evidence remain for provenance.

- [monsters consumables persistence](history/monsters-consumables-persistence/report.md)
- [survival combat](history/survival-combat/report.md)
- [spells keys animation](history/spells-keys-animation/report.md)
- [equipment repairs effects](history/equipment-repairs-effects/report.md)
- [doors trade monster events](history/doors-trade-monster-events/report.md)
- [scripting runtime](history/scripting-runtime/report.md)
- [scripting semantics hooks](history/scripting-semantics-hooks/report.md)
- [scripting food spell](history/scripting-food-spell/report.md)

**Do not execute historical browser helpers against the current main game.**
Some record earlier main-server actions. They are archived evidence, not current
QA entry points; use an explicitly isolated candidate for new gameplay checks.
No historical browser helpers were executed as part of directory cleanup.

See the [layout guide](../docs/project-layout.md) and
[path migration manifest](../docs/maintenance/path-migrations.json) for old locations.
