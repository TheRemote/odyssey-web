// Graphical enhancements (web-port additions, each switchable in Options → Graphics):
//   lights      warm, flickering glows around light-source tiles (attribute 19) after dark
//   tint        the sky's colour through the day: amber dawn, rosy dusk, blue night (outdoors)
//   weather     the world clock's weather outdoors (rain, storms, fog), or a zone's own override
//   shadows     a soft shadow under every figure
//   combat      hit flashes, a red edge when badly hurt, big hits drawn larger, death fades
//   water       a moving shimmer on water tiles
//   particles   sparks from spells and projectiles; a glow under magic, rare and special drops
//   transitions a short fade on warps and map changes
//   smooth      Scale2x edge smoothing of the pixel art (off by default: more memory)
// Nothing here changes the game; it only draws on top of (or under) what the original draws.

export const FX_DEFAULTS=Object.freeze({lights:true,tint:true,weather:true,shadows:true,combat:true,water:true,particles:true,transitions:true,life:true,steps:true,smooth:false});
export const FX_LABELS=[['lights','Glowing, flickering light sources'],['tint','Dawn, dusk and night colours'],['weather','Weather (rain, storms, snow, fog, sand)'],
  ['shadows','Shadows under figures'],['combat','Combat effects (hit flash, big hits, fades)'],['water','Shimmering water'],['particles','Spell sparks and glowing drops'],
  ['transitions','Fade on warps, sweep on map edges'],['life','Butterflies and fireflies'],['steps','Footstep dust and ripples'],['smooth','Smooth pixel art (Scale2x; uses more memory)']];

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const hash=text=>{let h=2166136261;for(const ch of String(text)){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;};

/* ------------------------------------------------------------------ 1. light sources */
// sources: [{x, y, radius, dark}] in screen pixels (Lighting.draw's glowSources).
// A light's glow colour: its AttData(3) (the inspector's 'Glow colour'), 0 = by its graphic
// (blue magic flames cool, the rest warm). [inner, outer] RGB.
export const LIGHT_COLOURS=['Automatic','Warm (fire)','Blue','Green','Red','White','Violet','No glow'];
const GLOW_RGB={warm:['255,170,80','255,120,40'],blue:['130,180,255','90,130,255'],green:['150,255,140','80,200,90'],red:['255,110,90','220,50,40'],white:['255,250,235','220,220,210'],violet:['210,150,255','150,90,230']};
export const glowOf=(code,auto)=>[null,'warm','blue','green','red','white','violet','none'][code]??auto;
// Each source carries `dark`, the darkness of its own tile (0 day – 255).
export function drawGlows(ctx,sources,now){
  if(!sources?.length)return;
  ctx.save();ctx.globalCompositeOperation='lighter';
  for(const s of sources){
    if(s.dark<40)continue;const strength=0.45+0.55*clamp((s.dark-40)/120,0,1);
    const seed=hash(`${s.tx},${s.ty}`)%1000;
    // Waves at unrelated speeds (an irregular flicker, not a pulse) and now and then a gutter,
    // where the flame dips for a moment; the glow's size breathes with it.
    const gutter=Math.max(0,Math.sin(now/530+seed*0.7)*Math.sin(now/1370+seed*1.9)-0.55)*0.95;
    const flicker=0.82+0.1*Math.sin(now/310+seed)+0.065*Math.sin(now/173+seed*2.3)+0.045*Math.sin(now/71+seed*4.1)-gutter,lit=Math.max(0.4,flicker);
    const r=Math.max(24,s.radius*0.7)*(0.93+0.05*Math.sin(now/410+seed*1.7)+0.03*Math.sin(now/127+seed*3.1)-gutter*0.12);
    const g=ctx.createRadialGradient(s.x,s.y,0,s.x,s.y,r);
    if(s.color==='none')continue;
    const [c0,c1]=GLOW_RGB[s.color]??GLOW_RGB.warm;
    g.addColorStop(0,`rgba(${c0},${(0.5*strength*lit).toFixed(3)})`);g.addColorStop(0.4,`rgba(${c1},${(0.22*strength*(0.6+0.4*lit)).toFixed(3)})`);g.addColorStop(1,`rgba(${c1},0)`);
    ctx.fillStyle=g;ctx.fillRect(s.x-r,s.y-r,r*2,r*2);
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ 2. sky tint */
// hour: 0–24 (world clock). Returns an rgba colour or null.
export function skyTint(hour){
  const bump=(h,c,w)=>Math.max(0,1-Math.abs(h-c)/w);
  const dawn=bump(hour,6.5,1.6),dusk=bump(hour,18.5,1.6);
  const night=hour>=20||hour<5?1:hour>=19?hour-19:hour<6?6-hour:0;
  if(dawn>0.01)return `rgba(255,160,70,${(0.13*dawn).toFixed(3)})`;
  if(dusk>0.01)return `rgba(255,95,90,${(0.14*dusk).toFixed(3)})`;
  if(night>0.01)return `rgba(30,55,140,${(0.16*clamp(night,0,1)).toFixed(3)})`;
  return null;
}
// amount: 0-1, how much of the sky shows here (eased by SkyFade as you go in and out of doors).
export function drawTint(ctx,hour,w,h,amount=1){const c=skyTint(hour);if(!c||!(amount>0))return;ctx.save();ctx.globalAlpha=amount;ctx.fillStyle=c;ctx.fillRect(0,0,w,h);ctx.restore();}
// Eases the sky's share toward 1 outdoors and 0 indoors or in always-dark places (about 3 s),
// so walking into a dark zone the dusk colour fades rather than vanishing.
export class SkyFade {
  constructor(){this.level=null;this.at=0;}
  step(outdoors,now){const dt=Math.min(100,now-(this.at||now));this.at=now;
    if(this.level===null)this.level=outdoors?1:0;
    this.level=outdoors?Math.min(1,this.level+dt/3000):Math.max(0,this.level-dt/3000);
    return this.level*this.level*(3-2*this.level);}
}

/* ------------------------------------------------------------------ 3. weather */
// A zone's weather: the world clock's (clear, rain, storm or fog) unless the zone overrides it.
// The override is a zone setting (Flags2 bits 3-6, a number; the inspector's "Weather override"):
export const WEATHER_OVERRIDES=['Follow the world','Always clear','Rain','Storm','Fog','Mist','Snow','Sandstorm',
  'Snowy climate (snow when the world rains)','Desert climate (sand when the world storms)','Misty climate (mist when the world is clear)'];
export const overrideOf=flags2=>((flags2??0)>>3)&15;
export function zoneWeather(flags2,world){
  if(!['rain','storm','fog'].includes(world))world='clear';
  switch(overrideOf(flags2)){
    case 1:return null;case 2:return 'rain';case 3:return 'storm';case 4:return 'fog';case 5:return 'mist';case 6:return 'snow';case 7:return 'sand';
    case 8:return world==='clear'?null:world==='fog'?'fog':'snow';
    case 9:return world==='storm'?'sand':null;
    case 10:return world==='clear'?'mist':world;
    default:return world==='clear'?null:world;
  }
}
// Each kind of weather has its own level, easing toward 1 while it is the weather here and back
// to 0 when it is not (in over about 3 s, out over about 5 s): leaving a foggy place, the fog
// thins away slowly, and one weather cross-fades into the next.
export class AmbientWeather {
  constructor(){this.layers=new Map();this.at=0;}
  draw(ctx,kind,now,w=384,h=384){
    const dt=Math.min(100,now-(this.at||now));this.at=now;
    if(kind&&!this.layers.has(kind))this.layers.set(kind,{level:0,parts:[]});
    for(const [k,layer] of this.layers){
      layer.level=k===kind?Math.min(1,layer.level+dt/3000):Math.max(0,layer.level-dt/5000);
      if(layer.level<=0&&k!==kind){this.layers.delete(k);continue;}
      this.drawLayer(ctx,k,layer,layer.level*layer.level*(3-2*layer.level),dt,now,w,h); // eased
    }
  }
  drawLayer(ctx,kind,layer,fade,dt,now,w,h){
    if(kind==='mist'){kind='fog';fade*=0.5;} // a light mist: half a fog
    ctx.save();
    if(kind==='fog'){
      for(let i=0;i<3;i++){const x=((now/(60+i*25))%(w*2))-w,y=h*(0.2+i*0.3);
        const g=ctx.createRadialGradient(x+w/2,y,10,x+w/2,y,w*0.7);g.addColorStop(0,`rgba(200,205,215,${0.22*fade})`);g.addColorStop(1,'rgba(200,205,215,0)');ctx.fillStyle=g;ctx.fillRect(0,0,w,h);}
      ctx.fillStyle=`rgba(190,195,205,${0.14*fade})`;ctx.fillRect(0,0,w,h);
    }else{
      const storm=kind==='storm';if(storm)kind='rain';
      const parts=layer.parts,want=storm?300:kind==='rain'?160:kind==='snow'?110:140;
      while(parts.length<want)parts.push({x:Math.random()*w,y:Math.random()*h,s:0.6+Math.random()*0.8});
      if(kind==='sand'){ctx.fillStyle=`rgba(200,170,110,${0.16*fade})`;ctx.fillRect(0,0,w,h);}
      for(const p of parts){
        if(kind==='rain'){p.y+=dt*0.55*p.s;p.x-=dt*0.08*p.s;}else if(kind==='snow'){p.y+=dt*0.04*p.s;p.x+=Math.sin(now/700+p.s*9)*0.3;}else{p.x+=dt*0.45*p.s;p.y+=Math.sin(now/300+p.s*7)*0.4;}
        if(p.y>h)p.y-=h;if(p.y<0)p.y+=h;if(p.x>w)p.x-=w;if(p.x<0)p.x+=w;
        if(kind==='rain'){ctx.strokeStyle=`rgba(170,190,255,${0.45*fade})`;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(p.x-2,p.y+9*p.s);ctx.stroke();}
        else if(kind==='snow'){ctx.fillStyle=`rgba(255,255,255,${0.8*fade})`;ctx.fillRect(p.x,p.y,1+p.s*1.5,1+p.s*1.5);}
        else{ctx.fillStyle=`rgba(225,195,130,${0.55*fade})`;ctx.fillRect(p.x,p.y,2,1);}
      }
      if(kind==='rain'){ctx.fillStyle=`rgba(40,50,80,${(storm?0.2:0.10)*fade})`;ctx.fillRect(0,0,w,h);}
    }
    ctx.restore();
  }
}

/* ------------------------------------------------------------------ 5. shadows */
// x, y: the sprite's top-left (drawn 16 px above its tile); the shadow sits at its feet.
export function drawShadow(ctx,x,y){ctx.save();ctx.fillStyle='rgba(0,0,0,0.28)';ctx.beginPath();ctx.ellipse(x+16,y+29,10,4,0,0,Math.PI*2);ctx.fill();ctx.restore();}

/* ------------------------------------------------------------------ 6. combat */
const whites=new WeakMap();
// A white silhouette of a sprite frame (a hit flash).
export function whiteFrame(frame){
  let c=whites.get(frame);if(c)return c;
  c=document.createElement('canvas');c.width=frame.width;c.height=frame.height;const x=c.getContext('2d');
  x.drawImage(frame,0,0);x.globalCompositeOperation='source-atop';x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);whites.set(frame,c);return c;
}
export class CombatFx {
  constructor(){this.hp=new Map();this.flash=new Map();this.last=new Map();this.fades=[];this.hurtAt=0;this.selfHp=null;this.mapId=null;}
  // Called once a frame with the monsters in view and your own state.
  update(monsters,state,mapId,now){
    if(mapId!==this.mapId){this.mapId=mapId;this.hp.clear();this.flash.clear();this.last.clear();this.fades=[];this.selfHp=null;}
    const present=new Set();
    for(const m of monsters??[]){present.add(m.instanceId);const before=this.hp.get(m.instanceId);if(before!==undefined&&m.hp<before)this.flash.set(m.instanceId,now+140);this.hp.set(m.instanceId,m.hp);}
    for(const [id,last] of this.last)if(!present.has(id)){if(last.hurt)this.fades.push({...last,start:now});this.last.delete(id);this.hp.delete(id);}
    if(state&&this.selfHp!==null&&state.maxHp>0&&this.selfHp-state.hp>=Math.max(3,state.maxHp*0.12))this.hurtAt=now;
    this.selfHp=state?.hp??null;
  }
  // After drawing a monster: remember its frame (for the death fade) and flash it if just hit.
  drawn(ctx,id,frame,x,y,hurt,now){
    this.last.set(id,{frame,x,y,hurt});
    if((this.flash.get(id)??0)>now){ctx.save();ctx.globalAlpha=0.75*((this.flash.get(id)-now)/140);ctx.drawImage(whiteFrame(frame),x,y,32,32);ctx.restore();}
  }
  drawFades(ctx,now){
    this.fades=this.fades.filter(f=>now-f.start<500);
    for(const f of this.fades){const t=(now-f.start)/500;ctx.save();ctx.globalAlpha=1-t;ctx.drawImage(f.frame,f.x,f.y-t*8,32,32);ctx.restore();}
  }
  // A red edge on the view after a heavy hit.
  drawHurt(ctx,now,w=384,h=384){
    const t=1-(now-this.hurtAt)/450;if(t<=0)return;
    const g=ctx.createRadialGradient(w/2,h/2,w*0.3,w/2,h/2,w*0.75);g.addColorStop(0,'rgba(200,0,0,0)');g.addColorStop(1,`rgba(200,0,0,${0.45*t})`);
    ctx.save();ctx.fillStyle=g;ctx.fillRect(0,0,w,h);ctx.restore();
  }
}

/* ------------------------------------------------------------------ 7. water */
// Water and dust by tile (map makers' tiles, not colours): water is ground 10 and the shore set
// (water with beach); dust is sand ground and the dirt path pieces.
// Water tiles in the sheet: 1-21 and 28 (river bends, banks and joins), 554-567 (more shores).
const SHORE_PIECES=new Set([...Array.from({length:21},(_,i)=>i+1),28,...Array.from({length:14},(_,i)=>i+554)]);
export const isWaterTile=t=>SHORE_PIECES.has(t.ground)||SHORE_PIECES.has(t.ground2)||SHORE_PIECES.has(t.bg1);
const SAND=new Set([30,75,1395,1396,1397,1401,1402,1404]),PATHS=new Set([64,65,66,67,68,69,70,71,72,73,74]);
export const dustTile=t=>SAND.has(t.ground)||SAND.has(t.ground2)||PATHS.has(t.ground2)||PATHS.has(t.bg1);
// A well-mixed 32-bit hash of four integers (positions, glint number, cycle).
const hash32=(a,b,c,d)=>{let h=Math.imul(a|0,0x27d4eb2d)^Math.imul(b|0,0x165667b1)^Math.imul(c|0,0x9e3779b1)^Math.imul(d|0,0x85ebca77);
  h^=h>>>15;h=Math.imul(h,0x2c1b3c6d);h^=h>>>12;h=Math.imul(h,0x297a2d39);h^=h>>>15;return h>>>0;};
// The shimmer follows the water's own pixels: each tile's lower layers (ground, ground 2,
// background) are drawn once into a mask of their water-coloured pixels, so shore and edge
// tiles shimmer only where they show water. drawLayers(ctx2d, tile) draws those layers at 0,0.
export class WaterShimmer {
  constructor(drawLayers){this.drawLayers=drawLayers;this.masks=new Map();this.scratch=null;}
  mask(t){
    const key=`${t.ground},${t.ground2},${t.bg1}`;if(this.masks.has(key))return this.masks.get(key);
    // Only real water: plain water (ground 10) and the shore pieces (where fishing spots are);
    // blue floors and stones elsewhere are not water, whatever their colour.
    if(!isWaterTile(t)){this.masks.set(key,null);return null;}
    if(this.budget!==undefined&&this.budget<=0)return undefined;if(this.budget!==undefined)this.budget--;
    if(!this.scratch){this.scratch=document.createElement('canvas');this.scratch.width=this.scratch.height=32;}
    const x=this.scratch.getContext('2d',{willReadFrequently:true});x.clearRect(0,0,32,32);this.drawLayers(x,t);
    const d=x.getImageData(0,0,32,32),p=d.data;let n=0;
    for(let i=0;i<p.length;i+=4){const water=p[i+3]>200&&p[i+2]>p[i]+28&&p[i+2]>=p[i+1]-6;if(water){p[i]=205;p[i+1]=230;p[i+2]=255;p[i+3]=255;n++;}else p[i+3]=0;}
    // At least 120 of 1024 pixels: real water, not a few blue flowers or gems in a tile's art.
    let m=null;if(n>=120){m=document.createElement('canvas');m.width=m.height=32;m.getContext('2d').putImageData(d,0,0);
      m.water=new Uint8Array(1024);for(let i=0;i<1024;i++)m.water[i]=p[i*4+3]?1:0;}
    this.masks.set(key,m);if(this.masks.size>3000)this.masks.delete(this.masks.keys().next().value);return m;
  }
  // The average colour of a tile as drawn (its lower layers together), its middle: footstep dust
  // on a path drawn over grass, too. Cached by the layers.
  feetColour(t){
    const key=`${t.ground},${t.ground2},${t.bg1}`;this.colours??=new Map();if(this.colours.has(key))return this.colours.get(key);
    if(!this.scratch){this.scratch=document.createElement('canvas');this.scratch.width=this.scratch.height=32;}
    const x=this.scratch.getContext('2d',{willReadFrequently:true});x.clearRect(0,0,32,32);this.drawLayers(x,t);
    const p=x.getImageData(8,10,16,14).data;let r=0,g=0,b=0,n=0;for(let i=0;i<p.length;i+=4){if(p[i+3]<128)continue;r+=p[i];g+=p[i+1];b+=p[i+2];n++;}
    const c=n?[r/n,g/n,b/n]:null;this.colours.set(key,c);if(this.colours.size>3000)this.colours.delete(this.colours.keys().next().value);return c;
  }
  // Is the spot (px, py) inside a tile (0-31) water? (Footstep ripples.)
  wetAt(t,px,py){const m=this.mask(t);if(!m?.water)return false;let n=0;for(let dy=-2;dy<=2;dy++)for(let dx=-3;dx<=3;dx++){const x=Math.max(0,Math.min(31,px+dx)),y=Math.max(0,Math.min(31,py+dy));n+=m.water[y*32+x];}return n>=18;}
  // tiles: those in view. Masks are made at most 24 a frame (new ground is ready in a moment).
  draw(ctx,tiles,now){
    this.budget=24;ctx.save();
    for(const t of tiles){
      const m=this.mask(t);if(!m)continue;
      const phase=now/900+(t.x*0.7+t.y*0.45);
      ctx.globalAlpha=0.045+0.025*Math.sin(phase);ctx.drawImage(m,t.x*32,t.y*32);
      // Glints: short streaks of different lengths at their own places in the tile, drifting
      // slowly sideways and fading in and out at their own pace (cut to the water's pixels).
      for(let k=0;k<4;k++){
        // Each glint has its own period and phase; every time it comes back (a new cycle) it
        // picks a new place, length and drift, so tiles never repeat the same pattern.
        const base=hash32(t.x,t.y,k,0),period=2200+(base%2800),phase=(base>>>12)%period;
        const cycle=Math.floor((now+phase)/period),life=((now+phase)%period)/period,fade=Math.sin(life*Math.PI);
        if(fade<0.05)continue;
        const h=hash32(t.x,t.y,k,cycle+1),len=3+(h%11),gy=1+((h>>>5)%30),dir=(h>>>10)&1?1:-1;
        const gx=Math.max(0,Math.min(32-len,((h>>>12)%(33-len))+Math.round(dir*life*5)));
        ctx.globalAlpha=0.18*fade;ctx.drawImage(m,gx,gy,len,1,t.x*32+gx,t.y*32+gy,len,1);
        if(len>7&&((h>>>20)&1)&&gy<31){ctx.globalAlpha=0.09*fade;ctx.drawImage(m,gx+2,gy+1,len-4,1,t.x*32+gx+2,t.y*32+gy+1,len-4,1);}
      }
    }
    ctx.restore();
  }
}

/* ------------------------------------------------------------------ 8. particles and drop glows */
export class Particles {
  constructor(){this.items=[];this.at=0;}
  emit(x,y,{color='255,170,60',count=1,spread=6,rise=0.02,life=600}={}){
    for(let i=0;i<count&&this.items.length<400;i++)this.items.push({x:x+(Math.random()-0.5)*spread,y:y+(Math.random()-0.5)*spread,vx:(Math.random()-0.5)*0.03,vy:-rise-Math.random()*0.02,born:performance.now(),life,color});
  }
  draw(ctx,now){
    const dt=Math.min(100,now-(this.at||now));this.at=now;
    this.items=this.items.filter(p=>now-p.born<p.life);
    ctx.save();ctx.globalCompositeOperation='lighter';
    for(const p of this.items){p.x+=p.vx*dt;p.y+=p.vy*dt;const a=1-(now-p.born)/p.life;ctx.fillStyle=`rgba(${p.color},${(0.8*a).toFixed(3)})`;ctx.fillRect(p.x,p.y,2,2);}
    ctx.restore();
  }
}
// A soft pulsing glow under a dropped item of a rarity colour (hud.mjs RARITY).
export function drawDropGlow(ctx,x,y,color,now){
  const r=13+2*Math.sin(now/300+x*0.1),g=ctx.createRadialGradient(x+16,y+16,2,x+16,y+16,r);
  g.addColorStop(0,color+'aa');g.addColorStop(1,color+'00');ctx.save();ctx.fillStyle=g;ctx.fillRect(x+16-r,y+16-r,r*2,r*2);ctx.restore();
}

/* ------------------------------------------------------------------ 9. transitions */
export class Transition {
  constructor(){this.start=-1e9;this.key=null;this.pos=null;}
  // A new map, or a jump of more than three tiles (a warp), starts a fade from black.
  note(mapKey,x,y,now){
    const jumped=this.pos&&(Math.abs(this.pos.x-x)>3||Math.abs(this.pos.y-y)>3);
    if((this.key!==null&&mapKey!==this.key)||jumped)this.start=now;
    this.key=mapKey;this.pos={x,y};
  }
  draw(ctx,now,w=384,h=384){const t=1-(now-this.start)/320;if(t<=0)return;ctx.save();ctx.fillStyle=`rgba(0,0,0,${t.toFixed(3)})`;ctx.fillRect(0,0,w,h);ctx.restore();}
}

/* ------------------------------------------------------------------ 10. Scale2x */
// The Scale2x (AdvMAME2x) pixel-art doubling: edges between flat colours come out smoothed
// instead of stair-stepped. Returns a canvas twice the size of `source`.
export function scale2x(source){
  const w=source.width,h=source.height,src=source.getContext?source:(()=>{const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(source,0,0);return c;})();
  const inp=new Uint32Array(src.getContext('2d').getImageData(0,0,w,h).data.buffer);
  const out=document.createElement('canvas');out.width=w*2;out.height=h*2;const ox=out.getContext('2d'),img=ox.createImageData(w*2,h*2),o=new Uint32Array(img.data.buffer),W=w*2;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const P=inp[y*w+x],A=y>0?inp[(y-1)*w+x]:P,B=x<w-1?inp[y*w+x+1]:P,C=x>0?inp[y*w+x-1]:P,D=y<h-1?inp[(y+1)*w+x]:P;
    let e0=P,e1=P,e2=P,e3=P;
    if(C===A&&C!==D&&A!==B)e0=A;if(A===B&&A!==C&&B!==D)e1=B;if(D===C&&D!==B&&C!==A)e2=C;if(B===D&&B!==A&&D!==C)e3=D;
    const i=(y*2)*W+x*2;o[i]=e0;o[i+1]=e1;o[i+W]=e2;o[i+W+1]=e3;
  }
  ox.putImageData(img,0,0);return out;
}

/* ------------------------------------------------------------------ batch 2 */
// Walls (attribute 1) cast a soft shadow onto open ground to their south (a few pixels).
// tileAt(x, y) → tile; drawn over the ground layers, under the figures.
export function drawWallShadows(ctx,tileAt,x0,y0,x1,y1){
  ctx.save();
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
    const t=tileAt(x,y);if(!t||t.att!==1)continue;const below=tileAt(x,y+1);if(!below||below.att===1)continue;
    const g=ctx.createLinearGradient(0,(y+1)*32,0,(y+1)*32+12);g.addColorStop(0,'rgba(0,0,0,0.30)');g.addColorStop(1,'rgba(0,0,0,0)');
    ctx.fillStyle=g;ctx.fillRect(x*32,(y+1)*32,32,12);
  }
  ctx.restore();
}
// Blue (magic) flames glow cool; the rest warm.
const BLUE_FIRES=new Set([209,210,870,871]);
export const glowColorOf=layers=>layers.some(v=>BLUE_FIRES.has(v))?'blue':'warm';

