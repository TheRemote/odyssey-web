// World content editing for the /inspector staff tools (the original client's
// map, object, monster, NPC, magic, prefix/suffix and hall editors, which wrote
// straight into server.dat). Edits are kept as an overlay next to the save so
// the exported game data stays untouched and any record can be reverted.
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {readFileSync,writeFileSync,mkdirSync,openSync,closeSync,fsyncSync,renameSync,unlinkSync} from 'node:fs';

export const KINDS=Object.freeze(['maps','objects','monsters','npcs','magic','prefix','suffix','halls']);
// Scripts are kept by name: {NAME:{name,source}} or {NAME:{name,deleted:true}}.
// world: the edited World options ({Key:value}), applied over data/game/world-options.json.
const EMPTY=()=>({...Object.fromEntries(KINDS.map(k=>[k,{}])),scripts:{},world:{}});
const MAX_BYTES=32*1024*1024;

export class ContentStore {
  constructor(file=null){this.file=file;this.edits=EMPTY();}
  load(){
    if(!this.file)return this.edits;
    let text;try{text=readFileSync(this.file,'utf8');}catch(e){if(e.code==='ENOENT')return this.edits;throw e;}
    if(Buffer.byteLength(text)>MAX_BYTES)throw new Error('Content edits exceed size limit.');
    const data=JSON.parse(text);
    if(data?.version!==1)throw new Error('Invalid content edits file.');
    for(const k of [...KINDS,'scripts','world'])this.edits[k]=data[k]&&typeof data[k]==='object'&&!Array.isArray(data[k])?data[k]:{};
    return this.edits;
  }
  save(){
    if(!this.file)return;
    const text=JSON.stringify({version:1,...this.edits})+'\n',dir=path.dirname(this.file);
    mkdirSync(dir,{recursive:true,mode:0o700});
    const tmp=path.join(dir,`.content-${randomUUID()}.tmp`);let fd;
    try{fd=openSync(tmp,'wx',0o600);writeFileSync(fd,text);fsyncSync(fd);closeSync(fd);fd=undefined;renameSync(tmp,this.file);}
    catch(e){if(fd!==undefined)closeSync(fd);try{unlinkSync(tmp);}catch{}throw e;}
  }
}

// Replace or add records by id in an array of records.
export function overlay(records,edits,key='id'){
  for(const [id,record] of Object.entries(edits??{})){
    const i=records.findIndex(r=>r[key]===Number(id));
    if(i>=0)records[i]=structuredClone(record);else records.push(structuredClone(record));
  }
  records.sort((a,b)=>a[key]-b[key]);
  return records;
}

const int=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
const text=(v,max)=>typeof v==='string'&&v.length<=max&&!/[^\x20-\x7e]/.test(v);

// A record must keep the exact shape of the original schema: same keys, same
// value kinds, integer numbers, bounded printable strings, same array lengths.
export function sameShape(value,template,where='record'){
  if(typeof template==='number'){if(!int(value,-2147483648,2147483647))throw new Error(`${where} must be a whole number.`);return;}
  if(typeof template==='string'){if(!text(value,1024))throw new Error(`${where} must be printable text.`);return;}
  if(typeof template==='boolean'){if(typeof value!=='boolean')throw new Error(`${where} must be true or false.`);return;}
  if(template===null){if(value!==null&&!int(value,-2147483648,2147483647)&&!text(value,1024))throw new Error(`${where} has an invalid value.`);return;}
  if(Array.isArray(template)){
    if(!Array.isArray(value))throw new Error(`${where} must be a list.`);
    if(template.length&&typeof template[0]!=='object'&&value.length!==template.length)throw new Error(`${where} must have ${template.length} entries.`);
    if(value.length>64)throw new Error(`${where} has too many entries.`);
    value.forEach((v,i)=>template.length&&sameShape(v,template[Math.min(i,template.length-1)],`${where}[${i}]`));return;
  }
  if(typeof template==='object'){
    if(!value||typeof value!=='object'||Array.isArray(value))throw new Error(`${where} must be an object.`);
    const a=Object.keys(template).sort().join(','),b=Object.keys(value).sort().join(',');
    if(a!==b)throw new Error(`${where} fields must be: ${Object.keys(template).join(', ')}.`);
    for(const k of Object.keys(template))sameShape(value[k],template[k],`${where}.${k}`);
  }
}

