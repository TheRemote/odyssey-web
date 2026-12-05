# Monster catalog and combat source audit

CURRENT BATCH04: qa/history/equipment-repairs-effects/source-notes.md adds native owned bag drops/recovery,
reviewed offensive Fenrir56 attack/wear plus pinned USEOBJ suffix normalization
(defensive Inv(5) corruption and Freya120 modifiers255 remain denied),
Rogue1 SPELL175 Vanish with actual powder407 and15s pursuit-clear cooldown,
original NPC RepairAll and explicit projectile effect/cast events. RepairAll is
the documented substantive substitution for unsupported timed character statuses.
Original Static Tear row7 effects now render; audio/general spells/statuses and
magic-defense rings remain unported. Older blanket ring/effect denials below are
historical. Do not infer AI immunity from Vanish or status9.

CURRENT BATCH03: qa/history/spells-keys-animation/source-notes.md adds actual SPELL117 Static Tear
magic-damage/projectile semantics, SPELL255 restorative script and source-native
class/level eligibility. Timed key doors replace the unsupported Stealth target;
original walking/local-hit sprite animation is integrated. General spells/buffs,
rings and death beyond the prior bounded contexts remain unsupported. Later
historical statements that all spells are blocked are superseded only for these
two hash-pinned translations. See source contract for conservative adaptations.

CURRENT BATCH02: qa/history/survival-combat/source-notes.md supersedes earlier slice restrictions
below. Plain armor/helmet/shield defense and hit wear, protected ordinary death
levels1–15 (six-second durable resurrection), native2000ms regeneration, and map30
Troll Scout1 with source-pinned single-player MONSTERDIE1/RareDrop356 are now
integrated. Ration pickup hooks are translated. No naturally affixed loot can be
created by this source: Prefix/Suffix have no row1 and RandomPrefix/Suffix scan
until the first missing name. Exact0/0 gear rolls are preserved. Modifier8–13
stat/name/save/bank lifecycle is tested with labelled fixtures, not claimed as
natural browser rewards. General VM/party/guild/artifacts/high-level death/rings
remain unsupported. Old sections below retain source anchors and milestone
history, not a claim that these newly implemented mechanics are still blocked.

This document began as a catalog/source audit. Current scope: class-derived stats, plain type1 weapon wear, map119 Wolf Rat and map20 Sand Nymph combat with value loot. Read qa/history/monsters-consumables-persistence/source-notes.md for fresh case-insensitive hook corrections and current boundaries. Earlier QA reports are historical. Original source is read-only at `the original OdysseyClassic source checkout`. All VB6 anchors below are relative to that root. Public catalogs contain no scripts, bytecode, accounts or private database rows.

## Implemented AI slice and deviations

`game/combat.mjs` implements map119 monster2 and map20 monster248: 30% wander, normal
player-move notice, cardinal pursuit, live occupancy and adjacent attacks.
`CheckIfMonstersNotice` at modMonsters.bas:540 is MvM-only; it must not
be used as player acquisition after wandering. Move timer bit2 is mask4.
Hit roll is strictly `floor(rng*100)>13`; nominal timers are not a guarantee
of a successful hit every 800 ms. Client polling quantizes updates.

The slice uses raw Euclidean sight distance, not VB6 Long-rounded distance;
full range parity is not claimed. Present monster hooks reject encounters;
PLAYERDIE is present lowercase and now explicitly blocks lethal monster hits.
Plain melee weapons have source attack/wear/destruction. Other equipment,
affixes, MvM and supersight remain unsupported. Explorers without derived defense
and unsupported-equipped characters do not receive inbound melee damage.
These are safety restrictions, not invulnerability/death parity. Tile respawn
remains a labeled exploration approximation. Runtime stats/combat never persist.

## Rebuild and contract

```
python tools/export_monsters.py
python tools/export_monsters.py --stdout
node --test tests/monsters/monster-catalog.test.mjs
python -m unittest discover -s tests -v
```

