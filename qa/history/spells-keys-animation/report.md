# OdysseyClassic batch03 — final consolidated report

## Five new integrated gameplay/presentation slices

1. ORIGINAL SKILL AVAILABILITY + CONTROLS. Server-derived native class inclusion-mask/level filtering, sanitized descriptions, usable cast controls, strict living/class/level checks and unsupported-script denial. Mage1 genuinely has Static Tear117 and all four classes have Use Health Pot255. This replaces the proposed trainer/scroll learning design: the actual source dispatches automatically eligible skills; no actual learned-book path was found and none was invented. No client grants or fabricated learned save field. Existing saved class/level restores eligibility; new strict optional spellState persists acknowledged cooldown only.
2. SOURCE RESTORATIVE CASTING. Exact pinned SPELL255 selects strongest held health food by original priority, consumes one physical instance even at full HP, applies original script amounts/max clamp, with casting gate and atomic durable rollback. This is not ordinary consumable Use: Sushi restores6HP through the spell versus2HP through normal Use. Real Sushi acquired through map692(4,9) and existing Ration pickup controls; main browser cast changed HP28->34 and removed that item.
3. STATIC TEAR OFFENSIVE CASTING. Exact pinned SPELL117, Mage1, mana3, original PlayerDamage/weapon wear and VB Divide/strength formula, facing projectile, authoritative collision/walls/edge stop, magic defense rather than physical armor/miss roll, retaliation and shared XP/one-roll loot/MONSTERDIE/RareDrop dependencies. Server rejects caller damage/cost/target, unavailable spell, replay/cooldown and insufficient resources without charging possessions. Natural browser spell-only Troll kills earned220XP candidate and660XP main, without melee clicks or seeded monsters. No skipped present encounter hook.
4. MATCHING KEYS + TIMED LOCKED DOORS, EXPLICIT ADJACENT REPLACEMENT. Genuine type7 key acquisition/use: exact key ID, primary Att3 directly ahead, native little-endian lock field, consume iff Data0=0, retain otherwise, ten active door slots/map, strictly after10000ms expiry, immutable map definitions/session isolation and persistent absolute deadlines. Real Yeti Prison Key133 collected on1352(5,6), used facing down from1021(5,9), consumed, and player crossed original lock5,10 in candidate and main. Replaces unsupported Stealth176, not a fake timed buff: its Rogue14/timer/flag/appearance/death closure is unported and native monster notice does not honor status9 as AI invisibility.
5. ORIGINAL TIMED SPRITE ANIMATION. Actual original sprites now move2px per26ms, toggle walk frame at16px, settle after32px, and use156ms local hit pose, with direction*3 atlas stride and correct sprite-row/feet offset. Deterministic12-test pure sampler integrated into canvas RAF rendering and snapshot reconciliation. Actual main and candidate walking changed canvas pixels through frame0->1->0; mid-walk original player image saved and visually inspected. This is observable frame/timed motion, not CSS/static labels. Monster walking also integrated; explicit monster attack-pose attribution and lightning effect artwork/audio remain unimplemented.

## Fidelity boundaries, not concealed parity claims

Source contracts: qa/history/spells-keys-animation/source-notes.md and qa/history/spells-keys-animation/animation-notes.md. No original source/database/data inputs modified, native compiler/DLL/ASM/blob execution, dependency installation, general VM, multiplayer, migration or public deployment. Previous reports untouched; README/ROADMAP/combat notes and relevant port skill updated.

Native opcode84 starts its450ms gate before class validation, and SPELL117 wears a weapon before checking mana. Web deliberately keeps rejected actions atomic (no rejected-request cooldown or insufficient-mana wear). Web collision replaces the native client-reported token/target mechanism: one runtime projectile,8px/26ms bounded48 steps, VB ties-even tile conversion, blocking-before-damage, conservative directional-wall semantics. Catch-up runs against current monster positions before existing bounded AI tick, not simultaneous native client interpolation. Paid active projectiles cancel on map/death/restart without refunds/offline hits. No projectile effect rendering is claimed.

Key doors use per-session durable wall-clock deadlines rather than native shared occupied-map monotonic state; offline time expires them. Original ordinary-door approximation remains separate. Sprite animation reconciles observed cardinal snapshots, not a full native input/render loop. Existing atlas jumps are explicitly exploration-only and refill living vitals; actual map pickup/use/casting controls were used, not a claim of natural overland travel or trainer grants.

## Actual verification

Baseline: fresh123 JS tests+2 Python map tests passed. Not a git repository. Main PID451743/cwd/node command verified and left running until candidate passed. Private pre-schema non-overwriting0600 backup created before new saved fields.

