// Banks where water or lava meets land with a hard straight seam, from the map makers' own pieces
// (learnt from how they edge these elsewhere):
//   water: the water tile's ground becomes the land beside it and it gets a water piece whose
//          bank faces that land (the bank's see-through side shows ground, not water) - land to the north 3,
//          south 17, east 11, west 9; land on two sides 2 (north+west), 4 (north+east),
//          16 (south+west), 18 (south+east).
//   crest: water with rock (--land) just south gets the mountain crest the map makers use on
//          every rock edge (1:84,113): background 1 711, foreground 1 710/711/712.
//   lava:  the lava tile gets the dark dirt bank on the side facing the land - north 1080,
//          east 1072, south 1066, west 1074 (two sides: both, in its two overlay layers).
//          (The inner corner pieces 1079/1081 left dark speckles in the lava: not used.)
// Only overlays are added (ground and attributes stay, so nothing changes in play), only on water
// or lava tiles with a free overlay layer (planks, fishing spot pieces and earlier edges keep
// theirs), and only against the land grounds given (--land), inside --rect if given.
//
//   node tools/terrain_edges.mjs --save <sessions.json> --map M --kind water|lava --land 718,42
//        [--rect x1,y1,x2,y2] [--apply]
// Without --apply it only prints the plan. Run it with the game server stopped.
import {createServer} from '../server.mjs';

const args=process.argv.slice(2),flag=n=>{const i=args.indexOf(n);return i>=0?args[i+1]:null;};
const saveFile=flag('--save'),mapId=Number(flag('--map')),kind=flag('--kind'),apply=args.includes('--apply');
const land=new Set((flag('--land')??'').split(',').filter(Boolean).map(Number));
const rect=flag('--rect')?.split(',').map(Number)??null;
if(!saveFile||!Number.isInteger(mapId)||!['water','lava','crest'].includes(kind)||!land.size||[...land].some(v=>!Number.isInteger(v))||(rect&&(rect.length!==4||rect.some(v=>!Number.isInteger(v))))){
  console.error('Usage: node tools/terrain_edges.mjs --save <sessions.json> --map M --kind water|lava|crest --land g1,g2 [--rect x1,y1,x2,y2] [--apply]');process.exit(2);}

const BASE=kind==='lava'?new Set([182,1173]):new Set([10]);
const SIDE=kind==='water'?{N:3,S:17,E:11,W:9}:{N:1080,E:1072,S:1066,W:1074};
const CORNER2=kind==='water'?{NW:2,NE:4,SW:16,SE:18}:null;               // two sides, one piece
const INNER=null; // diagonal-only corner pieces left speckles in the lava; sides only

const server=await createServer({joinGame:false,exposeInternals:true,saveFile});
const r=server.internals.packMap(mapId);if(!r){console.error(`map ${mapId}: not found`);process.exit(1);}
const T=new Map(),C=new Map();for(const c of r.chunks)c.tiles.forEach((t,i)=>{const k=`${c.x*12+i%12},${c.y*12+Math.floor(i/12)}`;T.set(k,t);C.set(k,c);});
const at=(x,y)=>T.get(`${x},${y}`);
// (a tile showing a water piece over land ground is still water, not land)
const isLand=(x,y)=>{const t=at(x,y);return !!t&&land.has(t[0])&&![3,17,11,9,2,4,16,18].includes(t[1]);};
const inRect=(x,y)=>!rect||(x>=rect[0]&&x<=rect[2]&&y>=rect[1]&&y<=rect[3]);
const changed=new Map();let tiles=0,pieces=0,grounded=0,undone=0;
const set=(x,y,layer,v)=>{const k=`${x},${y}`;at(x,y)[layer]=v;changed.set(`${C.get(k).x},${C.get(k).y}`,C.get(k));pieces++;};
const WATER_PIECES=new Set([3,17,11,9,2,4,16,18]);
// The land a water piece's bank lies on (its see-through side shows the ground beneath): the water
// tile's ground becomes that land, the piece stays above it (still water for the shimmer; the
// tile's attributes are unchanged). Also mends water tiles given a piece over bare water.
const landBeside=(x,y,piece)=>{const dirs={3:[[0,-1]],17:[[0,1]],11:[[1,0]],9:[[-1,0]],2:[[0,-1],[-1,0]],4:[[0,-1],[1,0]],16:[[0,1],[-1,0]],18:[[0,1],[1,0]]}[piece]??[];
  for(const [dx,dy] of dirs)if(isLand(x+dx,y+dy))return at(x+dx,y+dy)[0];return null;};
