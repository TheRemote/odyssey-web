# Odyssey Classic web port roadmap

## Status update — 2026-11-29, seventeenth pass (server optimization, bug check, module layout)

- **Optimization** (16-bot soak, p99 event-loop delay 105 → 29–36 ms; 40 bots median
  52 → 36 ms): per-context re-validation of every hosted monster area removed (the
  shared state is validated per area as it runs); monster slot remnants stored only for
  slots that held a monster (area state 4x smaller, so every rollback snapshot is);
  the live roster, timers, guilds and open doors built once per tick; ground areas
  synced in place. Next scaling step: publishing recomputes every client's view after
  every commit (quadratic in players); limit it to clients near a change.
- **Bug check:** an API fuzzer (2,066 malformed requests over every route: no 5xx) and
  broad soaks (items, bank, shops, tells, guilds, PvP, spells, skills, /god). Fixed:
  hook scripts declaring more parameters than the server passes (JOINZONE305) failed on
  leftover Parameter() values of the other type; Ancient Battlegrounds' spawn of monsters
  363/364 (not in the original monster table) failed the whole tick for everyone on the
  map. A flaky test (a save landing between rename and mkdir) made atomic.
- **Module layout:** `game/` is now one folder per domain (accounts, chat, players,
  combat, monsters, items, npcs, guilds, world, scripting, live, editor) with plain names
  (see docs/project-layout.md). Chat was spread over `chat-system.mjs`, `map-chat.mjs`
  and `private-tells.mjs`: it is `game/chat/public.mjs` (say, emote, yell, broadcast,
  guild), `tells.mjs` and `flood.mjs`; the client's chat history is `public/chat.mjs`.
  The unused `public/combat.mjs` (an old encounter UI) and its test are removed.

## Status update — 2026-11-29, sixteenth pass (Double Monsters, chasing across zones, frame spikes)

