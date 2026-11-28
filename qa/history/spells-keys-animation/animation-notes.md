# Batch03 animation presentation (unintegrated module)

## Ownership and verification

Only new files owned/written by this slice:
- `public/animation.mjs`
- `tests/rendering/actor-animation.test.mjs`
- `qa/history/spells-keys-animation/animation-notes.md`

Original tree `/home/james/Downloads/OdysseyClassic-master` was read only.
Read current `public/app.mjs`, `public/combat.mjs`, `game/combat.mjs`,
`server.mjs` and `docs/reference/combat-source-notes.md`. No existing client/engine/server file
was edited. No installs. Browser integration belongs to parent.

TDD commands actually run from `/home/james/odyssey-web`:
- RED: `node --test tests/rendering/actor-animation.test.mjs` exited1:
  `ERR_MODULE_NOT_FOUND` for missing `public/animation.mjs`.
- GREEN: same command exited0: **12 tests,12 pass,0 fail**.
- `node --check public/animation.mjs` exited0.

No browser-visible animation is claimed until parent wires requestAnimationFrame,
serves the module, restarts its candidate process and exercises it. Working pure
functions are exercised at timed samples, not a CSS effect or request counter.
This directory has no `.git`; `git status --short` could not supply a diff.

## Audited original anchors

All paths below relative to the original read-only root.

| Source | Established behavior |
|---|---|
| `DirectXClient/modOdyssey.bas:2238-2245,2288-2290,2302-2304` | Main loop samples time, calls CheckKeys/DrawNextFrame, waits for **26ms minimum** per iteration. Not a fixed60fps game. Slow frames can lengthen this period. |
| `DirectXClient/modOdyssey.bas:1258-1270` | Input movement gated until rendered pixels reach target. Normal player step2, shift+energy step4 pixels/draw; privileged step16 is outside this slice. |
| `DirectXClient/modOdyssey.bas:1398-1425` | Remote player advances WalkStep pixels/draw; W toggles each16px; A>0 draws direction*3+2 then decrements. |
| `DirectXClient/modOdyssey.bas:1439-1478` | Local player likewise interpolates pixels and toggles CWalk each16px; CAttack overrides frame only, movement continues; atlas x=(direction*3+frame)*32, y=(sprite-1)*32, destination y=pixelY-16. |
| `DirectXClient/modOdyssey.bas:1481-1524` | Monster step2 or4 when flags bit2/mask4 is runner, same W toggle; A overrides W and decrements per draw. |
| `DirectXClient/modProcess.bas:929-943,957-975` | Spawn snaps pixels to authoritative tile and A=0. Monster move received during pending travel snaps each still-unsettled axis to incoming target. This is not an endless interpolating queue. |
| `DirectXClient/modProcess.bas:979-991` | Explicit monster/player attack packets set A=5. |
| `DirectXClient/modProcess.bas:1011-1043` | Local player hit-monster sets CAttack=6 on hit only. Local miss does NOT set it. Remote player branch sets A=6 even on miss (not implemented here). |
| `DirectXClient/modProcess.bas:1114-1141` | Monster hit-you sets monster A=5 on hit (even damage0); local miss branch has no pose assignment. |
| `Server/modProcess.bas:1774-1792` | Both nonlethal and lethal player hits send opcode44; lethal then sends opcode51. Thus an accepted web attack `kill` is also a source hit-monster pose when the caller knows this request was a player attack. Opcode51 alone does not assign CAttack. |
| `Server/modMonsters.bas:449-484` | Attack scheduling800ms or440ms is separate from pose duration. Successful hit emits opcode50 and explicit opcode41; miss does not emit41. |