Stdlib Python only; Node built-in tests, no added dependencies. Both exporter modes work outside the project directory. `--stdout` emits the same JSON without writing the artifact. Output: `game/monsters.json` with `{schemaVersion:1, monsters:[], spriteSheet:{...}, source:{...}, limitations:[]}`. Definitions are sorted by original numeric `id`; IDs are never packed or renumbered. `hp` is definition maximum/initial HP, **not** live HP. `loot` always preserves all three zero-based source slots, including empty slots and nonzero values paired with object ID zero. Consumers must key definitions by `id`, not array offset.

The complete 20-column headerless CSV mapping is checked against `server_schema.sql:527-549`, then interpreted against `Server/modDatabase.bas:480-507` and `Server/modArrays.bas:217-233`:

| CSV/schema column | SQL type | JSON field | Loader anchor / meaning |
|---|---|---|---|
| Number | Integer | id | :483-489; only positive IDs with nonempty Name load |
| Name | Text(15) | name | :490 |
| Description | Text(255) | description | Present in schema/type, **not assigned by loader**; preserve without inventing behavior |
| Sprite | Integer | sprite | :491; 1-based sprite row |
| Strength | Byte | strength | :493; raw physical monster attack input |
| Armor | Byte | armor | :494; physical damage subtraction |
| Speed | Byte | speed | :495; loaded/editor field, **not the timer interval** in audited AI |
| Sight | Byte | sight | :496; target acquisition distance |
| Agility | Byte | agility | :497; hit/miss comparison, not a movement speed |
| Flags | Byte | flags | :498; raw bitmask, see below |
| Experience | Integer | experience | :505; null becomes 0, no export scaling |
| MagicDefense | Byte | magicDefense | :506; null becomes 0; magic not part of minimal melee slice |
| Version | Byte | version | :507; null becomes 0 |
| Object0 | Integer | loot[0].objectId | :499 |
| Value0 | Long Integer | loot[0].value | :500; not a probability |
| Object1 | Integer | loot[1].objectId | :501 |
| Value1 | Long Integer | loot[1].value | :502 |
| Object2 | Integer | loot[2].objectId | :503 |
| Value2 | Long Integer | loot[2].value | :504 |
| HP | Integer | hp | :492 |

Numeric JSON fields are integers; name/description are strings; each loot entry is `{slot,objectId,value}`. Exporter validates schema order/names, CSV width, text widths, SQL numeric ranges, duplicate accepted IDs and loader-specific nullable fields. It never deletes source rows (unlike the original empty-name loader path). Description is the sole schema field not consumed by this loader; all 278 observed descriptions are empty. Do not mistake the editor packet's `Experience / 10` for stored XP (`Server/modProcess.bas:1648`).

## Observed content and referential audit

- **278 rows / 278 accepted unique definitions**, 20 columns each, source IDs range **1–415 with gaps**, no blank names. All names, raw stats, sprites, flags and loot values are in JSON.
- Sprite range 1–643; strength 1–255; armor 0–255; speed 1–255; sight 1–255; agility 0–100; HP 1–255; experience 0–1000; magicDefense 0–255; version 1–39. These are observations, not newly imposed game limits.
- Every nonzero loot object reference resolves against the existing **542-object** catalog; no substitute items were created.
- Across **1520** decoded maps, **792** contain nonzero spawn entries: **1599** entries referring to **245** distinct monster IDs. The original natural-spawn loop reaches only slots 0–4: **1589** nonzero entries, **244** distinct IDs. Ten nonzero entries are in stored slots 5–9, which this natural-spawn loop does not consume. Do not silently spawn all ten definitions just because the map format stores them.
- Missing definitions: map **2120** slot 0 → **364** rate 15; slot 3 → **363** rate 15; map **2129** slot 0 → **364** rate 9. Leave original references unchanged and reject/report unsupported spawns; do not manufacture monster 363/364.

## Sprite audit — same sheet verified, not inferred

