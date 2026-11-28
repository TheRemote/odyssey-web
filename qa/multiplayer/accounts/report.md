# Accounts/auth — recovered implementation and isolated verification

Subsequently [deployed to main](../main-release/report.md). This report retains the original candidate evidence; the main report records the current deployment.

## Delivery state

Working local account/auth path, **candidate verified, not rolled out to main**.
Candidate: `http://127.0.0.1:8092/`; main `8091` was read-only health checked and not restarted. The candidate uses its own complete save in a private scratch directory; it never uses or replaces main's save. See `verification.json` for exact process/save attribution.

## What changed

- Repaired the five stalled multiplayer tests: generated usernames were longer than the accepted 15 characters and registration/login errors were ignored. Shared setup now uses valid short names and asserts both responses. The 404 stream failures were downstream symptoms, not evidence that stream admission should be loosened.
- Restored the command/event test's original WorldConnection consumer, map-cache, authoritative reconstruction, command-result/revision and private-view assertions. Earlier interrupted edits had reduced it to checking HTTP replies without consuming events.
- Added durable register/login/logout HTTP actions with strict accepted fields and same-origin checks. Accounts and auth sessions live in optional `metadata.accounts` inside the existing version-1 atomic save, not a second independently committed file.
- Stored independently salted scrypt hashes, not plaintext or unsalted SHA-256. Original case-insensitive password comparison remains intentional. No legacy database credentials were imported.
- Re-login rotates the private token, restores the full saved player instead of creating an empty replacement, and revokes the old connected stream only after commit. Logout saves progress, revokes the token and closes its streams. Wrong-password and failed-save paths retain previous authentication/state.
- Unified server and combat references to one account registry. Rollback restores that registry in place. Account serialization makes deep data copies. Only Map-valued clock results are treated as multi-player broadcast results.
- Added validated save metadata that survives subsequent saves, with malformed present fields/hashes/ownership rejected rather than defaulted away.
- Existing browser-only saves still resume without resetting them or silently assigning accounts. Registration can explicitly attach the bearer-authorized existing traveler, rotate its token and preserve its progress; other legacy travelers remain unchanged.
- Added login/registration/logout UI, opt-in legacy claim, startup login gating, and client auth-revocation handling. New live clients no longer try the intentionally retired `/api/session` endpoint. Credentials are not written to browser storage; the existing private resume token is.

## Source basis and bounded differences

Read-only source anchors:
- `Server/modProcess.bas:492–544`: account creation, username length, normalization and password storage.
- `Server/modProcess.bas:546–751`: case-insensitive authentication, duplicate-login handling and full character/inventory/bank restoration.
- `Server/modProcess.bas:774–849`: separate character name/class/gender creation; this is not equivalent to an account username.
- `Server/modServer.bas:1567–1579`: original ValidName allows spaces and digit-leading names too.

This is **not full original account/identity lifecycle parity or Internet-ready authentication**. The current web username grammar remains narrower (letter-leading, ASCII alphanumeric/underscore, 3–15 characters). Oversize passwords are rejected rather than silently truncated. Password hashing is an intentional safe storage replacement for the original plaintext. Re-login revokes the old token and admits the new session immediately rather than requiring the original client's duplicate-login retry.

Remaining: separate original character names and uniqueness/reserved-name rules; original password-change/deletion/recreation/email workflows; complete access/ban/authorization integration; public-deployment TLS, hardened session transport, rate limiting/recovery and security review. Original source quirks, rather than inferred modern behavior, must drive those follow-ups. No complete account-system or whole-game parity claim is made.

## Verification

- **589 JavaScript tests pass, zero failures**, real exit status 0. Full output: `javascript-tests.log`.
- **2 map tests pass**, `npm run test:maps`.
- New lifecycle regressions cover registration before any login surviving restart; full player preservation across re-login/restart; wrong-password/malformed/foreign-origin/privilege-field rejection; active-stream revocation; logout; failed registration/token-rotation persistence and retry; opt-in legacy claim with unrelated-save preservation.
- Account unit tests cover independent slow salted hashes, malformed saved hashes/orphan sessions, and actual expiry beyond the default TTL. Metadata tests cover round-trip/default preservation and malformed-present rejection.
- Intentional EISDIR failures in rollback tests are injected failures, not unhandled acceptance failures.
- Browser: empty-form validation and visible login layout; generated API-created QA account resume; actual Knight/Female appearance onboarding; movement from `(5,5)` to `(5,6)` in map 1; ordinary reload resume; actual candidate process replacement; unchanged position, inventory, class and appearance afterward; logout button clears token and renderer state; subsequent reload stays logged out. No uncaught browser errors observed. Evidence: `browser.json`, `screenshots/login.png`.
- Password-bearing form submission was **not** driven with browser credentials: no vault login was configured. Registration/login HTTP paths were exercised with isolated synthetic test credentials, and browser acceptance used the generated QA session token. Do not relabel this as a full password-form end-to-end test.
- Final candidate health: source engine, multiplayer, server clock, SSE, local persistence. Served frozen HTML/app/style/connection match disk. Main remains healthy. Private source/save/corpus routes return 404. Logged-out token remains rejected after another process replacement while the other QA account remains valid.

## Recovery

The pre-recovery server/account/store/client files were captured outside the project at `/home/james/.hermes/cache/scratch/accounts-recovery-6v864cci`. No main deployment or live-save replacement occurred.
