// Source public emote/yell handlers: Server/modProcess.bas:1588-1620.
import {chatGate} from './flood.mjs';
import {SIGHT} from '../public/viewport.mjs';
// World merge: an emote reaches everyone in sight; a yell (which reached the
// neighbouring maps) reaches twice as far (docs/world-merge.md).
export class MapChat {
  valid(request){return ['emote','yell'].includes(request.channel)&&typeof request.text==='string'&&request.text.length>=1&&request.text.length<=512&&!/[^\x20-\x7e]/.test(request.text);}
  send(session,request,players,map,now=Date.now()){
    const blocked=message=>({ok:false,event:'blocked',message});
    if(!this.valid(request))return blocked('Invalid public chat request.');
    if(!session.character||!session.name)return blocked('Choose a class and public name before public chat.');
    const sender=Object.entries(players).find(([,s])=>s===session);
    if(!sender)return blocked('Reconnect before using public chat.');
    if(!map||map.id!==session.state.mapId)throw new Error('Public chat map context unavailable.');
    const gate=chatGate(session,request.channel,players,now);if(gate)return gate;
    return {ok:true,event:request.channel,message:request.channel==='yell'?'Yell sent.':'Emote sent.',chat:{channel:request.channel,sender:{id:Number(sender[0]),name:session.name},text:request.text,near:{mapId:map.id,x:session.state.x,y:session.state.y,...(request.channel==='yell'?{range:2*SIGHT}:{})}}};
  }
}
