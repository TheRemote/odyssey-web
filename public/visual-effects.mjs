// Script-driven effects (CreateTileEffect / CreateCharacterEffect / CreateMonsterEffect).
// Timing follows DirectXClient/modOdyssey.bas DrawNextFrame: the frame advances every
// `speed` ms up to TotalFrames, then repeats LoopCount more times; monster effects
// first travel 8px per 26ms frame from the caster to the target.
export class VisualEffects {
  constructor() {
    this.items = [];
    this.seen = new Set();
    this.mapId = null;
  }
  accept(effects, mapId, now) {
    if (mapId !== this.mapId) {
      this.items = [];
      this.mapId = mapId;
    }
    for (const e of effects ?? []) {
      if (
        !e ||
        typeof e.id !== 'string' ||
        this.seen.has(e.id) ||
        e.mapId !== mapId ||
        !['tile', 'character', 'monster', 'player'].includes(e.kind)
      )
        continue;
      if (
        ![e.sprite, e.totalFrames].every(v => Number.isInteger(v) && v >= 0 && v <= 255) ||
        !Number.isInteger(e.speed) ||
        e.sprite < 1
      )
        continue;
      this.seen.add(e.id);
      if (this.seen.size > 500) this.seen = new Set([...this.seen].slice(-200));
      this.items.push({...e, start: now, x: (e.x ?? 0) * 32, y: (e.y ?? 0) * 32});
      if (this.items.length > 40) this.items.shift();
    }
  }
  // position(kind,target) → {x,y} pixel position of a player slot or monster index, or null.
  draw(ctx, sheet, now, position, onEnd = () => {}) {
    const speed = e => Math.max(1, e.speed);
    this.items = this.items.filter(e => {
      let x = e.x,
        y = e.y,
        elapsed = now - e.start;
      if (e.kind === 'character') {
        const p = position('player', e.player);
        if (!p) return false;
        ({x, y} = p);
      }
      if (e.kind === 'monster' || e.kind === 'player') {
        const target = e.kind === 'player' ? position('player', e.player) : position('monster', e.index);
        if (!target) return false;
        const steps = Math.floor(elapsed / 26),
          dx = target.x - e.x,
          dy = target.y - e.y,
          travel = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 8);
        if (steps < travel) {
          x = e.x + Math.sign(dx) * Math.min(Math.abs(dx), steps * 8);
          y = e.y + Math.sign(dy) * Math.min(Math.abs(dy), steps * 8);
          elapsed = 0;
        } else {
          x = target.x;
          y = target.y;
          elapsed -= travel * 26;
        }
      }
      const perLoop = (e.totalFrames + 1) * speed(e),
        loops = (e.kind === 'monster' || e.kind === 'player' ? 0 : (e.loopCount ?? 0)) + 1;
      if (elapsed >= perLoop * loops) {
        if (e.endSound > 0) onEnd(e.endSound);
        return false;
      }
      const frame = Math.floor((elapsed % perLoop) / speed(e));
      if ((e.sprite - 1) * 32 + 32 <= sheet.height)
        ctx.drawImage(sheet, frame * 32, (e.sprite - 1) * 32, 32, 32, x, y - 16, 32, 32);
      return true;
    });
  }
}
