// Runs every original script through the live SourceCombat.runHook path with the
// parameters the original server passes, restoring the player between runs, and
// groups failures by cause. Usage: node tools/script_coverage.mjs [--json out.json] [--filter REGEX]
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createServer} from '../server.mjs';

const args=process.argv.slice(2);
const flag=n=>{const i=args.indexOf(n);return i>=0?args[i+1]:null;};
const filter=flag('--filter')?new RegExp(flag('--filter'),'i'):null;
const corpus=JSON.parse(readFileSync(new URL('../data/game/scripts.json',import.meta.url),'utf8'));
const sources=new Map(corpus.rows.map(r=>[r.name.toUpperCase(),r.source]));
const tmp=mkdtempSync(path.join(process.env.TMPDIR||os.tmpdir(),'coverage-'));
const server=await createServer({exposeInternals:true,joinGame:false,saveFile:path.join(tmp,'save.json')});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`;
const post=async(p,b)=>(await fetch(origin+p,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)})).json();
// A first player occupies slot 1 so the measured player is slot 2 (multiplayer authority).
{await post('/api/account',{action:'register',username:'occupant',password:'pw'});const o=await post('/api/account',{action:'login',username:'occupant',password:'pw'});
 await post('/api/character',{sessionId:o.sessionId,classId:2});await post('/api/appearance',{sessionId:o.sessionId,gender:1});await post('/api/identity',{sessionId:o.sessionId,name:'Occupant'});
 fetch(`${origin}/api/events?sessionId=${o.sessionId}`).then(r=>r.body.getReader()).then(async r=>{for(;;){if((await r.read()).done)break;}}).catch(()=>{});await new Promise(r=>setTimeout(r,200));}
await post('/api/account',{action:'register',username:'coverage',password:'pw'});
const {sessionId}=await post('/api/account',{action:'login',username:'coverage',password:'pw'});
await post('/api/character',{sessionId,classId:1});await post('/api/appearance',{sessionId,gender:0});await post('/api/identity',{sessionId,name:'Coverage'});
const ctl=new AbortController();
fetch(`${origin}/api/events?sessionId=${sessionId}`,{signal:ctl.signal}).then(r=>r.body.getReader()).then(async r=>{for(;;){if((await r.read()).done)break;}}).catch(()=>{});
await new Promise(r=>setTimeout(r,300));
const {combatEngine,sessions,liveRuntime}=server.internals;
clearInterval(liveRuntime.timer);liveRuntime.timer=null; // freeze the world clock: measure scripts only
const session=sessions.get(sessionId);
const baseline=structuredClone(session);

function plan(name){
  let m;
  if((m=/^MAP(\d+)_(\d+)_(\d+)$/.exec(name)))return {family:'tile',mapId:+m[1],x:+m[2],y:+m[3],params:[]};
  if((m=/^(JOINMAP|PARTMAP|MAPSAY)(\d+)/.exec(name)))return {family:m[1],mapId:+m[2],params:m[1]==='MAPSAY'?['hello']:[]};
  if((m=/^(USEOBJ|DROPOBJ)(\d+)$/.exec(name)))return {family:m[1],params:[]};
  if((m=/^GETOBJ(\d+)$/.exec(name)))return {family:'GETOBJ',params:[1]};
  if((m=/^SPELL(\d+)$/.exec(name)))return {family:'SPELL',params:[]};
  if(name==='COMMAND')return {family:'COMMAND',params:['help','','','']};
  if(name==='BROADCAST')return {family:'BROADCAST',params:['hi']};
  if(/^(MONSTER|ATTACKMONSTER|MVM)/.test(name))return {family:'monster',skip:'needs monster actor context (covered by monster tests)'};
  // Helpers reached through RunScript inherit the caller's Parameter() slots; a
  // helper whose Main takes STRING parameters is reached from a command, so give
  // it empty strings rather than numbers.
  const main=/(?:Sub|Function)\s+Main\s*\(([^)]*)\)/i.exec(sources.get(name)??'');
  const types=main?main[1].split(',').map(p=>/as\s+string/i.test(p)?'':0):[];
  return {family:'helper',params:types.slice(1)};
}
const results=[];
for(const row of corpus.rows){
  const name=row.name.toUpperCase();if(filter&&!filter.test(name))continue;
  const p=plan(name);
  if(p.skip){results.push({name,family:p.family,status:'skipped',reason:p.skip});continue;}
  for(const k of Object.keys(session))delete session[k];Object.assign(session,structuredClone(baseline));
  if(p.mapId&&server.internals.maps.has(p.mapId))Object.assign(session.state,{mapId:p.mapId,x:p.x??5,y:p.y??5});
  let out;
  try{out=combatEngine.runHook(session,name,p.params);}catch(error){out={error:error.message};}
  results.push({name,family:p.family,status:out.error?'error':'ok',error:out.error??null,value:out.value??null});
}
ctl.abort();server.closeAllConnections();server.close();

const by=(list,key)=>list.reduce((m,r)=>{(m[r[key]]??=[]).push(r);return m;},{});
const fams=by(results,'family');
console.log('family'.padEnd(12),'ok'.padStart(6),'error'.padStart(6),'skip'.padStart(6));
for(const [f,list] of Object.entries(fams))console.log(f.padEnd(12),...['ok','error','skipped'].map(s=>String(list.filter(r=>r.status===s).length).padStart(6)));
const causes={};
for(const r of results.filter(r=>r.status==='error')){
  const key=r.error.replace(/^[A-Z0-9_]+:\d+:\d+: /,'').replace(/\d+/g,'#').slice(0,90);
  (causes[key]??=[]).push(r.name);
}
console.log('\nTop failure causes:');
for(const [k,v] of Object.entries(causes).sort((a,b)=>b[1].length-a[1].length).slice(0,40))console.log(String(v.length).padStart(5),k,'  e.g.',v.slice(0,3).join(','));
const out=flag('--json');if(out)writeFileSync(out,JSON.stringify({results,causes},null,1));
process.exit(0);
