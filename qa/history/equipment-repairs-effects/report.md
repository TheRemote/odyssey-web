# Batch04 salvage and bounded three-item recovery

The unattended five-feature batch stopped on provider connection/credit failure after substantial implementation and main rollout. This recovery did NOT rebuild it or launch another unbounded worker. All existing feature code, fixtures, source notes, screenshots and saves were retained. User now requests three-item batches.

## Three items freshly verified end-to-end

1. Player inventory drop/recovery: new isolated main QA Rogue acquired the real map206 Rusty Dagger1, dropped it and picked it back up with exactly the same item representation and durability100. Source map spawn remains collected by existing replay tests.
2. Rogue Vanish175: original Blinding Powder407 acquired from map1973; normal Troll pursuit acquired on map30. Cast through visible skill button changed mana36->33, powder5->4 and targeted monsters1->0. This clears pursuit; it is NOT stealth immunity. Actual source-bound cooldown stays persisted.
3. Original RepairAll: Quarterstaff9 picked up in map206 and sold through actual Garad offer6 for800 coins. Hatchet27 acquired/equipped and genuinely worn by successful combat50->48. Garad repair UI quoted1 gold, repaired to50 and left799 coins. No granted items, invented currency, level grinding or fake damage fixtures used in browser acceptance.

Evidence: qa/history/equipment-repairs-effects/recovery-results.json, qa/history/equipment-repairs-effects/recovery-browser.js. Screenshot inspected original game artwork and player UI.

## Independent execution

- Full `node --test tests/`:167 passed,0 failed; output /home/james/.hermes/cache/scratch/odyssey-recovery-tests.log.
- `npm run test:maps`:2 passed; all1520 maps round-trip.
- Actual server process stopped and replaced, same-origin ordinary browser Page.reload auto-resumed. State, inventory, class/XP and ability cooldown exactly matched the checkpoint. qa/history/equipment-repairs-effects/recovery-restart.json has matches:true. No private session token in report/evidence output.
- Private save backup pre-recovery-restart-865d9749a9e54bc7b51d49e4496481d7.json created0600 without overwrite.
- All14 sessions in the pre-batch04 rollout backup remain byte-equivalent gameplay after excluding touched/lastMove bookkeeping. Runtime-key recursive save scan found no stats/combat/projectile/effect/regenAt leakage.
- Health read back after restart:ok,1520 maps,local persistence. Main127.0.0.1:8091 PID32617 / proc_fb42301360ea, cwd project, private .saves/sessions.json, persistent tracked process. No candidate was started in recovery. Other services untouched.

## Additional earlier work preserved, not counted as extra recovery tasks

Reviewed Fenrir56 ring-only combat support and exact USEOBJ56 suffix normalization remain, with passing integration tests and earlier candidate ring browser/restart evidence. Defensive/magic/unreviewed rings including Freya120 stay denied. Static Tear LightningBall effects/cast attribution and original effect asset remain integrated and covered by tests and earlier main screenshot/effect evidence.

Follow-up requested the two remaining items explicitly: both now freshly browser-verified without re-grinding. Fenrir attack bonus, genuine combat charge wear and automatic process-restart resume passed; original paid projectile frame rendering/pixel evidence and cleanup passed. See qa/history/equipment-repairs-effects/two-items-report.md. Together with the preceding three-item recovery, this closes all five interrupted items without rebuilding them.

## Next work and cost control

Recovery completes the three-item scope; future 'next batch' defaults to THREE. Continue from this verified build, not from batch03. No pending provider worker or need to rerun the old five-item brief. Prefer focused tests and bounded real-content verification; reuse already-earned QA sessions when valid instead of repeating hours of progression. Preserve historical evidence but distinguish it from fresh verification. Full remaining native script/status/ring/death/multiplayer restrictions still apply; see batch04-source-notes.md and README.
