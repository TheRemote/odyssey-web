# Character & Wolf Rat combat slice — QA report

Date: 2026-11-24 · Loopback build only (127.0.0.1:8091) · Not the complete port.

## Scope
One-time class selection (Knight/Mage/Rogue/Cleric) plus the Wolf Rat combat
slice on map 119 (West of Crendale). Source anchors: docs/reference/combat-source-notes.md,
Server/modClasses.bas, Server/modServer.bas:2397–2875 (CalculateStats),
Data.csv via server_schema.sql.

## Test coverage (deterministic, server-side)
- `tests/characters/characters.test.mjs` — 4 classes × level 1/24/80 stat interpolation
  with VB6 CInt ties-to-even (`115 × 24/80 = 34.5 → 34`), byte cap 255,
  level-80 gate, exporter determinism, config deep-equal.
- `tests/combat/combat.test.mjs` — strict state validation, attack/miss/kill with
  source damage, 850 ms cooldown, range/wall/prerequisite rejections,
  XP + level accrual (threshold `1000·level^1.3`, no loot — original
  one-slot roll consumed), 50 ms spawn cadence with 250 ms catch-up cap,
  inverse-rate spawn probability, shared 500 ms pair timers, overlap
  prevention, catch-up bound.
- `tests/combat/character-combat-api.test.mjs` — full HTTP flow: config API,
  one-time selection, forged client stats ignored, invalid classIds → 400,
  invalid combat bodies → 400, no-class combat rejected, tick returns
  character, raw save has no `stats`/`combat` keys, restart restore.

## Browser verification (real run, this build)
- Page load: class panel shows 4 class cards; combat panel shows the
  unsupported-map note; no console errors.
- Knight selected: traveler tag → Knight, level-1 stats 51/35/41
  (maxHp/maxMana/maxEnergy) — matches source formula exactly.
- Jump to map 119: tick polling (600 ms) spawned a Wolf Rat within ~15 s;
  monster drawn on canvas at its tile (sprite 57, direction frame 0,
  verified by pixel sampling: non-background fur colors at tile 5,8).
- Moved right/right/down/down/down (wall at 5,6 blocked direct descent);
  attack from range 2: 3 hits × 10 damage (24→14→4→dead), message
  "You killed Wolf Rat. No loot.", XP 60 accrued, no inventory change.
- Out-of-range target (distance 3.16) correctly rejected with
  "Target out of reach or combat blocked."
- Reload: character (Knight, XP 60), map 119 and supported combat state
  all restored from the local save.
- Save-file audit: 3 sessions, none contain `stats` or `combat` keys;
  character persisted as `{classId, experience}` only.

## Deviations from the original (deliberate)
- Monsters are stationary targets: no AI, movement, retaliation or player
  death (death requires parent respawn, unported).
- Only Wolf Rats on map 119; all other maps fail closed ("scripted
  encounters are not executed").
- Equipped gear disables attacks entirely (shield/ring effects unported).
- Attack from range 2 with directional wall check; source melee timing
  kept for the 850 ms player cooldown and 50 ms server cadence.
- No loot: the original one-slot loot roll is consumed, never produced.

## How to reproduce
`npm test` (65/65), `npm run test:maps` (2/2), `curl
http://127.0.0.1:8091/api/health`, then open http://127.0.0.1:8091/,
choose a class, jump to 0119, wait for spawns, attack.
Screenshot: qa/combat/combat-desktop.png.
