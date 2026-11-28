# Batch04 integration progress

Original source/database and private data inputs strictly read-only. Main PID466291 verified node server.mjs, cwd project; left running. Not a git repository. Candidate reserved8092 / .saves/batch04-candidate.json.8080 untouched.

Discovery: current README/ROADMAP/combat notes and batch02/03 source/report read; all five relevant port references and requested TDD/debugging skills loaded. execute_code blocked by unattended approvals; using normal tools instead, no configuration changes.

Recovery acceptance (supersedes the interrupted checklist):
- [x] Player item drop/recovery — fresh main-browser verification.
- [x] Vanish175 — fresh resource, pursuit and cooldown verification.
- [x] RepairAll — real worn gear, earned coins and NPC controls verified.
- [x] Full167 JS/2 map tests; actual main restart/resume and old-session preservation.
- [x] Follow-up: Fenrir ring attack bonus/wear/restart and original projectile pixel/frame/cleanup checks freshly passed; see batch04-two-items-report.md. All five interrupted items now verified across the two recovery requests.
- Historical discovery notes below describe the interrupted run's intermediate steps, not current unfinished requests.

Current step: recovered after provider failure. Three-item recovery accepted: drop/recovery, Vanish, RepairAll freshly browser-verified on main, followed by exact automatic resume after actual process restart.167 JS +2 map tests pass. All14 pre-batch04 sessions' gameplay preserved. Ring/effect implementations and earlier evidence retained without repeating progression. See batch04-report.md for current service/evidence and scope; future batches default to three.

Actual RED/GREEN:
- Baseline npm test / npm run test:maps passed (logs batch04-baseline-*).
- node --test tests/inventory/drop-recovery.test.mjs: RED missing playerDrop; GREEN2/2.
- node --test tests/combat/ring-equipment.test.mjs: RED ring support false; GREEN2/2.
- node --test tests/spells/vanish.test.mjs: RED unsupported175/GETOBJ407; GREEN2/2. Re-audit found GETOBJ407 missing Stop: dedicated over-cap fallthrough test RED, then exact warning+continue implementation (not a fabricated cap).
- node --test tests/items/npc-repairs.test.mjs: RED missing module; GREEN2/2.
- node --test tests/rendering/projectile-effects.test.mjs: RED missing module; GREEN2/2.
- node --test tests/spells/projectile-events.test.mjs: RED missing describe; GREEN1/1.
- Full integrated m4 npm test:159 passed, map tests2 passed. Added API tests subsequently161 total; first failure was an off-bank snapshot assertion (bank intentionally null), corrected to inspect durable saved bank, not alter gameplay.
- API forced EISDIR rollback logs are intentional test fixtures; no production write failed.

Source-led substitution: timed status remains unsupported for documented native closure/eligibility reasons; substantive original RepairAll lifecycle replaces it. Defensive ring Inv(5) corruption remains denied. Mage genuinely earned15 and acquired120, but actual equip correctly denied: USEOBJ120 writes unsupported prefix255 and undefined suffix255. This is recorded as a BLOCKER, never as ring success. Combat is now allowlisted to actual Fenrir56 only, and its complete USEOBJ56 fixed20-slot suffix-clear/Continue source is pinned and tested (RED/GREEN tests/scripting/fenrir-ring-hook.test.mjs2/2). Legacy equipped120 also denies (dedicated RED/GREEN test). Rogue is independently earning15 with a genuinely picked-up Halberd24; no class relabel/grants or skipping Freya hooks. Ring browser success remains pending.

Candidate8092 separate save. Original Halberd24 acquired map814(7,4), Leather36 map206(7,2). Real paid Static Tear mana62->59 rendered original LightningBall row7/frame0 in flight and frame0..7 after authoritative impact; source crops recorded, canvas screenshot inspected (qa/history/equipment-repairs-effects/candidate-effect.png). Native cast pose5/130ms attributed to explicit launch UUID, not generic HP changes. Faster52ms projectile polling added for final bundle; restart required before final browser evidence.

Browser environment unexpectedly reset all tabs once and lost localStorage after natural progression reached Mage6. Earned save recovered privately, explicitly NOT auto-resume evidence. Later actual restart/reload test remains required. Browser helper execute_code and delegate_task are unavailable due run policies (no configuration changes); all integration is performed inline.
