# Batch05 final report — three bounded gameplay additions

Exactly three substantive additions shipped. No new spell is claimed: item2 is the explicitly disclosed adjacent NPC-transaction replacement allowed by the brief. No progression grind, grants, multiplayer/accounts, dependency/config/provider changes or Git initialization.

## 1. Ordinary timed doors

Primary Att4 doors now open on actual entry and close at strict >10000ms; entering an already-open door does not extend its deadline. Original background1 disappears/restores; collision uses effective primary attribute without erasing secondary blocking. Ordinary doors remain passable when closed, and entry reopens them; they are NOT key walls. Ten COMBINED active ordinary/key slots per map, with native full-slot ordinary passage but no visual opening. Map definitions remain immutable and sessions isolated.

Per-session absolute wall deadlines adapt native occupied-map timers. Optional ordinaryDoors is absent-only; malformed present fields/keys/tiles/deadlines/duplicates/capacity reject startup without overwrite. Historical state.openedDoors remains stored but does not keep old doors open forever. Downtime expires timers. Native secondary Att2=4 writes/restores PRIMARY Att and can allocate duplicate slots; this corrupting branch and primary-door/secondary-script combinations are explicitly unsupported. Source flags do not add a normal-door gate.

Candidate actual controls: exploration atlas2, original three-step outdoor warp into tavern10, walk from5,10 to5,9 then enter door5,10. Open/exited/closed/reopened. Canvas closed SHA2564a47759ea904e660febb7869b505ad0d735b3df016cdac114848a331b74b3ca5; open e85c45b9b7630e37652b73511445d57b3e2d3957d3eb2071c9713986bb7cddbf; reclosed matches original closed EXACTLY. See batch05-door-browser.json and actual canvas PNGs. Initial jump10 placed the explorer in the isolated barkeep area; that blocked route was not counted as door acceptance. Acceptance used the genuine outdoor warp, not a save edit.

## 2. Real Wine NPC purchase — additional-spell substitution

Original Wine7/gold6 NPC trades now run pinned GETOBJ7→EnergyRation and absent DROPOBJ6 before spending payment. Source free-slot-before-payment order, per-NPC original prices, physical quantities and five total Wine/Beer/Endurance Draft cap remain. Sixth over-cap purchase rejects without consuming coins; unknown scripted offers remain disabled. Existing restorative Wine Use is unchanged, not counted as a separate new feature.

Recovered genuinely earned Rogue15 used actual Barkeep Exchange button:799->499 coins; Wine0->1. Original map10 cost300, no grants or modified XP/items. See batch05-trade-browser.json. Deterministic labelled fixtures test five successes then sixth denial, mixed energy-item cap, insufficient/equipped payment, full bag, remote/dead actors, capability budget and newly-present unknown DROPOBJ6. Forced durable rollback restores both payment and reward.

Spell audit reason: eligible119 Void Bolt is another Static Tear-style3mana facing projectile, not materially distinct gameplay.118 Telepathy sets flag94 consumed by clickplayer→playerscan against another player; a flag-only button would be fake single-player functionality.176 Stealth requires full status9/sprite255/flag/timer/restoration closure including conditional Sprite helper, still unavailable in the bounded runtime, and supplies no native AI immunity. Exact source details/hash are in batch05-source-notes.md. No learned skills, fake buffs or repeated projectile counted. Native extracted Scripts cache was read-only; no fresh mdb-export claimed (tool unavailable).

## 3. Explicit monster attack presentation

Authoritative hit/miss/death/blocked events now include stable runtime UUID+serial, sanitized actor/map/monster identity, facing, target player tile, byte damage and simulation time. All attack events survive combat-result priority plus simultaneous projectile/regen results. Matching original monster sprite uses direction*3+2 for five26ms draws/130ms only on hits including zero-damage/death. Native miss branch does NOT set the attack pose. No HP-delta actor inference, client damage authority, invented art or audio. Local melee156ms and projectile/cast presentation retained.

Candidate original map30 naturally reset-spawned Troll Scouts; a successful right movement acquired pursuit.16 authoritative natural events (hit and miss) and52 actual world-canvas attack draws recorded. Original sprite33 row1024, attack source column2. Two real canvas captures saved/visually inspected; SHA256314184d6cfe13593dbc7f0cc1590b8a1afa2bb62d317f25ab960e72779707f0b and cff510745d8da0e09b119a48b66e5bd89fce17411ab02393e4efae063afb6d1c. No seeded playable monsters or grants. See batch05-monster-browser.json and batch05-natural-attack-{0,1}.png. Deterministic tests assert exact pose boundary rather than requiring browser scheduling to observe each nominal frame.

