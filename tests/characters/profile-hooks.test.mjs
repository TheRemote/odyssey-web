import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SourceCombat} from '../../game/combat/combat.mjs';
import {SourceCharacters} from '../../game/players/characters.mjs';
import {Affixes} from '../../game/items/affixes.mjs';
import {GroundItems} from '../../game/items/ground-rules.mjs';
import {Bank} from '../../game/npcs/bank.mjs';
const load = p => JSON.parse(readFileSync(new URL('../../' + p, import.meta.url))),
  catalog = load('data/game/catalog.json'),
  config = load('data/game/character-config.json'),
  monsters = load('data/game/monsters.json');
function fixture(random = null) {
  let clock = 1000;
  const tile = load('data/source/game/maps/map_0061.json').tiles.find(t => t.att === 0 && t.att2 === 0),
    draws = [0, (tile.x + 0.1) / 12, (tile.y + 0.1) / 12, 0];
  let used = 0;
  const rng = random ?? (() => draws[used++ % 4]),
    affixes = new Affixes(load('data/game/extended-catalog.json')),
    characters = new SourceCharacters(config, catalog, affixes),
    ground = new GroundItems(catalog, {rng, affixes, now: () => clock}),
    maps = new Map(
      [1, 8, 30, 61, 119, 1315, 2117, 677, 355, 226].map(id => [
        id,
        load(`data/source/game/maps/map_${String(id).padStart(4, '0')}.json`),
      ]),
    ),
    bank = new Bank(load('data/game/npcs.json'), catalog, affixes),
    combat = new SourceCombat(monsters, maps, {
      now: () => clock,
      rng,
      characters,
      ground,
      bank,
      maxLevel: 80,
      catalog,
    });
  const session = {
    character: {classId: 1, experience: 0},
    inventory: {capacity: 20, level: 1, items: []},
    gender: 0,
    sprite: 1,
    state: {mapId: 61, x: 5, y: 5, direction: 0},
  };
  characters.apply(session, {initialize: true});
  return {combat, session, maps, ground, characters, setClock: n => (clock = n)};
}

test('inspection preserves unchanged CLICKPLAYER achievement messages and source hash', () => {
  const f = fixture(() => 0.99),
    a = f.session,
    b = structuredClone(a);
  a.name = 'Red Fox';
  b.name = 'Blue Fox';
  b.description = 'A traveler';
  b.flags = {78: 1, 218: 2, 215: 1};
  f.combat.shareWorld({players: () => ({1: a, 2: b}), slot: s => (s === a ? 1 : s === b ? 2 : null)});
  const result = f.combat.inspectPlayer(a, 2);
  assert.equal(result.ok, true);
  assert.equal(result.inspection.description, 'A traveler');
  assert.deepEqual(
    result.inspection.notices.map(m => m.text),
    [
      "Blue Fox is one of Fank's Henchmen!",
      'Blue Fox has ruled over ToF Run 2 times!',
      'Blue Fox has slain the Champ single handed!',
    ],
  );
  assert.ok(
    a.combat.sourceReceipts
      .flat()
      .some(
        r =>
          r.name.toUpperCase() === 'CLICKPLAYER' &&
          r.sourceSha256 === '6f465eecee2ccf240801732c3953104d1d5c3a7e836d847174b1d38538f89f60',
      ),
  );
});
test("CLICKPLAYER casts the targeted click spells (mage telepathy reads the target's weapon)", () => {
  const f = fixture(() => 0.99),
    a = f.session,
    b = structuredClone(a);
  a.name = 'Red Fox';
  b.name = 'Blue Fox';
  f.combat.shareWorld({players: () => ({1: a, 2: b}), slot: s => (s === a ? 1 : 2)});
  a.access = 0;
  b.access = 0;
  a.flags = {94: 1};
  const r = f.combat.inspectPlayer(a, 2);
  assert.equal(r.ok, true);
  assert.ok(
    r.notices.some(n => /^Weapon: /.test(n.text)),
    JSON.stringify(r.notices),
  );
  assert.equal(a.flags?.[94] ?? 0, 0, 'telepathy is spent');
});
