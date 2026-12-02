// World events (web-port additions): the board of timed events and bosses players can see, and
// the schedule that opens the arena events on the world clock instead of waiting for a GM.
//
// The board reads the world flags the original scripts keep, all counted in minutes by the
// MINUTETIMER scripts:
//   184, 194  Fire Lord Lavos ascends (LavosTimer)        195  Ancient Battlegrounds guardians (ABtimer)
//   190       Darkcone Fort open for challenge (FortTimer) 193  a guild holds the fort (186: which)
//   189       a fort challenge is under way               89   Solo the Champ (open while over 10)
//   85        ToF Run open                                80   Tournament Arena open
//   82        Carnage waiting room open (1)               122  Odyssey Lottery open
// The schedule: Carnage opens its waiting room at nightfall (18:00) and starts 3 minutes later
// when two or more fighters wait (otherwise it is called off); ToF Run opens at dawn (06:00)
// when it is closed. A warning goes out about 5 minutes before Carnage opens.

export const DAY_MINUTES=48; // real minutes in a world day (server.mjs world clock)
const PER_HOUR=DAY_MINUTES/24;
export const NIGHTFALL=18,DAWN=6,CARNAGE_WAIT=3*60000,WAITING_ROOM=68;

// Real minutes until the world clock next reads `target` hours.
export const minutesUntil=(hour,target)=>{const d=((target-hour)%24+24)%24;return Math.round((d||24)*PER_HOUR);};
// Did the clock pass `target` between two readings (it may wrap past midnight)?
export const crossed=(before,after,target)=>before===null?false:before<=after?before<target&&target<=after:target>before||target<=after;

// Minutes until MINUTETIMER next opens Solo the Champ: at an hour mark (flag 94, minutes, a
// multiple of 60) when the hour count (flag 98, raised at that mark) is a multiple of 7.
export function champIn(minuteCount,hourCount){
  let m=minuteCount|0,h=hourCount|0;
  for(let k=1;k<=7*60+1;k++){m++;if(m%60===0){h++;if(h%7===0)return k;}}
  return null;
}

// The board: [{id, name, open, minutes, text}], open events first.
export function eventBoard(flags={},{hour=12,guildName=()=>''}={}){
  const f=i=>flags[i]|0,out=[];
  const add=(id,name,open,minutes,text)=>out.push({id,name,open,minutes,text});
  const mins=n=>`${n} minute${n===1?'':'s'}`;
  if(f(82)===1)add('carnage','Carnage',true,null,'The waiting room is open: type /carn to join. No items or experience are lost.');
  else add('carnage','Carnage',false,minutesUntil(hour,NIGHTFALL),`Opens at nightfall, in about ${mins(minutesUntil(hour,NIGHTFALL))}.`);
  if(f(85)>0)add('tof','ToF Run',true,f(85),`Open for ${mins(f(85))} more: type /tof to join.`);
  else add('tof','ToF Run',false,minutesUntil(hour,DAWN),`Opens at dawn, in about ${mins(minutesUntil(hour,DAWN))}.`);
  if(f(89)>10)add('champ','Solo the Champ',true,f(89)-10,`Open for ${mins(f(89)-10)} more: type /champ to join.`);
  else{const k=champIn(f(94),f(98));if(k!==null)add('champ','Solo the Champ',false,k,`Opens in about ${mins(k)}.`);}
  if(f(80)>0)add('tourny','Tournament Arena',true,null,`Open: type /tourny with ${(f(180)||10000).toLocaleString()} gold to join.`);
  if(f(122)>0)add('lottery','Odyssey Lottery',true,null,`Open: type /lottery with ${(f(124)||10000).toLocaleString()} gold to play.`);
  for(const i of [184,194])if(f(i)>0)add(`lavos${i}`,'Fire Lord Lavos',false,f(i),`Ascends from the depths in about ${mins(f(i))}.`);
  if(f(195)>0)add('ab','Ancient Battlegrounds guardians',false,f(195),`Return in about ${mins(f(195))}.`);
  if(f(189)>0)add('fort','Darkcone Fort',true,null,'A challenge for the fort is under way.');
  else if(f(193)>0&&f(186)>0)add('fort','Darkcone Fort',false,f(193),`Held by ${guildName(f(186))||'a guild'} for about ${mins(f(193))} more.`);
  else if(f(190)>0)add('fort','Darkcone Fort',false,f(190),`Open for challenge in about ${mins(f(190))}.`);
  else add('fort','Darkcone Fort',false,null,'Open for challenge.'); // its resting state: listed last, never the next event
  return out.sort((a,b)=>(b.open-a.open)||((a.minutes??1e9)-(b.minutes??1e9)));
}

// The schedule, run once a world minute. ctx: {flags, hour, before (last hour seen or null),
// now (ms), run(name) runs a world script, waiting() counts players in the waiting room,
// announce(text) tells everyone}. state is kept by the caller between runs.
export function runSchedule(state,ctx){
  const {flags,hour,before,now,run,waiting,announce}=ctx,f=i=>flags[i]|0;
  const until=minutesUntil(hour,NIGHTFALL);
  if(f(82)===0&&until<=6&&until>4&&state.warned!==Math.floor(now/(DAY_MINUTES*60000))){
    state.warned=Math.floor(now/(DAY_MINUTES*60000));announce(`Carnage opens at nightfall, in about ${until} minutes. No items or experience are lost.`);}
  if(crossed(before,hour,NIGHTFALL)&&f(82)===0){run('CARNHOST');state.carnageAt=now+CARNAGE_WAIT;}
  if(state.carnageAt&&now>=state.carnageAt){
    state.carnageAt=null;
    if(f(82)===1){if(waiting()>=2)run('CARNAGE');else{run('CARNHOST');announce('Carnage was called off: fewer than two fighters came. It opens again at the next nightfall.');}}
  }
  if(crossed(before,hour,DAWN)&&f(85)===0)run('TOFHOST');
  return state;
}
