// What a quest gives: read from the scripts that complete it (CompleteQuest(Player, n)), the
// literal rewards in the same script: experience (GivePlayerExp, GivePlayerEliteExp), magic and
// skill experience, and objects (GiveObj(Player, object, amount)). A quest finished in more than
// one way (two tiles, an orb run) shows the range. Rewards a script works out at run time
// (a variable amount, a random object) are not listed.
const COMPLETES=/CompleteQuest\s*\(\s*\w+\s*,\s*(\d+)\s*\)/gi;
const sum=(src,re)=>[...src.matchAll(re)].reduce((n,m)=>n+Number(m[1]),0);

// sources: [[name, source], ...]; object(id) -> {name, type}. Gives Map(questId -> rewards).
// GiveObj's amount is a count only for money and ammunition (types 6 and 11); for anything
// else it is the object's value (durability), so one is given.
export function questRewards(sources,object=id=>null){
  const runs=new Map();
  for(const [,src] of sources){
    if(typeof src!=='string'||!/CompleteQuest/i.test(src))continue;
    const ids=[...new Set([...src.matchAll(COMPLETES)].map(m=>Number(m[1])))];if(!ids.length)continue;
    const run={experience:sum(src,/GivePlayerExp\s*\(\s*\w+\s*,\s*(\d+)\s*\)/gi),elite:sum(src,/GivePlayerEliteExp\s*\(\s*\w+\s*,\s*(\d+)\s*\)/gi),
      magic:sum(src,/GivePlayerMagicExp\s*\(\s*\w+\s*,\s*(\d+)\s*\)/gi),skill:sum(src,/GivePlayerSkillExp\s*\(\s*\w+\s*,\s*\w+\s*,\s*(\d+)\s*\)/gi),
      objects:[...src.matchAll(/GiveObj\s*\(\s*\w+\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/gi)].map(m=>[Number(m[1]),Number(m[2])])};
    for(const id of ids)(runs.get(id)??runs.set(id,[]).get(id)).push(run);
  }
  const out=new Map();
  for(const [id,list] of runs){
    const range=k=>{const v=list.map(r=>r[k]).filter(n=>n>0);return v.length?{min:Math.min(...v),max:Math.max(...v)}:null;};
    const objects=new Map();for(const r of list)for(const [o,given] of r.objects){const def=object(o),n=[6,11].includes(def?.type)?given:1;const e=objects.get(o)??{id:o,name:def?.name??`object ${o}`,min:n,max:n};e.min=Math.min(e.min,n);e.max=Math.max(e.max,n);objects.set(o,e);}
    const rewards={experience:range('experience'),eliteExperience:range('elite'),magicExperience:range('magic'),skillExperience:range('skill'),objects:[...objects.values()]};
    rewards.text=describe(rewards);out.set(id,rewards);
  }
  return out;
}
const amount=r=>r.min===r.max?r.min.toLocaleString('en-US'):`${r.min.toLocaleString('en-US')}–${r.max.toLocaleString('en-US')}`;
export function describe(r){
  return [r.experience&&`${amount(r.experience)} experience`,r.eliteExperience&&`${amount(r.eliteExperience)} experience (past level 80)`,
    r.magicExperience&&`${amount(r.magicExperience)} magic experience`,r.skillExperience&&`${amount(r.skillExperience)} skill experience`,
    ...r.objects.map(o=>o.max>1?`${amount(o)} ${o.name}`:o.name)].filter(Boolean);
}
