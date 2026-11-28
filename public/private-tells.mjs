// Ephemeral per-browser history; never localStorage, snapshots or save records.
export class TellHistory {
  constructor(){this.owner=null;this.items=[];this.seen=new Set();}
  receive(messages,owner){
    if(owner!==this.owner){this.owner=owner;this.items=[];this.seen.clear();}
    for(const m of messages??[]){
      if(!owner||typeof m?.id!=='string'||m.id.length>128||!['incoming','outgoing'].includes(m.direction)||typeof m.text!=='string'||m.text.length>512||typeof m.sender?.name!=='string'||m.sender.name.length>4096||typeof m.recipient?.name!=='string'||m.recipient.name.length>4096||this.seen.has(m.id))continue;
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
