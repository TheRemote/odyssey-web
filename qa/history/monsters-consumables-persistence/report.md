# Unattended OdysseyClassic batch — final verified report

## Completed deliverables (five bounded slices)

1. CONTENT CATALOG: game/extended-catalog.json contains51 accepted Magic,54 Prefix and36 Suffix definitions, exact original IDs/text/storage columns. Deterministic stdlib exporter validates schema order/width/types/text/ranges/duplicates; independent tests compare every field of every accepted original row. Loader/server-wire/client offsets are documented. Disabled Magic icon/timer storage is not misrepresented as runtime behavior. No extra public catalog route is needed, and private scripts/accounts/blobs are not served.
2. CHARACTER LIFECYCLE: selected-class exclusion masks, plain type1 weapon attack and successful-hit wear/destruction are server-owned. Weapon Data(1) contributes attack; destruction recalculates before damage. Source flagbit1 sets durability1 rather than decrementing. UI shows derived attack/durability and explains unsupported defensive gear. Existing saves remain compatible; armor/shields/rings/affixes still block combat rather than silently ignoring effects. Actual original dagger pickup/equip was exercised, with no grants.
3. COMBAT/LOOT: actual map20 Northern Beach Sand Nymph248 encounter, original reset natural slots0/2/4, move-triggered notice, greedy/cardinal pursuit,6-damage melee,16 HP,160 XP. Kill chooses exactly one source slot:8 coins,9 coins,or empty; no reroll. Ground coins use80 slots, durable IDs/expiry, same-tile pickup, stack Long bounds and atomic persistence. Map30 Troll Scout was deliberately NOT enabled: fresh case-insensitive audit found lowercase MONSTERDIE1 with party XP/RareDrop356, and Hatchet27 also needs affixes. Map20 is the source-grounded substitute, not a falsely supported Troll Scout.
4. NPC PARITY: literal /bank command, case-insensitive/trimmed and bounded, independently server-authorized using current map NPC banker flag. Real input/control focuses the bank vault. Remote map/NPC overrides, invalid commands and cross-origin requests reject. Viewing/replay grants nothing; existing atomic transfer/script gates remain.
5. SCRIPT COMPATIBILITY: inventory of original MBSC flat32/native DLL/callback dependencies, plus ONE explicitly allowlisted source-hash-pinned USEOBJ1 translation: original map678 tutorial message then Continue. It is required by actual Rusty Dagger equipment use and was exercised through HTTP/browser. Fixed two-operation budget; hostile names/context/program/opcode/bounds/budget tests. No original blobs, compiler, DLL, eval or native callbacks execute. Present unknown hooks continue to deny; this is not a general VM.

## Critical audit corrections / remaining blockers

Original Scripts indexing is case-insensitive. Earlier exact-case combat notes missed lowercase playerdie and monsterdie1. PLAYERDIE has access/flag/artifact/guild/protection branches and is NOT translated: lethal monster hits now explicitly reject before HP mutation/respawn. Nonlethal damage works. This safety restriction is not full death or invulnerability parity; original tile-death and atlas-reset behavior remains an explicitly labeled exploration approximation.

Static pickup now also honors GETOBJ. Wine7 and Sushi48 pickups reject because their ration hooks are present (getobj48 was lowercase). This intentionally narrows prior QA that incorrectly bypassed those hooks. Already-held supported restorative items retain their use behavior; no replacement items were granted.

No general spell/affix/quest/death VM, gear affix generation, defensive-gear combat, multiplayer, accounts, migration or public deployment. Drop expiry is an absolute-wall-clock adaptation of source300000ms+jitter, not original occupied-map monotonic processing/global resets. Map entry initializes isolated encounters rather than shared original map lifetime.

## Tests actually executed

