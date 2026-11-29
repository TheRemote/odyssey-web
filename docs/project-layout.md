# Project layout and naming

```text
odyssey-web/
  README.md  ROADMAP.md      Run instructions, status and history of work
  package.json               Start and recursive test entry points
  server.mjs                 HTTP/API entry point and live world
  game/                      Server engine code only (*.mjs)
  public/                    Browser client and /inspector; explicit server allowlist only
  assets/                    Original artwork, sounds and rendered map music
    hd/                      4x interface art (tools/hd_interface.py: Real-ESRGAN + tone touch-up)
  data/
    game/                    Everything the server loads at runtime
      catalog.json monsters.json npcs.json extended-catalog.json character-config.json
      monster-world.json halls.json world-options.json scripts.json (the 2,826 original scripts)
      hook-policy.json spell-policy.json consumable-policy.json
      maps/                  World maps (map_NNNN.json, compact 12x12 chunks) and index.json
      legacy.json            Original map number -> world map and block offset
    world/                   Hand-made inputs of the world merge (docs/world-merge.md):
                             script-conversions.json, monster-script-corrections.json
    source/                  Original exports the tools regenerate data/game from
      game/                  Original-format maps/, scripts.json and positions before
                             tools/stitch_world.mjs stitches them into data/game
      schema.sql             Original database schema (exporters map CSV columns through it)
      tables/                Original table exports (*.csv, Maps.json)
      maps/                  Raw map memos and manifest.json
      decoded-maps/          Decoder byte output (map_NNNN.bin) for round-trip checks
      script-memos/          Raw script memos and memo-lengths.tsv
  docs/
    reference/               Map pipeline and combat source contracts
    scripting/               Original-language compatibility requirements
    history/                 Feature-named briefs and preserved milestone history
    maintenance/             Reorganization path manifest
  tests/
    helpers/live-world.mjs   Shared harness for the real live server
    banking/ characters/ combat/ inventory/ items/ maps/ monsters/ multiplayer/
    rendering/ server/ shops/ spells/ world/ tooling/
    scripting/               Parser, runtime, unchanged hooks
      natives/               Native bindings named by behavior
    fixtures/                Original fixture inputs, unchanged
  tools/                     Extraction/export/audit commands
    debug/                   Manual diagnostic probes, not automated tests
  qa/                        Reports; qa/scripting holds the current coverage summaries
  .saves/                    Live saves, backups and archive (git-ignored, never served)
  originalsource/            OdysseyClassic VB6 source, read by exporters (git-ignored)
```

Moved on 2026-11-28 (old → new): `game/*.json` → `data/game/`; `maps-decoded/*.json` →
`data/game/maps/`; `maps-decoded/*.bin` → `data/source/decoded-maps/`;
`.private/batch06/corpus.json` → `data/game/scripts.json`; `data/*.csv` →
`data/source/tables/`; `server_schema.sql` → `data/source/schema.sql`; `maps-raw/` →
`data/source/maps/`; `.private/batch06/memos/` → `data/source/script-memos/`; `data/Halls.csv`
is exported to `data/game/halls.json`. The legacy `maps/` exports and the rest of `.private/`
(work-batch reports, probes and old save snapshots) were archived to `.saves/archive/`.
Paths in `docs/history/` and older `qa/` reports describe the layout of their time.

## Naming rules

- Name active tests and reports for the behavior they verify, not work order or
  a requested count: `item-consumption-float-text.test.mjs`, not `batch08`;
  `flags-presence-state.test.mjs`, not `state-twenty`.
- Group cross-feature restart/rollback tests under `tests/persistence/` with a
  descriptive filename. Put rendering assertions under `tests/rendering/`.
- Keep root files limited to entry points, project guidance and required build/
  extraction contracts. Keep temporary scripts in the external scratch directory,
  not a growing series of numbered “fix imports” tools.
- Manual probes belong in `tools/debug/` and are not proof of conformance.
- Put current machine-readable summaries in `qa/scripting/`. Do not overwrite
  historical implementation evidence when producing a new audit.
- Preserve historical original labels inside evidence where they identify the
  original run. Renamed folders do not turn old results into fresh verification.

## Path conventions

Use imports relative to the file that owns them. For filesystem resources,
resolve either against `import.meta.url` or a project-root URL, not both:

```js
const root = new URL('../../', import.meta.url); // tests/<feature>/<file>
const catalog = new URL('game/catalog.json', root);
```

Native tests are one directory deeper: their project-root prefix is `../../../`.
Never blindly replace every `game/` path: a URL relative to an already resolved
project root must not climb upward again. Tools generally run from the project
root; exporters that promise cwd-independent execution are tested for it.

## Retained paths and history

Game data was consolidated under `data/` on 2026-11-28 (see the move list above).
Live saves keep their `.saves/` names: renaming live storage is a separate migration.

The old long README and roadmap are preserved under `docs/history/`. Original
QA log/image/JSON bytes are retained, except mutable summaries can be refreshed
by their tools. Documentation references and archived helper imports were
updated. Historical browser helpers are not safe current-main test recipes and
were not executed during cleanup.

[Path migration manifest](maintenance/path-migrations.json) maps interrupted and
former paths to their new locations. It also records the external recovery
snapshot containing the retired import-rewrite scripts. That scratch snapshot
is temporary recovery material, not the authoritative project archive.
