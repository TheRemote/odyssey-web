# The Odyssey Online Classic II

The sequel to Odyssey Classic: an online multiplayer game in the browser, built on the
original's world, artwork and scripts and enhancing all of them — the maps, quests, balance,
effects and interface are being reworked and extended, not reproduced. The original VB6 source
and databases are read-only references.

- [Roadmap and outstanding work](ROADMAP.md)
- [Project layout and naming](docs/project-layout.md)
- [Documentation index](docs/README.md)
- [Scripting](docs/scripting/README.md)

## Run

Requires Node.js 22+ (and Python for the extraction tools and map tests). The server has
no npm dependencies and no build step; `npm install` only adds Prettier, the code formatter
(`npm run format`, checked by `npm run check`).

```sh
cd odyssey-web
npm start                 # http://127.0.0.1:8091/
ODYSSEY_DEV=1 npm start   # also enables the developer map-jump tool (Options window)
```

Default binding is loopback. Override `PORT` and `HOST` only intentionally. A
running process keeps its loaded backend and a startup snapshot of `public/`;
restart it to deploy changes.

## Playing

The client reproduces the original `frmMain` 800×600 interface over the original
`interface.rsc` artwork and scales it to fit the window (touch controls appear on
phones/tablets).

| Action | Control |
| --- | --- |
| Move / run | WASD or arrow keys; hold Shift to run |
| Attack | Ctrl (hold; the monster you face), or click a monster |
| Pick up | Enter, or click your own tile when something lies there |
| Look | Click a player, monster or item |
| Talk | Space opens the chat (Esc cancels); `/` starts a command, `;` a broadcast, `'` a tell, R replies |
| Hotbar | 1–0 use the bound item or spell |
| Inventory | Double-click to use/equip/unequip, drag to move, right-click to drop |
| Windows | Items, Magic, Skills, Quests, Party, Stats, Guilds, Map, Monsters, Bounties, Report, Options; M opens the map, Esc closes |

Every key can be changed in Options.

Chat commands follow the original client (`/help` lists them by group): `/e`, `/y`, `/b`,
`/r`, `/p`, `/guild …`, `/party …`, `/ignore`, `/trade`, `/sell`, `/bank`, `/repair`,
`/options`, `/events`, `/bounties`, `/who`, `/where`, `/desc`, `/report`, `/motd`, `/rules`,
and `/god …` for staff.
Saying something runs the original `MAPSAY` script of the zone you stand in
(`ZONESAY<zone>`, NPC quest dialogue). Clicking an NPC within its reach opens its
trade, bank, repair or sell window. Button lights follow `DrawInterfaceLights`
(lit when the nearest NPC trades, buys, banks or repairs).

### World maps

The original 1,520 maps of 12x12 tiles are stitched along their exits into 719
scrolling world maps ([the world merge](docs/world-merge.md)); the overworld around
Crendale is one 264x228 map. The view stays centred on your character and stops
scrolling at a map's edge; rooms smaller than the screen are centred. Warps still
work as before. Each original map's properties live on:

- **Zones** (rectangles) carry the name, music, Friendly/PK/Arena and other flags,
  weather and boot location. Where zones overlap the topmost one wins, property by
  property. By default there is one zone per original map, numbered like it.
- **Spawn areas** carry the monster spawns, and each has the original map's 21 monster
  slots, 80 ground-item slots, doors and reset timer.
- **NPC placements** stand on a tile with a radius: you trade with the nearest NPC
  whose radius reaches you, or click it.
- Every original script was converted to world coordinates (`MAP<m>_<x>_<y>` and
  `MAPCLICK` scripts are renamed to their world positions; `JOINMAP`/`PARTMAP`/
  `MAPSAY` scripts of an original map became `JOINZONE`/`PARTZONE`/`ZONESAY`).
  `/god warp` and the developer map jump still accept original map numbers.

## Inspector (staff editors)

Open **http://127.0.0.1:8091/inspector** with a staff account (access level 1 or
higher, granted with `ODYSSEY_ADMINS`). If you're already signed in to the game in
the same browser, the inspector reuses that session. It replaces the original
client's built-in editors:

- **Maps:** a scrolling, zoomable (100/50/25%) view of a whole world map. Paint the six
  tile layers and both attribute layers across blocks, using the original attribute
  data fields (warp, key, object, touch plate, damage, directional wall, light);
  painting an empty block adds it. It supports fill, an eyedropper and undo/redo.
  The Zones, Spawn areas, NPCs and Edges tabs draw those regions over the map: click to
  select, drag to move, drag a border to resize, Shift-drag to add one, and edit each in
  its form (zone name, music, flags, weather and boot, each inheritable; monster
  spawns; NPC and radius; blocked or warping edges). The Map tab sets the name and size
  and jumps to an original map. Search the list by name or original map number (`#118`).
  Saves send only the changed blocks.
