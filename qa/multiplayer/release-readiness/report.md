# Release readiness: accounts, character identity and private tells

## Result

**Subsequent deployment:** this tested release is now [deployed to main](../main-release/report.md). The readiness checks below remain the pre-deployment evidence.

**Ready for a bounded loopback-main rollout of these features. Not deployed or merged by this readiness task.** Full original-game completion and public Internet security acceptance remain open.

Final candidate: `http://127.0.0.1:8092/`, PID 603374, source engine / server clock / SSE / local private persistence. It has an independent complete QA save. Main PID 496296 on 8091 has not been restarted, used for gameplay QA or given a candidate save.

This directory is **not a Git repository** (`git rev-parse` fails), so no branch merge or commit can truthfully be reported. The work here prepares tested files and a runnable release artifact for the later rollout decision.

## Blockers fixed with RED→GREEN evidence

1. **Wrong tell sender slot:** the prior `sessionId` fallback matched `undefined === undefined` because authoritative player records have no such field. A non-first-slot regression failed with slot 1 instead of 2. Sender lookup now requires the exact authoritative roster record and rejects copies before consuming debt/mana. Real browser reply from slot 2 also passed.
2. **Controls enabled after remote logout:** actual browser revocation cleared the private history but left all tell inputs/send enabled. Control disabling now runs even when `current` is null. The same revocation assertion now passes, including history/token clearing and all three disabled controls.
3. **Writer/loader account-cap mismatch:** registration could create more accounts than the saved-state reader accepts. A failing capacity regression now passes; registration rejects overflow at 2048 before hashing or mutation.
4. **Expired connected-token lifecycle:** expiry deleted a session outside the durable revoke path, leaving SSE/world-clock entries referring to an absent player. The failing test produced a clock TypeError and an unclosed stream. Expiry now preserves account progress and revokes records transactionally, then ends the stream. Re-login retains the character.

No original script bytes/signatures, provider configuration, main-save content or unrelated gameplay semantics were changed.

## Verification performed

- **609 JavaScript tests pass, zero failures**, actual Node exit status 0: `javascript-tests.log`.
- **2 map tests pass**, exit status 0: `map-tests.log`.
- Syntax checks pass for each production file changed in readiness; added-line static scan found no hardcoded credential assignment, unsafe eval/exec or HTML insertion. This is a bounded review, not a general security certification. See `compatibility-and-static-scan.json` and `readiness-changes.diff`.
- Three actual independent QA identities connected on different maps. Real tell form submission delivered to the intended recipient; a reply from slot 2 carried the correct sender. The third client's history/log stayed empty. Source mana changed from 35 to 33; a successful send cleared the draft. A literal `<img ... onerror=...>` test string appeared as text without creating/executing markup. See `browser-send.json`, `browser-receive.json`, `browser-third-party.json`, and `screenshots/private-tell.png`.
- Actual candidate process replacement was performed. A saved QA token resumed its character afterward, and an ordinary browser reload retained identity, inventory, character, appearance and map while history stayed empty. See `browser-reload.json`.
- Remote logout on the final build cleared private history/token and disabled all tell controls. Self-tell behavior was also exercised, with one incoming and one outgoing entry. See `browser-revocation-fixed.json`.
- Candidate frozen HTML/app/tell module/protocol/style bytes match current disk. Private source, account data, saves and corpus URLs return 404. Synthetic private text and runtime flood debt do not appear in the candidate save. See `final-server-verification.json`.
- A complete private read-only copy of the current main save, containing 20 sessions at capture time, loaded successfully with the new source engine without listening, exercising main tokens or rewriting that copy. No copy was written back to main; no live-save hash-drift assertion was made. See `compatibility-and-static-scan.json`.
- Password-bearing registration/login are tested through HTTP with synthetic credentials. Browser QA did not enter credentials via a vault login; it restored generated QA tokens. Do not relabel this as a browser password-form acceptance test.

## Runnable release artifact

`/home/james/odyssey-web/.private/releases/accounts-identity-tells-20261127T204239Z`

The self-contained runtime includes server/game/public code, original artwork, decoded maps and the unchanged private script corpus, but **no live or candidate save**. All 3135 copied runtime files have a SHA-256 manifest. The bundle passed a real memory-mode server smoke test for source/live health, the HTML and tell module, and original sprite delivery. The manifest was read back and verified after that test. See `release-bundle.json`.

This pins runtime bytes independently of later edits in the source tree. Its `.private` placement does not authorize exposing it as a static filesystem root; the game server retains its explicit public allowlist.

## Later rollout procedure — not executed

1. Recheck the listener owner on 8091 and main save path; the user may have played since this report. Never restore an old QA copy over ongoing progress.
2. Verify the release manifest and rerun gates if code changes. Keep the candidate separate; it is not a source for main player data.
3. During the chosen maintenance window, stop only the verified main writer, then take a new non-overwriting mode-0600 backup of the **stopped current** `.saves/sessions.json`. Repeat the isolated load check against that exact stopped backup if it differs from the earlier capture.
4. Start the pinned release entry point with the existing host/port and explicit live save:

   ```sh
   HOST=127.0.0.1 PORT=8091 SAVE_FILE=/home/james/odyssey-web/.saves/sessions.json node /home/james/odyssey-web/.private/releases/accounts-identity-tells-20261127T204239Z/server.mjs
   ```

   Use a tracked owned process. Do not copy the candidate save or rely on the bundle's default save path.
5. Read main health, frozen public routes and private-path 404s back before declaring rollout successful. Existing browser tabs need a refresh; existing unnamed bearer saves remain supported and naming/account attachment are opt-in, not a reset.
6. If startup fails before gameplay is admitted, stop the new writer and preserve the failure plus untouched stopped-save checkpoint. **Do not blindly run the pre-account server against a save containing new account metadata**: old writers may drop fields. After any new gameplay, never restore a pre-rollout save over that progress; use a compatible rollback/migration with explicit verification.

## Scope still open, not release claims

Public say and broadcast require their real `MAPSAY`/`BROADCAST` contracts. Emote/yell have independent routing rules without those hooks in the inspected handlers; all those channels and guild chat remain unfinished. Original destructive recreation/deletion, descriptions, credential-management workflows, full access/ban integration, ignore/swear filtering, full autosquelch and public-deployment hardening are not silently included in this release. Shared-world/full-monster/whole-corpus acceptance remains governed by `docs/multiplayer/full-game-port.md`.

Pre-readiness recovery snapshot: `/home/james/.hermes/cache/scratch/pre-main-readiness-cjf77lxy`.
