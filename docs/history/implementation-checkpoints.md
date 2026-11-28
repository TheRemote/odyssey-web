# Odyssey Classic — browser port

> Historical snapshot retained during directory cleanup. Counts, process IDs and implementation status below describe earlier checkpoints, not current acceptance. See the root README and ROADMAP for current status. Paths have been updated; technical history is retained.

This is a runnable **single-player exploration and first-combat milestone**,
not the complete MMORPG. It renders and traverses the original world using
original artwork, with class selection, defensive equipment and three audited encounters.
See `ROADMAP.md` for the remaining port and `docs/reference/map-decoding.md` for extraction.

## Batch08 compatible scripting milestone (candidate-verified, not rolled out)

Batch08 adds TakeObj (actual bag/stack removal) and CreatePlayerFloatText
(transactional map/tile/color output), and retires the manual SPELL255 food
priority/heal program in favor of unchanged original source. Real candidate
Sushi pickup/cast and actual process-replacement automatic resume pass on8092.
No rollout: main8091/PID41897 remains the frozen batch05 build. No new save fields.
Coverage is30/145 used natives implemented,115 explicitly unsupported;25
reference scenarios execute12 distinct unchanged sources,2814 remain without
behavior assertions. resetpots/useobj477/getobj257 contexts remain test-only.
The renderer preserves original opcode112's one-character-text suppression;
Sushi's native "6" is not drawn, while two-digit text rendering has separately
labelled synthetic visual conformance evidence (not earned gameplay).
See qa/history/scripting-food-spell/report.md and batch08 machine-readable summaries for final gates.

Main save changes are expected user gameplay. The old batch07 drift caveat is
resolved by the user's explanation; QA verifies separate candidate process,
SAVE_FILE and browser origin, never equality/restoration of the live main save.

### Historical batch07 compatible scripting checkpoint

The checkout now has a generic lexer/parser and bounded AST interpreter for
unchanged original MBSC-facing source, not named-hook ASTs or offline translations.
The frozen main process on8091 remains the previous batch05 build; batch07 was
exercised on isolated8092 and the candidate is stopped after verification.

- All2826 stored Name/Source rows match independently length-checked raw Jet
  memos. Original case, CRLF and text are preserved. Lex/parse2826/2826 with0
  diagnostics; former syntax blockers and the operator set are source-evidenced.
- Ten deterministic reference-state scenarios execute eight distinct unchanged
  sources (including helpers). There are28 bounded native implementations out
  of145 corpus-used APIs;117 explicitly unsupported. This is NOT all-script
  behavioral compatibility. ANSI case mapping outside ASCII, unknown affix
  effects, timers/lifecycle, multiplayer and other contexts remain restricted.
- USEOBJ1, GETOBJ7/getobj48 and energyration/ration helper chains now execute
  unchanged source in the checkout. Their manual programs were removed. Real
  browser tutorial Equip and Wine pickup/cap denial were previously verified.
  Batch07 additionally migrates GETOBJ407/USEOBJ56 unchanged; real browser ring
  Unequip/Equip and powder Drop/Pick up, durable-failure rollback regressions,
  and actual candidate process-replacement automatic resume pass. Powder's
  over-cap warning still CONTINUES, as in source; it is not a fabricated denial.
  Other modules' temporary translations and unknown-hook denials remain.
  No new saved fields or unrelated gameplay. Recovery's full suite227/227,
  map tests2/2. Main PID41897 never restarted or deployed. Historical main-save
  changes are explained by active user gameplay, not a current blocker.
  Candidate is stopped; see batch07's explanatory provenance note.

Private source lives in `.private/batch06/corpus.json` (0600), outside all HTTP
routes; startup requires that verified corpus. No source/program execution API,
host eval, original compiler/DLL execution, filesystem/network script capability
or dependency installation is added. Timer scheduling is deterministic in the
isolated runtime but NOT enabled for game lifecycle hooks. RNG accepts injected
uniform draws, not a claim of VB6 seeded-sequence parity.

Reproduce coverage with `node tools/audit_scripts.mjs` and
`node tools/exercise_scripts.mjs`; run `node --test tests/` and
`npm run test:maps`. See `qa/history/scripting-semantics-hooks/report.md`, source notes, progress checkpoint,
and machine-readable coverage/execution summaries. All existing scripts running
correctly UNCHANGED remains the multi-batch acceptance target.

