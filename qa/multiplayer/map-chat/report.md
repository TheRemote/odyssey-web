# Public emotes and yells — deployed

Subsequently [deployed together with character profiles](../chat-profiles-release/report.md). The candidate checkpoint below is historical verification evidence; consult that rollout for current process/release state.

## Delivered scope

- `POST /api/chat` accepts only `{sessionId, channel: 'emote' | 'yell', text}`. The server derives the sender from the connected roster and recipients from the authoritative current map/exits; caller-supplied routing/identity is rejected.
- Emotes reach the current map. Yells reach that map plus its four immediate exit maps, without transitive traversal. Source duplicate/self-referential exits remain repeated deliveries, each with a distinct message ID. The sender receives a committed local echo instead of an optimistic echo that could falsely report a rejected send.
- A named/class-selected, connected character is required. Source flags 40/41 and the death flag block these channels. Neither channel charges mana. Tells, emotes and yells share one runtime flood-debt field: emote/tell add 1000 ms, yell adds 1200 ms, ordinary access rejects strictly above 5000 ms, staff bypasses the debt update. The existing `tellFloodAt` field name is retained internally; it is not serialized.
- Committed `chat.public` SSE transients carry public slot/name, channel, literal text and direction. Compact HTTP acknowledgements contain no chat text or world snapshot. No transcript is placed in snapshots or saves.
- Browser form/channel selector, literal text rendering, original own/peer wording, bounded 100-message page-memory history, retransmission deduplication, and logout/account-switch clearing are integrated. Reload clears the page history; SSE reconnect alone retains it.

## Original-source contract and bounded differences

- `Server/modProcess.bas:1588–1620`: opcode 16 emote and opcode 17 yell eligibility, flood increments, current-map and ordered exit sends. Neither handler invokes a script hook.
- `DirectXClient/frmMain.frm:3806–3816,3920–3930`: local echo and command behavior.
- `DirectXClient/modProcess.bas:691–716`: received emote/yell formatting.
- Existing host safety boundaries remain deliberate: printable ASCII only (1–512 characters), soft flood rejection rather than fabricating timed autosquelch flags, and committed rather than optimistic echo. Full ANSI/control-byte compatibility, original client profanity filtering and slash-command aliases are not claimed here.
- Normal say/broadcast need actual original hooks; guild chat needs its own membership/lifecycle routing. Those and the rest of the chat system remain open. This release is not complete public chat, full scripting acceptance, whole-game parity or public-hosting approval.

## Executed verification

Baseline: **609 JavaScript tests passed** before this work. Final gates returned actual exit **0**: **620/620 JavaScript tests** and **2/2 map tests**. Logs are `javascript-tests.log` and `maps-tests.log`.

Feature tests cover current-map isolation, real map 1 → map 2 yell delivery but not second-hop map 54, source duplicate/self-exit sends, mute/death/flood/access rules, shared tell debt, invalid/forged requests, unconnected sessions, frozen static allowlist integration, rendering/history bounds and literal markup. A real filesystem rename failure proves no public event is published and flood debt is rolled back; retry succeeds and text/debt remains absent from persistence.

Four separate real browser sessions verified:

- A (`Map Red`, map 1): own emote and yell, correct echo wording and input clearing.
- B (`Map Blue`, map 1): received both.
- C (`Map Green`, map 2): received only the yell.
- D (`Map Grey`, map 54): received neither.

The literal `<img ... onerror=...>` emote produced text, not an image or script execution. Empty/unsupported-encoding form validation passed. Arrow input while typing did not move the traveler; ordinary down/up movement still worked. Each client fetched its map once, issued zero `/api/tick` requests, and received no streamed tile arrays or other clients' bearer tokens/login usernames. Console/uncaught/rejection hooks reported no errors. Screenshot: `chat-panel.png`; per-client evidence: `browser-*-before.json`.

Candidate PID **612250** was stopped and replaced by PID **613857**, using the same independent save. All four clients reconnected automatically, then ordinary page reload resumed the same state, inventory, bank, character, appearance and identity while clearing public history. Evidence: `browser-*-restart.json`. A subsequent real logout cleared public history/DOM and disabled sending (`logout.json`). All **6** preexisting copied QA session records remain unchanged as parsed records.

`code-checks.json` records syntax checks and scoped security scans against the recovery snapshot. This tree has no Git repository; no Git review/merge/commit was performed. Original source/data/script bytes were not edited.

## Candidate ownership and main boundary

- Candidate: **http://127.0.0.1:8093/**. Port 8092 remains owned by the earlier readiness candidate and was not stopped.
- Process: `proc_68546b173c10`, PID `613857`.
- Runner: `/home/james/.hermes/cache/scratch/odyssey-map-chat-candidate-atjxc68x/run.mjs`.
- Complete independent save: `/home/james/.hermes/cache/scratch/odyssey-map-chat-candidate-atjxc68x/save.json`; original and stopped-writer backups remain beside it. It was copied from the prior QA candidate, not main.
- Main remains PID **607714**, serving the previously pinned release on **8091**. Only read-only main health checks were performed; no main gameplay, save replacement, restart or deployment occurred.
- Candidate modules match disk/frozen bytes. Internal module/source/save/corpus probes returned 404. Both candidate and main health read back `source`, `multiplayer`, server clock and SSE.
- Machine-readable verification: `gates.json`. Main deployment requires a separate verified pinned release and rollout.
