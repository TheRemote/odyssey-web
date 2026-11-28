import test from 'node:test';
import assert from 'node:assert/strict';
import {MapChatHistory,formatMapChat,renderMapChat} from '../../public/map-chat.mjs';
const message=(id,text='waves')=>({id,text,channel:'emote',direction:'incoming',sender:{id:1,name:'Red Fox'}});
test('public history bounds memory, deduplicates retransmissions, and clears on account/logout',()=>{
 const h=new MapChatHistory();h.receive([message('one'),message('one')],'a');assert.equal(h.items.length,1);h.receive([],'a');assert.equal(h.items.length,1);
 for(let i=0;i<110;i++)h.receive([message(String(i))],'a');assert.equal(h.items.length,100);h.receive([message('new')],'b');assert.equal(h.items.length,1);h.receive([],null);assert.equal(h.items.length,0);
 h.receive([{...message('bad'),channel:'shout'}],'a');assert.equal(h.items.length,0);
 h.receive([{...message('ok'),channel:'say'}],'a');assert.equal(h.items.length,1);
});
test('public formatting preserves original own/peer emote and yell wording, with literal rendering',t=>{
 const m=message('one','<img src=x onerror=alert(1)>');assert.equal(formatMapChat(m),'Red Fox <img src=x onerror=alert(1)>');
 assert.equal(formatMapChat({...m,channel:'yell'}),'Red Fox yells, "<img src=x onerror=alert(1)>"');assert.equal(formatMapChat({...m,channel:'yell',direction:'outgoing'}),'You yell, "<img src=x onerror=alert(1)>"');
 globalThis.document={createElement:tag=>({tag})};t.after(()=>delete globalThis.document);const root={scrollHeight:10,scrollTop:0,clientHeight:10,replaceChildren(...nodes){this.nodes=nodes;}};renderMapChat(root,[m]);assert.equal(root.nodes[0].textContent,formatMapChat(m));assert.equal(Object.hasOwn(root.nodes[0],'innerHTML'),false);
});
test('say, broadcast and guild use the original client wording',()=>{
 const m={id:'x',text:'hi',channel:'say',direction:'incoming',sender:{id:1,name:'Red Fox'}};
 assert.equal(formatMapChat(m),'Red Fox says, "hi"');assert.equal(formatMapChat({...m,direction:'outgoing'}),'You say, "hi"');
 assert.equal(formatMapChat({...m,channel:'broadcast'}),'Red Fox: hi');assert.equal(formatMapChat({...m,channel:'guild'}),'Red Fox -> Guild: hi');
});