- **Double Monsters** never worked, even in the original (modServer.bas:973 compared
  ExamineBit's 0/255 with True, -1, so odd spawn slots never filled). It works now, set
  on the spawn area or on the zone over it.
- **Monsters chase across zone borders:** crossing into another area of the same world
  map no longer clears the monsters chasing you; a target beyond a monster's 10-tile
  leash is dropped and it wanders home.
- **Frame spikes (90–135 ms `requestAnimationFrame` warnings):** the first frames on a
  map built every visible tile block and the zone grid at once. A frame now builds at
  most two blocks (the rest draw tile by tile once) and blocks next to the view are
  built in idle time; the zone grid builds from numeric ids (overworld 11.6 → 0.8 ms);
  the light map is computed at half resolution and scaled up smoothly (a quarter of
  the work, same look). Render time while running at night: 1,041 → 637 ms per 12 s.
- **Password forms** have hidden username fields (the browser's accessibility warning).

## Status update — 2026-11-29, fifteenth pass (trees across block seams)

- Each original map was edited alone, so a trunk on a map's top row had its treetop on
  the bottom row of the map above, where the original Trees button put a generic top (56
  or 497) whatever the trunk. Stitched, 390 such trees showed the wrong top (or none).
  `tools/stitch_world.mjs` now gives every seam trunk its matching top (the Trees
  button's pairs); 576 seam trees now match. Left as the original had them: trees
  inside a block (79 trunks, 225 tops), 19 trunks under other foreground, and 490
  treetops over empty space or non-trunk tiles. Test added.

## Status update — 2026-11-29, fourteenth pass (editor Trees/Grass, roaming monsters)

- **Map editor Trees and Grass buttons** (frmMain lblEditMode 10/11): re-roll the trees
  (trunk among the original 11, with its treetop on the tile above) or the grass ground
  tiles (33, 568–595: 4 in 5 plain, else flowered) of the 12x12 block last clicked, as the
  original did for its map. Undoable; saved with the map.
- **Monsters roam past their area:** up to 10 tiles (`LEASH`) outside their spawn area,
  chasing or wandering; an idle monster outside its area heads back three steps in four.
  Monster lookups (attacks, clicks, blocking, aggro, visibility, simulation) search
  areas within the leash, and monsters of different areas no longer stack on one tile.
  Tests: the leash holds and strays return. Soak: no errors, 17 ms median loop delay.

## Status update — 2026-11-29, thirteenth pass (smoother movement and a faster server)

Measured in a real browser while walking and running on the overworld (frame times, camera
movement per frame, step cadence, CPU profile), with and without 80 ms of simulated latency,
and on the server with a 16-bot soak.

- **60 FPS instead of 30.** The client drew only when 26 ms had passed (every other frame at
  60 Hz); with a scrolling view that showed as judder. It now draws every display frame.
- **Even motion.** Sprites moved 2 px per 26 ms tick, so the camera jumped 2, 4 or 8 px
  between frames; motion is now sampled continuously at the same speed (a step still
  takes 416 ms walking, 208 ms running): 1–3 px per frame.
- **Movement prediction**, as the original client did (CheckKeys/MoveToTile moved locally
  first): a step onto a plainly walkable tile starts at once and the server confirms it;
  walls, doors, warps, edges, script tiles and monsters still wait for the server, and a
  refused step walks back to the server's position. With 80 ms latency a step took 517 ms
  with a stop after every tile; now 417 ms with no stops.
- **Other players and fast monsters** stepping faster than a walk are animated at running
  speed instead of jumping.
- **Tiles drawn once per 12x12 block** into cached images (below/above the actors, per
  animation frame; a door redraws only its block) instead of ~1,000 tile draws a frame.
- **Lighting** reuses the last light map when nothing changed and skips per-pixel tile
  lookups (about 0.5 ms a frame at night). The HUD, spell list and open window redraw
  only when what they show changed, not on every monster or player step.
- **Server tick:** every 50 ms the tick made one commit (a full rollback snapshot of the
  shared world) per map with players; it now makes one per tick, re-running map by map
  only if a map's frame fails (so only that map's players are faulted; test added).
  16-bot soak: event-loop delay median 60 → 12.5 ms, p99 215 → 83 ms, twice the actions
  handled, no errors.
- Main-thread time while walking: 12–21% → 4%. `?perf` in the URL records per-frame
  camera samples for measuring this again.

## Status update — 2026-11-29, twelfth pass (zone checks after the world merge)

- **Safe-zone label:** verified working: the map title turns cyan in Friendly zones and red in PK zones as you walk across zone borders (browser, normal and staff accounts). Around Crendale it stays white because the original data has no Friendly maps there: only 5 of the overworld's 269 zones are Friendly (Dragonia, Castle Dragonia, The Sanctuary). Kept as in the original, by request.
- **Darkness per zone:** indoor and always-dark zones were applied to the whole screen from the player's zone, so stepping into Haunted Clearing darkened the lit graveyard beside it. Each tile now takes its own zone's darkness, and lights add the darkness where they stand.
- **Fallback respawn** (damage tiles) used world map 1 at (5, 5), an empty corner of the stitched overworld; it is now original map 1's boot location in Crendale.
- **`MAPSAY` scripts of blank maps** (444, 1463) are now `ZONESAY`, the hook chat runs.
- **Audited (unchanged from the original data):** 33 warp tiles and 30 boot locations land on walls, 104 warps lead to maps with no data, 352 `MAP` scripts sit on tiles without the script attribute, 294 script tiles have no script. 24 places show a neighbouring block but an original one-way exit warps elsewhere (e.g. south of original map 60 shows Tal von Ubel but leads to The Sanctuary).

## Status update — 2026-11-29, eleventh pass (the world merge: scrolling world maps)

See [the world merge](docs/world-merge.md) for the design.

- **Scrolling maps.** The 1,520 original 12x12 maps are stitched along their exits into 723 world maps (`tools/stitch_world.mjs`); the overworld around Crendale is one 264x228 map. The view keeps the player centred and stops at a map's edge; rooms smaller than the screen are centred. Warps work as before. Everything uses world coordinates; `data/game/legacy.json` maps each original map number to its world map and block.
- **Zones** (rectangles: name, music, flags, weather, boot; topmost wins per property) replace per-map Friendly/PK/Arena flags, music and names, one per original map by default. **Spawn areas** keep each original map's monster spawns, 21 monster slots, 80 ground-item slots, doors and reset timer. **NPCs** stand on a tile with a radius; the nearest whose radius reaches you trades, and clicking one opens its menu.
- **Every original script was converted.** 765 automatically (positions, map comparisons, map-edge bounds, slots of the player's area, stored maps) and 63 by hand (`data/world/script-conversions.json`, each pinned to its original's hash). Tile scripts are renamed to world positions (`MAP<W>_<X>_<Y>`, `MAPCLICK`); an original map's `JOINMAP`/`PARTMAP`/`MAPSAY` became `JOINZONE`/`PARTZONE`/`ZONESAY` of its zone. New natives: `PlayerInArea`, `GetAreaPlayerCount`, `MapAreaMessage(AllBut)`, `NearbyMessage(AllBut)`, `ResetMapArea`, `GetZoneName`/`IsFriendly`/`IsPK`/`IsArena`, `GetMapWidth`/`Height`, `GetMonsterBase`, `GetObjectBase`, `GetPlayerArea`. Say/emote reach players in sight, yell twice as far.
- **Inspector map editor** for world maps: a scrolling, zoomable view; tiles painted across blocks; zones, spawn areas, NPC placements and edges drawn over the map and edited in place; saves send only changed blocks.
- **Saves migrate on load:** player positions convert to world coordinates once (the save is marked `worldMerge`); ground items, doors and monster state from before the merge are dropped.
- **Performance:** a 16-bot soak showed the world maps' extra hosted areas made every command copy far more state. Fixed: session snapshots no longer copy the shared monster state through each player; timers and absent hooks no longer stage a copy of the whole script context. The soak now runs at about 55 ms median / 180 ms p99 event-loop delay (main before the merge: 45 / 188), with no errors.
- **Verified:** 620/620 tests; every original script runs (2,719, 0 errors, as before); browser checks of scrolling, zones, NPC menus, two players and the editor.

## Status update — 2026-11-28, tenth pass (combat feedback, status, test accounts)

- **Monsters never showed their attack frame.** Their attack events lacked the monster number and direction, so the client (which checks both against the monster it draws) dropped every one. The events now carry both, and the client animates hits on every screen on the map (misses don't animate, as in the original).
- **No damage numbers when attacking monsters.** Packet 44 (melee, magic, projectiles and the `AttackMonster`/`MagicAttackMonster` natives) now puts the damage in bright red, or "Miss!" in yellow, over the monster for everyone on the map. A monster's blows show over its victim (packets 111/117). One-digit numbers get through; script float text still needs two characters, as in the original.
- **Monster HP bars** show only once the monster is below full health (for whoever hit it, or for staff).
- **`/god setmystatus` had no visible effect:** the client ignored status. Names now use the original StatusColors table (`modOdyssey.bas CreateStatusColors`, `DrawNextFrame`):
  - status 0 keeps the guild colour; murderers (1) flash dark red; 24 is rainbow;
  - 9 shows no name; 25 hides the player entirely (and they can't be clicked or attacked);
  - your own name follows the same rules: grey, or cyan in a guild, instead of the fixed pale yellow.
  - Your own status is part of `identity`, so its changes are streamed to you. `SETMYSTATUS` follows `frmMain.frm`: any staff level, above 0, capped at 25.
- **Housekeeping:** the 17 unnamed level-1 `test…` accounts were removed from the 8091 save (only `theremote` remains). Several tests built temp folders from `process.env.TMPDIR` and crashed when it was unset; they now use `os.tmpdir()`.
- **Verified:** in a browser with two players (damage over the rat for both, the rat's attack frame, no bar at full health, the green status-21 name on both screens). All 2,826 original scripts still run (2,719 ok, 0 errors, 107 skipped).
- **Tests:** 614/614 (twice).

## Status update — 2026-11-28, ninth pass (top-to-bottom check before fundamental changes)

- **Verified:** a fresh clone passes (606 + 1 skipped without `originalsource/`; Python map tests pass); the suite passed 4 times in a row (parallel and serial, no flakiness); every source file parses; every export (11 JSON exports, the script corpus, all 1,520 maps and decoded binaries) regenerates byte-identical from `data/source` (the corpus only had a stale provenance path, now refreshed); the live 8091 save loads; static serving rejects every traversal probe; security headers (CSP, nosniff, frame-ancestors) are set; the API fuzzer finds no 5xx; all 2,826 scripts run with zero errors; soaks of 5–60 bots (up to 90 s, with restart) show no server errors and stable memory; the browser monkey test shows no client errors.
- **Fixed:** `BootPlayer` (staff `COMMAND` and the CTF maps) always failed as "unsupported"; it now boots like the original (reason shown to everyone; access 4 exempt), and every boot/ban shows the player why on the sign-in screen. `Val` now follows VB's `Val` under `On Error Resume Next` (hex/octal `&H`/`&O`, `D` exponent, type suffixes) instead of failing the script. `SetInvObjectVal` on a stack to 0 uses it up instead of failing. Three natives still capped maps at 2151 (`SetPlayerDirection`, player float text, base `GetPlayerMap`), which failed on blank maps 2152–3000. Failed sign-ins are throttled (5 a minute per account, 20 per address).
- **Capacity (measured, not changed):** with players acting about 3 times a second, 20 players run at a median event-loop delay of ~30 ms (p99 ~130 ms); 40 saturate (median ~230 ms). The cost is architectural: the world ticks 20×/s and commits once per occupied map, and every commit snapshots, mirrors and serializes all sessions and accounts and rebuilds a view for every client (`structuredClone` is ~43 % of CPU). Options: one commit per tick, dirty-tracked persistence instead of whole-world checks, and skipping clients whose view inputs did not change.
- **Tests:** 610/610.

## Status update — 2026-11-28, eighth pass (bug hunt)

Found with an API fuzzer (every POST route, malformed and edge inputs: no 5xx), a multi-bot soak test (random play on a live server with ticks, monsters, PvP, shops, bank, bows, skills, spells; then a save/reload) and a browser monkey test:
- **Sprites corrupted the saved class look.** `SetPlayerSprite` (the original `Sprite` script runs it on every respawn) and `SetPlayerGuild` wrote costumes/uniforms into the stored sprite; every view of that player then failed ("Invalid appearance state") and a save made then would refuse to load. `/god setclass` did the same by changing class without the sprite. Now the stored sprite is always the class look; costumes and script sprites are an override (for any target player, not only the script's own), a member set to their own guild's uniform simply wears the live uniform, `GetPlayerSprite` returns what is shown, and an old mismatched sprite is repaired on load. `/god setclass` also restores HP/energy/mana as the original did.
- **The script natives never saw the guild store** (guild sprites read as 0 in the live world); now wired.
- **A reconnect made a player leave and rejoin the game** (left/joined announcements, `PARTGAME`/`JOINGAME`; `JOINGAME` sends players under level 10 to map 677). Editing the map a player stood on could trigger it. A closed stream now has a 5 s grace period: a reconnect keeps the slot silently.
- **Logging in again while online, or changing the password,** dropped the old session without `PARTGAME` or "has left the game!"; it now leaves properly once the password is verified (a wrong password still changes nothing).
- A player's description is white text, as in the original; a client set of attacked monsters no longer grows forever.
- **Tests:** 607/607.

## Status update — 2026-11-28, seventh pass (World options and flags in the inspector)

- **World tab in `/inspector`:** the original server's options form (the `Data` row; `tools/export_world_options.py` → `data/game/world-options.json`, field names unchanged) and the 256 world flags.
  - Options apply live when saved (access 3+; edits stored as differences in `<save>-content.json`): every consumer now reads them (character stats and maximum level, regeneration, stat natives, death time, start locations, object reset time, guild rules, money object for banks/shops/guilds/repairs, skill rewards). Everyone online is recalculated, as `frmOptions` did; a lowered maximum level lowers higher players, online and on load (the original clamped at login).
  - Newly ported along the way: new characters start at start location 0 with the eight starting objects; respawning players get the start location's message ("You wake up at the Inn in Crendale."); `/god motd` stores the MOTD as a world option.
  - A fresh server shows the original MOTD; an existing save keeps its own until it is edited.
  - `MapResetTime`, `BackupInterval`, `ServerPort` and the repair costs are shown as stored-only: the original never used `MapResetTime` or the repair costs, and the web server saves continuously and has its own port.
  - World flags: live values (refreshed every 5 s), the scripts that read/set each flag, editing at access 2+, saved with the world.
- **Tests:** 603/603.

## Status update — 2026-11-28, sixth pass (skills, sharper interface)

- **Skills are ported** (`game/skills.mjs`, `POST /api/skill`). Earlier notes called the skill system dormant ("packet 78 is never sent"); that was wrong: `DirectXClient/modSkills.bas UseSkill` sends it for every skill.
  - Fishing, mining and lumberjacking follow the client checks (facing water/ore/tree, tile attribute 13/14/16; 5 energy; 500 ms between uses; not dead) and `Server/modSkills.bas ProcessSkillData` (success at `20 + Level/5`%, 1 skill experience per success, level up at `Int(5 × Level^1.3)`).
  - A success rolls the reward (fish/ore 60/30/10%, lumber 1/3/5), runs the original `CATCHFISH`/`MINEORE`/`CHOPLUMBER` with Parameter(1) = the reward, then gives it. Reward objects are the original World settings (Data.csv), asserted by a test. The map sees the swing and the "Caught/Mined/Chopped" float text.
  - Cooking, enchanting and smithing are listed for staff only, as in the original; using them runs `SKILL<n>` (none exist in the corpus).
  - Skill levels and experience are saved with the character. `GetPlayerSkillLevel`, `SetPlayerSkillLevel` and `GivePlayerSkillExp` now keep level and experience as the original did (they used to add experience to the level).
  - The Skills panel shows the original "Name - Level N" list with the experience bar. A hotkey's own key now uses a selected spell or skill instead of rebinding it.
- **Magic levels:** `GetPlayerMagicLevel`/`SetPlayerMagicLevel`/`GivePlayerMagicExp` cover spells 1–255 with level and experience (they took spells 1–10 and added experience onto the level); the Magic list shows "Name - Level: N" with the experience bar.
- **Completion audit** (every client→server opcode, server→client packet, chat command, error message and form of the original client and server, compared with the port). Found and fixed:
  - **New players never got `JOINGAME`** on their first session (the browser connects before the character exists), so no newbie-area warp or welcome. Joining now happens once the creator finishes.
  - **Announcements:** "<name> has joined/left the game!" and "All hail <name>, a new adventurer in this land!" (status 2 for a new character, cleared on disconnect); logout, boot and ban also leave the game (`PARTGAME` ran only on a closed socket). Death messages for monster kills, murders/justice, and damage tiles (with "Dead!" and the death sound on the map); "Your <object> breaks!"; "Level Up!  You are now Level N!".
  - **`SetPlayerIsDead` did nothing** (it set an unused field): it now kills for 15 s or revives in place, so the cleric resurrection and the other `CLICKPLAYER` click spells (telepathy, sacrifice, evil eye, damnation) work; their "not yet supported" refusal is gone.
  - **Lost script output:** a tick's own-player script lines (timer scripts such as `jailtimer`) were blanked, and a tick with regeneration or a projectile dropped the monster phase's notices and deliveries. Own lines now keep their colour and sound as notices.
  - **Chat flood control is the original's:** one timer for say/tell/emote/yell/guild/broadcast (broadcast costs 1500 ms, not 1200); overflowing it autosquelches (Flag 41 = 5, "<name> has been autosquelched!", lifted by `jailtimer`); jailed, squelched or dead speakers get "Nobody hears your pitiful cries.". Guild chat had no checks at all.
  - **Clicking a tile** describes it ("You see a Rat!", "You see 25 Gold Coins!", "You see a Short Sword!  Condition: Fair (72%)", "You see nothing special.") and runs `MAPCLICK<map>_<x>_<y>` on attribute-12 tiles (`POST /api/click`).
  - **HP bars** use the original art: a monster's bar once you have attacked it (always for staff); an injured guild member's vertical bar for guildmates, allied guilds and staff (`SendHPUpdate`).
  - **Guild:** founders reset the guild kills/deaths (opcode 102); lords clear the guild uniform (opcode 101).
  - **Delete account** (opcode 4) in Options, with the original's two confirmations plus the password; it leaves the guild first (`DeleteCharacter`).
  - **Ban editor** (opcode 58): `/god editban <account> <days> [reason]` sets or lifts a ban, online or not.
  - **PvP refusals** in the original order and words (friendly area, not in a guild, too far, target not in a guild), checked before the swing wears the weapon; PgUp/PgDn scroll the chat; several messages use the original wording.
- **Not ported by design:** `/email`; the anti-cheat/spying commands and reports; the secret admin commands (`/access`, `/create` fake players, `/shutdown`).
- **Blank maps:** every map number 1–3000 exists, as in the original (`Map(1 To 3000)`); a number with no saved map is blank (no name, tiles, exits or monsters) and players can be warped there (`game/map-table.mjs`). The 205 tile scripts that warped to such maps used to fail; all 2,826 scripts now run without errors.
- **Sharper interface:** 4× interface art in `assets/hd/` (`tools/hd_interface.py`).
- **Tests:** 596/596.

## Status update — 2026-11-28, fifth pass (single live mode, accounts only)

- **The single-player mode is removed.** There is one game: the live multiplayer
  world on the original-source engine.
  - `createServer` has no `live`/`monsterEngine` options.
  - `/api/session` and `/api/tick` are gone.
- **The old engines are deleted:** `game/combat.mjs`, `characters.mjs`, `death.mjs`, `encounter-hooks.mjs`, `script-hooks.mjs` and `consumables.mjs`.
  - `SourceCharacters` holds the full character rules.
  - Monster movement lives in `game/monster-motion.mjs`.
  - `GroundItems` is only the object table for the shared ground.
- **Single-player script functions are removed:** 33 base natives whose behaviour assumed one player (world flags, per-player ground, roster lookups, broadcasts, INI, guild records, PvP, `GetPlayerIsDead`), plus dead duplicate definitions. The live versions are the only ones.
- **Shared doors only:** `world.move`, keys, script tile reads (`c.openDoors`) and map resets all use the shared door table. Doors close after more than 10 s (`Tick - T > 10000`), as in the original.
- **Accounts only:** every session must belong to an account. The anonymous-traveler claim path and the load-time migration are gone. The saves were cleaned once: 20 anonymous sessions removed from 8091 (38 → 18) and 20 from 8092 (55 → 35), plus the retired per-player fields. Backups are in `.saves/backups/pre-account-only-20261128T231651Z/`.
- **Fixes found along the way:**
  - dead players' items now fall on the shared ground (they used to vanish into a private per-player list);
  - shop trades run `GETOBJ`/`DROPOBJ` for every offer, as the original does (103 more offers available; no class or level gate);
  - equipping runs `USEOBJ`;
  - spells 117, 175 and 255 use their original scripts.
- **Tests:** 569/569. Single-player API tests are replaced by `tests/multiplayer/gameplay-api.test.mjs` on the real live server (`tests/helpers/live-world.mjs`).

## Status update — 2026-11-28, fourth pass (port complete)

- **Script coverage:** every reachable original script now runs cleanly in `tools/script_coverage.mjs`, with 0 errors outside the export gap. The 205 tile scripts that still fail warp to maps absent from the exported data, and the 107 monster hooks are covered by the monster tests.
- **Natives now follow the original's zeroed records** instead of failing:
  - `GetObjectName`/`GetObjectType` outside 1..MaxObjects;
  - `HasObj` on unknown objects;
  - `GetMonsterTarget` on empty slots;
  - character effects aimed at an empty slot.
- **Live monster natives** read any map and return the target's player slot (`GetMonsterTarget`/`SetMonsterTarget`/`GetMonsterX`…).
- **Other live natives:** `CreateMapFloatText` reaches any map, `ReadIniInt` works, and `GetPlayerIP` returns the connection address (runtime only, not saved).
- **PvP:**
  - projectiles stop at players (client pttProject rules: a guild member's shot passes through guildless players on normal maps);
  - magic projectiles use `MagicAttackPlayer` (no range limit, concentration bonus, magic armour);
  - other projectiles use `ProjectileAttackPlayer`;
  - `MagicAttackPlayer` is now a player-vs-player call; it was previously treated as a monster attack.
- **Script sprites** (`SetPlayerSprite`, `/god setsprite`) override the guild uniform and class look for everyone, including yourself, until `SetPlayerSprite(p, 0)` or `/guild sprite` restores it.
- **Staff commands:** all original `/god` subcommands and abbreviations:
  - `resetmap`, `float`, `floatme`;
  - `disband`/`delete`/`remove`, `setguildsprite`;
  - `savewarp`/`warploc`, `nextmap`/`prevmap`;
  - `setmy*`;
  - `edit*` opens `/inspector`.
- **Player commands:**
  - `/who` covers the whole server;
  - added `/ping`, `/motd`, `/framerate` and `/ignore`;
  - `/guild` gained `buy`, `who`, `edit`, `hallinfo`, `balance`, `sprite`, `motd` and `help`.
- **Not ported by design:**
  - `/helpdes` anti-cheat spying (Windows process and window lists);
  - `/email` (accounts have no e-mail);
  - (the skill system was listed here in error; it is ported in the sixth pass).
- **Multiplayer audit:** every native used by the corpus was classified (player-first routed, live override, or pure).
  - Fixed `GetTileAtt` (shared doors), `GetGuildHall` (shared guilds; it threw for real guilds), `CanAttackPlayer` and `CreatePlayerEffect`.
  - Script `ResetMap`, the rejoin-after-vacancy reset and `/god resetmap` now reset the *shared* ground (keeping Att 5 items) and doors.
  - Still single-player-only, but not used by the live server: the non-live server mode, the "reviewed" combat engine (`game/combat.mjs`, `game/death.mjs`, `game/characters.mjs`) and SharedWorld's own flag table, which nothing sets.
- Gates: 721/721 JavaScript tests.

## Status update — 2026-11-28, third pass (world clock, lighting, server-wide scripts)

- **MINUTETIMER** (frmMain MinuteTimer) runs every 60 s on the live server. Its
  sub-scripts now run to completion: LightTimer, JailTimer, Artifacts and the
  event timers.
- **World.Flag is one server-wide table**, as in modScript.bas; it was previously
  per player. Existing per-player copies are merged into it once, on first start.
  It is persisted in the world save and rolled back with failed commits.
- **Lighting and weather** are ported from odysseydll (`public/lighting.mjs`):
  - indoor and always-dark maps;
  - Att 19 lights, Att 20 dampening and Att 22 outdoor tiles;
  - player lights;
  - the day/night outdoor level from `SetOutdoorLight`;
  - rain and snow (`flags2` bits 0 and 1).

  There is a "Lighting" option to turn it off.
- **Server-wide script output:**
  - `GlobalMessage` and `MapMessage` reach every player, or every player on that map;
  - `PlayCustomWav` plays a sound for a player;
  - `GetMapPlayerCount` and `FindPlayer` use the live roster;
  - guild record natives (`GetGuildName`, `GetGuildSprite`, `GetGuildBank`, `SetGuildBank`, `GetGuildMemberCount`) read and write the shared guild table;
  - `BanPlayer` bans the player's account.
- **Script INI storage** (`ReadIniStr`/`WriteIniStr`) for the player market and guild boards is kept in the world save.
- **Empty player slots** in roster loops read 0 and ignore writes for every player-first native, including those that previously threw an error.
- The world is also saved on shutdown (SIGTERM/SIGINT), not only every 30 s.
- Gates: 715/715 JavaScript tests.

## Status update — 2026-11-28, second pass (gameplay scripts and remaining systems)

- **Original hooks now drive gameplay** through `SourceCombat.runHook`:
  - JOINGAME and PARTGAME;
  - tile scripts and touch plates;
  - USEOBJ, GETOBJ and DROPOBJ (a generic Use Object path following `modProcess.bas` Case 10);
  - every `spell<n>`;
  - COMMAND, MAPSAY, BROADCAST and DAYTIMER.

  Script messages to *other* players are delivered (`notice` stream events).
  Effects and projectiles are rendered with the original sprite tables.
- **Multiplayer native authority fixed:** natives previously only worked for whoever
  held player slot 1. Player-first natives now act on the named roster player, and
  empty slots read as zero, as in VB.
- **Native fixes from the original:**
  - TakeObj/GiveObj with amount 0;
  - NULL-BSTR STRING parameters;
  - `Random(0)`;
  - live `OpenDoor` (shared, any tile);
  - `NPCSay` and `MapMessageAllBut`;
  - unused guild Sprite 0.
- **Added systems:**
  - PvP (opcode 25) with criminal status;
  - projectile weapons and ammunition (opcode 72);
  - all rings in live combat;
  - guild halls, disband, MOTD, uniforms and daily upkeep;
  - NPC chatter after say;
  - staff access, bans, server MOTD and `/god` commands;
  - macros and map music.
- Coverage tool: `tools/script_coverage.mjs`. Gates: 707/707 JavaScript tests.
- **Still not ported** (all resolved in the fourth pass above):
  - world editors (now `/inspector`);
  - the skill system (ported in the sixth pass; it was not dormant);
  - `/god resetmap`;
  - projectile hits on players;
  - the reachable scripts that still lacked natives.

## Status update — 2026-11-28 (client rebuild and corrections)

The browser client was rebuilt as the original `frmMain` interface (800×600,
original artwork, menu buttons and lights, HEML bars, 5×4 pack with equipment
row, overlay windows, chat pane with original command syntax and colors). The
old single-page dev panels were removed.

While doing this, several earlier "deployed/verified" claims below turned out to
be wrong. They are now fixed and covered by `tests/multiplayer/chat-guild-sell.test.mjs`
and the updated monster flag tests:

- **Server crash:** the periodic world save iterated a non-existent
  `simulation.maps` and killed the process 30 s after start. Monsters are no
  longer serialized (they respawn from map definitions) and save errors are logged.
- **Chat:** `say` was routed with the wrong field and `broadcast`/guild chat
  called a hook API that does not exist, so none of them delivered. Say now
  reaches the map, broadcast every player (−5 mana), guild chat members only.
  `MAPSAY<map>` and `BROADCAST` now run the unchanged original scripts (string
  parameters were added to the runtime), which enables NPC quest dialogue.
- **Monster flags were inverted:** bit 0 is the guard flag (only criminals),
  bit 1 supersight, bit 3 friendly (`modMovement.bas:80-82`, `modMonsters.bas`).
  Crendale Guards previously killed every new character.
- **Guilds** were unusable (client-chosen IDs, anyone could set any guild bank,
  membership never reached sessions). Replaced by `game/guilds.mjs` with the
  original rules (create L50/999,999 gold, join L30/1,000 gold by invite,
  20 members, ranks, kick, pay, alliance/war, disband below 3 members).
- **Selling** to NPCs was missing; `ProcessSellItem` is now ported (`/api/sell`).
- A production `inventory give` cheat existed for one test; it is now test-only.
  The map-jump teleport is disabled unless `ODYSSEY_DEV=1`.
- The password-change form was never wired and its validator rejected normal
  passwords; both fixed.

Still open: MIDI music, guild halls, PvP, player-to-player trade, admin commands,
macros, and the large remaining scripting surface (2,826 scripts; most not yet
behaviorally verified). The main server on 8091 was **not** restarted by this
work; restart it to deploy.

---


Original source and databases at `originalsource/OdysseyClassic-master`
remain read-only. [Layout](docs/project-layout.md) · [Historical milestones](docs/history/milestone-roadmap.md)

## Current phase: whole multiplayer game port

The target is the whole original multiplayer game, not an offline simulation or
single-player product. The [active acceptance contract](docs/multiplayer/full-game-port.md)
tracks everything still required. Original script syntax/semantics and full
behavioral coverage remain acceptance requirements; registration or parse counts
are not completion.

The first live foundation is deployed on **8091**:

- Server-owned 50 ms clock and SSE push updates; no browser tick polling.
- Cached content-versioned maps and local tile animation, without tile arrays in
  gameplay updates.
- Connected player presence and a shared monster population/HP/target state.
- Cross-player/shared-state rollback, source player-slot contexts and tested
  stream/process-restart recovery without resetting saved characters.
- Fresh gates: **539 JavaScript passes, 2 map passes**. [Implementation and rollout evidence](qa/multiplayer/live-world/report.md).

Next required integration is shared map-owned ground objects/drops and doors,
with explicit migration/preservation of existing per-session history. Accounts,
identity/chat/trading, guilds/parties/PvP and every remaining original script/world
branch stay in scope. The [whole-monster contract](docs/combat/monster-system-completion.md)
is still open inside this larger goal. This foundation is not whole-game parity
or authorization for public Internet exposure.

## Shared key doors — live integration

Key doors (att=3) now open with correct key items via the shared doors engine.
Live HTTP/SSE tests verify shared key door visibility and peer access.
**664 JavaScript tests and 2 map tests pass.** Browser verified shared
Blood Key unlock on map 426, peer visibility and restart under normal
production entry. Key door events broadcast via SSE.
[Evidence and current main process](qa/multiplayer/shared-key-doors/report.md).

## Shared doors — live integration

Completed live integration of shared ordinary doors via `SharedDoors.openOrdinaryDoor()`
and `world.move()` delegation. Live HTTP/SSE tests verify shared door visibility,
expiry and cross-map isolation. **663 JavaScript tests and 2 map tests pass.**
Key doors and map reset/vacancy integration remain open.
[Evidence and current main process](qa/multiplayer/shared-doors/report.md).

## Shared ground-object slots and destruction — deployed

Natural objects and dynamic drops share one stable eighty-slot table per map.
GetObjNum/GetObjX/GetObjY/GetObjVal and DestroyObject read/erase those shared slots.
Global pickups remove the item for every viewer; empty coordinates are preserved and
reused by later drops. Serialized state survives restart without reviving erased
objects. **659 JavaScript tests and 2 map tests pass.** Browser verified shared
Gold Coin removal and slot reuse on map1799. Uncollected shared loot remains
runtime-only; shared ground readers, destructors and full reset integration
remain open.
[Evidence and current main process](qa/multiplayer/shared-ground-slots/report.md).

## Shared script-created loot — deployed

Unchanged SpawnObject calls from source hooks/timers now target shared ground,
including original rare-drop helpers and remote-map timer spawns. Staged
mutations preserve ordinary drops and roll back on script/save failure.
**653 JavaScript tests and 2 map tests pass.** Two browsers exercised the rare
branch with explicitly deterministic test RNG, peer pickup and restart under
the normal production entry. The test RNG wrapper is not deployed. Shared
ground readers/reset migration and uncollected-loot durability remain open.
[Evidence and current main process](qa/multiplayer/scripted-loot/report.md).

## Source-engine ordinary monster loot — deployed

Corrected the legacy/shared drop-call mismatch that silently lost ordinary
monster loot. Catalog-selected drops now reach the shared map and have one
authoritative pickup winner; lethal save-failure rollback/retry is covered.
**647 JavaScript tests and 2 map tests pass.** Two browsers verified a natural
Troll Scout kill, shared 9-gold drop, peer pickup and earned progress after a
real process replacement/reload. Uncollected shared loot remains runtime-only;
script-created drops and full world persistence remain open.
[Evidence and current main process](qa/multiplayer/monster-loot/report.md).

## Shared monster frames — deployed

The live clock now calls an explicit map-owned monster frame, followed by player
lifecycle phases within that map group. Real shared damage/acquisition and
failed-kill rollback/retry are covered; empty-population tests were replaced.
**645 JavaScript tests and 2 map tests pass.** Two browsers verified natural
monsters, melee damage/removal and earned XP through actual candidate restart.
All 21 prior main session IDs were retained. Shared actors still rebuild after
restart; this is not whole-monster completion.
[Evidence and current main process](qa/multiplayer/shared-monster-simulation/report.md).

## Shared guilds — deployed

Global guild registry with creation, membership, bank, and war/peace declarations.
Guild state is visible to all sessions and persists across restarts.
**640 JavaScript tests and 2 map tests pass.** Browser guild create/join/leave/bank/declare and
actual pinned-runtime restart/reload passed. [Feature evidence and restrictions](qa/multiplayer/shared-guilds/report.md).

## Full chat system — live integration

Public say/broadcast channels with MAPSAY/BROADCAST script hooks. Guild chat with GUILDCHAT/GUILDBOARD* hooks. Guild management via GUILDINVITE/GUILDJOIN/GUILDLEAVE hooks. Legacy emote/yell channels preserved with MapChat. Flood control (1000ms/1200ms, 5s threshold) matches original. All messages delivered via SSE to relevant map/guild peers. **681 JavaScript tests and 2 map tests pass.** Browser say/broadcast/guild chat, invite/join/leave, board access, flood control and emote/yell verified.

[Feature evidence](qa/multiplayer/full-chat/report.md).

## Shared doors — deployed

Ordinary doors (att=4) and key doors (att=3) now use the shared doors engine.
Door state is visible to all players on the map with shared capacity (10 slots/map).
Expiry and map-reset cleanup are integrated with the shared world timer.
**635 JavaScript tests and 2 map tests pass.** Browser door open/pass/key and
actual pinned-runtime restart/reload passed. [Feature evidence and restrictions](qa/multiplayer/shared-doors/report.md).

## Shared ground items — deployed

Monster drops and player-dropped items now use the shared ground items engine.
Pickup races are resolved atomically: only one player can pick up a given item.
Expiry and map-reset cleanup are integrated with the shared world timer.
**635 JavaScript tests and 2 map tests pass.** Browser pickup/drop/visibility and
actual pinned-runtime restart/reload passed. [Feature evidence and restrictions](qa/multiplayer/shared-ground/report.md).

## Shared world state — live integration

Map vacancy tracking, reset timers and world flags are now authoritative and
shared across all sessions via `SharedWorld`. `SharedWorld.advance()` runs in
the live advance loop; `map.reset` and `world.flag` events broadcast via SSE.
Client reducer handles `map.reset` (clears doors, ground, monsters, players)
and `world.flag` (updates `worldFlags` map). Map enter/leave wired to
`SharedWorld.enter/leave`. **664 JavaScript tests and 2 map tests pass.**
[Feature evidence](qa/multiplayer/shared-world/report.md).

## Shared world state — durable persistence

World state (shared ground, doors, vacancy/flags, guilds, monsters) now persists across server restarts via `WorldStore`. Atomic rename with fsync ensures durability. Periodic save (30s) when explicit `saveFile` provided. On startup, shared engines deserialize from world save. **681 JavaScript tests and 2 map tests pass.**

[Feature evidence](qa/multiplayer/shared-world/report.md).

## Monster subsystem — behavioral test coverage

Added comprehensive behavioral tests for all monster flag combinations and hook families in `tests/monsters/flag-combinations.test.mjs` (27 tests). Coverage includes:
- Flag combinations: criminal aggro (bit 3=8), friendly aggro (bit 1=2), supersight (bit 0=1), MvM see (bit 6=64), runner/elite XP (bit 4=16), fast attack (bit 5=32 - reverted to match source), combined flags
- Core AI: idle wander (30% rule), pursuit L-shape resolution, wall side-step, invalid target clearing, retargeting
- Natural spawn: MaxNaturalMonsters=9 limit (indices 0..9 only)
- Script hook integration: SPAWNMONSTER (21 slots), DESPAWNMONSTER, MONSTERSEE veto, MONSTERKILL veto, MVMATTACK/MVMDIE, announcements, timer overflow/budget, 16th timer warning, slot 20 getters, party XP, death timers, RNG stream sharing, player death context
- **681 JavaScript tests and 2 map tests pass.**

Monster subsystem behavioral coverage complete per `docs/combat/monster-system-completion.md` implementation items. Remaining: full catalog-wide reconciliation and isolated browser combat/loot verification.

[Feature evidence](qa/multiplayer/shared-world/report.md).

## Self-service password change — deployed

Travelers can now change their own password while logged in. The current password is required; all owner sessions are revoked atomically after the durable commit. The old credentials are invalidated and the new ones work immediately. The traveler is fully preserved. **632 JavaScript tests and 2 map tests pass.** Browser stream revocation and retry tests passed. [Feature evidence and restrictions](qa/multiplayer/password-change/report.md).

## Character descriptions and Look — deployed

Travelers can edit durable public descriptions and inspect nearby players through
the unchanged CLICKPLAYER script. Achievement notices and descriptions are sent
only to the requester; unported click-casting states fail explicitly.
**628 JavaScript tests and 2 map tests pass.** Browser save/Look/privacy and actual
pinned-runtime restart/reload passed. [Feature evidence and restrictions](qa/characters/profiles/report.md).

## Public emotes and yells — deployed

Current-map emotes and one-hop exit-map yells are implemented through the
authoritative chat route, compact acknowledgements and scoped SSE events.
Original death/mute rules, shared flood increments, zero mana cost and repeated
source exit deliveries are covered. Browser history is bounded and page-only.
The feature checkpoint passed **620 JavaScript tests and 2 map tests**. Four browser clients verified
local/adjacent/out-of-range delivery, literal rendering, process replacement,
resume and history clearing. These channels are now deployed in the combined
main release below. Say/broadcast/guild chat, complete
chat lifecycle and full original-script acceptance remain open.

[Source contract, bounded differences and QA evidence](qa/multiplayer/map-chat/report.md).

## Main runtime release — deployed

The complete tested runtime is now deployed on **http://127.0.0.1:8091/** from
its pinned release bundle. Accounts/auth, public names, private tells, public
emotes/yells, descriptions/Look and the current shared engine are included.
**664 JavaScript tests and 2 map tests pass.** The latest stopped-writer save
was backed up, all 21 existing session IDs were retained, and no candidate save
was copied to main. Refresh existing tabs for the new client.

[Latest main deployment evidence and active process](qa/multiplayer/shared-key-doors/report.md).
This is a main-server rollout, not a Git merge (the tree is not a Git repository),
and not full-game parity or authorization for public Internet exposure.

## Release readiness — accounts, identity and private tells

Pre-deployment readiness passed before the rollout above: **609
JavaScript tests and 2 map tests pass**, three real browser clients verified
private delivery and privacy, remote revocation/reload passed, and an isolated
copy of main's current save loaded without rewriting it. A self-contained,
hash-manifested runtime artifact was built and smoke-tested.

[Readiness evidence, artifact and rollout procedure](qa/multiplayer/release-readiness/report.md).
Readiness did not restart main; the subsequent rollout retained its own save. This source directory is not
a Git repository, so no branch merge is claimed. Full-game parity and public
Internet exposure remain outside this bounded release.

## Private tells — deployed

Cross-map private messages reach only their sender/recipient, charge up to two
mana, honor mute flags and source-derived flood debt, and roll back on save
failure. UI includes a bounded memory-only tell log. **609 JavaScript tests and
2 map tests pass.** Included in the verified main release above.

[Private tells report and scope](qa/multiplayer/private-tells/report.md).
This is not public say/broadcast/emote/yell or guild chat. Say/broadcast require
script hooks; the other channels have separate routing rules and remain open.

## Character identity — deployed

Travelers can now select a public character name separate from their login
username. Original ASCII name rules, case-insensitive uniqueness across online
and offline account-owned characters, NPC/current-guild reservations, targeted
peer updates and restart persistence are integrated. Existing unnamed travelers
can be named without resetting progress. Both browser clients passed live
name/conflict/reload/process-replacement checks. **597 JavaScript tests and 2
map tests passed** at that feature checkpoint; the combined release now has 609 JavaScript passes and is deployed above.

[Character identity report and scope](qa/characters/identity/report.md).
This is one-time non-destructive naming, not original destructive character
recreation, unrestricted renaming or complete account lifecycle parity.

## Accounts/auth — deployed

The recovered account path now supports durable registration/login/logout,
salted password hashing, full-player restoration on re-login, token/stream
revocation, and explicit opt-in attachment of an existing browser traveler.
Existing legacy saves remain resumable. Login UI and candidate browser
resume/movement/logout/process-restart checks passed; **589 JavaScript tests
and 2 map tests passed** at that feature checkpoint. The combined release is now deployed above.

[Account/auth report and remaining lifecycle/security limitations](qa/multiplayer/accounts/report.md).
This is a working local authentication path, not full original identity/account
lifecycle parity or permission for public exposure. The follow-on character
identity feature above adds public names; password-change/deletion workflows,
complete authorization/ban handling and public-deployment security remain open.

## Historical single-player release baseline

The earlier reviewed release had 468 JavaScript passes and 2 map passes;
[its report](qa/maintenance/supported-release/report.md) and the feature reports
below retain the evidence of those bounded releases, not current multiplayer
coverage or an active single-player-only scope.

## First new feature: original character appearance — implemented and deployed

The web renderer no longer has to show everyone as sprite1. Selected characters
can choose the original male/female class appearance once in **The traveler**.
The server derives the source sprite from `Class*2+Gender-1`; clients cannot
supply arbitrary sprites. Existing saves keep their current look until an
explicit choice, with no class/stat/XP/item/bank reset. Choice persists across
process replacement. Original artwork and directional/walk atlas rules are reused.

This is a bounded bridge for existing web characters, not full account creation,
guild/admin transformations or unrestricted appearance editing.

[Appearance report](qa/characters/appearance/report.md)

## Movement and map tile animation — fixed and deployed

Rapid key release/repress and D-pad taps now respect unfinished pixel travel,
instead of replacing an active walk. Original BG1/BG2 and FG1/FG2 alternate on
one shared source-tick clock, with first-frame fallback; the yellow character
circle is removed. Candidate keyboard/touch, blocked move, actual exit and
process-restart resume checks passed before the main update; saves were retained.

[Movement/map animation report](qa/rendering/movement-map-animation/report.md)

Held-key movement now records keydown/keyup state and polls it every animation
frame, rather than waiting for OS-repeat events. Single-key/no-repeat holds,
release/focus clearing and continued anti-skip behavior were verified before
main rollout. [Held-input correction](qa/rendering/held-movement/report.md)

Shift running is restored through held modifier state, authoritative speed and
one-energy-per-running-tile charging. Releasing Shift or exhausting energy
returns to walking on the next tile; no mid-step retiming or skipping.
[Shift running report](qa/rendering/shift-running/report.md)

## Original forest / peaks encounters — implemented and deployed

Maps **56 and 62** now run original Forest Spider encounters; map **61** runs
mixed Forest Spider/Mercenary natural pairs. Each species keeps its source stats,
XP, artwork and one-slot loot roll, including Mercenary Short sword drops.
Existing Static Tear and source-checked Rogue Vanish integrate with these areas.
Other unreviewed maps/types remain gated; this is not general monster parity.

Fresh browser characters acquired actual equipment/powder, fought natural mobs,
collected a real drop and retained earned progress through process replacement.
All 19 copied preexisting sessions and the original main save were preserved.

[Forest/peaks encounter report](qa/combat/forest-peaks/report.md)

## Current milestone: finish the original monster subsystem

The goal is the whole monster system, not further hand-picked encounter/map
releases. The forest/peaks work above is a completed **partial encounter slice**,
not monster-system completion. Do not move to unrelated statuses or another
subsystem while the monster milestone remains incomplete unless the user changes
priority.

Replace the map/species allowlist with data-driven behavior only as the missing
source mechanics are implemented: full spawning and map lifecycle, every AI/target
mode, combat/rewards, and original monster hooks with their required native and
world/player-context dependencies. Merely removing gates or adding more roster
entries does not meet this goal. Required monster-related status/death/script work
belongs inside this milestone.

[Monster-system completion criteria](docs/combat/monster-system-completion.md)

After monster-system completion, prioritize:

1. **Character lifecycle and status:** original timed statuses, remaining death/
   resurrection branches and progression, with validated durable state.
2. **Combat/spells:** additional original abilities, defense/wear/loot interactions
   and effects alongside their required script/lifecycle seams.
3. **NPC parity:** quest/dialogue hooks, transactions and remaining commands.
4. **Presentation:** lighting, weather and audio from original consumers and
   assets. Lighting discovery found Byte/Boolean map-flag quirks and world-clock
   dependencies; no guessed dark overlay or invented day/night cycle was shipped.
5. **Multiplayer:** shared authoritative maps, presence, chat, transport and
   disconnect cleanup.
6. **Accounts/deployment:** modern authentication and explicit legacy migration,
   authorization, backups and TLS. Never reuse plaintext legacy credentials.

## Scripting debt retained, not hidden

2,826 stored sources parse; 64 exercise scenarios cover 39 distinct unchanged
sources, with 2,787 still lacking behavioral verification. Native registration
counts are not behavior proof. Context restrictions, successful experimental
no-ops and lifecycle gaps remain outside the reviewed live boundary.

The [effective native audit](qa/scripting/native-support-audit.json) flags
**26 confirmed unavailable/nonfunctional bindings plus 37 partial/provisional**
out of 190 registered names. Of the 145 corpus-used names, 35 are flagged
(17 confirmed and 18 partial/provisional). These are completion/review debts,
not a claim that all other native/script branches are fully compatible.

Keep [original compatibility requirements](docs/scripting/compatibility-requirements.md)
as the final fidelity target. Add unchanged-source assertions as features unlock
real branches; preserve original syntax and byte-for-byte provenance. Do not
claim corpus-wide completion or multiplayer from this single-player release.

Every feature still requires RED/GREEN regressions, full gates, isolated candidate
browser verification, restart/rollback checks and a private backup before rollout.
Historical cleanup and milestone reports remain available through [QA](qa/README.md).
