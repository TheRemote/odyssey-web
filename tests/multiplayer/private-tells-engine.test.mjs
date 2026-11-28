import test from 'node:test';
import assert from 'node:assert/strict';
import {PrivateTells} from '../../game/private-tells.mjs';
const actor=(name,mana=10)=>({name,character:{classId:1},state:{mapId:1,mana},flags:{}});

test('sender slot must be the actual authoritative roster record, not a missing or copied sessionId',()=>{
 const engine=new PrivateTells(),first=actor('First Traveler'),sender=actor('Actual Sender'),target=actor('Blue Fox');
 const request={target:'Blue Fox',text:'hello'},players={1:first,2:sender,3:target};
 assert.equal(engine.send(sender,request,players).tell.sender.id,2);
 const copy=structuredClone(sender),before=structuredClone(copy);
 const denied=engine.send(copy,request,players);assert.equal(denied.ok,false);assert.deepEqual(copy,before,'non-roster sender must not consume mana or flood debt');
});

test('tells honor flags 40/41 but unlike public speech do not reject death or low mana',()=>{
 const engine=new PrivateTells();
 for(const flag of [40,41]){const s=actor('Red Fox'),target=actor('Blue Fox');s.flags[flag]=1;const before=structuredClone(s);assert.equal(engine.send(s,{target:'Blue Fox',text:'hello'},{1:s,2:target}).ok,false);assert.deepEqual(s,before);}
 for(const mana of [0,1,2,3]){const s=actor('Red Fox',mana),target=actor('Blue Fox');s.death={sourceHp:0};const result=engine.send(s,{target:'Blue Fox',text:'hello'},{1:s,2:target});assert.equal(result.ok,true);assert.equal(s.state.mana,Math.max(0,mana-2));}
});

test('bounded tell flood debt drains with server time and rejects excess without charging mana',()=>{
 const engine=new PrivateTells(),s=actor('Red Fox',50),target=actor('Blue Fox'),players={1:s,2:target},request={target:'Blue Fox',text:'hello'};
 for(let i=0;i<6;i++)assert.equal(engine.send(s,request,players,1000).ok,true);
 const mana=s.state.mana;assert.equal(engine.send(s,request,players,1000).ok,false);assert.equal(s.state.mana,mana);
 assert.equal(engine.send(s,request,players,2000).ok,true,'debt at exactly five seconds is still allowed');
});

test('tell lookup uses exact case-insensitive names before first ascending slot prefix',()=>{
 const engine=new PrivateTells(),s=actor('Red Fox'),prefix=actor('Blue Fox'),exact=actor('Blue');
 assert.equal(engine.send(s,{target:'bLuE',text:'hello'},{1:s,2:prefix,3:exact}).tell.recipient.id,3);
 assert.equal(engine.send(s,{target:'Blu',text:'hello'},{1:s,3:exact,2:prefix}).tell.recipient.id,2);
 const before=structuredClone(s);assert.equal(engine.send(s,{target:'missing',text:'hello'},{1:s,2:prefix}).ok,false);assert.equal(s.state.mana,before.state.mana);
});

test('tell text validation preserves ASCII bytes, rejects unsupported encoding and bounds before mutation',()=>{
 const engine=new PrivateTells();for(const text of [' ', '<img onerror=alert(1)>', 'x'.repeat(512)])assert.equal(engine.valid({target:'B',text}),true);
 for(const text of ['',null,{},'x'.repeat(513),'hello\nthere','é','\u0000'])assert.equal(engine.valid({target:'Blue Fox',text}),false);
});
