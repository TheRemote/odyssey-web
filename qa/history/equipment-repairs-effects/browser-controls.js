// QA automation: clicks existing controls only. No grants, seeded monsters or clock changes.
// map read uses current origin/token internally; no tokens are returned in evidence.
window.qa={log:[],sleep:ms=>new Promise(r=>setTimeout(r,ms)),state:()=>__debug.state()};
qa.click=async sel=>{for(let n=0;n<200&&qa.state().loading;n++)await qa.sleep(20);const b=document.querySelector(sel);if(!b||b.disabled)throw Error('Unavailable '+sel);b.click();await qa.sleep(120);for(let n=0;n<200&&qa.state().loading;n++)await qa.sleep(20);};
qa.jump=async id=>{document.querySelector('#map-select').value=id;document.querySelector('#map-select').dispatchEvent(new Event('change'));await qa.click('#jump');};
qa.move=async d=>qa.click('[data-direction="'+d+'"]');
qa.readMap=async()=>{qa.map=(await(await fetch('/api/state?sessionId='+encodeURIComponent(localStorage.getItem('odyssey.exploration.sessionId')))).json()).map;};
qa.walk=async(x,y)=>{for(let tries=0;tries<100;tries++){const s=qa.state();if(s.state.x===x&&s.state.y===y)return;const route=qa.route(x,y,0);if(!route?.length)throw Error('Unreachable '+x+','+y);await qa.move(route[0]);}throw Error('walk budget');};
qa.route=(tx,ty,radius=1.5)=>{const s=qa.state(),ms=s.combat.monsters,queue=[[s.state.x,s.state.y,[]]],seen=new Set();while(queue.length){const[x,y,path]=queue.shift(),k=x+','+y;if(seen.has(k))continue;seen.add(k);if(Math.hypot(x-tx,y-ty)<=radius)return path;for(const[d,dx,dy]of[['up',0,-1],['down',0,1],['left',-1,0],['right',1,0]]){const nx=x+dx,ny=y+dy,t=qa.map.tiles.find(t=>t.x===nx&&t.y===ny);if(!t||[1,2,3,11,13,14,15,16].includes(t.att)||[1,13,14,15,16].includes(t.att2)||ms.some(a=>a.x===nx&&a.y===ny))continue;queue.push([nx,ny,[...path,d]]);}}return null;};
qa.grindStart=()=>{qa.grind={running:true,started:Date.now(),newKills:0};qa.job=(async()=>{await qa.readMap();for(let cycles=0;cycles<40000&&qa.grind.running&&qa.state().inventory.level<15;cycles++){
const s=qa.state();qa.grind.level=s.inventory.level;qa.grind.xp=s.character.experience;if(s.loading){await qa.sleep(50);continue;}if(s.state.hp<=0){await qa.sleep(500);continue;}if(s.mapId!==30){await qa.jump(30);await qa.readMap();continue;}const ms=s.combat.monsters;if(!ms.length){await qa.sleep(120);continue;}
const m=[...ms].sort((a,b)=>Math.hypot(a.x-s.state.x,a.y-s.state.y)-Math.hypot(b.x-s.state.x,b.y-s.state.y))[0];
if(Math.hypot(m.x-s.state.x,m.y-s.state.y)<=2){const index=ms.findIndex(a=>a.instanceId===m.instanceId),xp=s.character.experience;await qa.click('#combat-content li:nth-child('+(index+1)+') button');if(qa.state().character.experience!==xp||qa.state().inventory.level!==s.inventory.level)qa.grind.newKills++;await qa.sleep(160);continue;}
const route=qa.route(m.x,m.y);if(route?.length)await qa.move(route[0]);else await qa.sleep(150);
}qa.grind.running=false;qa.grind.done=Date.now();qa.log.push({step:'source XP progression',...qa.grind,state:qa.state().character,items:qa.state().inventory.items});})();qa.job.catch(e=>{qa.error=e.stack;qa.grind.running=false;});return 'started';};
true;