## Historical batch05 gameplay additions (retained)

See `qa/history/doors-trade-monster-events/source-notes.md` and `qa/history/doors-trade-monster-events/report.md` for contracts,
actual verification and the explicit spell substitution. Exactly three additions:

- Ordinary PRIMARY doors now close after strict >10 seconds. Open on entry,
  walk through without refreshing the timer, then re-enter to reopen. Original
  background1 artwork restores on closure. Ordinary/key doors share ten active
  slots per map, per session; full slots still allow ordinary passage without
  opening, matching native behavior. Secondary-door/script combinations deny
  rather than reproducing the native primary-attribute overwrite quirk.
- Original scripted Wine/gold NPC exchanges now execute pinned GETOBJ7 /
  EnergyRation before spending coins. Barkeep/map10 sells for300; original
  other NPC prices remain unchanged. Five total Wine/Beer/Endurance Draft
  physical items is the source cap; the sixth purchase rejects atomically.
  Unknown hooks remain blocked. This is the substantial adjacent replacement
  for an additional spell: Void Bolt repeats Static Tear's gameplay, Telepathy
  requires other-player interactions, and Stealth has unsupported status closure.
- Natural monster hits now carry explicit authoritative actor/target/outcome
  events. Matching original sprites use the five-draw130ms attack pose on hit
  (including zero damage/death), NOT on miss, blocked hits or generic HP changes.
  Original local melee/cast/projectile presentation remains intact. No new audio.

Optional `ordinaryDoors` uses absolute wall deadlines; absent old fields default
empty, malformed present values reject startup without overwriting saves.
Legacy permanent `state.openedDoors` is retained as history but no longer opens
doors. Downtime expires deadlines; no offline attacks. Monster event IDs and
combat remain runtime-only. Atlas jumps remain explicitly exploration-only.

## Historical batch04 gameplay additions (retained)

This section supersedes earlier historical ring/spell/drop restrictions below.
See `qa/history/equipment-repairs-effects/source-notes.md`, `qa/history/equipment-repairs-effects/progress.md` and final batch04 report
for actual acceptance evidence and source quirks; this remains bounded single-player.

- Bag Drop buttons now transfer owned unequipped items onto the player's tile.
  Currency/ammo/reagents offer partial quantities; physical equipment always moves
  whole with its existing durability and modifiers. Recover with the ordinary
  same-tile pickup controls. Original collected spawns never reappear. Unknown
  DROPOBJ/GETOBJ hooks still deny; source ground capacity and expiry remain bounded.
- Reviewed offensive type8 ring56 (Data0=0) contributes Data2 attack and wears on successful
  melee offense, not Vanish or incoming melee. Breakage recalculates before damage.
  Defensive rings remain denied: their original destruction corrupts unrelated
  bag slot5. Magic-defense rings remain unported. Sapphire66 is still type0.
  Jewel of Fenrir56 at map749(5,6) is Rogue15, +3 attack, 2550 charges; its
  exact pinned USEOBJ56 clears all unequipped Fenrir bag suffixes before equip.
  Freya120 remains blocked: USEOBJ120 writes unsupported prefix/suffix255.
- Rogue1 has real Vanish175: consume one Blinding Powder407 and3mana, clear
  monster pursuit by the original out-and-back warp semantics,15s ability cooldown.
  No invisibility or immunity: moving into sight reacquires enemies. Supported only
  on audited20/30/119 with absent map hooks. Actual powder5 is map1973(5,5).
- RepairAll at current repair NPCs restores eligible worn gear for original gold
  costs, preserving source slot order, flags, VB rounding and the BAG parentheses
  quirk (zero-cost entries skipped). Earn800 gold from the real Quarterstaff9/
  Garad exchange; wear Hatchet27 from map206(5,2) then repair at Garad/map4.
  Leather36 has sellPrice0 and cannot repair. This is the explicit substantive
  adjacent replacement for unsupported Stealth/status closure, not a status toggle.
