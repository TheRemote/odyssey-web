# Odyssey Classic web port roadmap

> Historical snapshot retained during directory cleanup. Counts, process IDs and implementation status below describe earlier checkpoints, not current acceptance. See the root README and ROADMAP for current status. Paths have been updated; technical history is retained.

Original source is in `/home/james/Downloads/OdysseyClassic-master`.
This port is an incremental reimplementation, not a wrapper around a running
VB6 server. The original database/source files must remain unchanged.

## Current priority: syntax-compatible scripting port

The user requires original scripting syntax compatibility and a true port.
Existing source-pinned per-hook translations are temporary reimplementations,
NOT a port of the scripting language. Pause unrelated feature batches and
prioritize a generic language runtime/native game API with unchanged-original-
script compatibility tests. Do not substitute another gameplay feature for
missing scripting compatibility. See docs/scripting/compatibility-requirements.md for the
architecture correction, discovery gates and acceptance criteria.

## Latest native checkpoint — destruction and sprite read

Added DestroyObject and GetPlayerSprite. Fresh Node379/379, maps2/2;
audit106/145 bounded bindings,39 unsupported,2826 parsed/0 diagnostics.
Exercise64 scenarios/39 unchanged sources;2787 not behavior-verified. Erase
removes represented owned static/dynamic ground slots without rewards, map
mutation or identity reuse; remote/ambiguous context fails. Sprite getter reads
signed Integer storage independently from setter bounds and errors on missing
metadata. Added original PARTMAP305 reset/unchanged branch assertions with flag,
status and appearance rollback. No live hooks, renderer changes or rollout.
Main8091/PID41897 remains untouched and healthy. See
qa/scripting/natives/destruction-sprites-implementation.md and progress JSON.

## Previous native checkpoint — ground lookup and class change

Added GetObjNum and SetPlayerClass. Fresh Node373/373, maps2/2; audit104/145
bounded native bindings,41 unsupported,2826 parsed/0 diagnostics. Exercise62
scenarios/38 unchanged sources;2788 not behavior-verified. Ground lookup uses
owned static/dynamic slots0..79 with preserved collected holes; remote or
ambiguous snapshots fail. Class changes use real stat recalculation and sprite
reset while preserving XP/level/gear. Missing character/appearance context or
unrepresentable equipment fails atomically. Original class-chat callers remain
blocked by the LONG-only shared-Parameter entry adapter versus STRING Main
arguments; no source rewrites or successful class-chat claim. Added getobj443
no-matching-object branch with healing/float/slot-loop assertions; matching-object
removal dependencies remain unsupported. No live rollout; main8091/PID41897
untouched and healthy. See qa/scripting/natives/ground-classes-implementation.md and progress JSON.

## Previous native checkpoint — status and metadata five

Added SetPlayerStatus, GetPlayerGuildRank, GetPlayerStatus, GetGuildHall and
GetPlayerIP. Fresh Node365/365, maps2/2; audit102/145 bounded bindings,43
unsupported,2826 parsed/0 diagnostics. Exercise61 scenarios/37 unchanged
sources;2789 not behavior-verified. Status setter0..100 is distinct from signed
Integer getter storage. Guild rank/hall are Bytes; IP is supplied owner text,
not a host lookup. Missing trusted metadata/guild capabilities fail explicitly.
Four new unchanged-source assertions cover status, actor targeting and actual
timed vault opening/denial. No live hooks, guild/account dataset, rendering,
save-schema expansion or rollout. Higher-ranked reset/effect/PvP dependencies
remain blocked rather than successful no-ops. See
qa/scripting/natives/player-metadata-implementation.md and its progress JSON.
Main8091/PID41897 remains frozen and healthy. Raw regex usage counts include
comments: use the existing lexer for future call-site ranking.

## Previous native checkpoint — spawn/identity five

Source-backed bounded bindings now include SpawnMonster, SpawnObject,
SetPlayerSprite, SetPlayerGuild and GetPlayerAccess. Audit:97/145 corpus-used
bindings registered,48 unsupported;2826 sources parsed,0 diagnostics. Fresh
Node356/356 and maps2/2. Exercise55 scenarios/33 unchanged sources;2793 not
behavior-verified. Actor slots0–9, owned ground maps20/30, trusted access and
required guild/class/gender metadata remain explicit restrictions. No new live
hooks, account/guild system, rendered sprite integration or main rollout.
See qa/scripting/natives/spawning-identity-implementation.md and its progress JSON.
Main8091/PID41897 remains frozen and healthy. Older checkpoints below are historical.

