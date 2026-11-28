# Character identity — candidate-verified feature

Subsequently [deployed to main](../../multiplayer/main-release/report.md). The candidate scope/evidence below is retained; see the main report for current deployment state.

## Delivered

A public character name is now separate from the private login username.

- `POST /api/identity` accepts only the authenticated `sessionId` and `name`; live replies remain compact commit acknowledgements.
- Player-facing creation uses original 3–15-character ASCII letter/digit/space/underscore rules, including digit-leading names. Only leading/trailing ASCII spaces are trimmed; internal spaces and letter case are retained. Tabs, newlines, Unicode whitespace and other punctuation are rejected rather than normalized into another name.
- Case-insensitive duplicate checks cover current travelers and account-owned offline/logged-out travelers. Concurrent claims have one winner. NPC names and current shared guild names are reserved.
- Existing unnamed travelers can select a name once, after choosing a class, without resetting class, XP, vitals, inventory, bank, flags, appearance or position. Already-named travelers cannot use this endpoint to rename/recreate a character.
- Authoritative `session.name` feeds the existing `GetPlayerName` binding. Authenticated records now derive the separate `session.user` field from the account, so existing `GetPlayerUser` does not incorrectly return an empty character name/username substitute.
- Initial snapshots carry a safe `identity` component; subsequent changes use `identity.update`. Peers receive only the public `name` along with their existing slot/map/presentation fields, never login usernames, bearer tokens or possessions.
- The client shows the own name, one-time naming controls, and a nearby-player roster. Dynamic text uses DOM textContent, not HTML interpolation. Input values survive unrelated updates while selecting a name.
- Full player/account commits retain names and reservations through logout, token rotation and restart. Failed commits restore the prior name without a phantom reservation. Missing legacy names stay missing; malformed present saved name types fail closed without rewriting the save.

## Original source basis

- `Server/modProcess.bas:774–855`: trim, length, ValidName, database Name uniqueness, NPC/guild reservation and assignment to `.Name`.
- `Server/modServer.bas:1567–1579`: ASCII alphanumeric, space and underscore ValidName grammar, without a letter-leading restriction.
- `Server/modServer.bas:141–151` and `289–299`: case-insensitive NPCNum and GuildNum lookup.
- `Server/modServer.bas:430,456,1507–1525`: public join-name and own-character serialization.
- `DirectXClient/modProcess.bas:134–188,198–219`: distinct own character name and public peer name consumers.
- `Server/modScript.bas:891–899`: the script SetPlayerName path is distinct from player-facing character creation and does not impose the same validation. Its implementation/ABI was not changed by this feature.

## Explicit boundary

This is a **non-destructive naming/migration feature**, not the full original recreate-character command. The original packet can delete/reinitialize an existing character and also carries a description; this feature intentionally does not expose that destructive workflow or silently apply it to existing saves. Arbitrary user renames and descriptions remain unimplemented. The current nearby-player list is a web presentation of public identity, not a claim of full original overhead-name/status rendering parity.

Player-creation grammar is not retroactively imposed on script-assigned display names. Persisted names accept bounded strings (up to the host's 4096-character limit), retaining the prior unrestricted script path instead of accidentally rejecting source-assigned punctuation. Name uniqueness/reserved checks apply to this user selection operation; they are not silently added to the native setter. Original script corpus bytes and native signatures were not modified. This feature adds real fields consumed by the existing readers; it does not establish whole-corpus semantic acceptance.

## Verification

- Baseline: 589 JavaScript tests passing.
- Final: **597 JavaScript tests passing, zero failures, exit status 0**; full log `javascript-tests.log`.
- **2 map tests passing**, `npm run test:maps`.
- Source grammar, live guild reservations and retained script-name storage are characterized by `tests/characters/character-identity.test.mjs`.
- RED→GREEN integration seams cover real HTTP naming; NPC/offline/concurrent conflicts; targeted owner/peer event delivery; script name/user reader integration; malformed saved record rejection; served controls. Further integration verification covers failed save/retry, strict HTTP fields/origin/auth, preservation, token rotation, and restart reservations.
- `tests/multiplayer/command-events.test.mjs` now includes identity selection and authoritative identity reconstruction; no prior event/ACK assertions were removed.
- Actual two isolated browser contexts used generated API-created QA accounts, then the real character-name form. Browser A rejected an invalid punctuation name and reserved `gArAd`, selected `9 Red Fox_`, and Browser B saw the public name without reloading. Browser B rejected `9 red fox_`, then selected `Blue Fox`; Browser A saw that update.
- Browser A ordinary reload retained its chosen name. After actual candidate process replacement, both clients retained identity, position/vitals, class, inventory and appearance. The nearby roster repopulated. No uncaught browser errors were observed. Evidence: `browser-a.json`, `browser-b.json`, `screenshots/own-name.png`, `screenshots/nearby-name.png`.
- A complete copy of the previous candidate save was used before adding the new QA players. Both preexisting QA account player records were preserved (excluding ephemeral touched/lastMove fields); the existing active token remained valid. Exact attribution and served-asset/privacy checks: `verification.json`.

## Deployment state

**Candidate only:** `http://127.0.0.1:8092/`, source engine, server clock, SSE, isolated private save. Candidate HTML/app/character CSS/protocol bytes match current files. Main 8091 remains healthy and was not restarted, exercised for gameplay or given any candidate save.

Remaining broader work includes original destructive recreation/deletion, descriptions and credential-management workflows, complete authorization/ban handling, original player interactions/chat, and public-deployment security. The full multiplayer/account acceptance checklist remains open.

Pre-feature recovery snapshot: `/home/james/.hermes/cache/scratch/character-names-recovery-sw8eaxv4`.
