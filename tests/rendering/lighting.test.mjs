import test from 'node:test';
import assert from 'node:assert/strict';
import {Lighting} from '../../public/lighting.mjs';
import {blankMap} from '../../public/world-map.mjs';

// The light map (192x192 cells of 2x2 screen pixels) for a view of `map` at `cam`, outdoors at
// level `outdoor` (0 day .. 255 night). No canvas in Node: the blit is a stub.
function lightMap(map, cam, outdoor) {
  const l = new Lighting();
  l.canvas = {getContext: () => ({putImageData() {}})};
  l.image = {data: new Uint8ClampedArray(192 * 192 * 4)};
  l.draw({save() {}, restore() {}, drawImage() {}, set imageSmoothingEnabled(_v) {}}, map, outdoor, [], cam);
  return l.map;
}
const ALWAYS_DARK = 4;

function cave(width, height) {
  const map = blankMap(1);
  map.width = width;
  map.height = height;
  map.tiles = Array.from({length: width * height}, (_, i) => ({
    ...map.tiles[0],
    x: i % width,
    y: Math.floor(i / width),
  }));
  map.zones = [{...map.zones[0], x1: 0, y1: 0, x2: width - 1, y2: height - 1, flags: ALWAYS_DARK}];
  return map;
}

test("a cave's edge at night is as dark as the rest of it (past the edge is not outdoors)", () => {
  // A deep night outside (230) is darker than a cave (130): the tiles past the map's edge used
  // to count as outdoors and darken the cave's edge in steps a tile wide.
  const m = lightMap(cave(24, 24), {x: 0, y: 0}, 230);
  assert.equal(Math.min(...m), Math.max(...m));
});

test('where a dark zone meets a lit one the light fades smoothly, not in steps a tile wide', () => {
  const map = cave(24, 24);
  map.zones = [
    {...map.zones[0], x1: 0, x2: 11, flags: ALWAYS_DARK},
    {...map.zones[0], id: 2, x1: 12, x2: 23, flags: 0},
  ];
  const m = lightMap(map, {x: 0, y: 0}, 0),
    row = Array.from({length: 192}, (_, x) => m[96 * 192 + x]);
  // Darker on the cave's side, lit on the other, and never a jump between neighbouring cells.
  assert.ok(row[0] < row[191]);
  for (let x = 1; x < 192; x++)
    assert.ok(Math.abs(row[x] - row[x - 1]) <= 3, `cell ${x}: ${row[x - 1]} -> ${row[x]}`);
});

test('a light does not shine through a wall', () => {
  const map = cave(24, 24);
  const at = (x, y) => map.tiles[y * 24 + x];
  // A torch (attribute 19: radius 120 px, brightness 130) at (3, 5); a wall down column 5. Tile 6
  // is within the torch's reach (96 px) but behind the wall.
  Object.assign(at(3, 5), {att: 19, attData: [120, 130, 0, 0]});
  for (let y = 0; y < 24; y++) at(5, y).att = 1;
  const m = lightMap(map, {x: 0, y: 0}, 0),
    cell = (x, y) => m[((y * 32 + 16) >> 1) * 192 + ((x * 32 + 16) >> 1)],
    dark = cell(11, 11);
  assert.ok(cell(4, 5) > dark + 40, 'lit beside the torch');
  assert.ok(cell(5, 5) > dark, 'the wall facing it is lit');
  assert.equal(cell(6, 5), dark, 'dark behind the wall');
});

// A player's light (192, 192: the middle of the view) over a cave whose tiles are given.
function carried(map, cam) {
  const l = new Lighting();
  l.canvas = {getContext: () => ({putImageData() {}})};
  l.image = {data: new Uint8ClampedArray(192 * 192 * 4)};
  l.draw(
    {save() {}, restore() {}, drawImage() {}, set imageSmoothingEnabled(_v) {}},
    map,
    0,
    [{x: 192, y: 192}],
    cam,
  );
  return l.map;
}