`DirectXClient/modDirectDraw.bas:137` loads `sprites.rsc` into `DDSSprites`. Monster drawing explicitly uses that surface at `DirectXClient/modOdyssey.bas:1481-1524`, as does player drawing at :1478. Frame x is `(direction*3 + walkFrame)*32`, or `(direction*3+2)*32` for attack; y is `(sprite-1)*32`; cell is 32×32; screen y is tile/pixel y minus 16. Directions are 0 up, 1 down, 2 left, 3 right. Thus 12 columns represent **four directions × three frames**, not twelve directions. Client runner interpolation is 4 instead of 2 pixels per frame (:1487-1513).

Local `assets/sprites_rsc.png` PNG header is **384×20608** (644 physical rows); source `Server/modConstants.bas:25` caps valid sprites at **643**. All exported sprite IDs fit the source cap. Do not turn the spare physical row into an invented sprite. Asset basename in catalog is `sprites_rsc.png`; the existing web asset route is separate from its on-disk location under `assets/`, not `public/assets/`.

## Monster flags (zero-based bits)

| Bit / mask | Audited behavior | Definitions with bit |
|---|---|---:|
| 0 / 1 | Only acquire players with Status=1 (criminal/PK status); not universal immunity to retaliation | 9 |
| 1 / 2 | Supersight: scan/retarget nearest eligible player during AI updates | 11 |
| 2 / 4 | Runner: movement timer 240 instead of 440 ms | 11 |
| 3 / 8 | Friendly: suppress normal player acquisition | 49 |
| 4 / 16 | Elite experience path on player kill | 0 |
| 5 / 32 | Fast attack: 440 instead of 800 ms | 6 |
| 6 / 64 | Notice other monster types for monster-v-monster combat | 3 |
| 7 / 128 | No behavior established by these audited paths; retain raw bit | 0 |

Anchors: `Server/modMonsters.bas:12-17,49-77,138-163,449-453,540-568`; `Server/modMovement.bas:76-104`; elite XP `Server/modProcess.bas:1785-1790`. Friendly/PK acquisition flags do not prevent the player attack handler from setting a retaliation target (:1771-1773).

## Spawn, movement, and aggro rules

- Map format loads all ten `(u16 monster,u8 rate)` entries at `Server/modServer.bas:627-653`; these are IDs, not catalog indices.
- `MaxMonsters=20` means instance indices **0..20**, not twenty entries. `MaxNaturalMonsters=9` means naturally replenished instance indices **0..9** (`Server/modConstants.bas:21-22`). Each pair maps to definition slot `Int(instanceIndex/2)` (`Server/modMonsters.bas:9-36`). This only reaches five spawn definitions. Distinguish definition ID, map spawn slot and live instance index.
- For a missing natural instance, shared spawn-slot timer must satisfy `Tick > Timer`; draw `Int(Rnd*Rate)=0`, then set that slot's timer to `Tick+500`. Rate is an inverse chance per eligible check, **not seconds or percent**; 0 and 1 always pass. Pairs share one timer and are processed in index order, so the earlier missing instance may consume the check even when the odd instance is the eligible one.
- `NewMapMonster` permits even instance indices normally, odd indices only when map flags bit 4 (16) is set (`Server/modServer.bas:969-990`). Consequently normal natural maximum is five instances; doubled maximum is ten, subject to actual nonzero spawn definitions. It chooses a random tile, retries up to twenty times while **either Att or Att2 is nonzero**; it does not call `IsVacant` and does not check actor occupancy. A safer port may prevent overlap, but must label that as a deliberate deviation.
- Spawn initialization sets live HP to catalog HP, clears target/targetIsMonster, zeros move/attack timers, and randomizes direction (`Server/modServer.bas:1552-1564`). Map reset bit 3 (8) creates natural monsters immediately; without it reset clears instances (`:1476-1490`); ordinary timed replenishment is still possible. This bit is not the map's combat prohibition. ResetMap is also called during map initialization (:914).
- Map timer interval is 50 ms (`Server/frmMain.frm:29-33`). Only occupied maps update, once per Tick (`:736-783`). `getTime` uses `timeGetTime` (`Server/modServer.bas:3599-3602`). Due checks are strictly `>`; nominal 440/240 or 800/440 ms are therefore quantized by the timer/update cadence, not exact continuous schedules. No AI movement timer here uses the catalog's Speed field.
- Without target: supersight scans eligible living in-use players on the same map, Access=0, not friendly, with the PK condition above; closest within Sight wins, and `MONSTERSEE{id}` can veto. Regardless of acquiring a target in that branch, idle movement still gets a 30% random cardinal attempt in that update (`Server/modMonsters.bas:45-128`). Non-supersight aggro instead occurs when a player moves (`Server/modMovement.bas:76-104`), and can replace an existing target with the moving player. Several distances are assigned to VB6 Long variables: preserve VB6 conversion/rounding if claiming exact range parity.
- With target: validate player mode, map, life (or live monster target); invalid targets clear. Supersight may switch to a closer player. Pursuit is a cardinal greedy/alternate-axis/random-side-step algorithm, **not A\*** (`Server/modMonsters.bas:130-413`); attack when Euclidean distance ≤1 and no directional wall, otherwise pursue. Do not describe its unusual axis-selection code as shortest-path navigation. No ordinary distance leash is implemented here after acquisition.
- `IsVacant` checks 0..11 bounds, tile attributes, monster and living-player occupancy (`Server/modServer.bas:301-352`): primary Att blocks 1,2,3,10,13,14,15,16 and conditional light 19/20; Att2 blocks 1,10,13,14,15,16. Directional walls are checked separately on each proposed move. Player movement must also respect live monsters (`PlayerIsVacant`, :374 onward).
- Moving monsters can trigger MvM acquisition for flag bit 6 if the seen type differs, within Sight, and no target; `MVMSEE{id}` can veto (`Server/modMonsters.bas:540-568`). MvM is not necessary for the first player-melee slice.