Final commands/output:
- npm test:148 tests passed,0 failed.
- node --test tests/:148 tests passed,0 failed.
- npm run test:maps:2 passed, all1520 source map roundtrips.
- Main independent health: ok:true,maps:1520,persistence:local.
- Main private spell policy/engine/keys/exporter/save/data routes each returned404.

Logs: qa/history/spells-keys-animation/final-js.log, qa/history/spells-keys-animation/final-recursive.log, qa/history/spells-keys-animation/final-maps.log. Progress/RED corrections: qa/history/spells-keys-animation/progress.md. Expected forced EISDIR failures appear in successful rollback tests; they are deliberately induced, not production failures.

Tests cover automatic eligibility/mask0, original source hash regeneration and every new pin drift, dead/malformed/class/level/resource/budget/forged requests, true source restorative priority/amount/full-vital consumption, spell cooldown/replay, damage/weapon wear, projectile8px/26ms and ties-even4.5->4 collision, magic defense vs physical armor, walls/edge/death/unknown hooks, XP once, session isolation, original key consumption/retention/primary-vs-secondary blocking, ten-slot capacity/strict expiry, old optional absent fields, malformed new state/invalid actual lock target startup no-overwrite, restart persistence, forced restorative/offensive/unlock write rollback and RNG draw replay. Prior full suite retains food capacity, bank/ground Long bounds, XP/death/loot and private-route regression coverage. Synthetic save/monster/rare fixtures are test-only and not counted as natural browser rewards.

## Browser and live rollout evidence

Candidate8092 used only .saves/batch03-candidate.json. Controls selected Mage and displayed native117/255 eligibility; genuine key pickup/unlock/crossing and Sushi acquisition/healing succeeded. Natural facing casts reduced mana3 and killed a Troll for220XP. Actual process replacement followed by ordinary same-origin reload resumed Mage220XP/map5 with eligible skills and saved cooldown. Failed museum668/disconnected693 acquisition attempts are explicitly not successes; actual alternatives1352/1021 and692 were used.

Main rollout followed fresh private backup and existing-save validation without mutation. Only verified owned PID451743 was stopped. A NEW separate main QA session (no preexisting-session gameplay mutation) exercised the same key pickup/unlock/crossing, Sushi pickup, native skill controls, spell-only natural Troll combat and HP28->34 restorative cast. Three spell kills yielded660XP. Subsequent natural damage reached existing protected death/resurrection677 with660XP retained, demonstrating integration with prior lifecycle. Then a genuine Wine7 pickup was kept and quiet map5 checkpointed.

Main canvas pixel samples during actual down movement5,5->5,6 showed source Y160..192, frame0->1 at176->0 at192, changing rendered pixel hashes and stable final hash564859802. Saved/inspected qa/history/spells-keys-animation/walk-frame.png. Original map/player/monster artwork and real spell/inventory controls visually inspected. Main browser error/unhandled-rejection observers returned[]. Numeric HP/mana/cost evidence is recorded separately from regeneration interference.

A SECOND actual main process replacement and ordinary same-origin reload automatically resumed map5(5,6),Mage level1/660XP,one actual Wine7,eligible117/255,identical saved cast deadline and expired key door closed. No private token recovery was used to claim automatic resume. Exact token-free readback: qa/history/spells-keys-animation/main-restart.json. Original main QA saved gameplay equals private checkpoint ignoring touched/lastMove. All12 preexisting sessions preserve identical gameplay versus rollout backup; zero stats/combat/regenAt/projectile fields persisted. Save0600/directory0700.

Evidence artifacts:
- qa/history/spells-keys-animation/main-browser.json (token-free actions, pixel samples, checkpoint)
- qa/history/spells-keys-animation/main-restart.json
- qa/history/spells-keys-animation/candidate-troll.png, qa/history/spells-keys-animation/candidate-resume.png
- qa/history/spells-keys-animation/walk-frame.png, qa/history/spells-keys-animation/main-checkpoint.png, qa/history/spells-keys-animation/main-skills.png

## Final service and private backups

URL http://127.0.0.1:8091/
Main PID466291, tracked proc_6cb44b7e9c2d, node server.mjs, cwd /home/james/odyssey-web, .saves/sessions.json, loopback only, persist_on_release true. Candidate stopped;8092 has no listener.8080 untouched. Not a system service/public deployment.

Private non-overwriting0600 backups (not public routes):
- .saves/pre-batch03-20261124-081151.json
- .saves/pre-batch03-rollout-20261124-082811.json
- .saves/batch03-main-verified-checkpoint.json

Remaining restrictions: all other spell scripts/timed character buffs, rings/modifier0–7, death beyond prior bounded contexts, general native script VM, shared-map multiplayer, original accounts/migration and public deployment. No fabricated learned spells, natural affixes, rare browser reward, offensive lightning visual/audio or complete native parity claimed.
