# Spawn/identity five-native checkpoint

## Delivered (bounded interpreter bindings, not live gameplay rollout)

Exactly five new bindings: SpawnMonster, SpawnObject, SetPlayerSprite,
SetPlayerGuild, GetPlayerAccess. Each received a separate interpreter RED
(Unsupported native) then GREEN cycle in the foreground. RED logs:
`~/.hermes/cache/scratch/spawn5-<Name>-red.log`.

Source provenance (read-only OdysseyClassic-master):
- mbsc.inc slots 98/71/57/76/5 respectively; FunctionTable entries in
  Server/modScript.bas 2033/2001/1982/2010/1915 agree.
- SpawnMonster: modScript 575–593, SpawnMapMonster modServer 1552–1564.
  First vacant native slot, definition HP, random direction floor(Rnd*4),
  no target, zero move/attack timers. Explicit coordinates may overlap players,
  monsters or blocked tiles as in source; no invented vacancy check.
- SpawnObject: modScript 612–616, NewMapObject modServer 992–1025,
  FreeMapObj 213–228. Source success returns Boolean True as LONG -1,
  not slot index or 1. Existing GroundItems handles real slot allocation,
  values, gear affixes, expiry and pickup-visible identity.
- SetPlayerSprite: modScript 555–574, MaxSprite=643 (modConstants 25).
  Nonzero assigns appearance; zero uses guild sprite if positive, otherwise
  class*2+gender-1. No stat recalculation.
- SetPlayerGuild: modScript 948–974. Changed positive membership uses positive
  new guild sprite; a zero-sprite guild preserves previous appearance.
  Leaving resets class/gender appearance ONLY if old guild sprite was positive.
  Same guild is no change. This native does not update rank or guild rosters.
- GetPlayerAccess: modScript 675–679; reads Byte access from trusted owner
  context, out-of-range player returns zero. Missing/malformed owner access
  explicitly errors, never invents privilege.

## Capabilities and intentional restrictions

- SpawnMonster requires an owned decoded map with an initialized live actor
  collection, a real exported definition and injected deterministic random
  values. Runtime actors remain limited to slots 0–9; original has 0–20.
  Reaching slot 10 throws rather than silently claiming original map-full zero.
  Actor instances are real mutable runtime records, not a spawn trace/mock;
  general AI for arbitrary monster types/maps remains unported.
- SpawnObject reuses GroundItems.drop on owned maps 20/30 only. Supported
  types are 5/6/11 and gear 1/2/3/4/8 with real affix capability; other maps/types
  fail explicitly. Port adaptation: wall-clock expiry and per-session ground
  state, not shared original occupied-map state. No unearned playable grant.
  ground capability is wired into the configured script-library registry using
  hook-policy.objectResetTime and real affix catalog. Native clock/random values
  are transaction-scoped; no shared engine clock/RNG mutation.
- guilds is an optional trusted numeric-key map capability. No guild dataset
  is fabricated for the configured runtime: operations needing guild metadata
  fail without it. Synthetic guild definitions in tests are explicitly test-only.
  No guild management, multiplayer broadcasts or live guild authorization added.
- class/gender sprite reset requires an actual class and supplied gender;
  no default gender is invented. Session sprite/membership effects are runtime
  binding state, not newly rendered or persisted web appearance/account fields.
- Trusted access has no new HTTP input or client-controlled grant path.
- Nothing authorizes new live hooks. No main restart, public assets, original
  source, stored corpus or main session save was edited. No browser rollout or
  restart-persistence claim is made for these interpreter-only additions.

## Tests and execution

`tests/scripting/natives/spawn-identity.test.mjs`: seven groups, including actual
state changes, bounds, missing capabilities, malformed guilds, clock overflow,
RNG exhaustion, bounded actor capacity and later-failure alias-safe rollback.
Configured-registry tests catch missing capability wiring. Unchanged useobj599
creates definition404 at (5,5) in map2111; MAP65_5_1 access0 warps to (68,5,2),
access1 leaves map65 unchanged. A synthetic configured-registry SpawnObject
fixture creates real ground loot; it is not a third unchanged source.

Fresh final gates:
- Node tests 356/356, fail0 (`scratch/spawn5-final-full.log`).
- Map round-trip tests 2/2 (`scratch/spawn5-final-maps.log`).
- Audit: 2826 collected/lexed/parsed, diagnostics0; used145,
  bounded implementations97, unsupported48.
- Exercise: 55 scenarios, 33 unique unchanged sources, Continue43, Stop12;
  2793 sources not behavior-verified. Added useobj599 and MAP65_5_1 contexts
  are marked test-only, not migrated gameplay hooks.
- Native-dependency analysis: 194 corpus rows newly lack unsupported native
  signatures after these five. This is NOT 194 newly working scripts: map,
  guild, account, lifecycle and branch-specific restrictions still apply.
- Main PID41897 remains node server.mjs, HTTP200 on 8091, untouched.

Generated coverage/execution reports were refreshed; original corpus source
hashes are enforced by script-library on load. Full language/game parity remains
outstanding despite all sources parsing and these bounded bindings passing.
