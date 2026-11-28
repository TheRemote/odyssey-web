// Lighting and weather, ported from the original client's odysseydll
// (OdysseyDLL/MainDll.cpp CreateLightMap/UpdateLightMap/ShadeMap, Rain16/Snow16)
// and DirectXClient/modLighting.bas. The light map holds a per-pixel brightness
// 0–255; the frame is multiplied by it (drawn here as a black overlay).
const INDOOR_LIGHT=40,ALWAYS_DARK_LIGHT=130,PLAYER_RADIUS=80;
const bit=(v,b)=>(v&(1<<b))!==0;

export class Lighting {
  constructor(){
    this.base=new Uint8ClampedArray(384*384);this.map=new Uint8ClampedArray(384*384);
    this.key='';this.canvas=null;this.image=null;
  }
  // modLighting UpdateLights: indoor/always-dark maps ignore the outdoor level.
  darkness(map,outdoor){
    const indoors=bit(map.flags,1),dark=bit(map.flags,2);
    return dark?ALWAYS_DARK_LIGHT:indoors?INDOOR_LIGHT:outdoor;
  }
  // ShadePixel: Att 20 (dampening) and Att 22 (outdoor) tiles opt pixels out of the
  // light sources and give them the ambient or outdoor alpha instead.
  shade(tiles,x,y,ambientAlpha,outdoorAlpha){
    const t=tiles[(y>>5)*12+(x>>5)];let shade=true,alpha=ambientAlpha;
    if(t.att===20){
      const d=t.attData;
      if(d[1]===0&&d[2]===0)shade=false;
      else{
        const fx=(x>>5)*32,fy=(y>>5)*32;
        if(d[1]>0)if(bit(d[0],2)?x<fx+d[1]:x>fx+d[1])shade=false;
        if(d[2]>0)if(bit(d[0],0)?y<fy+d[2]:y>fy+d[2])shade=false;
      }
      if(!shade)alpha=bit(d[3],1)?outdoorAlpha:ambientAlpha;
    }
    if(t.att===22||t.att2===22){shade=false;alpha=outdoorAlpha;}
    return shade?-1:alpha;
  }
  addLight(target,tiles,lx,ly,radius,intensity,ambientAlpha,outdoorAlpha){
    if(!(intensity>0&&radius>0))return;
    const r=radius*radius,sx=Math.max(0,lx-radius),sy=Math.max(0,ly-radius),ex=Math.min(383,lx+radius),ey=Math.min(383,ly+radius);
    for(let y=sy;y<=ey;y++)for(let x=sx;x<=ex;x++){
      const d=(x-lx)*(x-lx)+(y-ly)*(y-ly);if(d>r)continue;
      const s=this.shade(tiles,x,y,ambientAlpha,outdoorAlpha),i=y*384+x;
      if(s<0)target[i]=Math.min(255,target[i]+(intensity-Math.floor(d*intensity/r)));else target[i]=s;
    }
  }
  // CreateLightMap: ambient base plus permanent map lights (Att 19).
  build(map,outdoor){
    const darkness=this.darkness(map,outdoor),ambientAlpha=255-darkness,outdoorAlpha=255-outdoor;
    for(let y=0;y<384;y++)for(let x=0;x<384;x++){const s=this.shade(map.tiles,x,y,ambientAlpha,outdoorAlpha);this.base[y*384+x]=s<0?ambientAlpha:s;}
    for(const t of map.tiles)if(t.att===19)this.addLight(this.base,map.tiles,t.x*32+16,t.y*32+16,t.attData[0],t.attData[1]||darkness,ambientAlpha,outdoorAlpha);
    return {darkness,ambientAlpha,outdoorAlpha};
  }
  // UpdateLightMap + ShadeMap. lights: [{x,y}] centres of players carrying light.
  draw(ctx,map,outdoor,lights){
    const key=`${map.id}:${map.version}:${outdoor}`;
    if(key!==this.key){this.key=key;this.params=this.build(map,outdoor);}
    const {darkness,ambientAlpha,outdoorAlpha}=this.params;
    if(darkness===0&&outdoor===0&&!map.tiles.some(t=>t.att===20||t.att===22||t.att2===22))return;
    this.map.set(this.base);
    for(const l of lights)this.addLight(this.map,map.tiles,Math.round(l.x),Math.round(l.y),PLAYER_RADIUS,darkness,ambientAlpha,outdoorAlpha);
    if(!this.canvas){this.canvas=document.createElement('canvas');this.canvas.width=this.canvas.height=384;this.image=this.canvas.getContext('2d').createImageData(384,384);}
    const px=this.image.data;let any=false;
    for(let i=0;i<this.map.length;i++){const a=255-this.map[i];px[i*4+3]=a;if(a)any=true;}
    if(!any)return;
    this.canvas.getContext('2d').putImageData(this.image,0,0);
    ctx.save();ctx.imageSmoothingEnabled=true;ctx.drawImage(this.canvas,0,0,384,384);ctx.restore();
  }
}

