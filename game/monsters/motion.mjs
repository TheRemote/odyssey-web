// Monster movement rules shared by the live monster simulation (modMonsters.bas
// MonsterHasNoTarget / MonsterHasTarget chase block, modServer.bas IsVacant).
// `ctx` is opaque here; callers supply occupied(ctx,x,y) for live actors.
// World merge: `map` is a monster area (game/world/map.mjs areas()). The original
// kept monsters on their own map; on a scrolling world they may roam up to LEASH
// tiles outside their area (chasing or wandering), and an idle monster outside its
// area wanders its way back. A plain world map bounds them by its size.
import {tileAt} from '../world/map.mjs';
export const LEASH = 12; // one zone (a zone is 12 tiles across): they follow you into the next zone
const bounds = m =>
  m.world
    ? {
        x1: Math.max(0, m.x1 - LEASH),
        y1: Math.max(0, m.y1 - LEASH),
        x2: Math.min((m.world.width ?? 12) - 1, m.x2 + LEASH),
        y2: Math.min((m.world.height ?? 12) - 1, m.y2 + LEASH),
      }
    : {x1: 0, y1: 0, x2: (m.width ?? 12) - 1, y2: (m.height ?? 12) - 1};
export const leashBounds = m => bounds(m);
const home = m => (m.world ? {x1: m.x1, y1: m.y1, x2: m.x2, y2: m.y2} : bounds(m));
export class MonsterMotion {
  constructor(rng = Math.random) {
    this.rng = rng;
  }
  tile(map, x, y) {
    return tileAt(map, x, y);
  }
  occupied() {
    return false;
  }
  // modServer.bas:301-348 IsVacant: walls/warps/doors/no-monster tiles, dampened
  // lights, att2 mirrors, then live actors.
  isVacant(ctx, map, x, y) {
    const b = bounds(map);
    if (x < b.x1 || y < b.y1 || x > b.x2 || y > b.y2) return false;
    const tile = this.tile(map, x, y);
    if (!tile) return false;
    if ([1, 2, 3, 10, 13, 14, 15, 16].includes(tile.att)) return false;
    if (tile.att === 19 && tile.attData && tile.attData[2] & 1) return false;
    if (tile.att === 20 && tile.attData && tile.attData[3] & 1) return false;
    if ([1, 10, 13, 14, 15, 16].includes(tile.att2)) return false;
    return !this.occupied(ctx, x, y);
  }
  // Directional walls (Att 17): leaving the source tile or entering the target.
  walls(map, x, y, direction) {
    const dirs = [
      [0, -1, 1, 3],
      [0, 1, 2, 0],
      [-1, 0, 4, 6],
      [1, 0, 7, 5],
    ];
    const d = dirs[direction],
      from = this.tile(map, x, y);
    if (!d || !from) return false;
    const to = this.tile(map, x + d[0], y + d[1]);
    return (
      !(from.att === 17 && from.attData[0] & (1 << d[2])) && !(to?.att === 17 && to.attData[0] & (1 << d[3]))
    );
  }
  // Chase move block (modMonsters.bas:275-398): H=1 horizontal-first, H=0
  // vertical-first; side steps only when blocked toward the target, in the
  // source's Rnd<0.5 order.
  aiStep(ctx, map, m, H, I, J) {
    let C = m.x,
      D = m.y,
      E = m.direction;
    const b = bounds(map);
    const vac = (x, y) => this.isVacant(ctx, map, x, y),
      wall = d => this.walls(map, m.x, m.y, d);
    const hStep = d =>
      d === 3 && C < b.x2 && vac(C + 1, D) && wall(3)
        ? ((C += 1), (E = 3), true)
        : d === 2 && C > b.x1 && vac(C - 1, D) && wall(2)
          ? ((C -= 1), (E = 2), true)
          : false;
    const vStep = d =>
      d === 1 && D < b.y2 && vac(C, D + 1) && wall(1)
        ? ((D += 1), (E = 1), true)
        : d === 0 && D > b.y1 && vac(C, D - 1) && wall(0)
          ? ((D -= 1), (E = 0), true)
          : false;
    if (H === 1) {
      if (C < I) hStep(3);
      else if (C > I) hStep(2);
      if (C === m.x && D === m.y) {
        if (D < J) {
          if (!vStep(1)) this.sideStepH(hStep);
        } else if (D > J) {
          if (!vStep(0)) this.sideStepH(hStep);
        }
      }
    } else {
      if (D < J) vStep(1);
      else if (D > J) vStep(0);
      if (C === m.x && D === m.y) {
        if (C < I) {
          if (!hStep(3)) this.sideStepV(vStep);
        } else if (C > I) {
          if (!hStep(2)) this.sideStepV(vStep);
        }
      }
    }
    if (C !== m.x || D !== m.y || E !== m.direction) {
      m.x = C;
      m.y = D;
      m.direction = E;
    }
  }
  // Horizontal side step (316-332 / 293-309): Rnd<0.5 -> left then right.
  sideStepH(h) {
    if (this.rng() < 0.5) {
      if (!h(2)) h(3);
    } else {
      if (!h(3)) h(2);
    }
  }
  // Vertical side step (377-394 / 354-370): Rnd<0.5 -> up then down.
  sideStepV(v) {
    if (this.rng() < 0.5) {
      if (!v(0)) v(1);
    } else {
      if (!v(1)) v(0);
    }
  }
  // MonsterHasNoTarget (modMonsters.bas:45-129): 30% chance per move tick to step
  // one tile in a random direction; a blocked step still re-faces the monster.
  // Outside its area, three steps in four head back toward it (the larger gap first).
  wander(ctx, map, m) {
    if (this.rng() >= 0.3) return;
    const h = home(map),
      gx = m.x < h.x1 ? h.x1 - m.x : m.x > h.x2 ? h.x2 - m.x : 0,
      gy = m.y < h.y1 ? h.y1 - m.y : m.y > h.y2 ? h.y2 - m.y : 0;
    if ((gx || gy) && this.rng() < 0.75)
      m.direction = Math.abs(gx) >= Math.abs(gy) ? (gx > 0 ? 3 : 2) : gy > 0 ? 1 : 0;
    else m.direction = Math.floor(this.rng() * 4);
    const [dx, dy] = [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ][m.direction];
    if (this.walls(map, m.x, m.y, m.direction) && this.isVacant(ctx, map, m.x + dx, m.y + dy)) {
      m.x += dx;
      m.y += dy;
    }
  }
}