## Current foreground compatibility checkpoint

After batch08 recovery, foreground work added Abs, Divide, GetPlayerLevel,
GetPlayerClass, five state/string readers, then GetObjectName/GetObjectType,
GetPlayerAgility/GetPlayerStrength and SetPlayerDirection, followed by the five
world-stat getters Endurance/Intelligence/Concentration/Wisdom/Constitution,
then20 map/tile/monster/catalog/modifier/stat/damage bindings and10 target/string/
numeric/message/float/suffix bindings, then20 state/flags/door/storage/vital/boot
bindings. Registry99 total;83 of145 corpus-used natives implemented,62 explicit
unsupported. Sixteen declared bindings have no stored callers.
Fresh gates336/336 Node,2/2 maps;2826 parsed0 diagnostics.
Reference46 scenarios/27 unchanged sources,2799
not behavior-verified. Sampled sources have explicit branch-only restrictions;
see qa/scripting/natives/durable-state-implementation.md and machine-readable
branchOnlyCoverage. World-stat getters capture verified Byte configuration;
agility remains original constant30. No new live gameplay hooks/rollout from
these native tasks; crevice failed-warp rollback tests are not successful-source coverage.
New modifiers/recalculation/damage have real effects; map actor queries require
owned live context. GetMapIsFriendly/PK preserve original Byte255-vs-True(-1)
comparison quirk. Unchanged useobj608 is reference-tested, not a live hook grant.
Map/global messages remain isolated single-player outputs, not cross-session
broadcast. Val supports decimal-prefix/floor behavior, with radix/type suffixes
explicitly blocked. Original test/monsterdie262/map324_10_5 outputs are reference-
and float-consumer-tested, not newly enabled live map/death hooks.
Player/world flags now have strict optional durable storage with unchanged old-save
reads, malformed-save rejection, save-failure/retry and server-replacement tests.
World flags/player queries remain isolated-world scope, not shared multiplayer.
OpenDoor supports owned primary3/4 timed doors and real movement; arbitrary/floor
attributes and repeated active opens remain explicit restrictions. Source capacity
GetMaxUsers is80, not online count. No new flags/timer/door hooks authorized live.
Work proceeds foreground one concrete task at a time; no background agents.

## Batch08 bounded scripting milestone — historical checkpoint

Batch08 adds genuine TakeObj and CreatePlayerFloatText bindings and migrates
existing SPELL255 (Use Health Pot) from its manual table/program to unchanged
source. Native coverage30/145 implemented,115 explicitly unsupported. Unchanged
reference executions25 scenarios/12 distinct sources,2814 not behavior-verified.
resetpots/useobj477/getobj257 remain test-only contexts, not newly authorized
lifecycle/hooks. Synthetic nested-driver/render fixtures are not corpus coverage.
No saved-schema expansion. Candidate8092 real Sushi pickup/cast and process
replacement automatic resume verified; final gates in qa/history/scripting-food-spell/report.md.
Main8091 remains frozen batch05/PID41897 with NO rollout.

User clarification resolves the former main-drift caveat: the user actively
moves/tests on main, so live save position/hash/timestamp changes are expected,
not evidence of QA interference or failed preservation. QA checks exclusive
candidate PID/cwd/port/SAVE_FILE/origin ownership; never compares or restores
the actively used main save. Historical batch07 observations remain in its
report with an explanatory provenance note.

### Historical batch07 checkpoint

