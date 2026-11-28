# Shift running restoration

## Cause and implementation

The movement path did not carry Shift state to the request, the API did not expose an accepted movement step, and snapshot animation always used the default2px walking step. A pure runner sampler existed, but was not connected end to end.

- Track Shift separately from direction keys in `public/movement-input.mjs`, including pressing/releasing it while a direction remains held and clearing it on blur.
- Send a boolean `running` intent. The server chooses the accepted step from current energy, never a client-supplied speed. Snapshots return the accepted `moveStep` for the renderer.
- Use4px/source tick when running and2px when walking: nominal208ms versus416ms per32px tile. Existing full-tile/no-backlog gates remain active.
- Charge one energy at a successful running tile entry, before tile warp/damage effects. Blocked moves, invalid warps and map-edge exits do not charge. No energy means walking; missing explorer energy does not fabricate resources.
- Preserve the speed chosen at tile start. The last energy point still buys a complete running tile even though the response contains energy0. Shift transitions affect the next tile, not unfinished pixel travel.

Read-only originals: `DirectXClient/modOdyssey.bas:1258-1268` chooses the step from Shift and positive energy; `:538-545` charges a running tile client-side; `Server/modMovement.bas:20-29` validates tile displacement and charges the authoritative energy. The web charges once server-side, not twice across client/server.

## RED/GREEN evidence

- RED input test: callback running intent was undefined instead of true.
- RED world test: energy stayed3 instead of2 after a valid running tile.
- RED API test: accepted movement step was absent instead of4.
- Real-browser RED: fresh Mage selected through the normal UI, Shift+Down sent no running flag; energy remained41 and animation walked.
- All12 focused input/world/API running tests pass. Full JS suite454/454, Python map tests2/2.
- HTTP tests cover boolean validation, blocked movement, walking, spending all original class energy until automatic walking fallback, ignored forged step16, durable failure rollback of energy/position/deadline, retry and actual save reload.
- World tests cover the final energy point, missing explorer energy, blocked entries, valid/invalid warps, cost-free map exits and rejected lethal-transition resource rollback.

## Actual browser verification

One direction keydown with Shift held, then releasing Shift without releasing the direction, produced accepted steps `[4,4,2,2]`. Recorded request intervals were about256,234,450ms; the two running tiles spent exactly two energy,41→39. Sampled visual travel stayed within original running pixel speed without a skip.

Pressing Shift during an unfinished walk preserved that walk and made subsequent tiles run without additional direction keydowns. Blocked Shift movement cost nothing. Rapid150ms running re-taps advanced exactly one tile and spent one energy.

Candidate process408853 was actually replaced by410877 with the browser kept open. Ordinary same-origin reload resumed the same token and identical state/inventory/bank/class/appearance, including paid energy40. Console/unhandled errors were empty. All19 preexisting copied sessions retained durable progress; only documented runtime-reset fields were excluded from comparison.

## Main rollout

Verified/stopped main387989, made an exclusive mode0600 private backup after the writer exited, then started main411665 (`proc_4af1cfd851fa`) on8091 using the original `.saves/sessions.json`. No candidate data was copied to main. Controlled stopped/startup save bytes were identical. Health200, all18 public asset hashes matched the tested candidate, private routes404. Gameplay QA remained candidate-only; candidate was stopped after verification.

Refresh the game tab to load restored Shift handling. Running requires positive original energy; classless preview explorers without an energy field remain walking rather than receiving invented stamina. This preserves the existing server-confirmed movement model, not network-latency prediction.
