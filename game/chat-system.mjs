// Public say/broadcast and guild chat. Hooks run through SourceCombat.runHook
// (unchanged MAPSAY<map>/BROADCAST scripts); there is no GUILDCHAT script.
// Original behavior: Server/modProcess.bas Say/Broadcast/GuildChat, modServer.bas Guild commands.

export class ChatSystem {
  constructor({hooks=null, now=Date.now}={}) {
    this.hooks=hooks; this.now=now;
    this.tellFloodAt=new Map(); // sessionId -> debt timestamp
    this.chatFloodAt=new Map(); // sessionId -> debt timestamp
  }
  valid(text){return typeof text==='string'&&text.length>=1&&text.length<=512&&!/[^\x20-\x7e]/.test(text);}
  canChat(session,now){return session.character&&session.name&&(session.flags?.[40]??0)===0&&(session.flags?.[41]??0)===0&&!session.death;}
  checkFlood(session,now,isYell){
    if((session.access??0)!==0)return true;
    const debt=Math.max(this.chatFloodAt.get(session.id)??0,now);
    if(debt-now>5000)return false;
    this.chatFloodAt.set(session.id,debt+(isYell?1200:1000));
    return true;
  }

  // Server/modProcess.bas Case 6: MAPSAY<map> runs first; a nonzero (Stop)
  // result suppresses the public line. Script messages go to the speaker.
  say(session,request,players,map){
    const blocked=message=>({ok:false,event:'blocked',message});
    if(!this.valid(request.text))return blocked('Invalid chat text.');
    if(!this.canChat(session,this.now()))return blocked('You cannot use public chat while dead or muted.');
    if(!this.checkFlood(session,this.now(),false))return {ok:false,event:'cooldown',message:'Too many chat messages. Wait for the backlog to drain.'};
    if(!map||map.id!==session.state.mapId)return blocked('Chat map context unavailable.');
    const hook=this.hooks?this.hooks.run(session,`MAPSAY${map.id}`,[request.text]):{value:0,notices:[]};
    if(hook.value!==0)return {ok:true,event:'say',notices:hook.notices};
    return {ok:true,event:'say',notices:hook.notices,chat:{channel:'say',sender:{id:session.id,name:session.name},text:request.text,mapIds:[map.id]}};
  }
  broadcast(session,request,players,map){
    const blocked=message=>({ok:false,event:'blocked',message});
    if(!this.valid(request.text))return blocked('Invalid broadcast text.');
    if(!this.canChat(session,this.now()))return blocked('You cannot broadcast while dead or muted.');
    if(!this.checkFlood(session,this.now(),true))return {ok:false,event:'cooldown',message:'Too many broadcast messages. Wait for the backlog to drain.'};
    if(!map||map.id!==session.state.mapId)return blocked('Broadcast map context unavailable.');
    const hook=this.hooks?this.hooks.run(session,'BROADCAST',[request.text]):{value:0,notices:[]};
    if(hook.value!==0)return {ok:true,event:'broadcast',notices:hook.notices};
    // Server/modProcess.bas Case 15: a delivered broadcast costs 5 mana (floored at 0).
    if(Number.isFinite(session.state.mana))session.state.mana=Math.max(0,session.state.mana-5);
    return {ok:true,event:'broadcast',notices:hook.notices,chat:{channel:'broadcast',sender:{id:session.id,name:session.name},text:request.text,global:true}};
  }
}

export class GuildChatSystem {
  constructor({now=Date.now}={}) {this.now=now;}
  valid(text){return typeof text==='string'&&text.length>=1&&text.length<=512&&!/[^\x20-\x7e]/.test(text);}
  chat(session,request,guildMembers){
    const blocked=message=>({ok:false,event:'blocked',message});
    if(!session.guild)return blocked('You must be in a guild to use guild chat.');
    if(!this.valid(request.text))return blocked('Invalid guild chat text.');
    return {ok:true,event:'guild_chat',chat:{channel:'guild',sender:{id:session.id,name:session.name},text:request.text,guildId:session.guild}};
  }
}