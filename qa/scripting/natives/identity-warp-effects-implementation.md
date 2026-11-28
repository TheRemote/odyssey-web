# Next-Five natives — identity readers + PlayerWarp + CreateTileEffect

Date: 2026-11-25. Selection rule: rank the 58 unsupported natives by actual
call-site count (case-insensitive `\bNAME\s*\(` regex over all 2826 corpus
rows). Top 5 = PlayerWarp (2694), GetPlayerUser (1791), GetPlayerName (676),
GetPlayerGuild (437), CreateTileEffect (274) — ~5872 of the 7432 unsupported
call sites (~79%).

## Bindings (game/script-native-expansion.mjs, before `// BINDINGS`)

### GetPlayerName  (mbsc.inc slot 30 AS STRING; modScript.bas:351-357)
Source: `If Index >= 1 And Index <= MaxUsers Then GetPlayerName = NewString(Player(Index).Name)`.
Port: `p<1||p>80||p!==c.playerId -> ''`; else read `c.session.name` (string) —
empty for absent/unset/non-string. No fail-closed "no identity context": the
field is optional, matching the source's out-of-range -> empty guard.

### GetPlayerUser  (mbsc.inc slot 31 AS STRING; modScript.bas:366-372)
Identical shape to GetPlayerName, reading `c.session.user` (the Account field,
distinct from .Name). MaxUsers=80 (modServer.bas:6).

### GetPlayerGuild  (mbsc.inc slot 26 AS LONG; modScript.bas:722-726)
Source: `GetPlayerGuild = Player(Index).Guild` (Byte, indices 1..255).
Port: `p<1||p>80||p!==c.playerId -> 0`; else `Number.isInteger(g)&&g>=0&&g<=255 ? g : 0`.

### CreateTileEffect  (mbsc.inc slot 110 AS SUB 8 params; modScript.bas:1104-1112)
Source: guard `Index 1..MaxMaps`; clamp X 0..11, Y 0..11; `SendToMap`
broadcast (network-only, client-visual). Port: validate map index 1..MaxMaps
(3000, modConstants.bas:12) -> return 0; always return 0; no state change.
The tile-effect store is not modeled (original broadcasts via SendToMap).

### PlayerWarp  (mbsc.inc slot 37 AS SUB 4 params; modScript.bas:989-1011)
Source: guard `Index 1..MaxUsers And Map 1..MaxMaps And X 0..11 And Y 0..11`;
inner `If .Mode = modePlaying`: cross-map -> Partmap/JoinMap hooks + set
Map/X/Y; same-map -> set X/Y + MapWarp (network). Port:
- bounds `p<1||p>80||map<1||map>3000||!validXY(x,y) -> 0`
- `p!==c.playerId -> 0`
- `playingOwner(c)` (requires session.state.mapId===c.mapId, validXY, decoded source map)
- `readMap(map)` (decoded target)
- cross-map: set `state.mapId/x/y` + delete per-map transient session fields
  `combat, projectile, effect, groundLoot, ordinaryDoors, keyDoors`
  (matches combat.mjs `advance()` reset set)
- same-map: set `state.x/y` only
- returns 0.
- OUT OF SCOPE (documented): the Partmap/JoinMap RunScript hooks (auto-running
  them would recurse and trip the death.mjs:9 / death.mjs:20 / spells.mjs:12
  policy guards) and MapWarp/SendToMap (network-only).

## Three stale characterization tests updated (now that the natives exist)

All three previously asserted the native threw "Unsupported native <Name>" and
rolled back; now the natives run, so the assertions describe the real behavior.

1. **map231_9_7 crevice** (tests/scripting/natives/world-stats.test.mjs)
   Old: both random branches `assert.throws(/Unsupported native PlayerWarp/)` +
   full rollback. New: miss branch (draw<=15/b) warps cross-map 231->232 (6,10)
   + SetPlayerHP(1)+SetPlayerEnergy(1), value=1 (Stop); success branch warps
   same-map 231 (7,7), vitals unchanged, value=1. Maps 231/232 are decoded.
2. **MONSTERDIE130 high level** (tests/scripting/natives/catalog-stats.test.mjs)
   Old: level 11 `assert.throws(/Unsupported native PlayerWarp/)`. New:
   PlayerWarp(679,5,11) succeeds (678/679 decoded) -> state 679,5,11, PlayerWarp
   in trace, value=0. (A block_anchor patch mangled a sibling regex
   `/Type \\/train/` -> fixed back to one backslash.)
3. **USEOBJ196 punitive branch** (tests/scripting/natives/state-readers.test.mjs)
   Old: value 41 `assert.throws(/Unsupported native GetPlayerName/)`. New: the
   branch passes GetPlayerName (returns '') and rolls back at the
   map-dependent GlobalMessage (catalog-only registry has no maps) —
   `assert.throws(/map capability context/)`. Item not removed (rollback intact).

## Verification

- Full suite `node --test tests/`: **349/349 pass, 0 fail** (scratch/n5-full3.log).
- `npm run test:maps`: **2/2 OK** (scratch/n5-maps.log).
- `tools/audit_scripts.mjs`: 2826 collected/lexed/parsed, 0 diagnostics,
  nativeUsed 145, **nativeImplemented 92 (87+5), nativeUnsupported 53 (58-5)**
  (scratch/n5-audit.log).
- `tools/exercise_scripts.mjs`: 52 scenarios, 31 unchanged sources, 40
  gateContinue, 12 gateStop (scratch/n5-exercise.log).
- Main server PID 41897 `node server.mjs` still HTTP 200 on 8091, untouched;
  no candidate processes.
- Originals + corpus byte-for-byte unchanged (SHA256 provenance enforced on
  script-library load; suite passes).

## Remaining unsupported backlog (53), by call-site count

SpawnMonster 189, SpawnObject 188, SetPlayerSprite 176, SetPlayerGuild 148,
GetPlayerAccess 112, SetPlayerStatus 99, ResetMap 96, CreateCharacterEffect 85,
GetPlayerGuildRank 53, AttackPlayer 50, ...
