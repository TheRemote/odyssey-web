# Held-key movement polling correction

## Root cause and change

The previous anti-skip fix correctly blocked mid-tile requests, but input was still dispatched only by keydown/OS-repeat events. No held-key state was polled. A single keydown held for 1.4 seconds therefore moved one tile and stopped.

`public/movement-input.mjs` now records physical key state through keydown/keyup and is polled by every requestAnimationFrame. OS repeat events do not schedule moves. Each frame retries the currently held direction through the existing readiness/in-flight/cooldown/full-tile gates; there is no request backlog or speculative gameplay advance. Original CheckKeys priority is up, down, left, right. Arrow/WASD aliases release independently. Blur, hidden tab, shortcuts and editing focus clear held state.

Only the held-input module, app wiring and its public allowlist entry changed runtime behavior. Existing BG2 alternation, circle removal and native bindings were retained. This remains server-confirmed movement, not latency-hiding prediction; HTTP round trips may still contribute a small tile-boundary delay.

## Verification

- Real-browser RED: one ArrowDown keydown, no repeats, held 1.4 seconds advanced one tile.
- Real-browser GREEN: same single-key/no-repeat hold advanced four tiles. Recorded move request intervals were about 446, 433 and 433 ms, rather than waiting for an OS-repeat event. Sampled visual movement remained bounded by the original pixel speed; release produced no queued extra steps.
- Actual browser blur and text-entry focus stopped after the current tile. A repeat event did not reactivate cleared input.
- Rapid release/repress and D-pad re-taps remained gated. Holding into a blocked tile stayed put. A single held right key crossed the actual map1→2 edge.
- Replaced candidate process 387329 with 387877 while keeping the browser open. Normal reload retained the same session token and identical state/inventory/bank/character/appearance. The owned browser character was an unclassed explorer; no earned-inventory claim is made for its empty bag.
- Baseline 437/437 JavaScript tests; final 442/442. Both Python map tests passed. Added deterministic held-input coverage plus alias, source priority, busy-release and focus lifecycle characterization.
- An initial browser sample began during an adjacent atlas-jump animation and failed the monotonic-direction check. The fixture was corrected to wait for the starting tile to settle before pressing the key; no gameplay clock or render timing was altered.
- All 19 preexisting copied sessions retained their durable progress; only documented runtime-reset fields were excluded from comparison.

## Main rollout

Main process 372703 was verified and stopped before an exclusive mode0600 private save backup. Process 387989 (tracked handle `proc_0807ad16e032`) now serves main8091 with the original `.saves/sessions.json`; no candidate save was copied. Save bytes matched across the controlled stopped/startup window. Health200, all18 public asset hashes match the tested candidate, private routes404, and no gameplay QA used main. The isolated candidate was stopped after verification.

Reload the game tab to load held-key polling. JSON and logs alongside this report contain the actual browser traces, preservation checks and deployed asset hashes.