// The stat bars ease toward their values; a pale trail shows what was just lost.
export class BarAnim {
  constructor(){this.v=new Map();this.trail=new Map();this.at=0;}
  // targets: {key: fraction 0-1}; returns {key: {shown, trail}} and whether it is still moving.
  step(targets,now){
    const dt=Math.min(100,now-(this.at||now));this.at=now;let moving=false;const out={};
    for(const [k,target] of Object.entries(targets)){
      let v=this.v.get(k)??target,tr=this.trail.get(k)??target;
      v=v<target?Math.min(target,v+dt/400):Math.max(target,v-dt/150); // rises over ~0.4 s, falls quickly
      tr=tr>v?Math.max(v,tr-dt/900):v;                                 // the trail drains after
      this.v.set(k,v);this.trail.set(k,tr);out[k]={shown:v,trail:tr};if(Math.abs(v-target)>0.001||tr-v>0.001)moving=true;
    }
    return {bars:out,moving};
  }
}

// Level up: a golden flash over the view.
export function drawLevelFlash(ctx,since,w=384,h=384){
  const t=1-since/900;if(t<=0)return;
  const g=ctx.createRadialGradient(w/2,h/2,10,w/2,h/2,w*0.7);g.addColorStop(0,`rgba(255,225,120,${0.35*t})`);g.addColorStop(1,`rgba(255,200,60,${0.12*t})`);
  ctx.save();ctx.fillStyle=g;ctx.fillRect(0,0,w,h);ctx.restore();
}

