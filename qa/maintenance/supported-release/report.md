# Supported single-player release

## Decision

The foundation is stable enough to resume feature-driven development without
finishing every native. Full scripting parity remains an explicit long-term
requirement, not the gate for every next feature. No corpus-wide completion claim.

## Stabilization

Fresh baseline was 422 tests: 414 passed and eight failed. The causes were:

- A missing shared `guildSprite` accessor broke sprite/guild/class reset paths.
- HasObj accepted malformed stacks/equipped powder and summed fabricated physical
  quantities; TakeObj partially consumed physical stacks that the port/save model
  cannot represent. Restored source slot/value semantics and validation.
- A global native argument-count relaxation and BootPlayer type bypass violated
  the original compiler. Exact declared count/types are restored. BootPlayer now
  explicitly rejects unavailable disconnect lifecycle instead of reporting a no-op.
- An old getobj443 test still expected GetObjX to be unsupported. It now verifies
  the genuine matching and nonmatching branches and an injected later failure.
- Later synthetic fixtures wrongly stacked Sushi and allowed three-argument
  StrCat. Corrected these fixtures to original semantics, not the stored sources.

New regression coverage checks signatures and the reviewed live hook/helper
native dependency closure. Experimental registrations do not authorize new
hooks. [Source notes](source-notes.md) · [baseline RED](baseline-red.log)

## Verification

- Stabilized foundation: **426/426** JS tests, **2/2** maps.
- Final build including original character appearance: **432/432** JS,
  **2/2** maps, no skipped/failing tests.
- Audit: **2,826** lexed/parsed, **0** diagnostics. “145 implemented” in the audit
  means registered corpus-used names, not verified native semantics.
- Exercise: **64** scenarios, **39** distinct unchanged sources; **2,787** sources
  remain without behavioral verification. No synthetic tests added to these counts.

[Foundation JS log](javascript-green.log), [maps](maps-green.log),
[audit](audit-green.log), [exercise](exercise-green.log).
Final feature logs are in the [appearance report](../../characters/appearance/report.md).

## Candidate evidence

Exclusive 8092 candidate used a complete unchanged copy of the main's committed
save. A fresh candidate-only browser session—not a main bearer token—performed:

- Original Mage selection, map movement and a genuinely blocked tile.
- Real Sushi pickup at map692 (4,9); unchanged SPELL255 consumed it at full HP.
- Cooldown rejection and the original no-food denial without phantom grants.
- Real Rusty Dagger pickup at map206 (5,4), then original tutorial equip at678.
- Actual server replacement **362321 → 362866** and normal reload; token, position,
  stats and equipped item matched. Collected Sushi/dagger spawns stayed collected.
- All **19** preexisting copied durable sessions were unchanged, ignoring only
  runtime-only fields. Candidate-only work remained separate from main.

[Browser actions](browser-before.json), [restart](browser-restart.json),
[preservation](candidate-preservation.json).

## Rollout and save safety

Main process279794 was verified by PID, cwd, port and SAVE_FILE, then stopped.
Its newest committed save was copied to a non-overwriting private0600 backup,
without replacing or restoring the live save. Tested build launched as363160;
health200, tested public-bundle match and private-route404 checks passed. Save
bytes were unchanged across this stopped/startup window.

A subsequent fully verified appearance rollout replaced363160 with **365739**.
The latest live save was again privately backed up after stopping the writer;
health200, tested bundle match and unchanged startup save were verified. Main
continues on **http://127.0.0.1:8091/**. No main gameplay QA was performed;
main-side verification was read-only health/build/privacy, with gameplay proved
on the isolated candidate. Candidate data was never copied back to main.

[Initial rollout](rollout.json) · [Final appearance rollout](../../characters/appearance/rollout.json)

## Remaining boundaries

Unreviewed hooks, experimental stubs, broad lifecycle/global-timer integration,
multiplayer and full accounts remain unfinished. They do not silently become
supported because the suite is green. Implement required dependencies with each
feature and retain explicit errors/restrictions elsewhere.

The next feature was not another native batch: original character appearance
was implemented, candidate/browser/restart tested and deployed. Lighting's
source quirks and timer prerequisites were documented and deferred.
