// Server/modConstants.bas MaxMaps = 3000 and modArrays.bas Map(1 To 3000): every
// map number exists. A number with no saved record is a blank map (no name,
// tiles, exits, NPC, music or monsters; attribute 0 everywhere), and players can
// be warped there like any other map, as in the original.
//
// Iteration, size and the map index cover the stored maps only; blank maps are
// made on demand and kept aside. Storing a map (an inspector edit) replaces its
// blank; deleting one makes the number blank again.
export const MAX_MAPS=3000;

export function emptyMap(id){
  return {id,name:'',version:0,npc:0,midi:0,exits:{up:0,down:0,left:0,right:0},boot:{map:0,x:0,y:0},death:{map:0,x:0,y:0},flags:0,flags2:0,
    monsterSpawns:Array.from({length:10},()=>({monster:0,rate:0})),width:12,height:12,
    tiles:Array.from({length:144},(_,i)=>({ground:0,ground2:0,bg1:0,bg2:0,fg1:0,fg2:0,x:i%12,y:Math.floor(i/12),att:0,attData:[0,0,0,0],att2:0}))};
}

export class MapTable extends Map {
  constructor(entries){super(entries);this.blanks=new Map();}
  valid(id){return Number.isInteger(id)&&id>=1&&id<=MAX_MAPS;}
  // A saved map record (not a blank).
  stored(id){return super.has(id);}
  has(id){return super.has(id)||this.valid(id);}
  get(id){
    if(super.has(id))return super.get(id);
    if(!this.valid(id))return undefined;
    if(!this.blanks.has(id))this.blanks.set(id,emptyMap(id));
    return this.blanks.get(id);
  }
  set(id,map){this.blanks?.delete(id);return super.set(id,map);}
}
