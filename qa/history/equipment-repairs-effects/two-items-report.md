# Remaining batch04 items — fresh completion verification

Scope: complete the two items left outside the preceding three-item recovery: reviewed Fenrir ring combat and original offensive projectile presentation. Existing implementation retained; no new subsystem or level grind. No gameplay-source changes were needed.

## 1. Fenrir56 ring

Resumed the genuinely earned level15 Rogue from the original batch04 candidate save, copied byte-for-byte into a distinct private0600 review save (.saves/batch04-two-item-review.json). No class/level/XP/items/vitals fields were edited. This was deliberate QA session recovery, not claimed as automatic resume.

Actual browser buttons unequipped Fenrir: physical attack31->28. Reequip returned31. Original map30 Troll encountered naturally; accepted melee killed it and wore the ring2549->2548, preserving suffix0 and the expected3 attack bonus. Original equipment art/UI inspected. Candidate process was actually stopped/replaced; ordinary same-origin Page.reload automatically resumed exact state, character/XP, equipped items, worn Halberd and Fenrir2548. Checkpoint comparison matches:true.

Evidence: batch04-ring-fresh-review.json, batch04-ring-fresh-restart.json. Earlier natural ring acquisition/progression is preserved in batch04-candidate-ring* evidence; this review did not recreate it or pretend it was freshly acquired.

Safety limits unchanged: reviewed Rogue15 Fenrir56 only. Offensive wear/destruction before damage recalculation tested; incoming attacks do not wear offensive ring. Defensive source Inv(5) corruption, magic rings, unreviewed rings and unsupported Freya120 modifiers remain denied. Exact USEOBJ56 source/hash/capability/budget guards remain enforced.

## 2. Static Tear original lightning visuals

Resumed the saved legitimately earned Mage in the isolated review save. Real spell button on map30 accepted Static Tear, mana72->69. Instrumented actual world-canvas draws from the original effects_rsc.png row7 (source y192), traveling frame0 then authoritative impact animation.47 draws recorded, seven distinct actual frame/raster hashes observed:0,1,2,3,4,6,7. Frame5 was skipped by browser scheduling; the live probe initially over-required every frame and was corrected to distinguish refresh sampling from deterministic source timing. Unit tests independently verify all eight frames0..7 at26ms intervals,208ms cleanup, directional8px steps, explicit effect identity and five-draw casting pose. No invented frames or timing changes were made to satisfy the probe.

Effect was null after cleanup. Original lightning frame3 actual canvas recording saved and visually inspected on a clearly labelled browser review image (not synthetic artwork). Evidence: batch04-effect-fresh-review.json with distinct image hashes, batch04-effect-fresh-frame3.png. No audio or universal spell visuals claimed.

## Verification and live build

- Relevant ring/hook/effect/event tests:8 passed.
- Full node --test tests/:167 passed,0 failed (scratch odyssey-two-item-tests.log).
- npm run test:maps:2 passed, including1520 original map round-trips.
- Actual main/candidate app.mjs, projectile-effects.mjs and original effects_rsc.png bytes compared over HTTP and identical. Main was already running this implementation; no redundant rollout/restart or main-save schema change required.
- Main health read back on127.0.0.1:8091:ok,1520 maps,local persistence. Owned persistent main PID32617/proc_fb42301360ea left untouched during this review.
- Temporary review candidate stopped after verification. Main player saves were not edited or replaced. Original source/database remained read-only input. Private review save retained for reproducibility, not publicly served.

These two items are now freshly verified in addition to the preceding drop/Vanish/RepairAll recovery. Future ordinary batches remain three items. Ring and effect implementations are bounded slices, not full ring/spell/script parity.
