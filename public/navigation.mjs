// Getting around (web-port conveniences, not in the original client): an overview image of the
// current map, the corner minimap and the full world map drawn from it, a compass toward the
// quest waypoint, and the paths click-to-walk follows.

/* ------------------------------------------------------------------ tile colours */
// The average colour of a tile picture: ground tiles are opaque; overlay tiles (black is see-
// through) give their colour and how much of the tile they cover.
export class TileColors {
  constructor(tiles,overlays){this.tiles=tiles;this.overlays=overlays;this.cache=new Map();
    this.canvas=document.createElement('canvas');this.canvas.width=this.canvas.height=8;this.ctx=this.canvas.getContext('2d',{willReadFrequently:true});}
  sample(sheet,v,overlay){
    const key=`${overlay?'o':'g'}${v}`;if(this.cache.has(key))return this.cache.get(key);
    let out=null;
    try{
      const x=this.ctx;x.clearRect(0,0,8,8);
      x.drawImage(sheet,((v-1)%7)*32,Math.floor((v-1)/7)*32,32,32,0,0,8,8);
      const d=x.getImageData(0,0,8,8).data;let r=0,g=0,b=0,a=0;
      for(let i=0;i<d.length;i+=4){const w=d[i+3]/255;r+=d[i]*w;g+=d[i+1]*w;b+=d[i+2]*w;a+=w;}
      out=a>0?{r:r/a,g:g/a,b:b/a,cover:a/64}:{r:0,g:0,b:0,cover:0};
    }catch{out={r:0,g:0,b:0,cover:0};}
    this.cache.set(key,out);return out;
  }
  ground(v){return v>0?this.sample(this.tiles,v,false):null;}
  overlay(v){return v>0?this.sample(this.overlays,v,true):null;}
}

// One pixel per tile: the ground colour, the layers over it mixed in by how much they cover,
// walls darker.
export function buildOverview(map,colors){
  const c=document.createElement('canvas');c.width=map.width;c.height=map.height;
  const x=c.getContext('2d'),img=x.createImageData(map.width,map.height),d=img.data;
  for(const t of map.tiles){
    if(!t)continue;
    const g=colors.ground(t.ground);let r=g?.r??0,gr=g?.g??0,b=g?.b??0;
    for(const v of [t.ground2,t.bg1,t.bg2,t.fg1,t.fg2]){const o=colors.overlay(v);if(!o||!o.cover)continue;const k=Math.min(1,o.cover*0.9);r+=(o.r-r)*k;gr+=(o.g-gr)*k;b+=(o.b-b)*k;}
    if(t.att===1||t.att2===1){r*=0.6;gr*=0.6;b*=0.6;}
    const i=(t.y*map.width+t.x)*4;d[i]=r;d[i+1]=gr;d[i+2]=b;d[i+3]=255;
  }
  x.putImageData(img,0,0);return c;
}

/* ------------------------------------------------------------------ paths */
// Breadth-first search over the current map (no edges, warps or script tiles: those are left to
// the player). canStep(x,y,direction) says whether a step from (x,y) that way is allowed and
// returns the tile reached. Returns the directions to take, or null.
const DIRS=[['up',0,-1],['down',0,1],['left',-1,0],['right',1,0]];
export function findPath(map,from,to,canStep,limit=40000){
  if(from.x===to.x&&from.y===to.y)return [];
  const W=map.width,key=(x,y)=>y*W+x,prev=new Map([[key(from.x,from.y),null]]),queue=[[from.x,from.y]];
  for(let q=0;q<queue.length&&q<limit;q++){
    const [x,y]=queue[q];
    for(const [dir,dx,dy] of DIRS){
      const nx=x+dx,ny=y+dy,k=key(nx,ny);if(prev.has(k))continue;
      if(!canStep(x,y,dir))continue;
      prev.set(k,[key(x,y),dir]);
      if(nx===to.x&&ny===to.y){const steps=[];for(let c=k;prev.get(c);c=prev.get(c)[0])steps.push(prev.get(c)[1]);return steps.reverse();}
      queue.push([nx,ny]);
    }
  }
  return null;
}

/* ------------------------------------------------------------------ markers */
export const MARK={self:'#ffffff',player:'#5fd3ff',monster:'#ff5a4f',npc:'#ffe066',route:'#ffd64d'};
function dot(x,cx,cy,r,color){x.fillStyle='#000';x.fillRect(cx-r-1,cy-r-1,r*2+2,r*2+2);x.fillStyle=color;x.fillRect(cx-r,cy-r,r*2,r*2);}

