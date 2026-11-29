import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,statSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

function fixture(t){const dir=mkdtempSync(path.join(process.env.TMPDIR||tmpdir(),'odyssey-save-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return path.join(dir,'private','sessions.json');}

test('save metadata round-trips and later saves preserve it; malformed present metadata fails closed',async t=>{
 const {SessionStore}=await import('../../game/accounts/sessions.mjs');const file=fixture(t),store=new SessionStore(file);
 store.save(new Map(),{feature:{value:7}});store.save(new Map());
 const loaded=new SessionStore(file);loaded.load();assert.deepEqual(loaded.metadata,{feature:{value:7}});
 for(const metadata of [null,[],false]){const text=JSON.stringify({version:1,sessions:[],metadata});writeFileSync(file,text);assert.throws(()=>loaded.load(),/metadata/);assert.equal(readFileSync(file,'utf8'),text);}
});

test('private atomic saves survive a new store instance without losing equipped items or collected objects',async t=>{
 const {SessionStore}=await import('../../game/accounts/sessions.mjs');const file=fixture(t),store=new SessionStore(file),id=randomUUID();
 assert.equal(store.load().size,0);
 const sessions=new Map([[id,{state:{mapId:206,x:5,y:4},inventory:{items:[{slot:1,objectId:1,equipped:true,quantity:1,durability:100}]},collected:['206:5:4'],touched:Date.now()}]]);
 store.save(sessions);
 assert.deepEqual(new SessionStore(file).load(),sessions);
 assert.equal(statSync(file).mode&0o777,0o600);assert.equal(statSync(path.dirname(file)).mode&0o777,0o700);
 const parsed=JSON.parse(readFileSync(file,'utf8'));assert.equal(parsed.version,1);
 sessions.get(id).state.x=6;store.save(sessions);assert.equal(new SessionStore(file).load().get(id).state.x,6);
});

test('corrupt or incompatible saves fail closed and preserve the original bytes',async t=>{
 const {SessionStore}=await import('../../game/accounts/sessions.mjs');const file=fixture(t),store=new SessionStore(file);store.save(new Map());
 for(const text of ['{',JSON.stringify({version:999,sessions:[]}),JSON.stringify({version:1,sessions:[['invalid-id',{}]]})]){
  writeFileSync(file,text);assert.throws(()=>store.load());assert.equal(readFileSync(file,'utf8'),text);
 }
});

test('in-memory mode performs no disk operations and load validation is enforced',async t=>{
 const {SessionStore}=await import('../../game/accounts/sessions.mjs');const memory=new SessionStore();memory.save(new Map());assert.equal(memory.load().size,0);
 const file=fixture(t),store=new SessionStore(file);store.save(new Map([[randomUUID(),{state:{mapId:99999}}]]));
 assert.throws(()=>store.load(s=>s.state.mapId===1),/invalid/i);
});