// Ambient life outdoors: butterflies over grass by day, fireflies at night (drawn after the
// light map, so they glow in the dark). Kept near the camera; a few at a time.
// A soft firefly glow drawn once: a bright core and a faint halo (fireflies are drawn from it,
// scaled, instead of a new gradient each frame).
let fireflyImage=null;
function fireflyGlow(){
  if(fireflyImage||typeof document==='undefined')return fireflyImage;
  const c=document.createElement('canvas');c.width=c.height=32;const x=c.getContext('2d'),g=x.createRadialGradient(16,16,0,16,16,16);
  g.addColorStop(0,'rgba(240,255,170,1)');g.addColorStop(0.12,'rgba(220,255,130,0.95)');g.addColorStop(0.3,'rgba(200,255,110,0.35)');g.addColorStop(1,'rgba(200,255,110,0)');
  x.fillStyle=g;x.fillRect(0,0,32,32);return fireflyImage=c;
}
export class AmbientLife {
  constructor(){this.items=[];this.at=0;}
  update(now,{day,outdoors,cam,isGrass}){
    const dt=Math.min(100,now-(this.at||now));this.at=now;
    // How many: varies by place (a 12x12 block) and by the time (every 5 minutes): often none or
    // a few, now and then more, a swarm only rarely. Counted for the view; they live in a ring a
    // little wider than the view (M px each side), so the ones ahead are there before you arrive.
    const bx=Math.floor((cam.x+192)/384),by=Math.floor((cam.y+192)/384),slot=Math.floor(Date.now()/300000);
    let h=Math.imul(bx*73856093^by*19349663^slot*83492791,0x9e3779b1)>>>0;h=(h^(h>>>15))>>>0;const r=(h%1000)/1000;
    const inView=!outdoors?0:day?(r<0.35?0:Math.round(1+r*5)):(r<0.3?0:r<0.8?Math.round(2+(r-0.3)*8):r<0.95?Math.round(6+(r-0.8)*27):Math.round(12+(r-0.95)*120));
    const M=160,area=((384+2*M)/384)**2,want=Math.round(inView*area),kind=day?'butterfly':'firefly';
    const x0=cam.x-M,y0=cam.y-M,x1=cam.x+384+M,y1=cam.y+384+M;
    this.items=this.items.filter(b=>b.kind===kind&&b.x>x0-32&&b.x<x1+32&&b.y>y0-32&&b.y<y1+32&&now-b.born<b.life);
    // The first fill (a new place or nightfall) may be anywhere; after that, new ones start off
    // screen and drift in, never popping up in view.
    const first=this.items.length===0;
    for(let tries=0;this.items.length<want&&tries<30;tries++){
      const x=x0+Math.random()*(x1-x0),y=y0+Math.random()*(y1-y0);
      if(!first&&x>cam.x-16&&x<cam.x+400&&y>cam.y-16&&y<cam.y+400)continue;
      if(!isGrass(Math.floor(x/32),Math.floor(y/32)))continue;
      // Sizes: most small, some bigger (a skewed spread, 0.5-2).
      const u=Math.random();
      this.items.push({kind,x,y,born:first?now-Math.random()*4000:now,life:9000+Math.random()*12000,seed:Math.random()*1000,size:0.5+u*u*1.5,color:['#ffd34d','#ffffff','#8ad8ff','#ff9ad5'][Math.floor(Math.random()*4)]});
    }
    for(const b of this.items){const s=b.seed;
      if(b.kind==='butterfly'){b.x+=Math.sin(now/900+s)*dt*0.03;b.y+=Math.cos(now/1300+s*1.7)*dt*0.02;}
      else{b.x+=Math.sin(now/1700+s)*dt*0.012;b.y+=Math.cos(now/2100+s*1.3)*dt*0.01;}}
    this.cam=cam;
  }
  draw(ctx,now,night){
    ctx.save();const cam=this.cam,img=night?fireflyGlow():null;
    for(const b of this.items){
      if(cam&&(b.x<cam.x-24||b.x>cam.x+408||b.y<cam.y-24||b.y>cam.y+408))continue;
      const age=now-b.born,fade=Math.min(1,age/800,(b.life-age)/800);if(fade<=0)continue;
      if(b.kind==='butterfly'&&!night){const k=b.size??1,flap=(Math.abs(Math.sin(now/90+b.seed))*2+0.5)*k,hgt=Math.max(1,Math.round(2*k));ctx.globalAlpha=0.9*fade;ctx.fillStyle=b.color;
        ctx.fillRect(b.x-flap,b.y,flap,hgt);ctx.fillRect(b.x+1,b.y,flap,hgt);ctx.fillStyle='#222';ctx.fillRect(b.x,b.y,1,hgt);}
      else if(b.kind==='firefly'&&night&&img){const pulse=0.25+0.75*Math.max(0,Math.sin(now/600+b.seed*3));ctx.globalCompositeOperation='lighter';
        const R=7*(b.size??1);ctx.globalAlpha=Math.min(1,0.9*pulse*fade);ctx.drawImage(img,b.x-R,b.y-R,R*2,R*2);ctx.globalCompositeOperation='source-over';}
    }
    ctx.restore();
  }
}