All2826 stored Name/Source pairs validated against fresh raw memo extents; no
numeric ID exists in this table. Generic lexer2826/2826, parser2826/2826; six
former syntax blockers resolved with supplied MBSC compiler C++ evidence
(qa/scripting/mbsc-reference-notes.md). Ten deterministic scenarios execute eight
unchanged sources;28 of145 used native APIs have bounded implementations,117
remain explicit errors. USEOBJ1/GETOBJ7/getobj48/GETOBJ407/USEOBJ56 plus
energyration/ration helpers are migrated in the checkout. Batch07 browser ring
and powder actions, atomic durable-failure rollback and actual candidate restart
automatic resume pass;227/227 Node tests,2/2 map tests.
Main8091 remains frozen batch05; no rollout. Historical live-save changes are
explained by user activity (see clarification above), not a current blocker.
Candidate8092 stopped. See qa/history/scripting-semantics-hooks/report.md and
machine-readable coverage. This is neither full syntax nor behavioral parity.

Batch07 operator work was salvaged unchanged (18 existing compiler-evidenced
regressions). Recovery added nine genuine bounded bindings ranked from the
original126-entry backlog: StrCmp/StrCat/Str/InStr, X/Y/Direction, InvObject and
SetItemSuffix. Next: extend the exact117-native unsupported backlog and further
original helper/hook contexts with stateful reference tests. Non-ASCII ANSI case
mapping and unsupported nonzero modifier effects remain explicit errors.
Timer scheduler remains isolated-deterministic-only; server
timer/lifecycle/multiplayer contexts remain blocked. Do not resume unrelated
gameplay slices or replace compatibility with named translations.

## Completed data foundation

- Exported 1520 maps with correct IDs and complete Memo objects.
- Reversed Jet UTF-16/Windows-1252 transformation and validated zlib checksums.
- Parsed all map fields, six tile layers and attributes; byte-for-byte tests.
- Converted original tile, sprite, object and interface assets to PNG.
- Preserved original broken exit references; see maps-decoded/validation.json.

## Current milestone: browser exploration

Acceptance criteria:
- Real original map tiles and character rendered on a browser canvas.
- Keyboard and touch movement sent to a server-owned state machine.
- Source-grounded collision, map-edge exits, warp tiles, and directional walls.
- Missing map references fail safely instead of teleporting to fabricated maps.
- Searchable map catalog, clearly labeled exploration-only jump.
- Isolated in-memory sessions; no claims of multiplayer or production accounts.
- HTTP and browser verification; private exported accounts/scripts never served.

## Inventory/equipment milestone

Implemented a sanitized catalog of542 objects, source-defined empty starters,
original ground-object spawns, same-tile pickup, stack quantities vs durability,
server-owned inventory and equip/unequip (types1–4,8). Browser pickup/equip/resume
verified; see qa/inventory/inventory-report.md. Original script hooks/random affixes,
separate equipment arrays, map-reset timers and consumables remain unported.

## NPC shops and local-save milestone

Sanitized196 NPCs/421 active offers;304 supported non-scripted, unrestricted
valid offers with runtime level checks. Original dialogue, map-wide exchanges,
quantity/durability, payment-before-reward validation, atomic rejection and
per-session isolation are implemented. Unsupported scripted offers are disabled.
Local atomic saves preserve progress across restart; not original account files
or a production multiplayer database. See qa/shops-saves/shops-saves-report.md.

## Banking and combat-data milestone

Source-grounded gold and item-bank operations now support30 stored slots,
quantity/durability preservation, bank-NPC restrictions, directional item-script
rejection, safe old-save loading and restart persistence. Browser and API verified.
The public bundle is frozen per process to keep candidate edits off the running
build until restart. See qa/banking/banking-report.md.

Exported278 verified monster definitions and audited combat sources. Read
docs/reference/combat-source-notes.md before choosing player stat formulas, spawn timing or
combat targets; import class/world public configuration first.

## Character and Wolf Rat combat slice milestone

One-time class selection (Knight/Mage/Rogue/Cleric) with server-derived stats
using VB6 CInt ties-to-even, byte caps 255, world MaxLevel 80. Derived stats
and live combat are runtime-only: saves persist `{classId, experience}` and
reject `stats`/`combat` keys. Combat slice: Wolf Rat (monster 2) on map 119
only, 50 ms source spawn cadence (250 ms catch-up cap), 850 ms attack
cooldown, range 2 with directional walls, no loot (original roll consumed).
API + browser verified; see qa/combat/combat-report.md.

## Wolf Rat AI milestone

