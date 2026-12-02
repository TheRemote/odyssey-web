// Bounties (a web-port addition): three daily and one weekly "defeat N of a monster" tasks, the
// same for everyone, chosen from the monsters that live in the world. Kills count for the killer
// and for party members who shared the kill's experience. A finished bounty is claimed once for
// gold and experience.
//
// The daily three are an easy, a middling and a hard monster (by experience); the weekly one is
// a hard monster in larger numbers, with twice the reward. The day is the server's UTC day and
// the week starts on Monday (UTC). Progress is kept on the character:
//   session.bounties = {day:'YYYY-MM-DD', week:'YYYY-MM-DD' (its Monday), kills:{key:n}, claimed:[key]}

const TIERS=[{name:'easy',min:5,max:60,count:30},{name:'middling',min:61,max:250,count:20},{name:'hard',min:251,max:1000,count:12}];
const WEEKLY={min:300,max:1000,count:40,factor:2};

// A small deterministic choice from a text seed (the same bounties for everyone on a day).
function seeded(text){let h=2166136261;for(const ch of text){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}return ()=>{h=Math.imul(h^(h>>>15),2246822507);h=Math.imul(h^(h>>>13),3266489909);h^=h>>>16;return (h>>>0)/4294967296;};}
const dayOf=now=>new Date(now).toISOString().slice(0,10);
const weekOf=now=>{const d=new Date(now);d.setUTCHours(0,0,0,0);d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));return d.toISOString().slice(0,10);};

export class Bounties {
  // monsters: the monster definitions; wild: ids of monsters with a natural spawn (they can be
  // found and killed again and again); now: the clock.
  constructor({monsters=[],wild=new Set(),now=Date.now}={}){this.now=now;this.setMonsters(monsters,wild);}
  setMonsters(monsters,wild){
    // Bosses' and scripted monsters' spawns are not wild; friendly (flag 8) ones are left out.
    this.pool=monsters.filter(m=>wild.has(m.id)&&m.experience>0&&!(m.flags&8)&&m.name).sort((a,b)=>a.id-b.id);
    this.cache=null;
  }
  // The bounties on offer now: [{key, period:'daily'|'weekly', tier, monster:{id,name,sprite}, count, reward:{gold,experience}}].
  offers(now=this.now()){
    const day=dayOf(now),week=weekOf(now),id=`${day}|${week}`;
    if(this.cache?.id===id)return this.cache.list;
    const list=[],used=new Set();
    const pick=(rand,min,max)=>{const choices=this.pool.filter(m=>m.experience>=min&&m.experience<=max&&!used.has(m.id));if(!choices.length)return null;const m=choices[Math.floor(rand()*choices.length)];used.add(m.id);return m;};
    const reward=(m,count,factor=1)=>({gold:Math.round(m.experience*count*0.4*factor),experience:Math.round(m.experience*count*0.5*factor)});
    const rand=seeded(`day:${day}`);
    TIERS.forEach((t,i)=>{const m=pick(rand,t.min,t.max);if(m)list.push({key:`d:${day}:${i}`,period:'daily',tier:t.name,monster:{id:m.id,name:m.name,sprite:m.sprite},count:t.count,reward:reward(m,t.count)});});
    const w=pick(seeded(`week:${week}`),WEEKLY.min,WEEKLY.max);
    if(w)list.push({key:`w:${week}`,period:'weekly',tier:'hard',monster:{id:w.id,name:w.name,sprite:w.sprite},count:WEEKLY.count,reward:reward(w,WEEKLY.count,WEEKLY.factor)});
    this.cache={id,list};return list;
  }
  // The character's record for the current day and week (older progress is dropped).
  record(session,now=this.now()){
    const day=dayOf(now),week=weekOf(now);let b=session.bounties;
    if(!b||typeof b!=='object')b=session.bounties={day,week,kills:{},claimed:[]};
    const keep=k=>(k.startsWith('d:')&&b.day===day)||(k.startsWith('w:')&&b.week===week);
    if(b.day!==day||b.week!==week){
      b.kills=Object.fromEntries(Object.entries(b.kills).filter(([k])=>keep(k)));b.claimed=b.claimed.filter(keep);b.day=day;b.week=week;
    }
    return b;
  }
  // A kill of monster `id` counts toward the bounties for it. Returns notices for bounties it finished.
  count(session,id,now=this.now()){
    const offers=this.offers(now).filter(o=>o.monster.id===id);if(!offers.length)return [];
    const b=this.record(session,now),done=[];
    for(const o of offers){const before=b.kills[o.key]??0;if(before>=o.count)continue;b.kills[o.key]=before+1;
      if(before+1===o.count)done.push({text:`Bounty complete: ${o.count} ${o.monster.name}. Claim your reward in the Bounties window (/bounties).`,color:14});}
    return done;
  }
  // What the Bounties window shows.
  describe(session,now=this.now()){
    const b=session.bounties&&typeof session.bounties==='object'?this.record(session,now):{kills:{},claimed:[]};
    const next=new Date(now);next.setUTCHours(24,0,0,0);
    return {bounties:this.offers(now).map(o=>({...o,kills:Math.min(o.count,b.kills[o.key]??0),claimed:b.claimed.includes(o.key)})),resetsIn:next.getTime()-now};
  }
  // Claim a finished bounty: {ok, reward} (the caller grants it) or {ok:false, message}.
  claim(session,key,now=this.now()){
    const o=this.offers(now).find(x=>x.key===key);if(!o)return {ok:false,message:'That bounty is no longer on offer.'};
    const b=this.record(session,now);
    if(b.claimed.includes(key))return {ok:false,message:'You have already claimed that bounty.'};
    if((b.kills[key]??0)<o.count)return {ok:false,message:`Defeat ${o.count-(b.kills[key]??0)} more ${o.monster.name} first.`};
    b.claimed.push(key);return {ok:true,bounty:o,reward:o.reward};
  }
}

// Saved progress is valid (validatePlayer).
export function validBounties(b){
  if(b===undefined)return true;
  if(!b||typeof b!=='object'||Array.isArray(b))return false;
  const date=/^\d{4}-\d{2}-\d{2}$/;
  return date.test(b.day)&&date.test(b.week)&&b.kills&&typeof b.kills==='object'&&!Array.isArray(b.kills)&&Object.keys(b.kills).length<=16
    &&Object.entries(b.kills).every(([k,v])=>/^[dw]:[\d-]{10}(:\d)?$/.test(k)&&Number.isSafeInteger(v)&&v>=0&&v<=1000)
    &&Array.isArray(b.claimed)&&b.claimed.length<=16&&b.claimed.every(k=>typeof k==='string'&&/^[dw]:[\d-]{10}(:\d)?$/.test(k));
}
