// Chat history in the browser, kept in page memory only (no snapshots, saves or
// localStorage): public chat (say, emote, yell, broadcast, guild) and private tells.
// The server side is game/chat/ (public.mjs, tells.mjs, flood.mjs).
// Wording/colors follow DirectXClient PrintChat calls (modProcess.bas 27/28/11/26/79,
// frmMain.frm own-echo lines): say 7, emote 11, yell 7, broadcast 13, guild 15.
export const PUBLIC_CHANNELS=Object.freeze(['say','emote','yell','broadcast','guild']);
export const CHANNEL_COLORS=Object.freeze({say:7,emote:11,yell:7,broadcast:13,guild:15});
export class MapChatHistory {
  constructor(){this.owner=null;this.items=[];this.seen=new Set();}
  receive(messages,owner){
    if(owner!==this.owner){this.owner=owner;this.items=[];this.seen.clear();}
    const added=[];
    for(const m of messages??[]){
      if(!owner||typeof m?.id!=='string'||m.id.length>128||!PUBLIC_CHANNELS.includes(m.channel)||!['incoming','outgoing'].includes(m.direction)||typeof m.text!=='string'||m.text.length>512||typeof m.sender?.name!=='string'||m.sender.name.length>4096||this.seen.has(m.id))continue;
      const copy=structuredClone(m);this.items.push(copy);this.seen.add(m.id);added.push(copy);
      while(this.items.length>100)this.seen.delete(this.items.shift().id);
    }
    return added;
  }
}
export function formatMapChat(m){
  const own=m.direction==='outgoing';
  switch(m.channel){
    case 'emote':return `${m.sender.name} ${m.text}`;
    case 'yell':return own?`You yell, "${m.text}"`:`${m.sender.name} yells, "${m.text}"`;
    case 'say':return own?`You say, "${m.text}"`:`${m.sender.name} says, "${m.text}"`;
    case 'broadcast':return `${m.sender.name}: ${m.text}`;
    case 'guild':return `${m.sender.name} -> Guild: ${m.text}`;
  }
  return m.text;
}
export function renderMapChat(root,items){
  const atBottom=root.scrollHeight-root.scrollTop-root.clientHeight<24;
  const nodes=items.map(m=>{const node=document.createElement('li');node.className=`chat-${m.channel} c${CHANNEL_COLORS[m.channel]??7}`;node.textContent=formatMapChat(m);return node;});root.replaceChildren(...nodes);if(atBottom)root.scrollTop=root.scrollHeight;
}

// Private tells.
export class TellHistory {
  constructor(){this.owner=null;this.items=[];this.seen=new Set();}
  receive(messages,owner){
    if(owner!==this.owner){this.owner=owner;this.items=[];this.seen.clear();}
    for(const m of messages??[]){
      if(!owner||typeof m?.id!=='string'||m.id.length>128||!['incoming','outgoing'].includes(m.direction)||typeof m.text!=='string'||m.text.length>512||typeof m.sender?.name!=='string'||
          m.sender.name.length>4096||typeof m.recipient?.name!=='string'||m.recipient.name.length>4096||this.seen.has(m.id))continue;
      this.items.push(structuredClone(m));this.seen.add(m.id);
      while(this.items.length>100)this.seen.delete(this.items.shift().id);
    }
  }
}
export function formatTell(m){return m.direction==='outgoing'?`You tell ${m.recipient.name}, "${m.text}"`:`${m.sender.name} tells you, "${m.text}"`;}
export function renderTells(root,items){
  const atBottom=root.scrollHeight-root.scrollTop-root.clientHeight<24;
  const nodes=items.map(m=>{const node=document.createElement('li');node.className=`tell-${m.direction}`;node.textContent=formatTell(m);return node;});
  root.replaceChildren(...nodes);
  if(atBottom)root.scrollTop=root.scrollHeight;
}