Implemented source-grounded wandering, player-move acquisition, cardinal
pursuit/side-stepping, monster occupancy, hit/miss rolls and retaliation.
440 ms movement and 800 ms attack timers use strict due checks. Lethal
hits share the simplified immediate respawn policy; not full PlayerDied parity.
No-class exploration and unsupported equipped gear do not receive melee damage.
See qa/monster-ai/monster-ai-report.md for exercised scope and remaining deviations.

## Restorative consumables milestone

Type5 restore-HP/mana/energy use is server-owned through the existing inventory
API and Use button. Restores clamp to maxima and remove one physical slot even
when already full, matching the source. USEOBJ hook IDs are privately derived
from script-name metadata; no script source or bytecode is served. Scripted,
harmful and class-restricted consumables reject atomically. See
qa/consumables/consumables-report.md for real pickup/use and restart verification.

## Unattended five-area batch (bounded slices)

1. Content catalog:51 Magic/54 Prefix/36 Suffix accepted definitions; exact SQL
   fields, loader/wire/client mapping, deterministic regeneration and independent
   full-row comparisons. Not spell/affix execution; no additional public routes.
2. Character lifecycle: selected-class gear exclusion masks, plain type1 weapon
   attack/wear/destruction and derived-stat recalculation, server-owned UI and
   save-compatible durability. Other gear/affix combat remains blocked.
3. Combat expansion: map20 Sand Nymph248 reset spawning, move-based notice,
   greedy pursuit, damage/XP and one-slot8/9-coin-or-empty loot,80 ground slots,
   durable identity/expiry/pickup. Map30 remains blocked: fresh case-insensitive
   audit found lowercase MONSTERDIE1 party/rare-drop hook. This substitutes the
   candidate encounter, not a fabricated Troll Scout implementation.
4. NPC parity: literal /bank command with current-map NPC authorization and
   focused real vault controls. No chat/rewards/quest scripting added.
5. Script compatibility: native-format/callback inventory and one source-pinned
   USEOBJ1 tutorial message/Continue translation. Fixed budget, unknown/bounds
   rejection and unchanged denial of present unknown hooks; not a universal VM.

Fresh audit also found lowercase PLAYERDIE and getobj48. Lethal monster hits and
Wine/Sushi pickups now explicitly deny instead of bypassing those present hooks.
Earlier QA describing those routes as script-free is historical, not current.
See qa/history/monsters-consumables-persistence/source-notes.md and qa/history/monsters-consumables-persistence/report.md for verification.

## Batch02 integrated gameplay

Ration hooks now restore genuine original pickup/Use loops; protected normal
single-player death levels1–15 is durable and delayed six seconds with audited
resurrection dependencies; plain armor/helmet/shield mitigate and wear; map30
Troll Scout has full bounded single-player MONSTERDIE1/RareDrop356 plus real
Hatchet drops and persistence. Fifth feature is source-native active regeneration
(HP/mana/energy on2000ms timer), replacing a source-blocked naturally affixed-item
goal: both affix tables lack ID1 and the exact original first-gap generator always
returns0. Supported modifier8–13 lifecycle is integrated/tested but no fabricated
affixed loot is granted or counted. See qa/history/survival-combat/source-notes.md for exact source
anchors and qa/history/survival-combat/report.md for final tests/browser/rollout.

Previous milestone descriptions above are historical; lethal monster/tile damage
now shares the protected policy. Unknown present hooks, legacy flags/party/guild/
artifact/high-level death branches and ring combat still fail closed. No full VM,
multiplayer, original accounts or public deployment.

## Batch03 bounded skills, keys and animation

Source-native class/level skill availability and real controls (no invented
learning/grants); exact SPELL255 priority/HP food casting; SPELL117 Static Tear
with server-owned projectile collision and shared magic kill/XP/loot dependencies;
native type7 matching-key consumption and ten-second session-isolated locked
doors; original timed walking/local-hit sprite animation. See batch03 source
contract/report. Stealth176 is not enabled: timer/flag/appearance dependencies and
level14 acquisition were not replaced with a fake AI invisibility buff. Genuine
key/door gameplay is the explicit fourth-feature substitution.

