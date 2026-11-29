// Turn the objects that shops display on their counters and shelves (attribute 7, which
// spawns a real object anyone can pick up) into display objects (attribute 21: the same
// picture, nothing to take). Reward and treasure rooms keep their real objects.
//
//   node tools/shop_display_objects.mjs                 the game data (data/game/maps)
//   node tools/shop_display_objects.mjs SAVE-content.json   a server's inspector map edits
//
// Attribute 21 reads the object number from the same AttData bytes as attribute 7.
import {readFileSync,writeFileSync} from 'node:fs';
import path from 'node:path';

// Map id -> the shop's zone name (a map can hold more than one area).
export const SHOPS=new Map([
  [5,'Crendale Bank'],[225,'Captains Table Inn'],[300,'House of Leather and Woods'],
  [320,'The Armoury'],[321,"Shelly's Shield Shop"],[322,'The Sword Shoppe'],[327,'The Tailor Shop'],
  [551,'House of Witchcraft'],[639,"Locksmith Willy's"],[662,"Cundi's Magic Shop"],
  [664,"Brandon's Smithy Shop"],[668,"The Mystic's Magic shop"],[671,"Kank's Bakery"],
  [823,'We Buy Skin'],[922,'Amazon Outlet'],[950,"Kank's Bakery"],[1120,'Elvish Tanner'],
  [1211,'Boris the Arms Dealer'],[1216,'Armour and All'],[1217,'Skull Helmet Shop'],
]);

// Converts in place; returns how many tiles changed. Tiles are packed arrays
// ([6] attribute, [7..10] AttData), 12x12 per chunk.
export function convertShop(map){
  const name=SHOPS.get(map?.id),zone=map?.zones?.find(z=>z.name===name);
  if(!zone)return 0;
  let changed=0;
  for(const c of map.chunks??[])c.tiles.forEach((t,i)=>{
    const x=c.x*12+i%12,y=c.y*12+Math.floor(i/12);
    if(t[6]===7&&x>=zone.x1&&x<=zone.x2&&y>=zone.y1&&y<=zone.y2){t[6]=21;t[9]=0;t[10]=0;changed++;}
  });
  return changed;
}

if(import.meta.url===`file://${process.argv[1]}`){
  const report=(id,n)=>{if(n)console.log(`map ${id} ${SHOPS.get(id)}: ${n} tile(s)`);return n;};
  let total=0;
  if(process.argv[2]){
    const file=process.argv[2],data=JSON.parse(readFileSync(file,'utf8'));
    for(const record of Object.values(data.maps??{}))total+=report(record?.id,convertShop(record));
    if(total)writeFileSync(file,JSON.stringify(data)+'\n');
  }else{
    const dir=path.join(path.dirname(new URL(import.meta.url).pathname),'..','data','game','maps');
    for(const id of SHOPS.keys()){
      const file=path.join(dir,`map_${String(id).padStart(4,'0')}.json`),map=JSON.parse(readFileSync(file,'utf8'));
      const n=report(id,convertShop(map));
      if(n){writeFileSync(file,JSON.stringify(map)+'\n');total+=n;}
    }
  }
  console.log(`${total} display object tile(s)`);
}