const LAYERS=['ground','ground2','bg1','bg2','fg1','fg2'];
// Original map record (Server/modServer.bas LoadMap, 2,677-byte format).
export function validateMap(map,id,{tileCount,maxMap=3000,npcIds}){
  const fail=m=>{throw new Error(m);};
  if(!map||typeof map!=='object')fail('Map data required.');
  if(map.id!==id)fail('Map id mismatch.');
  if(!text(map.name,30))fail('Name: up to 30 printable characters.');
  for(const d of ['up','down','left','right'])if(!int(map.exits?.[d],0,maxMap))fail(`Exit ${d} must be a map number or 0.`);
  for(const k of ['boot','death'])if(!int(map[k]?.map,0,maxMap)||!int(map[k]?.x,0,255)||!int(map[k]?.y,0,255))fail(`${k} location is invalid.`);
  if(!int(map.flags,0,255)||!int(map.flags2,0,255))fail('Flags must be 0–255.');
  if(!int(map.npc,0,65535)||(map.npc&&!npcIds.has(map.npc)))fail('NPC must be 0 or an existing NPC.');
  if(!int(map.midi,0,255))fail('Music must be 0–255.');
  if(!Array.isArray(map.monsterSpawns)||map.monsterSpawns.length!==10||map.monsterSpawns.some(s=>!int(s?.monster,0,65535)||!int(s?.rate,0,255)))fail('Ten monster spawn slots (monster, rate 0–255) required.');
  if(!Array.isArray(map.tiles)||map.tiles.length!==144)fail('144 tiles required.');
  map.tiles.forEach((t,i)=>{
    if(t?.x!==i%12||t?.y!==Math.floor(i/12))fail('Tiles must be in row order.');
    for(const l of LAYERS)if(!int(t[l],0,tileCount))fail(`Tile ${t.x},${t.y} ${l} is out of range.`);
    if(!int(t.att,0,255)||!int(t.att2,0,255)||!Array.isArray(t.attData)||t.attData.length!==4||t.attData.some(v=>!int(v,0,255)))fail(`Tile ${t.x},${t.y} attributes are invalid.`);
  });
  return {id,name:map.name,version:int(map.version,0,2**32-1)?map.version:0,npc:map.npc,midi:map.midi,exits:{...map.exits},boot:{...map.boot},death:{...map.death},
    flags:map.flags,flags2:map.flags2,monsterSpawns:map.monsterSpawns.map(s=>({monster:s.monster,rate:s.rate})),width:12,height:12,
    tiles:map.tiles.map(t=>({...Object.fromEntries(LAYERS.map(l=>[l,t[l]])),x:t.x,y:t.y,att:t.att,attData:[...t.attData],att2:t.att2})),
    ...(Object.hasOwn(map,'sha256')?{sha256:map.sha256}:{})};
}
export function blankMap(id){
  return {id,name:`New map ${id}`,version:0,npc:0,midi:0,exits:{up:0,down:0,left:0,right:0},boot:{map:0,x:0,y:0},death:{map:0,x:0,y:0},flags:0,flags2:0,
    monsterSpawns:Array.from({length:10},()=>({monster:0,rate:0})),width:12,height:12,
    tiles:Array.from({length:144},(_,i)=>({ground:0,ground2:0,bg1:0,bg2:0,fg1:0,fg2:0,x:i%12,y:Math.floor(i/12),att:0,attData:[0,0,0,0],att2:0}))};
}
// A zero-valued record with an existing record's shape (new object/monster/NPC slot).
export function blankLike(template,patch){
  const zero=v=>typeof v==='number'?0:typeof v==='string'?'':typeof v==='boolean'?false:v===null?null:Array.isArray(v)?(typeof v[0]==='object'?[]:v.map(zero)):Object.fromEntries(Object.entries(v).map(([k,x])=>[k,zero(x)]));
  return {...zero(template),...patch};
}
