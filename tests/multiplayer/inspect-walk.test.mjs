// Clicking a player opens an inspect window: the look answers with their class, level, guild and
// equipped items (the text goes to the window, not chat). Click to walk asks the server for the
// way (the quest guides' router), which crosses doors and warps on long walks.
import test from 'node:test';
import assert from 'node:assert/strict';
import {start,player,settle} from '../helpers/live-world.mjs';

const OBJECT=1; // Rusty Dagger, a weapon

test('looking at a player gives what they wear, and nothing in chat',async t=>{
  const api=await start(t);const a=await player(t,api,'Looker'),b=await player(t,api,'Wearer');
  api.internals.commit(b.id,()=>{b.session.inventory.items.push({slot:21,objectId:OBJECT,quantity:1,equipped:true,value:100,durability:100});Object.assign(b.session.state,{...a.session.state,x:a.session.state.x+1});return {ok:true};});
  await settle(100);const before=a.notices().length;
  const r=await api.post('/api/look',{sessionId:a.id,playerId:api.internals.liveRuntime.slot(b.session)});
  assert.equal(r.data.ok,true,JSON.stringify(r.data));const i=r.data.inspection;
  assert.equal(i.name,'Wearer');assert.ok(i.level>=1);assert.ok(i.className);
  assert.deepEqual(i.equipment.map(e=>e.objectId),[OBJECT]);
  await settle(150);assert.ok(!a.notices().slice(before).some(n=>n.includes('Description')),'the description is in the window, not chat');
});

test('the walk route from Crendale reaches the Draconis Wastes',async t=>{
  const api=await start(t);const pc=await player(t,api,'Walker');
  api.internals.commit(pc.id,()=>{Object.assign(pc.session.state,{mapId:1,x:125,y:89});return {ok:true};});
  const r=await fetch(`${api.origin}/api/walk-route?x=66&y=54`,{headers:{'X-Session-Id':pc.id}}).then(r=>r.json());
  assert.ok(Array.isArray(r.path)&&r.path.length>50,`path ${JSON.stringify(r).slice(0,200)}`);assert.deepEqual(r.path.at(-1),[1,66,54]);
  assert.ok(!r.path.some(([m])=>[186,187,645,1400].includes(m)),'no way through a guild hall');
  const bad=await fetch(`${api.origin}/api/walk-route?x=-1&y=5`,{headers:{'X-Session-Id':pc.id}});assert.equal(bad.status,400);
});
