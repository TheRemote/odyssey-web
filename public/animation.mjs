// Pure presentation only: never advance gameplay, infer hits, or mutate snapshots.
// Source anchors are relative to the read-only OdysseyClassic-master tree.
// DirectXClient/modOdyssey.bas:2302: minimum 26ms main-loop period.
export const SOURCE_FRAME_MS = 26;
const TILE = 32;
const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
// World maps (docs/world-merge.md): any tile of the map (the largest is under 300 tiles across).
const tilePosition = actor => actor && integer(actor.x, 0, 65535) && integer(actor.y, 0, 65535);
function time(value) {
  if (!Number.isFinite(value)) throw new RangeError('Animation time must be finite.');
  return value;
}
function phase(value) {
  if (!integer(value, 0, 1)) throw new RangeError('Walk phase must be 0 or 1.');
  return value;
}

// modOdyssey.bas:1264-1268,1486-1514. Access-only step16 is not this slice.
export function movementStep(kind, { running = false, flags = 0 } = {}) {
  if (kind === 'player') return running ? 4 : 2;
  if (kind === 'monster' && integer(flags, 0, 255)) return flags & 4 ? 4 : 2;
  throw new RangeError('Expected player or monster with byte flags.');
}

// Snapshot adapter policy: animate only observed same-map single cardinal steps.
// Teleports/spawns/turns are not walking. Caller owns identity/session reset.
export function createMotion(previous, next, startedAt, { step = 2, walkFrame = 0 } = {}) {
  time(startedAt);
  phase(walkFrame);
  // 16: staff (CWalkStep 16, modOdyssey.bas CheckKeys) cross a tile in two draws.
  if (step !== 2 && step !== 4 && step !== 16) throw new RangeError('Movement step must be 2, 4 or 16 pixels.');
  if (!tilePosition(previous) || !tilePosition(next) || previous.mapId == null
      || previous.mapId !== next.mapId || previous.instanceId !== next.instanceId
      || Math.abs(previous.x - next.x) + Math.abs(previous.y - next.y) !== 1) return null;
  return {
    fromX: previous.x * TILE, fromY: previous.y * TILE,
    toX: next.x * TILE, toY: next.y * TILE,
    startedAt, step, walkFrame,
  };
}

// modOdyssey.bas:1398-1411,1439-1465,1486-1514: the original advanced step
// pixels per 26 ms draw and flipped W at multiples of 16, retaining W when
// stopped. The same speed is sampled continuously here, in fractions of a pixel (the
// renderer snaps to whole screen pixels), so the view moves the same distance every frame
// at any refresh rate instead of alternating 1- and 2-pixel steps; a step still takes 416 ms
// walking, 208 ms running. t=0 is the pre-first-draw pose.
export const motionEnd = motion => motion.startedAt + TILE * SOURCE_FRAME_MS / motion.step;
export function sampleMotion(motion, now) {
  time(now);
  if (!motion) return null;
  const distance = Math.min(TILE, Math.max(0, now - motion.startedAt) * motion.step / SOURCE_FRAME_MS);
  return {
    x: motion.fromX + Math.sign(motion.toX - motion.fromX) * distance,
    y: motion.fromY + Math.sign(motion.toY - motion.fromY) * distance,
    walkFrame: (motion.walkFrame + Math.floor(distance / 16)) % 2,
    moving: distance < TILE,
  };
}

// Original input gate: modOdyssey.bas:1258 permits another step only when
// the pixel position has reached the authoritative tile. Releasing a key must
// not cancel this gate; the shorter HTTP anti-spam deadline is independent.
export function canStartMove(presentation, now) {
  return !sampleMotion(presentation?.motion, now)?.moving;
}

// Deliberately explicit packet-equivalent kinds, NOT raw web response events.
// modProcess.bas:1024-1026 sets CAttack6 only on local player hit-monster.
// :979-983 and :1132 set monster A5; miss branch :1134-1140 does not.
// A web kill/miss/HP delta alone cannot establish the source attack packet.
export function createAttack(kind, startedAt) {
  time(startedAt);
  const frames = kind === 'player-hit-monster' ? 6 : ['monster-attack','player-projectile'].includes(kind) ? 5 : 0;
  return frames ? { startedAt, frames } : null;
}

// Packet50 case0 sets monster A5, including zero damage and lethal hits.
// Case1 miss does not. Receipt timing adapts native network-delivered poses.
export function monsterAttackPose(event, actor, now, seen) {
  if(!event || typeof event.id!=='string' || !/^[0-9a-f-]{36}:[1-9]\d{0,15}$/.test(event.id)
    || seen.has(event.id) || !['hit','death'].includes(event.outcome)
    || event.mapId!==actor?.mapId || event.instanceId!==actor?.instanceId
    || event.monsterId!==actor?.monsterId || !integer(event.damage,0,255)
    || !integer(event.direction,0,3) || event.target?.kind!=='player'
    || !tilePosition(event.target))return null;
  seen.add(event.id);while(seen.size>128)seen.delete(seen.values().next().value);
  return createAttack('monster-attack',now);
}

// modOdyssey.bas:1467-1478,1517-1524: A overrides W but movement continues;
// sprite rows are 1-based, direction*3, destination feet y minus16.
export function sampleActor(actor, now, { motion = null, attack = null, walkFrame = 0 } = {}) {
  time(now);
  phase(walkFrame);
  if (!tilePosition(actor) || !integer(actor.direction, 0, 3) || !integer(actor.sprite, 1, 643)) return null;
  const travel = sampleMotion(motion, now);
  const x = travel?.x ?? actor.x * TILE;
  const y = travel?.y ?? actor.y * TILE;
  const walking = travel?.walkFrame ?? walkFrame;
  const attacking = !!attack && now >= attack.startedAt
    && now - attack.startedAt < attack.frames * SOURCE_FRAME_MS;
  const frame = attacking ? 2 : walking;
  return {
    x, y, walkFrame: walking, frame,
    active: !!travel?.moving || attacking,
    source: { x: (actor.direction * 3 + frame) * TILE, y: (actor.sprite - 1) * TILE, width: TILE, height: TILE },
    destination: { x, y: y - 16, width: TILE, height: TILE },
  };
}