// The minimap: 48×48 tiles around the player, 2 px each, in a corner of the game view.
export function drawMinimap(x,overview,{map,state,players,monsters,npcs,route,at={x:384-100,y:4},size=96,tiles=48}){
  if(!overview)return;
  const half=tiles/2,sx=Math.max(0,Math.min(map.width-tiles,state.x-half)),sy=Math.max(0,Math.min(map.height-tiles,state.y-half));
  const scale=size/tiles,px=(tx)=>at.x+(tx-sx)*scale+scale/2,py=(ty)=>at.y+(ty-sy)*scale+scale/2;
  x.save();x.globalAlpha=0.85;x.fillStyle='#000';x.fillRect(at.x-2,at.y-2,size+4,size+4);x.globalAlpha=0.9;
  x.imageSmoothingEnabled=false;x.drawImage(overview,sx,sy,Math.min(tiles,map.width),Math.min(tiles,map.height),at.x,at.y,Math.min(tiles,map.width)*scale,Math.min(tiles,map.height)*scale);
  x.globalAlpha=1;x.beginPath();x.rect(at.x,at.y,size,size);x.clip();
  for(const [m,tx,ty] of route??[])if(m===map.id){x.fillStyle=MARK.route;x.fillRect(px(tx)-0.5,py(ty)-0.5,1.5,1.5);}
  for(const n of npcs??[])dot(x,px(n.x),py(n.y),1.5,MARK.npc);
  for(const m of monsters??[])dot(x,px(m.x),py(m.y),1,MARK.monster);
  for(const p of players??[])if(!p.dead)dot(x,px(p.x),py(p.y),1.5,MARK.player);
  dot(x,px(state.x),py(state.y),2,MARK.self);
  x.restore();
  x.strokeStyle='#8a92b4';x.lineWidth=1;x.strokeRect(at.x-1.5,at.y-1.5,size+3,size+3);
}

// The whole current map scaled into a canvas, with the same markers and the waypoint route.
// Returns the transform so a click can be turned back into a tile.
export function drawWorldMap(canvas,overview,{map,state,players,monsters,npcs,route,target}){
  const x=canvas.getContext('2d'),W=canvas.width,H=canvas.height;
  x.fillStyle='#05060a';x.fillRect(0,0,W,H);
  if(!overview)return null;
  const scale=Math.min(W/map.width,H/map.height),ox=(W-map.width*scale)/2,oy=(H-map.height*scale)/2;
  x.imageSmoothingEnabled=scale<1;x.drawImage(overview,ox,oy,map.width*scale,map.height*scale);
  const px=tx=>ox+(tx+0.5)*scale,py=ty=>oy+(ty+0.5)*scale,r=Math.max(1.5,scale*0.6);
  x.fillStyle=MARK.route;for(const [m,tx,ty] of route??[])if(m===map.id)x.fillRect(px(tx)-r/2,py(ty)-r/2,r,r);
  for(const n of npcs??[])dot(x,px(n.x),py(n.y),r,MARK.npc);
  for(const m of monsters??[])dot(x,px(m.x),py(m.y),r*0.8,MARK.monster);
  for(const p of players??[])if(!p.dead)dot(x,px(p.x),py(p.y),r,MARK.player);
  if(target){x.strokeStyle='#000';x.lineWidth=4;x.beginPath();x.arc(px(target.x),py(target.y),r*3,0,Math.PI*2);x.stroke();x.strokeStyle=MARK.route;x.lineWidth=2;x.stroke();}
  dot(x,px(state.x),py(state.y),r*1.3,MARK.self);
  return {scale,ox,oy,tile:(cx,cy)=>({x:Math.floor((cx-ox)/scale),y:Math.floor((cy-oy)/scale)})};
}

/* ------------------------------------------------------------------ compass */
const WORDS=['east','south-east','south','south-west','west','north-west','north','north-east'];
export function heading(dx,dy){return !dx&&!dy?'here':WORDS[((Math.round(Math.atan2(dy,dx)/(Math.PI/4))%8)+8)%8];}
// Where the route goes on this map: its last point here (the goal, or where it leaves the map).
export function routeTarget(route,mapId){
  let last=null;for(const p of route??[]){if(p[0]!==mapId)break;last=p;}
  return last?{x:last[1],y:last[2]}:null;
}
// An arrow at the edge of the view toward a target off screen, with the steps left; a ring
// over it when it is on screen.
export function drawCompass(x,{cam,state,target,steps}){
  if(!target)return;
  const cx=(target.x*32+16)-cam.x,cy=(target.y*32+16)-cam.y,label=`${steps} step${steps===1?'':'s'}`;
  x.save();x.font='bold 11px Verdana, sans-serif';x.textAlign='center';x.textBaseline='middle';
  if(cx>=0&&cx<=384&&cy>=0&&cy<=384){
    x.strokeStyle='#000';x.lineWidth=5;x.beginPath();x.arc(cx,cy,13,0,Math.PI*2);x.stroke();x.strokeStyle=MARK.route;x.lineWidth=2.5;x.stroke();
  }else{
    const sx=state.x*32+16-cam.x,sy=state.y*32+16-cam.y,a=Math.atan2(cy-sy,cx-sx);
    // The point on the view's edge (inset) along that direction.
    const inset=22,hx=192-inset,hy=192-inset,t=Math.min(hx/Math.abs(Math.cos(a)||1e-9),hy/Math.abs(Math.sin(a)||1e-9));
    const ex=192+Math.cos(a)*t,ey=192+Math.sin(a)*t;
    x.save();x.translate(ex,ey);x.rotate(a);
    x.fillStyle=MARK.route;x.strokeStyle='#000';x.lineWidth=2;x.beginPath();x.moveTo(12,0);x.lineTo(-7,-8);x.lineTo(-3,0);x.lineTo(-7,8);x.closePath();x.stroke();x.fill();
    x.restore();
    const lx=Math.max(30,Math.min(354,ex-Math.cos(a)*24)),ly=Math.max(10,Math.min(374,ey-Math.sin(a)*18));
    x.lineWidth=3;x.strokeStyle='#000';x.strokeText(label,lx,ly);x.fillStyle=MARK.route;x.fillText(label,lx,ly);
  }
  x.restore();
}
