# OdysseyClassic batch02 — final consolidated report

## Five completed substantive gameplay features

1. RATION PICKUP: bounded hash-pinned GETOBJ7/EnergyRation and GETOBJ48/Ration restore actual original food acquisition into inventory, with physical-instance group limits, capacity/dead/replay/atomicity checks shared by static and dynamic pickups. Use remains exact restorative consumption, even at full vital. The original Sushi message says three but the actual cap is five; both preserved.
2. PROTECTED DEATH: normal isolated selected levels1–15 now take lethal damage, retain items/XP, persist a six-second dead state and resurrect through audited original dependencies to map677 below10 or map1 at10–15 with full vitals. Monster and tile lethal paths share policy. Unknown access/flags/guild/artifact/arena/high-level branches and unsafe references reject before HP/items/XP loss. Pending death cannot be bypassed with an atlas jump.
3. DEFENSIVE EQUIPMENT: source-defined armor/helmet defense and magic defense, conditional30% shield blocks, exact hit-side wear/flagbit1 behavior, destruction and stat recalculation integrated with combat, UI and persistence. Unsupported equipment/modifiers still deny. Real Buckler11/Leather36 acquired from original map206; natural Troll strength4 hits2 with defense2, shield can subtract one more.
4. TROLL SCOUT ENCOUNTER: real map30 natural reset spawning/notice/pursuit/combat, normal220 XP, exactly one8/9-coin/Hatchet27 drop roll, then full bounded single-player MONSTERDIE1/RareDrop356 independent1/20000 roll. Party contexts deny; no present hook skipped. Hatchet has actual50 durability, genuine0/0 affixes, corpse pickup/equip/stats/wear and persistence. RareDrop success is deterministic-test evidence, NOT a claimed natural1/20000 browser reward.
5. ACTIVE REGENERATION (explicit adjacent replacement): original2000ms player timer restores HP8, mana7, energy from post-heal HP/max ratio, with maxima clamps, dead gating, poll-spam prevention, durable rollback and no offline catch-up. UI polls all selected characters; natural combat damage/recovery was observed.

## Why naturally affixed loot was not counted

The actual Prefix AND Suffix catalogs lack ID1. Original RandomPrefix/RandomSuffix scan from ID1 to FIRST missing name; their totals are therefore zero. Preserving actual41% chance checks and the source loop-index post-check bug still produces0/0 on every natural gear drop. A naturally affixed browser reward would require invented semantics or a scripted grant; none was made.

Supported canonical optional prefix/suffix fields, exact names/tooltips, ModificationType8–13 effects, equipped stat/destruction lifecycle, bank preservation and strict save upgrades are integrated and tested with labelled fixtures. Unknown modifier types and malformed present fields reject. This lifecycle is additional prerequisite work, not falsely counted as the fifth playable feature. Native regeneration is the substantive source-grounded replacement permitted by the request. Exact anchors and all reviewed script pins are in qa/history/survival-combat/source-notes.md.

## Verified test output

Baseline live repository:101 JS tests+2 map tests green; not a git repository, Node26.12.1. No npm dependencies installed and no git initialization.

Final actual commands:
- npm test:123 passed,0 failed.
- node --test tests/:123 passed,0 failed (independent recursive rerun).
- npm run test:maps:2 passed; all1520 original map roundtrips.

RED observed before ration, defense, death, affix, encounter and regeneration implementations; new lethal tile entry regression observed RED before preserving actual corpse tile position. Full suites run between integrated milestones and after final changes. Final logs qa/history/survival-combat/js.log, qa/history/survival-combat/recursive-js.log, qa/history/survival-combat/maps.log.

Coverage includes source-drift rejection for every13 pinned source; unknown/case-variant/hostile hook names/programs/budgets; actual Wine HTTP pickup/Use/replay/restart/isolation; deterministic armor/shield/miss/block/destruction; supported modifier fields and old plain saves; natural-spawn mechanics; one-roll/empty/full-ground/expiry/Long bounds; party rejection before wear/XP; rare-facing PRIMARY-attribute fallback; malformed new-state startup no-overwrite; actual map90 lethal tile entry; level21 death denial unchanged; forced durable-write failures rolling back death entry, resurrection and existing inventory/combat mutations; cross-origin/misuse/private-route regression tests. Deterministic save/monster/rare fixtures are explicitly labelled and were not used as browser success.

