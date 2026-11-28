# Map 2 movement regression and main hotfix

## Cause and reproduction

After the source-engine rollout, main logged `JOINMAP2:6:4: ANSI context` from `CreateMapStaticText` during movement and ticks. The static-text validator used a double-escaped JavaScript regex character class, matching ordinary ASCII characters instead of the intended extended-byte range. The original JOINMAP2 message is entirely ASCII. Every reconnect recreated the same failing join; transaction rollback preserved position but prevented movement.

`tests/server/source-map-movement.test.mjs` first reproduced the exact HTTP 500 on map 2 at (2,11). It now verifies successful moves plus inventory/character preservation after loading and after recreating the server. Movement does not currently publish the join hook's float-text outputs; this regression asserts successful authoritative movement, not static-text presentation completion.

## Fix and evidence

- Single production change in `game/script-native-expansion.mjs`: correct the regex escaping in CreateMapStaticText. No script rewrite, hook suppression, signature change, or save reset.
- Original handler checked read-only: `Server/modScript.bas:1176-1180` sends static text to map recipients.
- RED: regression returned HTTP 500 and the same JOINMAP2 stack as main.
- GREEN: regression passes; full JavaScript suite 532 passed, 0 failed (`movement-hotfix-js.log`); map suite 2 passed.
- Candidate 8092 used a private complete save copy. The affected copied session received a fresh candidate-only identifier; no main browser token or gameplay request was used.
- Actual browser controls moved the copied character from map 2 (2,11) to (2,10), ordinary reload resumed (2,10), and movement back to (2,11) succeeded. Inventory unchanged, earned 180 XP retained, no observed browser errors.

## Main rollout

- Stopped only verified main PID 480816 after checking cwd, actual source-engine argv, PORT and SAVE_FILE.
- Backed up the latest stopped main save, non-overwriting mode 0600: `.saves/backups/pre-movement-hotfix-20261127T005408047017Z.json`.
- Restarted using the exact previous source-engine argv/executable/environment and original main SAVE_FILE; new PID 486789, tracked persistent process `proc_dc1cea491827`.
- Read-back: http://127.0.0.1:8091/api/health returned HTTP 200, 1520 maps, local persistence. Actual process argv/cwd and tested native file hash verified. All 19 preexisting session IDs retained.
- Main save was not replaced or restored. Candidate stopped after QA. Main user's movement after rollout is not agent-exercised; candidate reproduction establishes the corrected path without touching live gameplay.

This fixes the observed deployment regression; it does not establish whole-monster or whole-corpus acceptance.