- **Content:** objects, monsters (stats, flags, loot), NPCs (texts, services, sale
  items), spells, prefixes/suffixes and guild halls.
- **Scripts:** view, edit, create and delete scripts (access level 2+, as the
  original `/god editscript`). The editor checks as you type and again before every
  save: syntax, a `Main` procedure, declared variables, known functions with the right
  number of arguments, natives this server provides and `GoTo` labels. A script with
  errors is never saved, and each error links to its line. Saved scripts run at once;
  saving an empty script deletes it, as in the original.
- **World:** the original server's options (its `frmOptions` "Odyssey Server
  Options", the World data row): message of the day, maximum level, death time,
  object reset time, the seven stat bonuses, guild levels/costs/members/upkeep, the
  money object, skill reward objects, the five start locations with their wake-up
  messages, and the eight starting objects. Saving (access level 3+) applies them to
  the live world and recalculates everyone online. Below them are the 256 world flags
  (`GetFlag`/`SetFlag`) with their live values and the scripts that read and set each
  one; access level 2+ can change a flag.

Edits are saved to `<save>-content.json` beside the save file; the exported game data
is never modified. Each record or script can be reverted to the original. Map, object, monster,
NPC, spell and hall edits apply to the running world immediately; players on an edited
map see it redraw. Prefix/suffix edits apply after a restart. Original scripts that
read map or object data directly still see the original values until the server
restarts.

## Current state (2026-12-05)

Working and verified against the live server (tests and a real browser):

- **Accounts and characters:** creation, password change and reset by email, bans, staff access levels, reports (players and bugs) reviewed in the inspector.
- **Original new-player flow:** JOINGAME warps players under level 10 to the tutorial, "Welcome to The Odyssey Online Classic II!" (map 677).
- **World:** scrolling world maps stitched from the original maps, movement and running, warps, doors, touch plates, and **script tiles** (1,829 original `MAP<m>_<x>_<y>` scripts, converted to world positions).
- **Combat:** shared monsters and combat with XP and levels, death and resurrection.
- **PvP:** guild members anywhere, or anyone in PK zones; killers of non-criminals become criminals.
- **Items:** inventory and equipment, including rings and **projectile weapons with ammunition**. **Every item's original `USEOBJ`/`GETOBJ`/`DROPOBJ` script** runs.
- **NPCs:** trade, selling, bank, repair, **NPC chatter** and **MAPSAY quest dialogue**.
- **Spells:** every class spell, via its unchanged `spell<n>` script.
- **Script commands:** the original **`COMMAND` scripts**, including `/party …`, quests, rolls and the staff `/globaltimer`.
- **Quests (a web-port addition):** quests edited in the inspector, a waypoint that leads through the whole quest (warps, mazes, levers and touch plates, fetching keys before their doors) to where `CompleteQuest` is called, and step-by-step guides with map pictures at `/quests/` (linked from the in-game Quests panel). `tools/original_quests.py` added the original dungeons as quests.
- **Chat:** say, emote, yell, tell, broadcast, guild chat, Look and descriptions.
- **Guilds:** create, invite, join, ranks, kick, bank, declarations, **halls, MOTD, uniforms, daily upkeep**.
- **Daily cycle:** "A new day dawns…" and the DAYTIMER script; the MINUTETIMER script every minute (day/night light, jail, event timers).
- **Lighting and weather:** indoor/always-dark maps, map lights, player lights, the day/night outdoor level, rain and snow.
- **Staff `/god` commands:** every original subcommand and abbreviation (global, chat, warp, warploc/savewarp, nextmap/prevmap, warpme, warptome, boot, ban, unban, editban (the ban editor), bans, motd, float, floatme, resetmap, disband, setname, setsprite, setstatus, setclass, setguildsprite, setmy*), plus `edit*`, which opens `/inspector`.
- **Client:** macros (Alt+F1–F10), original sound effects, `/who`, `/motd`, `/ignore`, the frame rate and ping beside the clock, and **map music** (`mus<N>.mid` recorded from Windows' own MIDI synth to Opus by `tools/record_music_windows.py`).

Staff access comes from the account; grant it with `ODYSSEY_ADMINS="name:4,other:1"`. The
original `BROADCAST` script disables broadcasts until a staff member runs
`/globaltimer <seconds>`.

`node tools/script_coverage.mjs` runs every original script in a live context, as a
player beyond slot 1. Every script runs cleanly (monster scripts are covered by
the monster suites). As in the original, every map number 1–3000 exists: a number
with no saved map is a blank map, so script and staff warps there work. Original map
numbers merged into a bigger map are not maps of their own any more.

There is one game mode: the live multiplayer world. Every player logs in with an
account (username and password); there are no anonymous sessions.

Known gaps:

- Password-reset emails need a working mail relay on the host (`SENDMAIL`).
- Not ported by design: the original's anti-cheat and spying (`/helpdes`, `/getp`,
  `/getwin`, `/getallwin`, scans, speed-hack and cheat reports, client version and
  computer-ID checks) and its secret admin commands (`/access` granted access 4,
  `/create` added fake players to the online list, `/shutdown`). Stop the server with
  SIGTERM/SIGINT instead; it saves the world first.
