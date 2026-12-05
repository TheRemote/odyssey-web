// Source: modOdyssey2781/2859 (type10 row7),1629/1779. Presentation only.
// Travel predicts pixels from explicit acknowledged position/time; only the
// server can stop/hit. Network delay may briefly overdraw a wall, never damage it.
const PROJECTILES = {
  1: {sprite: 19, dir: [6, 2, 4, 0]},
  2: {sprite: 1, frames: 8},
  3: {sprite: 15, spin: 2},
  4: {sprite: 17, frames: 6},
  5: {sprite: 14, spin: 4},
  6: {sprite: 13, spin: 4},
  7: {sprite: 9, frames: 7},
  8: {sprite: 2, frames: 8},
  9: {sprite: 3, frames: 8},
  10: {sprite: 7, frames: 7},
  11: {sprite: 4, frames: 4},
  12: {sprite: 30, frames: 8},
  13: {sprite: 35, frames: 5},
  14: {sprite: 12, frames: 7},
  15: {sprite: 20, frames: 7},
  16: {sprite: 22, frames: 8},
  17: {sprite: 23, frames: 8},
  18: {sprite: 24, frames: 5},
  19: {sprite: 37, frames: 8},
  20: {sprite: 38, frames: 6},
  21: {sprite: 53, frames: 8},
  22: {sprite: 44, frames: 8},
  23: {sprite: 48, frames: 8},
  24: {sprite: 6, frames: 7},
};
export function sampleEffect(effect, now) {
  if (
    !effect ||
    typeof effect.id !== 'string' ||
    !Number.isFinite(now) ||
    !Number.isFinite(effect.at) ||
    !Number.isInteger(effect.direction) ||
    effect.direction < 0 ||
    effect.direction > 3 ||
    !['travel', 'impact'].includes(effect.phase) ||
    ![effect.x, effect.y].every(n => Number.isInteger(n) && n >= 0 && n <= 65535 * 32)
  )
    return null;
  const ticks = Math.floor(Math.max(0, now - effect.at) / 26),
    impact = effect.phase === 'impact';
  if ((impact && ticks > 7) || (!impact && ticks > 55)) return null;
  const [dx, dy] = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ][effect.direction];
  const x = impact ? effect.x : Math.max(0, effect.x + dx * ticks * 8);
  const y = impact ? effect.y : Math.max(0, effect.y + dy * ticks * 8);
  // DirectXClient/modOdyssey.bas CreateProjectile: type -> effects.rsc sprite row and frames.
  const look = PROJECTILES[effect.type ?? 10] ?? PROJECTILES[10];
  if ((effect.type ?? 10) !== 10 && impact) return null;
  let frame = 0;
  if (impact) frame = ticks;
  else if (look.dir) frame = look.dir[effect.direction];
  else if (look.spin) frame = ticks % look.spin;
  else if ((effect.type ?? 10) !== 10 && look.frames) frame = ticks % (look.frames + 1);
  return {
    id: effect.id,
    frame,
    source: {x: frame * 32, y: (look.sprite - 1) * 32, width: 32, height: 32},
    destination: {x, y: y - 16, width: 32, height: 32},
  };
}
export function drawEffect(ctx, sheet, effect, now) {
  const sample = sampleEffect(effect, now);
  if (!sample || !sheet || sheet.width < 256 || sheet.height < 224) return false;
  const a = sample.source,
    b = sample.destination;
  ctx.drawImage(sheet, a.x, a.y, a.width, a.height, b.x, b.y, b.width, b.height);
  return true;
}
