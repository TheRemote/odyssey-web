// The map editor's Trees and Grass buttons (public/inspector.mjs).
// frmMain lblEditMode Case 10 (Trees) and 11 (Grass): the original re-rolled the trees
// and grass of the 12x12 map being edited; here, of the block last clicked. The original
// couldn't reach the next map, so a trunk on the top row kept its old top and a top on the
// bottom row got a random one; here the world is one map, so a trunk's top is set in the block
// above and a bottom-row top matches the trunk below it in the next block.
const TREES = [
  [63, 56],
  [504, 497],
  [693, 686],
  [1505, 1498],
  [1499, 1492],
  [63, 56],
  [659, 652],
  [673, 666],
  [691, 684],
  [1302, 1295],
  [692, 685],
];
const TRUNKS = new Set([63, 504, 693, 1505, 1499, 1302, 1501, 692, 691, 673, 659]),
  TOPS = new Set([56, 497, 686, 1498, 1492]);
const TOP_OF = new Map(TREES),
  ANY_TOP = new Set([...TOPS, ...TREES.map(t => t[1])]); // trunk -> its top; every tree top
// Re-rolls the trees or grass of block (bx, by). packedAt(x, y): the packed tile or null;
// set(x, y, slot, value) writes one layer (slot 0 ground, 2 background 1, 4 foreground 1).
export function randomizeTiles(kind, bx, by, packedAt, set, random = Math.random) {
  for (let a = 0; a < 12; a++)
    for (let b = 0; b < 12; b++) {
      const x = bx * 12 + a,
        y = by * 12 + b,
        t = packedAt(x, y);
      if (!t) continue;
      if (kind === 'trees') {
        if (TRUNKS.has(t[2])) {
          const [trunk, top] = TREES[Math.floor(random() * 11)];
          set(x, y, 2, trunk);
          if (y > 0) set(x, y - 1, 4, top);
        }
        // A top on the bottom row belongs to the trunk below, in the next block (not re-rolled).
        if (b === 11 && ANY_TOP.has(t[4])) {
          const below = packedAt(x, y + 1),
            top = below && TOP_OF.get(below[2]);
          if (top) set(x, y, 4, top);
        }
      } else if (t[0] === 33 || (t[0] > 567 && t[0] < 596))
        set(
          x,
          y,
          0,
          Math.floor(random() * 5) !== 4 ? 568 + Math.floor(random() * 18) : 586 + Math.floor(random() * 10),
        );
    }
}
