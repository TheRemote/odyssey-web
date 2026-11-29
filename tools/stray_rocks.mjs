// Calindori's original maps are flooded with one rock tile (223): it sits on almost
// every tile of the Ground 2, Background 1 and Foreground 1 layers, over houses, roads
// and water, an editing accident rather than scenery. Elsewhere tile 223 is used a few
// times as real decoration and is left alone.
//
// tools/stitch_world.mjs clears it when it builds data/game. For a server's inspector map
// edits (which replace whole maps), with the server stopped:
//   node tools/stray_rocks.mjs SAVE-content.json
import {readFileSync,writeFileSync} from 'node:fs';

export const ROCK=223;
// Original map numbers (the chunk's `source`).
export const ROCK_MAPS=new Set([381,434,1557,1558,1627,1628,1648,1667,1668]);

// Packed tiles: [ground, ground2, bg1, bg2, fg1, fg2, att, ...]. Upper layers lose the rock;
// a rock painted as ground takes the block's most common other ground tile.
export function clearStrayRocks(map){
  let cleared=0;
  for(const c of map?.chunks??[]){
    if(!ROCK_MAPS.has(c.source))continue;
    const counts=new Map();for(const t of c.tiles)if(t[0]>0&&t[0]!==ROCK)counts.set(t[0],(counts.get(t[0])??0)+1);
    const ground=[...counts].sort((a,b)=>b[1]-a[1])[0]?.[0]??0;
    for(const t of c.tiles){
      if(t[0]===ROCK){t[0]=ground;cleared++;}
      for(let i=1;i<=5;i++)if(t[i]===ROCK){t[i]=0;cleared++;}
    }
  }
  return cleared;
}

if(import.meta.url===`file://${process.argv[1]}`){
  const file=process.argv[2];
  if(!file){console.error('usage: node tools/stray_rocks.mjs SAVE-content.json');process.exit(2);}
  const data=JSON.parse(readFileSync(file,'utf8'));let total=0;
  for(const record of Object.values(data.maps??{})){const n=clearStrayRocks(record);if(n)console.log(`map ${record.id} ${record.name}: ${n} rock(s)`);total+=n;}
  if(total)writeFileSync(file,JSON.stringify(data)+'\n');
  console.log(`${total} stray rock(s) cleared`);
}