## Player melee → monster

Ground truth: `Server/modProcess.bas:1737-1821` (network opcode 26).

1. Player alive, `LastMsg > TimeLeft`; map flags **bit 5 (32)** must be clear (bit 0 is the PvP friendly-zone gate, not this gate). Instance must exist in the current map, distance ≤`LagHitDistance=2` (`Server/modConstants.bas:5`), and `NoDirectionalWalls` must pass in the player's facing direction. This handler does not additionally enforce adjacent-facing-target geometry; a stricter adjacent-only slice is an intentional restriction, not exact original parity.
2. Per-type `ATTACKMONSTER{id}` then global `ATTACKMONSTER` must return zero. Accepted attack sets `TimeLeft=LastMsg+850`, including misses. Invalid/vetoed requests above do not reach that timer assignment.
3. `chance=max(monster.agility-30,0)`. Hit iff `Int(Rnd*100) > chance` (**strict**, so chance zero still misses on roll zero). Player agility in this checkout is constant **30**, not an unexported character agility field (`Server/modConstants.bas:35`).
4. On hit, damage = `clamp(PlayerDamage(player)-monster.armor,0,255)`. `PlayerDamage` returns the derived `.PhysicalAttack`, after weapon/offensive-ring wear and possible stat recalculation (`Server/modCombat.bas:521-564`). It is not a random strength roll, and it is not object `data[0]` damage. Modifier is assigned locally in that function but the return is still `.PhysicalAttack`.
5. Set retaliation target even on a miss/zero damage. If live HP > damage, subtract; otherwise send kill event, award ordinary/elite XP by flag bit 4, select loot, run `MONSTERDIE{id}`, then clear instance ID. Death packet includes the pre-subtraction HP in this branch; don't infer a surviving instance from that packet (`:1771-1803`).
6. `GainExp` only accrues while level<80; elite path while level<World.MaxLevel. Both cap XP at signed Long max and check `Int(1000*level^1.3)`, increment once/reset XP to zero/recalculate stats (`Server/modServer.bas:239-287`). Do not invent a carry-over/multiple-level loop.

## Monster melee → player

