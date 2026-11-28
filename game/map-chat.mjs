// Source public emote/yell handlers: Server/modProcess.bas:1588-1620.
export class MapChat {
  valid(request){return ['emote','yell'].includes(request.channel)&&typeof request.text==='string'&&request.text.length>=1&&request.text.length<=512&&!/[^\x20-\x7e]/.test(request.text);}
  send(session,request,players,map,now=Date.now()){
    const blocked=message=>({ok:false,event:'blocked',message});
    if(!this.valid(request))return blocked('Invalid public chat request.');
    if(!session.character||!session.name)return blocked('Choose a class and public name before public chat.');
    if((session.flags?.[40]??0)>0||(session.flags?.[41]??0)>0||session.death)return blocked('You cannot use public chat while dead or muted.');
    const sender=Object.entries(players).find(([,s])=>s===session);
    if(!sender)return blocked('Reconnect before using public chat.');
    if(!map||map.id!==session.state.mapId)throw new Error('Public chat map context unavailable.');
    // Shared with tells: original FloodTimer is one per player, not per channel.
    if((session.access??0)===0){const debt=Math.max(session.tellFloodAt??0,now);if(debt-now>5000)return {ok:false,event:'cooldown',message:'Too many chat messages. Wait for the backlog to drain.'};session.tellFloodAt=debt+(request.channel==='yell'?1200:1000);}
    return {ok:true,event:request.channel,message:request.channel==='yell'?'Yell sent.':'Emote sent.',chat:{channel:request.channel,sender:{id:Number(sender[0]),name:session.name},text:request.text,mapIds:request.channel==='yell'?[map.id,...['up','down','left','right'].map(direction=>map.exits[direction])]:[map.id]}};
  }
}