## Tests and durability

- Door RED:4 new failures; targeted GREEN19/19 with existing keys/world.
- Trade RED:1 failure; targeted GREEN14/14 with shops/doors.
- Event RED:missing export; first integration31/33 found one mistaken fixture expectation (rat damage1 not4) and invalid direct-runtime fixture. Corrected, then full suite passed.
- Integration node --test tests/:176 passed before extra rollback test.
- Final node --test tests/:177 passed,0 failed. Log $TMPDIR/batch05-final-tests.log.
- npm run test:maps:2 passed, including all1520 byte-exact map round-trips.
- Added10 tests total. Labelled synthetic/deterministic fixtures never enter playable saves. New durable test uses clock/RNG-controlled native spawn then a failed monster tick; HP/clocks/runtime event serial/RNG roll back, retry emits one same-runtime serial1 event, immediate repeat has none. Existing regression suites cover gear wear/destruction, XP/loot/death, projectiles, keys, food and regen.
- Forced directory-at-save-file EISDIR errors are intentional rollback evidence, not live-server errors. Old-save load remains byte-unchanged, successful door/trade state restarts, malformed ordinary fields reject without altering bytes. Runtime stats/combat/regenAt/projectile/effect/events stay unsaved.

## Recovery, restart and rollout

Complete latest .saves/batch04-two-item-review.json copied UNCHANGED to unique .saves/batch05-candidate.json mode0600. Resumed owned Rogue privately; no tokens in reports. This is intentional QA recovery, NOT a new acquisition or automatic-resume claim.

Candidate PID39268 ownership/cwd/cmdline verified before stopping; replaced by40418. Ordinary same-origin Page.reload automatically resumed exact acknowledged position/inventory/bank/character XP/gear/spells (matches:true). See batch05-candidate-restart*.json. Runtime encounter reset is intentional, not persisted monsters.

Main remained PID32617/frozen public bundle during implementation. Nonoverwriting0600 backups: .saves/batch05-main-before.json and fresh .saves/batch05-main-rollout-before.json. Upgraded createServer loaded current main save without listener or ANY byte rewrite before rollout. Verified exact owned PID/cwd/cmdline and listening8091, stopped only that main; started41518 with original SAVE_FILE, loopback and persist_on_release. Main separate new unclassed QA explorer used real native warp/movement controls to open tavern door, read back and store deadline. Actually stopped verified41518, waited10.2s offline, started41897. Ordinary same-origin reload preserved exact gameplay, expired the door across downtime, then real movement reopened it. See batch05-main-restart*.json.

Final main PID41897 / proc_4289f2863c3b, persist_on_release, http://127.0.0.1:8091. Main health read back ok,1520 maps,local persistence. Candidate40418 ownership verified then stopped;8092 left stopped.8080 unrelated/untouched. Main/candidate/local app.mjs, animation.mjs, spells.mjs and projectile-effects.mjs HTTP bytes matched; candidate/browser acceptance is distinct from fresh main door/restart acceptance (Wine/monster pixels were exercised on candidate, not falsely claimed fresh main).

All17 preexisting main sessions retain EXACT saved gameplay excluding touched/lastMove bookkeeping. Main now19 sessions due two new QA explorers; none of the preexisting17 were edited. Zero runtime leaks in saves. Nine private paths tested404 including Scripts/Accounts/raw schema/save/policy/server/tools/QA/traversal-style path. Exact public route allowlist unchanged. Original server.dat SHA256 remains d444d1807908b2a3f99d124a45aac85ff7aa539f7da77263fcda0e3e2aa1321a. Original sources and private data were only read.

README/ROADMAP and relevant odyssey-classic-port skill lessons updated. Source contracts: qa/history/doors-trade-monster-events/source-notes.md. Progress checklist: qa/history/doors-trade-monster-events/progress.md. Machine-readable final preservation/privacy/assets results: qa/history/doors-trade-monster-events/rollout-checks.json.

## Remaining limitations

No additional spell enabled; explicit NPC substitution above. No full script VM, Stealth/Telepathy, multiplayer, universal monster attacks/audio or new encounter types. Secondary door quirk denied; absolute-wall-time/session-isolated slots differ from shared native map timers. Presentation begins on observed authoritative receipt and can skip nominal refresh frames; bounded128-ID replay cache is presentation-only. Main acceptance used new explorers, preserving all prior characters. No outstanding acceptance blocker for these three bounded additions.