`Server/modMonsters.bas:419-485`: only reached through the valid adjacent target branch, after movement scheduling. `Tick > AttackTimer` plus directional-wall check; advance attack timer 800 ms, or 440 ms for bit 5. Roll hits iff `Int(Rnd*100) > max(30-monster.agility,0)`. Damage is `clamp(PlayerArmor(target,monster.strength),0,255)`.

`PlayerArmor` (`Server/modCombat.bas:358-439`) can first subtract shield `Object.Data(1)` on a 30% block (`Int(Rnd*100)<30`), then subtract derived player `.TotalDefense`. It also wears shield/ring/armor/helmet and may destroy equipment/recalculate stats. The original `Not ExamineBit(...)=255` checks and the defensive-ring `.Inv(5)` write are suspicious legacy expressions; audit rather than silently assuming intended invulnerability/equipment semantics. Successful lethal damage runs `MONSTERKILL{id}` before `PlayerDied`; veto can stop the death branch. `PlayerDied` (`Server/modServer.bas:1068` onward) introduces PLAYERDIE, arena/death timers, item loss and respawn policies; current exploration damage/respawn is not parity.

MvM uses strength minus target armor clamped 0..255, `MVMATTACK{id}` / `MVMDIE{id}` hooks, and **commented-out loot code**, not the player-kill reward path (`Server/modMonsters.bas:486-526`).

## Loot semantics

Player kill selects **one** slot uniformly: `D=Int(Rnd*3)`; only if Object(D)>0 call `NewMapObject` with its Value at the corpse tile (`Server/modProcess.bas:1794-1798`). No reroll of empty slots, no independent rolls, no interpreting values as chance or guaranteed item counts. Wolf Rat has three empty object IDs and drops nothing despite values 2 and 3.

`NewMapObject` (`Server/modServer.bas:992-1026`) transforms Value by object type: weapon/shield/armor/helmet → `Object.Data(0)*10` durability; ring → `Object.Data(1)*10`; money/ammo types 6/11 use supplied Value (minimum 1, added into selected slot); other types set value 0. Gear/rings roll prefix/suffix; dropped objects have randomized expiry timestamp. Definitions therefore retain raw loot values rather than precomputing inventory quantity/durability. Ground slots/capacity, prefixes/suffixes, ownership and expiry must be integrated before calling loot faithful.

## Scripts and player-stat prerequisites

The private Scripts table contains **2826** names. IMPORTANT: the original index is case-insensitive; the earlier exact-case audit was incomplete. Lowercase `playerdie` and `monsterdie1` ARE PRESENT, as are many other lowercase monster hooks. Source-grounded uppercase metadata is regenerated by tools/export_hook_policy.py and independently compared against all original names. ATTACKMONSTER34/56 deny below50; MONSTERDIE1 includes party XP/RareDrop356, so Troll Scouts stay disabled. No global ATTACKMONSTER or GAINEXP appears after normalization. PLAYERDIE has flags/artifact/guild/low-level protection branches; lethal monster hits now explicitly deny until that policy is ported. Map20 monster248 has no relevant monster/map20 hooks and is the supported second encounter. No script contents are copied into public catalogs.

`Server/modScript.bas:836-861` seeks by name and runs stored **compiled Data** through `RunASMScript`; absent scripts default to zero/continue, but present hooks cannot safely be treated as absent. The web port has no such VM. Gate scripted encounters (especially Guard 56 and type34) or explicitly port allowlisted behavior server-side; do not execute or publicly ship original script source/bytecode. Additional map/join/timer hooks require separate auditing for any expanded test area.

Historical pre-combat prerequisite audit (superseded by the class/Wolf Rat implementation): the state then only provided exploration `hp:100,maxHp:100` (`game/world/movement.mjs:39`) and inventory `level:1` (`game/items/inventory.mjs:48`), not an original character class/stat contract. Missing prerequisites include class selection/definition, World stat configuration, derived PhysicalAttack/TotalDefense/MagicDefense/maxima, XP/death lifecycle, equipment-slot mapping and wear, affixes, and authoritative mutable monster instances/timers/RNG. Player agility is the source constant 30; do not invent a per-character base agility progression.

