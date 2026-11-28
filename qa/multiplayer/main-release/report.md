# Previous main deployment — tested runtime release

Historical rollout, subsequently superseded by [the chat/profile main release](../chat-profiles-release/report.md). The process and gates below describe the earlier release, not current main.

## Result

**Deployed to main at `http://127.0.0.1:8091/`.**

Main is running the complete tested runtime from:
`/home/james/odyssey-web/.private/releases/accounts-identity-tells-20261127T204239Z/server.mjs`

This includes all runtime changes present in the verified source tree: current multiplayer/shared-engine/protocol code plus accounts/auth, public character names, private tells and the release-readiness fixes. It is not a claim that previously deferred whole-game systems have been implemented. Original script bytes and public-exposure boundaries are unchanged.

The source directory is not a Git repository. This was a verified main-server deployment, **not a Git branch merge**.

## Preflight

- Reverified every file in the 3135-file pinned release manifest against both the bundle and current source runtime.
- Fresh JavaScript gate: **609 passes, zero failures**, actual exit status 0: `javascript-tests.log`.
- Fresh map gate: **2 passes**, actual exit status 0: `map-tests.log`.
- Rechecked old main PID 496296, its exact Node executable, cwd and selected environment: loopback host, port 8091, original `/home/james/odyssey-web/.saves/sessions.json`.
- Stopped only the tracked owned main process `proc_4cd91cb78b5f`; confirmed the process and listener were gone before backup.

## Save preservation

Fresh stopped-writer backup, mode 0600:
`/home/james/odyssey-web/.saves/backups/pre-accounts-identity-tells-20261127T205625092690Z.json`

The exact stopped save contained **20 sessions**. It loaded through the pinned release's source/live factory without listening or rewriting either backup or live file. No candidate/QA save was copied to main, and no saved user token was exercised for gameplay QA.

Main was started with its original live save explicitly specified, not with the release bundle's default save location. Subsequent read-back confirmed all stopped-save session IDs were retained. This is not a claim that a user-operated live save will remain byte-identical; normal gameplay may update it.

## Active process

- Main PID: **607714**
- Tracked persistent process: **`proc_46e8b000062b`**
- Node: `/home/james/.hermes/tools/node-26.12.1-linux-x64/bin/node`
- HOST: `127.0.0.1`
- PORT: `8091`
- SAVE_FILE: `/home/james/odyssey-web/.saves/sessions.json`
- Command uses the pinned entry point above. The source repo remains the development tree; editing it does not update this pinned running release.

## Post-deployment read-back

See `deployment-verification.json` for exact values and route hashes.

- Health: HTTP 200, multiplayer, source engine, server-owned clock, SSE, local persistence, 1520 maps.
- **26 public/artwork routes** matched the tested pinned bytes, including HTML, account/name/tell client modules and all four original artwork sheets.
- Eight tested private source/save/account/corpus/manifest routes returned **404**. `/index.html` is intentionally not an allowlisted URL; the HTML is served at `/`. Verification uses the real PUBLIC route map rather than guessing file URLs.
- The new owned process was read back as running with no startup error reported.
- Candidate remains isolated on 8092 with its own private save; main has no candidate data.

## Client instructions and remaining scope

Refresh existing main tabs to load the new client. Existing saved travelers remain resumable; naming and attaching a legacy traveler to an account are explicit choices, not resets. New clients can create an account/login and choose class, appearance and public name. Private tells use character names, not login usernames.

The release remains loopback-bound. Public say/broadcast/emote/yell/guild chat, original destructive recreation/deletion and credential-management flows, complete access/ban handling, broader gameplay parity and public-Internet hardening remain governed by the open acceptance contract.

If a later rollback is needed, preserve current progress and use a compatible runtime. Do not run a pre-account writer against new account metadata or restore this pre-rollout save over subsequent gameplay.
