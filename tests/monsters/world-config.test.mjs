import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
test('monster world configuration exports actual resurrection starts, guild dataset and hall locations',()=>{
 const result=JSON.parse(execFileSync('python',[fileURLToPath(new URL('../../tools/export_monster_world.py',import.meta.url)),'--stdout'],{encoding:'utf8'}));
 assert.equal(result.deathTime,6);assert.equal(result.objectResetTime,300000);assert.equal(result.guilds.length,0);
 assert.deepEqual(result.starts.map(s=>[s.mapId,s.x,s.y]),[[355,5,6],[226,2,4],[8,2,7],[8,9,7]]);assert.equal(result.halls.length,49);assert.deepEqual(result.initialFlags,{});
 assert.ok(Object.values(result.sourceHashes).every(v=>/^[a-f0-9]{64}$/.test(v)));
});
