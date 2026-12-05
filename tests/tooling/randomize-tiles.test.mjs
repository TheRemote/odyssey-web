// The map editor's Trees button at a block's edge: a trunk on the top row gets its top in the
// block above, and a top on the bottom row matches the trunk below it in the next block.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomizeTiles} from '../../public/randomize-tiles.mjs';

const world = () => {
  const tiles = new Map();
  for (let x = 0; x < 12; x++)
    for (let y = 0; y < 36; y++) tiles.set(`${x},${y}`, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  return {
    at: (x, y) => tiles.get(`${x},${y}`) ?? null,
    set: (x, y, slot, v) => {
      const t = tiles.get(`${x},${y}`);
      if (t) t[slot] = v;
    },
  };
};
const PAIRS = new Map([
  [63, 56],
  [504, 497],
  [693, 686],
  [1505, 1498],
  [1499, 1492],
  [659, 652],
  [673, 666],
  [691, 684],
  [1302, 1295],
  [692, 685],
]);

test("Trees: a trunk on the block's top row gets its matching top in the block above", () => {
  const w = world();
  w.at(3, 12)[2] = 63;
  w.at(3, 11)[4] = 56;
  for (let i = 0; i < 20; i++) {
    randomizeTiles('trees', 0, 1, w.at, w.set);
    assert.equal(w.at(3, 11)[4], PAIRS.get(w.at(3, 12)[2]));
  }
});

test("Trees: a top on the block's bottom row matches the trunk below it in the next block", () => {
  const w = world();
  w.at(5, 24)[2] = 1302;
  w.at(5, 23)[4] = 56; // wrong top over a 1302 trunk
  randomizeTiles('trees', 0, 1, w.at, w.set);
  assert.equal(w.at(5, 23)[4], 1295);
  assert.equal(w.at(5, 24)[2], 1302, "the next block's trunk is left alone");
  const lone = world();
  lone.at(2, 23)[4] = 497;
  randomizeTiles('trees', 0, 1, lone.at, lone.set);
  assert.equal(lone.at(2, 23)[4], 497, 'no trunk below: unchanged');
});

test("Trees: a trunk on the world's top edge sets no top", () => {
  const w = world();
  w.at(1, 0)[2] = 63;
  randomizeTiles('trees', 0, 0, w.at, w.set);
  assert.ok(PAIRS.has(w.at(1, 0)[2]));
});
