// tools/stitch_world.mjs: the original 12x12 maps stitched on their two-way joins
// (docs/world-merge.md). The checked-in data/game/ must be exactly a fresh build.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build,loadOriginalMaps,supersede,SUPERSEDED,CHUNK,DIRS,OPPOSITE} from '../../tools/stitch_world.mjs';

const ROOT=new URL('../../',import.meta.url);
const {out,legacy}=build();
// Maps replaced by a finished version of themselves (tools/stitch_world.mjs SUPERSEDED) are
// not blocks of their own; their numbers point at the replacement's block.
const maps=supersede(loadOriginalMaps());
// Built world maps; `world` holds only the original maps' blocks, `filled` also the scenery
// squares tools/fill_voids.mjs adds next to them (source 0).
const filled=new Map([...out].filter(([f])=>/^maps\/map_\d+\.json$/.test(f)).map(([,t])=>{const m=JSON.parse(t);return [m.id,m];}));
const world=new Map([...filled].map(([id,m])=>[id,{...m,chunks:m.chunks.filter(c=>c.source>0),zones:m.zones.filter(z=>z.id<=40000)}]));

test('data/game is exactly what the stitch tool builds',()=>{
  for(const [file,text] of out)assert.equal(readFileSync(new URL(`data/game/${file}`,ROOT),'utf8'),text,file);
});

test('every original map is one 12x12 block of exactly one world map; single rooms keep their number and coordinates',()=>{
  const seen=new Map();
  for(const m of world.values()){
    assert.equal(m.width%CHUNK,0);assert.equal(m.height%CHUNK,0);
    assert.equal(m.id,Math.min(...m.chunks.map(c=>c.source)),'a world map is numbered after its lowest original map');
    for(const c of m.chunks){
      assert.ok(!seen.has(c.source));seen.set(c.source,m.id);
      assert.deepEqual(legacy[c.source],{map:m.id,x:c.x*CHUNK,y:c.y*CHUNK});
      assert.equal(m.grid[c.y][c.x],c.source);assert.equal(c.tiles.length,144);
    }
    if(m.chunks.length===1)assert.deepEqual(legacy[m.id],{map:m.id,x:0,y:0});
  }
  assert.equal(seen.size,maps.size);
  for(const [old,now] of SUPERSEDED){assert.ok(!seen.has(old));assert.deepEqual(legacy[old],legacy[now],`map ${old} lands where ${now} is`);}
  // The Crags (500): the passage runs 508 -> block 2990 -> Hellish Cemetery 707 (opened on both
  // sides) -> 506; The Lost City 525 sits under the cemetery, west of 503; Small Clearing 516
  // and Under the Water Fall 540 join 513/518, all seamless.
  const at=n=>[legacy[n].map,legacy[n].x/CHUNK,legacy[n].y/CHUNK];
  assert.deepEqual([708,508,2990,707,506,513,516,525,503,518,540].map(at),
    [[500,7,0],[500,5,1],[500,6,1],[500,7,1],[500,8,1],[500,5,2],[500,6,2],[500,7,2],[500,8,2],[500,6,3],[500,7,3]]);
  assert.deepEqual(world.get(500).edges.filter(e=>e.to).map(e=>e.to.map),[543],'only the one-way exit up to the Fire Gate warps');
  const cemetery=world.get(500).chunks.find(c=>c.source===707);
  for(const x of [0,11])for(const y of [4,5,6,7])assert.equal(cemetery.tiles[y*CHUNK+x][6],0,`cemetery opening ${x},${y}`);
  // Shadecall Bog 384/395/396 sit in the overworld's Calindori column, joined seamlessly.
  assert.deepEqual([384,395,396].map(n=>legacy[n]),[{map:1,x:60,y:132},{map:1,x:60,y:144},{map:1,x:60,y:156}]);
  const overworld=world.get(1);
  assert.ok(overworld.chunks.length>250,'the overworld');
  for(const id of [1,2,11,97,54])assert.equal(legacy[id].map,1,`map ${id} is in the overworld`);
  // Crendale: 2 sits right of 1 and above 97, as their exits say.
  assert.deepEqual([legacy[2].x-legacy[1].x,legacy[2].y-legacy[1].y],[12,0]);
  assert.deepEqual([legacy[97].x-legacy[2].x,legacy[97].y-legacy[2].y],[0,12]);
});

