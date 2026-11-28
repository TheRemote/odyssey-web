# Exploration build QA

## Scope and result

Local build at http://127.0.0.1:8091/; Node HTTP API, server-owned movement,
original map rendering, browser input, atlas, session resume and responsive UI.

Final automated result: **14 JavaScript tests passed, 0 failed, 0 skipped**;
**2 Python regression tests passed**, including all 1520 maps round-tripped.
No unresolved issue was observed in the browser flows below. This is not a
claim that all original gameplay is implemented or every map visually inspected.

## Exercised in the actual browser

- Loaded original artwork and Crendale map 1 at (5,5); canvas sample had 526
  distinct colours (not a blank canvas). Original sprite and layered town tiles
  visibly rendered correctly.
- ArrowDown moved to (5,6); server snapshot and canvas/status agreed.
- From a fresh map1 jump, ArrowRight hit the original wall at (6,5), leaving
  position (5,5) and reporting 'The way is blocked.'
- Atlas query 'Crendale' returned 44 of 1520 maps. Selected map2 and jumped;
  state changed to map2 at its safe start (8,0).
- From map1 (5,5), D-pad up/left/up reached map3, Lord Bob's House, at (9,10).
  UI reported the warp, displayed the house and retained the real map state.
- Reload resumed map3 at (9,10) using the stored session ID.
- Attribute overlay toggled without console errors.
- At a 390px mobile viewport, document width equaled viewport width (390),
  with no horizontal overflow. Desktop verified at 1280px wide.
- Browser error/unhandled-rejection hooks remained empty during these flows.
- Polished move feedback from raw event 'move' to 'You take another step.';
  rechecked wall feedback and movement after the change.

## API checks

Real HTTP tests verified map count, independent sessions, map jump isolation,
valid moves, rejection of invalid directions/IDs/malformed JSON, oversized body
HTTP413, cross-origin mutations HTTP403 and unknown session HTTP404. Private
account exports, schema, extractor binaries, raw memos and decoded map filesystem
routes returned HTTP404. Only explicitly allowed public files/assets are served.

## Environment finding

Port8080 belongs to an existing llama-server; it was left untouched. The Odyssey
server instead runs on loopback8091, now the documented default. Health readback:
`{"ok":true,"maps":1520,"mode":"exploration"}`.

## Evidence

`qa/exploration/exploration-desktop.png` is an actual browser screenshot of map1, the explorer
at (5,6), original town tiles, D-pad, status and searchable atlas.

## Not tested / intentionally incomplete

No monster AI/combat, inventory, shops, spells, scripts, touch-plate effects,
accounts, durable saves or multiplayer. Timed doors and full death lifecycle are
not implemented; approximations are documented in README.md and source. Engine
tests use every original map for safe starts and dangling exits, but visual QA
only visited maps1–3. Public/network deployment and multiuser load were not tested.
