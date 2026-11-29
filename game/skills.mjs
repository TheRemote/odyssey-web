// Original skills (fishing, mining, lumberjacking; cooking/enchanting/smithing
// are staff-only placeholders). The original split one action across client
// and server; the web server owns all of it:
//  - DirectXClient/modSkills.bas UseSkill: not dead, 500 ms between uses (the
//    timer restarts on every attempt), facing a water/ore/tree tile (attribute
//    13/14/16), at least 5 energy.
//  - Server/modSkills.bas ProcessSkillData: costs 5 energy; success when
//    Int(Rnd*100)+1 <= 20+Level/5; a success gives 1 skill experience (level up
//    at Int(5*Level^1.3)), rolls the reward, runs CATCHFISH/MINEORE/CHOPLUMBER
//    with Parameter(1)=reward, then GiveObj; the map sees the player's swing and
//    a "Caught/Mined/Chopped" float text. Other skills run SKILL<n>.
//  - DirectXClient/modSkills.bas ProcessUsedSkill/ProcessSkillLevelUp: chat lines.
// Reward objects are the original World settings (data/source/tables/Data.csv
// columns ObjSmallFish..ObjHighOre, data/source/schema.sql), asserted by tests.
import {giveObject} from './inventory.mjs';

export const MAX_SKILL=10;
export const SKILL_OBJECTS=Object.freeze({smallFish:153,mediumFish:152,largeFish:148,lumber:215,lowOre:216,medOre:217,highOre:218});
export const SKILLS=Object.freeze({
  1:Object.freeze({name:'Fishing',noun:'fishing',tile:13,verb:'fish',script:'CATCHFISH',float:'Caught',description:'Catch Fish or whatever else may be lurking in the water.'}),
  2:Object.freeze({name:'Mining',noun:'mining',tile:14,verb:'mine',script:'MINEORE',float:'Mined',description:'Dig beneath the earth to find Ore for blacksmithing.'}),
  3:Object.freeze({name:'Lumberjacking',noun:'lumberjacking',tile:16,verb:'chop',script:'CHOPLUMBER',description:'Chop trees to get lumber.'}),
  4:Object.freeze({name:'Cooking',noun:'cooking',staff:true,description:'Cook stuff'}),
  5:Object.freeze({name:'Enchanting',noun:'enchanting',staff:true,description:'Enchant stuff'}),
  6:Object.freeze({name:'Smithing',noun:'smithing',staff:true,description:'Smith stuff'}),
});
const DIRECTIONS=[[0,-1],[0,1],[-1,0],[1,0]];
const LONG_MAX=2147483647;
const YELLOW=14,WHITE=15,LIGHT_RED=12,LIGHT_CYAN=11;
const validSkill=n=>Number.isInteger(n)&&n>=1&&n<=MAX_SKILL;

// Experience needed for the next level (VB Int(5 * Level ^ 1.3)).
export const nextSkillLevel=level=>Math.floor(5*level**1.3);
// Saved as session.skills = {"<n>": {level: 0-255, experience: 0-Long}}.
export function validSkills(skills){
  return skills===undefined||(!!skills&&typeof skills==='object'&&!Array.isArray(skills)&&Object.entries(skills).every(([k,r])=>validSkill(Number(k))&&String(Number(k))===k
    &&r&&typeof r==='object'&&Number.isInteger(r.level)&&r.level>=0&&r.level<=255&&Number.isInteger(r.experience)&&r.experience>=0&&r.experience<=LONG_MAX&&Object.keys(r).length===2));
}
export function readSkill(session,n){
  if(!validSkill(n))return null;
  const r=session?.skills?.[n];return {level:r?.level??0,experience:r?.experience??0};
}
function write(session,n,record){(session.skills??={})[n]=record;}
function levelUpNotice(n,level){const s=SKILLS[n];return s?{text:`Your ${s.noun} skill has increased to level ${level}!`,color:LIGHT_RED}:null;}
// modScript.bas SetPlayerSkillLevel. Returns the level-up chat line, if any.
export function setSkillLevel(session,n,level){
  if(!validSkill(n)||!Number.isInteger(level)||level<0||level>255)return null;
  write(session,n,{level,experience:0});return levelUpNotice(n,level);
}
// modScript.bas GivePlayerSkillExp and the +1 of a successful use.
export function giveSkillExp(session,n,amount){
  const r=readSkill(session,n);if(!r||r.level>=255||!Number.isInteger(amount))return null;
  r.experience=Math.max(0,Math.min(LONG_MAX,r.experience+amount));
  if(r.experience>=nextSkillLevel(r.level)){r.level++;r.experience=0;write(session,n,r);return levelUpNotice(n,r.level);}
  write(session,n,r);return null;
}

