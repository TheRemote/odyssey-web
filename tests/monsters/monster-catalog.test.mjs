import {tmpdir} from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const artifact = new URL('../../data/game/monsters.json', import.meta.url);

test('verified monster catalog preserves every schema-mapped source field and ID', () => {
  assert.ok(existsSync(artifact), 'data/game/monsters.json must be exported');
  const catalog = JSON.parse(readFileSync(artifact, 'utf8'));
  const expected = JSON.parse(execFileSync('python', ['-c', `
import csv,json,re
from pathlib import Path
p=Path(${JSON.stringify(root)})
schema=(p/'data/source/schema.sql').read_text()
body=schema.split('CREATE TABLE [Monsters]',1)[1].split(');',1)[0]
cols=[line.split('[',1)[1].split(']',1)[0] for line in body.splitlines() if '[' in line]
rows=list(csv.reader((p/'data/source/tables/Monsters.csv').open(newline='')))
assert len(cols)==20 and all(len(r)==20 for r in rows)
out=[]
for r in rows:
 d=dict(zip(cols,r))
 out.append(dict(id=int(d['Number']),name=d['Name'],description=d['Description'],sprite=int(d['Sprite']),strength=int(d['Strength']),armor=int(d['Armor']),speed=int(d['Speed']),sight=int(d['Sight']),agility=int(d['Agility']),flags=int(d['Flags']),experience=int(d['Experience'] or 0),magicDefense=int(d['MagicDefense'] or 0),version=int(d['Version'] or 0),loot=[dict(slot=i,objectId=int(d['Object'+str(i)]),value=int(d['Value'+str(i)])) for i in range(3)],hp=int(d['HP'])))
print(json.dumps(sorted(out,key=lambda r:r['id'])))
`], { cwd: root, encoding: 'utf8' }));
  assert.equal(catalog.schemaVersion, 1);
  assert.deepEqual(catalog.monsters, expected);
  assert.equal(catalog.monsters.length, 278);
  assert.equal(new Set(catalog.monsters.map(m => m.id)).size, 278);
  assert.equal(catalog.monsters.find(m => m.id === 1).name, 'Troll Scout');
  assert.equal(catalog.monsters.find(m => m.id === 2).hp, 24);
  assert.deepEqual(catalog.monsters.find(m => m.id === 2).loot, [
    { slot: 0, objectId: 0, value: 2 }, { slot: 1, objectId: 0, value: 3 }, { slot: 2, objectId: 0, value: 0 },
  ]);
});

test('exporter --stdout is deterministic, works outside the repo, and exports only public fields', () => {
  const text = execFileSync('python', [fileURLToPath(new URL('../../tools/export_monsters.py', import.meta.url)), '--stdout'],
    { cwd: tmpdir(), encoding: 'utf8' });
  assert.equal(text, readFileSync(artifact, 'utf8'));
  const catalog = JSON.parse(text);
  assert.deepEqual(Object.keys(catalog).sort(), ['limitations', 'monsters', 'schemaVersion', 'source', 'spriteSheet']);
  const fields = ['id', 'name', 'description', 'sprite', 'strength', 'armor', 'speed', 'sight', 'agility', 'flags',
    'experience', 'magicDefense', 'version', 'hp', 'loot'].sort();
  for (const m of catalog.monsters) {
    assert.deepEqual(Object.keys(m).sort(), fields);
    for (const [k, value] of Object.entries(m)) {
      if (!['name', 'description', 'loot'].includes(k)) assert.ok(Number.isInteger(value), `${m.id}.${k}`);
    }
    assert.equal(m.loot.length, 3);
  }
});

test('source sprite indices fit the verified shared 12-frame sheet and loot references resolve', () => {
  const { monsters, spriteSheet } = JSON.parse(readFileSync(artifact, 'utf8'));
  assert.deepEqual(spriteSheet, { asset: 'sprites_rsc.png', cellSize: 32, columns: 12,
    indexBase: 1, framesPerDirection: 3, directions: ['up', 'down', 'left', 'right'] });
  const png = readFileSync(new URL('../../assets/sprites_rsc.png', import.meta.url));
  assert.equal(png.readUInt32BE(16), 384);
  assert.equal(png.readUInt32BE(20), 20896); // 653 rows: the original 644 (MaxSprite 643) and 645-653, NPCs
  // painted into the map tiles, now display sprites (tools/npc_tiles.mjs).
  const objectIds = new Set(JSON.parse(readFileSync(new URL('../../data/game/catalog.json', import.meta.url), 'utf8')).objects.map(o => o.id));
  for (const m of monsters) {
    assert.ok(m.sprite >= 1 && m.sprite <= 643);
    for (const item of m.loot) assert.ok(item.objectId === 0 || objectIds.has(item.objectId));
  }
});

test('real test targets and unresolved map references remain explicit, never renumbered', () => {
  const dir = new URL('../../data/source/game/maps/', import.meta.url);
  const maps = readdirSync(dir).filter(n => /^map_\d+\.json$/.test(n))
    .map(n => JSON.parse(readFileSync(new URL(n, dir), 'utf8')));
  assert.equal(maps.length, 1520);
  const ids = new Set(JSON.parse(readFileSync(artifact, 'utf8')).monsters.map(m => m.id));
  const refs = maps.flatMap(m => m.monsterSpawns.flatMap((s, slot) => s.monster ? [{mapId:m.id, slot, ...s}] : []));
  assert.equal(refs.length, 1599);
  assert.equal(new Set(refs.map(r => r.mapId)).size, 792);
  assert.deepEqual(refs.filter(r => !ids.has(r.monster)).sort((a,b) => a.mapId-b.mapId || a.slot-b.slot), [
    {mapId:2120,slot:0,monster:364,rate:15}, {mapId:2120,slot:3,monster:363,rate:15},
    {mapId:2129,slot:0,monster:364,rate:9},
  ]);
  const map = maps.find(m => m.id === 119);
  assert.equal(map.flags, 0);
  assert.deepEqual(map.monsterSpawns.slice(0, 2), [{monster:2,rate:45}, {monster:2,rate:45}]);
  for (const [x,y] of [[4,4],[5,4]]) {
    const tile = map.tiles.find(t => t.x === x && t.y === y);
    assert.equal(tile.att, 0);
    assert.equal(tile.att2, 0);
  }
});