- Static Tear now renders the original Lightning Ball effects sheet: row7,
  frame0 in flight,8px/26ms, then original frames0–7 at authoritative impact.
  Stable server launch IDs attribute the five-draw cast pose; generic HP changes
  no longer trigger a melee pose. Black transparency, foreground ordering and
  map/death/restart cleanup are preserved. No replacement art/audio.

Optional `abilityState` persists only Vanish's acknowledged wall-clock deadline;
malformed present state rejects startup. Runtime effects/projectiles/stats/combat/
regen clocks never persist. Paid projectiles cancel on restart; no offline hits.
Travel pixels interpolate from explicit server acknowledgements; network latency
may briefly overdraw a wall before impact reconciliation. Active projectiles poll
every52ms; idle selected characters remain600ms. This is not native packet parity.

## Historical batch03 gameplay additions (retained)

See qa/history/spells-keys-animation/source-notes.md and qa/history/spells-keys-animation/report.md for evidence and limits.

- Original class/level skill availability is server-derived (there is no native
  trainer/learned-book path in this dataset). Mage1 gets Static Tear117; all four
  classes get Use Health Pot255. Other eligible scripts are visible but disabled.
- Cast Use Health Pot from the skills panel to consume the strongest held food
  by the exact source priority. Sushi gives6HP here, not its ordinary Use2HP.
  Real reachable Sushi: exploration atlas692, walk to4,9 and pick up normally.
- Static Tear costs3mana and shoots in your facing direction on supported
  encounters119/20/30. Server owns collision, damage, magic defense, XP and loot;
  no caller target/effect/cost. Unknown hooks still deny. One active projectile.
- Original type7 keys open only the matching PRIMARY locked tile directly ahead,
  for ten seconds, consuming the key only when source Data0=0. Pick up real Yeti
  Prison Key133 at map1352(5,6); map1021 lock5,10 approached from5,9 facing down.
  Timed per-session doors replace the unsupported Stealth lifecycle target.
- Original sprite walking now advances2px/26ms, toggles at16px, and local hit
  attack pose lasts156ms. Four directions times three frames; original assets.

Save adds strict optional spellState cooldown/keyDoors deadlines, not invented
learned grants. Runtime projectiles are discarded on restart without refunds or
offline hits. Door/cast deadlines use wall time. Native insufficient-mana weapon
wear and failed-request cooldown are deliberately replaced with atomic rejection;
projectile collision is authoritative rather than native client-reported. No full
spell VM, timed character buffs, lightning effect rendering or monster attack-pose
attribution. Atlas travel remains an explicitly labeled exploration tool.

## Batch02 gameplay contract (retained)

The following is authoritative over historical milestone descriptions below.
See qa/history/survival-combat/report.md and qa/history/survival-combat/source-notes.md for current evidence.

- Real Wine7/Sushi48 pickups now translate their exact ration hooks. Each counts
  the original food group and denies at five held physical items; Sushi's source
  denial text still says three. Pickup puts the actual food in the bag, without
  healing. Use consumes one even at full vital. Unknown GETOBJ hooks still deny.
- Ordinary isolated levels1–15 have protected death: no item/XP loss, six-second
  durable dead state, then original resurrection destination (map677 below10,
  map1 at10–15), full vitals. Access/guild/flags/artifacts/arena/other level branches
  reject before damage/item loss. Lethal tiles use the same policy; no silent
  exploration bypass. Pending death blocks atlas jumps and item use. Living atlas
  jumps remain explicitly exploration-only and refill vitals, not gameplay travel.
- Weapons, armor, shields and helmets support combat. Armor/helmet use actual
  defense/magic columns; shields block30% with hit-side wear and destruction.
  Rings and unsupported modifiers deny, not guessed mitigation.
- Map30 Troll Scout1 is now playable: normal220 XP, one8/9-coin/Hatchet27 roll,
  then source-pinned single-player MONSTERDIE1/RareDrop356 exact1/20000 roll.
  Party contexts reject. Real hatchets have50 durability and retain source0/0
  affixes through drop/pickup/equip/save. No present hook is skipped.