`CalculateStats` (`Server/modServer.bas:2397-2635`) derives melee attack from type1 weapon **Data(1)**, affix contributions, offensive ring Data(2), then World.StatStrength, capped at 255. Defense includes armor/helmet Data(1), defensive ring Data(2) and affixes, capped at 255; shield's direct protection is conditional in PlayerArmor. HP uses `Class.StartHP + CInt((Class.MaxHP-Class.StartHP)*(level/World.MaxLevel)) + World.StatConstitution` plus relevant affixes, capped at 255 (:2581-2606). Equivalent energy/mana formulas use class values and world stamina/wisdom. Thus the existing 100 HP is not a verified class maximum, nor may the exporter invent attack=10 or choose a class. Import/validate the necessary **public configuration subset** next, not accounts.

## Concrete next-milestone targets and minimum slice

| Target | Real content and feasible test | Caveat |
|---|---|---|
| Map119, West of Crendale, monster2 Wolf Rat | Reachable west exit from map1; map flags0; spawn definitions slots0/1 both `(2,45)` → natural instances0/2. Wolf Rat sprite57, HP24, strength1, armor0, speed1, sight7, agility17, flags0, XP60, magicDefense0. Tiles (4,4) and (5,4) both Att=Att2=0: deterministic harness may place player/monster there to test adjacent melee and pursuit. | No monster-specific script in audited names. RNG/spawn fixture must be labelled deterministic, not a natural spawn guarantee. All loot slots empty: good no-loot kill test. Map hooks still audit independently. |
| Map30, Darkcone Forest, monster1 Troll Scout | flags8; slots0/1/2 `(1,0)`; reset creates0/2/4. Sprite33,HP14,strength4,armor1,XP220; loot `(6,8),(6,9),(27,1)`. | BLOCKED: lowercase MONSTERDIE1 invokes party XP/RareDrop; gear27 also needs random affixes. Do not enable from an exact-case hook search. |
| Map20, Northern Beach, monster248 Sand Nymph | flags8; slots0/1/2 rates9/1/0; reset0/2/4. Sprite58,HP16,strength6,armor2,sight4,agility14,flags0,XP160. Loot `(6,8),(6,9),(0,1)`. | Implemented second encounter: one-slot coin/empty loot; no relevant monster/map20 hooks. Source80 slots and durable expiry/pickup; lethal PLAYERDIE branch explicitly denied. |
| Map1, City of Crendale, monster56 Guard | slot0 `(56,0)`; sprite51, HP255, strength37, armor42, sight6, agility80, flags1, XP10. | **Negative/unsupported test at current level1**: ATTACKMONSTER56 blocks below50. Not a starter kill target. Use it to test scripted encounter rejection, not invented success. |

Recommended smallest honest slice: first export validated world/class configuration and establish a class-derived player state; then per-session authoritative live instances (separate from immutable definitions/maps), injectable clock/RNG, five-definition natural spawning, shared timers, actor collision, map119 Wolf Rat rendering/aggro/cardinal movement, bounded melee request validation with 850 ms player cooldown and original hit/damage rules, and nonlethal inbound damage. Explicitly reject scripted encounters and unsupported gear/affixes/MvM/magic/PvP. Before enabling lethal attacks, implement and test player death, XP and monster removal; Wolf Rat permits a no-loot first kill. Add Troll Scout loot only when ground-item conversions/expiry and equipment wear are supported. Any temporary invulnerability, adjacent-only rule or no-wear restriction must be documented as a slice limitation. This was the catalog milestone proposal; the class/Wolf Rat/AI portion is now implemented, while the broader restrictions remain.

Verification: initial catalog test was observed failing because the artifact was absent before writing the exporter. Subsequent tests compare **every exported field in every row** against independently schema-mapped CSV; assert deterministic stdout/public-field allowlists, all sprite/loot references, map counts, known missing references and concrete map119 fixture tiles. Run commands above for current pass/fail results; Python tests also verify all original map round-trips.
