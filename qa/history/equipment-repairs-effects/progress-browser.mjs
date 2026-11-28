// Drives actual candidate browser controls until the source Rogue15 requirement.
// Existing earned QA state is privately recovered, NOT claimed as automatic resume.
import {readFile,writeFile,appendFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {connect} from './cdp.mjs';
const browser=await connect();
try {
 await browser.navigate('http://127.0.0.1:8092/');
 const saved=JSON.parse(await readFile('.saves/batch04-candidate.json','utf8'));
 const [id]=saved.sessions.find(([,s])=>s.character?.classId===3);
 await browser.evaluate(`localStorage.setItem('odyssey.exploration.sessionId',${JSON.stringify(id)});true`);
 await browser.cdp('Page.reload');await delay(800);
 for(let n=0;n<100;n++){if(await browser.evaluate('!!window.__debug && !__debug.state().loading && __debug.state().character?.classId===3'))break;await delay(100);}
 if(!await browser.evaluate('__debug.state().character?.classId===3'))throw Error('Rogue recovery failed');
 await browser.evaluate(await readFile('qa/history/equipment-repairs-effects/browser-controls.js','utf8'));
 console.log('Actual Rogue progression started',await browser.evaluate('qa.state().character'));
 await browser.evaluate('qa.grindStart()');
 for(let n=0;n<120;n++){
  await delay(15000);
  const out=await browser.evaluate('({at:Date.now(),progress:qa.grind,error:qa.error??null,character:qa.state().character,items:qa.state().inventory.items})');
  await appendFile('qa/history/equipment-repairs-effects/rogue-progression.jsonl',JSON.stringify(out)+'\n');
  await writeFile('qa/history/equipment-repairs-effects/rogue-progression.json',JSON.stringify(out,null,2)+'\n');
  console.log(JSON.stringify(out));
  if(out.error)throw Error(out.error);
  if(out.character.level>=15)break;
 }
 if(!await browser.evaluate('qa.state().inventory.level===15'))throw Error('Source progression budget exceeded');
 await browser.evaluate(`qa.job=(async()=>{qa.log.push({step:'genuine Rogue15',character:qa.state().character,items:qa.state().inventory.items});await qa.jump(749);await qa.readMap();await qa.walk(5,6);await qa.click('#pickup');const ring=qa.state().inventory.items.find(i=>i.objectId===56),before=qa.state().character.stats.physicalAttack;await qa.click('[data-slot="'+ring.slot+'"] [data-inventory-action="equip"]');qa.log.push({step:'actual Fenrir56 pickup/equip',beforeAttack:before,afterAttack:qa.state().character.stats.physicalAttack,ring:qa.state().inventory.items.find(i=>i.objectId===56),message:document.querySelector('#message').textContent});})();qa.job.catch(e=>qa.error=e.stack);true`);
 await delay(4000);
 const out=await browser.evaluate('({log:qa.log,error:qa.error??null,character:qa.state().character,items:qa.state().inventory.items,state:qa.state().state})');
 await writeFile('qa/history/equipment-repairs-effects/candidate-ring.json',JSON.stringify(out,null,2)+'\n');console.log('RING ACQUISITION',JSON.stringify(out));
 if(out.error||!out.items.some(i=>i.objectId===56&&i.equipped))throw Error('Actual ring equip failed');
 const screenshot=await browser.cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile('qa/history/equipment-repairs-effects/candidate-ring.png',Buffer.from(screenshot.data,'base64'));
}finally{browser.close();}