test('joins: seamless where both maps agree; every other original exit warps, and unjoined neighbours are walled off',()=>{
  const exit=(id,d)=>{const t=maps.get(id).exits[d];return maps.has(t)?t:0;};
  for(const m of world.values()){
    const strip=(x,y,dir)=>m.edges.find(e=>e.dir===dir&&e.x===x&&e.y===y);
    for(const c of m.chunks){
      for(const [dir,[dx,dy]] of Object.entries(DIRS)){
        const neighbour=m.grid[c.y+dy]?.[c.x+dx]??0,to=exit(c.source,dir);
        const x=c.x*CHUNK+(dir==='right'?CHUNK-1:0),y=c.y*CHUNK+(dir==='down'?CHUNK-1:0),e=strip(x,y,dir);
        if(neighbour&&to===neighbour){assert.equal(e,undefined,`seamless ${c.source} ${dir}`);continue;}
        if(to){
          const t=legacy[to],vertical=dir==='left'||dir==='right';
          assert.deepEqual(e?.to,{map:t.map,x:t.x+(dir==='left'?CHUNK-1:0)*vertical,y:t.y+(dir==='up'?CHUNK-1:0)*!vertical},`warp ${c.source} ${dir} -> ${to}`);
        }else if(neighbour)assert.equal(e?.block,true,`wall ${c.source} ${dir}`);
        else assert.equal(e,undefined);
      }
    }
  }
  // Two-way joins are seamless, except the few that cannot fit a grid (those warp, above).
  let joins=0,misfits=0;
  for(const [id] of maps)for(const dir of Object.keys(DIRS)){
    const b=exit(id,dir);if(!b||b===id||exit(b,OPPOSITE[dir])!==id)continue;joins++;
    const fits=legacy[id].map===legacy[b].map&&legacy[b].x-legacy[id].x===DIRS[dir][0]*CHUNK&&legacy[b].y-legacy[id].y===DIRS[dir][1]*CHUNK;
    if(!fits)misfits++;
  }
  assert.ok(joins>2000&&misfits<100,`${misfits} of ${joins} two-way joins do not fit`);
});

test('warp tiles land on world tiles; touch plates point into their own block',()=>{
  const tileAt=(id,x,y)=>{const m=world.get(id);const c=m?.chunks.find(c=>c.x===Math.floor(x/CHUNK)&&c.y===Math.floor(y/CHUNK));return c?.tiles[(y%CHUNK)*CHUNK+x%CHUNK];};
  let warps=0;
  for(const m of world.values())for(const c of m.chunks)for(const t of c.tiles){
    if(t[6]===2){const target=t[7]*256+t[8];if(!world.has(target))continue;warps++;assert.ok(tileAt(target,t[9],t[10]),`warp to ${target} ${t[9]},${t[10]}`);}
    if(t[6]===8){assert.ok(t[7]>=c.x*CHUNK&&t[7]<c.x*CHUNK+CHUNK&&t[8]>=c.y*CHUNK&&t[8]<c.y*CHUNK+CHUNK);}
  }
  assert.ok(warps>3000);
});

test('defaults from the original maps: a zone and a spawn area per block, NPCs where a map had one; data files moved to world positions',()=>{
  for(const m of world.values()){
    assert.equal(m.zones.length,m.chunks.length);assert.equal(m.spawns.length,m.chunks.length);
    for(const z of m.zones){const o=maps.get(z.id),at=legacy[z.id];
      assert.deepEqual([z.name,z.music,z.flags,z.flags2,z.x1,z.y1,z.x2,z.y2],[o.name,o.midi,o.flags,o.flags2,at.x,at.y,at.x+11,at.y+11]);}
    for(const n of m.npcs)assert.equal(maps.get(n.id).npc,n.npc);
  }
  assert.equal([...world.values()].reduce((n,m)=>n+m.npcs.length,0),[...maps.values()].filter(m=>m.npc>0).length);
  const options=JSON.parse(out.get('world-options.json')).options,at=legacy[8];
  assert.deepEqual([options.StartLocationMap2,options.StartLocationX2,options.StartLocationY2],[at.map,at.x+2,at.y+7]);
  const halls=JSON.parse(out.get('halls.json'));assert.equal(halls[0].start.map,legacy[251].map);
});

