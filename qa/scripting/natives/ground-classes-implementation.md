# Ground lookup and class-change pair

## Delivered

Exactly two source-backed bounded bindings: GetObjNum and SetPlayerClass.
Selected from the lexically ranked unsupported backlog (13 active calls each),
after retaining the previously documented reset/effect/PvP/INI blockers.
Both have separate observed Unsupported-native RED then focused GREEN logs:
~/.hermes/cache/scratch/ground-class-{GetObjNum,SetPlayerClass}-red.log.

### GetObjNum

Source: DirectXClient/mbsc.inc slot85; Server/modScript.bas FunctionTable2020
maps85 to GetObjNum, handler45–51. MaxMapObjects79 (modConstants13) means80
slots0..79; out-of-range map/index returns0. Returned value is Object definition
number, never slot/index or quantity.

Port reads actual GroundItems.list state in the owned current decoded map:
original Att7 row-major slots, collected holes, live dynamic loot and wall-clock
expiry. An empty represented slot returns0. It does not compact slot holes.
Map206 source slots0..5 are26,27,36,11,1,9; collecting206:5:4 makes slot4 empty
without renumbering slot5. Native SpawnObject followed by GetObjNum sees the real
new dynamic object; another session sees no such grant. The lookup never mutates
ground state, maps, collected history, RNG or shared clock.

Required capabilities/context: playing owner, decoded map, GroundItems, safe
nonnegative context.now, valid loot and collected-list shape, unambiguous slots.
Unsupported remote maps, missing snapshots/capabilities and static/dynamic slot
collisions error rather than returning invented empty state. Scope inherits
GroundItems' per-session original-static-spawn/wall-clock-expiry approximation;
not general original shared-map/reset lifecycle parity.

### SetPlayerClass

Source: include slot167 (second parameter is literally named Wisdom in include;
its semantic meaning follows the server Class argument). FunctionTable2108 maps
to handler1642–1655: playing player, Class1..NumClasses, set Class, CalculateStats,
class-update packet145, then SetPlayerSprite(Index,0).

Port uses real Characters configuration and pipeline, not one-time
Characters.select (which correctly rejects a second initial selection).
Replaces classId on the existing character; recalculates derived stats/maxima;
clamps current vitals downward only; preserves experience, level, inventory,
quantities, durability and membership. It resets appearance through the existing
real SetPlayerSprite binding: guild sprite if configured, else class/gender.
Repeating the same valid class still performs recalculation/reset as in source.

Requires existing validated character/vitals, actual character configuration,
supported equipment and supplied gender/guild appearance metadata. No invented
experience for unclassed sessions or default gender. Newly class-incompatible
gear is an explicit unsupported-context error with full rollback: the native
handler has no unequip/reject gate, but the bounded Characters engine cannot
represent that state faithfully. This is a documented safety restriction, not
claimed original behavior. Ordinary compatible worn gear remains unchanged.
No new HTTP class-change route or live hook authorization was added.

## Verification and remaining callers

Eight focused test groups cover both implementations, original bounds/holes,
actual spawned objects and expiry, session isolation, malformed/ambiguous state,
class/gender/guild appearance, XP/level/gear preservation, all four classes,
missing capabilities, and later-failure alias-safe rollback of session, character,
state and bag. Both are exercised against the configured script-library registry.

Unchanged getobj443 is exercised only in the no-matching-ground443 branch: heals
12 (native clamp), emits original green float text12, queries indices0..80 and
returns Stop1. The out-of-range index80 returns0 as source specifies. Presence
of443 reaches unsupported GetObjX; its preceding heal/output roll back atomically.
GetObjX/GetObjY/DestroyObject paths remain unsupported, explicitly labeled in
exercise coverage. No complete pickup hook migration or new live grant claimed.

Unchanged MAPSAY3, mapsay2118 and mapsay2100 class-changing chat hooks remain
blocked at the generic entry adapter: execute currently requires six LONG shared
Parameter slots, while Main's second argument is STRING. MAPSAY3 is tested to
error Cannot convert LONG to STRING before any mutation. No original source was
renamed, wrapped, normalized or rewritten to manufacture a successful execution.
SetPlayerClass's real native behavior is verified using explicitly synthetic
interpreter scripts; successful unchanged class-chat behavior is NOT claimed.
A future source-backed typed entry/string-handle bridge is a separate runtime
prerequisite, not a no-op class binding or a new native counted in this pair.

Signature-dependency analysis finds4 newly signature-complete rows:
useobj501, MAPSAY3, mapsay2118, mapsay2100. This is not4 newly working scripts;
STRING entry, arbitrary remote-map and context restrictions remain.

Fresh final commands all exit0:
- Node373/373 pass, fail0.
- Maps2/2 pass, original map round trips preserve bytes.
- Audit2826 collected/lexed/parsed, diagnostics0; nativeUsed145,
  bounded implementations104, explicit unsupported41.
- Exercise62 scenarios,38 distinct unchanged sources, Continue49/Stop13;
  2788 sources not behavior-verified. Added one branch-only getobj443 scenario.
- Main PID41897 node server.mjs remains HTTP200 on8091, untouched.

Logs: ~/.hermes/cache/scratch/ground-class-final-{full,maps,audit,exercise}.log.
Modified engine file: game/script-native-expansion.mjs. Tests and generated QA/
coverage reports updated. Original source/compiler/corpus text, main server entry,
public files and main save were not modified. SHA256 corpus provenance passed
on load. No candidate/browser rollout or new restart-persistence claim.