Strict optional cooldown/door saves preserve old progress; runtime projectiles
discard on restart. Source deviations (atomic no-resource rejection, authoritative
projectiles, wall-clock doors, observed-snapshot animation) remain explicit.

## Batch04 owned drops, offensive rings, Vanish, repairs and effects

Integrated bag drop/recovery with partial stacks and preserved physical durability/
affixes; safely bounded offensive type8 ring stats/wear/destruction; native Rogue1
Vanish175 with real reagent acquisition and pursuit clearing; original RepairAll
gold/durability lifecycle at repair NPCs; original Static Tear LightningBall
effect frames plus explicit launch/cast attribution. Source contracts and actual
acceptance evidence are in qa/history/equipment-repairs-effects/.

Timed character status remains blocked, not silently claimed: Stealth176 has
unported appearance/flag/timer closure and no native AI immunity; unavailable
mask0 restorative/aura rows are not enabled. RepairAll is the substantive adjacent
replacement. Defensive ring Inv(5) corruption and magic-ring wear remain denied;
only reviewed offensive Fenrir56 is enabled, including its pinned USEOBJ suffix
normalization. Freya120's script writes unsupported modifiers255 and stays denied.
GETOBJ407's missing Stop warning fallthrough
is preserved, not misrepresented as an enforced cap. Runtime effects are never
persisted; optional ability deadline is strict absent-only upgrade state.

## Batch05 timed doors, audited Wine purchases and explicit monster attacks

Ordinary primary Att4 doors now use strict ten-second timed closure, shared
ten active key/ordinary slots per map, original background restoration and
per-session wall-clock save adaptation. Secondary Att2 door primary-overwrite
quirk is explicitly unsupported rather than copied into immutable maps.

The requested additional-spell goal is explicitly substituted with a real
audited NPC Wine transaction: original prices/payment/free-slot order plus
pinned EnergyRation five-item gate, unknown hooks denied. Mage14 Void Bolt is
not counted as distinct Static Tear gameplay; Mage7 Telepathy requires other
players; Rogue14 Stealth still needs a wider status/timer closure. No fake buff.

Natural monster hit/miss/death outcomes now carry sanitized stable runtime IDs
and actor/target correlation. Source opcode50 hit-only five-draw original sprite
pose is rendered; misses/HP changes do not imply an attacker. No universal art
or audio invented. Existing melee/cast effects unchanged. See qa/history/doors-trade-monster-events/ for
tests, actual browser pixels, restart/resume, rollback and rollout evidence.

## Subsequent milestones

1. **Content catalog:** validate Objects, Monsters, NPCs, Magic, Prefix and Suffix
   exports against their schemas and VB6 loaders. Preserve descriptions and
   IDs; do not infer column names from values. Re-extract text fields if
   high-level Memo exports are truncated.
2. **Character lifecycle:** races, status effects, full progression beyond
   class/XP, death/respawn and durable saves. Class selection, derived stats
   and XP/level accrual are done (Wolf Rat slice); read
   Server/modDatabase.bas and character creation handlers first.
3. **Combat simulation:** extend beyond Wolf Rat AI and targeting:
   more monsters, drops, pickup, use-item and spells. The slice's
   deterministic engine patterns (injectable clock/RNG, 50 ms cadence) apply.
4. **NPC interaction parity:** extend existing dialogue, shops and bank panel with
   quest/script hooks, class handling and complete original transaction semantics.
   The literal /bank command is now ported; other commands remain unimplemented.
5. **Script compatibility:** inventory original scripts, determine their bytecode
   and native API dependencies, and define sandbox/porting boundary. Never
   execute untrusted original script blobs on the host.
6. **Multiplayer:** authoritative shared map instances, WebSocket snapshots/events,
   player presence, chat, combat synchronization, disconnect cleanup and rate limits.
7. **Accounts and deployment:** modern password hashing and explicit migration
   strategy; never expose legacy account exports or reuse plaintext credentials.
   Add persistence backups, authorization, TLS/reverse proxy and integration tests.
8. **Presentation parity:** animation timing, lighting, weather, MIDI/audio,
   effects, interface and accessibility. Keep exploratory debug controls separate
   from real gameplay permissions.

Each milestone must have runnable tests and an actual exercised build. An
exploration demo must not be described as the complete port.
