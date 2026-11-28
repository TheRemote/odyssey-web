# Directory cleanup verification

## Scope

Recovered and finished the interrupted organization work. This is a structural
cleanup, not a scripting-completion milestone or a deployment.

- Relocated 355 entries using an explicit collision-checked migration manifest.
- Moved 87 feature-suite files (JavaScript suites and the Python map suite) into
  descriptive folders. Replaced batch/next/count filenames with behavior names.
- Moved seven former root diagnostic scripts into `tools/debug/`, outside test
  discovery; renamed duplicate/stub inspection tools descriptively too.
- Organized 243 existing QA artifacts by feature. Historical integrated runs are
  under `qa/history/<feature>/`; current scripting summaries use `qa/scripting/`.
- Moved reference documentation and feature-named historical briefs under `docs/`.
  Preserved the full former README/roadmap in history; root guidance is now concise.
- Retired the four one-off import-rewrite scripts and obsolete root-test bytecode
  into the external recovery snapshot. Removed empty directory shells.
- Fixed imports, filesystem URLs, Python project-root discovery, npm test commands,
  archived helper references and current audit/exercise output destinations.
- Added `.private/` to `.gitignore`; HTTP routing and runtime behavior were unchanged.

See [layout guide](../../../docs/project-layout.md) and
[path manifest](../../../docs/maintenance/path-migrations.json). Legacy path
aliases and recovery-snapshot location are recorded in the manifest.

## Root cause and regression checks

The interrupted moves changed test depth without consistently updating paths.
Repeated generic replacements also added upward traversal to URLs already based
on the project root. `npm test` still targeted the old flat test glob, while
Python discovery no longer reached the relocated map test.

Captured the broken state before repairs. Added two layout/discovery regression
checks, observed both fail, then repaired the paths and test entry points. All
real feature assertions were retained; one test's batch-based display label was
renamed. No native or game implementation was changed to make tests pass.

## Final execution

Commands ran from `/home/james/odyssey-web` with complete output and actual exit
codes captured, not piped through filters that mask failure.

- `npm test`: **422 tests; 414 passed, 8 failed, 0 skipped; exit 1**.
  This is the recorded pre-cleanup 412-passed/eight-failed baseline plus two
  passing layout checks. Exact failing names were compared programmatically.
  There are no remaining missing-import or missing-resource failures.
- `npm run test:maps`: **2 passed; exit 0**. Both map tests were discovered and
  executed, including the exported-map byte-round-trip check.
- `node tools/audit_scripts.mjs`: **2,826 parsed; 0 diagnostics; exit 0**.
  Its “145 implemented” metric only counts registered corpus-used names; it
  does not establish source-correct behavior or full scripting compatibility.
- `node tools/exercise_scripts.mjs`: **64 scenarios; 39 unique unchanged sources;
  2,787 sources not behavior-verified; exit 0**.
- `node --check` over all `.mjs` files in tests/tools/QA: no syntax errors.
- Static relative-module import check over those directories: no missing targets.

Logs: [JavaScript](javascript.log), [maps](maps.log), [script audit](script-audit.log),
[script exercise](script-exercise.log).
[Machine-readable verification](verification.json).

## Existing failures retained

These names match the pre-cleanup baseline. They remain failures, not passing
exceptions, and still prevent a full scripting acceptance claim.

- Both migrated ring/powder adapters invoke unchanged original runtime with owned
  bag and GET Value.
- TakeObj malformed/foreign/later-failure alias preservation.
- SetPlayerClass real recalculation and preservation.
- Unchanged getobj443 branch behavior and atomic matching branch.
- SetPlayerSprite reset and rollback.
- SetPlayerGuild membership/appearance quirks.
- Native Byte clamp/signature/foreign-player checks.
- Native authority/inventory/parameter-sharing checks.

## Preservation and boundaries

- Hash comparison against the recovery snapshot matched **49** files across
  `game/`, `public/` and `server.mjs`.
- **167** historical non-Markdown/non-helper log, image and JSON artifacts under
  `qa/history/` remain byte-identical. Historical Markdown path references and
  helper imports were updated, not their technical results rewritten. Current
  summary JSONs may be refreshed by audit/exercise tools.
- Every manifest target exists; original test fixtures remain byte-identical.
- Main process **279794** remained the same through recovery; its working directory
  was verified and read-only `/api/health` on 8091 returned **200**.
- No main restart, deployment, browser/gameplay action, live-save edit or save
  restoration was performed. Current process identity supersedes historical PIDs.
- Original sources, runtime map/data locations, canonical extraction schema and
  private corpus/save paths were deliberately retained. Historical QA browser
  helpers were syntax/import-checked, **not executed** against the game.

## Remaining work

The directory cleanup is complete. The eight existing failures and incomplete
native/script semantics are separate implementation work, tracked in the root
[roadmap](../../../ROADMAP.md). Scripting is not ready to be declared complete
on the strength of registration or parsing counts.