- Active native regeneration every2000ms restores HP8, mana7 and energy from
  post-heal HP ratio, clamped. No offline catch-up. This is the substantive fifth
  feature replacing unattainable naturally affixed loot: actual Prefix/Suffix both
  lack ID1, so the original first-gap generator produces NO natural affixes.
  Supported modifier8–13 stat/name/tooltip/save/bank lifecycle exists and is tested
  with labelled fixtures, not claimed as a naturally affixed browser reward.

Private local saves retain all older possessions/bank/collected objects; absent
new fields default conservatively and malformed present state stops startup.
stats/combat/regenAt are runtime-only. No general VM, rings, spells, multiplayer,
account migration or public deployment. Existing appearance/atlas/map/reset and
wall-clock timer adaptations are not full original-server parity.

## Run

Requirements: Node.js 22+; no npm dependencies or build step.

```sh
cd /home/james/odyssey-web
npm start
```

Open **http://127.0.0.1:8091/** on this machine. Default binding is loopback;
this is not a public Discord-accessible deployment. Override with `PORT` and
`HOST` only when intentionally exposing a development build. Port 8080 is
already used by another application on this machine, so the default is 8091.

Arrow keys / WASD move. Click the map to focus it after using form controls.
The touch D-pad also works. The atlas includes all 1520 decoded maps; its
**Exploration jump** is a testing tool, not an original player ability.

## Implemented

- Six original tile layers, original sprite #1, black-key overlay transparency.
- Server-owned position and movement, wall/key-door collision on both attributes,
  directional walls, blocking light tiles, map-edge transitions and warp tiles.
- Ordinary doors, damage tiles and simplified immediate death/respawn.
- Safe starts on all decoded maps and safe rejection of dangling exits/warps.
- Searchable atlas, tile inspector, attribute overlay, responsive/mobile layout.
- Atomic local saves preserve position, health, doors, inventory/equipment and
  collected ground objects, bank funds and stored items across server restarts.
  localStorage remembers the
  private session identifier used to resume.
- Sanitized catalog of 542 source-defined objects, original object icons, ground
  spawn rendering and same-tile pickup (G/button), inventory and equip/unequip.
- Non-scripted restorative food/potions restore source-defined HP, mana or
  energy and consume one physical item, including at full vitals. Requires a
  living selected character; harmful, scripted and class-restricted effects
  reject without consumption. No fabricated starter potions.
- Source-defined empty starting inventory. Explore map206 (The Armory) and move
  from (5,5) up to (5,4) to collect a real Rusty Dagger, then equip it. The atlas
  jump remains explicitly a preview tool, not a player travel ability.
- Original dialogue for196 NPCs and421 active source offers.304 offers are
  supported (with runtime level checks); script-dependent, class-restricted or
  invalid exchanges are disabled instead of guessed. NPC interaction is map-wide.
- Bank gold deposit/withdrawal and30 item-storage slots at original bank NPCs.
  Item durability is preserved; equipped/script-dependent transfers reject safely.
  Older version1 saves without a bank load with an empty bank and keep all progress.
- One-time class selection (Knight/Mage/Rogue/Cleric) with server-derived stats:
  VB6 CInt ties-to-even, byte caps, world MaxLevel 80; client-provided stats
  are ignored. XP accrual and level-ups use the source threshold formula.
- Wolf Rat combat slice on map119 (West of Crendale): 50 ms source spawn
  cadence, 850 ms attack cooldown, range2 with directional walls, source
  damage, no loot. Monsters wander, acquire targets when players move within
  sight, pursue on 440 ms timers and attempt 1-damage attacks on 800 ms timers
  (strict due checks, misses and polling can delay hits). Lethal monster hits now
  reject explicitly because the original PLAYERDIE hook is present and unported. Monsters render
  with their original sprites; the encounter panel marks hunting targets.
- Same-origin mutation checks, bounded request bodies and session count/TTL,
  movement cooldown, static-file allowlist. Legacy account exports are NOT served.

## Historical batch01 limits (superseded by current contract above)

- Combat supports Wolf Rats on map119 and Sand Nymphs on map20. Spells, general
  scripts, accounts, chat and multiplayer remain unported. Map30 Troll Scouts
  remain blocked: their lowercase MONSTERDIE1 hook has party XP and rare drops.
