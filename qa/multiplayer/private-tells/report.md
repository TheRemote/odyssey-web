# Private tells — deployed bounded feature

Subsequently [deployed to main](../main-release/report.md); the candidate verification below records how this release was validated.

Current release-readiness evidence is in [release-readiness/report.md](../release-readiness/report.md). The initial 606-test report and browser claims were insufficient for rollout; the readiness pass found and fixed an unsafe sender-identity fallback and completed the actual multi-browser checks.

## Delivered bounded scope

- Authenticated `POST /api/tell` accepts only `sessionId`, `target` (public character name or prefix) and `text` (1–512 printable ASCII characters). Live HTTP replies are compact commit receipts.
- The sender is resolved from the exact authoritative connected record, never from client-supplied names, missing identifiers or a copied record. Exact case-insensitive target matches take precedence over the first ascending native-slot prefix match.
- Messages go only to sender and recipient, including across different maps. Sender echo happens after commit rather than the original client's optimistic pre-send echo. Self-tells retain both outgoing and incoming records with separate event identities.
- Successful delivery deducts `max(0, mana - 2)`; positive mana is not a precondition. Mute flags 40/41 block tells. Death does not block this handler, unlike public say/broadcast.
- Missing/offline targets cost no mana. They **do consume the source-derived flood debt**, since the tell handler increments it before checking the target. The port rejects excess debt above five seconds rather than manufacturing the original autosquelch flag/lifecycle. This is an explicit port safety boundary, not full original flood-control parity.
- Failed durable commits publish no message, preserve mana/state and restore runtime debt. Test-only EISDIR faults verify rollback followed by a successful retry.
- Text travels through recipient-targeted SSE only. It is not placed in public world snapshots, other clients' events, durable player/account state or server message logs. History is bounded to 100 entries in the current page's memory, deduplicated, and cleared on reload/logout/session switch. Reconnect does not replay old tells; an interrupted delivery is not automatically resent.
- The form uses public names and safe literal text rendering. Remote revocation clears private history/drafts and disables all tell controls.

## Source basis

- `Server/modProcess.bas:1537–1559`: tell target slot, flags 40/41, flood increment, recipient-only packet and two-mana saturation.
- `DirectXClient/modOdyssey.bas:2046–2074`: exact-then-prefix FindPlayer search in native slot order.
- `DirectXClient/modProcess.bas:667–677`: incoming private text and client-local ignore handling.
- `DirectXClient/frmMain.frm:3877–3902`: command parsing, swear filtering and optimistic outgoing display. This block does not establish a self-targeting ban.

## Verification

- Current gate: **609 JavaScript passes, zero failures**, and **2 map passes**. Logs: [JavaScript](../release-readiness/javascript-tests.log), [maps](../release-readiness/map-tests.log).
- Unit coverage: actual non-first sender slot, rejection of copied/non-roster senders, mute/death/low-mana behavior, source lookup priority, flood timing and payload limits.
- Integration coverage: real cross-map sender/recipient streams, third-party exclusion, private wire fields, compact receipts, origin/auth/field checks, absent/offline recipients, save failure/retry, no saved message text/runtime flood timestamp and no message replay after restart.
- Browser coverage was completed during release readiness with three independently verified QA identities: real form submission, cross-map receipt, reply from slot 2, empty third-party log, literal HTML-like text with no execution, source mana change, draft clearing, remote revocation, reload and saved-token resume after process replacement. See [release-readiness](../release-readiness/report.md) and its JSON/screenshot evidence.

## Deliberate exclusions

This is not the complete original chat system. Say/broadcast need their real `MAPSAY`/`BROADCAST` hook contracts. Emote/yell have their own routing rules (the inspected handlers do not use those hooks); they and guild chat are still unported. Client-local ignore lists, swear filtering, full original autosquelch lifecycle, extended ANSI/Unicode handling and complete slash-command parsing are not delivered here. No new script stubs, source rewrites or signature relaxations were introduced.

Candidate remains loopback-only at `http://127.0.0.1:8092/`. Main 8091 was not restarted or used for gameplay QA. This is a bounded local release candidate, not full-game or public-deployment certification.

Pre-feature recovery snapshot: `/home/james/.hermes/cache/scratch/private-tells-recovery-wk76vi9v`.
