# Character descriptions and Look — deployed bounded feature

## Delivered

- Named/class-selected travelers can update their description with 1–255 printable ASCII characters. Outer spaces are preserved; descriptions can be changed repeatedly. Original describe packets have no death/mute/mana gate, and none was added. Empty descriptions in old saves remain valid; absent fields are not initialized by reading/loading.
- The traveler panel shows the owner's description and editor. Nearby travelers have Look buttons. Server-side `POST /api/look` accepts only the connected public player slot; it never accepts a bearer identity or supplied description. As in the original handler, slot lookup is not inherently restricted to the sender's map; the UI offers nearby players.
- Look executes the unchanged `CLICKPLAYER` source through the configured generic runtime, then returns its achievement notices and the target's current name/description only to the requester as a `player.inspect` transient. Routine rosters do not broadcast descriptions. HTTP replies remain compact acknowledgements; inspections are not saved or archived in state snapshots.
- Source provenance: `clickplayer`, SHA-256 `6f465eecee2ccf240801732c3953104d1d5c3a7e836d847174b1d38538f89f60`. Tests assert real source execution and the exact henchman/ToF/champion achievement notices.

## Source and bounded restrictions

`Server/modProcess.bas:1824–1842` defines Look/describe packets; `DirectXClient/frmMain.frm:3724–3735,5438–5449` defines describe input and nearby-player clicks. Original source/data/corpus bytes were not changed.

Targeted click-spell states (player flags 90,94,96,204,208,196) are explicitly rejected before inspection, not ignored or advertised as successful casts. Full resurrection/telepathy/sacrifice/evil-eye/damnation/click-casting closure remains open. The existing source-world appearance/equipment readiness boundary also applies to inspection. Text is restricted to printable ASCII; original ANSI/control-byte handling, client profanity filtering and slash-command aliases are not claimed. UI notices use literal text rather than reproducing the original chat palette. These restrictions are not whole `CLICKPLAYER` or full-game completion.

## Verified

Baseline: **620 JavaScript passes**. Final: **628/628 JavaScript tests**, **2/2 map tests**, actual exit status 0 (`javascript-tests.log`, `map-tests.log`). Coverage includes exact description bytes/bounds, old absent-field no-write loading, malformed-present no-overwrite failures, durable text rollback/retry, inspection commit-failure nonpublication, requester-only events, compact replies and actual hook provenance/achievement branches. Existing identity assertions were updated for the additive owner-visible description field, not relaxed.

Three isolated browser contexts on candidate 8093 verified:

- A inspected B through the actual Look button; B and unrelated C received no inspection event.
- B saved a space-padded description containing literal `<img ... onerror=...>` text. Neither the own-description nor inspection view created an image or executed script.
- Empty-form validation, editor/Look rendering, absence of other actors' bearer tokens/login usernames, zero browser ticks and no streamed tile arrays passed; error hooks remained empty.
- Development candidate PID 621120 was replaced by pinned-release candidate PID 622305. A and B reconnected automatically, then ordinary reload preserved state, inventory, bank, class, appearance, identity and B's exact description. Ephemeral inspection state cleared.
- The pinned candidate then exercised Look, local emote, adjacent-map yell and private tell together: B received both public messages and the tell but no Look result; C received only the yell.
- All six preexisting copied QA session records remain unchanged. QA used the complete independent save under `/home/james/.hermes/cache/scratch/odyssey-map-chat-candidate-atjxc68x/`, never main persistence.

Evidence: `browser-*-before.json`, `browser-*-restart.json`, `pinned-peer.json`, `pinned-adjacent.json`, `profile-ui.png`, `compatibility.json`, `release-gates.json` and `release.json`.

## Rollout

This feature and the previously candidate-only emotes/yells are now [deployed together to main](../../multiplayer/chat-profiles-release/report.md). Main is still loopback-only and retains its original live save. A complete copy of that save and the exact stopped-writer backup both loaded through the pinned release without writes. No candidate save or QA account was copied to main.
