// NPCs with no figure (the original had no NPC positions: one NPC served the whole map, so the
// port's spot for it, often the room's middle, is empty floor and its name floats there).
// For each NPC not on a Display sprite tile (attribute 18):
//   1. a character picture painted into the NPC's 12×12 room (tiles 230, 239, 358, 229, 57, 304,
//      359, 876, the bard 228+227) that no other NPC stands on: the NPC moves onto it and the
//      picture becomes its sprite (645-653), as tools/npc_tiles.mjs does for one on its own tile;
//   2. otherwise, unless it has no body by design (voices, the dead) or a live monster of its
//      name nearby is its body (bosses): a sprite on its tile (the nearest plain floor if that is
//      a wall or other attribute): the sprite of a monster with its name, or one for its role
//      (smith, merchant or banker, king, sage, woman; a townsperson otherwise).
// The sprite tile is walled (attribute 2), so a spot is used only if the floor around it stays
// connected without it (an NPC never closes a corridor).
//
//   node tools/npc_figures.mjs --save <sessions.json> [--apply]
// Without --apply it only prints the plan. Running it again changes nothing. Run it with the
// game server stopped (a running server would write over these content edits).
import {createServer} from '../server.mjs';
import {readFileSync} from 'node:fs';
import {tileAt} from '../game/world/map.mjs';

const args = process.argv.slice(2),
  flag = n => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : null;
  };
const saveFile = flag('--save'),
  apply = args.includes('--apply');
if (!saveFile) {
  console.error('Usage: node tools/npc_figures.mjs --save <sessions.json> [--apply]');
  process.exit(2);
}

const SPRITES = [
  [[228, 227], 653],
  [[230], 645],
  [[239], 646],
  [[358], 647],
  [[229], 648],
  [[57], 649],
  [[304], 650],
  [[359], 651],
  [[876], 652],
];
const CHARACTER = new Set(SPRITES.flatMap(([tiles]) => tiles));
const LAYERS = [
  ['ground2', 1],
  ['bg1', 2],
  ['bg2', 3],
  ['fg1', 4],
  ['fg2', 5],
]; // packed tile index
const WALKABLE = new Set([0, 5, 6, 7, 10, 18, 21, 22, 23]);
// No body by design: these stay without a figure (their names are not drawn).
const BODILESS = /^(the voice|faint voice|\?\?\?|you|ghost of .*|spirit .*)$/i;
// A figure for the role in the name (sprites 645-653).
const ROLES = [
  [/smith|repair|arms|armou?r|forge/i, 645],
  [/bank|merchant|trad|store|shop|pots|tanner|chef|baker|dealer|bazar/i, 646],
  [/witch|woman|grandma|granny|lady|queen|mas margana/i, 651],
  [/king|lord|chief|elder|captain/i, 648],
  [/sage|wizard|mystic|hermit|monk|oracle|scholar|druid|voice/i, 649],
];
const TOWNSPERSON = 647;

const server = await createServer({joinGame: false, exposeInternals: true, saveFile});
const {maps} = server.internals;
const npcs = new Map(
  JSON.parse(readFileSync(new URL('../data/game/npcs.json', import.meta.url), 'utf8')).npcs.map(n => [
    n.id,
    n,
  ]),
);
const monsters = JSON.parse(
  readFileSync(new URL('../data/game/monsters.json', import.meta.url), 'utf8'),
).monsters;
const norm = t =>
  String(t ?? '')
    .toLowerCase()
    .trim();
const monsterByName = new Map();
for (const m of monsters)
  if (m.sprite > 0 && !monsterByName.has(norm(m.name))) monsterByName.set(norm(m.name), m);

// Warp landing spots (warp tiles' destinations, PlayerWarp in any script): a figure there would
// wall in whoever arrives, so figures keep off them, and one already there moves off.
const landings = new Set();
for (const [, m] of maps)
  for (const t of m.tiles ?? [])
    if (t && t.att === 2)
      landings.add(`${t.attData[0] * 256 + t.attData[1]}:${t.attData[2]}:${t.attData[3]}`);