- Music is rendered with FluidSynth from Windows' `gm.dls`, tuned toward the Windows
  synth; it is close to, but not identical with, the original's playback.

## Scripting status

All 2,826 original scripts are kept unchanged (converted only to world coordinates).
`node tools/script_coverage.mjs` runs every one in a live game context: the 2,719 that are
not monster scripts all run without an error, and the 107 monster scripts are exercised by
the monster test suites instead. Running without an error is not proof that a script does
exactly what it did in the original; behaviour is checked feature by feature in the tests.

## Verify

```sh
npm test
npm run test:maps
node tools/audit_scripts.mjs
TMPDIR=/tmp node tools/script_coverage.mjs
```

`npm test` recursively discovers feature suites under `tests/`. Python map tests
live under `tests/maps/`. Manual probes are in `tools/debug/`, outside automated
test discovery. Run commands from the project root unless a tool documents otherwise.

`npm test` runs the 739 JavaScript tests 16 files at a time (about a minute). Some server
tests need a writable temp directory (`TMPDIR`). Tests drive the real server through
`tests/helpers/live-world.mjs`.

The script audit updates `qa/scripting/coverage-summary.json` (natives counted from the
live server); source-bearing reports stay private.

## Saves and privacy

`npm start` uses `.saves/sessions.json` by default (`SAVE_FILE` to change it; never point two
processes at the same save). Beside it:

- `sessions.json.journal`: each committed change since the last whole save, one line each
  (folded into `sessions.json` when it grows and on every clean stop);
- `sessions-world.json` (ground items, doors, flags), `sessions-content.json` (inspector
  edits), `sessions-guides.json` (worked-out quest guides), `sessions-reports.json`, and
  `sessions-prefs/` (each character's settings).

Saves hold accounts and session tokens: `.saves/` is never committed or served, sessions
are sent only in a header (never in an address) and passwords are stored as scrypt hashes.
A save that fails validation stops the server rather than being overwritten.

## Project layout

```text
server.mjs        entry point: createServer() builds the game and routes requests
server/           the server by concern (saves, guides, clock, content, ...); routes/ per API area
game/             server engine code (.mjs only), one folder per domain (chat/, world/,
                  monsters/, scripting/ ...; see docs/project-layout.md)
public/           browser client: app.mjs wires the page (start-up, keys, forms), client/ holds
                  its parts (connection, viewport, windows, quests, commands, ...); /inspector
assets/           client artwork, sounds and map music
data/
  game/           everything the server loads: catalog, monsters, NPCs, spells,
                  classes, halls, scripts.json (all 2,826 scripts, world coordinates),
                  policies, maps/ (world maps), legacy.json (original map -> world)
  world/          hand conversions of scripts and monster-script corrections
  source/         original exports the tools regenerate data/game from:
                  schema.sql, tables/*.csv, maps/ (raw dumps), script-memos/,
                  game/ (original 12x12 maps, scripts and positions before stitching)
tools/            export/decode/audit tools; tools/debug/ manual probes
tests/            node:test suites (npm test) and tests/maps (npm run test:maps)
docs/             reference notes (qa/: local tool output, not kept in git)
.saves/           live saves, backups and the local archive (git-ignored)
originalsource/   your OdysseyClassic VB6 source, read by some exporters (git-ignored)
```

Exporters write `data/game/*.json` from `data/source/`, for example
`python3 tools/export_halls.py`; `tools/decode_maps.py data/source/maps data/source/game/maps data/source/decoded-maps`
rebuilds the original maps and `node tools/stitch_world.mjs` stitches them into the world maps
(and converts the scripts). Nothing in `data/` is served over HTTP.
See [map extraction and decoding](docs/reference/map-decoding.md).
