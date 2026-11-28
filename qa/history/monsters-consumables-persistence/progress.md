# Unattended batch progress

Baseline verified: not a git repository; owned main PID403708 cwd /home/james/odyssey-web. 85 JS tests and 2 Python tests pass (1520 maps). Source and private data remain read-only.

Required discovery read: roadmap, README, combat source notes, monster AI and consumables reports, all four port skill references.

Final deliverables (all completed, integrated, tested and rolled out):
1. Validated Magic/Prefix/Suffix catalogs, full independent rows and deterministic exporter.
2. Selected-character plain weapon stats/wear/destruction and class exclusion.
3. Sand Nymph map20 encounter and one-slot durable ground loot (Troll Scout map30 deliberately blocked by fresh hook evidence).
4. Literal /bank current-NPC authorized interaction and vault controls.
5. Source-pinned USEOBJ1 tutorial hook compatibility; present unknown hooks deny.

Integrated engine milestones (browser/rollout pending):
- Catalog: 51 Magic,54 Prefix,36 Suffix; every accepted row compared independently to SQL-mapped CSV. Loader modDatabase.bas:549-660; wire modProcess.bas:967-987. Stored disabled Magic icon/timer columns are NOT runtime defaults.
- Lifecycle: plain type1 weapon Data(1) attack, successful-hit wear and destruction-before-damage; selected class exclusion bits; present USEOBJ gate. modServer.bas:2415-2417,2603-2606; modCombat.bas:521-562; modProcess.bas:1237-1239. Armor/ring/shield/affixes remain blocked for combat.
- Script compatibility: source-pinned USEOBJ1 translation (map678 message then Continue), integrated with real dagger equip. Present other hooks deny. No original blob execution; fixed two-operation budget, hostile names/opcodes/bounds/budget tests. Original script.dll is PE32 i386; original native callback table is not a sandbox.

RED observed before each new engine. Latest full suite97 JS/2 Python green. New private0600 non-overwriting backup created before save changes. Main still frozen/unchanged.

CRITICAL fresh-source correction: script names are case-insensitive. Previous combat notes used case-sensitive inspection and incorrectly reported PLAYERDIE and MONSTERDIE1 absent. Both are present in lowercase. MONSTERDIE1 performs party XP and RareDrop356; map30 is therefore NOT safely supported. Replaced candidate with actual map20 Sand Nymph248: same source reset-spawn slice,6 damage,16 HP,160 XP,loot8/9 coins/empty. No relevant monster/map20 hooks present. Map30 stays unsupported. Present PLAYERDIE now explicitly blocks lethal monster hits rather than silently inventing successful death. Existing immediate tile death remains labeled exploration approximation.

Integrated additional milestones (browser/rollout pending):
- Second encounter: map20 Sand Nymph; reset bit8 natural slots0/2/4, normal greedy movement (not A*), exactly one loot slot, persistent ground coins,80-slot limit, source300000ms expiry with +/-30000ms jitter (wall-clock durable adaptation), same-tile pickup, Long overflow rejection. Unsupported gear drops remain rejected.
- NPC: literal /bank opens server-authorized current NPC bank view with matching input/control and focus; no remote rewards or bypass of bank transfers. Source client frmMain:3671-3679/server modProcess:2629-2640.
- Pickup now honors GETOBJ for static objects too. Wine7 and Sushi48 have present ration hooks (48 lowercase); pickups now deny rather than bypass. Existing Wine success regression changed to assert safe unchanged denial; restorative engine still works for legitimately held supported items. This compatibility tightening is intentional and must be prominent in final limitations.

Candidate browser verified (no grants): Knight -> actual map206 dagger pickup -> map678 equip displays original congratulatory USEOBJ1 message, attack18. Map20 natural reset spawns render; movement attracts Sand Nymphs, HP51 drops to3 (lethal hook boundary), real Attack kills for160XP and rolls9 coins. Walked to corpse and picked up; dagger durability became1 per source flagbit1. /bank denied on beach; jump5 -> /bank opens/focuses actual vault -> deposit5 earned coins, leaving4 in pack.

Actual candidate process replacements plus ordinary browser location.reload verified map5,XP160,attack18,equipped dagger durability1,pack4 coins,bank5. First harness goto navigation selected a fresh token; resumed original saved session without changing game state, then repeated a second real process restart with ordinary reload and confirmed automatic resume. No identifiers disclosed.

New tests cover malformed present loot startup/no-overwrite, persisted drop identity and once-only pickup, scripted/tutorial equip, forced durable failures rolling back pickup/equipment/runtime spawn, runtime leakage and private routes. Latest full suite101 JS/2 Python green. Also fixed original monster idle atlas stride (direction*3 columns) with RED/GREEN pure rendering test; final candidate restarted to load that frozen UI. Screenshots qa/history/monsters-consumables-persistence/sand-nymph.png and qa/history/monsters-consumables-persistence/bank.png inspected.

FINAL VERIFIED: final candidate pixel samples exactly matched original sprite nonblack pixels257/257,258/258,258/258; no browser errors. Main rolled out with private backup and all8 preexisting sessions' gameplay unchanged. Independent main browser real dagger hook and Sand Nymph kills produced320XP,8 earned coins; actual left/up walk around a palm collected loot after the bounded QA walker hit an obstacle. /bank deposited5,leaving3 in pack. Main process replacement + ordinary browser reload preserved map5,XP320,attack18,equipped dagger durability1,bank5,pack3.

Final npm test101 passed/0 failed; map suite2 passed/1520 round-trips. Save0600/directory0700,0 runtime stats/combat leaks,private paths404. Temporary8092 stopped. Main running loopback8091 PID414696/tracked proc_8d99af0d27c1 with retention enabled. Final report saved qa/history/monsters-consumables-persistence/report.md; source boundaries qa/history/monsters-consumables-persistence/source-notes.md. README/ROADMAP/old QA/source notes and relevant port skill procedures updated. Next future scope: audited ration/death translations and defensive gear/affixes; no batch work remains pending.
