// World maps: monsters roam up to LEASH tiles outside their area and wander back.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {expandMap, areas, tileAt} from '../../game/world/map.mjs';
import {MonsterMotion, LEASH} from '../../game/monsters/motion.mjs';

const world = expandMap(
  JSON.parse(readFileSync(new URL('../../data/game/maps/map_0001.json', import.meta.url), 'utf8')),
);
const area = areas(world).find(a => a.id === 1); // original map 1: City of Crendale
const outside = m => Math.max(area.x1 - m.x, m.x - area.x2, area.y1 - m.y, m.y - area.y2, 0);
function rng(seed) {
  return () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
}

test('an idle monster outside its area stays within the leash and finds its way back', () => {
  const motion = new MonsterMotion(rng(7));
  // Start on an open tile 8 tiles east of the area.
  let start = null;
  for (let y = area.y1; y <= area.y2 && !start; y++) {
    const x = area.x2 + 8,
      t = tileAt(world, x, y);
    if (t && t.att === 0) start = {x, y};
  }
  assert.ok(start, 'an open tile outside the area');
  const m = {x: start.x, y: start.y, direction: 0};
  let worst = 0,
    back = -1;
  for (let tick = 0; tick < 3000; tick++) {
    motion.wander({}, area, m);
    worst = Math.max(worst, outside(m));
    if (back < 0 && outside(m) === 0) back = tick;
  }
  assert.ok(worst <= LEASH, `never past the leash (${worst})`);
  assert.ok(back >= 0, 'it wandered back into its area');
});

test('a monster wandering from inside its area never strays past the leash', () => {
  const motion = new MonsterMotion(rng(11));
  let start = null;
  for (let y = area.y1; y <= area.y2 && !start; y++)
    for (let x = area.x1; x <= area.x2 && !start; x++) {
      const t = tileAt(world, x, y);
      if (t && t.att === 0) start = {x, y};
    }
  const m = {x: start.x, y: start.y, direction: 0};
  let worst = 0;
  for (let tick = 0; tick < 20000; tick++) {
    motion.wander({}, area, m);
    worst = Math.max(worst, outside(m));
  }
  assert.ok(worst <= LEASH, `stayed within ${LEASH} tiles (${worst})`);
});
