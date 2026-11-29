// Public say/broadcast and guild chat. Hooks run through SourceCombat.runHook
// (unchanged MAPSAY<map>/BROADCAST scripts); there is no GUILDCHAT script.
// Original behavior: Server/modProcess.bas Say/Broadcast/GuildChat, modServer.bas Guild commands.
import {chatGate} from './flood.mjs';
import {zoneAt} from './world-map.mjs';

export class ChatSystem {
  constructor({hooks=null, now=Date.now}={}) {
    this.hooks=hooks; this.now=now;
  }
  valid(text){return typeof text==='string'&&text.length>=1&&text.length<=512&&!/[^\x20-\x7e]/.test(text);}
  canChat(session){return !!(session.character&&session.name);}

  // Server/modProcess.bas Case 6: MAPSAY<map> runs first; a nonzero (Stop)
  // result suppresses the public line. Script messages go to the speaker.
  // World merge: ZONESAY<zone> for each zone the speaker stands in (the original
  // map's MAPSAY became its zone's), and the line reaches everyone in sight.
  say(session,request,players,map){
    const blocked=message=>({ok:false,event:'blocked',message});
    if(!this.valid(request.text))return blocked('Invalid chat text.');
    if(!this.canChat(session))return blocked('Choose a class and public name before public chat.');
    const gate=chatGate(session,'say',players,this.now());if(gate)return gate;
    if(!map||map.id!==session.state.mapId)return blocked('Chat map context unavailable.');
    const notices=[];
    for(const zone of zoneAt(map,session.state.x,session.state.y).ids){
      const hook=this.hooks?this.hooks.run(session,`ZONESAY${zone}`,[request.text]):{value:0,notices:[]};
      notices.push(...(hook.notices??[]));if(hook.value!==0)return {ok:true,event:'say',notices};
    }
    return {ok:true,event:'say',notices,chat:{channel:'say',sender:{id:session.id,name:session.name},text:request.text,near:{mapId:map.id,x:session.state.x,y:session.state.y}}};
  }
  broadcast(session,request,players,map){
    const blocked=message=>({ok:false,event:'blocked',message});
    if(!this.valid(request.text))return blocked('Invalid broadcast text.');
    if(!this.canChat(session))return blocked('Choose a class and public name before broadcasting.');
    const gate=chatGate(session,'broadcast',players,this.now());if(gate)return gate;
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
  chat(session,request,guildMembers,players={}){
    const blocked=message=>({ok:false,event:'blocked',message});
    if(!session.guild)return blocked('You must be in a guild to use guild chat.');
    if(!this.valid(request.text))return blocked('Invalid guild chat text.');
    const gate=chatGate(session,'guild',players,this.now());if(gate)return gate;
    return {ok:true,event:'guild_chat',chat:{channel:'guild',sender:{id:session.id,name:session.name},text:request.text,guildId:session.guild}};
  }
}