- Baseline:85 JavaScript tests and2 Python map tests green; directory is not a git repository.
- RED observed for new catalog artifacts, weapon behavior/class gates, command route, second encounter/loot, script module and sprite frame helper before implementations.
- Full JS/map suites run between integrated milestones. Final npm test:101 passed,0 failed. Final npm run test:maps:2 passed, including all1520 original map round-trips. No npm dependencies installed.
- Invalid/remote/cross-origin commands, unknown scripts, class/gear/affix denial, loot empty rolls, repeated kills/pickups, capacity/overflow/expiry and isolation tested.
- New durable seam tests include saved loot identities/restart, old-state preservation, strict malformed-present-loot startup rejection/no overwrite, tutorial hook integration, and forced rename failure rolling back pickup, equipment/stat recalculation and encounter spawning.
- Final recursive main save scan:0 stats/combat keys. Save0600/directory0700. All8 preexisting main sessions retain identical gameplay data versus the private pre-rollout backup (ignoring touched/lastMove bookkeeping).
- Final HTTP read-back: main healthy,1520 maps,local persistence. Policy/catalog/private script/save routes all404. Port8092 has no listener.

## Actual browser and rollout evidence

Candidate8092 used its own private .saves/overnight-candidate.json, never the main save. Knight acquired original map206 Rusty Dagger via movement/pickup controls, jumped678 using the explicitly labeled atlas, equipped and saw the exact original congratulatory hook message; attack18. Natural map20 monsters rendered/acquired/pursued; HP51 fell to3 at the explicitly blocked lethal boundary. Attack killed a Sand Nymph, awarded160 XP, rolled9 coins; the player walked to the corpse and picked them up. Dagger durability became1 per source flagbit1. /bank denied on the beach; actual bank5 controls deposited5 earned coins, leaving4 in the pack. Real candidate process replacement plus ordinary same-origin reload preserved XP160,attack18,equipped dagger durability1,bank5,pack4. An earlier harness navigation selected a fresh token; the existing saved session was recovered privately, and a second true process replacement/ordinary reload verified automatic resume without any game-state editing.

The monster idle renderer was also corrected to direction*3 atlas columns (three frames per direction). Final candidate pixel comparison against the original sprite sheet matched all sampled nonblack pixels for three Sand Nymphs:257/257,258/258,258/258. Browser errors observed: none. Screenshots were inspected, not synthesized.

Owned main PID403708/cwd was verified before stopping; private non-overwriting0600 backups were created before schema/rollout changes. Main8091 was replaced only after candidate verification. Main browser independently exercised real dagger pickup/tutorial hook and natural Sand Nymph kills: first empty loot, then8 coins and320 total XP. A bounded QA walk initially hit original palm obstruction; actual left/up movement around it collected the corpse coins. /bank controls deposited5, leaving3 coins in pack. A second actual main process replacement and ordinary browser reload read back map5,XP320,attack18,equipped dagger durability1,bank5,pack3 and resume feedback. No grants, fabricated content or original database/account migration.

Final owned main: PID414696, tracked process proc_8d99af0d27c1, cwd /home/james/odyssey-web, loopback127.0.0.1:8091, persistent .saves/sessions.json. It is left running with process retention enabled, not installed as a reboot-persistent service. Temporary candidates stopped.

## Artifacts and next work

Main URL: http://127.0.0.1:8091/
Source contract: qa/history/monsters-consumables-persistence/source-notes.md
Progress/resume history: qa/history/monsters-consumables-persistence/progress.md
Final JS output: qa/history/monsters-consumables-persistence/js.log
Inspected screenshots: qa/history/monsters-consumables-persistence/sand-nymph.png, qa/history/monsters-consumables-persistence/sand-nymph-final.png, qa/history/monsters-consumables-persistence/bank.png, qa/history/monsters-consumables-persistence/main-bank.png
Private backups: .saves/pre-overnight-20261123-224858.json and .saves/pre-overnight-rollout-20261123-231312.json (never publish).

README, ROADMAP, combat notes and prior QA boundaries updated. Port skill references now record case-insensitive hook discovery, plain-weapon wear, map20 alternative, sprite stride and ordinary-reload restart verification. Next source-grounded work is narrow ration/death-policy translations, then defensive gear/affixes and Troll Scout RareDrop/party semantics; none claimed completed here.