if(kind==='water')for(const [k,t] of T){const [x,y]=k.split(',').map(Number);
  if(!inRect(x,y)||!BASE.has(t[0])||!WATER_PIECES.has(t[1])||t[2])continue;const g=landBeside(x,y,t[1]);if(g!==null){set(x,y,0,g);grounded++;pieces--;}}
// The mountain crest (as the map makers edge rock everywhere, e.g. 1:84,113): water with rock just
// south gets the crest in background 1 (711) and its top in foreground 1 (710/711/712 along the
// row); an earlier shore piece there is taken off.
if(kind==='crest'){
  const TOPS=[711,711,712,710];
  for(const [k,t] of T){const [x,y]=k.split(',').map(Number);
    if(!inRect(x,y)||!BASE.has(t[0])||![0,1].includes(t[6])||t[11]||!isLand(x,y+1))continue;
    if(WATER_PIECES.has(t[1])&&!t[2]){set(x,y,1,0);undone++;pieces--;}
    if(t[1]||t[2]||t[4])continue;
    set(x,y,2,711);set(x,y,4,TOPS[((x*7)^(y*13))%TOPS.length]);tiles++;
  }
}
if(kind!=='crest')for(const [k,t] of T){
  const [x,y]=k.split(',').map(Number);
  // a plain water/lava tile (no attribute other than a wall or none; none in the second slot) with
  // both overlay layers free
  if(!inRect(x,y)||!BASE.has(t[0])||t[1]||t[2]||![0,1].includes(t[6])||t[11])continue;
  const N=isLand(x,y-1),S=isLand(x,y+1),E=isLand(x+1,y),W=isLand(x-1,y);
  const sides=[N&&'N',S&&'S',E&&'E',W&&'W'].filter(Boolean);
  let want=[];
  if(sides.length===1)want=[SIDE[sides[0]]];
  else if(sides.length===2&&!(N&&S)&&!(E&&W)){
    const key=(N?'N':'S')+(W?'W':'E');
    want=CORNER2?[CORNER2[key]]:[SIDE[key[0]],SIDE[key[1]]];
  }
  else if(sides.length===0&&INNER){
    for(const [d,dx,dy] of [['NE',1,-1],['NW',-1,-1],['SE',1,1],['SW',-1,1]])if(isLand(x+dx,y+dy)){want=[INNER[d]];break;}
  }
  if(!want.length)continue;
  if(kind==='water'){const g=landBeside(x,y,want[0]);if(g===null)continue;set(x,y,0,g);set(x,y,1,want[0]);pieces--;}
  else want.forEach((v,i)=>set(x,y,1+i,v));tiles++;
}
console.log(`map ${mapId} (${r.name}): ${kind} against ground ${[...land].join('/')}${rect?` in ${rect.join(',')}`:''}: ${tiles} tile(s), ${pieces} piece(s), ${grounded} bank(s) given ground beneath, ${undone} shore piece(s) taken off; ${changed.size} chunk(s) changed.`);
if(apply&&changed.size){
  server.internals.saveContent('maps',mapId,{id:mapId,name:r.name,width:r.width,height:r.height,zones:r.zones,npcs:r.npcs,spawns:r.spawns,edges:r.edges,chunks:[...changed.values()]});
  console.log('Saved.');
}else if(!apply)console.log('Dry run: nothing saved (add --apply).');
process.exit(0);