All9 preexisting live main sessions preserve identical gameplay versus the private pre-upgrade backup (ignoring touched/lastMove bookkeeping). Final recursive save scan found0 stats/combat/regenAt persisted fields. Main save0600/directory0700. Old main save fully validated through the upgraded loader without mutation before rollout.

## Actual browser, restart and rollout evidence

Candidate loopback8092 used unique private .saves/batch02-candidate.json. Browser controls acquired/used original Wine7, acquired/equipped real Buckler11 and Leather36, naturally spawned/acquired/fought Troll Scouts. First natural kill220 XP/8 coins; corpse pickup. Second natural kill total440 XP/Hatchet27; real corpse pickup/equip attack12. Armor wore and shield became1; real incoming4 attack mitigated to2; regeneration restored vitals. No playable grants or seeded damage.

With armor/shield voluntarily unequipped, a natural Sand Nymph encounter reduced HP through51,45,47,35,31,19,15,3,0, then original protected resurrection reached map677(2,2),HP51,XP440 with all possessions retained. Inspected screenshots qa/history/survival-combat/troll.png and qa/history/survival-combat/resurrection.png. The browser harness later reset to about:blank; private QA-session recovery was labelled, then a NEW actual candidate process replacement and ordinary same-origin reload independently verified automatic resume: map677/XP440/Hatchet50 equipped/coins8 and gear wear. Recovery alone was not counted as automatic-resume evidence.

Main rolled out only after candidate verification, owned PID/cwd checks and a fresh non-overwriting0600 backup. A NEW separate main QA session (no preexisting-session gameplay mutation) exercised:
- Original Wine pickup/full-energy Use, then five additional real Wine pickups; sixth denied with exact ration-cap feedback.
- Original map206 Buckler/Leather pickup/equip.
- Natural map30 Troll kill220 XP, actual Hatchet50 roll/corpse pickup/equip.
- A further successful Hatchet attack did11 damage; durability50->49. Leather450->449, Buckler650->1 through actual inbound combat.
- Quiet map5 checkpoint and another actual owned main process replacement. Ordinary reload automatically resumed XP220,attack12,defense2,magic defense1,equipped Hatchet49/Buckler1/Leather449 and five Wine.

Token-free exact main readback qa/history/survival-combat/main-restart.json. Inspected screenshots qa/history/survival-combat/main-checkpoint.png and qa/history/survival-combat/main-inventory.png. Fresh main reload error/unhandled-rejection observers returned[]. Original content/icons rendered; no naturally affixed item presentation or natural rare Vest drop is claimed.

## Final running service and limitations

URL http://127.0.0.1:8091/
Owned main PID451743, tracked process proc_65587ebfc0b4, cwd /home/james/odyssey-web, node server.mjs, private .saves/sessions.json, persist_on_release true. Actual health reports ok/1520 maps/local persistence. Candidate stopped;8092 has no listener. Port8080 untouched. This is not a reboot-persistent system service or public deployment.

Private backups (never serve/publish): .saves/pre-batch02-20261124-072850.json, .saves/pre-batch02-rollout-20261124-075201.json, .saves/batch02-verified-main-checkpoint.json.

Remaining: death outside ordinary levels1–15, legacy flags/access/guild/artifacts, ring combat, modifier types0–7, general spell/script VM, party/multiplayer, accounts/migration and public deployment are unsupported. Dead HP0/deadline, wall-clock drop/death timing, per-session encounters, existing fixed appearance and explicitly exploration-only atlas jumps remain documented adaptations; no full original-server parity. Living atlas jumps still refill vitals and are not a gameplay ability.

README/ROADMAP/COMBAT_SOURCE_NOTES and port skill references updated. Original source/database untouched. Previous batch reports preserved. Durable checklist and exact milestone history qa/history/survival-combat/progress.md; final source contract qa/history/survival-combat/source-notes.md.
