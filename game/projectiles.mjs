// Server-side adaptation of client pttProject: modOdyssey.bas1629-1717.
// One active projectile; source speed1 at >=26ms render cadence,8px steps.
const vb=x=>{const n=Math.round(x);return x%1===.5&&n%2?n-1:n;};
import {randomUUID} from 'node:crypto';
export class Projectiles {
  constructor({combat,now=Date.now}) {this.combat=combat;this.now=now;}
  launch(s,map,payload) {
    if(s.projectile||!this.combat.supported(s,map)||this.combat.ready(s)||s.state.hp<=0||(map.flags&32)||!Number.isInteger(payload?.type)||payload.type<1||payload.type>255||!Number.isInteger(payload.damage)||payload.damage<0||payload.damage>255)return {ok:false,event:'blocked',message:'Unsupported or busy projectile context.'};
    const direction=Number.isInteger(payload.direction)&&payload.direction>=0&&payload.direction<=3?payload.direction:s.state.direction;
    s.projectile={id:randomUUID(),mapId:map.id,x:s.state.x*32,y:s.state.y*32,direction,damage:payload.damage,type:payload.type,magic:payload.magic!==false,nextAt:this.now()+26};
    delete s.effect;
    return {ok:true};
  }
  describe(s) {
    const p=s.projectile;
    if(p && p.mapId===s.state.mapId && s.state.hp>0)return {id:p.id,mapId:p.mapId,x:p.x,y:p.y,direction:p.direction,type:p.type??10,phase:'travel',at:p.nextAt-26};
    const e=s.effect;return e&&e.mapId===s.state.mapId&&s.state.hp>0&&this.now()-e.at<208?{...e}:null;
  }
  stop(s,p) {s.effect={id:p.id,mapId:p.mapId,x:Math.max(0,Math.min(352,p.x)),y:Math.max(0,Math.min(352,p.y)),direction:p.direction,type:p.type??10,phase:'impact',at:this.now()};delete s.projectile;}
  advance(s,map) {
    const p=s.projectile;if(!p)return null;
    if(p.mapId!==map.id||s.state.hp<=0||!this.combat.supported(s,map)){delete s.projectile;return null;}
    const [dx,dy]=[[0,-1],[0,1],[-1,0],[1,0]][p.direction];
    for(let count=0;count<48&&this.now()>=p.nextAt;count++) {
      const oldX=vb(p.x/32),oldY=vb(p.y/32);p.x+=dx*8;p.y+=dy*8;p.nextAt+=26;
      if(p.x<0||p.x>352||p.y<0||p.y>352){this.stop(s,p);return {ok:true,event:'projectileEnd',message:''};}
      const x=vb(p.x/32),y=vb(p.y/32),tile=this.combat.tile(map,x,y);
      if(!tile||[1,2,3,14,16].includes(tile.att)||[1,14,16].includes(tile.att2)||(tile.att===19&&(tile.attData[2]&1))||(tile.att===20&&(tile.attData[3]&1))||!this.combat.walls(map,oldX,oldY,p.direction)) {this.stop(s,p);return {ok:true,event:'projectileEnd',message:''};}
      const m=s.combat?.monsters.find(m=>m.x===x&&m.y===y);
      if(m){this.stop(s,p);return p.magic===false&&this.combat.physicalHit?this.combat.physicalHit(s,map,m,p.damage):this.combat.magicHit(s,map,m,p.damage);}
      const blocker=this.combat.projectileBlocker?.(s,map,x,y);
      if(blocker!=null){this.stop(s,p);return p.damage>0?this.combat.projectileHitPlayer(s,map,blocker,p.damage,p.magic!==false):{ok:true,event:'projectileEnd',message:''};}
    }
    return null;
  }
}
