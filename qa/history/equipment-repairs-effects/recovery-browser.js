// Bounded salvage acceptance: real original controls, no grinding or grants.
window.recovery={done:false,log:[],error:null};
recovery.job=(async()=>{
 const select=[...document.querySelectorAll('#character-content button')].find(b=>b.textContent==='Rogue');
 if(!select)throw Error('Expected new QA session');select.click();await qa.sleep(250);
 await qa.jump(206);await qa.readMap();await qa.walk(5,4);await qa.click('#pickup');
 const original=structuredClone(qa.state().inventory.items.find(i=>i.objectId===1));
 await qa.click('[data-slot="'+original.slot+'"] [data-inventory-action="drop"]');
 if(qa.state().inventory.items.some(i=>i.objectId===1))throw Error('Drop did not remove dagger');
 await qa.click('#pickup');const recovered=qa.state().inventory.items.find(i=>i.objectId===1);
 if(JSON.stringify(recovered)!==JSON.stringify(original))throw Error('Recovery changed dagger');
 recovery.log.push({feature:'drop/recovery',objectId:1,durability:recovered.durability});
 await qa.jump(1973);await qa.readMap();await qa.walk(5,5);await qa.click('#pickup');
 await qa.jump(30);await qa.readMap();await qa.move('right');
 for(let n=0;n<60&&!qa.state().combat.monsters.some(m=>m.targeted);n++){
  const m=qa.state().combat.monsters[0];if(!m){await qa.sleep(150);continue;}
  const route=qa.route(m.x,m.y,2);if(route?.length)await qa.move(route[0]);else await qa.sleep(150);
 }
 const before={mana:qa.state().state.mana,powder:qa.state().inventory.items.find(i=>i.objectId===407)?.value,targets:qa.state().combat.monsters.filter(m=>m.targeted).length};
 if(!before.targets)throw Error('No natural target within bounded probe');
 await qa.click('[data-spell-id="175"]');
 const after={mana:qa.state().state.mana,powder:qa.state().inventory.items.find(i=>i.objectId===407)?.value,targets:qa.state().combat.monsters.filter(m=>m.targeted).length};
 if(after.powder!==before.powder-1||after.mana!==before.mana-3||after.targets!==0)throw Error('Vanish failed');
 recovery.log.push({feature:'Vanish',before,after});
 await qa.jump(206);await qa.readMap();await qa.walk(7,4);await qa.click('#pickup');await qa.walk(5,2);await qa.click('#pickup');
 const axe=qa.state().inventory.items.find(i=>i.objectId===27);await qa.click('[data-slot="'+axe.slot+'"] [data-inventory-action="equip"]');
 await qa.jump(4);await qa.click('[data-trade-offer="6"]');await qa.jump(30);await qa.readMap();
 for(let n=0;n<90;n++){
  const s=qa.state();if(s.inventory.items.find(i=>i.objectId===27).value<=48)break;
  const ms=s.combat.monsters,m=[...ms].sort((a,b)=>Math.hypot(a.x-s.state.x,a.y-s.state.y)-Math.hypot(b.x-s.state.x,b.y-s.state.y))[0];
  if(!m){await qa.sleep(150);continue;}
  if(Math.hypot(m.x-s.state.x,m.y-s.state.y)<=2){await qa.click('#combat-content li:nth-child('+(ms.findIndex(a=>a.instanceId===m.instanceId)+1)+') button');await qa.sleep(750);}
  else {const route=qa.route(m.x,m.y);if(route?.length)await qa.move(route[0]);else await qa.sleep(100);}
 }
 const worn=qa.state().inventory.items.find(i=>i.objectId===27).value;if(worn>48)throw Error('Bounded genuine wear probe did not finish');
 await qa.jump(4);const quote=structuredClone(qa.state().repair);await qa.click('#repair-all');
 const repaired=qa.state().inventory.items.find(i=>i.objectId===27).value;if(repaired!==50)throw Error('Repair did not restore50');
 recovery.log.push({feature:'RepairAll',worn,repaired,quote,coins:qa.state().inventory.items.find(i=>i.objectId===6).value});
 await qa.jump(5);
 const checkpoint={state:qa.state().state,character:qa.state().character,inventory:qa.state().inventory,abilityReadyAt:qa.state().spells.abilityReadyAt};
 localStorage.setItem('recovery.checkpoint',JSON.stringify(checkpoint));recovery.checkpoint=checkpoint;recovery.done=true;
})().catch(e=>{recovery.error=e.stack;recovery.done=true;});
true;