test('trees across block seams: every trunk on a block\'s top row has its own treetop above',async()=>{
  const {TREE_PAIRS}=await import('../../tools/stitch_world.mjs');
  const {readFileSync,readdirSync}=await import('node:fs');
  const dir=new URL('../../data/game/maps/',import.meta.url);let checked=0;
  for(const f of readdirSync(dir).filter(n=>/^map_\d+\.json$/.test(n))){
    const m=JSON.parse(readFileSync(new URL(f,dir),'utf8')),real=m.chunks.filter(c=>c.source>0),at=new Map(real.map(c=>[`${c.x},${c.y}`,c]));
    for(const c of real){const above=at.get(`${c.x},${c.y-1}`);if(!above)continue;
      for(let x=0;x<12;x++){const trunk=c.tiles[x][2],top=above.tiles[132+x][4];
        if(!TREE_PAIRS.has(trunk)||!(top===0||[...TREE_PAIRS.values()].includes(top)))continue; // other foreground: as the original had it
        checked++;assert.equal(top,TREE_PAIRS.get(trunk),`${m.id}: trunk at ${c.x*12+x},${c.y*12} has treetop ${top}`);}}
  }
  assert.ok(checked>500,`${checked} seam trees checked`);
});

test('the black squares next to blocks are filled with walled scenery (tools/fill_voids.mjs)',()=>{
  let squares=0;
  for(const [id,m] of filled){
    const real=new Set(m.chunks.filter(c=>c.source>0).map(c=>`${c.x},${c.y}`)),all=new Set(m.chunks.map(c=>`${c.x},${c.y}`));
    for(const c of m.chunks.filter(c=>c.source===0)){
      squares++;
      assert.ok(c.tiles.every(t=>t[6]===1),`map ${id} fill ${c.x},${c.y} is all wall`);
      assert.ok(c.tiles.some(t=>t[0]>0),'it has ground');
      assert.ok([-1,0,1].some(dx=>[-1,0,1].some(dy=>real.has(`${c.x+dx},${c.y+dy}`))),'it touches a block');
      assert.ok(c.tiles.every(t=>t[6]===1&&!t[11]&&!t[7]&&!t[8]),'no objects, warps or scripts');
      const z=m.zones.find(z=>z.id>40000&&z.x1===c.x*CHUNK&&z.y1===c.y*CHUNK);
      assert.ok(z&&z.x2===c.x*CHUNK+11&&z.y2===c.y*CHUNK+11,`map ${id} fill ${c.x},${c.y} has its own zone (lighting like its neighbour)`);
    }
    // Every empty square next to a block (where the camera can look) is filled, unless that
    // block's edge has no ground to carry on.
    const W=m.width/CHUNK,H=m.height/CHUNK;if(W*H<=1)continue;
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      if(all.has(`${x},${y}`))continue;
      const byKey=new Map(m.chunks.map(c=>[`${c.x},${c.y}`,c]));
      const seamHasGround=([a,b],side)=>{const c=byKey.get(`${a},${b}`);if(!c||!real.has(`${a},${b}`))return false;
        return Array.from({length:CHUNK},(_,k)=>side==='left'?c.tiles[k*CHUNK+CHUNK-1]:side==='right'?c.tiles[k*CHUNK]:side==='up'?c.tiles[(CHUNK-1)*CHUNK+k]:c.tiles[k]).some(t=>t[0]>0);};
      const side=[[[x-1,y],'left'],[[x+1,y],'right'],[[x,y-1],'up'],[[x,y+1],'down']].some(([p,s])=>seamHasGround(p,s));
      assert.ok(!side,`map ${id}: empty square ${x},${y} beside a block with ground at the seam`);
    }
  }
  assert.ok(squares>250,`${squares} squares filled`);
});
