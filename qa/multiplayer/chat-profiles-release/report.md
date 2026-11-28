# Previous main deployment — public emotes/yells and character profiles

Historical rollout, subsequently superseded by [the password-change main release](../password-change-release/report.md). The process and gates below describe the earlier release, not current main.

## Result

**Deployed to http://127.0.0.1:8091/** from the self-contained pinned bundle:
`/home/james/odyssey-web/.private/releases/chat-profiles-20261127T213613Z/`.

This combines all implemented runtime changes since the previous main release: public emotes/yells and character-description editing/Look, on top of accounts/auth, public names, private tells and the existing shared multiplayer engine. It is not whole-game/chat/script completion. This directory is not a Git repository; the operation was a server deployment, not a branch merge.

## Release gates

- **628 JavaScript passes, zero failures; 2 map passes.** Both commands returned actual exit status 0. Logs and feature evidence are in [character profiles](../../characters/profiles/report.md); earlier four-client public-channel evidence is in [map chat](../map-chat/report.md).
- Verified all **3137** pinned manifest files against disk and the development runtime before rollout. The private corpus was copied unchanged; no original database/source/script was rewritten.
- Tested the pinned artifact itself on isolated candidate **8093**, PID **622305**, including actual process replacement/reload, durable descriptions, Look delivery/privacy and combined emote/yell/private-tell behavior.
- Loaded a complete main-save copy without listening or writing. Then loaded the actual stopped-writer backup through the pinned factory without writes.

## Save preservation and process ownership

Stopped only the exact tracked previous main process, PID **607714**, after checking its argv, Node executable, loopback binding and explicit SAVE_FILE. Kept main's original live save:
`/home/james/odyssey-web/.saves/sessions.json`.

Fresh stopped-writer backup, mode 0600:
`/home/james/odyssey-web/.saves/backups/pre-chat-profiles-20261127T213856111577Z.json`.

The stopped save contained **20 sessions**; subsequent read-back retained all 20 prior IDs. No candidate save/QA identities were copied to main and no existing user token was exercised for QA. Normal user gameplay may continue to change the live save; it is not expected to remain byte-identical.

New persistent main process:
- PID: **622988**
- Tracked process: **`proc_fb35fe6d0c1a`**
- Node: `/home/james/.hermes/tools/node-26.12.1-linux-x64/bin/node`
- Entry point: pinned bundle `server.mjs` above
- HOST: `127.0.0.1`; PORT: `8091`
- SAVE_FILE: original main save above

Candidate remains separate on 8093 using `/home/james/.hermes/cache/scratch/odyssey-map-chat-candidate-atjxc68x/save.json`. Development edits do not change the pinned main runtime.

## Post-rollout read-back

`verification.json` contains the actual health, route hashes and process/retention result; `rollout.json` records bundle, backup and save ownership.

- Health: HTTP 200, `multiplayer`, `source`, server clock, SSE, local persistence, **1520 maps**.
- **27** public/artwork routes matched pinned bytes, including root HTML, profile-aware app/protocol, new map-chat module and all four original artwork sheets.
- **8** source/save/account/corpus/manifest probes returned **404**. Public verification uses the actual route/asset allowlists.
- Previous main process is absent and the new main writer is running. No gameplay QA was performed against main; feature gameplay used the exact same artifact on the independent candidate.

## Client instructions and remaining scope

**Refresh existing main tabs** to load the new controls. No traveler reset is needed. Save a public description in The traveler; use Look beside a nearby name; use Around the world for emotes/yells. Tells still use public names.

Normal say/broadcast hooks, guild chat, full click-casting and all remaining acceptance-contract systems remain open. Printable-ASCII/soft-flood/committed-echo boundaries from the feature reports still apply. The server remains intentionally loopback-bound; no public-Internet exposure is authorized or claimed.

If rollback is needed, preserve current progress and use a compatible runtime. Do not restore the pre-rollout save over newer gameplay or run a pre-account writer against current metadata.
