// tools/calindori_south.mjs: the two missing south-east Calindori blocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {addCalindoriSouth} from '../../tools/calindori_south.mjs';

test('adds blocks 6,18 and 7,18 once, extends the Calindori zones, and is repeatable',()=>{
  const load=()=>JSON.parse(readFileSync(new URL('../../data/game/maps/map_0001.json',import.meta.url)));
  const a=load(),b=load();
  assert.equal(addCalindoriSouth(a),2);assert.equal(addCalindoriSouth(a),0,'a second run does nothing');
  addCalindoriSouth(b);
  const block=(m,x)=>m.chunks.find(c=>c.x===x&&c.y===18);
  assert.deepEqual(block(a,6).tiles,block(b,6).tiles,'the same blocks every time');
  for(const x of [6,7]){
    const t=block(a,x).tiles;assert.equal(t.length,144);
    assert.ok(t.every(v=>v[0]>0),'no black ground');
    assert.ok(t.some(v=>v[6]===16),'trees');
  }
  assert.ok(block(a,7).tiles.slice(0,108).some(v=>v[0]===718&&v[6]===1),'the mountain wall');
  for(const id of [1623,435]){
    assert.equal(a.zones.find(z=>z.id===id).y2,227);assert.equal(a.spawns.find(z=>z.id===id).y2,227);
  }
});
