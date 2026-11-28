# Movement and original map-frame rendering

## Implemented and deployed

- Rapid release/repress cannot start another movement request while the player has unfinished pixel travel. Both keyboard and D-pad use the gate. The HTTP anti-spam deadline remains separate.
- BG1/BG2 are alternate prepared background frames, not layers painted together. FG1/FG2 use the same phase. A missing second frame falls back to the first. Ground/Ground2 stay common to both phases.
- The shared continuous clock advances every ten nominal26ms source ticks (260ms per phase). Map loads do not restart the clock. Browser refresh scheduling may skip nominal draw ticks.
- The yellow player circle was removed entirely.
- No native implementation or game/save logic was changed. The backend change only allowlists the new frozen public map-animation module.

## Read-only original evidence

`DirectXClient/modOdyssey.bas:1258` gates input on pixel coordinates reaching their tile coordinates. The original26ms draw/pixel-step schedule gives normal2px movement a416ms tile duration. The web's old115ms request gate allowed a second request much earlier; accepting that snapshot recreated motion from the previous authoritative tile instead of the still-traveling visual location.

`modOdyssey.bas:1386-1391,1784-1787,2240-2244` selects the shared background/foreground phase and toggles it every ten source draws. `DirectXClient/modMap.bas:231-289` prepares the alternate buffers with first-frame fallback when the second tile is zero.

## Verified results

- Baseline432/432 JS tests. New regression helpers were first run RED (missing movement export / missing map-animation module), then GREEN. Final437/437 JS tests,2/2 Python map round-trip tests.
- Same real-browser rapid-tap scenario: baseline maximum sampled displacement22px; fixed first-step maximum2px between samples. A tap after completion advances the next tile.
- Held-key repeats, blocked movement, rapid D-pad taps, and an actual map-edge exit1→2 passed on the isolated candidate.
- Original map1 tile(6,5) visibly alternates atlas IDs234/233. Actual world-canvas draw instrumentation captured both original crops and distinct canvas rasters; no ellipse calls occurred during10,064 world image draws. Rendering screenshot inspected.
- Replaced candidate PID370454 with372290 while keeping the browser open. Ordinary same-origin reload resumed the same token and exact position/inventory/bank/character/appearance; no token reseeding occurred after restart. QA character was an unclassed explorer; no earned-item claims are made for its empty inventory.
- All19 preexisting copied sessions retained their saved progress, including unrelated inventory/bank/character fields. Only documented runtime-reset fields were excluded from the comparison.
- Main365739→372703 on8091, using the original `.saves/sessions.json`. An exclusive mode0600 private backup was made only after the old writer exited. Save bytes were identical across the controlled stopped/startup window. No candidate save was copied to main.
- Main health200; all17 public bundle files match the tested candidate; private/source/save/QA routes404. No gameplay QA used main. Candidate stopped after verification.

## Native audit correction

See [effective native support audit](../../scripting/native-support-audit.json). All190 names are registered;145 are referenced by stored scripts. This does not mean implemented:

- 26 confirmed unavailable/nonfunctional: 2 explicit unsupported, 12 validated no-ops/fabricated reads, 7 disconnected effect/light bindings, 5 broken valid-context calls.
- 37 additional partial/provisional bindings require conformance/integration work.
- 63 flagged total. Among the 145 corpus-used names, 35 are flagged: 17 confirmed unavailable/nonfunctional and 18 partial/provisional.
- The other127 existing bounded implementations are not a certification of full corpus semantics. The64 exercise scenarios still cover only39 distinct unchanged sources;2787 are not behavior-verified.

Effective first-registration priority was inspected, rather than counting dead duplicate registrations. Five failing bindings were exercised in explicitly synthetic isolated audit scripts; six visual bindings queued records that the actual floating-text consumer discarded. These probes do not count as unchanged-corpus executions. Native runtime code was not modified.

Logs and sanitized browser/preservation/rollout JSON are in this directory. Detailed effective function bodies and original save backups remain private. Historical registration-only summaries are not native-completeness evidence.