test("a torch set in a wall (its wall flag on) stops a player's light like the wall", () => {
  const map = cave(24, 24);
  const at = (x, y) => map.tiles[y * 24 + x];
  // A wall along row 9, one of its tiles a torch with the wall flag (and no light of its own).
  for (let x = 0; x < 24; x++) at(x, 9).att = 1;
  Object.assign(at(10, 9), {att: 19, attData: [0, 0, 1, 0]});
  // The player at (10, 10), just below the torch: the tile beyond it, (10, 8), stays dark.
  const cam = {x: 10 * 32 + 16 - 192, y: 10 * 32 + 16 - 192},
    m = carried(map, cam),
    cell = (x, y) => m[((y * 32 + 16 - cam.y) >> 1) * 192 + ((x * 32 + 16 - cam.x) >> 1)];
  // (within a few levels: a shadow's edge is blended over a tile, as behind any wall)
  assert.ok(
    cell(10, 8) - cell(5, 12) <= 5,
    `dark behind the torch in the wall: ${cell(10, 8)} vs ${cell(5, 12)}`,
  );
});

test("a player's light changes smoothly as they walk past a wall, not with a jump as the step starts", () => {
  const map = cave(24, 24);
  for (let y = 0; y < 9; y++) map.tiles[y * 24 + 10].att = 1;
  const world = px => {
    const cam = {x: Math.round(px * 32 + 16 - 192), y: 9 * 32 + 16 - 192},
      m = carried(map, cam),
      out = new Map();
    for (let y = 0; y < 192; y++)
      for (let x = 0; x < 192; x++) out.set(((cam.y >> 1) + y) * 1000 + (cam.x >> 1) + x, m[y * 192 + x]);
    return out;
  };
  let prev = world(9);
  for (let k = 1; k <= 16; k++) {
    const next = world(9 + k / 16);
    for (const [i, v] of next) if (prev.has(i)) assert.ok(Math.abs(v - prev.get(i)) <= 10, `frame ${k}`);
    prev = next;
  }
});

test('the view moving within a tile near the map edge shows the same light as drawn afresh', () => {
  // The darkness grid was kept by its top-left tile alone; its width changes with the camera's
  // place within a tile, so a grid of another width was read with its rows shifted - the Study in
  // Crendale Keep lit up in the corner at the map's edge, zoomed in, until the light level changed.
  const map = cave(36, 36);
  map.zones = [
    {...map.zones[0], x1: 0, y1: 0, x2: 11, y2: 11, flags: 2},
    {...map.zones[0], id: 2, x1: 0, y1: 12, x2: 11, y2: 23, flags: ALWAYS_DARK},
    {...map.zones[0], id: 3, x1: 12, y1: 0, x2: 35, y2: 35, flags: 0},
  ];
  const ctx = {save() {}, restore() {}, drawImage() {}, set imageSmoothingEnabled(_v) {}},
    l = new Lighting();
  l.canvas = {getContext: () => ({putImageData() {}})};
  l.image = {data: new Uint8ClampedArray(192 * 192 * 4)};
  l.draw(ctx, map, 200, [], {x: 0, y: 260});
  l.draw(ctx, map, 200, [], {x: 16.144, y: 260});
  // (counted, not assert.deepEqual on the arrays: a failing deepEqual of two 36,864-cell arrays
  // builds a diff of both in full - it used up all memory and took the desktop down)
  const fresh = lightMap(map, {x: 16.144, y: 260}, 200);
  let wrong = 0,
    first = -1;
  for (let i = 0; i < fresh.length; i++)
    if (l.map[i] !== fresh[i]) {
      wrong++;
      if (first < 0) first = i;
    }
  assert.equal(wrong, 0, `${wrong} cells differ; first at ${first}: ${l.map[first]} vs ${fresh[first]}`);
});
