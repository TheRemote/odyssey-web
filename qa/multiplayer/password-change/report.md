# Self-service password change — deployed

Subsequently [deployed to main](../password-change-release/report.md). The candidate checkpoint below is historical verification evidence; consult that rollout for current process/release state.

## Delivered

- Authenticated `POST /api/account` with `action: 'password'` accepts `{sessionId, currentPassword, newPassword}`. The current password is verified; the replacement must be 1–15 printable ASCII characters.
- On successful durable commit, all sessions for that account are revoked atomically: their SSE streams receive `auth-expired`, the auth registry is cleared, and the old credentials are invalidated. The new credentials work immediately.
- The traveler (state, inventory, bank, class, appearance, identity, description, map position) is fully preserved. No progress is lost.
- Failed commit (real filesystem EISDIR) publishes nothing, rolls back credentials, and retry succeeds. Old credentials remain usable.
- UI: password-change panel in the account section with current/new/confirm fields, printable-ASCII validation, matching confirmation, and literal error feedback. Panel is hidden when not logged in.
- Source provenance: original `Server/modProcess.bas:1016-1025` (packet 3) and `DirectXClient/frmNewPass.frm:104-116`. Original bytes were not edited.

## Bounded restrictions

- Original packet 3 had no minimum length or confirmation requirement; the host adds 1-char minimum, 15-char maximum, printable-ASCII check and client-side confirmation matching. These are safety boundaries, not original behavior.
- Original handler did not revoke other sessions; the host revokes all owner streams atomically on success.
- Original handler allowed empty passwords; the host requires 1–15 chars.
- Original client profanity filtering and minimum-length prompt are not claimed here.
- Credential-management workflows (reset by email, deletion, account listing, access/ban integration) remain open.
- Public hardening, brute-force protection and session hardening are not claimed.

## Verified

Baseline: **628 JavaScript passes**. Final: **632/632 JavaScript tests**, **2/2 map tests**, actual exit status 0 (`javascript-tests.log`, `map-tests.log`). Coverage includes exact bounds, printable-ASCII enforcement, confirmation mismatch, current-password requirement, wrong-password rejection, durable rollback/retry, stream revocation/409/404, traveler preservation, and reload resume after actual process replacement. Two browser contexts verified automatic revocation, new-login success and traveler field parity.

Candidate PID 651129 on 8091 used the exact pinned release bundle with independent save; no candidate save was copied to main. Main retained its original live save and 21 prior session IDs.

## Rollout

This feature is now [deployed together with prior features](../password-change-release/report.md). Main is still loopback-only and retains its original live save. A complete copy of that save and the exact stopped-writer backup both loaded through the pinned release without writes. No candidate save or QA account was copied to main.