// Footsteps leave a puff of dust on dirt and sand, and a ripple on water-coloured ground.
export class StepMarks {
  constructor(){this.items=[];}
  add(kind,x,y,now){if(this.items.length<60)this.items.push({kind,x,y,born:now,seed:Math.random(),size:0.65+Math.random()*0.75,puffs:3+Math.floor(Math.random()*3)});}
  draw(ctx,now){
    this.items=this.items.filter(m=>now-m.born<(m.kind==='ripple'?700:450));
    ctx.save();
    for(const m of this.items){const t=(now-m.born)/(m.kind==='ripple'?700:450);
      if(m.kind==='ripple'){ctx.strokeStyle=`rgba(220,240,255,${0.45*(1-t)})`;ctx.lineWidth=1;ctx.beginPath();ctx.ellipse(m.x,m.y,3+t*9,1.5+t*4,0,0,Math.PI*2);ctx.stroke();}
      else{ctx.fillStyle=`rgba(200,175,130,${0.55*(1-t)})`;const k=m.size??1;for(let i=0;i<(m.puffs??4);i++){const a=m.seed*6+i*1.6,q=0.75+0.5*((m.seed*7+i*0.37)%1);ctx.beginPath();ctx.arc(m.x+Math.cos(a)*(3+t*8)*k,m.y-t*4*k+Math.sin(a)*2,(2+t*2.5)*k*q,0,Math.PI*2);ctx.fill();}}
    }
    ctx.restore();
  }
}
// What a ground tile is underfoot, from its average colour: 'dust' (dirt, sand), else null.
export function groundKind(rgb){if(!rgb)return null;const [r,g,b]=rgb;return r>=g&&g>=b&&r-b>=18&&r>=45?'dust':null;}

// Crossing a map edge: a short sweep from the side you walked out of, instead of a fade.
export class EdgeSweep {
  constructor(){this.start=-1e9;this.dir=0;}
  begin(dir,now){this.start=now;this.dir=dir;}
  draw(ctx,now,w=384,h=384){
    const t=(now-this.start)/350;if(t<0||t>=1)return;
    // dir: 0 up, 1 down, 2 left, 3 right (you moved that way: the new map slides in from it)
    const horiz=this.dir>=2,sign=this.dir===1||this.dir===3?1:-1,edge=(1-t)*(horiz?w:h);
    ctx.save();
    const g=horiz?ctx.createLinearGradient(sign>0?w-edge:edge,0,sign>0?w-edge+60:edge-60,0):ctx.createLinearGradient(0,sign>0?h-edge:edge,0,sign>0?h-edge+60:edge-60);
    g.addColorStop(0,`rgba(0,0,0,${0.6*(1-t)})`);g.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=g;
    if(horiz)ctx.fillRect(sign>0?w-edge:0,0,edge,h);else ctx.fillRect(0,sign>0?h-edge:0,w,edge);
    ctx.restore();
  }
}
