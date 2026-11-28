# Status and metadata five-native checkpoint

## Scope and selection

Exactly five new source-backed interpreter bindings:
SetPlayerStatus, GetPlayerGuildRank, GetPlayerStatus, GetGuildHall, GetPlayerIP.
Implemented sequentially, one focused RED/GREEN cycle per binding. RED evidence
is in ~/.hermes/cache/scratch/metadata5-<Name>-red.log.

Selection is capability-driven, not a claim that these are the five numerically
highest remaining APIs. ResetMap needs complete map object/timer/reset lifecycle
semantics (modScript 1163–1167 -> modServer 1443 onward); CreateCharacterEffect
needs an actual opcode99 effect consumer/rendering path (modScript 1113–1117);
AttackPlayer delegates to multi-player combat/PK/guild/death behavior (modScript
155–166 -> modCombat 566 onward). ReadIniStr needs a trusted virtual resource
model, not arbitrary host filesystem powers. These remain explicit errors; no
successful no-op bindings were added to pad the requested count.

Ranking correction discovered during this task: raw regex scans include comments
and string literals. Lexically counted active call sites are SetPlayerStatus96,
GetPlayerGuildRank53, GetPlayerStatus47, GetGuildHall31, GetPlayerIP5 (not raw
regex99/53/49/31/29). GetPlayerIP has three actual calling sources, not every
commented anti-mule example. The scratch metadata5-lexical-ranking.mjs uses the
existing lexer, preserving all source bytes. Future ordering must use lexical
calls or AST calls, with explicit capability-based selection/defer reasons.

## Source contracts

Originals strictly read-only: OdysseyClassic-master/DirectXClient/mbsc.inc and
Server/modScript.bas, modArrays.bas. Include signatures and FunctionTable slots
both verified:

- SetPlayerStatus: include99, FunctionTable line2034, handler938–947. Source
  player1..80/status0..100, only modePlaying; store .Status and broadcast91.
  Port validates bounds, owner authority and existing playing-map context, then
  changes only session.status. Out-of-bounds arguments no-op; missing playing
  context and foreign valid player fail explicitly. No new network broadcast,
  live lifecycle hook, invisibility mechanic or saved-schema field is claimed.
- GetPlayerGuildRank: include120, FunctionTable2055, handler1188–1192.
  modArrays161 GuildRank As Byte. Read supplied session.guildRank0..255 as-is;
  do not infer it from guild membership or force it to0 when guild0.
- GetPlayerStatus: include25, FunctionTable1935, handler802–806.
  modArrays148 Status As Integer: signed16-bit -32768..32767. Getter preserves
  that storage range independently from setter0..100. No modePlaying gate is
  invented for this reader.
- GetGuildHall: include40, FunctionTable1958, handler648–652.
  modArrays48 Hall As Byte. Returns supplied trusted guilds.get(id).hall0..255,
  not a map ID. Guild indices outside1..255 return0. An unavailable in-range
  guild/hall errors; no blank guild dataset is fabricated.
- GetPlayerIP: include96 AS STRING, FunctionTable2031, handler358–364
  NewString(Player.IP), modArrays103 IP As String. Reads supplied owner
  session.ip as text without lookup, address normalization or proxy-header
  inference. Empty explicitly supplied strings remain valid. NUL/non-ASCII
  and >4096-character strings retain the existing ANSI/text bounds. Missing or
  non-string metadata errors; no host network or filesystem APIs are exposed.

All player readers return source empty/zero for out-of-range1..80 indices.
In-range foreign players remain explicit authority errors in this isolated
single-player model. Missing status/rank/IP metadata errors instead of invented
zero/empty defaults. No HTTP route is allowed to supply trusted metadata.

The existing guild capability from the previous batch is reused. The configured
script-library registry has NO live guild table, so guild-hall-dependent calls
there correctly fail. Test-only supplied guild definitions are labeled as such.
No export of original accounts/guilds/IP addresses or new public route was added.

## Behavior and tests

Nine groups in tests/scripting/natives/metadata.test.mjs cover all five bindings,
bounds/storage types/strict missing-state checks, independent membership/rank,
configured-registry execution, and transactional rollback including external
session/state/inventory aliases after a preceding real status mutation.

Four unchanged sources receive new behavior assertions:
- carndie: stores status9, value0; no unrelated state changes.
- MAP1_8_1: stores status9 and sprite255 via the real existing sprite binding.
- JOINMAP1: supplied status0 leaves actor0 untargeted, status1 targets the actual
  live actor. This is isolated actor context, not a newly authorized join hook.
- map135_6_5: supplied test-only guild42/hall22/rank2 produces the exact white
  'Only Founders may open this vault.' message; rank3 opens timed door135:6:6
  through11000 with clock1000. Effective tile becomes passable without mutation
  of the shared decoded map. Not a real earned guild membership or browser grant.

No unchanged IP-dependent multiplayer/account script is claimed behavior-verified;
COMMAND3, lottery and mulecheck retain their broader context dependencies.

## Fresh verification

All final commands returned exit0:
- node --test --test-reporter=tap tests/: 365/365 pass, fail0.
- npm run test:maps: 2/2 pass, byte-loss-free map round trips.
- audit: 2826 collected/lexed/parsed, diagnostics0; corpus-used145,
  bounded implementations102, explicit unsupported43.
- exercise: 61 scenarios, 37 distinct unchanged sources, Continue49, Stop12;
  2789 corpus sources not behavior-verified. Added six scenarios across the
  four sources above; testOnlyContexts and branch/context restrictions updated.
- Native-dependency analysis:108 rows newly have no unsupported native signature
  after these five; NOT108 fully working scripts or whole-game compatibility.
- Main PID41897 remains node server.mjs and HTTP200 on8091, untouched.

Logs: ~/.hermes/cache/scratch/metadata5-final-{full,maps,audit,exercise}.log.
Generated audit/execution reports refreshed. Original compiler/server/script
sources and corpus source text were not edited; corpus SHA256 provenance passed
on script-library loading. No main save, server entry point or public asset was
edited. No candidate, browser rollout, live appearance/status persistence or
multiplayer acceptance is claimed.
