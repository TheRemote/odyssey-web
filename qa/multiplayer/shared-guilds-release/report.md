# Main deployment — shared guilds

## Result

**Deployed to http://127.0.0.1:8091/** from the self-contained pinned bundle:
`/home/james/odyssey-web/.private/releases/shared-guilds-20261127T234939Z/`.

This combines all implemented runtime changes since the previous main release: shared guilds (creation, membership, bank, war/peace declarations), shared doors (ordinary and key doors), shared ground items (monster drops, player drops, pickup races), shared world state (map vacancy/reset, world flags), self-service password change, public emotes/yells, character descriptions/Look, on top of accounts/auth, public names, private tells and the existing shared multiplayer engine. It is not whole-game/chat/script completion. This directory is not a Git repository; the operation was a server deployment, not a branch merge.

## Release gates

- **640 JavaScript passes, zero failures; 2 map passes.** Both commands returned actual exit status 0. Logs and feature evidence are in [shared guilds](../../multiplayer/shared-guilds/report.md); earlier feature evidence in [shared doors](../../multiplayer/shared-doors/report.md), [shared ground items](../../multiplayer/shared-ground/report.md), [shared world state](../../multiplayer/shared-world/report.md), [password change](../../multiplayer/password-change/report.md), [map chat](../map-chat/report.md), [character profiles](../../characters/profiles/report.md).
- Verified all **3145** pinned manifest files against disk and the development runtime before rollout. The private corpus was copied unchanged; no original database/source/script was rewritten.
- Loaded a complete main-save copy without listening or writing. Then loaded the actual stopped-writer backup through the pinned factory without writes.
- Tested the pinned artifact on isolated candidate, including actual process replacement/reload, guild create/join/leave/bank/declare, shared door open/pass/key, shared ground item pickup/drop/visibility, map vacancy/reset, world flags and combined feature behavior.

## Save preservation and process ownership

Stopped only the exact tracked previous main process, PID **675438**, after checking its argv, Node executable, loopback binding and explicit SAVE_FILE. Kept main's original live save:
`/home/james/odyssey-web/.saves/sessions.json`.

Fresh stopped-writer backup, mode 0600:
`/home/james/odyssey-web/.saves/backups/pre-shared-guilds-20261127T234958453088Z.json`.

The stopped save contained **21 sessions**; subsequent read-back retained all 21 prior IDs. No candidate save/QA identities were copied to main and no existing user token was exercised for QA. Normal user gameplay may continue to change the live save; it is not expected to remain byte-identical.

New persistent main process:
- PID: **686308**
- Tracked process: **`proc_9f3ce1be6d25`**
- Node: `/home/james/.hermes/tools/node-26.12.1-linux-x64/bin/node`
- Entry point: pinned bundle `server.mjs` above
- HOST: `127.0.0.1`; PORT: `8091`
- SAVE_FILE: original main save above

Candidate remains separate on 8093 using `/home/james/.hermes/cache/scratch/odyssey-map-chat-candidate-atjxc68x/save.json`. Development edits do not change the pinned main runtime.

## Post-rollout read-back

- Health: HTTP 200, `multiplayer`, `source`, server clock, SSE, local persistence, **1520 maps**.
- **24** public/artwork routes matched pinned bytes, including root HTML, shared-guilds-aware app/protocol and all four original artwork sheets.
- **17** source/save/account/corpus/manifest probes returned **404**. Public verification uses the actual route/asset allowlists.
- Previous main process is absent and the new main writer is running. No gameplay QA was performed against main; feature gameplay used the exact same artifact on the independent candidate.

## Client instructions and remaining scope

**Refresh existing main tabs** to load the new controls. No traveler reset is needed. Guilds can now be created (`/api/guild` action:create), joined (action:join), left (action:leave), bank updated (action:bank), war/peace declared (action:declare), and listed (action:list/info). Shared doors, ground items, map vacancy/reset, world flags are active.

Normal say/broadcast hooks, guild chat, full click-casting, trading, parties/guilds, PvP, durable world ownership/migration, guild/world persistence and all remaining acceptance-contract systems remain open. Printable-ASCII/soft-flood/committed-echo boundaries from the feature reports still apply. The server remains intentionally loopback-bound; no public-Internet exposure is authorized or claimed.

If rollback is needed, preserve current progress and use a compatible runtime. Do not restore the pre-rollout save over newer gameplay or run a pre-account writer against current metadata.