At nominal minimum loop period: normal32px travel16 draws/**416ms**;
runner8 draws/**208ms**; local hit-monster6 draws/**156ms**;
monster attack5 draws/**130ms**. These are nominal presentation conversions,
not server cooldowns and not a promise that the original could never run slower.
The module quantizes pixel travel to26ms ticks, uses pre-first-draw pose at t=0,
and expires an attack after its full5/6 nominal periods. This explicit web clock
adapter replaces frame-rate dependence; no source-exact packet/render phase is
claimed. W is retained at rest, not reset on arbitrary polling responses.

## Pure API

```js
import {
  SOURCE_FRAME_MS, movementStep, createMotion, sampleMotion,
  createAttack, sampleActor,
} from './animation.mjs';

const motion = createMotion(previousActor, nextActor, performance.now(), {
  step: movementStep('player'), // or monster,{flags: definition.flags}
  walkFrame: previousWalkPhase,
});
const pose = sampleActor(nextActor, performance.now(), {
  motion, attack, walkFrame: previousWalkPhase,
});
// pose: {x,y,walkFrame,frame,active,source:{x,y,width,height},destination:{...}}
```

Actors use tile `{mapId,x,y,direction,sprite}` and optional stable `instanceId`.
Current monster snapshots omit mapId: adapt using enclosing `state.mapId`.
Exploration player sprite is1, matching current renderer. Invalid source sprite
rows outside1..643 reject (physical spare row644 is not a character). `createMotion`
only accepts same-map single cardinal movement with matching instanceId; turn,
blocked movement, spawn, jump and diagonal/multiple-tile polling skip return null.
Finite times must all use **the same browser monotonic clock**, not server epoch.

`createAttack` takes packet-equivalent kinds `'player-hit-monster'` (6 frames) or
`'monster-attack'` (5). It deliberately does not accept raw response strings;
the caller must establish actor identity and event provenance. Unknown kinds
return null. Motion/attack descriptors are small values; no timers, DOM, mutation,
randomness, networking, damage, particles, lunges, flashes or invented effects.
`sampleMotion` and `sampleActor` return a deterministic pose at any finite time.
Discard stale descriptors on session/map/identity change; do not apply one actor's
motion descriptor to another actor. Retain completed motion or its ending phase
until next actual movement, so polls do not freeze/restart feet mid-stride.

## Exact integration suggestions for parent (not applied)

1. `server.mjs` PUBLIC allowlist, next to `/combat.mjs`:
   ```js
   ['/animation.mjs',['public/animation.mjs','text/javascript; charset=utf-8']],
   ```
   Public bundle is frozen per process (`server.mjs:45-48`); restart candidate.

2. `public/app.mjs` imports: remove `monsterFrame` from combat import and add
   ```js
   import {createMotion, sampleActor, createAttack, movementStep} from './animation.mjs';
   ```
   Replace `walkFrame` singleton at original line22 with renderer-only records
   for player and a Map keyed by monster.instanceId. Record shape
   `{motion:null,attack:null,walkFrame:0}`; do not store these in saved state.

3. At `acceptSnapshot` immediately before `current = data` (original line143),
   compare the PREVIOUS `current` to `data`. Capture `const now=performance.now()`.
   Reset all records on sessionId/mapId change, dead/resurrect/reset or exploration
   jump, and prune missing monsters. Capture old sessionId BEFORE assigning new
   sessionId at original line140. Adapt player as
   `{...state,sprite:1}` and monster as `{...m,mapId:state.mapId}`.
   Only when authoritative tile actually changes, start
   `createMotion(previousActor,nextActor,now,{step:movementStep('player'),walkFrame:record.walkFrame})`.
   For monsters use `movementStep('monster',{flags:0})` for the currently supported
   flags0 definitions. If broadening the supported catalog, carry public definition
   flags explicitly; do not mistake speed or fast-attack mask32 for runner mask4.
   Do NOT overwrite an active/completed record on unchanged polls/turns/blocked
   moves: that restarts or cancels animation. On a discontinuity clear motion.
   For an incoming step while prior motion is still active, avoid a queue:
   source monster packet handler snaps an already-unsettled axis to incoming
   target. Parent can snap that overlapping motion (clear descriptor) rather
   than restart from previous authoritative tile, which would jump backward.
   The pure module intentionally does not mutate/queue/reconcile snapshots.

4. Start player pose in `action` after an actual `/api/combat` attack response:
   ```js
   if (path === '/api/combat' && body.action === 'attack' && data.ok !== false
       && ['hit','kill'].includes(data.event)) {
     playerAnimation.attack = createAttack('player-hit-monster', performance.now());
   }
   ```
   `kill` mapping is grounded by the source opcode44-before51 sequence above.
   Do not animate `miss`, rejected/cooldown requests, or button press before
   acknowledgement. Delete original line286 (`walkFrame = 1 - walkFrame`):
   that toggles only per network response and leaves the player stuck mid-stride.

5. In `render`, take `const now=performance.now()` INSIDE the function (not a
   positional argument: DOM change handlers currently pass Event objects).
   For each actor call `sampleActor(actor,now,record)` and draw exactly:
   ```js
   const p = sampleActor(actor, now, record);
   if (p) {
     const s=p.source, d=p.destination;
     ctx.drawImage(sheets.sprites,s.x,s.y,s.width,s.height,d.x,d.y,d.width,d.height);
     record.walkFrame=p.walkFrame;
     animationActive ||= p.active;
   }
   ```
   Replace existing monster draw at original lines205-208 and player draw212.
   Keep foreground layer order and source row-bounds check. Use player's p.x/y
   for existing location ring, or it will jump to the target before the sprite.
   At render end, schedule canvas redraws while `animationActive`:
   ```js
   // at module scope: let animationRequest=null;
   if (animationActive && animationRequest === null) {
     animationRequest=requestAnimationFrame(() => {
       animationRequest=null;
       render();
     });
   }
   ```
   Keep UI/sidebar rendering outside this loop. Existing snapshot renders start
   it; callback continues it even while networking is busy. Idle actors produce
   no RAF chain. Do not replace with CSS animation or request-driven frame flips.

6. Incoming monster attacks currently cannot be associated reliably with an
   actor: `game/combat.mjs:82-87` reduces events to one result and drops actor IDs;
   `:198,225` emits miss/damaged without identity; `describe:323` omits timers or
   attack serials. Do NOT select an attacker from name, target flag, proximity,
   player HP delta or moveTimer. Parent engine owner should attach a stable
   `instanceId` and an attack event serial to an explicit successful source41/50
   equivalent event, and preserve multiple events rather than the current
   reduction if claiming all inbound attacks. Consume each new serial once:
   ```js
   monsterAnimations.get(event.instanceId).attack =
     createAttack('monster-attack', performance.now());
   ```
   Replaying a snapshot must not continually reset the pose. Source miss does
   not set this monster pose. Without that contract, report incoming attack
   presentation unintegrated rather than invent attribution. The module's
   five-frame path is already tested; engine/event plumbing is not owned here.

Browser acceptance for parent: check actual sprite destination changes between
26ms samples during one acknowledged walk, frame1 at half-tile then0 at arrival,
frame2 during hit and expiry back to idle, independent monster movement by stable
instance, no fake travel on blocked steps/warps, and no lingering RAF once idle.
Server movement cooldown90ms/web request spacing115ms and600ms polling differ from
source animation timings; do not silently shorten416ms walk to those values and
call that parity. Serial input gating and richer event delivery are integration
choices beyond this exclusively-owned module.
