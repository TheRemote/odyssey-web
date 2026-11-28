# Darkcone Forest / Graystone Peaks encounters

## Delivered and deployed

- Map56 Darkcone Forest: original Forest Spider5 spawns, up to six live natural instances.
- Map62 Graystone Peaks: original Forest Spider5 spawns, up to two live natural instances.
- Map61 Graystone Peaks: mixed Forest Spider5 / Mercenary54 natural pairs, up to four live instances.
- Species-specific HP, sight, strength, armor, magic defense, XP and original sprite rows; shared existing source pursuit, attacks, mitigation/wear and protected death.
- One original loot-slot roll per kill. Spiders:6 coins /5 coins /empty. Mercenaries:Short sword60 /6 coins /empty. Sword durability normalizes to510; original missing affix row1 still produces0/0, not fabricated random modifiers.
- Existing Static Tear works against the mixed roster with each species' magic defense. Existing Rogue Vanish extends to these reviewed maps after checking unchanged CHECKMAP and absent JOINMAP/PARTMAP dependencies. No new spell or native-completeness claim.

The engine no longer assumes one monster type per map. It validates all admitted species, reads natural instance pairs from the actual first five map definitions, preserves shared500ms chance timers, flag16 doubled slots and flag8 reset spawning. Foreign species in a runtime are rejected by melee and projectile consumers. Unreviewed hooks on either species deny the whole new encounter, not just that individual monster.

## Read-only original contracts

- `Server/modMonsters.bas:4-43`: occupied-instance AI, first-five natural definition pairs, strict timers and inverse-chance rate.
- `Server/modServer.bas:969-990,1476-1490`: paired slots, doubled/reset flags and spawn placement.
- `Server/modProcess.bas:1737-1803`: source attack checks, strict hit roll, damage, XP and exactly one of three loot slots.
- `Server/modServer.bas:992-1021`: loot value/durability normalization.
- Original map/catalog bytes and sanitized definitions were not edited. Actual reviewed rows and hook checks are in `source-contracts.json`.

The unchanged CHECKMAP source was executed against20/30/119 and56/61/62 in isolated fixtures: all returned0 and called only GetPlayerMap. The new maps have no JOINMAP/PARTMAP hooks. Existing SPELL175 and helper pins remain unchanged; the live spell implementation remains the established bounded translation, not a claim of generic original execution for all spells.

## TDD and integration gates

Failing-first checks demonstrated the missing mixed roster, discarded sword loot, stale encounter description, Vanish's old map boundary and an unrostered magic target being accepted. They were made green in separate steps. Additional source/consumer characterization covers reset counts, odd-pair replenishment, each species' loot/XP, pursuit/strength and Static Tear.

The first Vanish fixture lacked initialized mana/energy. It was corrected to use `Characters.apply(...,{initialize:true})`; the production spell validation was not weakened. The valid fixture then failed specifically at the old map boundary before the map extension was reapplied.

- Final468/468 JavaScript tests,2/2 Python map tests.
-14 focused engine/API tests. HTTP tests force durable kill and pickup failures, check runtime/XP/item rollback and RNG replay, retry without changing the selected loot roll, deny forged/foreign requests and restart with earned XP/coins retained. Combat runtime remains unsaved.
- The server factory now accepts a trusted `random` callback for deterministic integration tests; the CLI/candidate retain default Math.random. There is no HTTP RNG, monster-spawn or item-grant control.
- Unchanged-source exercise still64 scenarios /39 distinct sources;2787 corpus sources remain unverified. This feature does not change those completeness limits.

## Actual candidate browser evidence

Candidate used exclusive8092 and `.saves/forest-peaks-candidate.json`, a complete initial main-save copy. No gameplay QA used main.

A fresh Knight selected its class normally, acquired Rusty Dagger1, Buckler11 and Leather36 from real map206 ground tiles and equipped them through the UI. Equipment was not seeded. It killed two naturally spawned map62 Spiders, crossed the actual left edge62→61, observed both live species together, killed a naturally spawned Mercenary and collected its real6-coin drop. Final earned XP770 and6 coins were observed. Both Spider kills legitimately selected the empty loot slot; no replacement/reroll was introduced. Actual Mercenary sword acquisition was tested deterministically through the engine, not claimed as this browser's random outcome.

Actual world-canvas sprite draws were recorded at Spider sourceY1344 and Mercenary sourceY1152, matching original rows43/37. Original artwork and mixed-monster screenshots were inspected. Map56 produced all six original reset Spiders in the browser.

A separate fresh Rogue acquired the real5-value Blinding Powder407 stack at1973(5,5), entered map61, attracted a live monster and cast Vanish through its normal skill control. Mana decreased3, powder became4 and pursuit cleared without changing map. This remains pursuit clearing, not invisibility or AI immunity.

A stale candidate tab initially overwrote the new Rogue's localStorage token with the already-owned Knight token while polling. This was a QA-harness error, not a spell/pickup failure. Candidate app tabs were retired only at8092, the newly created Rogue was recovered from private candidate provenance, and the full powder/cast test was rerun successfully. Original19 sessions were unchanged. Main browser tabs/tokens were not used or altered.

Real process replacements427796→428802→430568 and ordinary same-origin reloads preserved the owned checkpoints. Knight XP/coins/worn equipment and Rogue powder/cooldown survived. Characters were parked on map4 using the explicitly labeled atlas preview; its known vitals initialization is not claimed as an original heal/escape ability. All19 preexisting copied sessions retained durable progress; only documented runtime-reset fields were excluded. No browser errors occurred during successful acceptance runs.

## Rollout

Verified/stopped main411665, took an exclusive mode0600 backup after its writer exited, then started main430668 (`proc_8658210d3c19`) on8091 with the original `.saves/sessions.json`. No candidate data was copied to main. Controlled stopped/startup bytes matched. Health200, all18 served public assets and the tested backend source hashes verified, private/source/save/QA paths404. Candidate was stopped after main verification.

## Remaining boundaries

Only these three additional maps are enabled. Other unreviewed maps, monster flags/hooks, multiplayer/shared spawns and full death/status contexts remain gated. Existing adaptations remain: per-session runtime monsters, bounded catch-up, safer no-overlap spawning, raw-distance sight, wall-clock loot expiry and no full occupied-map vacancy lifecycle. These are not silently presented as complete native world simulation.
