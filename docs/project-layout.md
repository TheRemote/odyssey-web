# Project layout and naming

```text
odyssey-web/
  README.md  ROADMAP.md      Run instructions, status and history of work
  package.json               Start and recursive test entry points
  server.mjs                 Entry point: createServer() runs the start-up in order, filling ctx
                             (the shared state and services) as it goes; then the HTTP server
  server/                    The server, split by concern. Each module exports setupX(ctx), which
                             runs its start-up and returns its API (merged into ctx); its
                             operations are module-level functions taking `self` (self.ctx, and
                             self.<name> for the module's own state: one per server instance)
    common.mjs context.mjs   Constants, the JSON body reader, HttpError, files; NEXT
    game-data.mjs engines.mjs   Loading the data and content edits; building the game engines
    persistence.mjs          Loading saves, commit() (rollback, the save journal)
    http.mjs lifecycle.mjs   The request handler (headers, budgets, routes); start and stop
    maps.mjs scripts.mjs hooks.mjs world-save.mjs guild-vault.mjs guides.mjs clock.mjs
    content.mjs events.mjs world-options.mjs parties.mjs players.mjs views.mjs live.mjs
    static-files.mjs files.mjs (side files) prefs.mjs limits.mjs (request budgets)
    routes/                  info (GETs), account, inspector, static, game (prologue and movement)
      game/                  actions, staff (/god), social, items, character, combat
  public/                    The browser client. app.mjs wires the page (start-up, keyboard,
                             forms) in order; client/ holds its parts, one per concern:
                             connection, viewport (drawing the world), getting-around (minimap,
                             world map, walking routes), hud, panels and window-render (windows),
                             quests, commands, chat-commands, mouse, session, sound, ... Values
                             several parts change are properties of `ui` (client/state.mjs).
                             The server serves only the files listed in server/common.mjs.
  game/                      Server engine code only (*.mjs), one folder per domain:
    accounts/                accounts.mjs (accounts, logins, staff access), sessions.mjs (save
                             base file and journal)
    chat/                    public.mjs (say, emote, yell, broadcast, guild chat), tells.mjs, flood.mjs
    players/                 identity, appearance, characters (stats/equipment), life (death and
                             resurrection), regeneration, skills, spells
    combat/                  combat.mjs (the live combat/script host), projectiles.mjs
    monsters/                simulation, motion (movement/leash), services, scripts (monster hooks),
                             script-corrections, areas (spawn areas of the world maps)
    items/                   inventory, affixes, ground (shared ground items), ground-rules, keys
    npcs/                    bank, shops, repairs
    guilds/                  guilds.mjs (rules and commands), state.mjs (the shared guild table)
    world/                   movement, map (world-map helpers, shared with the client), map-table,
                             doors, vacancy (map resets), options (World options), store (world save)
    scripting/               language (parser), runtime, natives, check, library, flags
    live/                    live-server.mjs (connected players, publishing), events.mjs (wire diffs)
    editor/                  content.mjs (/inspector edits overlay)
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
      decoded-maps/          (not in git) decoder byte output for round-trip checks: make it
                             with tools/decode_maps.py (third argument)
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
  qa/                        Local tool output (script coverage summaries); not kept in git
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
Older agent briefs and QA reports were removed from the repository (they are in git history).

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
- Tools write their machine-readable output to `qa/` (not kept in git).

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

## History

Game data was consolidated under `data/` on 2026-11-28, the server split into `server/` and
the client into `public/client/` on 2026-12-05. Earlier agents' work notes, briefs and QA
reports, and the old path-migration list, were removed from the repository on 2026-12-05;
they remain in git history.

## Naming

- Server modules live in the folder of their domain and are named for what they hold,
  without a prefix repeating the folder (`chat/tells.mjs`, not `private-tells.mjs`).
  Reorganized on 2026-11-29; the old flat `game/*.mjs` names (`chat-system`, `map-chat`,
  `private-tells`, `shared-*`, `source-*`, `monster-*`, `script-*`, `world-*`) map to the
  folders above.
- Client modules (`public/`) are flat because the server serves an explicit allowlist;
  chat history (public channels and tells) is `public/chat.mjs`.
- Tests are named for the feature (`tests/multiplayer/chat-tells.test.mjs`).
