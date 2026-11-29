// Three original maps east of Calindori (358, 438, 439) were left unfinished: their
// mountain range stops after a few tiles and the rest of the map is black (no ground)
// up to the Shadecall swamp, a different area the edge never joins. The mountain is
// carried on to the edge in the style of the range above it (map 238: rock 718 with
// some 723); along the bottom of 439 its south face (725 over 720) and the shore row
// continue. Attributes are left as they were, so movement is unchanged.
export const MOUNTAIN_MAPS=new Set([358,438,439]);
const ROCK=718,ROCK_ALT=723,FACE_TOP=725,FACE_BOTTOM=720,WATER=10;
// The old east cliff edge, now inside the range.
const EDGE_FG=new Set([741,712]),EDGE_BG=new Set([732,744,751]);

// Packed tiles: [ground, ground2, bg1, bg2, fg1, fg2, att, d0-d3, att2].
export function fillMountains(map){
  let filled=0;
  for(const c of map?.chunks??[]){
    if(!MOUNTAIN_MAPS.has(c.source))continue;
    c.tiles.forEach((t,i)=>{
      const x=i%12,y=Math.floor(i/12),shore=c.source===439&&y>=10,face=c.source===439&&(y===8||y===9);
      if(t[0]!==0){
        // Leftover east-edge pieces on rock (not on the shore rows).
        if(!shore&&(EDGE_FG.has(t[4])||EDGE_BG.has(t[2]))){if(EDGE_FG.has(t[4]))t[4]=0;if(EDGE_BG.has(t[2]))t[2]=0;filled++;}
        return;
      }
      if(shore){t[0]=WATER;filled++;return;}
      t[0]=face?(y===8?FACE_TOP:FACE_BOTTOM):((c.x*12+x)*7+(c.y*12+y)*13)%7===0?ROCK_ALT:ROCK;
      for(let k=1;k<=5;k++)t[k]=0;
      filled++;
    });
  }
  return filled;
}
