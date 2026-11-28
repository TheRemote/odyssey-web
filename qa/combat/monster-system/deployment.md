# Main source-engine deployment

Verified at 2026-11-27T00:48:30Z (2026-11-26 local MST). User explicitly requested deployment.

## Initial rollout (process superseded)

The movement hotfix subsequently replaced this process; see [current hotfix evidence](movement-hotfix.md). The checks below describe the initial rollout, not the later regression fix.

- Main: http://127.0.0.1:8091/; PID 480816; tracked process `proc_ea6b2a3807ff`, persistent across session release.
- Actual cwd `/home/james/odyssey-web`; original Node executable and original main environment retained. Explicit launch uses `createServer({saveFile:process.env.SAVE_FILE,monsterEngine:'source'})`, listening on the original HOST/PORT.
- Main save remains `/home/james/odyssey-web/.saves/sessions.json`. No candidate save was copied into main and no main gameplay request or main browser session was used for QA.
- The source engine imports the hash-pinned correction manifest at startup. The authorized removal of surplus fifth SpawnMonster literals is enabled; original corpus and strict four-argument native ABI remain unchanged. Correction coverage is 72 scripts / 162 call sites, not proof that every corrected script branch has been behavior-verified.
- `npm start` / direct `node server.mjs` still select the reviewed default. A replacement intended to retain this deployment must explicitly select `monsterEngine:'source'`; merely restarting the old command would revert engine selection.

## Verification

- Fresh `node --test tests/`: 531 passed, 0 failed. Full log: `deployment-js.log`.
- Fresh `npm run test:maps`: 2 passed, including all 1520 map round trips.
- Candidate used only 8092 with its independent complete private save and a new isolated browser session. UI class/appearance selection, exploration jump, movement, monster occupancy rejection, target acquisition, melee damage (Wolf Rat HP 24 to 14), kill and 60 XP reward were observed. No browser errors or unhandled rejections were observed during these actions. No screenshots were taken because rendering code was not changed.
- Candidate process was actually replaced. Ordinary same-origin navigation automatically resumed the same saved browser session, position/vitals, character/60 XP, inventory and appearance without rewriting its resume token.
- All 20 preexisting candidate sessions preserved, ignoring touched/lastMove bookkeeping; the new QA session was additional. Candidate save was byte-identical across the controlled stopped/startup window.
- A complete copy of main's latest 19-session save was accepted by the source loader without rewriting the copy. After stopping the verified old main writer PID 430668, the exact final save was privately backed up and accepted by the source loader again without mutation.
- Non-overwriting mode-0600 backup: `.saves/backups/pre-source-rollout-20261127T004739645884Z.json`. Never restore this over an actively played save or replace it with candidate data.
- Main read-back: HTTP 200 health, `ok:true`, 1520 maps, local persistence. New PID/cwd/PORT/SAVE_FILE and explicit source-engine launch were verified from `/proc`.
- All 19 frozen public routes match the tested candidate and on-disk bundle. All 62 tested server/game/public code/data files retained their tested hashes during rollout.
- Main private-route probes returned 404 for the corpus, save, correction manifest and source-combat module.
- All 19 preexisting main session identifiers remain in the current save. Live user activity can change save bytes after startup; this is not a byte-equality claim about an actively played save. Main save was never replaced or restored.
- Candidate process was stopped after verification; main remains running.

## Scope and limits

This is deployment of the current tested source-engine build, not whole-monster acceptance or whole-corpus script compatibility. The completion contract remains open; unverified branches, unavailable script contexts, multiplayer and full lifecycle/effect coverage are not established by this smoke test. Existing UI wording still describes older bounded encounters and is not a current coverage inventory. No dependency, provider or Hermes profile configuration was changed.