export class Skills {
  // world: tile lookup; objects: catalog Map; rng: [0,1) draws; now: ms clock.
  constructor({world,objects,rng=Math.random,now=Date.now}){Object.assign(this,{world,objects,rng,now});this.readyAt=new WeakMap();}
  // Skills panel (DrawSkillsList): skills 4-6 are listed for staff only.
  describe(session){
    return Object.entries(SKILLS).filter(([,s])=>!s.staff||(session.access??0)>0).map(([id,s])=>{
      const {level,experience}=readSkill(session,Number(id));
      return {id:Number(id),name:s.name,level,experience,next:nextSkillLevel(level),description:s.description};
    });
  }
  facing(session){
    const {mapId,x,y,direction}=session.state,[dx,dy]=DIRECTIONS[direction]??[0,0];
    return this.world.tile(mapId,x+dx,y+dy);
  }
  // runHook(name, params) runs an original script for this player and returns
  // its output (runLiveHook). Returns an action result for the event stream.
  use(session,n,{runHook}){
    const notices=[],blocked=text=>({ok:false,event:'blocked',message:'',notices:text?[{text,color:YELLOW}]:[]});
    if(!validSkill(n))return blocked('');
    const state=session.state,skill=SKILLS[n],now=this.now();
    if(state.hp<=0||session.death)return blocked('');
    // The use timer is transient, like the original's LastSkillUse (not saved).
    if(now<=(this.readyAt.get(session)??0))return blocked('You are too tired!');
    this.readyAt.set(session,now+500);
    if(skill?.tile){
      if(this.facing(session)?.att!==skill.tile)return blocked(`You cannot ${skill.verb} here!`);
      if((state.energy??0)<5)return blocked(`You are too tired to ${skill.verb}!`);
    }
    state.energy=Math.max(0,(state.energy??0)-5);
    if(!skill?.tile){
      const r=runHook(`SKILL${n}`,[]);
      return {ok:true,event:'skill',skillId:n,message:'',hook:r};
    }
    // GoFish / Mining / Lumberjacking.
    const {level}=readSkill(session,n);
    const success=Math.round(20+level/5)>=Math.floor(this.rng()*100)+1;
    let reward=0,amount=1,objectId=0;
    if(success){
      const up=giveSkillExp(session,n,1);if(up)notices.push(up);
      const c=Math.floor(this.rng()*10)+1;
      if(n===3){reward=c===1?5:c<=4?3:1;amount=reward;objectId=SKILL_OBJECTS.lumber;}
      else{
        const [high,mid,low]=n===1?[SKILL_OBJECTS.largeFish,SKILL_OBJECTS.mediumFish,SKILL_OBJECTS.smallFish]:[SKILL_OBJECTS.highOre,SKILL_OBJECTS.medOre,SKILL_OBJECTS.lowOre];
        reward=c===1?high:c<=4?mid:low;objectId=reward;
      }
    }
    if(!success){
      const text={1:'You cast your line into the water, but do not catch anything.',2:'You hack away with your pick, but discover nothing.',3:"You chop at the tree's trunk but end up with nothing but splinters."}[n];
      return {ok:true,event:'skill',skillId:n,message:'',notices:[...notices,{text,color:YELLOW}]};
    }
    // The script runs first (its lines come before the catch line); its return value is ignored.
    const hook=runHook(skill.script,[reward]);
    giveObject(session.inventory.items,objectId,this.objects.get(objectId),amount);
    const name=this.objects.get(objectId)?.name??'',at=session.state; // after any warp by the script
    const floatText=n===3?`Chopped ${reward} lumber!`:`${skill.float} ${name}`;
    const line=n===1?`You caught a ${name}!`:n===2?`You found some ${name}!`:`You chop ${reward} lumber!`;
    return {ok:true,event:'skill',skillId:n,message:'',actorEvent:'player-skill',hook,
      notices,after:[{text:line,color:WHITE}],
      floatTexts:[{mapId:at.mapId,x:at.x,y:at.y,color:LIGHT_CYAN,text:floatText}]};
  }
}
