import test from 'node:test';
import assert from 'node:assert/strict';
import * as rendering from '../../public/combat.mjs';
test('original monster idle frames stride three columns per direction on the shared12-frame sheet',()=>{
 assert.equal(typeof rendering.monsterFrame,'function');
 for(let direction=0;direction<4;direction++)assert.deepEqual(rendering.monsterFrame({sprite:58,direction}),{x:direction*96,y:57*32});
 for(const m of [{sprite:0,direction:0},{sprite:644,direction:0},{sprite:58,direction:4},{sprite:58,direction:'1'}])assert.equal(rendering.monsterFrame(m),null);
});
