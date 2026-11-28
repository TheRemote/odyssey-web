// Original PlayerDied / PlayerTimer lifecycle, operating on VM-staged state.
export class SourceLife {
  constructor({characters,ground,maps,worldConfig}) {Object.assign(this,{characters,ground,maps,worldConfig});}
  validate(death) {
    return death===undefined||!!death&&Object.keys(death).sort().join(',')==='respawnAt,sourceHp'
      &&Number.isSafeInteger(death.respawnAt)&&death.respawnAt>0
      &&Number.isInteger(death.sourceHp)&&death.sourceHp>=0&&death.sourceHp<=255;
  }
  advance(c,p,{playerAt,invoke,draw,part,join}) {
    const session=playerAt(c,p),dead=session?.death;if(!dead||c.now<=dead.respawnAt)return null;
    part(p);session.state.hp=dead.sourceHp;delete session.death;
    const guild=c.guilds?.[session.guild]??this.worldConfig.guilds.find(g=>g.id===session.guild);
    let destination;
    if(guild?.hall>0)destination=this.worldConfig.halls.find(h=>h.id===guild.hall);
    else{let selected=Math.floor(draw()*4);if(session.inventory.level<=15)selected=2;destination=this.worldConfig.starts[selected];}
    if(!destination)throw new Error('Unavailable original resurrection destination');
    const mapId=Math.max(1,Math.min(3000,destination.mapId));if(!this.maps.has(mapId))throw new Error('Undecoded original resurrection map');
    Object.assign(session.state,{mapId,x:Math.min(11,destination.x),y:Math.min(11,destination.y)});if(p===c.playerId)c.mapId=mapId;
    join(p);
    if(session.death)session.death.sourceHp=session.state.maxHp;else session.state.hp=session.state.maxHp;
    session.state.mana=session.state.maxMana;session.state.energy=session.state.maxEnergy;
    invoke('PLAYERRESURRECT',[p]);return {ok:true,event:'resurrect',message:'Resurrected.'};
  }
  kill(c,p,killer,{playerAt,invoke,draw}) {
    const session=playerAt(c,p);if(!session)return false;
    const sourceHp=session.death?.sourceHp??session.state.hp;
    session.death={respawnAt:c.now+this.worldConfig.deathTime*1000,sourceHp};
    // IsDead/DeadTick are set BEFORE PLAYERDIE. Stop protects possessions;
    // it does not veto death or its six-second wait.
    const protectedDeath=invoke('PLAYERDIE',[p])!==0;
    session.state.hp=0;
    if(protectedDeath)return false;
    if(killer!==p&&session.status===1)session.status=0;
    const map=this.maps.get(session.state.mapId);if(!map)throw new Error('Unavailable source death map');
    const category=item=>{const type=this.characters.objects.get(item.objectId).type;return type===8?5:type;};
    const drop=item=>{
      let transferred=false;
      const recipient=killer>=1&&killer!==p?playerAt(c,killer):null;
      if(recipient){
        const object=this.characters.objects.get(item.objectId),stack=[6,11].includes(object.type),bag=recipient.inventory.items;
        const existing=stack?bag.find(i=>!i.equipped&&i.objectId===item.objectId):null;
        const slot=existing?.slot??Array.from({length:20},(_,i)=>i+1).find(n=>!bag.some(i=>i.slot===n&&!i.equipped));
        if(slot&&invoke(`GETOBJ${item.objectId}`,[killer,item.value])===0){
          if(existing){existing.value+=item.value;existing.quantity=existing.value;}
          else bag.push({...structuredClone(item),slot,equipped:false});
          transferred=true;
        }
      }
      // Otherwise it falls to the shared map ground where the player died.
      if(!transferred)this.groundFor(c,draw)?.place(map,item,session.state.x,session.state.y);
      session.inventory.items.splice(session.inventory.items.indexOf(item),1);
    };
    // Native selected ammo cursor is an Inv slot, not an object definition.
    const ammo=session.inventory.items.find(i=>!i.equipped&&i.slot===session.ammoSlot);
    if(ammo){const gate=invoke(`DROPOBJ${ammo.objectId}`,[p,ammo.value]);if(!(this.characters.objects.get(ammo.objectId).flags&4)&&gate===0)drop(ammo);}
    const chosen=Math.floor(draw()*5)+1,equipment=()=>session.inventory.items.filter(i=>i.equipped).sort((a,b)=>category(a)-category(b));
    const selected=equipment().find(i=>category(i)===chosen);
    let dropped=false;
    if(selected){const gate=invoke(`DROPOBJ${selected.objectId}`,[p,selected.value]);if(!(this.characters.objects.get(selected.objectId).flags&4)&&gate===0){drop(selected);dropped=true;}}
    if(!dropped)for(const item of equipment()){
      const gate=invoke(`DROPOBJ${item.objectId}`,[p,item.value]);
      if(!(this.characters.objects.get(item.objectId).flags&4)&&gate===0){drop(item);break;}
    }
    for(const item of [...session.inventory.items].filter(i=>!i.equipped).sort((a,b)=>a.slot-b.slot)){
      const rolled=draw()<=.3,gate=invoke(`DROPOBJ${item.objectId}`,[p,item.value]);
      if(rolled&&gate===0&&!(this.characters.objects.get(item.objectId).flags&4))drop(item);
    }
    this.characters.apply(session);return true;
  }
}