- Plain type1 melee weapons add Data(1) attack and wear on successful hits;
  destruction recalculates attack before damage. Source flag bit1 sets value1
  instead of decrementing (e.g. Rusty Dagger). Armor, shield, ring and affix combat
  remain blocked. Selected-class exclusion masks and USEOBJ presence are enforced.
- The literal /bank command opens the authorized current-NPC vault and focuses
  its controls. It grants no items/funds. Quests and other chat commands are absent.
- Doors stay open per session rather than re-closing on the original timer.
- Exploration HP starts at 100; lethal tile damage immediately respawns at a safe
  death/boot/fallback location. This is not the original character death system.
- Movement turns and steps together rather than the VB client's initial turn-only
  input. Starts use a safe-tile scan rather than original character creation.
- Script tiles and touch plates do not execute their original effects yet.
- Exits/warps retain original landing semantics; landing collisions are not
  rechecked or chained. Broken original references are not repaired by guessing.
- Local sessions expire after30 days of inactivity. Losing browser site data
  loses its resume identifier; there is no account login/recovery yet. Source
  character arrays and original account saves are not migrated.
- Inventory uses stable slots1–20 with equipped flags rather than the original
  separate bag/equipment arrays. Level and class restrictions fail closed.
  Restorative consumables are supported; keys and scripted/harmful/unsupported
  uses reject without consumption.
- Ground-object pickup is isolated per session, with no map-reset timers or random
  affixes. Present GETOBJ hooks reject rather than bypass scripts. This tightens
  earlier behavior: Wine7 and Sushi48 pickups are blocked by their ration hooks.
  Restorative use still works for supported legitimately held items; those older
  Wine/Sushi acquisition QA recipes are no longer supported. No economy parity.
- A development server is left running during this task; it is not an installed
  system service and is not guaranteed to survive process/session cleanup.

## Shops and local saves

Try a real exchange chain with the labeled atlas preview:

1. Jump to map206. From (5,5), move right, right, up to(7,4).
2. Pick up the original Quarterstaff.
3. Jump to map4 (Garad); exchange the Quarterstaff for800 Gold Coins.
4. Jump to map5 (Banker Tyler); exchange100 Gold Coins for a Sapphire ring.
5. Reload or restart the server: the700 coins and ring remain.

The original Sapphire ring is object66/type0, a physical trade item, not
ring-equipment type8. The port does not change its type based on its name.

`npm start` uses `.saves/sessions.json` (file0600, directory0700) by default;
override with `SAVE_FILE` for a separate local world. Do not run multiple
processes against the same save file. This is a small local-game save mechanism,
not a production database/account system. The file contains private bearer
session identifiers: never publish or attach it. It is excluded by .gitignore
and the HTTP allowlist. Back it up privately along with browser site data.
Malformed/incompatible saves stop startup without overwriting the original.
Mutations acknowledge only after atomic save; failed saves roll back in memory.
Tests calling createServer() without saveFile remain isolated in-memory builds.

## Bank storage and update safety

Visit map5 (Crendale Bank) or another source-defined bank NPC. Use the gold
amount field for balance transfers, or the item buttons for whole-item/stack
transfers. Bank slots are displayed1–30 (adapting original0–29). The engine/API
also supports partial currency/ammo transfers. Equipped items must be unequipped;
existing deposit/withdraw item script hooks are rejected rather than bypassed.
Overflow and full-destination failures leave both sides unchanged.

A private pre-upgrade backup is at `.saves/pre-bank-backup.json`; do not publish it.
Missing bank data in older web saves initializes empty on first successful bank
action, not by resetting the saved character. Invalid bank data fails startup
without erasing the file. This is not migration of original VB6 account banks.

Each server process now snapshots its public HTML/CSS/module bundle at startup.
Candidate edits cannot mix a new browser client with an older backend. Restart
the candidate to pick up UI changes, verify it, then restart only the owned main
game process. Candidate and main must use separate SAVE_FILE paths.

## Character and Wolf Rat combat

