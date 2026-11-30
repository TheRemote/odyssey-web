// Quests (a web-port addition; the original had none). A quest is edited in the inspector:
//   {id, name, description, minLevel, pk}
// where minLevel is the recommended minimum level and pk says whether the quest area is a
// player-killing area. Its location is the map tiles with the Quest attribute (23, as either
// attribute) whose AttData 0-1 hold the quest number: the waypoint the player's GPS leads to. A script marks
// a quest complete for a player with CompleteQuest(Player, Quest).
//
// A player's progress, stored on the character: {completed: [ids], waypoint: id | 0}.
import {tileAt,inBounds,edgeAt} from '../world/map.mjs';

export const QUEST_ATT=23,MAX_QUEST=65535,MAX_QUESTS=4096;
const printable=(v,max,lines=false)=>typeof v==='string'&&v.length<=max&&[...v].every(c=>(c>=' '&&c<='~')||(c>='\xa0'&&c<='\xff')||(lines&&c==='\n'));

export function blankQuest(id){return {id,name:`New quest ${id}`,description:'',minLevel:1,pk:false};}

// Throws with a message an editor can show.
export function validateQuest(record,id){
  const fail=m=>{throw new Error(m);};
  if(!record||typeof record!=='object'||Array.isArray(record))fail('Quest data required.');
  const keys=Object.keys(record).sort().join(',');
  if(keys!=='description,id,minLevel,name,pk')fail('Quest fields must be: id, name, description, minLevel, pk.');
  if(record.id!==id||!Number.isInteger(id)||id<1||id>MAX_QUEST)fail('Quest id mismatch.');
  if(!printable(record.name,60)||!record.name.trim())fail('Name: 1–60 printable characters.');
  const description=String(record.description??'').replace(/\r\n?/g,'\n');
  if(!printable(description,2000,true))fail('Description: up to 2000 printable characters.');
  if(!Number.isInteger(record.minLevel)||record.minLevel<1||record.minLevel>255)fail('Minimum recommended level: 1–255.');
  if(typeof record.pk!=='boolean')fail('PK area must be yes or no.');
  return {id,name:record.name.trim(),description,minLevel:record.minLevel,pk:record.pk};
}

export function validProgress(q){
  if(q===undefined)return true;
  if(!q||typeof q!=='object'||Array.isArray(q))return false;
  const keys=Object.keys(q);if(keys.some(k=>!['completed','waypoint'].includes(k)))return false;
  if(!Array.isArray(q.completed)||q.completed.length>MAX_QUESTS||!q.completed.every(n=>Number.isInteger(n)&&n>=1&&n<=MAX_QUEST)||new Set(q.completed).size!==q.completed.length)return false;
  return Number.isInteger(q.waypoint)&&q.waypoint>=0&&q.waypoint<=MAX_QUEST;
}
export const progressOf=session=>session.quests??(session.quests={completed:[],waypoint:0});

const DIRS=[['up',0,-1,3,1],['down',0,1,0,2],['left',-1,0,6,4],['right',1,0,5,7]]; // name, dx, dy, enterBit, leaveBit
const WALLS=new Set([1,13,14,15,16]); // key doors (3) and doors (4) open; the route goes through them

// Where each quest's Quest tiles are, and routes to them across maps (walking, map edges and
// warp tiles; walls and directional walls block, as for players).
export class QuestRoutes {
  constructor(maps){this.maps=maps;this.targets=new Map();for(const [id] of maps)this.index(id);}
  // (Re)index one map's Quest tiles.
  index(mapId){
    for(const [q,list] of this.targets){const kept=list.filter(t=>t.mapId!==mapId);if(kept.length)this.targets.set(q,kept);else this.targets.delete(q);}
    const map=this.maps.stored?.(mapId)===false?null:this.maps.get(mapId);if(!map?.tiles)return;
    // The Quest attribute in either slot: as attribute 2 it shares a tile with one that uses
    // no AttData (No monster before a door, so monsters still keep away).
    for(const t of map.tiles){if(t?.att!==QUEST_ATT&&t?.att2!==QUEST_ATT)continue;const q=t.attData[0]+t.attData[1]*256;if(q<1)continue;
      const list=this.targets.get(q)??[];list.push({mapId,x:t.x,y:t.y});this.targets.set(q,list);}
  }
  located(questId){return this.targets.has(questId);}
  passable(tile){return !!tile&&!WALLS.has(tile.att)&&!WALLS.has(tile.att2)&&!(tile.att===19&&(tile.attData[2]&1))&&!(tile.att===20&&(tile.attData[3]&1));}
  // The shortest path from `from` ({mapId,x,y}) to the nearest Quest tile of the quest:
  // [[mapId,x,y], ...] starting with the next step (empty when already there), or null.
  route(from,questId,{limit=400000}={}){
    const goals=this.targets.get(questId);if(!goals)return null;
    const key=(m,x,y)=>(m*1200+y)*1200+x,goal=new Set(goals.map(g=>key(g.mapId,g.x,g.y)));
    const start=key(from.mapId,from.x,from.y);if(goal.has(start))return [];
    const prev=new Map([[start,-1]]),pos=new Map([[start,[from.mapId,from.x,from.y]]]);
    let frontier=[start],found=null;
    while(frontier.length&&!found&&prev.size<limit){
      const next=[];
      for(const k of frontier){
        const [m,x,y]=pos.get(k),map=this.maps.get(m);if(!map)continue;const here=tileAt(map,x,y);if(!here)continue;
        for(const [dir,dx,dy,enterBit,leaveBit] of DIRS){
          if(here.att===17&&(here.attData[0]&(1<<leaveBit)))continue;
          let to,tm=m,tx=x+dx,ty=y+dy;
          const edge=edgeAt(map,x,y,dir);
          if(edge?.block)continue;
          if(edge?.to){tm=edge.to.map;tx=edge.to.x;ty=edge.to.y;const tmap=this.maps.get(tm);to=tmap&&tileAt(tmap,tx,ty);}
          else{if(!inBounds(map,tx,ty))continue;to=tileAt(map,tx,ty);}
          if(!this.passable(to)||(to.att===17&&(to.attData[0]&(1<<enterBit))))continue;
          let nk=key(tm,tx,ty);
          if(prev.has(nk))continue;
          prev.set(nk,k);pos.set(nk,[tm,tx,ty]);
          if(goal.has(nk)){found=nk;break;}
          // A warp tile: stepping on it moves the player to its destination.
          if(to.att===2){
            const [hi,lo,wx,wy]=to.attData,wm=hi*256+lo,wmap=this.maps.get(wm);
            if(wmap&&wmap.tiles&&inBounds(wmap,wx,wy)){const wk=key(wm,wx,wy);if(!prev.has(wk)){prev.set(wk,nk);pos.set(wk,[wm,wx,wy]);if(goal.has(wk)){found=wk;break;}next.push(wk);}}
            continue;
          }
          next.push(nk);
        }
        if(found)break;
      }
      frontier=next;
    }
    if(!found)return null;
    const path=[];for(let k=found;k!==start;k=prev.get(k))path.push(pos.get(k));
    return path.reverse();
  }
}
