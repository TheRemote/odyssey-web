// Calindori's flood of rock tile 223 is cleared (tools/stray_rocks.mjs); the few rocks
// used as decoration elsewhere stay.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ROCK,ROCK_MAPS,clearStrayRocks} from '../../tools/stray_rocks.mjs';

const world=JSON.parse(readFileSync(new URL('../../data/game/maps/map_0001.json',import.meta.url)));

test('the Calindori blocks have no stray rocks; other blocks keep theirs',()=>{
  const rocks=c=>c.tiles.reduce((n,t)=>n+t.slice(0,6).filter(v=>v===ROCK).length,0);
  const calindori=world.chunks.filter(c=>ROCK_MAPS.has(c.source));
  assert.equal(calindori.length,ROCK_MAPS.size);
  for(const c of calindori)assert.equal(rocks(c),0,`block ${c.source}`);
  assert.ok(world.chunks.some(c=>!ROCK_MAPS.has(c.source)&&rocks(c)>0),'a decorative rock elsewhere is kept');
});

test('a rock painted as ground becomes the block\'s usual ground',()=>{
  const t=g=>[g,0,ROCK,0,ROCK,0,0,0,0,0,0,0];
  const map={chunks:[{source:1648,tiles:[t(ROCK),t(1530),t(1530),t(770)]},{source:1,tiles:[t(ROCK)]}]};
  assert.equal(clearStrayRocks(map),2+2+2+2+1);
  assert.deepEqual(map.chunks[0].tiles[0],[1530,0,0,0,0,0,0,0,0,0,0,0]);
  assert.deepEqual(map.chunks[1].tiles[0],t(ROCK),'only the listed maps');
});

test('map 1629 has no barrels',async()=>{
  const {BARREL}=await import('../../tools/stray_rocks.mjs');
  const by=new Map(world.chunks.map(c=>[c.source,c]));
  assert.equal(by.get(1629).tiles.filter(t=>t.slice(0,6).includes(BARREL)).length,0);
});