Choose a class in "The traveler" panel (one-time per session). Jump to map119
(West of Crendale) to enter the Wolf Rat slice: rats spawn on the original 50 ms
timers, render with their original sprite, and can be attacked from up to two
tiles away (850 ms cooldown). Hits use `physicalAttack − armor` (10 unarmed vs 0
armor); kills award60 XP with no loot. Plain melee weapons now work with wear;
shield/armor/ring/affix combat stays blocked. Derived stats and live combat are
runtime-only: the save persists `{classId, experience}` and rejects `stats` or
`combat` keys; stats recompute on load. See docs/reference/combat-source-notes.md and
qa/combat/combat-report.md for source anchors and deviations.

## Historical batch01 additions and boundaries

- Validated51 Magic/54 Prefix/36 Suffix definitions in game/extended-catalog.json;
  deterministic tools/export_extended_catalog.py, independent full-row tests.
  Storage field names/IDs/text are preserved. Magic Icon/IconType/CastTimer are
  stored metadata, not runtime defaults: source loader comments them out and uses1.
  These catalogs are not publicly routed because spells/affixes are not gameplay yet.
- Map20 Northern Beach: Sand Nymph248, source reset bit8 spawns natural slots0/2/4;
  move-triggered notice, greedy pursuit,6 damage,16 HP,160 XP. Exactly one loot
  roll:8 coins,9 coins,or empty. Walk to the corpse and press G. Eighty ground
  slots, durable identities and same-tile pickup prevent duplication. Source
  expiry300000ms with +/-30000ms jitter is adapted to wall time across restarts;
  original occupied-map-only expiry and global map resets are not reproduced.
- The actual existing USEOBJ1 Rusty Dagger hook is source-hash-pinned and translated
  to two fixed declarative operations: tutorial map678 message, then Continue.
  Pick up the real dagger on map206, jump678 with the labeled atlas, equip it to
  see the original congratulatory message. No original blobs execute; present
  unknown hooks fail closed. This is NOT a universal VM.
- Fresh case-insensitive hook audit corrects earlier combat notes: PLAYERDIE and
  MONSTERDIE1 are present (lowercase). Lethal monster hits now explicitly block
  instead of bypassing PLAYERDIE. Tile-death respawn remains an exploration-only
  approximation, not script/death parity. See qa/history/monsters-consumables-persistence/source-notes.md.
- Saves add optional validated groundLoot only when a real supported drop occurs.
  Older saves keep all progress; malformed present loot fails startup unchanged.
  stats/combat remain runtime-only. Private pre-overnight backups are in .saves/.

## Verify

```sh
npm test
npm run test:maps
curl --fail http://127.0.0.1:8091/api/health
```

The JavaScript suite exercises the engine on real maps, directional bit masks,
warps, exits, doors, damage, all-map safe starts, dangling references, HTTP
session isolation, invalid requests and protection of private files. Python
tests verify all decoded maps round-trip byte-for-byte to their JSON fields.

Browser QA: `qa/exploration/report.md`, `qa/inventory/inventory-report.md`, and
`qa/shops-saves/shops-saves-report.md`, and `qa/banking/banking-report.md`, and
`qa/combat/combat-report.md`; latest screenshot `qa/combat/combat-desktop.png`.

## Code

- `server.mjs`: Node HTTP/API server, private sessions and file allowlist.
- `game/world.mjs`: deterministic source-grounded movement engine.
- `game/inventory.mjs`, `game/ground-items.mjs`: inventory, equipment and pickup.
- `game/catalog.json`, `tools/export_catalog.py`: schema-validated object catalog.
- `game/shops.mjs`, `game/npcs.json`, `tools/export_npcs.py`: original NPC shops.
- `game/bank.mjs`, `public/bank.mjs/css`: source-grounded bank vault.
- `game/characters.mjs`, `game/character-config.json`,
  `tools/export_character_config.py`, `public/character.mjs/css`: class
  selection and source-derived stats (VB6 CInt ties-to-even).
- `game/combat.mjs`, `public/combat.mjs/css`: Wolf Rat slice engine/UI.
- `game/monsters.json`, `tools/export_monsters.py`: 278 verified definitions.
- `game/session-store.mjs`: validated private atomic local saves.
- `public/`: vanilla browser canvas client; no external CDNs.
- `tests/`: engine, HTTP and original map-data regression tests.
- `maps-decoded/`: corrected parsed maps; old `maps/` is not used.

The original VB6 source and original database were not modified.
