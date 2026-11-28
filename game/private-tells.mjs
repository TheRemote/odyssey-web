// Private tell: modProcess.bas:1537-1559; client FindPlayer:2046-2074.
export class PrivateTells {
  valid(request){return typeof request.target==='string'&&request.target.length>=1&&request.target.length<=4096&&!/[^\x20-\x7e]/.test(request.target)&&typeof request.text==='string'&&request.text.length>=1&&request.text.length<=512&&!/[^\x20-\x7e]/.test(request.text);}
  send(session,request,players,now=Date.now()){
    const blocked=message=>({ok:false,event:'blocked',message});
    if(!this.valid(request))return blocked('Invalid private message.');
    if(!session.character||!session.name)return blocked('Choose a class and public character name before sending messages.');
    if((session.flags?.[40]??0)>0||(session.flags?.[41]??0)>0)return blocked('You are not permitted to talk right now.');
    const roster=Object.entries(players).map(([id,s])=>({id:Number(id),session:s})).filter(p=>p.session.character&&p.session.name).sort((a,b)=>a.id-b.id);
    const sender=roster.find(p=>p.session===session),key=request.target.toUpperCase();
    if(!sender)return blocked('Reconnect to send a private message.');
    // Source tell debt is 1000ms, with a strict >5000ms threshold.
    // Port safety policy rejects excess instead of synthesizing timed autosquelch flags.
    if((session.access??0)===0){const debt=Math.max(session.tellFloodAt??0,now);if(debt-now>5000)return {ok:false,event:'cooldown',message:'Too many private messages. Wait for the backlog to drain.'};session.tellFloodAt=debt+1000;}
    // Preserve exact match priority, then first native-slot prefix match.
    const recipient=roster.find(p=>p.session.name.toUpperCase()===key)??roster.find(p=>p.session.name.toUpperCase().startsWith(key));
    if(!recipient)return blocked('No such player is connected.');
    session.state.mana=Math.max(0,session.state.mana-2);
    return {ok:true,event:'tell',message:'Private message sent.',tell:{sender:{id:sender.id,name:session.name},recipient:{id:recipient.id,name:recipient.session.name},text:request.text}};
  }
}
