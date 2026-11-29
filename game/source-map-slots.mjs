// Server/modArrays.bas:311-333,407 and modConstants.bas:12 allocate
// Map(1 To 3000) before database rows load. Unloaded slots have zero-valued
// fields. The live server's MapTable (game/map-table.mjs) already returns a
// blank map for them, which players can be warped onto as in the original; these
// reserved slots only back a plain decoded-map table (tests and tools).
const tiles=Object.freeze(Array.from({length:144},(_,i)=>Object.freeze({x:i%12,y:Math.floor(i/12),att:0,att2:0,attData:Object.freeze([0,0,0,0])})));
const monsterSpawns=Object.freeze(Array.from({length:10},()=>Object.freeze({monster:0,rate:0})));
export class SourceMapSlots {
  constructor(decodedMaps){this.decodedMaps=decodedMaps;this.reserved=new Map();}
  get(id){
    if(!Number.isInteger(id)||id<1||id>3000)return undefined;
    const decoded=this.decodedMaps.get(id);if(decoded)return decoded;
    if(!this.reserved.has(id))this.reserved.set(id,Object.freeze({id,sourceRecordPresent:false,renderable:false,flags:0,flags2:0,tiles,monsterSpawns}));
    return this.reserved.get(id);
  }
}
