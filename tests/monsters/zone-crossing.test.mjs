// World maps: monsters chase across area borders (up to their leash) and the Double
// Monsters flag fills the odd spawn slots, set on a spawn area or on the zone over it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {start,player,settle} from '../helpers/live-world.mjs';
import {readFileSync} from 'node:fs';
import {expandMap,areas,tileAt} from '../../game/world/map.mjs';
import {MonsterSimulation} from '../../game/monsters/simulation.mjs';
import {LEASH} from '../../game/monsters/motion.mjs';

const monsters=JSON.parse(readFileSync(new URL('../../data/game/monsters.json',import.meta.url),'utf8'));
const plain=monsters.monsters.find(m=>!(m.flags&(1|2|8|64))&&m.sight>=4); // ordinary: no guard/supersight/friendly/hunter

test('a chasing monster follows a player across an area border, and gives up past its leash',async t=>{
  const api=await start(t);const a=await player(t,api,'Chased');
  const {commit,combatEngine:engine,maps,liveRuntime}=api.internals;
  const world=maps.get(1);
  // Two areas side by side with an open row across their border.
  let spot=null;
  for(const A of areas(world)){if(spot)break;const B=areas(world).find(b=>b.x1===A.x2+1&&b.y1===A.y1);if(!B)continue;
    for(let y=A.y1+1;y<A.y2&&!spot;y++){const row=[-3,-2,-1,0,1,2,3].map(d=>tileAt(world,A.x2+d,y));if(row.every(t=>t&&t.att===0&&t.att2===0))spot={A,B,y};}}
  assert.ok(spot,'two neighbouring areas with an open border row');
  const {A,B,y}=spot;
  commit(a.id,()=>{Object.assign(a.session.state,{mapId:1,x:A.x2,y,direction:3,hp:5000,maxHp:5000});return {ok:true};});
  await settle(300);
  const slot=liveRuntime.slot(a.session),state=engine.shared.maps[A.id];
  commit(a.id,()=>{engine.simulation.spawn(A,engine.shared.maps[A.id],20,plain.id,A.x2-3,y);const m=engine.shared.maps[A.id].monsters.find(m=>m.index===20);m.target=slot;m.targetIsMonster=false;return {ok:true};});
  const monster=()=>engine.shared.maps[A.id].monsters.find(m=>m.index===20);
  // Step across the border into area B.
  for(const _ of [1,2])assert.equal((await api.post('/api/move',{sessionId:a.id,direction:'right'})).status,200),await settle(150);
  assert.ok(a.session.state.x>A.x2,'the player is in the next area');
  await settle(1500);
  assert.equal(monster()?.target,slot,'the monster still chases after the player changed areas');
  assert.ok(monster().x>A.x2-3,'and it came after them');
  // Far beyond the monster's leash (same world map): it gives up.
  commit(a.id,()=>{Object.assign(a.session.state,{x:A.x2+LEASH+3});return {ok:true};}); // past the leash, still close enough for the area to run
  await settle(1500);
  assert.equal(monster()?.target??0,0,'a target beyond the leash is dropped');
  void state;
});

test('Double Monsters fills the odd spawn slots, from the spawn area or the zone over it',()=>{
  const world=expandMap(JSON.parse(readFileSync(new URL('../../data/game/maps/map_0001.json',import.meta.url),'utf8')));
  const spawnAll=(mutate)=>{
    const w=structuredClone(world);mutate(w);const area=areas(w).find(a=>a.id===1);
    area.monsterSpawns.splice(0,10,...Array.from({length:10},(_,i)=>i===0?{monster:plain.id,rate:1}:{monster:0,rate:0}));
    let seed=99;const sim=new MonsterSimulation(monsters,{rng:()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648}),s=sim.create(area);
    return [0,1].map(i=>!!sim.naturalSpawn(area,s,i));
  };
  assert.deepEqual(spawnAll(w=>{for(const z of w.zones)if(z.id===1)z.flags=0;w.spawns.find(a=>a.id===1).flags=0;}),[true,false],'without the flag only even slots spawn');
  assert.deepEqual(spawnAll(w=>{w.spawns.find(a=>a.id===1).flags=16;}),[true,true],'the spawn area flag');
  assert.deepEqual(spawnAll(w=>{w.spawns.find(a=>a.id===1).flags=0;w.zones.find(z=>z.id===1).flags=16;}),[true,true],'the zone flag');
});

test('a spawn of a monster missing from the original table spawns nothing instead of failing the tick',()=>{
  const world=expandMap(JSON.parse(readFileSync(new URL('../../data/game/maps/map_2120.json',import.meta.url),'utf8')));
  const area=areas(world).find(a=>a.monsterSpawns.some(s=>s.monster===364));
  assert.ok(area,'Ancient Battlegrounds still spawns monster 364 (not in the original table)');
  const index=2*area.monsterSpawns.findIndex(s=>s.monster===364),sim=new MonsterSimulation(monsters,{rng:()=>0.5}),s=sim.create(area);
  assert.equal(sim.naturalSpawn(area,s,index),null);
  assert.equal(s.monsters.length,0);
});

test('a wandering monster that tries to step onto a player turns on them (not friendly monsters, guards only for criminals, never staff)',()=>{
  const world=expandMap(JSON.parse(readFileSync(new URL('../../data/game/maps/map_0001.json',import.meta.url),'utf8')));
  const area=areas(world).find(a=>a.id===1);
  let spot=null;for(let y=area.y1;y<=area.y2&&!spot;y++)for(let x=area.x1;x<area.x2&&!spot;x++){const a=tileAt(world,x,y),b=tileAt(world,x+1,y);if(a&&b&&a.att===0&&b.att===0&&a.att2===0&&b.att2===0)spot={x,y};}
  // rng: 0.1 -> wander this tick, 0.8 -> direction 3 (right), into the player.
  const bump=(flags,{status=0,access=0}={})=>{
    const defs=structuredClone(monsters);const def=defs.monsters.find(m=>m.id===plain.id);def.flags=flags;
    const seq=[0,0.1,0.8];let i=0;const sim=new MonsterSimulation(defs,{rng:()=>seq[i++]??0.99}),s=sim.create(area);
    const m=sim.spawn(area,s,0,plain.id,spot.x,spot.y);
    const player={index:3,playing:true,session:{status,access,state:{mapId:1,x:spot.x+1,y:spot.y,hp:10,direction:0}}};
    sim.update(area,s,[player],m,1000,[]);
    return [m.x,m.target];
  };
  assert.deepEqual(bump(plain.flags&~(1|8)),[spot.x,3],'an ordinary monster stays put and targets the player');
  assert.equal(bump(8)[1],0,'a friendly monster does not');
  assert.equal(bump(1)[1],0,'a guard ignores a non-criminal');
  assert.equal(bump(1,{status:1})[1],3,'but turns on a criminal');
  assert.equal(bump(0,{access:2})[1],0,'staff are left alone');
});
