// /inspector staff editors: access control, validation, live application and
// the persisted overlay that leaves the exported game data untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,existsSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createServer} from '../../server.mjs';

async function start(t,saveFile){
  const server=await createServer({joinGame:false,saveFile,exposeInternals:true});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin=`http://127.0.0.1:${server.address().port}`;
  const stop=()=>new Promise(r=>{server.closeAllConnections();server.close(r);});
  t.after(stop);
  const call=async(route,body)=>{const r=await fetch(origin+route,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});return {status:r.status,data:await r.json().catch(()=>null)};};
  return {origin,call,internals:server.internals,stop};
}
async function staff(api,access=1){
  const username=`s${crypto.randomUUID().replaceAll('-','').slice(0,12)}`;
  await api.call('/api/account',{action:'register',username,password:'pw'});
  const id=(await api.call('/api/account',{action:'login',username,password:'pw'})).data.sessionId;
  api.internals.sessions.get(id).access=access;
  return id;
}
const dir=t=>{const d=mkdtempSync(path.join(process.env.TMPDIR||os.tmpdir(),'inspector-'));t.after(()=>rmSync(d,{recursive:true,force:true}));return d;};

test('the inspector page is served and its API refuses non-staff accounts',async t=>{
  const api=await start(t,null);
  const page=await fetch(api.origin+'/inspector');assert.equal(page.status,200);assert.match(await page.text(),/Odyssey Inspector/);
  const player=await staff(api,0);
  const r=await api.call(`/api/inspector/content?sessionId=${player}`);
  assert.equal(r.status,403);
  const gm=await staff(api,1),ok=await api.call(`/api/inspector/content?sessionId=${gm}`);
  assert.equal(ok.status,200);assert.ok(ok.data.objects.length>500);assert.ok(ok.data.maps.length>=700,'the stitched world maps (docs/world-merge.md)');assert.ok(ok.data.scripts.includes('MAP603_4_2'));
  const script=await api.call(`/api/inspector/script?sessionId=${gm}&name=MAP603_4_2`);assert.match(script.data.source,/PlayerWarp/);
});

test('map edits validate, apply live with a new content version, persist as an overlay and revert',async t=>{
  const d=dir(t),saveFile=path.join(d,'save.json');
  let api=await start(t,saveFile);const gm=await staff(api);
  const {data:{map}}=await api.call(`/api/inspector/map?sessionId=${gm}&id=1`);
  const versionBefore=(await api.call(`/api/inspector/content?sessionId=${gm}`)).data.maps.find(m=>m.id===1);
  const bad=structuredClone(map);bad.tiles[0].att=999;
  assert.equal((await api.call('/api/inspector/save',{sessionId:gm,kind:'maps',id:1,record:bad})).status,400);
  const edit=structuredClone(map);edit.name='Crendale Edited';edit.tiles[13].att=1;
  const saved=await api.call('/api/inspector/save',{sessionId:gm,kind:'maps',id:1,record:edit});
  assert.equal(saved.status,200,JSON.stringify(saved.data));assert.equal(saved.data.applied,'live');
  assert.equal(api.internals.maps.get(1).name,'Crendale Edited','the running world uses the edit');
  assert.equal(api.internals.maps.get(1).tiles[13].att,1);
  const overlayFile=saveFile.replace(/\.json$/,'-content.json');
  assert.ok(existsSync(overlayFile));assert.equal(JSON.parse(readFileSync(overlayFile,'utf8')).maps['1'].name,'Crendale Edited');
  assert.equal(JSON.parse(readFileSync(new URL('../../data/source/game/maps/map_0001.json',import.meta.url),'utf8')).name,'City of Crendale','exported data untouched');
  // A restart loads the overlay.
  await api.stop();api=await start(t,saveFile);
  assert.equal(api.internals.maps.get(1).name,'Crendale Edited');
  const gm2=await staff(api);
  const reverted=await api.call('/api/inspector/revert',{sessionId:gm2,kind:'maps',id:1});
  assert.equal(reverted.status,200);assert.equal(api.internals.maps.get(1).name,'City of Crendale');assert.equal(versionBefore.name,'City of Crendale');
});

test('new maps can be created and object edits reach the live engines',async t=>{
  const api=await start(t,null);const gm=await staff(api);
  const {data:{record}}=await api.call('/api/inspector/new',{sessionId:gm,kind:'maps'});
  assert.ok(!api.internals.maps.stored(record.id),'a blank number, not yet a stored map');
  record.name='Workshop';record.exits.up=1;
  assert.equal((await api.call('/api/inspector/save',{sessionId:gm,kind:'maps',id:record.id,record})).status,200);
  assert.equal(api.internals.maps.get(record.id).name,'Workshop');
  assert.ok((await (await fetch(api.origin+'/api/maps')).json()).some(m=>m.id===record.id),'new map is listed for players');
  const {data:content}=await api.call(`/api/inspector/content?sessionId=${gm}`);
  const dagger=structuredClone(content.objects.find(o=>o.id===1));dagger.name='Trusty Dagger';dagger.sellPrice=25;
  const extra={...dagger,surprise:1};
  assert.equal((await api.call('/api/inspector/save',{sessionId:gm,kind:'objects',id:1,record:extra})).status,400,'records keep their original shape');
  assert.equal((await api.call('/api/inspector/save',{sessionId:gm,kind:'objects',id:1,record:dagger})).status,200);
  assert.equal(api.internals.catalog.objects.find(o=>o.id===1).name,'Trusty Dagger');
  assert.equal(api.internals.combatEngine.characters.objects.get(1).sellPrice,25);
  assert.equal((await (await fetch(api.origin+'/api/catalog')).json()).objects.find(o=>o.id===1).name,'Trusty Dagger');
});