// RGB565 patterns from MainDll.cpp PixRain (10×3) and PixSnow (5×5).
const RAIN=[[0,0,0],[0,0,0],[0,17,12], [0,0,0],[0,0,0],[0,24,18], [0,0,0],[0,13,9],[0,15,11], [0,0,0],[0,27,19],[0,22,15],
  [0,28,19],[0,26,18],[0,0,0], [0,26,18],[0,35,19],[0,0,0], [0,21,13],[0,42,25],[0,0,0], [0,44,25],[0,0,0],[0,0,0],
  [0,51,28],[0,0,0],[0,0,0], [0,48,26],[0,0,0],[0,0,0]];
const C='0,63,31',W='31,63,31',Z='0,0,0';
const SNOW=[[Z,C,C,C,Z],[C,W,W,W,C],[C,W,W,W,C],[C,W,W,W,C],[Z,C,C,C,Z]].flat().map(s=>s.split(',').map(Number));
function sprite(pixels,w,h){
  const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d'),img=x.createImageData(w,h);
  pixels.forEach(([r,g,b],i)=>{if(!r&&!g&&!b)return;img.data.set([Math.round(r*255/31),Math.round(g*255/63),Math.round(b*255/31),255],i*4);});
  x.putImageData(img,0,0);return c;
}
const rand=()=>Math.floor(Math.random()*32768);

export class Weather {
  constructor(){this.rain=null;this.snow=null;this.tick=0;}
  initRain(){this.rain=Array.from({length:255},()=>{const life=12+(rand()>>10);return {life,x:Math.floor(rand()/86),y:Math.floor(rand()/84)-life*6};});}
  initSnow(){this.snow=Array.from({length:150},()=>{const life=20+(rand()>>10);return {life,x:Math.floor(rand()/86),y:Math.floor(rand()/84)-life,dir:0,fade:rand()%2?Math.floor(rand()/32767*255):255};});}
  step(){
    for(const d of this.rain??[]){d.y+=6+rand()%4;d.life--;if(d.y>384||d.life<=0){d.life=12+(rand()>>11);d.x=Math.floor(rand()/86);d.y=Math.floor(rand()/84)-d.life*6;}}
    for(const f of this.snow??[]){
      if(f.fade===255){f.y+=1;const c=rand();if(c<10000){f.dir=2;f.x--;}else if(c>22767){f.dir=1;f.x++;}else if(f.dir===1)f.x++;else if(f.dir===2)f.x--;}
      f.life--;
      if(f.y>384){f.life=20+(rand()>>10);f.x=Math.floor(rand()/86);f.y=Math.floor(rand()/84)-f.life;f.fade=255;}
      if(f.life<=0){if(f.fade>=5){f.fade-=5;f.life=1;}else{f.life=20+(rand()>>10);f.x=Math.floor(rand()/86);f.y=Math.floor(rand()/84)-f.life;f.fade=255;}}
    }
  }
  // Drawn only outdoors (modOdyssey.bas DrawNextFrame: If Indoors = False).
  draw(ctx,map,now){
    const raining=!bit(map.flags,1)&&bit(map.flags2,0),snowing=!bit(map.flags,1)&&bit(map.flags2,1);
    if(raining&&!this.rain)this.initRain();if(!raining)this.rain=null;
    if(snowing&&!this.snow)this.initSnow();if(!snowing)this.snow=null;
    if(!this.rain&&!this.snow)return;
    if(now>=this.tick){this.step();this.tick=now+50;}
    this.rainSprite??=sprite(RAIN,3,10);this.snowSprite??=sprite(SNOW,5,5);
    for(const d of this.rain??[])ctx.drawImage(this.rainSprite,d.x,d.y);
    ctx.save();for(const f of this.snow??[]){ctx.globalAlpha=f.fade/255;ctx.drawImage(this.snowSprite,f.x,f.y);}ctx.restore();
  }
}