for (const [, r] of server.internals.scriptRows())
  for (const w of String(r.source ?? '').matchAll(
    /PlayerWarp\s*\(\s*\w+\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/gi,
  ))
    landings.add(`${w[1]}:${w[2]}:${w[3]}`);
let changedMaps = 0,
  problems = 0;
const tally = {moved: 0, named: 0, role: 0, skipped: 0, unlanded: 0};
for (const [mapId, map] of maps) {
  const record = server.internals.packMap(mapId),
    changed = new Map(),
    walled = new Set();
  const packed = (x, y) => {
    const key = `${Math.floor(x / 12)},${Math.floor(y / 12)}`,
      c = record.chunks.find(c => `${c.x},${c.y}` === key);
    return c ? {c, i: (y % 12) * 12 + (x % 12)} : null;
  };
  const taken = () => new Set((record.npcs ?? []).map(n => `${n.x},${n.y}`));
  const open = (x, y) => {
    if (walled.has(`${x},${y}`)) return false;
    const t = tileAt(map, x, y);
    return !!t && WALKABLE.has(t.att) && WALKABLE.has(t.att2);
  };
  // Walling (x, y) keeps its open neighbours connected to one another (searched within 40 tiles).
  const keepsWay = (x, y) => {
    const near = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]
      .map(([dx, dy]) => [x + dx, y + dy])
      .filter(([a, b]) => open(a, b));
    if (near.length < 2) return true;
    const seen = new Set([`${x},${y}`, `${near[0][0]},${near[0][1]}`]),
      queue = [near[0]];
    for (let q = 0; q < queue.length; q++) {
      const [a, b] = queue[q];
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = a + dx,
          ny = b + dy,
          k = `${nx},${ny}`;
        if (seen.has(k) || Math.abs(nx - x) > 40 || Math.abs(ny - y) > 40 || !open(nx, ny)) continue;
        seen.add(k);
        queue.push([nx, ny]);
      }
    }
    return near.every(([a, b]) => seen.has(`${a},${b}`));
  };
  const put = (x, y, sprite, onTile) => {
    const p = packed(x, y),
      t = p.c.tiles[p.i];
    for (const [, i] of LAYERS) if (CHARACTER.has(t[i])) t[i] = 0;
    t[6] = 18;
    t[7] = sprite & 255;
    t[8] = sprite >> 8;
    t[9] = 1;
    t[10] = onTile ? 128 : 0;
    t[11] = 1; // facing down; attribute 2: Wall
    changed.set(`${p.c.x},${p.c.y}`, p.c);
    walled.add(`${x},${y}`);
  };
  const landing = (x, y) => landings.has(`${mapId}:${x}:${y}`);
  for (const n of record.npcs ?? []) {
    const here = tileAt(map, n.x, n.y),
      def = npcs.get(n.npc),
      name = def?.name ?? `NPC ${n.npc}`;
    const say = text => console.log(`map ${mapId} (${map.name}): ${name} at (${n.x}, ${n.y}): ${text}`);
    // A figure on a warp landing spot moves to the nearest floor that is not one.
    if (here?.att === 18 && landing(n.x, n.y)) {
      const used = taken();
      used.delete(`${n.x},${n.y}`);
      let spot = null;
      for (let r = 1; r <= 6 && !spot; r++)
        for (let dy = -r; dy <= r && !spot; dy++)
          for (let dx = -r; dx <= r && !spot; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const x = n.x + dx,
              y = n.y + dy,
              t = tileAt(map, x, y);
            if (
              t &&
              [0, 6, 10].includes(t.att) &&
              [0, 6, 10].includes(t.att2) &&
              !used.has(`${x},${y}`) &&
              !walled.has(`${x},${y}`) &&
              !landing(x, y) &&
              keepsWay(x, y)
            )
              spot = {x, y};
          }
      if (!spot) {
        say('on a warp landing spot, and no floor nearby to move to');
        problems++;
        continue;
      }
      const from = packed(n.x, n.y),
        ft = from.c.tiles[from.i],
        keep = ft.slice(6, 12);
      ft[6] = 0;
      ft[7] = 0;
      ft[8] = 0;
      ft[9] = 0;
      ft[10] = 0;
      ft[11] = 0;
      changed.set(`${from.c.x},${from.c.y}`, from.c);
      const to = packed(spot.x, spot.y),
        tt = to.c.tiles[to.i];
      for (let k = 0; k < 6; k++) tt[6 + k] = keep[k];
      changed.set(`${to.c.x},${to.c.y}`, to.c);
      walled.add(`${spot.x},${spot.y}`);
      say(`was on a warp landing spot; moved to (${spot.x}, ${spot.y})`);
      n.x = spot.x;
      n.y = spot.y;
      tally.unlanded++;
      continue;
    }
    if (!here || here.att === 18 || walled.has(`${n.x},${n.y}`)) continue;
    // 1. A character picture in the NPC's room, its own tile first, then the nearest.
    const zx = Math.floor(n.x / 12) * 12,
      zy = Math.floor(n.y / 12) * 12,
      others = taken();
    others.delete(`${n.x},${n.y}`);
    const pictures = [];
    for (let y = zy; y < zy + 12; y++)
      for (let x = zx; x < zx + 12; x++) {
        const t = tileAt(map, x, y);
        if (!t || others.has(`${x},${y}`) || walled.has(`${x},${y}`)) continue;
        const present = LAYERS.filter(([k]) => CHARACTER.has(t[k])).map(([k]) => t[k]);
        if (!present.length) continue;
        if (![0, 1, 6, 10].includes(t.att) || ![0, 1].includes(t.att2)) continue;
        pictures.push({x, y, present, d: Math.hypot(x - n.x, y - n.y)});
      }
    pictures.sort((a, b) => a.d - b.d);
    const pic = pictures.find(p => p.d === 0 || tileAt(map, p.x, p.y).att === 1 || keepsWay(p.x, p.y));
    if (pic) {
      const match =
        SPRITES.find(([tiles]) => tiles.every(v => pic.present.includes(v))) ??
        SPRITES.find(([tiles]) => tiles.some(v => pic.present.includes(v)));
      put(pic.x, pic.y, match[1], true);
      say(`onto its picture at (${pic.x}, ${pic.y}): tile ${pic.present.join('+')} → sprite ${match[1]}`);
      n.x = pic.x;
      n.y = pic.y;
      tally.moved++;
      continue;
    }
    // 2. No picture: a sprite, unless it has no body or a live monster of its name is its body.
    if (BODILESS.test(name)) {
      say('no body by design; left without a figure');
      tally.skipped++;
      continue;
    }
    const body = (record.spawns ?? []).some(a => {
      const d = Math.max(0, a.x1 - n.x, n.x - a.x2) + Math.max(0, a.y1 - n.y, n.y - a.y2);
      return (
        d <= 3 &&
        a.monsters.some(s => s.monster && norm(monsters.find(m => m.id === s.monster)?.name) === norm(name))
      );
    });
    if (body) {
      say('a live monster of its name is its body; left as it is');
      tally.skipped++;
      continue;
    }
    const monster = monsterByName.get(norm(name)),
      role = ROLES.find(([re]) => re.test(name))?.[1] ?? TOWNSPERSON;
    const sprite = monster?.sprite ?? role,
      onTile = !monster;
    let spot = null;
    const used = taken();
    used.delete(`${n.x},${n.y}`);
    for (let r = 0; r <= 6 && !spot; r++)
      for (let dy = -r; dy <= r && !spot; dy++)
        for (let dx = -r; dx <= r && !spot; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = n.x + dx,
            y = n.y + dy,
            t = tileAt(map, x, y);
          if (
            t &&
            [0, 6, 10].includes(t.att) &&
            [0, 6, 10].includes(t.att2) &&
            !used.has(`${x},${y}`) &&
            !walled.has(`${x},${y}`) &&
            !landing(x, y) &&
            keepsWay(x, y)
          )
            spot = {x, y};
        }
    if (!spot) {
      say('no floor tile for a figure nearby; left as it is');
      problems++;
      continue;
    }
    put(spot.x, spot.y, sprite, onTile);
    say(
      `${monster ? `the ${monster.name} monster's sprite` : `role sprite`} ${sprite} at (${spot.x}, ${spot.y})${spot.x !== n.x || spot.y !== n.y ? ' (moved to floor)' : ''}`,
    );
    n.x = spot.x;
    n.y = spot.y;
    monster ? tally.named++ : tally.role++;
  }
  if (!changed.size) continue;
  changedMaps++;
  if (apply) {
    try {
      const {applied} = server.internals.saveContent('maps', mapId, {
        id: mapId,
        name: record.name,
        width: record.width,
        height: record.height,
        zones: record.zones,
        npcs: record.npcs,
        spawns: record.spawns,
        edges: record.edges,
        chunks: [...changed.values()],
      });
      console.log(`  saved map ${mapId} (${applied})`);
    } catch (error) {
      console.log(`  map ${mapId} NOT saved: ${error.message}`);
      problems++;
    }
  }
}
console.log(
  `${changedMaps} map(s) ${apply ? 'changed' : 'to change'}: ${tally.moved} onto their picture, ${tally.named} with their monster's sprite, ${tally.role} with a role sprite, ${tally.unlanded} moved off a warp landing, ${tally.skipped} left without a figure${problems ? `, ${problems} problem(s)` : ''}.${apply ? '' : ' Dry run: nothing saved (add --apply).'}`,
);
process.exit(problems ? 1 : 0);
