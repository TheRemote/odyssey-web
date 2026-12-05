import {countKill as guildKill,weekly as guildWeekly,guildRanking} from './game/guilds/goals.mjs';
import {Bounties,validBounties} from './game/players/bounties.mjs';
import {eventBoard,eventSummary,runSchedule,WAITING_ROOM,carnageGame} from './game/world/events.mjs';
import http from 'node:http';
import { randomUUID,createHash } from 'node:crypto';
import {LiveServer} from './game/live/live-server.mjs';
import {sendMail} from './game/accounts/mail.mjs';
import {Reports} from './game/reports/reports.mjs';
import {PerfTrace} from './game/live/perf.mjs';
import { readFile, stat } from 'node:fs/promises';
import { readFileSync, createReadStream, existsSync, writeFileSync, mkdirSync, openSync, closeSync, fsyncSync, renameSync, unlinkSync, readdirSync, copyFileSync } from 'node:fs';
import { gzipSync, gzip as gzipAsync, brotliCompress, constants as zlibConstants } from 'node:zlib';
// Brotli where the browser takes it (smaller than gzip for text); gzip otherwise.
const acceptsBr=req=>/\bbr\b/.test(req.headers['accept-encoding']??'');
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {validateScriptFlags} from './game/scripting/flags.mjs';
import {objectUsage,monsterUsage,npcUsage} from './game/editor/usage.mjs';
import {QuestRoutes,validateQuest,validProgress,blankQuest,progressOf} from './game/quests/quests.mjs';
import {buildGuide,noteText,needs as guideNeeds} from './game/quests/guide.mjs';
import {questRewards,objectsIn} from './game/quests/rewards.mjs';
import {Appearance} from './game/players/appearance.mjs';
import {CharacterIdentity} from './game/players/identity.mjs';
import {PrivateTells} from './game/chat/tells.mjs';
import {MapChat} from './game/chat/public.mjs';
import {ChatSystem} from './game/chat/public.mjs';
import {GuildChatSystem} from './game/chat/public.mjs';
import {GuildService} from './game/guilds/guilds.mjs';
import {Parties} from './game/parties/parties.mjs';
import {MonsterSimulation} from './game/monsters/simulation.mjs';
import {normalizeEquipment,giveObject} from './game/items/inventory.mjs';
import {ContentStore,KINDS,overlay,sameShape,validateWorldMap,blankWorldMap,blankLike} from './game/editor/content.mjs';
import {MapTable} from './game/world/map-table.mjs';
import {expandMap,packMap,tileAt,inBounds,zoneAt,npcNear,edgeAt} from './game/world/map.mjs';
import {inSight} from './public/viewport.mjs';
import {WORLD_FIELDS,WORLD_GROUPS,validateWorldOptions,startLocations,startingObjects} from './game/world/options.mjs';
import {checkScript,SCRIPT_NAME,MAX_SCRIPT_SOURCE} from './game/scripting/check.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const TTL = 30 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 10000;
const DIRECTIONS = new Set(['up','down','left','right']);
const PUBLIC = new Map([
  ['/', ['public/index.html','text/html; charset=utf-8']],
  ['/favicon.ico',['public/favicon.ico','image/x-icon']],
  ['/inspector',['public/inspector.html','text/html; charset=utf-8']],
  ['/quests',['public/quests.html','text/html; charset=utf-8']],
  ['/quests.mjs',['public/quests.mjs','text/javascript; charset=utf-8']],
  ['/quests.css',['public/quests.css','text/css; charset=utf-8']],
  ['/inspector.mjs',['public/inspector.mjs','text/javascript; charset=utf-8']],
  ['/inspector.css',['public/inspector.css','text/css; charset=utf-8']],
  ['/style.css',['public/style.css','text/css; charset=utf-8']],
  ['/hud.mjs',['public/hud.mjs','text/javascript; charset=utf-8']],
  ['/visual-effects.mjs',['public/visual-effects.mjs','text/javascript; charset=utf-8']],
  ['/music.mjs',['public/music.mjs','text/javascript; charset=utf-8']],
  ['/lighting.mjs',['public/lighting.mjs','text/javascript; charset=utf-8']],
  ['/windows.mjs',['public/windows.mjs','text/javascript; charset=utf-8']],
  ['/world-map.mjs',['public/world-map.mjs','text/javascript; charset=utf-8']],
  ['/navigation.mjs',['public/navigation.mjs','text/javascript; charset=utf-8']],
  ['/fx.mjs',['public/fx.mjs','text/javascript; charset=utf-8']],
  ['/randomize-tiles.mjs',['public/randomize-tiles.mjs','text/javascript; charset=utf-8']],
  ['/viewport.mjs',['public/viewport.mjs','text/javascript; charset=utf-8']],
  ['/character.mjs',['public/character.mjs','text/javascript; charset=utf-8']],
  ['/app.mjs',['public/app.mjs','text/javascript; charset=utf-8']],
  ['/world-connection.mjs',['public/world-connection.mjs','text/javascript; charset=utf-8']],
  ['/world-protocol.mjs',['public/world-protocol.mjs','text/javascript; charset=utf-8']],
  ['/chat.mjs',['public/chat.mjs','text/javascript; charset=utf-8']],
  ['/password-change.mjs',['public/password-change.mjs','text/javascript; charset=utf-8']],
  ['/animation.mjs',['public/animation.mjs','text/javascript; charset=utf-8']],
  ['/map-animation.mjs',['public/map-animation.mjs','text/javascript; charset=utf-8']],
  ['/movement-input.mjs',['public/movement-input.mjs','text/javascript; charset=utf-8']],
  ['/projectile-effects.mjs',['public/projectile-effects.mjs','text/javascript; charset=utf-8']],
  ['/float-text.mjs',['public/float-text.mjs','text/javascript; charset=utf-8']],
]);
const ASSETS = new Set(['tiles_rsc.png','sprites_rsc.png','objects_rsc.png','effects_rsc.png','interface_rsc.png','stats_rsc.png','inventory_rsc.png','InterfaceLights_rsc.png','menu_rsc.png','wait_rsc.png','hpbar_rsc.png','atts_rsc.png']);

class HttpError extends Error {
  constructor(status,message) { super(message); this.status=status; }
}
async function body(req,limit=4096) {
  if (!(req.headers['content-type'] || '').startsWith('application/json')) throw new HttpError(415,'JSON body required.');
  let text=''; let bytes=0;
  for await (const chunk of req) {
    bytes+=chunk.length;
    if (bytes>limit) throw new HttpError(413,'Request too large.');
    text+=chunk.toString('utf8');
  }
  let parsed;
  try { parsed=JSON.parse(text); } catch { throw new HttpError(400,'Invalid JSON.'); }
  if (!parsed || Array.isArray(parsed) || typeof parsed!=='object') throw new HttpError(400,'Expected JSON object.');
  return parsed;
}

export async function createServer({warmQuestGuides=false,saveFile=null,publicRoot=path.join(ROOT,'public'),random=()=>Math.random(),testGrants=false,devJump=false,exposeInternals=false,joinGame=true,admins={},reconnectGrace=5000,trustProxy=false}={}) {
  // The client's address. Behind a reverse proxy on this machine (Apache in front, the
  // game on 127.0.0.1) every request comes from loopback: with trustProxy, a loopback
  // request's address is the last X-Forwarded-For entry, the one the proxy added (a
  // client cannot forge it; earlier entries can be). Used for login throttling and IP bans.
  const clientIp=req=>{
    const socket=String(req.socket.remoteAddress??'').replace(/^::ffff:/,'');
    if(!trustProxy||!['127.0.0.1','::1'].includes(socket))return socket;
    const forwarded=String(req.headers['x-forwarded-for']??'').split(',').map(a=>a.trim()).filter(Boolean).at(-1);
    return forwarded&&/^[0-9a-fA-F.:]{2,45}$/.test(forwarded)?forwarded.replace(/^::ffff:/,''):socket;
  };
  const streamTickets=new Map();
  let liveRuntime=null,revision=0,commandSerial=0,worldDay=null,lastMinute=Date.now();const worldEpoch=randomUUID();
  let worldSaveInterval=null;
  const randomReplay=[];
  let randomDraws=null;
  const rng=()=>{const value=randomReplay.length?randomReplay.shift():random();randomDraws?.push(value);return value;};
  // Freeze the public bundle per process so candidate edits cannot mix new
  // HTML/modules with the API of a still-running older build.
  const publicBundle=new Map(await Promise.all([...PUBLIC].map(async([route,[file]])=>[route,await readFile(path.join(publicRoot,path.basename(file)))])));
  const { World,playerMovementStep } = await import('./game/world/movement.mjs');
  const { SessionStore } = await import('./game/accounts/sessions.mjs');
  const { Inventory } = await import('./game/items/inventory.mjs');
  const { GroundItems } = await import('./game/items/ground-rules.mjs');
  const { SharedGuilds } = await import('./game/guilds/state.mjs');
  const { SharedAccounts } = await import('./game/accounts/accounts.mjs');
  const { Shops } = await import('./game/npcs/shops.mjs');
  const { Bank } = await import('./game/npcs/bank.mjs');
  // Staff edits from /inspector are an overlay on the exported data (see game/editor/content.mjs).
  const perf=new PerfTrace();perf.start();
  console.log(`[start] ${new Date().toISOString()} server starting`);
  const contentStore=new ContentStore(saveFile?saveFile.replace(/\.json$/,'-content.json'):null);
  {const save=contentStore.save.bind(contentStore);contentStore.save=(...a)=>perf.timed('save world content (maps, scripts...)',()=>save(...a));}
  const contentEdits=contentStore.load();
  const catalog=JSON.parse(await readFile(path.join(ROOT,'data/game/catalog.json'),'utf8'));
  overlay(catalog.objects,contentEdits.objects);
  const extendedCatalog=JSON.parse(await readFile(path.join(ROOT,'data/game/extended-catalog.json'),'utf8'));
  for(const [kind,table] of [['magic','Magic'],['prefix','Prefix'],['suffix','Suffix']])overlay(extendedCatalog.tables[table],contentEdits[kind],'Number');

  const consumablePolicy=JSON.parse(await readFile(path.join(ROOT,'data/game/consumable-policy.json'),'utf8'));
  const hookPolicy=JSON.parse(await readFile(path.join(ROOT,'data/game/hook-policy.json'),'utf8'));
  // Original script hooks present in the private corpus (GETOBJ/DROPOBJ/USEOBJ/…).
  const presentHooks=new Set(hookPolicy.present.map(n=>n.toUpperCase()));
  // Hook adapter for the item engines (inventory, shops, ground): each hook runs
  // as the acting player through runLiveHook, with the original Parameter() list.
  const hooks={present:presentHooks,run(name,context={}){
    name=String(name).toUpperCase();
    if(!presentHooks.has(name)||!context.session)return {ok:true,message:''};
    const r=runLiveHook(context.session,name,context.params??(name.startsWith('GETOBJ')?[context.value??0]:[]));
    if(r.error)return {ok:false,message:'That object’s script stopped with an error; staff can see it in the server log.'};
    return {ok:r.value===0,message:r.notices.map(n=>n.text).join('\n'),notices:r.notices};
  }};
  const {Affixes}=await import('./game/items/affixes.mjs');
  const affixes=new Affixes(structuredClone(extendedCatalog));
  const inventoryEngine=new Inventory(catalog,consumablePolicy,hooks,affixes);
  const groundItems=new GroundItems(catalog,{rng,hooks,affixes,resetTime:hookPolicy.objectResetTime});
  const npcCatalog=JSON.parse(await readFile(path.join(ROOT,'data/game/npcs.json'),'utf8'));
  // A deleted NPC ({deleted:true, name}) is left out of the catalog (the inspector's Delete).
  overlay(npcCatalog.npcs,Object.fromEntries(Object.entries(contentEdits.npcs).filter(([,r])=>!r?.deleted)));
  {const gone=new Set(Object.entries(contentEdits.npcs).filter(([,r])=>r?.deleted).map(([id])=>Number(id)));if(gone.size)npcCatalog.npcs.splice(0,Infinity,...npcCatalog.npcs.filter(n=>!gone.has(n.id)));}
  const shops=new Shops(npcCatalog,catalog,{hooks});
  const bankEngine=new Bank(npcCatalog,catalog,affixes,hooks);
  const {Repairs}=await import('./game/npcs/repairs.mjs');
  const repairs=new Repairs(npcCatalog,catalog,{bank:bankEngine});
  const index=JSON.parse(await readFile(path.join(ROOT,'data/game/maps/index.json'),'utf8'));
  // World maps (docs/world-merge.md): the original maps stitched by tools/stitch_world.mjs.
  // legacy.json maps each original map number to its world map and block offset; the
  // numbers merged into a bigger map are no longer maps of their own.
  const legacy=JSON.parse(await readFile(path.join(ROOT,'data/game/legacy.json'),'utf8')).maps;
  const retired=new Map(Object.entries(legacy).filter(([old,at])=>Number(old)!==at.map).map(([old,at])=>[Number(old),at]));
  // Every map number 1–3000 exists; unsaved numbers are blank maps (game/world/map-table.mjs).
  const maps=new MapTable(await Promise.all(index.map(async entry=>[
    entry.id, expandMap(JSON.parse(await readFile(path.join(ROOT,`data/game/maps/map_${String(entry.id).padStart(4,'0')}.json`),'utf8'))),
  ])),{retired});
  if (maps.size!==index.length) throw new Error('Duplicate map IDs.');
  for(const [id,edited] of Object.entries(contentEdits.maps)){
    // Inspector edits are stored compactly; edits from before the world merge (12x12
    // original-format maps) no longer apply and are ignored.
    const n=Number(id);
    // A deleted map ({deleted:true, name}): its number is blank, as if never saved.
    if(edited?.deleted===true){maps.delete(n);const at=index.findIndex(e=>e.id===n);if(at>=0)index.splice(at,1);continue;}
    if(!Array.isArray(edited?.chunks)){console.error(`Map ${id} edit predates the world merge; ignored.`);continue;}
    maps.set(n,expandMap(edited));
    const entry={id:n,name:edited.name,width:edited.width,height:edited.height,sources:edited.chunks.map(c=>c.source??0),sha256:edited.sha256??null};
    const at=index.findIndex(e=>e.id===n);if(at>=0)index[at]=entry;else{index.push(entry);index.sort((a,b)=>a.id-b.id);}
  }
  // An original position (map, x, y) in world coordinates; unchanged if the map is not an original one.
  const toWorld=p=>{const at=legacy[p.mapId];if(at&&p.mapId!==undefined){p.mapId=at.map;p.x+=at.x;p.y+=at.y;}return p;};
  // A map's version: the hash of its compact text (what players download), kept with that text
  // so the download needn't make it again (hashing the expanded map took ~30 ms on the world map).
  const mapTexts=new Map();
  // keep: hold the text for the download (an edited map, fetched by everyone at once); at startup
  // only the hashes are kept (the texts of all 451 maps were held, most never asked for).
  const mapHash=(map,keep=true)=>{const text=JSON.stringify(packMap(map)),hash=createHash('sha256').update(text).digest('hex');if(keep)mapTexts.set(hash,text);return hash;};
  const mapVersions=new Map([...maps].map(([id,map])=>[id,mapHash(map,false)]));
  // Bumped by every map edit; the minimap's NPC marks (/api/landmarks) are kept until it changes.
  const landmarkCache=new Map();let mapEdits=0;const mapsVersion=()=>mapEdits;
  // NPC definitions by number (rebuilt after an NPC edit, which bumps mapEdits): every view
  // looked each NPC in sight up by searching the whole list.
  let npcIndex=null,npcIndexAt=-1;
  const npcDef=id=>{if(npcIndexAt!==mapEdits||!npcIndex||npcIndex.size!==npcCatalog.npcs.length){npcIndex=new Map(npcCatalog.npcs.map(n=>[n.id,n]));npcIndexAt=mapEdits;}return npcIndex.get(id);};
  // Blank maps get their version the first time a player is there.
  const versionOf=id=>{if(!mapVersions.has(id)&&maps.has(id))mapVersions.set(id,mapHash(maps.get(id)));return mapVersions.get(id);};
  const world=new World(maps);
  const mapBodies=new Map();
  const mapBody=id=>{const version=versionOf(id),cached=mapBodies.get(id);if(cached?.version===version)return cached;
    const text=mapTexts.get(version)??JSON.stringify(packMap(maps.get(id)));mapTexts.delete(version);
    // Compressed on the thread pool; a request that comes before it is done waits for it.
    const body={version,text,gzip:null,br:null};body.zipping=Promise.all([new Promise(done=>gzipAsync(text,(error,z)=>{body.gzip=error?null:z;done();})),new Promise(done=>brotliCompress(text,{params:{[zlibConstants.BROTLI_PARAM_QUALITY]:9}},(error,z)=>{body.br=error?null:z;done();}))]);
    mapBodies.set(id,body);return body;};
  const characterConfig=JSON.parse(await readFile(path.join(ROOT,'data/game/character-config.json'),'utf8'));
  const monsterCatalog=JSON.parse(await readFile(path.join(ROOT,'data/game/monsters.json'),'utf8'));
  overlay(monsterCatalog.monsters,contentEdits.monsters);
  const {SourceCharacters}=await import('./game/players/characters.mjs');
  const charactersEngine=new SourceCharacters(characterConfig,catalog,affixes);
  const appearance=new Appearance();
  const identity=new CharacterIdentity({npcs:npcCatalog.npcs});
  const privateTells=new PrivateTells();
  const mapChat=new MapChat();
  // Original MAPSAY/BROADCAST scripts run in the live world.
  const chatSystem=new ChatSystem({hooks:{run:(session,name,args)=>combatEngine.runHook(session,name,args)},now:Date.now});
  // GuildChatSystem instantiated after combatEngine
  const {Spells}=await import('./game/players/spells.mjs');
  const spells=new Spells(structuredClone(extendedCatalog),JSON.parse(await readFile(path.join(ROOT,'data/game/spell-policy.json'),'utf8')));
  spells.present=presentHooks; // includes scripts staff add in the inspector
  const {Skills,validSkills,validMagic}=await import('./game/players/skills.mjs');
  const skillsEngine=new Skills({world,objects:inventoryEngine.objects,rng});
  const {Keys}=await import('./game/items/keys.mjs');
  const keys=new Keys(catalog,hookPolicy);
  const {Regeneration}=await import('./game/players/regeneration.mjs');
  const regeneration=new Regeneration(characterConfig,hookPolicy);
  const {SourceCombat}=await import('./game/combat/combat.mjs');
  const combatEngine=new SourceCombat(monsterCatalog,maps,{rng,bank:bankEngine,characters:charactersEngine,ground:groundItems,hooks,catalog,magicName:n=>spells.definitions.find(d=>d.Number===n)?.Name??''});
  const sharedAccounts=new SharedAccounts({now:Date.now});
  combatEngine.shared.accounts=sharedAccounts;
  world.doors=combatEngine.shared.doors;
  const guildChat=new GuildChatSystem({now:Date.now});
  // Guild halls (exported from the original Halls table by tools/export_halls.py).
  const halls=overlay(JSON.parse(await readFile(path.join(ROOT,'data/game/halls.json'),'utf8')),contentEdits.halls);
  // Quests (game/quests/quests.mjs): data/game/quests.json with the inspector's edits.
  const quests=overlay(JSON.parse(await readFile(path.join(ROOT,'data/game/quests.json'),'utf8')),contentEdits.quests);
  const questRoutes=new QuestRoutes(maps,{monsters:id=>monsterCatalog.monsters.find(m=>m.id===id),npcs:()=>npcCatalog.npcs,objects:id=>inventoryEngine.objects.get(id)});
  combatEngine.quests=quests;
  let questsVersion=1;
  const guildService=new GuildService(combatEngine.shared.guilds,{npcNames:npcCatalog.npcs.map(n=>n.name),halls,maps});
  const store=new SessionStore(saveFile);
  const worldStore=new (await import('./game/world/store.mjs')).WorldStore(saveFile?saveFile.replace(/\.json$/,'-world.json'):null);
  // Load shared world state
  const worldData=worldStore.load();
  // A world save from before the world merge positions ground items, doors and map
  // vacancy in original coordinates: those reset (items and monsters respawn).
  if(Object.keys(worldData).length&&!worldData.worldMerge){for(const key of ['ground','doors','world','monsters'])delete worldData[key];}
  // ---- World options (the original Data row / frmOptions) -----------------------
  // data/game/world-options.json with the inspector's edits over it. The MOTD
  // used to live only in the world save (/god motd); that value is kept until the
  // MOTD is edited here.
  const worldDefaults=JSON.parse(await readFile(path.join(ROOT,'data/game/world-options.json'),'utf8')).options;
  const worldOptions=(()=>{
    const merged={...worldDefaults,...contentEdits.world};
    if(!Object.hasOwn(contentEdits.world,'MOTD')&&typeof worldData.motd==='string')merged.MOTD=worldData.motd;
    const r=validateWorldOptions(merged,{objects:inventoryEngine.objects});
    if(r.ok)return r.options;
    console.error('World option edits ignored:',r.errors.map(e=>e.message).join(' '));
    return {...worldDefaults,MOTD:typeof merged.MOTD==='string'?merged.MOTD:worldDefaults.MOTD};
  })();
  // Every consumer holds its own copy; keep them in step (frmOptions btnOk_Click).
  const lifeConfig=structuredClone(combatEngine.services.worldConfig);combatEngine.services.worldConfig=lifeConfig;combatEngine.services.life.worldConfig=lifeConfig;
  guildService.rules={...guildService.rules};
  const WORLD_STATS=['MaxLevel','StatStrength','StatEndurance','StatIntelligence','StatConcentration','StatConstitution','StatStamina','StatWisdom'];
  function applyWorldOptions(){
    const o=worldOptions;
    for(const target of new Set([characterConfig.world,charactersEngine.config.world,combatEngine.characters.config.world,regeneration.world]))for(const k of WORLD_STATS)target[k]=o[k];
    lifeConfig.deathTime=o.DeathTime;lifeConfig.starts=startLocations(o);
    for(const g of new Set([groundItems,combatEngine.ground,combatEngine.sharedGround,combatEngine.sharedGround.ground,combatEngine.shared.world]))g.resetTime=o.ObjResetTime;
    Object.assign(guildService.rules,{joinLevel:o.GuildJoinLevel,joinPrice:o.GuildJoinPrice,newLevel:o.GuildNewLevel,newPrice:o.GuildNewPrice,maxMembers:o.GuildMaxMembers,
      upkeepMembers:o.GuildUpkeepMembers,upkeepSprite:o.GuildUpkeepSprite,money:o.ObjMoney});
    bankEngine.money=shops.money=repairs.money=o.ObjMoney;
    skillsEngine.options=o;
  }
  applyWorldOptions();
  // modProcess.bas Create New Character: the character starts at StartLocation(0)
  // with World.StartObjects in bag slots 1–8 (weapons/armour at full durability,
  // money with its amount).
  function startCharacter(s){
    const at=startLocations(worldOptions)[0],old=s.state.mapId;
    Object.assign(s.state,{mapId:at.mapId,x:at.x,y:at.y});
    if(old!==at.mapId&&liveRuntime?.slot(s)){combatEngine.shared.world.leave(s,old);combatEngine.shared.world.enter(s,at.mapId);}
    for(const {slot,objectId,value} of startingObjects(worldOptions)){
      const object=inventoryEngine.objects.get(objectId);if(!object||s.inventory.items.some(i=>i.slot===slot))continue;
      const stack=[6,11].includes(object.type),worn=[1,2,3,4].includes(object.type)?object.data[0]*10:object.type===8?object.data[1]*10:null;
      if(stack&&!(value>0))continue;
      s.inventory.items.push({slot,objectId,value:stack?value:worn??0,quantity:stack?value:1,durability:worn,equipped:false,prefix:0,suffix:0});
    }
    charactersEngine.apply(s);
  }
  // Store the options that differ from the original data, apply them, and recalculate
  // everyone online (SendServerOptions + CalculateStats).
  function saveWorldOptions(next){
    const before=contentEdits.world;
    contentEdits.world=Object.fromEntries(Object.entries(next).filter(([k,v])=>worldDefaults[k]!==v));
    try{contentStore.save();}catch(error){contentEdits.world=before;throw error;}
    Object.assign(worldOptions,next);applyWorldOptions();
    if(liveRuntime)commit(null,()=>new Map([...liveRuntime.clients.keys()].map(id=>{const s=sessions.get(id);clampLevel(s);if(s?.character)charactersEngine.apply(s);return [id,{ok:true,event:'state'}];})));
  }
  function setWorldOption(key,value){
    const r=validateWorldOptions({...worldOptions,[key]:value},{objects:inventoryEngine.objects});
    if(!r.ok)throw new HttpError(400,r.errors[0].message);
    saveWorldOptions(r.options);
  }
  // modProcess.bas Log On: a level above World.MaxLevel is lowered to it.
  const clampLevel=s=>{if(s?.inventory&&Number.isInteger(s.inventory.level)&&s.inventory.level>worldOptions.MaxLevel)s.inventory.level=worldOptions.MaxLevel;};
  if(worldData.ground)combatEngine.shared.ground.deserialize(worldData.ground);
  if(worldData.doors)combatEngine.shared.doors.deserialize(worldData.doors);
  if(worldData.world)combatEngine.shared.world.deserialize(worldData.world);
  if(worldData.guilds)combatEngine.shared.guilds.deserialize(worldData.guilds);
  const {Projectiles}=await import('./game/combat/projectiles.mjs');
  const projectiles=new Projectiles({combat:combatEngine});


  // ---- /inspector content helpers ------------------------------------------
  const contentKey=kind=>['magic','prefix','suffix'].includes(kind)?'Number':'id';
  function contentList(kind){
    return {objects:catalog.objects,monsters:monsterCatalog.monsters,npcs:npcCatalog.npcs,magic:extendedCatalog.tables.Magic,prefix:extendedCatalog.tables.Prefix,suffix:extendedCatalog.tables.Suffix,halls,quests}[kind];
  }
  // ---- Scripts (original EDITSCRIPT / opcode 59–60) -----------------------------
  // The live runtime's rows are what runs; staff edits overlay the original corpus.
  const scriptRuntime=combatEngine.scripts.runtime;
  const originalScripts=new Map([...scriptRuntime.rows].filter(([,row])=>!row.host));
  const scriptCheckOptions=()=>({natives:scriptRuntime.natives,constants:scriptRuntime.constants,available:new Set(scriptRuntime.registry.keys())});
  function applyScript(key,edit){
    scriptRuntime.asts.delete(key);
    if(edit&&!edit.deleted){scriptRuntime.rows.set(key,{name:edit.name,source:edit.source,sourceSha256:createHash('sha256').update(edit.source).digest('hex'),edited:true});presentHooks.add(key);return;}
    const original=edit?.deleted?null:originalScripts.get(key);
    if(original){scriptRuntime.rows.set(key,original);presentHooks.add(key);}else{scriptRuntime.rows.delete(key);presentHooks.delete(key);}
  }
  for(const [key,edit] of Object.entries(contentEdits.scripts))applyScript(key,edit);
  // Quest routes read the scripts (CompleteQuest, script warps); a script edit re-reads them.
  questRoutes.setScripts(()=>scriptRuntime.rows);
  // Names for route notes and the written guides (/quests).
  const guideNames={map:id=>maps.get(id)?.name||`map ${id}`,object:id=>inventoryEngine.objects.get(id)?.name??`object ${id}`,
    monster:id=>monsterCatalog.monsters.find(m=>m.id===id)?.name??`monster ${id}`,npc:id=>npcCatalog.npcs.find(n=>n.id===id)?.name??`NPC ${id}`,
    zone:(m,x,y)=>{const map=maps.get(m);return map?zoneAt(map,x,y)?.name??'':'';},
    monstersAt:(m,points)=>{const map=maps.get(m),found=new Set();
      for(const sp of map?.spawns??[])if(points.some(([x,y])=>x>=sp.x1&&x<=sp.x2&&y>=sp.y1&&y<=sp.y2))for(const {monster} of sp.monsters??[])if(monster)found.add(guideNames.monster(monster));
      return [...found].slice(0,6);}};
  const describeNotes=found=>found.notes.map(n=>({kind:n.kind,at:n.at??found.path[n.step],text:noteText(n,guideNames)}));
  // Each quest's way from the centre of Crendale: the written guide (/quests) and the spine the
  // in-game waypoint joins. Worked out in the background, one quest at a time, after the server
  // starts and after any map, script or quest edit (the search gives the event loop back).
  // The client build: a hash of the files the page loads, so an open page can tell the server
  // has been updated since it loaded.
  const BUILD=(()=>{const h=createHash('sha256');for(const f of readdirSync(path.join(ROOT,'public')).filter(f=>/\.(mjs|html|css)$/.test(f)).sort())h.update(f).update(readFileSync(path.join(ROOT,'public',f)));return h.digest('hex').slice(0,12);})();
  const GUIDE_START={mapId:1,x:125,y:89};
  // Per quest: a revision (bumped when an edit may change its way) and the guide for it.
  const guideRev=new Map(),guideCache=new Map();let guideAll=0;
  const guideKey=id=>`${guideAll}:${guideRev.get(id)??0}`;
  async function questGuide(id){
    const quest=quests.find(q=>q.id===id);if(!quest)return null;
    const key=guideKey(id),cached=guideCache.get(id);if(cached?.key===key)return cached.work;
    const entry={key,work:null,ready:null,maps:new Set()};
    // What it is made from, taken before the search: an edit during it leaves it stale on disk.
    const basis=guideBase(),versions=new Map(mapVersions),everyMap=allMapsHash();
    entry.work=(async()=>{
      const found=maps.has(GUIDE_START.mapId)?await questRoutes.detailAsync(GUIDE_START,id,{limit:2500000}):null;
      const steps=found?buildGuide(found,GUIDE_START,guideNames):[];
      const guide={quest:{id:quest.id,name:quest.name,description:quest.description,minLevel:quest.minLevel,pk:quest.pk},found:!!found,partial:!!found?.partial,needs:found?guideNeeds(found,guideNames):[],steps,
        maps:Object.fromEntries([...new Set(steps.map(s=>s.mapId))].map(m=>[m,versionOf(m)])),raw:found};
      // The maps its way uses: an edit to one of them makes the guide again.
      for(const [m] of found?.path??[])entry.maps.add(m);
      entry.saved={id,base:basis,used:Object.fromEntries([...entry.maps].map(m=>[m,versions.get(m)??null])),allMaps:found?null:everyMap,guide};
      if(guideCache.get(id)===entry){entry.ready=guide;saveGuidesSoon();}
      return guide;
    })();
    guideCache.set(id,entry);return entry.work;
  }
  // The guides are kept on disk (<save>-guides.json) so a restart uses them as they were. Each is
  // kept with what it was made from: the route and guide code, the quests, scripts, objects, NPCs
  // and monsters, and the versions of the maps its way crosses (every map, for a quest with no
  // way yet). At start a guide is used again only when all of that is unchanged; an edit while
  // the server runs makes it again as before, and the new one replaces it on disk.
  const guideFile=saveFile?saveFile.replace(/\.json$/,'-guides.json'):null;
  const GUIDE_CODE=createHash('sha256').update(JSON.stringify(GUIDE_START));
  for(const f of ['game/quests/quests.mjs','game/quests/guide.mjs'])GUIDE_CODE.update(readFileSync(path.join(ROOT,f)));
  const guideCode=GUIDE_CODE.digest('hex');
  let guideBasis=null;
  function guideBase(){
    if(guideBasis?.all===guideAll)return guideBasis.hash;
    const h=createHash('sha256').update(guideCode).update(JSON.stringify(quests));
    for(const [k,row] of [...scriptRuntime.rows].sort(([a],[b])=>a<b?-1:a>b?1:0))h.update(`\0${k}\0`).update(row.source??'');
    h.update(JSON.stringify([catalog.objects,npcCatalog.npcs,monsterCatalog.monsters]));
    guideBasis={all:guideAll,hash:h.digest('hex')};return guideBasis.hash;
  }
  function allMapsHash(){const h=createHash('sha256');for(const id of [...maps.keys()].sort((a,b)=>a-b))h.update(`${id}:${versionOf(id)};`);return h.digest('hex');}
  let guideSaveTimer=null;
  function saveGuidesSoon(){if(!guideFile||guideSaveTimer)return;guideSaveTimer=setTimeout(saveGuides,1000);guideSaveTimer.unref?.();}
  function saveGuides(){
    guideSaveTimer=null;if(!guideFile)return;
    const out=[];for(const q of quests){const e=guideCache.get(q.id);if(e?.ready&&e.saved)out.push(e.saved);}
    const dir=path.dirname(guideFile),tmp=path.join(dir,`.guides-${randomUUID()}.tmp`);let fd;
    try{mkdirSync(dir,{recursive:true,mode:0o700});fd=openSync(tmp,'wx',0o600);writeFileSync(fd,JSON.stringify({version:GUIDE_RULES,guides:out}));fsyncSync(fd);closeSync(fd);fd=undefined;renameSync(tmp,guideFile);}
    catch(error){if(fd!==undefined)closeSync(fd);try{unlinkSync(tmp);}catch{}console.error('Could not save the quest guides:',error.message);}
  }
  // The guides' routing rules: saved guides made under other rules are worked out again.
  // (2: key doors need an object of type Key; guild-only script tiles are no way through.)
  const GUIDE_RULES=3; // 3: town gates with only the full-health rule for guild members are open
  function loadGuides(){
    if(!guideFile)return 0;
    let data;try{data=JSON.parse(readFileSync(guideFile,'utf8'));}catch(error){if(error.code!=='ENOENT')console.error('Quest guides on disk not used:',error.message);return 0;}
    if(data?.version!==GUIDE_RULES||!Array.isArray(data.guides))return 0;
    const base=guideBase();let everyMap=null,kept=0;
    for(const saved of data.guides){
      if(!quests.some(q=>q.id===saved?.id)||saved.base!==base||!saved.guide)continue;
      if(!Object.entries(saved.used??{}).every(([m,v])=>versionOf(Number(m))===v))continue;
      if(saved.allMaps!==null&&saved.allMaps!==(everyMap??=allMapsHash()))continue;
      const guide=saved.guide;
      guideCache.set(saved.id,{key:guideKey(saved.id),work:Promise.resolve(guide),ready:guide,maps:new Set(Object.keys(saved.used).map(Number)),saved});kept++;
    }
    return kept;
  }
  // Performance tracing (game/live/perf.mjs): the work running now (a label), slow work, and any
  // freeze of the event loop over 100 ms with what was running; the dashboard shows them.
  const busy=label=>perf.busy(label);
  let warming=null;
  function warmGuides(){if(warming)return;warming=(async()=>{try{for(let again=true;again;){again=false;
    for(const q of [...quests]){const before=guideKey(q.id);busy(`quest guide ${q.id}`);await questGuide(q.id);if(guideKey(q.id)!==before)again=true;}}}catch(error){console.error(error);}finally{warming=null;}})();}
  // After edits the guides are worked out again once the editing pauses (20 s).
  let warmTimer=null;const warmSoon=()=>{if(!warmQuestGuides)return;clearTimeout(warmTimer);warmTimer=setTimeout(warmGuides,20000);warmTimer.unref?.();};
  // A map edit redoes the guides whose way uses that map (and any without a way yet); a script
  // or quest edit, all of them (scripts decide where quests end and where tiles lead).
  let reachRev=0;
  const guideChanged=mapId=>{
    reachRev++;
    if(mapId===undefined)guideAll++;
    else for(const q of quests){const e=guideCache.get(q.id);if(!e?.ready?.raw||e.maps.has(mapId))guideRev.set(q.id,(guideRev.get(q.id)??0)+1);}
    warmSoon();
  };
  const guidesKept=loadGuides();if(guidesKept)console.log(`Quest guides: ${guidesKept} of ${quests.length} kept from the last run.`);
  // Which maps can be reached from the centre of Crendale, and the ways into each (the
  // inspector's "Reachable from"): worked out once and again after an edit, in slices.
  let reachWork=null;
  function worldReach(){
    if(reachWork?.rev===reachRev)return reachWork.work;
    const rev=reachRev,entry={rev,work:null};
    entry.work=(async()=>{busy('map reach (inspector)');const run=questRoutes.reach(GUIDE_START);let r=run.next();while(!r.done){await new Promise(f=>setImmediate(f));r=run.next();}return r.value;})();
    entry.work.catch(()=>{if(reachWork===entry)reachWork=null;});
    reachWork=entry;return entry.work;
  }
  function reachOf(id,{level,first,links}){
    const name=m=>guideNames.map(m);
    // The way from Crendale: the first way into each map, back to the start.
    const chain=[];for(let m=id,seen=new Set();m!==GUIDE_START.mapId&&first.has(m)&&!seen.has(m)&&chain.length<60;){seen.add(m);const f=first.get(m);chain.unshift({kind:f.kind,from:f.from,fromName:name(f.from[0]),to:f.to,toName:name(m)});m=f.from[0];}
    const groups=new Map();
    for(const l of links.get(id)??[]){const k=`${l.from[0]}:${l.kind}:${l.level}:${l.dir??''}`;
      const g=groups.get(k)??groups.set(k,{kind:l.kind,map:l.from[0],mapName:name(l.from[0]),level:l.level,dir:l.dir??null,count:0,at:[],to:[l.to[1],l.to[2]],
        monster:l.monster?guideNames.monster(l.monster):null,requires:l.requires&&(l.requires.level||l.requires.objects?.length)?{level:l.requires.level,objects:l.requires.objects.map(o=>guideNames.object(o))}:null}).get(k);
      g.count++;if(g.at.length<8)g.at.push([l.from[1],l.from[2]]);}
    const rank=v=>v===1?0:v===2?1:2;
    const ways=[...groups.values()].sort((a,b)=>rank(a.level)-rank(b.level)||a.map-b.map);
    return {id,name:name(id),start:{mapId:GUIDE_START.mapId,x:GUIDE_START.x,y:GUIDE_START.y,name:name(GUIDE_START.mapId)},status:id===GUIDE_START.mapId?1:level.get(id)??0,totals:{maps:maps.size,onFoot:[...level.values()].filter(v=>v===1).length,locked:[...level.values()].filter(v=>v===2).length},chain,ways:ways.slice(0,300),more:Math.max(0,ways.length-300)};
  }
  // The player's way: the rest of the quest's way when they stand on it; otherwise a short search
  // to the nearest point of it, then the rest; a full (capped) search only when there is no
  // way worked out yet or it can't be joined.
  // A route asked for again within a second from the same spot is the same answer (many players
  // with waypoints walking about would otherwise each start a search every request).
  // The search runs in slices (the event loop is free between them: a player with no way to their
  // quest froze the game ~0.3 s every few seconds); one at a time per player, the same spot reusing
  // the answer (no way found: for 15 s).
  const recentRoutes=new WeakMap();
  async function playerRoute(session,questId){
    const s0=session.state,keyNow=`${questId}:${s0.mapId}:${s0.x}:${s0.y}:${reachRev}:${guideKey(questId)}`,last=recentRoutes.get(session);
    if(last&&last.key===keyNow&&(last.pending||Date.now()-last.at<(last.route?1000:15000)))return last.pending??last.route;
    const entry={key:keyNow,at:Date.now(),route:null,pending:null};recentRoutes.set(session,entry);
    entry.pending=playerRouteFresh(session,questId).then(route=>{entry.route=route;entry.at=Date.now();return route;}).finally(()=>{entry.pending=null;});
    return entry.pending;
  }
  async function playerRouteFresh(session,questId){
    busy(`quest route ${questId} for ${session.name}`);
    const s=session.state,from={mapId:s.mapId,x:s.x,y:s.y},keys=[...new Set((session.inventory?.items??[]).map(i=>i.objectId))];
    const e=guideCache.get(questId),raw=e?.key===guideKey(questId)?e.ready?.raw:null;
    if(raw){
      const full=[[GUIDE_START.mapId,GUIDE_START.x,GUIDE_START.y],...raw.path],last=new Map();
      full.forEach(([m,x,y],i)=>last.set(`${m}:${x}:${y}`,i));
      const rest=j=>({path:full.slice(j+1),notes:raw.notes.filter(n=>n.step+1>j)});
      const here=last.get(`${from.mapId}:${from.x}:${from.y}`);if(here!==undefined)return {...rest(here),end:raw.end};
      const ends=[...last].map(([k,i])=>{const [mapId,x,y]=k.split(':').map(Number);return {mapId,x,y,i};});
      const join=await questRoutes.detailAsync(from,questId,{keys,ends,limit:150000,rounds:4,replan:false});
      if(join){const j=join.end.i,r=rest(j);return {path:[...join.path,...r.path],notes:[...join.notes,...r.notes],end:raw.end};}
    }
    return questRoutes.detailAsync(from,questId,{keys,limit:150000,rounds:4,replan:false});
  }
  // The world clock drives the daylight (a web-port change: the LIGHTTIMER script stepped the
  // light 5 a minute and the clock was read back from it). The light is a darkness level (0 is
  // full light): 20 at noon, 140 at midnight, as the script's range, changing smoothly. One day
  // lasts 48 minutes, as the script's cycle did. Flags 71 (light) and 70 (0 while it darkens,
  // 1 while it brightens) are kept as LIGHTTIMER kept them for the scripts that read them.
  // LIGHTTIMER still runs each minute; whatever it sets is replaced by the clock in the same
  // change. A GM's /light N moves the clock to that light.
  const DAY_MS=48*60000;let clockEpoch=0,scriptLight=false;
  const hourAt=(now=Date.now())=>(((now-clockEpoch)%DAY_MS)+DAY_MS)%DAY_MS/DAY_MS*24;
  const lightAt=hour=>Math.round(80+60*Math.cos(2*Math.PI*hour/24));
  // The hour a light level is reached: in the morning (brightening) or the afternoon.
  const hourFor=(light,brightening)=>{const t=Math.acos((Math.max(20,Math.min(140,light))-80)/60)/(2*Math.PI)*24;return brightening?t:24-t;};
  const setClock=hour=>{clockEpoch=Date.now()-hour/24*DAY_MS;};
  function applyClock(){
    const hour=hourAt(),light=lightAt(hour),f=combatEngine.scriptFlags??(combatEngine.scriptFlags={});
    combatEngine.outdoorLight=light;f[71]=light;f[70]=hour<12?1:0;
  }
  // The world's weather (a web-port addition): one for the whole world each quarter of a world day
  // (12 real minutes), drawn from the clock, so everyone sees the same and it changes with time.
  // Zones show it in their own way (snow in icy places, sand in deserts: public/fx.mjs).
  const WEATHERS=[['clear',55],['rain',20],['storm',8],['fog',17]];
  function weatherAt(now=Date.now()){
    const block=Math.floor((now-clockEpoch)/(DAY_MS/4));let h=Math.imul(block^0x9e3779b9,2654435761)>>>0;h^=h>>>15;h=Math.imul(h,2246822507)>>>0;h^=h>>>13;
    let roll=h%100;for(const [kind,chance] of WEATHERS){if(roll<chance)return kind;roll-=chance;}return 'clear';
  }
  function worldClock(){
    const hour=hourAt();return {hour:Math.floor(hour*6)/6,day:hour>=6&&hour<18,weather:weatherAt()};
  }
  // Quest rewards (game/quests/rewards.mjs), worked out again after a script or object edit.
  let rewardCache=null;
  // Where each object comes from (the item tooltips' "Where to find"): lying on a map (Object
  // tiles), dropped by monsters, sold or traded by NPCs, handed out by a map's scripts, caught
  // fishing or mined. Built on first use; edits to content or scripts clear it.
  let itemSourceCache=null,monsterHomes=null,monsterRates=null;
  // Bounties (game/players/bounties.mjs): from the monsters with a natural spawn somewhere.
  const wildMonsters=()=>{const w=new Set();for(const [,m] of maps)for(const a of m.spawns??[])for(const sl of a.monsters??[])if(sl.monster>0)w.add(sl.monster);return w;};
  const bounties=new Bounties({monsters:monsterCatalog.monsters,wild:wildMonsters()});
  // When each kind of monster was last defeated by anyone (the monster book; in memory).
  const lastKilled=new Map();
  // A monster's usual return after a kill, in seconds: its quickest natural spawn slot tries every
  // half second with a 1-in-rate chance while someone is in its area (MapTimer), so about
  // rate/2 seconds. null: only scripts and events bring it.
  function itemSources(id){
    if(!itemSourceCache){
      const idx=new Map(),add=(o,kind,text)=>{if(!o)return;const l=idx.get(o)??idx.set(o,[]).get(o);if(!l.some(x=>x.text===text))l.push({kind,text});};
      for(const [mid,m] of maps){const counts=new Map();
        for(const t of m.tiles??[])if(t&&(t.att===7||t.att2===7)){const o=t.attData[0]+t.attData[1]*256;counts.set(o,(counts.get(o)??0)+1);}
        for(const [o,n] of counts)add(o,'floor',`lies in ${m.name||`map ${mid}`}${n>1?` (${n})`:''}`);}
      for(const mon of monsterCatalog.monsters)for(const l of mon.loot??[])if(l.objectId>0)add(l.objectId,'drop',`dropped by ${/^[aeiou]/i.test(mon.name)?'an':'a'} ${mon.name}`);
      const npcMaps=new Map();for(const [mid,m] of maps)for(const n of m.npcs??[])if(!npcMaps.has(n.npc))npcMaps.set(n.npc,m.name);
      for(const d of npcCatalog.npcs)for(const o of d.offers??[])if(o.giveObjectId>0){const pay=inventoryEngine.objects.get(o.takeObjectId);
        const gives=inventoryEngine.objects.get(o.giveObjectId);
        add(o.giveObjectId,'npc',`${o.giveObjectId===bankEngine.money?'paid by':o.takeObjectId===bankEngine.money?'sold by':'traded by'} ${d.name}${npcMaps.get(d.id)?` (${npcMaps.get(d.id)})`:''}${o.giveObjectId===bankEngine.money?' for items':''}`);}
      for(const [name,row] of scriptRuntime.rows){const src=row.source??'';const objs=objectsIn(src);if(!objs.length)continue;
        const m=/^(?:MAP|MAPCLICK)(\d+)_/i.exec(name),where=m?maps.get(Number(m[1]))?.name:null;
        const text=/FISH/i.test(name)?'caught fishing (rarely)':/MINE|ORE/i.test(name)?'found mining':where?`given in ${where}`:null;
        if(text)for(const [o] of objs)add(o,'script',text);}
      itemSourceCache=idx;
    }
    return itemSourceCache.get(id)??[];
  }
  // The guide's worked-out way for a quest (once ready), or null.
  function guideRaw(id){const e=guideCache.get(id);return e?.key===guideKey(id)?e.ready?.raw??null:null;}
  function rewardsFor(){
    const key=`${scriptRuntime.rows.size}:${questsVersion}:${quests.filter(q=>guideRaw(q.id)).length}`;
    if(rewardCache?.key!==key){
      // A script that sends the player into a quest's end map (a treasure room's door, a class's
      // reward room) is one of its endings too: what it gives counts.
      const endMaps=new Map();for(const q of quests)for(const g of questRoutes.goals.get(q.id)??[])endMaps.set(g.mapId,q.id);
      const sources=[...scriptRuntime.rows].map(([n,r])=>{const src=r.source??'';if(/CompleteQuest/i.test(src))return [n,src];
        const own=Number(/^MAP(?:CLICK)?(\d+)_/i.exec(n)?.[1]??0); // (a warp within the end map itself is no way in)
        const into=[...src.matchAll(/PlayerWarp\s*\(\s*\w+\s*,\s*(\d+)\s*,/gi)].map(m=>Number(m[1])).filter(m=>m!==own).map(m=>endMaps.get(m)).find(Boolean);
        return [n,into&&/GivePlayer\w*Exp|GiveObj|SpawnObject/i.test(src)?`CompleteQuest(Player, ${into})\n${src}`:src];});
      const value=questRewards(sources,id=>inventoryEngine.objects.get(id));
      // Objects lying about (Object tiles) and handed out by other scripts:
      //  - in the treasure room: Object tiles within 4 tiles of the tile that ends the quest,
      //    or inside the zone that ends it;
      //  - along the way: Object tiles within 3 tiles of the guide's way (once worked out), the
      //    rest of a small end map, and objects other script tiles on the end maps hand out.
      const objectAt=t=>t&&(t.att===7||t.att2===7)?inventoryEngine.objects.get(t.attData[0]+t.attData[1]*256):null;
      const found=[];
      // Hub maps (on three or more quests' ways: the towns, the Armory): what lies there is no
      // one quest's.
      const hubs=new Map();for(const q of quests)for(const m of new Set((guideRaw(q.id)?.path??[]).map(p=>p[0])))hubs.set(m,(hubs.get(m)??0)+1);
      for(const q of quests){
        const goals=questRoutes.goals.get(q.id)??[];if(!goals.length)continue;
        const treasure=new Map(),along=new Map(),seen=new Set(),spots=new Map(),add=(into,o,key)=>{if(!o||seen.has(key))return;seen.add(key);if(into===along)(spots.get(o.id)??spots.set(o.id,new Set()).get(o.id)).add(key);if(![...into.values()].includes(o.name))into.set(o.id,o.name);};
        for(const g of goals){const map=maps.get(g.mapId);if(!map)continue;
          if(g.kind==='zone'){add(treasure,objectAt(tileAt(map,g.x,g.y)),`${g.mapId}:${g.x}:${g.y}`);continue;}
          for(let y=g.y-4;y<=g.y+4;y++)for(let x=g.x-4;x<=g.x+4;x++)if(inBounds(map,x,y))add(treasure,objectAt(tileAt(map,x,y)),`${g.mapId}:${x}:${y}`);}
        const path=guideRaw(q.id)?.path??[];
        for(const [m,px,py] of path){const map=maps.get(m);if(!map||(hubs.get(m)??0)>=3)continue;
          for(let y=py-3;y<=py+3;y++)for(let x=px-3;x<=px+3;x++)if(inBounds(map,x,y))add(along,objectAt(tileAt(map,x,y)),`${m}:${x}:${y}`);}
        // (On the quest's own end map: its own, whatever other ways pass.)
        const own=new Set();
        for(const id of new Set(goals.map(g=>g.mapId))){const map=maps.get(id);if(!map||map.width*map.height>64*64)continue;
          for(const t of map.tiles??[]){const o=t&&objectAt(t);if(o){own.add(o.name);add(along,o,`${id}:${t.x}:${t.y}`);}}}
        const ends=new Set(goals.map(g=>g.mapId));
        for(const [name,row] of scriptRuntime.rows){const m=/^MAP(\d+)_\d+_\d+$/i.exec(name);const src=row.source??'';
          if(!m||!ends.has(Number(m[1]))||/CompleteQuest/i.test(src))continue;
          for(const [id] of objectsIn(src)){const o=inventoryEngine.objects.get(id);if(o&&o.type!==6&&![...along.values()].includes(o.name))along.set(id,o.name);}}
        found.push([q,treasure,along,own,spots]);
      }
      // Objects along many quests' ways are the towns' and starting areas' (flowers, the
      // starting kit), not this quest's: left out when on four or more ways.
      for(const [q,treasure,along,own,spots] of found){
        const r=value.get(q.id)??{objects:[],text:[]},given=new Set(r.objects.map(o=>o.name));
        for(const [id,n] of treasure)if(given.has(n))treasure.delete(id);
        for(const [id,n] of along)if(given.has(n)||[...treasure.values()].includes(n))along.delete(id);
        if(!treasure.size&&!along.size)continue;
        const objects=[...r.objects];
        for(const [id,name] of [...treasure,...along])if(!objects.some(o=>o.id===id))objects.push({id,name,min:1,max:1});
        // All of them are the quest's rewards, one list: what the scripts give, then what lies in
        // the treasure room and along the way (names not repeated).
        const named=new Set((r.text??[]));
        value.set(q.id,{...r,objects,text:[...(r.text??[]),...[...treasure.values(),...along.values()].filter(n=>!named.has(n)&&named.add(n))]});
      }
      rewardCache={key,value};
    }
    return rewardCache.value;
  }
  function scriptSource(name){return scriptRuntime.rows.get(name.toUpperCase())?.source??null;}
  function inspectorContent(staff){
    return {access:staff.access,objects:catalog.objects,monsters:monsterCatalog.monsters,npcs:npcCatalog.npcs,magic:extendedCatalog.tables.Magic,
      prefix:extendedCatalog.tables.Prefix,suffix:extendedCatalog.tables.Suffix,halls,quests:quests.map(q=>({...q,located:questRoutes.targets.get(q.id)??[]})),maps:index,classes:characterConfig.classes.map(c=>({id:c.id,name:c.name})),
      edited:{...Object.fromEntries(KINDS.map(k=>[k,Object.keys(contentEdits[k]).map(Number)])),scripts:Object.keys(contentEdits.scripts)},
      deletedMaps:Object.entries(contentEdits.maps).filter(([,e])=>e?.deleted===true).map(([id,e])=>({id:Number(id),name:e.name??''})),scripts:[...presentHooks].sort(),scriptEditAccess:2,tileCount:tileCount()};
  }
  function tileCount(){return 31904/32*7;}
  const originals=new Map();
  function originalRecord(kind,id){
    if(kind==='maps'){const file=path.join(ROOT,`data/game/maps/map_${String(id).padStart(4,'0')}.json`);try{return JSON.parse(readFileSync(file,'utf8'));}catch{return null;}}
    if(!originals.has(kind)){
      const load=f=>JSON.parse(readFileSync(path.join(ROOT,f),'utf8'));
      originals.set(kind,{objects:()=>load('data/game/catalog.json').objects,monsters:()=>load('data/game/monsters.json').monsters,npcs:()=>load('data/game/npcs.json').npcs,
        magic:()=>load('data/game/extended-catalog.json').tables.Magic,prefix:()=>load('data/game/extended-catalog.json').tables.Prefix,suffix:()=>load('data/game/extended-catalog.json').tables.Suffix,halls:()=>load('data/game/halls.json')}[kind]());
    }
    if(kind==='quests')return structuredClone(JSON.parse(readFileSync(path.join(ROOT,'data/game/quests.json'),'utf8')).find(r=>r.id===id)??null);
    return structuredClone(originals.get(kind)?.find(r=>r[contentKey(kind)]===id)??null);
  }
  // A map edit from the inspector: the map's name, size, zones, NPC placements, spawn
  // areas and edges, and only the 12x12 chunks that changed (`chunks`) or were removed
  // (`removed`: [[x, y], ...]). It is merged over the current map and validated whole.
  function mergeMapEdit(edit,id){
    if(!edit||typeof edit!=='object'||Array.isArray(edit))throw new Error('Map data required.');
    if(!maps.valid(id))throw new Error(maps.retiredTo(id)?`Map ${id} was merged into map ${maps.retiredTo(id).map}.`:'No such map.');
    const base=maps.stored(id)?packMap(maps.get(id)):blankWorldMap(id);
    const chunks=new Map(base.chunks.map(c=>[`${c.x},${c.y}`,c]));
    if(edit.removed!==undefined&&(!Array.isArray(edit.removed)||edit.removed.length>10000||edit.removed.some(r=>!Array.isArray(r)||r.length!==2)))throw new Error('Removed chunks: a list of [x, y] pairs.');
    for(const [x,y] of edit.removed??[])chunks.delete(`${x},${y}`);
    if(!Array.isArray(edit.chunks))throw new Error('Chunks: a list of changed chunks required.');
    for(const c of edit.chunks)chunks.set(`${c?.x},${c?.y}`,c);
    const width=edit.width??base.width,height=edit.height??base.height;
    const merged={id:edit.id,name:edit.name,version:base.version??0,width,height,
      chunks:[...chunks.values()].filter(c=>!(Number.isInteger(c?.x)&&Number.isInteger(c?.y))||(c.x*12<width&&c.y*12<height)),
      zones:edit.zones,npcs:edit.npcs,spawns:edit.spawns,edges:edit.edges};
    // Zone and area ids are unique across the world (hooks, saves and monster state use them).
    const taken={zones:new Set(),areas:new Set()};
    for(const [n,m] of maps)if(n!==id){for(const z of m.zones??[])taken.zones.add(z.id);for(const a of m.spawns??[])taken.areas.add(a.id);}
    return validateWorldMap(merged,id,{tileCount:tileCount(),npcIds:new Set(npcCatalog.npcs.map(n=>n.id)),monsterIds:new Set(monsterCatalog.monsters.map(m=>m.id)),knownMonsters:new Set(base.spawns.flatMap(a=>a.monsters.map(s=>s.monster))),taken,retired:n=>maps.retired.has(n)});
  }
  function validateRecord(kind,id,record){
    if(kind==='maps')return mergeMapEdit(record,id);
    if(kind==='quests')return validateQuest(record,id);
    const list=contentList(kind),key=contentKey(kind);
    const template=list.find(r=>r[key]===id)??list[0];
    sameShape(record,template,kind.replace(/s$/,''));
    if(record[key]!==id)throw new Error('Record id mismatch.');
    if(kind==='halls'&&!(record.name.length<=15))throw new Error('Hall names are up to 15 characters.');
    return structuredClone(record);
  }
  // Validate, store and apply one content record (the inspector's Save; maintenance tools reach
  // it through internals.saveContent). A record that fails validation throws with .invalid set.
  function saveContent(kind,id,data){
    rewardCache=null;itemSourceCache=null;monsterHomes=null;monsterRates=null;bounties.setMonsters(monsterCatalog.monsters,wildMonsters()); // scripts or objects may change what quests give, where items come from
    let record;
    try{record=validateRecord(kind,id,data);}catch(error){error.invalid=true;throw error;}
    const before=structuredClone(contentEdits[kind][id]);
    contentEdits[kind][id]=record;
    try{contentStore.save();}catch(error){if(before===undefined)delete contentEdits[kind][id];else contentEdits[kind][id]=before;throw error;}
    return {record,applied:applyContent(kind,id,record)};
  }
  // Apply a saved record to the running world where engines can take it safely.
  function applyContent(kind,id,record){
    const key=contentKey(kind),list=contentList(kind);
    if(kind==='maps'){
      // A new map object: the world-map caches (tile index, zones, areas) are per object.
      maps.set(id,expandMap(record));
      const entry={id,name:record.name,width:record.width,height:record.height,sources:record.chunks.map(c=>c.source??0),sha256:record.sha256??null};
      const at=index.findIndex(e=>e.id===id);if(at>=0)index[at]=entry;else{index.push(entry);index.sort((a,b)=>a.id-b.id);}
      mapTexts.delete(mapVersions.get(id));mapVersions.set(id,mapHash(maps.get(id)));mapEdits++;
      perf.timed(`quest index of map ${id}`,()=>questRoutes.index(id));guideChanged(id);
      if(liveRuntime){liveRuntime.revision++;liveRuntime.publish();}
      return 'live';
    }
    if(kind==='quests'){
      const at=quests.findIndex(q=>q.id===id);
      if(record===null){if(at>=0)quests.splice(at,1);}
      else if(at>=0)quests[at]=structuredClone(record);else{quests.push(structuredClone(record));quests.sort((a,b)=>a.id-b.id);}
      questsVersion++;guideChanged();if(liveRuntime){liveRuntime.revision++;liveRuntime.publish();}
      return 'live';
    }
    // A deleted NPC (record null): out of the list and every engine's copy.
    if(kind==='npcs')mapEdits++; // the minimap's NPC marks are worked out again
    if(kind==='npcs'&&record===null){
      const at=list.findIndex(r=>r[key]===id);if(at>=0)list.splice(at,1);
      for(const e of new Set([inventoryEngine,bankEngine,shops,keys,repairs,charactersEngine]))if(e?.npcs instanceof Map)e.npcs.delete(id);
      guideChanged();return 'live';
    }
    const at=list.findIndex(r=>r[key]===id);if(at>=0)list[at]=structuredClone(record);else list.push(structuredClone(record));
    const engines=new Set([inventoryEngine,bankEngine,shops,keys,repairs,charactersEngine,groundItems,combatEngine.characters,combatEngine.ground,combatEngine.sharedGround.ground]);
    // Objects, NPCs and monsters are keys, traders, drops and names in the guides.
    if(kind==='objects'||kind==='npcs'||kind==='monsters')guideChanged();
    if(kind==='objects'){for(const e of engines)if(e.objects instanceof Map)e.objects.set(id,structuredClone(record));return 'live';}
    if(kind==='npcs'){for(const e of engines)if(e.npcs instanceof Map)e.npcs.set(id,structuredClone(record));return 'live';}
    if(kind==='monsters'){combatEngine.simulation?.definitions?.set(id,structuredClone(record));combatEngine.monsters?.set?.(id,structuredClone(record));return 'live';}
    if(kind==='magic'){const i=spells.definitions.findIndex(d=>d.Number===id);if(i>=0)spells.definitions[i]=structuredClone(record);else spells.definitions.push(structuredClone(record));return 'live';}
    if(kind==='halls'){if(guildService&&record.name)guildService.halls.set(id,structuredClone(record));return 'live';}
    return 'restart';
  }
  // ---- Unchanged original script hooks in the live world ----------------------
  // Each hook runs through SourceCombat.runHook with the parameters the original
  // server passed (Server/modProcess.bas, modMovement.bas, modServer.bas). A hook
  // that needs an unported native fails closed and is reported, never faked.
  const NO_HOOK=Object.freeze({present:false,value:0,notices:[],deliveries:[],floatTexts:[],visualEffects:[],projectiles:[]});
  function runLiveHook(session,name,params=[]){
    if(!presentHooks.has(String(name).toUpperCase()))return NO_HOOK;
    const r=combatEngine.runHook(session,name,params);
    if(r.error)console.error(`Script ${name} stopped with an error: ${r.error}`);
    for(const request of r.projectiles??[]){
      const caster=liveRuntime.players()[request.player];if(!caster)continue;
      projectiles.launch(caster,maps.get(caster.state.mapId),{type:request.type,damage:request.damage,direction:request.direction,magic:request.magic});
    }
    return {...NO_HOOK,...r};
  }
  // Fold a hook's output into an action result for the event stream.
  // Shared world (ground, doors, guilds, World.Flag, script INI…) on disk:
  // every 30 seconds and once more on shutdown.
  function saveWorldNow(){
    if(!saveFile||!liveRuntime)return;
    const worldData={
      ground:combatEngine.shared.ground.serializeAll(),
      doors:combatEngine.shared.doors.serializeAll(),
      world:combatEngine.shared.world.serialize(),
      guilds:combatEngine.shared.guilds.serialize(),
      day:worldDay,clockHour:hourAt(),motd:worldOptions.MOTD,scriptFlags:combatEngine.scriptFlags??{},scriptIni:combatEngine.scriptIni??{},
      // Monster actors respawn from original map definitions after restart.
      monsters:{},worldMerge:1
    };
    try{worldStore.save(worldData);}catch(error){console.error('World save failed:',error);}
  }
  // The guild vault (a web-port addition): 30 slots of items shared by a guild, used at any bank.
  // Every member may deposit; veterans, lords and founders may take out. Kept on the guild record.
  function guildVaultView(session,bank){
    const found=guildService.lookup(session);if(!found)return bank;
    return {...bank,guild:{name:found.guild.name,canWithdraw:found.rank>=1,items:structuredClone(found.guild.vault??[])}};
  }
  function guildVaultAction(session,place,{action,slot,amount}){
    const found=guildService.lookup(session);if(!found)return {ok:false,event:'blocked',message:'You are not in a guild.'};
    const take=action==='guildWithdraw';
    if(take&&found.rank<1)return {ok:false,event:'blocked',message:'Only veterans, lords and founders may take from the guild vault.'};
    const proxy={state:session.state,inventory:session.inventory,bank:{balance:0,capacity:30,items:structuredClone(found.guild.vault??[])}};
    const r=bankEngine.action(proxy,place,{action:take?'withdrawItem':'depositItem',slot,...(amount!==undefined?{amount}:{})},{actor:session});
    if(!r.ok)return {ok:false,event:'blocked',message:r.message.replace('Destination is full.',take?'Your bag is full.':'The guild vault is full (30 kinds of item).'),...(r.notices?{notices:r.notices}:{})};
    found.guild.vault=proxy.bank.items;
    return {ok:true,event:'bank',message:take?'Taken from the guild vault.':'Deposited into the guild vault.',...(r.notices?{notices:r.notices}:{})};
  }
  // World events (game/world/events.mjs): the schedule runs with the minute timer, in its change.
  const eventSchedule={carnageAt:null,warned:null};let eventHour=null,boardCache=null;
  function worldEvents(){
    const now=Date.now();if(boardCache&&now-boardCache.at<1000)return boardCache.board;
    const board=eventBoard(combatEngine.scriptFlags??{},{hour:hourAt(),guildName:id=>combatEngine.shared.guilds.get(id)?.name??'',game:eventSchedule.game??carnageGame(Math.floor(now/(48*60000))),carnageIn:eventSchedule.carnageAt?eventSchedule.carnageAt-now:null});
    boardCache={at:now,board};return board;
  }
  function runMinuteTimer(){
    const hostId=[...(liveRuntime?.clients.keys()??[])].find(id=>sessions.get(id)?.character&&sessions.get(id)?.name);
    if(!hostId)return false;
    try{commit(null,()=>{
      const host=sessions.get(hostId);let result;
      scriptLight=true;try{result=withHook({},runLiveHook(host,'MINUTETIMER',[]));}finally{scriptLight=false;applyClock();}
      const notices=[],hour=hourAt();
      runSchedule(eventSchedule,{flags:combatEngine.scriptFlags,hour,before:eventHour,now:Date.now(),
        run:name=>{result=withHook(result,runLiveHook(host,name,[]));},
        waiting:()=>[...liveRuntime.clients.keys()].filter(id=>sessions.get(id)?.state?.mapId===WAITING_ROOM).length,
        announce:text=>notices.push({text,color:11})});
      eventHour=hour;boardCache=null;
      const out=new Map([[hostId,result]]);
      if(notices.length)for(const id of liveRuntime.clients.keys()){const r=out.get(id)??{ok:true};out.set(id,{...r,notices:[...(r.notices??[]),...notices]});}
      return out;
    });}catch(error){scriptLight=false;liveRuntime.fault(error);return false;}
    return true;
  }
  // modServer.bas JoinGame: everyone else sees "<name> has joined the game!"
  // ("All hail <name>, a new adventurer in this land!" for a character created
  // this session, status 2), then JOINGAME runs. Once per connection, when the
  // stream opens with a finished character or when the creator finishes.
  // DirectXClient modOdyssey.bas GetDurStringFromValue.
  function durabilityText(value,maxDur){
    if(!(maxDur>0))return '';
    const percent=Math.min(100,Math.floor(value/(maxDur*10)*100));
    return `${percent>=85?'Excellent':percent>=60?'Fair':percent>=45?'Average':percent>=20?'Seen Better Days':'About to Break'} (${percent}%)`;
  }
  const otherSlots=slot=>Object.keys(liveRuntime.players()).map(Number).filter(n=>n!==slot);
  const loginFailures=new Map(); // throttle key -> {count, first, until}
  const registrations=new Map(); // address -> times of the accounts it made in the last hour
  const requestBudget=new Map(); // session -> {tokens, at}: game requests per player
  const createdCharacters=new WeakSet(); // characters created since this server started (original status 2 at creation)
  // Parties (game/parties/parties.mjs): who is grouped with whom lives only while they play.
  const parties=new Parties({players:()=>liveRuntime?.players()??{},slot:s=>liveRuntime?.slot(s)??null,mapName:id=>maps.get(id)?.name??''});
  // Shared kill experience: granted at the kill, the "+N experience, shared" lines a moment later.
  let partyLines=new Map();
  const flushPartyLines=()=>{const lines=partyLines;partyLines=new Map();
    commit(null,()=>new Map([...lines].filter(([sid])=>sessions.has(sid)).map(([sid,notices])=>[sid,{ok:true,event:'party',notices}])));};
  MonsterSimulation.splitKill=(killer,def)=>parties.splitKill(killer,def,{maxLevel:characterConfig.world.MaxLevel});
  MonsterSimulation.onKill=(killer,def,{lootKey=null,shares=null}={})=>{
    // The monster book: kills by monster (game data id; at most 100,000 each).
    if(def?.id>0){const b=killer.bestiary??={};b[def.id]=Math.min(100000,(b[def.id]??0)+1);lastKilled.set(def.id,Date.now());}
    const holder=parties.reserveLoot(killer,lootKey);
    if(holder&&holder!==killer){const sid=[...sessions].find(([,v])=>v===holder)?.[0];if(sid){if(!partyLines.size)setImmediate(flushPartyLines);(partyLines.get(sid)??partyLines.set(sid,[]).get(sid)).push({text:`Your turn: ${killer.name}'s kill dropped loot for you (30 seconds).`,color:14});}}
    // The other members' shares of the kill (the simulation gave the killer theirs); a kill made
    // elsewhere (scripts, tests) is split here.
    shares??=parties.splitKill(killer,def,{maxLevel:characterConfig.world.MaxLevel}).others;
    // Guild goals (game/guilds/goals.mjs): the killer's guild counts the kill; reaching the week's
    // target pays the guild bank and tells its members who are online.
    {const g=guildService.lookup(killer)?.guild;if(g&&def?.id>0){const paid=guildKill(g);
      if(paid)for(const [sid,s] of sessions)if(liveRuntime?.clients.has(sid)&&guildService.lookup(s)?.guild===g){if(!partyLines.size)setImmediate(flushPartyLines);
        (partyLines.get(sid)??partyLines.set(sid,[]).get(sid)).push({text:`Your guild reached its weekly goal of ${g.weekly.target.toLocaleString()} monsters! ${paid.toLocaleString()} gold was paid into the guild bank.`,color:14});}}}
    // Bounties: the kill counts for the killer and for each member who shared it.
    if(def?.id>0)for(const s of [killer,...shares.map(x=>x.session)]){const done=bounties.count(s,def.id);if(!done.length)continue;
      const sid=[...sessions].find(([,v])=>v===s)?.[0];if(!sid)continue;if(!partyLines.size)setImmediate(flushPartyLines);
      (partyLines.get(sid)??partyLines.set(sid,[]).get(sid)).push(...done);}
    for(const {session,amount} of parties.grantShares(shares,{maxLevel:characterConfig.world.MaxLevel,levelUp:s=>charactersEngine.apply(s)})){
      const sid=[...sessions].find(([,v])=>v===session)?.[0];if(!sid)continue;
      if(!partyLines.size)setImmediate(flushPartyLines);
      (partyLines.get(sid)??partyLines.set(sid,[]).get(sid)).push({text:`+${amount} experience, shared (${killer.name}'s kill)`,color:13});
    }
  };
  function enterGame(id){
    const client=liveRuntime?.clients.get(id),s=sessions.get(id);
    if(!client||client.joined||!s?.character||!s.name)return;
    client.joined=true;const fresh=createdCharacters.has(s);createdCharacters.delete(s);
    commit(id,()=>{
      const text=fresh?`All hail ${s.name}, a new adventurer in this land!`:`${s.name} has joined the game!`;
      const result={ok:true,event:'join',deliveries:s.status===25?[]:otherSlots(client.slot).map(player=>({player,text,color:3}))};
      if(fresh)s.status=2;parties.join(s);
      return joinGame?withHook(result,runLiveHook(s,'JOINGAME',[])):result;
    });
  }
  // CloseSocket: PARTGAME, status 2 ends, everyone else sees "<name> has left the game!".
  // The newest backup folders next to the save (for the dashboard).
  function backupList(){if(!saveFile)return [];try{const d=path.join(path.dirname(saveFile),'backups');return readdirSync(d).sort().reverse().slice(0,6);}catch{return [];}}
  // The staff dashboard's recent events (newest first, kept in memory): script errors, deaths,
  // and valuable items picked up or dropped.
  const staffLog={errors:[],deaths:[],items:[]};
  const logStaff=(list,entry,max=50)=>{list.unshift({at:Date.now(),...entry});if(list.length>max)list.length=max;};
  combatEngine.onScriptError=(name,message,s)=>logStaff(staffLog.errors,{script:name,message:String(message).slice(0,300),player:s?.name??null});
  combatEngine.services.life.onDeath=(s,cause)=>logStaff(staffLog.deaths,{player:s.name,level:s.inventory?.level,cause:cause?.kind==='monster'?cause.name:cause?.kind==='player'?`${cause.name} (player)`:'surroundings',map:maps.get(s.state.mapId)?.name??'',x:s.state.x,y:s.state.y},30);
  const logItem=(s,objectId,what)=>{const o=inventoryEngine.objects.get(objectId);if(o&&(o.sellPrice??0)>=5000)logStaff(staffLog.items,{player:s.name,item:o.name,worth:o.sellPrice,what,map:maps.get(s.state.mapId)?.name??''},30);};
  // NPCs greet a player who comes within their range (the NPC's radius): once, then not again
  // for that player until NPC_GREET_COOLDOWN has passed, however often they step in and out.
  const NPC_GREET_COOLDOWN=5*60*1000;
  function npcGreeting(session){
    const map=maps.get(session.state.mapId),near=map?npcNear(map,session.state.x,session.state.y):null,key=near?`${map.id}:${near.id}`:null;
    if(key===session.nearNpc)return null;session.nearNpc=key;if(!key)return null;
    const def=npcDef(near.npc),now=Date.now(),seen=(session.npcGreeted??={});
    for(const [k,at] of Object.entries(seen))if(now-at>=NPC_GREET_COOLDOWN)delete seen[k];
    if(!def?.greeting||seen[key])return null;
    seen[key]=now;return {text:`${def.name} says, "${def.greeting}"`,color:15};
  }
  // Talk: the NPC in range says its say lines (SayText 1-5) one after another, to this player.
  function npcTalk(session){
    const map=maps.get(session.state.mapId),near=map?npcNear(map,session.state.x,session.state.y):null;
    const def=near&&npcDef(near.npc),lines=(def?.sayings??[]).filter(t=>typeof t==='string'&&t.trim());
    if(!def)return {ok:false,event:'blocked',message:'There is nobody here to talk to.'};
    if(!lines.length)return {ok:false,event:'blocked',message:`${def.name} has nothing more to say.`};
    const key=`${map.id}:${near.id}`,said=(session.npcTalked??={}),i=((said[key]??-1)+1)%lines.length;said[key]=i;
    return {ok:true,event:'npc',notices:[{text:`${def.name} says, "${lines[i]}"`,color:15}],npcLine:{npc:near.id,text:lines[i],index:i,count:lines.length}};
  }
  // GUILDJOIN / GUILDLEAVE / GUILDINVITE run as the acting player (game/guilds/guilds.mjs script()).
  guildService.runHook=(s,name)=>runLiveHook(s,name,[]);
  function leaveGame(id){
    const client=liveRuntime?.clients.get(id),s=sessions.get(id);
    if(!client?.joined||client.left||!s)return;
    client.left=true;
    commit(id,()=>{
      // modServer.bas CloseSocket 1708-1714: every timer the player still has pending runs now,
      // in slot order (each cleared first), then PARTGAME.
      let result={ok:true,event:'leave'};
      const timers=s.combat?.runtimeTimers;
      if(joinGame&&Array.isArray(timers))for(let slot=0;slot<timers.length;slot++){const t=timers[slot];if(!t)continue;timers[slot]=null;result=withHook(result,runLiveHook(s,String(t.name),[]));}
      // Leaving the game leaves the party (the original's PARTGAME did it on flags).
      const partyLeft=parties.remove(s);if(partyLeft.length)result.deliveries=[...(result.deliveries??[]),...partyLeft.filter(l=>l.player!==client.slot)];
      if(joinGame)result=withHook(result,runLiveHook(s,'PARTGAME',[]));
      if(s.status===2)s.status=0;
      if(s.status!==25)result.deliveries=[...(result.deliveries??[]),...otherSlots(client.slot).map(player=>({player,text:`${s.name} has left the game!`,color:3}))];
      return result;
    });
  }
  function withHook(result,r){
    if(!r?.present)return result;
    return {...result,notices:[...(result.notices??[]),...r.notices],deliveries:[...(result.deliveries??[]),...r.deliveries],
      floatTexts:[...(result.floatTexts??[]),...r.floatTexts],visualEffects:[...(result.visualEffects??[]),...r.visualEffects]};
  }
  const KEYWORDS=text=>{const words=[];let q=false,w='';for(const ch of text){if(ch==='"'){q=!q;continue;}if(ch===' '&&!q){if(w)words.push(w);w='';continue;}w+=ch;}if(w)words.push(w);return words;};
  // Server/modProcess.bas Case 10 (Use Object): USEOBJ<id> first; a nonzero result
  // means the script handled it. Otherwise the object type decides.
  function useObject(session,slot){
    const no=message=>({ok:false,event:'blocked',message});
    if(session.state.hp<=0||session.death)return no('You are dead!');
    let item=session.inventory.items.find(i=>i.slot===slot);if(!item)return no('No such object.');
    const objectId=item.objectId,object=catalog.objects.find(o=>o.id===objectId);if(!object)return no('No such object.');
    const r=runLiveHook(session,`USEOBJ${objectId}`,[]);
    if(r.error)return withHook(no('That object’s script stopped with an error; staff can see it in the server log.'),r);
    if(r.present&&r.value!==0){if(session.character)charactersEngine.apply(session);return withHook({ok:true,event:'use'},r);}
    item=session.inventory.items.find(i=>i.slot===slot&&i.objectId===objectId);
    if(!item)return withHook({ok:true,event:'use'},r);
    const classId=session.character?.classId;
    if(object.classRestrictionMask&&(!classId||(object.classRestrictionMask&(1<<(classId-1)))))return withHook(no('Your class cannot use this object!'),r);
    let result;
    switch(object.type){
      case 1:case 2:case 3:case 4:case 8:case 10:case 11:
        result=inventoryEngine.action(session.inventory,{action:'equip',slot},session.character,session.state,{skipHook:true});break;
      case 5:{
        const amount=object.data[1]??0,kind=object.data[0],st=session.state;
        const set=(key,max,delta)=>{st[key]=Math.max(0,Math.min(st[max],(st[key]??0)+delta));};
        const effects={0:['hp','maxHp',amount,10],1:['hp','maxHp',-amount,null],2:['mana','maxMana',amount,9],3:['mana','maxMana',-amount,null],4:['energy','maxEnergy',amount,14],5:['energy','maxEnergy',-amount,null]}[kind];
        if(!effects){result=no('You cannot use that object.');break;}
        set(effects[0],effects[1],effects[2]);
        session.inventory.items=session.inventory.items.filter(i=>i!==item);
        result={ok:true,event:'use',message:`You use the ${object.name}.`,...(effects[3]!==null?{floatTexts:[{mapId:st.mapId,x:st.x,y:st.y,color:effects[3],text:String(amount)}]}:{})};
        break;
      }
      case 7:result=keys.use(session,maps.get(session.state.mapId),slot,combatEngine.shared.doors,{skipHook:true});break;
      case 9:result={ok:true,event:'use',message:session.guild>0?'You are already in a guild.':'Open the Guilds window to found a guild with this deed.'};break;
      default:result=no('You cannot use that object.');
    }
    if(result.ok&&session.character)charactersEngine.apply(session);
    return withHook(result,r);
  }
  const objects=new Set(catalog.objects.map(o=>o.id));
  // Every player belongs to an account (login with a username and password).
  // A character's browser settings kept on the server (options, keys, explored map, …): JSON
  // text in their own file (<save>-prefs.json), out of the saved sessions so the per-change
  // save checks stay small. Keyed by account and character name; written 2 s after a change.
  const recoveries=new Map(),PUBLIC_URL=(process.env.PUBLIC_URL||'https://odysseyclassic.com').replace(/\/+$/,'');
  // Player and bug reports (/api/report), reviewed in the inspector.
  const reports=new Reports(saveFile?saveFile.replace(/\.json$/,'-reports.json'):null);
  const PREFS_MAX=200000,prefsFile=saveFile?saveFile.replace(/\.json$/,'-prefs.json'):null,clientPrefs=new Map();
  if(prefsFile){try{const d=JSON.parse(readFileSync(prefsFile,'utf8'));for(const [k,v] of Object.entries(d?.prefs??{}))if(typeof v?.data==='string'&&v.data.length<=PREFS_MAX)clientPrefs.set(k,{data:v.data,at:Number(v.at)||0});}
    catch(error){if(error.code!=='ENOENT')console.error('Settings file not used:',error.message);}}
  let prefsTimer=null;
  const prefsKey=s=>`${s.accountUsername}:${s.name??''}`;
  function savePrefsFile(){
    if(!prefsFile||prefsTimer)return;prefsTimer=setTimeout(()=>{prefsTimer=null;const dir=path.dirname(prefsFile),tmp=path.join(dir,`.prefs-${randomUUID()}.tmp`);let fd;
      try{fd=openSync(tmp,'wx',0o600);writeFileSync(fd,JSON.stringify({version:1,prefs:Object.fromEntries(clientPrefs)}));fsyncSync(fd);closeSync(fd);fd=undefined;renameSync(tmp,prefsFile);}
      catch(error){if(fd!==undefined)closeSync(fd);try{unlinkSync(tmp);}catch{}console.error('Could not save settings:',error.message);}},2000);prefsTimer.unref?.();
  }
  const validatePlayer=s=>{
    // A save from before the world merge: original positions -> world coordinates.
    if(!store.metadata.worldMerge&&s?.state)toWorld(s.state);
    clampLevel(s);if(s&&Object.hasOwn(s,'gender'))appearance.repair(s);
    const p=s.state,bag=s.inventory;
    return typeof s.accountUsername==='string' && s.accountUsername.length>0
      && p && maps.has(p.mapId) && inBounds(maps.get(p.mapId),p.x,p.y)
      && Number.isInteger(p.direction)&&p.direction>=0&&p.direction<4
      && Number.isFinite(p.hp)&&Number.isFinite(p.maxHp)&&p.hp>=0&&p.hp<=p.maxHp&&p.maxHp>0
      && bag && bag.capacity===20 && Number.isInteger(bag.level)&&bag.level>=1&&bag.level<=255
      && Array.isArray(bag.items)&&bag.items.length<=25&&new Set(bag.items.map(i=>i?.slot)).size===bag.items.length
      && bankEngine.validItems(bag.items,20)
      && bag.items.every(i=>i&&Number.isInteger(i.slot)&&i.slot>=1&&i.slot<=25&&objects.has(i.objectId)
        && Number.isSafeInteger(i.quantity)&&i.quantity>0&&typeof i.equipped==='boolean'
        && Number.isSafeInteger(i.value)&&i.value>=0&&(i.durability==null||(Number.isSafeInteger(i.durability)&&i.durability>=0)))
      && Number.isFinite(s.touched)&&s.touched>0
      && (s.bank===undefined || bankEngine.validate(s.bank))
      && (s.character===undefined || (charactersEngine.validate(s.character) && bag.level<=characterConfig.world.MaxLevel))
      && spells.validate(s.spellState) && !Object.hasOwn(s,'projectile') && !Object.hasOwn(s,'effect')
      && combatEngine.services.life.validate(s.death)
      && (s.death===undefined || (p.hp===0 && s.character!==undefined))
      && validateScriptFlags(s) && validSkills(s.skills) && validMagic(s.magic) && validProgress(s.quests)
      && appearance.validate(s) && identity.validStored(s)
      && validBounties(s.bounties)
      && (s.bestiary===undefined||(s.bestiary&&typeof s.bestiary==='object'&&!Array.isArray(s.bestiary)&&Object.entries(s.bestiary).every(([k,v])=>/^\d{1,5}$/.test(k)&&Number.isSafeInteger(v)&&v>=0)))
      && !Object.hasOwn(s,'stats') && !Object.hasOwn(s,'combat') && !Object.hasOwn(s,'regenAt') && !Object.hasOwn(s,'tellFloodAt');
  };
  const sessions=store.load(validatePlayer);
  // One-time migration: equipped gear leaves the bag (original EquippedObject array).
  for(const s of sessions.values())normalizeEquipment(s.inventory,inventoryEngine.objects);
  // A player a script spared at 0 HP (KILLPLAYER "God Death", minigames) before that left
  // them 1 HP was stuck: alive, but 0 HP reads as dead. They get 1 HP back.
  const spared=s=>{if(s?.state&&s.state.hp<=0&&!s.death)s.state.hp=1;};
  for(const s of sessions.values())spared(s);
  // World.Flag used to be stored per session by mistake: seed the shared table once from them.
  if(Object.hasOwn(store.metadata,'accounts')){sharedAccounts.deserialize(store.metadata.accounts);for(const acc of sharedAccounts.accounts.values())if(acc.player){normalizeEquipment(acc.player.inventory,inventoryEngine.objects);spared(acc.player);}for(const [name,acc] of sharedAccounts.accounts)if(acc.player&&(!validatePlayer(acc.player)||acc.player.accountUsername!==name))throw new Error('Invalid saved account player.');}
  // Every position is now in world coordinates (validatePlayer migrated older saves).
  store.metadata.worldMerge=1;
  combatEngine.scriptFlags=worldData.scriptFlags&&typeof worldData.scriptFlags==='object'?{...worldData.scriptFlags}:{};
  combatEngine.scriptIni=worldData.scriptIni&&typeof worldData.scriptIni==='object'?structuredClone(worldData.scriptIni):{};
  // The clock resumes where it was (an older save: from LIGHTTIMER's light, flags 71 and 70).
  if(Number.isFinite(worldData.clockHour))setClock(worldData.clockHour);
  else setClock(hourFor(combatEngine.scriptFlags[71]??20,(combatEngine.scriptFlags[70]??0)===1));
  combatEngine.onSetLight=light=>{if(scriptLight)return;setClock(hourFor(light,hourAt()<12));applyClock();};
  applyClock();
  for(const [id,s] of sessions)if((!sharedAccounts.accounts.has(s.accountUsername)||sharedAccounts.getSession(id)?.accountUsername!==s.accountUsername))throw new Error('Invalid saved account ownership.');
  for(const s of sessions.values())s.user=sharedAccounts.getByUsername(s.accountUsername).username;
  // Sessions idle past the TTL end here (their progress is already in the account:
  // every commit mirrors sessions into it); the account's session is retired too.
  let expiredAtLoad=0;
  for(const [id,s] of sessions){
    if(Date.now()-s.touched>TTL){const acc=sharedAccounts.accounts.get(s.accountUsername);if(acc)acc.player=structuredClone(stripRuntime(s));sharedAccounts.logout(id);sessions.delete(id);expiredAtLoad++;}
    else s.lastMove=0;
  }
  // Derived stats are recomputed on load, never trusted from disk.
  for(const s of sessions.values()) if(s.character!==undefined) charactersEngine.apply(s);
  function stripRuntime(s){const{stats,combat,regenAt,projectile,effect,tellFloodAt,ip,moveClock,nearNpc,npcGreeted,npcTalked,deathCause,walkRouting,walkRoutedAt,...rest}=s;return rest;}
  // A session's combat.maps/parameters/monsters alias the shared monster state, which is
  // snapshotted once below; copying them with every session cost a copy of all hosted
  // areas per player per commit (the world maps host many more areas at once).
  function snapshotSession(s){
    if(!s.combat)return structuredClone(s);
    const {maps:_maps,parameters:_parameters,monsters:_monsters,...combat}=s.combat;
    return structuredClone({...s,combat});
  }
  // Durable state as JSON, per saved session and per account, as last saved (or loaded):
  // a commit compares only what it may have changed against these instead of serialising
  // every session and account twice (the 50 ms tick commits, and the save grows with
  // every account ever made, online or not).
  const accountJson=acc=>JSON.stringify({...acc,activeSessions:[...(acc.activeSessions??[])]});
  const authJson=()=>JSON.stringify([...sharedAccounts.sessions]);
  const durableCache={sessions:new Map(),accounts:new Map(),auth:null,ids:''};
  const verifyScope=process.env.ODYSSEY_VERIFY_COMMITS==='1'||(exposeInternals&&process.env.ODYSSEY_VERIFY_COMMITS!=='0');
  // As loaded: the first commit saves only what it changes.
  for(const [sid,s] of sessions)durableCache.sessions.set(sid,JSON.stringify(stripRuntime(s)));
  for(const [lower,a] of sharedAccounts.accounts)durableCache.accounts.set(lower,accountJson(a));
  durableCache.auth=authJson();durableCache.ids=[...sessions.keys()].join();durableCache.meta=JSON.stringify((({accounts:_a,...rest})=>rest)(store.metadata));
  // The whole save (base file) from saved JSON: sessionJson/accountJson give a commit's newer
  // text where it has one, else the last saved. Folds the journal in.
  function writeWholeSave(sessionText=()=>undefined,accountText=()=>undefined,metaJson=durableCache.meta,metaRest=JSON.parse(durableCache.meta)){
    const entries=[...sessions].map(([sid,s])=>[sid,sessionText(sid)??durableCache.sessions.get(sid)??JSON.stringify(stripRuntime(s))]);
    const accountsText=`{"accounts":{${[...sharedAccounts.accounts].map(([lower,a])=>`${JSON.stringify(lower)}:${accountText(lower)??durableCache.accounts.get(lower)??accountJson(a)}`).join(',')}},"sessions":${JSON.stringify(Object.fromEntries(sharedAccounts.sessions))}}`;
    store.saveText(entries,metaJson==='{}'?`{"accounts":${accountsText}}`:`${metaJson.slice(0,-1)},"accounts":${accountsText}}`,metaRest);
  }
  // Sessions that expired while the server was down were ended above: written now, or the next
  // start would end them again from the old save (and copy their stale player over the account's).
  if(saveFile&&expiredAtLoad)writeWholeSave();
  // scope: the session ids this commit can change (the live tick: the players online). Other
  // sessions, their accounts and the sign-in tokens are left out of the rollback snapshot,
  // the account mirror and the save check. Under tests a scoped commit that changes one of
  // them anyway fails, so the narrowing stays honest.
  // scope: the sessions a commit may change. By default the players in the game and the acting
  // session: scripts and game actions only ever reach players who are online, so offline ones
  // are neither copied for rollback nor re-checked for saving on every change (that cost grew
  // with every character ever made). 'all' for the account actions that can reach offline
  // sessions (sign-in, logout, password, registration).
  // Deferred saves of plain steps: one save of everything within half a second (and on shutdown).
  let lazyTimer=null;
  function scheduleLazySave(){
    if(lazyTimer)return;
    lazyTimer=setTimeout(()=>{lazyTimer=null;try{commit(null,()=>({ok:true,event:'save'}),null,{scope:'all'});}catch(error){console.error('Deferred save failed:',error.message);scheduleLazySave();}},500);
    lazyTimer.unref?.();
  }
  function flushLazySave(){if(lazyTimer){clearTimeout(lazyTimer);lazyTimer=null;try{commit(null,()=>({ok:true,event:'save'}),null,{scope:'all'});}catch(error){console.error('Deferred save failed:',error.message);}}}
  // areas: the shared areas the change can touch (a plain step: those around the mover); only they
  // are copied for rollback (the whole world's monsters were copied for every command).
  function commit(id,mutate,commandId=null,{scope,lazySave=false,areas=null}={}){
    if(scope===undefined)scope=liveRuntime?[...liveRuntime.clients.keys()]:'all';
    if(scope==='all')scope=null;
    const inScope=scope?new Set([...scope,...(id===null?[]:[id])].filter(sid=>sessions.has(sid))):null;
    const scopedAccounts=inScope?new Set([...inScope].map(sid=>sessions.get(sid).accountUsername)):null;
    const outside=verifyScope&&inScope?()=>JSON.stringify([[...sessions].filter(([sid])=>!inScope.has(sid)).map(([sid,s])=>[sid,stripRuntime(s)]),[...sharedAccounts.accounts].filter(([lower])=>!scopedAccounts.has(lower)).map(([,a])=>accountJson(a)),authJson()]):null;
    const outsideBefore=outside?.();
    const previous={
      sessions:[...sessions].filter(([sid])=>!inScope||inScope.has(sid)).map(([sid,s])=>[sid,snapshotSession(s)]),
      shared:{
        maps:areas?{...combatEngine.shared.maps,...Object.fromEntries(areas.filter(a=>Object.hasOwn(combatEngine.shared.maps,a)).map(a=>[a,structuredClone(combatEngine.shared.maps[a])]))}:structuredClone(combatEngine.shared.maps),
        parameters:structuredClone(combatEngine.shared.parameters),
        guilds:combatEngine.shared.guilds.serialize(),
        mapTicks:structuredClone(combatEngine.shared.mapTicks),
        ground:{
          maps:structuredClone(combatEngine.shared.ground.maps),
          now:combatEngine.shared.ground.now,
          rng:combatEngine.shared.ground.rng,
          resetTime:combatEngine.shared.ground.resetTime
        },
        doors:{
          maps:structuredClone(combatEngine.shared.doors.maps),
          now:combatEngine.shared.doors.now,
          rng:combatEngine.shared.doors.rng,
          listeners:[]
        },
        accounts:inScope?null:combatEngine.shared.accounts.serialize(),
        scopedAccounts:inScope?[...scopedAccounts].map(lower=>[lower,sharedAccounts.accounts.get(lower)]).filter(([,a])=>a).map(([lower,a])=>[lower,{...structuredClone({...a,activeSessions:[...a.activeSessions]}),activeSessions:new Set(a.activeSessions)}]):null,
        scriptFlags:structuredClone(combatEngine.scriptFlags??{}),scriptIni:structuredClone(combatEngine.scriptIni??{}),outdoorLight:combatEngine.outdoorLight??0
      }
    };
    let result;
    randomDraws=[];
    try{
      result=mutate();combatEngine.rebind();
      if(outside&&outside()!==outsideBefore)throw new Error('A scoped commit changed a session or account outside its scope.');
      // The account keeps a copy of its player for the next sign-in.
      // (The account's copy of its player, for the next sign-in, is taken when a session ends:
      // logout, sign-in elsewhere, expiry. Copying every player on every change was most of the
      // server's time with many players.)
      const seen={sessions:new Map(),accounts:new Map(),auth:inScope?durableCache.auth:authJson(),ids:inScope?durableCache.ids:[...sessions.keys()].join()};
      let changed=seen.auth!==durableCache.auth||seen.ids!==durableCache.ids;
      for(const [sid,s] of sessions)if(!inScope||inScope.has(sid)){const json=JSON.stringify(stripRuntime(s));seen.sessions.set(sid,json);if(json!==durableCache.sessions.get(sid))changed=true;}
      for(const [lower,a] of sharedAccounts.accounts)if(!scopedAccounts||scopedAccounts.has(lower)){const json=accountJson(a);seen.accounts.set(lower,json);if(json!==durableCache.accounts.get(lower))changed=true;}
      if(!inScope&&(durableCache.sessions.size!==seen.sessions.size||durableCache.accounts.size!==seen.accounts.size))changed=true;
      const {accounts:_accounts,...metaRest}=store.metadata,metaJson=JSON.stringify(metaRest);
      if(metaJson!==durableCache.meta)changed=true;
      // A plain step (lazySave) only moves the player: its save waits up to half a second and goes
      // with the next one. Its sessions stay "changed" until then, so any other commit saves them.
      const deferred=changed&&lazySave;if(deferred)scheduleLazySave();
      // Removed sessions and accounts (sign-out, expiry) within what this commit could change.
      const goneSessions=changed&&!deferred?(inScope?[...inScope]:[...durableCache.sessions.keys()]).filter(sid=>!sessions.has(sid)&&durableCache.sessions.has(sid)):[];
      const goneAccounts=changed&&!deferred?(scopedAccounts?[...scopedAccounts]:[...durableCache.accounts.keys()]).filter(k=>!sharedAccounts.accounts.has(k)&&durableCache.accounts.has(k)):[];
      if(changed&&!deferred){
        if(store.wantsCompaction()){
          // The whole save, from the JSON the change check already has (this commit's, else the
          // last), so untouched players and accounts are not serialised again.
          perf.timed('save players and accounts (whole)',()=>writeWholeSave(sid=>seen.sessions.get(sid),lower=>seen.accounts.get(lower),metaJson,metaRest));
        }else{
          // Only the change, as one journal line (game/accounts/sessions.mjs).
          const key=JSON.stringify,changedSessions=[],changedAccounts=[];
          for(const [sid,json] of seen.sessions)if(json!==durableCache.sessions.get(sid))changedSessions.push(`${key(sid)}:${json}`);
          for(const sid of goneSessions)changedSessions.push(`${key(sid)}:null`);
          for(const [lower,json] of seen.accounts)if(json!==durableCache.accounts.get(lower))changedAccounts.push(`${key(lower)}:${json}`);
          for(const lower of goneAccounts)changedAccounts.push(`${key(lower)}:null`);
          const parts=[];
          if(changedSessions.length)parts.push(`"s":{${changedSessions.join(',')}}`);
          if(changedAccounts.length)parts.push(`"a":{${changedAccounts.join(',')}}`);
          if(seen.auth!==durableCache.auth)parts.push(`"t":${JSON.stringify(Object.fromEntries(sharedAccounts.sessions))}`);
          if(metaJson!==durableCache.meta)parts.push(`"m":${metaJson}`);
          if(parts.length)perf.timed('save players and accounts',()=>store.append(`{${parts.join(',')}}`));
        }
      }
      if(!deferred){
        if(!inScope){durableCache.sessions=seen.sessions;durableCache.accounts=seen.accounts;}
        else{for(const [k,v] of seen.sessions)durableCache.sessions.set(k,v);for(const [k,v] of seen.accounts)durableCache.accounts.set(k,v);}
        for(const sid of goneSessions)durableCache.sessions.delete(sid);
        for(const lower of goneAccounts)durableCache.accounts.delete(lower);
        durableCache.auth=seen.auth;durableCache.ids=seen.ids;durableCache.meta=metaJson;
      }
      randomDraws=null;
    }catch(error){randomReplay.unshift(...randomDraws);
      randomDraws=null;
      {if(inScope){for(const sid of inScope)sessions.delete(sid);
      }else sessions.clear();
      for(const [sid,s] of previous.sessions)sessions.set(sid,s);
      combatEngine.shared.maps=previous.shared.maps;
      combatEngine.shared.parameters=previous.shared.parameters;
      combatEngine.scriptFlags=previous.shared.scriptFlags;
      combatEngine.scriptIni=previous.shared.scriptIni;
      combatEngine.outdoorLight=previous.shared.outdoorLight;
      const guilds=new SharedGuilds({now:combatEngine.now});
      guilds.deserialize(previous.shared.guilds);
      combatEngine.shared.guilds=guilds;
      if(inScope){for(const [lower,a] of previous.shared.scopedAccounts)sharedAccounts.accounts.set(lower,a);
      }else sharedAccounts.deserialize(previous.shared.accounts);
      combatEngine.shared.accounts=sharedAccounts;
      combatEngine.shared.mapTicks=previous.shared.mapTicks;
      combatEngine.shared.ground.maps=previous.shared.ground.maps;
      combatEngine.shared.ground.now=previous.shared.ground.now;
      combatEngine.shared.ground.rng=previous.shared.ground.rng;
      combatEngine.shared.ground.resetTime=previous.shared.ground.resetTime;
      combatEngine.shared.doors.maps=previous.shared.doors.maps;
      combatEngine.shared.doors.now=previous.shared.doors.now;
      combatEngine.shared.doors.rng=previous.shared.doors.rng;
      // Re-alias every restored session's combat view onto the restored shared state.
      for(const s of sessions.values())if(s.combat){s.combat.maps=combatEngine.shared.maps;s.combat.parameters=combatEngine.shared.parameters;s.combat.monsters=combatEngine.shared.maps[s.combat.areaId]?.monsters??[];}
      combatEngine.rebind();}throw error;}
    revision=Math.max(revision,liveRuntime?.revision??0)+1;if(liveRuntime){liveRuntime.revision=revision;liveRuntime.publish(id,id===null?{}:result,id===null&&result instanceof Map?result:null,commandId);}
    return result;
  }
  // modProcess.bas (entering the game): the original greeting with the other players
  // online (staff hidden by status 25 are not counted), in white, before the MOTD.
  function welcome(session){
    const names=Object.values(liveRuntime.players()).filter(o=>o!==session&&o.name&&o.status!==25).map(o=>o.name);
    return {text:names.length?`Welcome to the Odyssey Online Classic!  There are ${names.length} other players online: ${names.join(', ')}`:'Welcome to the Odyssey Online Classic!  There are no other users currently online.',color:15};
  }
  function greeting(session){return [welcome(session),...(worldOptions.MOTD?[{text:`MOTD: ${worldOptions.MOTD}`,color:14}]:[])];}
  function getSession(id) {
    const session=sessions.get(id),tick=Date.now();
    if(!session)throw new HttpError(404,'Session expired. Please log in again.');
    const auth=sharedAccounts.getSession(id);
    if(tick-session.touched>TTL||!auth||auth.accountUsername!==session.accountUsername||tick-auth.touched>TTL){
      // Revoke under the same durable transaction as logout, before ending SSE.
      try{leaveGame(id);}catch(error){console.error(error);}
      commit(null,()=>{
        const slot=liveRuntime.clients.get(id)?.slot;if(slot)combatEngine.disconnect(session,slot);
        const account=sharedAccounts.accounts.get(session.accountUsername);if(account)account.player=structuredClone(stripRuntime(session));
        sharedAccounts.logout(id);sessions.delete(id);
      },null,{scope:'all'});
      liveRuntime.evict(id);
      throw new HttpError(404,'Session expired. Please log in again.');
    }
    auth.touched=tick;
    session.touched=tick;
    return session;
  }
  // The player's map as the NPC services see it: `npc` is the NPC placement within
  // reach of the player (docs/world-merge.md), not a map-wide NPC.
  function placeOf(session){
    const map=maps.get(session.state.mapId);if(!map)return map;
    const n=npcNear(map,session.state.x,session.state.y);
    return Object.assign(Object.create(map),{npc:n?.npc??0,npcPlacement:n??null});
  }
  function snapshot(sessionId,session,extra={}) {
    const map=maps.get(session.state.mapId),place=placeOf(session),{x,y}=session.state;
    let combat=combatEngine.describe(session,map);
    combat={...combat,monsters:combat.monsters.map(({moveTimer,attackTimer,target,targetIsMonster,...actor})=>actor)};
    const inventory={...session.inventory,items:session.inventory.items.map(i=>({...i,...(i.prefix || i.suffix ? {displayName:affixes.name(i,inventoryEngine.objects.get(i.objectId)),modifierEffects:affixes.effects(i),bonuses:affixes.bonuses(i)}:{})}))};
    // Ground items of every area within sight, then only the visible ones.
    const ground=combatEngine.areasInSight(map.id,x,y).flatMap(area=>combatEngine.shared.ground.list(area)).filter(i=>inSight(x,y,i.x,i.y));
    const zone=zoneAt(map,x,y),npcName=id=>npcDef(id)?.name??'';
    const open=combatEngine.shared.doors.listOpen(session.state.mapId);
    const ordinaryDoors=open.filter(d=>d.type==='ordinary').map(d=>d.key),unlockedDoors=open.filter(d=>d.type==='key').map(d=>d.key);
    const worldState=combatEngine.shared.world.getState(session.state.mapId);
    return {identity:{...identity.describe(session),status:session.status??0},
      ...({account:session.accountUsername?{username:sharedAccounts.getByUsername(session.accountUsername)?.username}:null,ok:true,event:'state',inspection:null,tells:[],mapChat:[],floatTexts:[],visualEffects:[],monsterAttacks:[],actorEvent:null,moveStep:null}),
      sessionId,
      ...({revision:Math.max(revision,liveRuntime?.revision??0),worldEpoch,self:liveRuntime?.slot(session),players:liveRuntime?.peers(session)??[],projectiles:liveRuntime?.effects(session,projectiles)??[],mapRef:{id:map.id,version:versionOf(map.id)},worldState,guild:guildService.describe(session),outdoorLight:combatEngine.outdoorLight??0,clock:worldClock(),nextEvent:eventSummary(worldEvents()),spriteOverride:session.spriteOverride||0}),
      state:session.state,
      ordinaryDoors,
      projectileEffect:projectiles.describe(session),
      repair:repairs.describe(session,place),
      unlockedDoors,
      spells:spells.describe(session),
      skills:skillsEngine.describe(session),
      access:session.access??0,
      death:session.death?{...session.death,seconds:Math.max(0,Math.ceil((session.death.respawnAt-Date.now())/1000))}:null,
      inventory,
      groundItems:ground,
      shop:shops.describe(place),
      bank:(b=>b&&guildVaultView(session,b))(bankEngine.describe(session,place)),
      zone:{name:zone.name,
        music:zone.music,
        flags:zone.flags,
        flags2:zone.flags2},party:parties.describe(session),questState:{version:questsVersion,
        completed:session.quests?.completed.length??0,
        waypoint:session.quests?.waypoint??0},npcs:(map.npcs??[]).filter(n=>inSight(x,y,n.x,n.y)).map(n=>{const def=npcDef(n.npc);return {id:n.id,npc:n.npc,name:npcName(n.npc),x:n.x,y:n.y,radius:n.radius,greeting:def?.greeting??'',talk:(def?.sayings??[]).filter(t=>typeof t==='string'&&t.trim()).length};}),character:charactersEngine.describe(session),appearance:appearance.describe(session),combat,persistence:saveFile?'local':'memory',message:'',...extra};
  }
  function advanceSession(session,tick=Date.now(),frameCombat=null){
    const shot=projectiles.advance(session,maps.get(session.state.mapId));
    const combat=frameCombat??combatEngine.advance(session,maps.get(session.state.mapId),tick);
    const regen=regeneration.advance(session);
    if(shot?.ok&&session.character)charactersEngine.apply(session);
    const base=shot??(regen&&(!combat.ok||combat.event==='tick')?regen:combat);
    // A shot or regeneration result leads, but the tick's script output still goes out.
    const merged=base===combat?{}:Object.fromEntries(['notices','deliveries','floatTexts','visualEffects'].map(k=>[k,[...(base[k]??[]),...(combat[k]??[])]]));
    return {...base,...merged,monsterAttacks:combat.monsterAttacks??[]};
  }
  {
      liveRuntime=new LiveServer({leaveGrace:reconnectGrace,hpVisible:(viewer,target)=>target.guild>0&&((viewer.access??0)>0||(viewer.guild>0&&(viewer.guild===target.guild||(combatEngine.shared.guilds.get(target.guild)?.declarations??[]).some(d=>d.type===0&&d.guild===viewer.guild)))),spriteFor:s=>{const g=guildService.lookup(s);return g?.guild.sprite>0?g.guild.sprite:null;},session:id=>sessions.get(id),view:(id,extra)=>snapshot(id,sessions.get(id),extra),onJoin:(id)=>{const s=sessions.get(id);if(s)commit(id,()=>({ok:true,event:'join',notices:greeting(s)}));enterGame(id);},
        // A refreshed page resumes its session without rejoining: greet it again (only it).
        onResume:(id,slot,req)=>{const s=sessions.get(id);if(s&&new URL(req.url,'http://local').searchParams.get('greet')==='1')commit(id,()=>({ok:true,event:'join',notices:greeting(s)}));},onLeave:(id,slot)=>{try{leaveGame(id);commit(id,()=>combatEngine.disconnect(sessions.get(id),slot));}finally{combatEngine.release(slot);}},onEvict:id=>leaveGame(id),advance:()=>{
        const tick=Date.now(),groups=new Map();
        // frmMain.frm: once per calendar day, "A new day dawns…", DAYTIMER and guild upkeep.
        const today=Math.floor((tick-new Date(tick).getTimezoneOffset()*60000)/86400000);
        if(worldDay===null)worldDay=worldData.day??today;
        if(today>worldDay&&liveRuntime.clients.size){
          worldDay=today;
          try{commit(null,()=>{
            const online=[...liveRuntime.clients.keys()].map(id=>sessions.get(id)).filter(Boolean);
            const guildNotes=guildService.newDay(today,online);
            const daytimer=online.find(s=>s.character&&s.name);if(daytimer)runLiveHook(daytimer,'DAYTIMER',[]);
            return new Map([...liveRuntime.clients.keys()].map(id=>{const s=sessions.get(id);return [id,{notices:[{text:'A new day dawns in the land of Odyssey!',color:7},...guildNotes.filter(n=>n.guild===s.guild).map(n=>({text:n.text,color:15}))]}];}));
          });}catch(error){liveRuntime.fault(error);}
        }
        // frmMain.frm MinuteTimer: the MINUTETIMER world script every 60 seconds
        // (day/night light, jail, lottery…). It needs a script context, so it is
        // hosted by a connected player; nobody online means nothing observes it.
        if(tick-lastMinute>=60000){lastMinute=tick;runMinuteTimer();}
        for(const id of liveRuntime.clients.keys()){const mapId=sessions.get(id).state.mapId;if(!groups.has(mapId))groups.set(mapId,[]);groups.get(mapId).push(id);}
        // One commit (one rollback snapshot) for the whole tick: a commit per map with
        // players copied all shared state once per map, every 50 ms. If any map's frame
        // fails, the tick is rolled back and re-run map by map, so only that map's
        // players are faulted, as before.
        const frameOf=ids=>{
          const frame=combatEngine.advanceFrame(ids.map(id=>sessions.get(id)),tick);
          const results=new Map(ids.map(id=>{const session=sessions.get(id),result=advanceSession(session,tick,frame.get(session));delete result.sourceEvents;if(['tick','blocked'].includes(result.event)){delete result.ok;result.event='state';result.message='';}return [id,result];}));
          const attacks=[...results.values()].flatMap(r=>r.monsterAttacks??[]);
          for(const r of results.values())r.monsterAttacks=attacks;
          return results;
        };
        const online={scope:[...liveRuntime.clients.keys()]};
        if(groups.size)perf.timed(`game tick (${online.scope.length} online)`,()=>{try{commit(null,()=>{
          applyClock();
          const all=new Map();for(const ids of groups.values())for(const [id,r] of frameOf(ids))all.set(id,r);
          combatEngine.shared.world.advance(tick);
          return all;
        },null,online);}catch{
          for(const ids of groups.values())try{commit(null,()=>{const results=frameOf(ids);combatEngine.shared.world.advance(tick);return results;},null,online);}catch(error){liveRuntime.fault(error,ids);}
        }});
      }, world: combatEngine.shared.world });
      combatEngine.shareWorld(liveRuntime);combatEngine.shared.accounts=sharedAccounts;
      // Periodic world state save (every 30s) - only when explicit saveFile provided
      if(saveFile){
        worldSaveInterval=setInterval(()=>perf.timed('save shared world (ground, doors, flags)',saveWorldNow),30000);
      }
      // Doors and map resets reach players in the stream's own update events
      // (game/live/events.mjs: door.open/door.close, entities leaving), like every other change.
  }
  // Static files in memory: bytes, a content ETag and (text) a gzipped copy. The public bundle is
  // fixed for the running build; an asset is re-read when its file changes (size or time).
  const staticFiles=new Map();
  async function staticEntry(urlPath,file){
    const fromBundle=publicBundle.get(urlPath),full=path.join(ROOT,file[0]);
    const st=fromBundle?null:await stat(full),stamp=fromBundle?'bundle':`${st.size}:${st.mtimeMs}`;
    const hit=staticFiles.get(urlPath);if(hit?.stamp===stamp)return hit;
    const bytes=fromBundle||await readFile(full),etag=`"${createHash('sha1').update(bytes).digest('base64url').slice(0,22)}"`;
    // (uncompressed WAV sounds shrink by ~40% too)
    const text=/^(text\/|application\/(javascript|json)|image\/svg|audio\/wav)/.test(file[1]);
    const big=text&&bytes.length>1024;
    // gzip at once (fast); brotli at its best quality made on the thread pool (~0.6 s for all the
    // code at once on the main thread): served gzipped until it is ready.
    const entry={stamp,bytes,etag,gzip:big?gzipSync(bytes,{level:9}):null,br:null};
    if(big)brotliCompress(bytes,{params:{[zlibConstants.BROTLI_PARAM_QUALITY]:11,[zlibConstants.BROTLI_PARAM_SIZE_HINT]:bytes.length}},(error,z)=>{if(!error)entry.br=z;});
    staticFiles.set(urlPath,entry);return entry;
  }
  const server=http.createServer(async (req,res)=> {
    busy(`${req.method} ${(req.url??'').split('?')[0]}`);res.once('finish',()=>perf.idle());
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','same-origin');
    // The page policy is for documents; API replies (JSON, the event stream) don't need it (it was
    // ~200 bytes on every move's reply).
    if(!(req.url??'').startsWith('/api/'))res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    // Larger replies (the catalog, map list, inspector data) go out gzipped when the browser
    // accepts it; small ones aren't worth compressing.
    function json(status,value) {
      // An inspector reply waits until its saves are on disk (written in the background).
      if((req.url??'').startsWith('/api/inspector/')&&(contentStore.writing||contentStore.pending)){contentStore.settled().then(error=>error&&status<400?json(500,{error:`The change is made in the game but could not be written to disk yet (${error.message}); it is retried, and kept until it is.`}):json(status,value));return;}
      const text=JSON.stringify(value),gzip=text.length>=4096&&/\bgzip\b/.test(req.headers['accept-encoding']??'');
      // A larger GET reply (the map list, catalog, quests) carries an ETag: unchanged, the browser's
      // copy is used (304) instead of sending it again.
      if(req.method==='GET'&&status===200&&text.length>=4096){
        const etag=`"${createHash('sha1').update(text).digest('base64url').slice(0,22)}"`;
        if(req.headers['if-none-match']===etag){res.writeHead(304,{'Cache-Control':'private, no-cache',ETag:etag,Vary:'Accept-Encoding'});res.end();return;}
        res.setHeader('ETag',etag);res.setHeader('Cache-Control','private, no-cache');
      }
      const head=enc=>res.writeHead(status,{'Content-Type':'application/json; charset=utf-8',...(res.hasHeader('Cache-Control')?{}:{'Cache-Control':'no-store'}),...(enc?{'Content-Encoding':enc===true?'gzip':enc,Vary:'Accept-Encoding'}:{})});
      // Compressed on the thread pool (a large reply compressed here held up the whole game).
      if(!gzip){head(false);res.end(text);return;}
      const done=enc=>(error,zipped)=>{if(res.headersSent||res.destroyed)return;if(error){head(false);res.end(text);}else{head(enc);res.end(zipped);}};
      if(acceptsBr(req))brotliCompress(text,{params:{[zlibConstants.BROTLI_PARAM_QUALITY]:5}},done('br'));else gzipAsync(text,done('gzip'));
    }
    try {
      const url=new URL(req.url,'http://localhost');
      // A GET names its session in the X-Session-Id header, not the address, so session tokens
      // stay out of proxy access logs (the ?sessionId= form still works for older pages).
      const sessionParam=()=>typeof req.headers['x-session-id']==='string'&&req.headers['x-session-id']?req.headers['x-session-id']:url.searchParams.get('sessionId');
      // moneyObjectId: World.ObjMoney (Gold Coins); other type-6 objects are stackable goods, not money.
      if (req.method==='GET' && url.pathname==='/api/catalog') return json(200,{...catalog,moneyObjectId:bankEngine.money});
      if (req.method==='GET' && url.pathname==='/api/maps') return json(200,index);
      if (req.method==='GET' && url.pathname==='/api/guilds') return json(200,{guilds:guildService.list()});
      if (req.method==='GET' && url.pathname==='/api/guild-ranking') {
        const session=getSession(sessionParam()),f=combatEngine.scriptFlags??{},mine=guildService.lookup(session)?.guild;
        const ranking=guildRanking(combatEngine.shared.guilds.guilds.values(),{fortHolder:(f[193]|0)>0?f[186]|0:0});
        return json(200,{ranking,mine:mine?{id:mine.id,...guildWeekly(mine,Date.now(),{write:false})}:null});
      }
      if (req.method==='GET' && url.pathname==='/api/health') return json(200,{build:BUILD,ok:true,maps:maps.size,mode:'multiplayer',engine:'source',clock:'server',transport:'sse',persistence:saveFile?'local':'memory',devTools:!!devJump});
      if(req.method==='GET'&&url.pathname==='/api/map'){
        const id=Number(url.searchParams.get('id')),map=maps.get(id);if(!map)throw new HttpError(404,'Unknown map.');
        const version=url.searchParams.get('version');if(version&&version!==versionOf(id))throw new HttpError(409,'Map version changed. Reconnect.');
        // Compact (12x12 chunks of packed tiles), gzipped and cached per map version.
        const body=mapBody(id);if(!body.gzip||!body.br)await body.zipping;const br=!!body.br&&acceptsBr(req),gzip=!br&&!!body.gzip&&/\bgzip\b/.test(req.headers['accept-encoding']??'');
        // A request naming the current version can be kept: an edit makes a new version (and URL).
        res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':version?'private, max-age=86400, immutable':'no-store',Vary:'Accept-Encoding',...(br?{'Content-Encoding':'br'}:gzip?{'Content-Encoding':'gzip'}:{})});
        return res.end(br?body.br:gzip?body.gzip:body.text);
      }
      if(req.method==='GET'&&url.pathname==='/api/events'){
        if(req.headers.origin){let origin;try{origin=new URL(req.headers.origin).host;}catch{throw new HttpError(403,'Invalid origin.');}if(origin!==req.headers.host)throw new HttpError(403,'Cross-origin connections are not permitted.');}
        // The event stream (EventSource can't send headers) is opened with a one-time ticket
        // from POST /api/stream-ticket instead of the session token.
        const ticket=url.searchParams.get('ticket');let id;
        if(ticket!==null){const t=streamTickets.get(ticket);streamTickets.delete(ticket);if(!t||t.expires<Date.now())throw new HttpError(401,'Stream ticket expired. Reconnect.');id=t.id;}
        else id=sessionParam();
        const session=getSession(id);
        // Player.IP for GetPlayerIP (staff MULECHECK); runtime only, never saved.
        session.ip=clientIp(req);
        return liveRuntime.open(id,req,res);
      }
      if (req.method==='GET' && url.pathname==='/api/character-config') {
        // Sanitized public subset: no source paths or private annotations.
        return json(200,{classes:characterConfig.classes,world:characterConfig.world});
      }
      // Quests: the list with this character's progress; with route=1 also the path to the
      // waypoint quest ([[map, x, y], ...], the next step first; [] when there; null when
      // no Quest tile can be reached).
      // The login screen: players online, the message of the day and news (public).
      if (req.method==='GET' && url.pathname==='/api/welcome'){
        let news=[];try{news=JSON.parse(readFileSync(path.join(ROOT,'data/game/news.json'),'utf8')).slice(0,6);}catch{}
        const online=liveRuntime?Object.values(liveRuntime.players()).filter(s=>s.name&&s.status!==25).length:0;
        return json(200,{online,motd:worldOptions.MOTD??'',news});
      }
      // Written guides for the /quests pages: public, no sign-in.
      if (req.method==='GET' && url.pathname==='/api/quest-guides')return json(200,{quests:quests.map(q=>({id:q.id,name:q.name,description:q.description,minLevel:q.minLevel,pk:q.pk,located:questRoutes.located(q.id)}))});
      if (req.method==='GET' && url.pathname==='/api/quest-guide'){
        const id=Number(url.searchParams.get('id'));if(!Number.isInteger(id)||id<1||id>65535)throw new HttpError(400,'Invalid quest.');
        // A guide still being worked out (after a restart or an edit) answers 202 within a few
        // seconds rather than holding the request (the page asks again).
        const work=questGuide(id);if(!quests.some(q=>q.id===id))throw new HttpError(404,'No such quest.');
        const guide=await Promise.race([work,new Promise(r=>setTimeout(()=>r(null),8000).unref?.())]);
        if(!guide)return json(202,{pending:true});
        const {raw,...page}=guide;return json(200,page);
      }
      if (req.method==='GET' && url.pathname==='/api/quests') {
        const session=getSession(sessionParam()),progress=session.quests??{completed:[],waypoint:0};
        // Sorted from the lowest recommended level up; each with what it gives.
        const rewards=rewardsFor();
        const list=quests.map(q=>({id:q.id,name:q.name,description:q.description,minLevel:q.minLevel,pk:q.pk,completed:progress.completed.includes(q.id),located:questRoutes.located(q.id),rewards:rewards.get(q.id)?.text??[],rewardObjects:(rewards.get(q.id)?.objects??[]).map(o=>({id:o.id,name:o.name,min:o.min??1,max:o.max??1}))}))
          .sort((a,b)=>a.minLevel-b.minLevel||a.name.localeCompare(b.name));
        let route=null;
        if(url.searchParams.get('route')==='1'&&progress.waypoint>0){
          const s=session.state,found=await playerRoute(session,progress.waypoint);
          route={quest:progress.waypoint,from:[s.mapId,s.x,s.y],path:found?.path??null,notes:found?describeNotes(found):[]};
        }
        return json(200,{version:questsVersion,quests:list,waypoint:progress.waypoint,route});
      }
      // The character's settings kept on the server (GET; POST /api/prefs saves them).
      // The account's own recovery email (Options), never anyone else's.
      if (req.method==='GET' && url.pathname==='/api/account-email') {const id=sessionParam();getSession(id);return json(200,{email:sharedAccounts.emailOf(id)});}
      if (req.method==='GET' && url.pathname==='/api/prefs') {
        const session=getSession(sessionParam()),saved=clientPrefs.get(prefsKey(session));return json(200,{data:saved?.data??null,at:saved?.at??0});
      }
      // The monster book: the monsters this character has killed, with where they live, how
      // dangerous they are now, and (after 10 kills) what they drop.
      // The player card shown on hovering a player (a web-port addition): what the inspect window
      // shows, without running CLICKPLAYER; only for a player on your map in sight, not hidden staff.
      if (req.method==='GET' && url.pathname==='/api/player-card') {
        const session=getSession(sessionParam()),slot=Number(url.searchParams.get('id'));
        if(!Number.isInteger(slot)||slot<1||slot>80)throw new HttpError(400,'Invalid player.');
        const t=liveRuntime?.players()[slot],me=session.state;
        if(!t||t.status===25||t.state?.mapId!==me.mapId||!inSight(me.x,me.y,t.state.x,t.state.y))throw new HttpError(404,'Not in sight.');
        const guild=guildService.lookup(t),cls=t.character?charactersEngine.classes.get(t.character.classId):null;
        const equipment=(t.inventory?.items??[]).filter(i=>i.equipped).sort((a,b)=>a.slot-b.slot).map(i=>({objectId:i.objectId,name:i.displayName??null}));
        return json(200,{id:slot,name:t.name,level:t.inventory?.level??0,className:cls?.name??'',guild:guild?.guild.name??'',rank:guild?guildService.rankName(guild.rank):'',
          description:String(t.description??'').slice(0,140),equipment,party:!!parties.of(session)&&parties.of(session)===parties.of(t),dead:(t.state?.hp??1)<=0||!!t.death});
      }
      if (req.method==='GET' && url.pathname==='/api/bounties') {const session=getSession(sessionParam());return json(200,bounties.describe(session));}
      if (req.method==='GET' && url.pathname==='/api/world-events') {getSession(sessionParam());return json(200,{events:worldEvents(),clock:worldClock()});}
      if (req.method==='GET' && url.pathname==='/api/bestiary') {
        const session=getSession(sessionParam()),killed=session.bestiary??{};
        if(!monsterHomes){monsterHomes=new Map();for(const [mid,m] of maps)for(const a of m.spawns??[])for(const sl of a.monsters??[])if(sl.monster>0){const set=monsterHomes.get(sl.monster)??monsterHomes.set(sl.monster,new Set()).get(sl.monster);if(set.size<6)set.add(m.name||`map ${mid}`);}}
        if(!monsterRates){monsterRates=new Map();for(const [,m] of maps)for(const a of m.spawns??[])for(const sl of a.monsters??[])if(sl.monster>0)monsterRates.set(sl.monster,Math.min(monsterRates.get(sl.monster)??Infinity,Math.max(1,sl.rate??1)));}
        const danger=combatEngine.dangerFor(session),now=Date.now();
        const list=Object.entries(killed).map(([id,kills])=>{const d=monsterCatalog.monsters.find(m=>m.id===Number(id));if(!d)return null;
          const drops=kills>=10?[...new Set((d.loot??[]).filter(l=>l.objectId>0).map(l=>inventoryEngine.objects.get(l.objectId)?.name).filter(Boolean))]:null;
          return {id:d.id,name:d.name,sprite:d.sprite,kills,hp:d.hp,danger:danger(d),experience:d.experience,homes:[...(monsterHomes.get(d.id)??[])],drops,respawn:monsterRates.has(d.id)?Math.max(1,Math.round(monsterRates.get(d.id)/2)):null,lastDefeated:lastKilled.has(d.id)?now-lastKilled.get(d.id):null};}).filter(Boolean).sort((a,b)=>a.name.localeCompare(b.name));
        return json(200,{monsters:list,known:monsterCatalog.monsters.length});
      }
      // Where an object comes from (item tooltips).
      if (req.method==='GET' && url.pathname==='/api/item-sources') {
        getSession(sessionParam());const id=Number(url.searchParams.get('id'));
        if(!Number.isInteger(id)||id<1||id>65535)throw new HttpError(400,'Invalid object.');
        const all=itemSources(id),order=['npc','floor','drop','script'];
        return json(200,{id,sources:[...all].sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind)).slice(0,6),more:Math.max(0,all.length-6)});
      }
      // The map's landmarks for the minimap and map: NPCs and what they offer, quest entrances.
      if (req.method==='GET' && url.pathname==='/api/landmarks') {
        const session=getSession(sessionParam()),map=maps.get(session.state.mapId);
        const servicesOf=n=>{const d=npcDef(n.npc);if(!d)return null;
          // shop: sells (or buys) for gold; trade: only swaps one item for another (quest trades).
          const offers=(d.offers??[]).filter(o=>o.giveObjectId>0),gold=o=>o.takeObjectId===bankEngine.money||o.giveObjectId===bankEngine.money;
          const services=[offers.some(gold)&&'shop',offers.length&&!offers.some(gold)&&'trade',d.flags&4&&'sell',d.flags&1&&'bank',d.flags&2&&'repair'].filter(Boolean);
          return {x:n.x,y:n.y,name:d.name,services};};
        // The NPC marks change only with the map or the NPCs (an edit replaces those objects): kept
        // per map, not worked out again (a scan of every tile of the overworld) on each map change.
        let cached=landmarkCache.get(map?.id);
        if(!cached||cached.map!==map||cached.catalog!==npcCatalog.npcs||cached.maps!==mapsVersion()){
          const npcs=(map?.npcs??[]).map(servicesOf).filter(Boolean);
          // One warp away: what the NPCs behind each warp tile offer (a bank inside a building),
          // marked at the warp (one mark per map it leads to, at its first warp tile).
          const behind=new Map();
          for(const t of map?.tiles??[]){if(!t||t.att!==2)continue;const to=t.attData[0]*256+t.attData[1];if(to===map.id||behind.has(to))continue;
            const inside=maps.get(to);if(!inside)continue;
            const offers=(inside.npcs??[]).map(servicesOf).filter(n=>n?.services.length);
            if(offers.length)behind.set(to,{x:t.x,y:t.y,via:inside.name,name:offers.map(n=>n.name).join(', '),services:[...new Set(offers.flatMap(n=>n.services))]});}
          cached={map,catalog:npcCatalog.npcs,maps:mapsVersion(),npcs:[...npcs,...behind.values()]};landmarkCache.set(map?.id,cached);
        }
        const npcs=cached.npcs;
        const questStarts=[];
        // One mark per quest not yet completed: its first Quest tile on this map.
        const done=new Set(session.quests?.completed??[]);
        for(const q of quests){if(done.has(q.id))continue;const t=(questRoutes.targets.get(q.id)??[]).find(t=>t.mapId===map?.id);if(t)questStarts.push({x:t.x,y:t.y,quest:q.id,name:q.name,minLevel:q.minLevel});}
        return json(200,{mapId:map?.id??0,npcs,quests:questStarts});
      }
      // Click to walk (minimap and map window): the way to a tile with the quest guides' router
      // (doors, warps, map edges), [[map, x, y], ...] with the next step first; null: no way.
      if (req.method==='GET' && url.pathname==='/api/walk-route') {
        const session=getSession(sessionParam()),s=session.state,map=maps.get(s.mapId);
        const x=Number(url.searchParams.get('x')),y=Number(url.searchParams.get('y'));
        if(!map||!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=map.width||y>=map.height)throw new HttpError(400,'Invalid place.');
        const keys=[...new Set((session.inventory?.items??[]).map(i=>i.objectId))];
        // A long search runs in slices (the server keeps serving everyone meanwhile); one at a
        // time per player, at most one a second.
        const now=Date.now();if(session.walkRouting||now-(session.walkRoutedAt??0)<1000)throw new HttpError(429,'Still working out the last way; try again in a moment.');
        session.walkRouting=true;session.walkRoutedAt=now;
        let found;try{found=await questRoutes.detailAsync({mapId:s.mapId,x:s.x,y:s.y},0,{keys,ends:[{mapId:s.mapId,x,y}],limit:600000,rounds:4,replan:false});}finally{session.walkRouting=false;}
        // Walking does what stepping does: plates and lever tiles on the way open their gates
        // as the walker crosses them. A way that needs more (picking up a key, clicking
        // something, a key door without its key) is not walked: the reply says why.
        // (A key door needs its key used on it, so it isn't walked through either.)
        const walkable=n=>['edge','warp','script'].includes(n.kind)||(n.kind==='key'&&['plate','lever','script'].includes(n.from))||(n.kind==='locked'&&n.opens);
        const needsHands=n=>!walkable(n);
        if(found?.end&&found.notes.some(needsHands))return json(200,{path:null,reason:'The way there needs keys found or doors opened on the way: follow a quest guide, or walk on yourself.'});
        return json(200,{path:found?.end?found.path:null});
      }
      if (req.method==='GET' && ['/api/state','/api/shop','/api/bank'].includes(url.pathname)) {
        const id=sessionParam();
        const session=getSession(id);
        const map=maps.get(session.state.mapId);
        if(url.pathname==='/api/bank')return json(200,{bank:bankEngine.describe(session,map)});
        if(url.pathname==='/api/shop')return json(200,{shop:shops.describe(map)});
        return json(200,snapshot(id,session));
      }
      // A one-time ticket (60 s) for opening the event stream without the session in the address.
      if (req.method==='POST' && url.pathname==='/api/stream-ticket') {
        const data=await body(req);if(Object.keys(data).some(k=>k!=='sessionId'))throw new HttpError(400,'Invalid ticket request.');
        getSession(data.sessionId);
        const now=Date.now();if(streamTickets.size>4096)for(const [k,t] of streamTickets)if(t.expires<now)streamTickets.delete(k);
        if(streamTickets.size>8192)throw new HttpError(503,'Too many connections are opening. Try again.');
        const ticket=randomUUID();streamTickets.set(ticket,{id:data.sessionId,expires:now+60000});
        return json(200,{ticket});
      }
      if (req.method==='POST' && url.pathname==='/api/account') {
        if(req.headers.origin){let host;try{host=new URL(req.headers.origin).host;}catch{throw new HttpError(403,'Invalid origin.');}if(host!==req.headers.host)throw new HttpError(403,'Cross-origin requests are not permitted.');}
        const data=await body(req);
        const fields=data.action==='email'?['action','sessionId','password','email']:data.action==='recover'?['action','username']:data.action==='reset'?['action','username','token','newPassword']:data.action==='password'?['action','sessionId','currentPassword','newPassword']:data.action==='logout'?['action','sessionId']:data.action==='delete'?['action','sessionId','password']:data.action==='register'?['action','username','password','email']:['action','username','password'];
        if(Object.keys(data).some(k=>!fields.includes(k)))throw new HttpError(400,'Unsupported account fields.');
        if(data.action==='password'){
          const s=getSession(data.sessionId);
          if(!s.accountUsername)throw new HttpError(409,'Attach this traveler to an account before changing its password.');
          {const err=sharedAccounts.validatePassword(data.currentPassword)?'Current password is incorrect.':sharedAccounts.validateNewPassword(data.newPassword);if(err)throw new HttpError(400,err);}
          // Changing the password logs every session out: leave the game properly first.
          const holder=sharedAccounts.accounts.get(s.accountUsername);
          if(holder&&sharedAccounts.verifyPassword(data.currentPassword,holder.passwordHash))for(const id of [...(holder.activeSessions??[])])try{leaveGame(id);}catch(error){console.error(error);}
          const changed=commit(null,()=>{
            const result=sharedAccounts.changePassword(data.sessionId,data.currentPassword,data.newPassword);if(!result.ok)throw new HttpError(401,result.message);
            for(const id of result.revoked){
              const player=sessions.get(id);if(player){const slot=liveRuntime.clients.get(id)?.slot;if(slot)combatEngine.disconnect(player,slot);sharedAccounts.accounts.get(player.accountUsername).player=structuredClone(stripRuntime(player));sessions.delete(id);}
            }
            return result;
          },null,{scope:'all'});
          for(const id of changed.revoked)liveRuntime.evict(id);
          return json(200,{ok:true,message:'Password changed. Log in again with the new password.'});
        }
        // Deleting an account was removed from the web port (accounts are kept).
        if(data.action==='delete')throw new HttpError(400,'Accounts cannot be deleted.');
        if(data.action==='logout'){
          const s=getSession(data.sessionId);
          leaveGame(data.sessionId);
          commit(null,()=>{const slot=liveRuntime.clients.get(data.sessionId)?.slot;if(slot)combatEngine.disconnect(s,slot);const acc=sharedAccounts.accounts.get(s.accountUsername);if(acc)acc.player=structuredClone(stripRuntime(s));sharedAccounts.logout(data.sessionId);sessions.delete(data.sessionId);},null,{scope:'all'});
          liveRuntime.evict(data.sessionId);return json(200,{ok:true,message:'Logged out.'});
        }
        // The recovery email (optional, a web-port addition): set, change or remove ('') with the
        // current password. It is never shown to anyone but the account.
        if(data.action==='email'){
          const s=getSession(data.sessionId);if(!s.accountUsername)throw new HttpError(409,'Log in first.');
          if(typeof data.password!=='string'||typeof data.email!=='string')throw new HttpError(400,'Password and email required.');
          const r=commit(null,()=>{const r=sharedAccounts.setEmail(data.sessionId,data.password,data.email.trim());if(!r.ok)throw new HttpError(r.message.startsWith('Password')?401:400,r.message);return r;},null,{scope:'all'});
          return json(200,{ok:true,email:r.email,message:r.email?'Recovery email saved.':'Recovery email removed.'});
        }
        // Forgotten password: a one-time link (an hour) to the account's email. The reply is the
        // same whether or not the account or its email exists; limited to 5 an hour per address and
        // one every 5 minutes per account. The mail goes after the reply (no timing tell).
        if(data.action==='recover'){
          const reply={ok:true,message:'If that account has a recovery email, a reset link is on its way. It works for one hour.'};
          if(typeof data.username!=='string'||data.username.length>15)throw new HttpError(400,'Enter your account name.');
          const ip=clientIp(req),now=Date.now(),asked=(recoveries.get(ip)??[]).filter(t=>now-t<3600000),acct=`user:${data.username.toLowerCase()}`;
          if(asked.length>=5)throw new HttpError(429,'Too many reset requests from this address. Try again later.');
          asked.push(now);recoveries.set(ip,asked);if(recoveries.size>10000)for(const [k,v] of recoveries)if(Array.isArray(v)?v.every(t=>now-t>=3600000):now-v>=300000)recoveries.delete(k);
          if(now-(recoveries.get(acct)??0)<300000)return json(200,reply);
          recoveries.set(acct,now);
          const request=commit(null,()=>sharedAccounts.requestReset(data.username),null,{scope:'all'});
          if(request){
            const link=`${PUBLIC_URL}/?reset=${encodeURIComponent(request.token)}&user=${encodeURIComponent(request.username)}`;
            setImmediate(()=>sendMail({to:request.email,subject:'Odyssey Classic: reset your password',
              text:`Hello ${request.username},\n\nSomeone (hopefully you) asked to reset the password for your Odyssey Classic account.\nOpen this link within an hour to choose a new one:\n\n${link}\n\nIf you didn't ask for this, ignore this email: your password stays as it is.\n`})
              .then(sent=>{if(!sent)console.error(`Password reset for ${request.username}: mail could not be sent (no working sendmail).`);}));
          }
          return json(200,reply);
        }
        // A new password with the emailed link; every session of the account is signed out.
        if(data.action==='reset'){
          {const err=sharedAccounts.validateNewPassword(data.newPassword);if(err)throw new HttpError(400,err);}
          const holder=typeof data.username==='string'?sharedAccounts.accounts.get(data.username.toLowerCase()):null;
          const before=[...(holder?.activeSessions??[])];
          const r=commit(null,()=>{
            const r=sharedAccounts.resetPassword(data.username,data.token,data.newPassword);if(!r.ok)throw new HttpError(400,r.message);
            for(const id of r.revoked){const player=sessions.get(id);if(player){const slot=liveRuntime.clients.get(id)?.slot;if(slot)combatEngine.disconnect(player,slot);sharedAccounts.accounts.get(player.accountUsername).player=structuredClone(stripRuntime(player));sessions.delete(id);}}
            return r;
          },null,{scope:'all'});
          for(const id of before)if(r.revoked.includes(id))liveRuntime.evict(id);
          return json(200,{ok:true,message:'Password changed. Log in with your new password.'});
        }
        if(!['register','login'].includes(data.action))throw new HttpError(400,'Invalid account action.');
        if(typeof data.username!=='string'||typeof data.password!=='string')throw new HttpError(400,'Username and password required.');
        if(data.action==='register'){
          // New accounts are limited to 5 an hour per address: there are at most 10,000 accounts,
          // and each costs a password hash, so unlimited sign-ups could fill them or tie up the server.
          // (Not for the machine itself when it is not behind a proxy: a local server and the tests
          // see only loopback. Behind one, loopback is the proxy itself and is limited like anyone.)
          const ip=clientIp(req),now=Date.now(),made=(registrations.get(ip)??[]).filter(t=>now-t<3600000);
          if(made.length>=5&&(trustProxy||!['127.0.0.1','::1'].includes(ip)))throw new HttpError(429,'Too many new accounts from this address. Try again later.');
          if(!sharedAccounts.validatePassword(data.password))await sharedAccounts.prehash(data.password); // hashed on the thread pool
          const result=commit(null,()=>{
            const created=sharedAccounts.create(data.username,data.password,data.email??'');if(!created.ok)throw new HttpError(400,created.message);
            return {username:created.account.username};
          },null,{scope:'all'});
          made.push(now);registrations.set(ip,made);
          if(registrations.size>10000)for(const [k,list] of registrations)if(list.every(t=>now-t>=3600000))registrations.delete(k);
          return json(201,{ok:true,...result,message:'Account created. You may now log in.'});
        }
        // Failed sign-ins: 5 a minute for one account from one address, 20 a minute from one address,
        // then that pair or address waits a minute. Failures on an account from everywhere only slow
        // its sign-ins down (up to 3 s each), never lock it: anyone could otherwise keep a player out
        // just by knowing their name.
        const now=Date.now(),user=String(data.username).toLowerCase(),ip=clientIp(req);
        const throttleKeys=[[`pair:${user}|${ip}`,5],[`ip:${ip}`,20]],userKey=`user:${user}`;
        if(throttleKeys.some(([k])=>(loginFailures.get(k)?.until??0)>now))throw new HttpError(429,'Too many failed sign-ins. Wait a minute and try again.');
        const userFails=loginFailures.get(userKey),slow=userFails&&now-userFails.first<=60000?Math.min(3000,250*Math.max(0,userFails.count-5)):0;
        if(slow)await new Promise(r=>setTimeout(r,slow));
        const existingAccount=sharedAccounts.accounts.get(user);
        // The password is checked on the thread pool first; the checks below then find it ready.
        // A name with no account costs the same hash (its answer time doesn't tell names apart).
        if(existingAccount)await sharedAccounts.preverify(data.password,existingAccount.passwordHash);else await sharedAccounts.verifyNothing(data.password);
        if(!existingAccount||sharedAccounts.validatePassword(data.password)||!sharedAccounts.verifyPassword(data.password,existingAccount.passwordHash)){
          for(const [k,limit] of [...throttleKeys,[userKey,Infinity]]){const r=loginFailures.get(k),rec=!r||now-r.first>60000?{count:0,first:now,until:0}:r;if(++rec.count>=limit)rec.until=now+60000;loginFailures.set(k,rec);}
          if(loginFailures.size>10000)for(const [k,r] of loginFailures)if(now-r.first>60000&&r.until<now)loginFailures.delete(k);
          throw new HttpError(401,'Invalid username or password.');
        }
        loginFailures.delete(throttleKeys[0][0]);
        // An original-game (upper-cased) hash is replaced at this sign-in: made on the thread pool.
        if(sharedAccounts.isLegacyHash(existingAccount.passwordHash))await sharedAccounts.prehash(data.password);
        const revoked=[...(sharedAccounts.getByUsername(data.username)?.activeSessions??[])];
        // Logging in again while online (the password was verified above): the old
        // session leaves the game first (PARTGAME, "has left the game!"), then its
        // state is kept for the new one.
        for(const sid of revoked)try{leaveGame(sid);}catch(error){console.error(error);}
        const result=commit(null,()=>{
          const login=sharedAccounts.login(data.username,data.password);if(!login.ok)throw new HttpError(401,login.message);
          // Disconnect hooks run only after credentials are verified, inside rollback.
          for(const sid of revoked){const s=sessions.get(sid);if(s){const slot=liveRuntime.clients.get(sid)?.slot;if(slot)combatEngine.disconnect(s,slot);sharedAccounts.accounts.get(s.accountUsername).player=structuredClone(stripRuntime(s));}}
          if(sessions.size-revoked.length>=MAX_SESSIONS)throw new HttpError(503,'Session limit reached.');
          const saved=sharedAccounts.getByUsername(data.username).player;
          // A new session starts where the original did: map 1 (5,5), now a block of the overworld.
          const origin=legacy[1]??{map:1,x:0,y:0};
          const session=saved?structuredClone(saved):{state:world.createState(origin.map,origin.x+5,origin.y+5),inventory:inventoryEngine.createState(),bank:bankEngine.createState()};
          const account=sharedAccounts.accounts.get(data.username.toLowerCase());
          // ODYSSEY_ADMINS bootstraps staff access (Accounts.Access in the original database).
          const granted=admins[account.username.toLowerCase()];if(Number.isInteger(granted))account.access=granted;
          if(account.ban&&account.ban.until>Date.now())throw new HttpError(403,`You are banned until ${new Date(account.ban.until).toUTCString()}${account.ban.reason?`: ${account.ban.reason}`:''}.`);
          session.accountUsername=data.username.toLowerCase();session.user=account.username;session.touched=Date.now();session.lastMove=0;session.access=account.access??0;
          if(session.character)charactersEngine.apply(session);
          for(const sid of revoked)sessions.delete(sid);
          sessions.set(login.sessionId,session);return {sessionId:login.sessionId};
        },null,{scope:'all'});
        for(const sid of revoked)liveRuntime.evict(sid);
        return json(200,{ok:true,sessionId:result.sessionId,message:'Login successful.'});
      }
      // ---- /inspector staff editors (original map/object/monster/NPC/magic/affix/hall editors) ----
      if(url.pathname.startsWith('/api/inspector/')){
        const post=req.method==='POST';
        if(post&&req.headers.origin){let host;try{host=new URL(req.headers.origin).host;}catch{throw new HttpError(403,'Invalid origin.');}if(host!==req.headers.host)throw new HttpError(403,'Cross-origin requests are not permitted.');}
        // A map save carries the chunks that changed (a large map's edit can be several MB).
        // A map save can be several MB, but only staff named in the X-Session-Id header (checked
        // before the body is read) may send that much; anyone else is held to 512 KB.
        const knownStaff=()=>{const s=sessions.get(req.headers['x-session-id']);return (s?.access??0)>=1;};
        const data=post?await body(req,url.pathname==='/api/inspector/save'&&knownStaff()?16*1024*1024:524288):{...Object.fromEntries(url.searchParams),sessionId:sessionParam()};
        busy(`inspector ${req.method} ${url.pathname}`);
        if(post&&req.headers['x-session-id']&&data.sessionId!==req.headers['x-session-id'])throw new HttpError(400,'Session mismatch.');
        const staff=getSession(data.sessionId);
        if((staff.access??0)<1)throw new HttpError(403,'The inspector is for staff accounts (access level 1 or higher).');
        const route=url.pathname.slice('/api/inspector/'.length);
        // Saving, as in the original: maps with access 1 (Upload Map); objects, monsters, NPCs,
        // guild halls and magic with access 2 (Save Object/Monster, Upload NPC/Hall Data, Save
        // Magic). Quests (a port addition) also need 2, like scripts. Viewing needs 1.
        const canEdit=kind=>{const need=kind==='maps'?1:2;if((staff.access??0)<need)throw new HttpError(403,`Saving ${kind} needs access level ${need} or higher.`);};
        if(route==='content'&&!post)return json(200,inspectorContent(staff));
        // The staff dashboard: who is online and where, and the recent errors, deaths and items.
        // Reports: the list (newest first) and setting a report's status and note.
        if(route==='reports'&&!post)return json(200,{reports:reports.list(),open:reports.open()});
        if(route==='reports'&&post){
          if(Object.keys(data).some(k=>!['sessionId','id','status','note'].includes(k))||typeof data.id!=='string')throw new HttpError(400,'Invalid report change.');
          const r=reports.update(data.id,{status:data.status,note:data.note},staff.name||staff.accountUsername);if(!r.ok)throw new HttpError(400,r.message);
          return json(200,{ok:true,report:r.report,open:reports.open()});
        }
        if(route==='dashboard'&&!post){
          const online=Object.entries(liveRuntime.players()).map(([slot,s])=>({slot:Number(slot),name:s.name,account:s.accountUsername,access:s.access??0,level:s.inventory?.level??0,
            map:s.state.mapId,mapName:maps.get(s.state.mapId)?.name??'',x:s.state.x,y:s.state.y,hp:s.state.hp,maxHp:s.state.maxHp,dead:!!s.death}));
          return json(200,{online,errors:staffLog.errors,deaths:staffLog.deaths,items:staffLog.items,backups:backupList(),openReports:reports.open(),perf:perf.report()});
        }
        // Backup now (access 2+): the world saved, then the save files copied to backups/manual-<time>.
        if(route==='backup'&&post){
          if((staff.access??0)<2)throw new HttpError(403,'Backups need access level 2 or higher.');
          if(!saveFile)throw new HttpError(400,'This server has no save file.');
          await saveWorldNow?.();
          const dir=path.join(path.dirname(saveFile),'backups',`manual-${new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z')}`);
          mkdirSync(dir,{recursive:true,mode:0o700});const base=path.basename(saveFile,'.json');
          const files=readdirSync(path.dirname(saveFile)).filter(f=>f.startsWith(base)&&f.endsWith('.json'));for(const f of files)copyFileSync(path.join(path.dirname(saveFile),f),path.join(dir,f));
          console.log(`[god] ${staff.name??staff.user} backed up the save (${files.length} files) to ${dir}`);
          return json(200,{ok:true,message:`Backed up ${files.length} files to ${path.basename(dir)}.`,backups:backupList()});
        }
        // The map in its compact stored form (12x12 chunks of packed tiles).
        // Where an object or monster is used (game/editor/usage.mjs), from the live data.
        if(route==='usage'&&!post){
          const id=Number(data.id);if(!['objects','monsters','npcs'].includes(data.kind)||!Number.isInteger(id)||id<1||id>65535)throw new HttpError(400,'Invalid usage request.');
          const used=data.kind==='objects'
            ?objectUsage(id,{maps,npcs:npcCatalog.npcs,monsters:monsterCatalog.monsters,objects:catalog.objects,rows:scriptRuntime.rows})
            :data.kind==='npcs'?npcUsage(id,{maps}):monsterUsage(id,{maps,rows:scriptRuntime.rows});
          return json(200,{used});
        }
        // Whether a map can be reached from the main world, and the ways into it.
        if(route==='reach'&&!post){
          const id=Number(data.id);if(!Number.isInteger(id)||!maps.has(id))throw new HttpError(404,'No such map.');
          const work=worldReach(),done=await Promise.race([work,new Promise(r=>setTimeout(()=>r(null),8000).unref?.())]);
          if(!done)return json(202,{pending:true});
          return json(200,reachOf(id,done));
        }
        if(route==='map'&&!post){
          const id=Number(data.id),map=maps.get(id);
          if(!map){const to=maps.retiredTo(id);throw new HttpError(404,to?`Map ${id} was merged into map ${to.map} (its block starts at ${to.x}, ${to.y}).`:'No such map.');}
          // New zones and areas take ids above MaxMaps that no map uses yet.
          let zone=3000,area=3000;for(const m of maps.values()){for(const z of m.zones??[])zone=Math.max(zone,z.id);for(const a of m.spawns??[])area=Math.max(area,a.id);}
          return json(200,{map:packMap(map),stored:maps.stored(id),edited:Object.hasOwn(contentEdits.maps,String(id)),deleted:contentEdits.maps[id]?.deleted===true?{name:contentEdits.maps[id].name??''}:null,original:!!originalRecord('maps',id),free:{zone:zone+1,area:area+1}});
        }
        if(route==='script'&&!post){
          const name=String(data.name??'').toUpperCase(),source=scriptSource(name);if(source===null)throw new HttpError(404,'No such script.');
          return json(200,{name,source,edited:Object.hasOwn(contentEdits.scripts,name),original:originalScripts.has(name)});
        }
        // Syntax and compile check (the original client compiled with MBSC before upload).
        if(route==='script-check'&&post){
          if(typeof data.source!=='string')throw new HttpError(400,'Script source required.');
          return json(200,checkScript(data.source,{name:String(data.name??'script'),...scriptCheckOptions()}));
        }
        // modProcess.bas Case 60 Change Script: access 2+, an empty script deletes it.
        if((route==='script-save'||route==='script-revert')&&post){
          if((staff.access??0)<2)throw new HttpError(403,'Editing scripts needs access level 2 (God) or higher.');
          const name=String(data.name??'');if(!SCRIPT_NAME.test(name))throw new HttpError(400,'Script names are 1–25 letters, digits or underscores.');
          const key=name.toUpperCase(),before=contentEdits.scripts[key];
          let edit;
          if(route==='script-revert'){if(before===undefined)throw new HttpError(400,'That script has no edits to revert.');edit=undefined;}
          else{
            if(typeof data.source!=='string'||data.source.length>MAX_SCRIPT_SOURCE)throw new HttpError(400,'Script source required (up to 65536 characters).');
            const source=data.source.replace(/\r\n?/g,'\r\n');
            if(!source.trim())edit=originalScripts.has(key)?{name:key,deleted:true}:undefined;
            else{
              const check=checkScript(source,{name:key,...scriptCheckOptions()});
              if(!check.ok)return json(400,{error:`${check.errors.length} error(s): the script was not saved.`,errors:check.errors});
              edit=originalScripts.get(key)?.source===source?undefined:{name:key,source};
            }
          }
          if(edit===undefined)delete contentEdits.scripts[key];else contentEdits.scripts[key]=edit;
          try{contentStore.save();}catch(error){if(before===undefined)delete contentEdits.scripts[key];else contentEdits.scripts[key]=before;throw error;}
          applyScript(key,edit);perf.timed('quest index after script save',()=>questRoutes.scriptChanged(key));guideChanged();itemSourceCache=null;rewardCache=null;
          console.log(`[god] ${staff.name??staff.user} (${route==='script-revert'?'Revert':'Change'} Script) ${key}`);
          const exists=scriptRuntime.rows.has(key);
          return json(200,{ok:true,name:key,exists,edited:edit!==undefined,original:originalScripts.has(key),source:exists?scriptSource(key):'',
            message:route==='script-revert'?(exists?'Reverted to the original script.':'Script removed.'):!exists?'Script deleted.':'Script saved. It runs from now on.'});
        }
        // World.Flag(0–255) (modScript.bas GetFlag/SetFlag): one server-wide table
        // the scripts share. Staff view it; access 2+ edit it (the original staff
        // COMMAND3 script had setsflag/getsflag for the same thing).
        if(route==='flags'&&!post){
          const reads={},writes={},computed=[];
          for(const [name,row] of scriptRuntime.rows){
            const source=row.source??'';let dynamic=false;
            for(const [re,into] of [[/\bGetFlag\s*\(\s*([^),]*)\)/gi,reads],[/\bSetFlag\s*\(\s*([^,)]*),/gi,writes]])
              for(const m of source.matchAll(re)){const a=m[1].trim();if(/^\d+$/.test(a)&&Number(a)<=255)(into[a]??=new Set()).add(name);else dynamic=true;}
            if(dynamic)computed.push(name);
          }
          const sets=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,[...v].sort()]));
          return json(200,{flags:Array.from({length:256},(_,i)=>combatEngine.scriptFlags?.[i]??0),reads:sets(reads),writes:sets(writes),computed:computed.sort(),editable:(staff.access??0)>=2});
        }
        if(route==='flag-set'&&post){
          if((staff.access??0)<2)throw new HttpError(403,'Editing world flags needs access level 2 (God) or higher.');
          if(Object.keys(data).some(k=>!['sessionId','index','value'].includes(k))||!Number.isInteger(data.index)||data.index<0||data.index>255||!Number.isInteger(data.value)||data.value<-2147483648||data.value>2147483647)
            throw new HttpError(400,'World flags are numbered 0–255 and hold a whole number (−2147483648 to 2147483647).');
          const before=combatEngine.scriptFlags[data.index]??0;
          if(data.value===0)delete combatEngine.scriptFlags[data.index];else combatEngine.scriptFlags[data.index]=data.value;
          saveWorldNow();
          console.log(`[god] ${staff.name??staff.user} (Set World Flag) ${data.index}: ${before} -> ${data.value}`);
          return json(200,{ok:true,index:data.index,value:data.value,message:`World flag ${data.index} is now ${data.value}.`});
        }
        // World options (frmOptions "Odyssey Server Options"): staff view them;
        // access 3+ change them (the same level as /god motd).
        if(route==='world'&&!post)return json(200,{fields:WORLD_FIELDS,groups:WORLD_GROUPS,options:worldOptions,defaults:worldDefaults,edited:Object.keys(contentEdits.world),editable:(staff.access??0)>=3});
        if((route==='world-save'||route==='world-revert')&&post){
          if((staff.access??0)<3)throw new HttpError(403,'Changing the world options needs access level 3 or higher.');
          let next;
          if(route==='world-revert')next=structuredClone(worldDefaults);
          else{
            if(Object.keys(data).some(k=>!['sessionId','options'].includes(k)))throw new HttpError(400,'Send the full options object.');
            const r=validateWorldOptions(data.options,{objects:inventoryEngine.objects});
            if(!r.ok)return json(400,{error:`${r.errors.length} problem(s): the options were not saved.`,errors:r.errors});
            next=r.options;
          }
          saveWorldOptions(next);
          console.log(`[god] ${staff.name??staff.user} (${route==='world-revert'?'Revert':'Change'} Server Options)`);
          return json(200,{ok:true,options:worldOptions,edited:Object.keys(contentEdits.world),message:route==='world-revert'?'World options are back to the original values.':'World options saved and applied.'});
        }
        if(route==='new'&&post){
          if(!KINDS.includes(data.kind))throw new HttpError(400,'Unknown content kind.');
          if(data.kind==='maps'){const id=Array.from({length:3000},(_,i)=>i+1).find(n=>!maps.stored(n)&&maps.valid(n)&&contentEdits.maps[n]?.deleted!==true);return json(200,{record:blankWorldMap(id)});}
          if(data.kind==='quests')return json(200,{record:blankQuest(Math.max(0,...quests.map(q=>q.id))+1)});
          const list=contentList(data.kind),key=data.kind==='magic'||data.kind==='prefix'||data.kind==='suffix'?'Number':'id';
          const id=Math.max(0,...list.map(r=>r[key]))+1;
          return json(200,{record:blankLike(list[0],{[key]:id})});
        }
        if(route==='save'&&post){
          if(Object.keys(data).some(k=>!['sessionId','kind','id','record'].includes(k))||!KINDS.includes(data.kind)||!Number.isInteger(data.id)||data.id<1||data.id>65535)throw new HttpError(400,'Invalid save request.');
          canEdit(data.kind);
          let saved;
          try{saved=saveContent(data.kind,data.id,data.record);}catch(error){if(error.invalid)throw new HttpError(400,error.message);throw error;}
          const {record,applied}=saved;
          console.log(`Inspector: ${staff.name??staff.user} saved ${data.kind} ${data.id}`);busy(`after saving ${data.kind} ${data.id}`);
          return json(200,{ok:true,record:data.kind==='maps'?{...record,chunks:undefined}:record,applied,message:applied==='live'?'Saved and applied to the live world.':'Saved. Takes effect when the server restarts.'});
        }
        // Delete a map: its number becomes blank (as in the original, every number 1-3000
        // is a map; players there stand on a blank map until warped). Reverting it
        // restores the original. A map made in the inspector is simply removed (revert).
        if(route==='delete'&&post){
          const id=data.id;
          if(Object.keys(data).some(k=>!['sessionId','kind','id'].includes(k)))throw new HttpError(400,'Invalid delete request.');
          canEdit(data.kind);
          // An NPC: its definition goes, and every map's placements of it (saved as map edits).
          if(data.kind==='npcs'){
            const def=npcCatalog.npcs.find(n=>n.id===id);if(!Number.isInteger(id)||!def)throw new HttpError(400,'No such NPC.');
            const placed=[...maps].filter(([,m])=>(m.npcs??[]).some(n=>n.npc===id)).map(([mid])=>mid);
            for(const mid of placed){const r=packMap(maps.get(mid));saveContent('maps',mid,{...r,npcs:(r.npcs??[]).filter(n=>n.npc!==id),chunks:[]});}
            const before=contentEdits.npcs[id];contentEdits.npcs[id]={deleted:true,name:def.name??''};
            try{contentStore.save();}catch(error){if(before===undefined)delete contentEdits.npcs[id];else contentEdits.npcs[id]=before;throw error;}
            applyContent('npcs',id,null);if(liveRuntime){liveRuntime.revision++;liveRuntime.publish();}
            console.log(`Inspector: ${staff.name??staff.user} deleted NPC ${id} (${def.name})${placed.length?`, placed on map(s) ${placed.join(', ')}`:''}`);
            return json(200,{ok:true,message:`NPC ${id} (${def.name}) deleted${placed.length?`, and taken off map${placed.length>1?'s':''} ${placed.join(', ')}`:''}.`});
          }
          if(data.kind!=='maps'||!Number.isInteger(id)||!maps.stored(id))throw new HttpError(400,'Only a saved map can be deleted.');
          if(!originalRecord('maps',id))throw new HttpError(400,'This map was made in the inspector: use Delete (revert) to remove it.');
          const name=maps.get(id).name??'',before=contentEdits.maps[id];
          contentEdits.maps[id]={deleted:true,name};
          try{contentStore.save();}catch(error){if(before===undefined)delete contentEdits.maps[id];else contentEdits.maps[id]=before;throw error;}
          maps.delete(id);const at=index.findIndex(e=>e.id===id);if(at>=0)index.splice(at,1);
          mapVersions.delete(id);if(liveRuntime){liveRuntime.revision++;liveRuntime.publish();}
          console.log(`Inspector: ${staff.name??staff.user} deleted map ${id} (${name})`);
          return json(200,{ok:true,message:`Map ${id} deleted; its number is blank. Revert it to bring the original back.`});
        }
        if(route==='revert'&&post){
          if(KINDS.includes(data.kind))canEdit(data.kind);
          if(!KINDS.includes(data.kind)||!Number.isInteger(data.id)||!Object.hasOwn(contentEdits[data.kind],String(data.id)))throw new HttpError(400,'That record has no edits to revert.');
          const before=contentEdits[data.kind][data.id];delete contentEdits[data.kind][data.id];
          try{contentStore.save();}catch(error){contentEdits[data.kind][data.id]=before;throw error;}
          const original=originalRecord(data.kind,data.id);
          let applied=original?applyContent(data.kind,data.id,original):'restart';
          // A quest made in the inspector has no original: reverting deletes it.
          if(!original&&data.kind==='quests')applied=applyContent('quests',data.id,null);
          // A map made in the inspector has no original: its number becomes a blank map again.
          if(!original&&data.kind==='maps'){
            maps.delete(data.id);const at=index.findIndex(e=>e.id===data.id);if(at>=0)index.splice(at,1);
            mapVersions.delete(data.id);if(liveRuntime){liveRuntime.revision++;liveRuntime.publish();}applied='live';
          }
          return json(200,{ok:true,record:data.kind==='maps'&&original?{...original,chunks:undefined}:original,applied,message:'Reverted to the original data.'+(applied==='live'?'':' Takes effect when the server restarts.')});
        }
        throw new HttpError(404,'Unknown inspector request.');
      }
      if (req.method==='POST' && ['/api/quests','/api/report','/api/bounties','/api/move','/api/jump','/api/inventory','/api/pickup','/api/trade','/api/bank','/api/character','/api/identity','/api/description','/api/look','/api/tell','/api/chat','/api/appearance','/api/combat','/api/command','/api/cast','/api/skill','/api/click','/api/repair','/api/sell','/api/guild','/api/god','/api/info','/api/npc','/api/party','/api/prefs'].includes(url.pathname)) {
        if (req.headers.origin) {
          let host;
          try { host=new URL(req.headers.origin).host; } catch { throw new HttpError(403,'Invalid origin.'); }
          if (host!==req.headers.host) throw new HttpError(403,'Cross-origin requests are not permitted.');
        }
        const data=await body(req);
        const session=getSession(data.sessionId);
        const commandId=++commandSerial;let executed=false;
        const execute=(mutate,options)=>{const result=commit(data.sessionId,mutate,commandId,options);executed=true;return result;};
        function reply(result={}){
          if(!executed)execute(()=>result);
          // An NPC click's menu (world merge) rides on the ack: it is for the clicking player only.
          return json(200,{type:'ack',ok:result?.ok!==false,event:result?.event??'ack',...(result?.npcMenu?{npcMenu:result.npcMenu}:{}),...(result?.npcLine?{npcLine:result.npcLine}:{}),...(result?.inspection?{inspection:result.inspection}:{}),commandId,revision:Math.max(revision,liveRuntime.revision),worldEpoch});
        }
        if(!['/api/character','/api/identity','/api/appearance','/api/jump'].includes(url.pathname)&&!liveRuntime.clients.has(data.sessionId))throw new HttpError(409,'Refresh/reconnect to join the live world before gameplay.');
        // Requests per player: 40 a second on average with bursts of up to 120 (play stays far
        // below; staff running through walls moves about 25 times a second). A client sending
        // more is refused for a moment instead of tying up the server.
        {const now=Date.now(),b=requestBudget.get(data.sessionId)??{tokens:120,at:now};
          b.tokens=Math.min(120,b.tokens+(now-b.at)*0.04);b.at=now;
          if(b.tokens<1)throw new HttpError(429,'Too many requests. Slow down.');
          b.tokens-=1;requestBudget.set(data.sessionId,b);
          if(requestBudget.size>4096)for(const [k,v] of requestBudget)if(now-v.at>60000)requestBudget.delete(k);}
        if(url.pathname==='/api/repair') {
          if(Object.keys(data).some(k=>k!=='sessionId'))throw new HttpError(400,'Repair costs and owned items are server-selected.');
          const result=execute(()=>repairs.repairAll(session,placeOf(session)));
          return reply(result);
        }
        if(url.pathname==='/api/cast') {
          if(Object.keys(data).some(k=>!['sessionId','spellId'].includes(k)) || !Number.isInteger(data.spellId))throw new HttpError(400,'Only spellId is accepted; effects, targets and costs are server-owned.');
          // modProcess.bas Case 84: class bit + level, 450 ms cast timer, then spell<n>.
          return reply(execute(()=>{
            const d=spells.definitions.find(d=>d.Number===data.spellId),now=Date.now();
            if(!d||!spells.eligible(session,d))return {ok:false,event:'blocked',message:'You cannot cast that spell.'};
            if(session.state.hp<=0||session.death)return {ok:false,event:'blocked',message:'You are dead!'};
            if(now<=(session.spellState?.readyAt??0))return {ok:false,event:'cooldown',message:''};
            session.spellState={readyAt:now+450};
            const r=runLiveHook(session,`SPELL${data.spellId}`,[]);
            if(r.error)return withHook({ok:false,event:'blocked',message:`${d.Name} stopped with a script error; staff can see it in the server log.`},r);
            if(session.character)charactersEngine.apply(session);
            return withHook({ok:true,event:'cast',spellId:data.spellId},r);
          }));
        }
        if(url.pathname==='/api/click') {
          if(Object.keys(data).some(k=>!['sessionId','x','y'].includes(k))||![data.x,data.y].every(Number.isInteger))throw new HttpError(400,'Click a tile.');
          {const here=maps.get(session.state.mapId);if(!here||!inBounds(here,data.x,data.y)||!inSight(session.state.x,session.state.y,data.x,data.y))throw new HttpError(400,'Click a tile you can see.');}
          // frmMain picViewport_MouseDown (left button): what is on the tile, and
          // packet 91 (MAPCLICK<map>_<x>_<y>) on an attribute-12 tile.
          return reply(execute(()=>{
            const map=maps.get(session.state.mapId),{x,y}=data,lines=[];
            for(const [slot,s] of Object.entries(liveRuntime.players())){
              if(s===session||!s.name||s.state.mapId!==map.id||s.state.x!==x||s.state.y!==y||[9,25].includes(s.status))continue;
              const guild=guildService.lookup(s)?.guild;void slot;
              lines.push(guild?`You see ${s.name}, member of the guild "${guild.name}"!`:`You see ${s.name}!`);
            }
            // World merge: clicking an NPC's tile opens its menu when the player is within reach.
            const npc=(map.npcs??[]).find(n=>n.x===x&&n.y===y);
            if(npc){
              const def=npcCatalog.npcs.find(n=>n.id===npc.npc),near=npcNear(map,session.state.x,session.state.y);
              if(def&&near?.id===npc.id)return {ok:true,event:'npc',notices:[{text:`${def.name} says, "${def.greeting??''}"`,color:15}],npcMenu:{id:npc.id,name:def.name,greeting:def.greeting??'',talk:(def.sayings??[]).filter(t=>typeof t==='string'&&t.trim()).length,shop:(def.offers??[]).some(o=>o.giveObjectId>0),bank:!!(def.flags&1),repair:!!(def.flags&2),sell:!!(def.flags&4)}};
              if(def)return {ok:true,event:'look',notices:[{text:`${def.name} is too far away.`,color:7}]};
            }
            const monster=combatEngine.monsterOn(session,x,y);if(monster?.monsterId>0)lines.push(`You see a ${combatEngine.monsters.get(monster.monsterId)?.name??''}!`);
            const area=combatEngine.services.mapSlots.at(map.id,x,y);
            for(const item of area?combatEngine.shared.ground.list(area):[]){
              if(item.x!==x||item.y!==y)continue;
              const object=inventoryEngine.objects.get(item.objectId);if(!object)continue;
              const named=affixes.name(item,object);
              if([6,11].includes(object.type))lines.push(`You see ${item.value} ${object.name}!`);
              else if([1,2,3,4].includes(object.type))lines.push(`You see a ${named}!  Condition: ${object.flags&2?'Indestructible':durabilityText(item.value,object.data?.[0]??0)}`);
              else if(object.type===7)lines.push(`You see a ${named}!!`);
              else lines.push(`You see a ${object.name}!`);
            }
            const tile=tileAt(map,x,y);
            let result={ok:true,event:'look',notices:lines.map(text=>({text,color:7}))};
            if(tile&&(tile.att===12||tile.att2===12))return withHook(result,runLiveHook(session,`MAPCLICK${map.id}_${x}_${y}`,[]));
            if(!lines.length)result.notices.push({text:'You see nothing special.',color:7});
            return result;
          }));
        }
        if(url.pathname==='/api/skill') {
          if(Object.keys(data).some(k=>!['sessionId','skillId'].includes(k))||!Number.isInteger(data.skillId)||data.skillId<1||data.skillId>10)throw new HttpError(400,'Only skillId 1–10 is accepted; tiles, rolls and rewards are server-owned.');
          // modProcess.bas Case 78 → modSkills.bas ProcessSkillData (game/players/skills.mjs):
          // level-up line, then the script's own lines, then the catch/find line.
          return reply(execute(()=>{
            const {hook,after=[],...result}=skillsEngine.use(session,data.skillId,{runHook:(name,params)=>runLiveHook(session,name,params)});
            const merged=withHook(result,hook);
            return {...merged,notices:[...(merged.notices??[]),...after]};
          }));
        }
        if(url.pathname==='/api/command') {
          if(typeof data.command!=='string'||data.command.length>255||/[^\x20-\x7e]/.test(data.command))throw new HttpError(400,'Commands are 1–255 printable ASCII characters.');
          if(data.command.trim().toLowerCase()!=='/bank'){
            // Client sends unknown /commands as opcode 62; the COMMAND script decides (modProcess.bas Case 62).
            // /party is the party system's (it was the COMMAND script's, on player flags).
            const typed=data.command.trim().replace(/^\//,'').split(/\s+/);
            if(typed[0].toLowerCase()==='party')return reply(execute(()=>parties.command(session,typed.slice(1),rng)));
            // /quests: the Quests panel (the browser opens it) replaced the QuestLog script's list.
            if(typed[0].toLowerCase()==='quests')return reply({ok:true,event:'quests'});
            const words=KEYWORDS(data.command.trim().replace(/^\//,'')).slice(0,4);while(words.length<4)words.push('');
            return reply(execute(()=>{
              const r=runLiveHook(session,'COMMAND',words);
              if(r.error)return withHook({ok:false,event:'blocked',message:'That command’s script stopped with an error; staff can see it in the server log.'},r);
              return withHook(r.value===0?{ok:false,event:'blocked',message:'Invalid command.'}:{ok:true,event:'command'},r);
            }));
          }
          // Client frmMain.frm:3671-3679; server opcode56:2629-2640.
          // This opens an authorized view, never transfers money or items.
          const allowed=session.state.hp>0 && bankEngine.describe(session,placeOf(session))!==null;
          return reply({ok:allowed,event:allowed?'openBank':'blocked',message:allowed?'Bank vault opened.':'This is not a bank!'});
        }
        if (url.pathname==='/api/bank') {
          // Rearranging the vault (a web-port convenience): swap two slots, or move into an empty one.
          if(data.action==='moveItem'){
            if(![data.slot,data.to].every(n=>Number.isInteger(n)&&n>=1&&n<=30)||data.slot===data.to)throw new HttpError(400,'Invalid bank item slot.');
            return reply(execute(()=>bankEngine.move(session,placeOf(session),data.slot,data.to)));
          }
          if(data.action==='guildDeposit'||data.action==='guildWithdraw'){
            if(!Number.isInteger(data.slot)||data.slot<1||data.slot>(data.action==='guildDeposit'?20:30)||(Object.hasOwn(data,'amount')&&(!Number.isInteger(data.amount)||data.amount<1||data.amount>2147483647)))throw new HttpError(400,'Invalid guild vault request.');
            return reply(execute(()=>guildVaultAction(session,placeOf(session),{action:data.action,slot:data.slot,amount:data.amount})));
          }
          if(!['depositMoney','withdrawMoney','depositItem','withdrawItem'].includes(data.action)) throw new HttpError(400,'Invalid bank action.');
          const item=data.action.endsWith('Item');
          if(item && (!Number.isInteger(data.slot) || data.slot<1 || data.slot>(data.action==='depositItem'?20:30))) throw new HttpError(400,'Invalid bank item slot.');
          if((!item || Object.hasOwn(data,'amount')) && (!Number.isInteger(data.amount) || data.amount<1 || data.amount>2147483647)) throw new HttpError(400,'Invalid bank amount.');
          const request={action:data.action};
          if(item)request.slot=data.slot;
          if(Object.hasOwn(data,'amount'))request.amount=data.amount;
          const result=execute(()=>bankEngine.action(session,placeOf(session),request));
          return reply(result);
        }
        if (url.pathname==='/api/trade') {
          if(!Number.isInteger(data.offerIndex) || data.offerIndex<0 || data.offerIndex>9) throw new HttpError(400,'Invalid NPC offer index.');
          const result=execute(()=>shops.trade(session,placeOf(session),data.offerIndex));
          return reply(result);
        }
        if(url.pathname==='/api/god'){
          // Server/modProcess.bas ProcessGodCommand (opcode 18): staff only, per-command access.
          if(Object.keys(data).some(k=>!['sessionId','text'].includes(k))||typeof data.text!=='string'||data.text.length>255||/[^\x20-\x7e]/.test(data.text))throw new HttpError(400,'Invalid staff command.');
          const access=session.access??0;
          if(access<1)return reply({ok:false,event:'blocked',message:'You do not have access to that command.'});
          // frmMain.frm /god: the original's abbreviations and aliases.
          const GOD_ALIASES={warpm:'warpme',warptom:'warptome',warpto:'warptome',warpt:'warptome',warplo:'warploc',warpl:'warploc',mot:'motd',mo:'motd',m:'motd',globa:'global',glob:'global',glo:'global',gl:'global',delete:'disband',remove:'disband'};
          const words=KEYWORDS(data.text.trim());let sub=(w=>GOD_ALIASES[w]??w)((words.shift()??'').toLowerCase());const rest=data.text.trim().slice(data.text.trim().indexOf(' ')+1);
          // SETMY<x> is SET<x> on yourself; SETMYNAME needs access 2 where SETNAME needs 3.
          const onSelf=/^setmy(name|status|sprite|class)$/.test(sub);if(onSelf){words.unshift(session.name);sub=sub.replace('setmy','set');}
          const online=Object.entries(liveRuntime.players()).map(([slot,s])=>({slot:Number(slot),s}));
          const find=name=>online.find(o=>o.s.name&&o.s.name.toUpperCase()===String(name??'').toUpperCase())??online.find(o=>o.s.name&&o.s.name.toUpperCase().startsWith(String(name??'').toUpperCase())&&name);
          const need=(level,run)=>access>=level?run():{ok:false,event:'blocked',message:'You do not have access to that command.'};
          const toAll=(text,color)=>online.map(o=>({player:o.slot,text,color}));
          const warp=(s,mapId,x,y)=>{if(!maps.has(mapId)||!inBounds(maps.get(mapId),x,y))return false;const old=s.state.mapId;Object.assign(s.state,{mapId,x,y});if(old!==mapId){combatEngine.shared.world.leave(s,old);combatEngine.shared.world.enter(s,mapId);}return true;};
          const self=liveRuntime.slot(session);
          return reply(execute(()=>{
            const deliver=(list,own)=>({ok:true,event:'god',notices:own?[own]:[],deliveries:list.filter(d=>d.player!==self)});
            switch(sub){
              case 'g':case 'global':{if(!rest)return {ok:false,event:'blocked',message:'Usage: /god global <message>'};const note={text:`Server Message: [${session.name}] ${rest}`,color:9};return deliver(toAll(note.text,9),note);}
              case 'chat':{const note={text:`${session.name} (god): ${rest}`,color:13};return deliver(online.filter(o=>(o.s.access??0)>0).map(o=>({player:o.slot,...note})),note);}
              // FLOAT (access 3): /god float <color> <x> <y> <text>; FLOATME (2): at your own tile.
              case 'float':return need(3,()=>{const [color,x,y]=words.map(Number),text=words.slice(3).join(' ');
                if(!text||![color,x,y].every(Number.isInteger)||!inBounds(maps.get(session.state.mapId),x,y))return {ok:false,event:'blocked',message:'Usage: /god float <color> <x> <y> <text>'};
                return {ok:true,event:'god',floatTexts:[{mapId:session.state.mapId,x,y,text,color:((color%16)+16)%16}]};});
              case 'floatme':return need(2,()=>{const color=Number(words[0]),text=words.slice(1).join(' ');
                if(!text||!Number.isInteger(color))return {ok:false,event:'blocked',message:'Usage: /god floatme <color> <text>'};
                return {ok:true,event:'god',floatTexts:[{mapId:session.state.mapId,x:session.state.x,y:session.state.y,text,color:((color%16)+16)%16}]};});
              // DISBAND/DELETE/REMOVE (access 2): modServer.bas DeleteGuild.
              case 'disband':return need(2,()=>{const name=words.join(' ').toUpperCase(),g=[...combatEngine.shared.guilds.guilds.values()].find(g=>g.name.toUpperCase()===name);
                if(!g)return {ok:false,event:'blocked',message:'No such guild!'};
                console.log(`[god] ${session.name} (Delete Guild) ${g.name}`);guildService.remove(g,online.map(o=>o.s));
                return {ok:true,event:'god',message:`Guild ${g.name} disbanded!`};});
              // SETGUILDSPRITE (access 2): the guild uniform; 0 restores class sprites.
              case 'setguildsprite':return need(2,()=>{const n=Number(words.at(-1)),name=words.slice(0,-1).join(' ').toUpperCase(),g=[...combatEngine.shared.guilds.guilds.values()].find(g=>g.name.toUpperCase()===name);
                if(!g||!Number.isInteger(n)||n<0||n>643)return {ok:false,event:'blocked',message:'Usage: /god setguildsprite <guild> <sprite>'};
                g.sprite=n;return {ok:true,event:'god',message:`${g.name}'s sprite is now ${n}.`};});
              // SAVEWARP / WARPLOC: named staff warp points (the original kept them in the client INI).
              case 'savewarp':{const name=String(words[0]??'').toLowerCase();if(!name)return {ok:false,event:'blocked',message:'You must specify a name for this warp location.'};
                (session.savedWarps??={})[name]={map:session.state.mapId,x:session.state.x,y:session.state.y};return {ok:true,event:'god',message:'Warp location saved.'};}
              case 'warploc':{const name=String(words[0]??'').toLowerCase();if(!name)return {ok:false,event:'blocked',message:'You must specify a warp location.'};
                const w=session.savedWarps?.[name];if(!w||!warp(session,w.map,w.x,w.y))return {ok:false,event:'blocked',message:'No such warp location.'};return {ok:true,event:'warp',message:'You have been warped.'};}
              case 'nextmap':case 'prevmap':{const step=sub==='nextmap'?1:-1;let id=session.state.mapId+step;while(id>=1&&id<=3000&&!maps.has(id))id+=step;
                if(!maps.has(id))return {ok:false,event:'blocked',message:'There is no map that way.'};
                // The same position, kept inside the next map (world maps differ in size).
                const next=maps.get(id);warp(session,id,Math.min(session.state.x,next.width-1),Math.min(session.state.y,next.height-1));return {ok:true,event:'warp'};}
              case 'resetmap':return need(2,()=>{
                const map=maps.get(session.state.mapId);combatEngine.resetMap(session,map);
                console.log(`[god] ${session.name} (ResetMap) Map: ${map.id} - ${online.filter(o=>o.s.state.mapId===map.id).map(o=>o.s.name).join(', ')}`);
                return {ok:true,event:'god',message:`Map ${map.id} has been reset.`};});
              case 'warp':{const [m,x,y]=words.map(Number);
                // An original map number merged into a bigger map: say where it went.
                const moved=maps.retiredTo(m);if(moved)return {ok:false,event:'blocked',message:`Map ${m} is now part of map ${moved.map} (its corner is at ${moved.x}, ${moved.y}).`};
                return warp(session,m,x??5,y??5)?{ok:true,event:'warp'}:{ok:false,event:'blocked',message:'Usage: /god warp <map> <x> <y>'};}
              case 'warpme':{const t=find(words[0]);if(!t||t.s===session)return {ok:false,event:'blocked',message:'No such player.'};warp(session,t.s.state.mapId,t.s.state.x,t.s.state.y);return {ok:true,event:'warp'};}
              case 'warptome':{const t=find(words[0]);if(!t||t.s===session)return {ok:false,event:'blocked',message:'No such player.'};warp(t.s,session.state.mapId,session.state.x,session.state.y);return {ok:true,event:'warp',message:`${t.s.name} has been warped to you.`};}
              case 'boot':{const t=find(words[0]);if(!t)return {ok:false,event:'blocked',message:'No such player.'};if((t.s.access??0)>=4)return {ok:false,event:'blocked',message:'You cannot boot that player.'};
                const reason=words.slice(1).join(' ');const id=[...sessions].find(([,s])=>s===t.s)?.[0];setImmediate(()=>{if(id)liveRuntime.evict(id,`You have been booted from The Odyssey by ${session.name}${reason?`: ${reason}`:'!'}`);});
                return deliver(toAll(`${t.s.name} has been booted by ${session.name}${reason?`: ${reason}`:''}`,15),{text:`You booted ${t.s.name}.`,color:15});}
              case 'ban':{const t=find(words[0]),days=Number(words[1]);if(!t||!Number.isInteger(days)||days<1)return {ok:false,event:'blocked',message:'Usage: /god ban <player> <days> <reason>'};if((t.s.access??0)>=4)return {ok:false,event:'blocked',message:'You cannot ban that player.'};
                const acc=sharedAccounts.accounts.get(t.s.accountUsername);if(!acc)return {ok:false,event:'blocked',message:'That player has no account.'};
                const reason=words.slice(2).join(' ');acc.ban={until:Date.now()+days*86400000,reason,by:session.name};
                const id=[...sessions].find(([,s])=>s===t.s)?.[0];setImmediate(()=>{if(id)liveRuntime.evict(id,`You have been banned by ${session.name}${reason?`: ${reason}`:'.'}`);});
                return deliver(toAll(`${t.s.name} has been banned by ${session.name}${reason?`: ${reason}`:''}`,15),{text:`You banned ${t.s.name} for ${days} day(s).`,color:15});}
              case 'unban':{const acc=sharedAccounts.accounts.get(String(words[0]??'').toLowerCase());if(!acc?.ban)return {ok:false,event:'blocked',message:'No such ban (use the account name).'};delete acc.ban;return {ok:true,event:'god',message:`${acc.username} has been unbanned.`};}
              // frmBan / opcode 58 (Change Ban): set an account's ban length (days from
              // now; 0 lifts it) and reason, online or not. Staff accounts are exempt.
              case 'editban':{const acc=sharedAccounts.accounts.get(String(words[0]??'').toLowerCase()),days=Number(words[1]);
                if(!acc||!Number.isInteger(days)||days<0||days>255)return {ok:false,event:'blocked',message:'Usage: /god editban <account> <days 0–255> [reason]'};
                if((acc.access??0)>=4)return {ok:false,event:'blocked',message:'You cannot ban that account.'};
                if(days===0){delete acc.ban;return {ok:true,event:'god',message:`${acc.username} has been unbanned.`};}
                acc.ban={until:Date.now()+days*86400000,reason:words.slice(2).join(' '),by:acc.ban?.by??session.name};
                const id=[...sessions].find(([,s])=>s.accountUsername===acc.username.toLowerCase())?.[0];if(id)setImmediate(()=>liveRuntime.evict(id,`You have been banned${acc.ban.reason?`: ${acc.ban.reason}`:'.'}`));
                return {ok:true,event:'god',message:`${acc.username} is banned for ${days} day${days===1?'':'s'}.`};}
              case 'bans':{const list=[...sharedAccounts.accounts.values()].filter(a=>a.ban&&a.ban.until>Date.now()).map(a=>`${a.username} until ${new Date(a.ban.until).toUTCString()} (${a.ban.by}: ${a.ban.reason||'no reason'})`);return {ok:true,event:'god',notices:(list.length?list:['There are no active bans.']).map(text=>({text,color:15}))};}
              case 'motd':return need(3,()=>{const motd=(rest==='motd'?'':rest).slice(0,255);setWorldOption('MOTD',motd,session);return {ok:true,event:'god',message:motd?'Message of the day set.':'Message of the day cleared.'};});
              case 'setname':return need(onSelf?2:3,()=>{const t=find(words[0]),name=words.slice(1).join(' ');if(!t||identity.normalize(name)===null)return {ok:false,event:'blocked',message:'Usage: /god setname <player> <new name>'};t.s.name=identity.normalize(name);return {ok:true,event:'god',message:`Renamed to ${t.s.name}.`};});
              case 'setsprite':return need(2,()=>{const t=find(words[0]),n=Number(words[1]);if(!t||!Number.isInteger(n)||n<1||n>643)return {ok:false,event:'blocked',message:'Usage: /god setsprite <player> <sprite>'};t.s.spriteOverride=n;return {ok:true,event:'god',message:`${t.s.name}'s sprite is now ${n}.`};});
              // frmMain.frm SETMYSTATUS: any staff, a number above 0, capped at 25; SETSTATUS: access 2, 0-100.
              case 'setstatus':return need(onSelf?1:2,()=>{const t=find(words[0]);let n=Number(words[1]);
                if(onSelf){if(!(n>0))return {ok:false,event:'blocked',message:'Usage: /god setmystatus <status 1-25>'};n=Math.min(25,Math.trunc(n));}
                if(!t||!Number.isInteger(n)||n<0||n>100)return {ok:false,event:'blocked',message:'Usage: /god setstatus <player> <status>'};t.s.status=n;return {ok:true,event:'god',message:onSelf?`Your status is now ${n}.`:`${t.s.name}'s status is now ${n}.`};});
              case 'setclass':return need(2,()=>{const t=find(words[0]),n=Number(words[1]);if(!t?.s.character||!Number.isInteger(n)||n<1||n>4)return {ok:false,event:'blocked',message:'Usage: /god setclass <player> <1-4>'};// modProcess.bas Set Class: class, full HP/energy/mana, sprite back to the class look, CalculateStats.
                t.s.character.classId=n;appearance.repair(t.s);delete t.s.spriteOverride;charactersEngine.apply(t.s);Object.assign(t.s.state,{hp:t.s.state.maxHp,energy:t.s.state.maxEnergy,mana:t.s.state.maxMana});
                return {ok:true,event:'god',message:`${t.s.name} is now a ${characterConfig.classes[n-1].name}.`};});
              // /god time [hh[:mm] | dawn | noon | dusk | midnight]: shows, or sets, the world clock
              // (the daylight follows it at once; everyone sees it change).
              case 'time':return need(1,()=>{
                const show=h=>`${String(Math.floor(h)).padStart(2,'0')}:${String(Math.floor((h%1)*60)).padStart(2,'0')}`;
                const arg=(words[0]??'').toLowerCase();
                if(!arg)return {ok:true,event:'god',message:`The world time is ${show(hourAt())}.`};
                const named={dawn:6,morning:8,noon:12,dusk:18,evening:20,midnight:0,night:0};
                let hour=named[arg];
                if(hour===undefined){const m=/^(\d{1,2})(?::(\d{2}))?$/.exec(arg);if(m&&Number(m[1])<24&&Number(m[2]??0)<60)hour=Number(m[1])+Number(m[2]??0)/60;}
                if(hour===undefined)return {ok:false,event:'blocked',message:'Usage: /god time [hh[:mm] | dawn | noon | dusk | midnight]'};
                setClock(hour);applyClock();if(liveRuntime){liveRuntime.revision++;liveRuntime.publish();}
                console.log(`[god] ${session.name??session.user} set the time to ${show(hour)}`);
                return {ok:true,event:'god',message:`The world time is now ${show(hour)}.`};
              });
              default:return {ok:false,event:'blocked',message:'Staff commands: global, chat, warp, warpme, warptome, boot, ban, unban, editban, bans, motd, setname, setsprite, setstatus, setclass, time.'};
            }
          }));
        }
        // The party panel's buttons (the same as /party <word>).
        if(url.pathname==='/api/bounties'){
          if(data.action!=='claim'||typeof data.key!=='string'||data.key.length>20||Object.keys(data).some(k=>!['sessionId','action','key'].includes(k)))throw new HttpError(400,'Invalid bounty request.');
          return reply(execute(()=>{
            const gold=inventoryEngine.objects.get(6);
            const r=bounties.claim(session,data.key);if(!r.ok)return {ok:false,event:'blocked',message:r.message};
            if(r.reward.gold>0&&!giveObject(session.inventory.items,6,gold,r.reward.gold)){session.bounties.claimed=session.bounties.claimed.filter(k=>k!==data.key);return {ok:false,event:'blocked',message:'Make room in your bag for the gold first.'};}
            const max=characterConfig.world.MaxLevel;let level=session.inventory.level,xp=0;
            if(level<max){xp=r.reward.experience;session.character.experience=Math.min(2147483647,session.character.experience+xp);
              // As a kill's experience: reaching the next level starts it at 0 (GainExp).
              if(session.character.experience>=Math.floor(1000*level**1.3)){session.inventory.level++;session.character.experience=0;}
              charactersEngine.apply(session);}
            return {ok:true,event:'bounty',message:`Bounty claimed: ${r.reward.gold.toLocaleString()} gold${xp?` and ${xp.toLocaleString()} experience`:''}.`};
          }));
        }
        // Reporting a player or a bug: kept for staff (the inspector's Reports); staff online are told.
        if(url.pathname==='/api/report'){
          if(Object.keys(data).some(k=>!['sessionId','kind','target','text'].includes(k)))throw new HttpError(400,'Invalid report.');
          if(!session.name)throw new HttpError(409,'Choose a name first.');
          const s=session.state,r=reports.add({kind:data.kind,target:data.target??'',text:data.text},{account:session.accountUsername,name:session.name},{mapId:s.mapId,map:maps.get(s.mapId)?.name??'',x:s.x,y:s.y});
          if(!r.ok)return reply({ok:false,event:'blocked',message:r.message});
          const self=liveRuntime.slot(session),what=r.report.kind==='player'?`${session.name} reported ${r.report.target}`:`${session.name} reported a bug`;
          const staffOnline=Object.entries(liveRuntime.players()).filter(([slot,p])=>(p.access??0)>=1&&Number(slot)!==self);
          return reply(execute(()=>({ok:true,event:'report',message:'Thank you. Your report has been sent to the staff.',
            deliveries:staffOnline.map(([slot])=>({player:Number(slot),text:`[Report] ${what} (see the inspector's Reports).`,color:13}))})));
        }
        if(url.pathname==='/api/party'){
          const actions=['invite','join','decline','leave','leader','boot','roll','chat','who','list','loot'];
          if(!actions.includes(data.action)||Object.keys(data).some(k=>!['sessionId','action','playerId','text'].includes(k))||(data.playerId!==undefined&&(!Number.isInteger(data.playerId)||data.playerId<1||data.playerId>80))||(data.text!==undefined&&(typeof data.text!=='string'||data.text.length>255)))throw new HttpError(400,'Invalid party request.');
          const target=data.playerId?liveRuntime.players()[data.playerId]??null:null;
          return reply(execute(()=>{switch(data.action){
            case 'invite':return parties.invite(session,target);case 'join':return parties.accept(session);case 'decline':return parties.decline(session);
            case 'leave':return parties.leave(session);case 'leader':return parties.lead(session,target);case 'boot':return parties.boot(session,target);
            case 'roll':return parties.roll(session,rng);case 'chat':return parties.chat(session,data.text);case 'loot':return parties.setLoot(session,String(data.text??''));case 'who':return parties.who(session);default:return parties.list(session);}}));
        }
        if(url.pathname==='/api/prefs'){
          if(Object.keys(data).some(k=>!['sessionId','data'].includes(k))||typeof data.data!=='string'||data.data.length>PREFS_MAX)throw new HttpError(400,'Settings are JSON text up to 200,000 characters.');
          try{const v=JSON.parse(data.data);if(!v||typeof v!=='object'||Array.isArray(v))throw 0;}catch{throw new HttpError(400,'Settings must be a JSON object.');}
          if(!session.name)throw new HttpError(409,'Choose a name first.');
          clientPrefs.set(prefsKey(session),{data:data.data,at:Date.now()});savePrefsFile();return json(200,{ok:true});
        }
        if(url.pathname==='/api/npc'){
          if(data.action!=='talk'||Object.keys(data).some(k=>!['sessionId','action'].includes(k)))throw new HttpError(400,'Invalid NPC request.');
          if(session.state.hp<=0||session.death)return reply({ok:false,event:'blocked',message:'You are dead!'});
          return reply(execute(()=>npcTalk(session)));
        }
        if(url.pathname==='/api/guild'){
          const fields={create:['name'],invite:['target'],join:[],decline:[],leave:[],kick:['slot'],rank:['slot','rank'],pay:['amount'],declare:['targetGuildId','type'],undeclare:['targetGuildId'],buyHall:[],leaveHall:[],disband:[],motd:['text'],balance:[],hallInfo:[],viewMotd:[],restoreSprite:[],sprite:['sprite'],resetStats:[],clearSprite:[]}[data.action];
          if(!fields)throw new HttpError(400,'Invalid guild action.');
          if(Object.keys(data).some(k=>!['sessionId','action',...fields].includes(k)))throw new HttpError(400,'Unsupported guild fields.');
          if(session.state.hp<=0||session.death)return reply({ok:false,event:'blocked',message:'You are dead!'});
          const online=Object.values(liveRuntime.players());
          // A guild hook's output (messages, effects) joins the action's reply.
          const hooked=r=>{if(!r?.hook)return r;const {hook,...rest}=r;return withHook(rest,hook);};
          return reply(execute(()=>{
            switch(data.action){
              case 'create':return guildService.create(session,data.name,{players:[...sessions.values()],accounts:[...sharedAccounts.accounts.values()]});
              case 'invite':{
                if(typeof data.target!=='string'||data.target.length>15)return {ok:false,event:'blocked',message:'Enter a character name.'};
                const target=online.find(s=>s.name&&s.name.toUpperCase()===data.target.trim().toUpperCase());
                const r=guildService.invite(session,target);delete r.notify;return hooked(r);
              }
              case 'join':return hooked(guildService.join(session));
              case 'decline':return guildService.decline(session);
              case 'leave':return hooked(guildService.leave(session,online));
              case 'kick':return guildService.kick(session,data.slot,online);
              case 'rank':return guildService.setRank(session,data.slot,data.rank,online);
              case 'pay':return guildService.payBank(session,data.amount);
              case 'declare':return guildService.declare(session,data.targetGuildId,data.type);
              case 'undeclare':return guildService.undeclare(session,data.targetGuildId);
              case 'buyHall':return guildService.buyHall(session);
              case 'leaveHall':return guildService.leaveHall(session);
              case 'disband':return guildService.disband(session,online);
              case 'motd':return guildService.setMotd(session,data.text);
              case 'sprite':return guildService.chooseSprite(session,data.sprite);
              case 'balance':return guildService.balance(session);
              case 'hallInfo':return guildService.hallReport(session);
              case 'viewMotd':return guildService.viewMotd(session);
              case 'resetStats':return guildService.resetStats(session);
              case 'clearSprite':return guildService.clearSprite(session);
              case 'restoreSprite':return guildService.restoreSprite(session);
            }
          }));
        }
        // Read-only lookups for /who, /guild who, /motd and /ping (frmMain.frm).
        if(url.pathname==='/api/info'){
          if(Object.keys(data).some(k=>!['sessionId','topic'].includes(k))||!['who','guildwho','motd','ping'].includes(data.topic))throw new HttpError(400,'Invalid info request.');
          const others=Object.values(liveRuntime.players()).filter(s=>s!==session&&s.name);
          if(data.topic==='who')return json(200,{ok:true,names:others.filter(s=>s.status!==25).map(s=>s.name)});
          if(data.topic==='guildwho')return json(200,{ok:true,inGuild:session.guild>0,names:session.guild>0?others.filter(s=>s.guild===session.guild).map(s=>s.name):[]});
          if(data.topic==='motd')return json(200,{ok:true,motd:worldOptions.MOTD});
          return json(200,{ok:true});
        }
        if (url.pathname==='/api/sell') {
          if(Object.keys(data).some(k=>!['sessionId','slot','mode'].includes(k))||!Number.isInteger(data.slot)||data.slot<1||data.slot>20||!['one','all'].includes(data.mode??'one'))throw new HttpError(400,'Invalid sale request.');
          return reply(execute(()=>shops.sell(session,placeOf(session),data.slot,data.mode??'one')));
        }
        if (url.pathname==='/api/quests') {
          if(Object.keys(data).some(k=>!['sessionId','waypoint'].includes(k))||!Number.isInteger(data.waypoint)||data.waypoint<0||data.waypoint>65535)throw new HttpError(400,'Invalid quest request.');
          if(data.waypoint&&!quests.some(q=>q.id===data.waypoint))throw new HttpError(400,'No such quest.');
          return reply(execute(()=>{progressOf(session).waypoint=data.waypoint;return {ok:true,event:'quest'};}));
        }
        if (url.pathname==='/api/pickup') {
          if (typeof data.key!=='string' || data.key.length>64) throw new HttpError(400,'Invalid ground object key.');
          // Ground items belong to the area under the player (docs/world-merge.md).
          const map=combatEngine.services.mapSlots.of(session);if(!map)throw new HttpError(400,'Nothing to pick up here.');
          const ground=combatEngine.shared.ground;
          // Party loot taking turns: another member's for a while.
          const held=parties.heldFrom(session,data.key);if(held)return reply({ok:false,event:'blocked',message:held});
          const before=ground.list(map).find(i=>i.key===data.key)?.objectId;
          const result=execute(()=>ground.pickup(session,map,data.key));if(result?.ok!==false&&before)logItem(session,before,'picked up');
          return reply(result);
        }
        if (url.pathname==='/api/inventory') {
          if(session.state.hp<=0)throw new HttpError(400,'Await resurrection before using equipment or items.');
          // Rearranging the bag (a web-port convenience): swap two bag slots, or move into an empty one.
          if(data.action==='move'){
            if(![data.slot,data.to].every(n=>Number.isInteger(n)&&n>=1&&n<=20)||data.slot===data.to)throw new HttpError(400,'Invalid inventory slots.');
            return reply(execute(()=>{
              const items=session.inventory.items,a=items.find(i=>i.slot===data.slot),b=items.find(i=>i.slot===data.to);
              if(!a)return {ok:false,event:'blocked',message:''};
              a.slot=data.to;if(b)b.slot=data.slot;return {ok:true,event:'inventory',message:''};
            }));
          }
          if (!['equip','unequip','use','drop',...(testGrants?['give']:[])].includes(data.action) || !Number.isInteger(data.slot) || data.slot<1 || data.slot>(data.action==='unequip'?25:20)) throw new HttpError(400,'Invalid inventory action or slot.');
          if(data.action==='drop' && Object.keys(data).some(k=>!['sessionId','action','slot','amount'].includes(k)))throw new HttpError(400,'Unexpected drop authority.');
          if(data.action==='give' && (!Number.isInteger(data.objectId) || data.objectId<1 || data.objectId>1000 || !Number.isInteger(data.quantity) || data.quantity<1 || data.quantity>255))throw new HttpError(400,'Invalid give parameters.');
          const map=maps.get(session.state.mapId);
          const ground=combatEngine.shared.ground;
          const dropping=data.action==='drop'?session.inventory.items.find(i=>i.slot===data.slot)?.objectId:null;
          const result=execute(()=>{
            if(data.action==='drop'){const r=ground.playerDrop(session,combatEngine.services.mapSlots.of(session)??map,{slot:data.slot,...(Object.hasOwn(data,'amount')?{amount:data.amount}:{})});if(r?.ok!==false&&dropping)logItem(session,dropping,'dropped');return r;}
            if(data.action==='give'){
              const obj=catalog.objects.find(o=>o.id===data.objectId);
              if(!obj)throw new HttpError(400,'Unknown object.');
              const slot=data.slot;
              if(session.inventory.items.some(i=>i.slot===slot))throw new HttpError(400,'Slot occupied.');
              session.inventory.items.push({slot,objectId:data.objectId,quantity:data.quantity,value:obj.sellPrice??0,durability:obj.type===1||obj.type===2||obj.type===3||obj.type===4||obj.type===8?obj.data[0]:null,equipped:false});
              return {ok:true,event:'give',message:'Item added to inventory.'};
            }
            if(data.action==='use')return useObject(session,data.slot);
            // Equipping is "Use Object" in the original (modProcess.bas Case 10): USEOBJ first.
            const item=session.inventory.items.find(i=>i.slot===data.slot);
            if(data.action==='equip'&&[1,2,3,4,8,10,11].includes(catalog.objects.find(o=>o.id===item?.objectId)?.type))return useObject(session,data.slot);
            const result=inventoryEngine.action(session.inventory,{action:data.action,slot:data.slot},session.character,session.state);
            if(result.ok && session.character) charactersEngine.apply(session);
            return result;
          });
          return reply(result);
        }
        if (url.pathname==='/api/jump') {
          if(!devJump)throw new HttpError(403,'Map jumping is a developer tool and is disabled on this server.');
          if(session.death)throw new HttpError(400,'Await resurrection before exploration jump.');
          // An original map number lands in its block of the world map it became
          // (docs/world-merge.md); any other number is a map of its own.
          const block=Number.isInteger(data.mapId)?legacy[data.mapId]:null,target=block?{mapId:block.map,x:block.x+5,y:block.y+5}:{mapId:data.mapId,x:5,y:5};
          if (!Number.isInteger(target.mapId) || !maps.has(target.mapId)) throw new HttpError(400,'Unknown map ID.');
          const oldMapId=session.state.mapId;
          execute(()=>{
            session.state=world.createState(target.mapId,target.x,target.y);
            delete session.projectile;
            delete session.effect;
            // Jumping re-derives vitals for classed characters instead of
            // leaving exploration defaults behind.
            if(session.character!==undefined)charactersEngine.apply(session,{initialize:true});
            return {ok:true,event:'jump',message:'Exploration jump — not a gameplay ability.'};
          });
          if(combatEngine.shared?.world)combatEngine.shared.world.leave(session,oldMapId);
          if(combatEngine.shared?.world)combatEngine.shared.world.enter(session,session.state.mapId);
          return reply({ok:true,event:'jump',message:'Exploration jump — not a gameplay ability.'});
        }
        if(url.pathname==='/api/chat'){
          const {channel,text}=data;
          const map=maps.get(session.state.mapId);
          // MapChat channels (emote, yell)
          if(['emote','yell'].includes(channel)){
            if(Object.keys(data).some(k=>!['sessionId','channel','text'].includes(k))||!mapChat.valid(data))throw new HttpError(400,'Use a supported channel and 1–512 printable ASCII characters.');
            return reply(execute(()=>mapChat.send(session,data,liveRuntime.players(),map)));
          }
          // New ChatSystem channels (say, broadcast, guild)
          if(['say','broadcast','guild'].includes(channel)){
            if(!chatSystem.valid(text))throw new HttpError(400,'Use a supported channel and 1–512 printable ASCII characters.');
            if(channel==='guild'){
              const record=guildService.sync(session);
              if(!record)return reply({ok:false,event:'blocked',message:'You are not in a guild.'});
              const guildMembers=record.members;
              return reply(execute(()=>guildChat.chat(session,{text},guildMembers,liveRuntime.players())));
            }
            if(channel==='say'){
              return reply(execute(()=>{
                // The NPC's say lines (modProcess.bas Case 6 spoke one at random after a say) are
                // now the Talk button's (npcTalk), in order.
                return chatSystem.say(session,{text},liveRuntime.players(),map);
              }));
            }
            if(channel==='broadcast'){
              return reply(execute(()=>chatSystem.broadcast(session,{text},liveRuntime.players(),map)));
            }
          }
          throw new HttpError(400,'Unsupported chat channel.');
        }
        if(url.pathname==='/api/tell'){
          if(Object.keys(data).some(k=>!['sessionId','target','text'].includes(k))||!privateTells.valid(data))throw new HttpError(400,'Use a recipient character name and 1–512 printable ASCII characters.');
          return reply(execute(()=>privateTells.send(session,data,liveRuntime.players())));
        }
        if(url.pathname==='/api/look'){
          if(Object.keys(data).some(k=>!['sessionId','playerId'].includes(k))||!Number.isInteger(data.playerId)||data.playerId<1||data.playerId>80)throw new HttpError(400,'Select a connected public player slot (1–80).');
          // The inspect window: the CLICKPLAYER lines and description (still said in chat), and
          // what the player looks like up close: class, level, guild and what they wear.
          return reply(execute(()=>{
            const r=combatEngine.inspectPlayer(session,data.playerId),t=liveRuntime.players()[data.playerId];
            if(!r?.inspection||!t)return r;
            const guild=guildService.lookup(t)?.guild,cls=t.character?charactersEngine.classes.get(t.character.classId):null;
            const equipment=(t.inventory?.items??[]).filter(i=>i.equipped).map(i=>({objectId:i.objectId,name:i.displayName??null,value:i.value??0}));
            // Shown in the window instead of chat (sounds still play).
            return {...r,notices:(r.notices??[]).filter(n=>n.sound),inspection:{...r.inspection,level:t.inventory?.level??0,className:cls?.name??'',guild:guild?.name??'',equipment}};
          }));
        }
        if(url.pathname==='/api/description'){
          if(Object.keys(data).some(k=>!['sessionId','description'].includes(k))||!identity.validDescription(data.description))throw new HttpError(400,'Use 1–255 printable ASCII characters.');
          return reply(execute(()=>identity.setDescription(session,data.description)));
        }
        if(url.pathname==='/api/identity'){
          if(Object.keys(data).some(k=>!['sessionId','name'].includes(k))||identity.normalize(data.name)===null)throw new HttpError(400,'Invalid character name. Use 3–15 ASCII letters, numbers, spaces or underscores.');
          const named=execute(()=>identity.choose(session,data.name,{players:[...sessions.values()],accounts:[...sharedAccounts.accounts.values()],guilds:[...combatEngine.shared.guilds.guilds.values()]}));
          const answer=reply(named);if(named?.ok!==false)enterGame(data.sessionId);return answer;
        }
        if (url.pathname==='/api/appearance') {
          if(Object.keys(data).some(k=>!['sessionId','gender'].includes(k)) || ![0,1].includes(data.gender))throw new HttpError(400,'Only original gender 0 or 1 is accepted; sprite and class are server-owned.');
          const result=execute(()=>appearance.choose(session,data.gender));
          const answer=reply(result);if(result?.ok!==false)enterGame(data.sessionId);return answer;
        }
        if (url.pathname==='/api/character') {
          if (!Number.isInteger(data.classId) || data.classId<1 || data.classId>characterConfig.classes.length) throw new HttpError(400,'Invalid character class.');
          const result=execute(()=>{const r=charactersEngine.select(session,data.classId);if(r?.ok!==false)startCharacter(session);return r;});
          if(result?.ok!==false)createdCharacters.add(session);
          const answer=reply(result);if(result?.ok!==false)enterGame(data.sessionId);return answer;
        }
        if (url.pathname==='/api/combat') {
          if(data.action==='shoot'){
            // modProcess.bas Case 72 + modCombat.bas ProjectileDamage.
            if(Object.keys(data).some(k=>!['sessionId','action'].includes(k)))throw new HttpError(400,'Invalid combat request.');
            return reply(execute(()=>{
              const no=m=>({ok:false,event:'blocked',message:m}),now=Date.now(),items=session.inventory.items,object=i=>catalog.objects.find(o=>o.id===i?.objectId);
              if(session.state.hp<=0||session.death)return no('You are dead!');
              if(now<=(session.shootReadyAt??0))return {ok:false,event:'cooldown',message:''};
              const weapon=items.find(i=>i.equipped&&object(i)?.type===10),ammo=items.find(i=>i.equipped&&object(i)?.type===11);
              if(!weapon)return no('You need a projectile weapon.');
              if(!ammo)return no('You have no ammunition equipped.');
              const w=object(weapon),a=object(ammo),ring=items.find(i=>i.equipped&&object(i)?.type===8);
              let damage=characterConfig.world.StatStrength+w.data[0]+a.data[0]+1;
              if(ring&&object(ring).data[0]===0)damage+=object(ring).data[2];
              const map=maps.get(session.state.mapId);
              const launched=projectiles.launch(session,map,{type:a.data[2]||1,damage:Math.max(0,Math.min(255,damage)),magic:false});
              if(!launched.ok)return no('');
              session.shootReadyAt=now+850;
              if(ammo.value<=1)session.inventory.items=items.filter(i=>i!==ammo);else{ammo.value--;ammo.quantity=ammo.value;}
              return {ok:true,event:'shoot',actorEvent:null};
            }));
          }
          if(data.action==='attackPlayer'){
            if(Object.keys(data).some(k=>!['sessionId','action','playerId'].includes(k))||!Number.isInteger(data.playerId)||data.playerId<1||data.playerId>80)throw new HttpError(400,'Invalid combat request.');
            return reply(execute(()=>combatEngine.attackPlayer(session,maps.get(session.state.mapId),data.playerId)));
          }
          // instanceId: the monster's "<area runtime>:<serial>" (unique across the areas in sight).
          if (Object.keys(data).some(k=>!['sessionId','action','instanceId'].includes(k)) || data.action!=='attack' || typeof data.instanceId!=='string' || !/^[0-9a-f-]{36}:\d{1,15}$/.test(data.instanceId)) throw new HttpError(400,'Invalid combat request.');
          const map=maps.get(session.state.mapId);
          const result=execute(()=>{
            const result=combatEngine.attack(session,map,data.instanceId);
            if(result.ok && ['hit','kill'].includes(result.event))result.actorEvent='player-hit-monster';
            if(result.ok && session.character)charactersEngine.apply(session);
            return result;
          });
          return reply(result);
        }
        if (!DIRECTIONS.has(data.direction)) throw new HttpError(400,'Invalid direction.');
        if(Object.hasOwn(data,'running')&&typeof data.running!=='boolean')throw new HttpError(400,'Running must be a boolean.');
        if(Object.hasOwn(data,'free')&&typeof data.free!=='boolean')throw new HttpError(400,'Free must be a boolean.');
        // Staff move a tile in two frames through walls and monsters (CWalkStep 16, no
        // energy); holding Shift they move like players (the original used Alt, which is
        // the browser's Back shortcut). Players can't ask for it.
        const free=data.free===true&&(session.access??0)>0;
        // The client streams its moves (up to a few awaiting answers, as the original client
        // wrote them to its socket) so the pace doesn't depend on the round trip. Each is a
        // step from wherever the player is when it arrives: two the network swaps still end
        // where the client put the player.
        // Pace: each accepted step moves the earliest-next-step clock on by the time a step takes
        // (a walking step is 416 ms, a running one 208 ms - animation.mjs; 40 ms for staff),
        // a little less for timer jitter; a step is refused only while that clock is more than
        // five steps ahead. The average speed is held to the game's, but steps the network
        // delivers bunched together aren't refused (a refused step snaps the client back a tile).
        // (It was 90 ms for everyone: a modified client could walk four times as fast.)
        // A running request gets a run's pace even as the energy runs out: the client (which hears
        // of the energy a moment late) keeps sending at a run, and refusing those steps snapped
        // players back (rubber banding, also when a staff member let go of free movement).
        const now=Date.now(),interval=free?40:data.running===true?195:395;
        if(!session.lastMove)session.moveClock=0; // lastMove 0: no wait owed (login, tests)
        const clock=Math.max(session.moveClock??0,now);
        // Five steps' grace: the client keeps up to four moves in flight (MOVES_AHEAD), and a
        // network stall can deliver all of them at once (three steps' grace refused the last one
        // when a little was already owed: a snap back). The average pace still holds.
        if(clock-now>interval*5) return reply({ok:false,event:'cooldown',message:''});
        // A plain step (open ground on this map: no warp, door, plate, damage, script or click
        // tile, no map edge) changes only the mover and the shared world, which commit copies
        // anyway: its rollback copy needs only the mover's session (every online player's was
        // copied for every step - work that grew with the square of the players online).
        const plainStep=(()=>{const m=maps.get(session.state.mapId),[ddx,ddy]={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]}[data.direction];
          if(!m||edgeAt(m,session.state.x,session.state.y,data.direction))return false;
          const t=tileAt(m,session.state.x+ddx,session.state.y+ddy);
          return !!t&&![2,3,4,8,9,11,12].includes(t.att)&&![2,3,4,8,9,11,12].includes(t.att2);})();
        // IsVacant (modServer.bas) counts live monsters as occupied, and the
        // aggro scan (modMovement.bas:76-104) runs only after a tile move.
        const result=execute(()=>{
          const map=maps.get(session.state.mapId);
          const [dx,dy]={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]}[data.direction];
          if (!free&&combatEngine.monsterAt(session,session.state.x+dx,session.state.y+dy)) {
            session.state.direction={up:0,down:1,left:2,right:3}[data.direction];
            return {ok:false,event:'blocked',message:'A monster is in the way.'};
          }
          session.lastMove=now;session.lastMoveFree=free;session.moveClock=clock+interval;
          const moveStep=free?16:playerMovementStep(session.state,data.running);
          const oldMapId=session.state.mapId;
          const moved=world.move(session.state,data.direction,{running:!free&&data.running===true,free,onLethal:(map,position)=>combatEngine.killPlayer(session,map,position)});
          if (moved.ok && moved.event==='move') combatEngine.playerMoved(session,map);
          let stepped={...moved};
          if(moved.ok&&['move','door'].includes(moved.event)&&session.state.mapId===oldMapId){
            const tile=tileAt(map,session.state.x,session.state.y);
            // modMovement.bas Case 8: a touch plate opens the tile at AttData(0..1);
            // AttData(2)>0 restricts it to rank>=1 members of the guild owning that hall.
            if(tile?.att===8){
              const [tx,ty,hall]=tile.attData,guild=guildService.lookup(session);
              const allowed=!(hall>0)||(guild&&guild.rank>=1&&guild.guild.hall===hall);
              const target=tileAt(map,tx,ty);
              if(allowed&&target&&target.att>0)combatEngine.shared.doors.openOrdinaryDoor(map.id,tx,ty,Date.now());
            }
            // modMovement.bas Case 11: script tiles run MAP<map>_<x>_<y>.
            // Free (staff) movement passes over step scripts as it passes through walls (hold Shift to
            // walk like a player and trigger them): the client then needn't wait on each script tile.
            if(tile&&(tile.att===11||tile.att2===11)&&!free)stepped=withHook(stepped,runLiveHook(session,`MAP${map.id}_${tile.x}_${tile.y}`,[]));
          }
          if(moved.ok && session.state.mapId!==oldMapId){
            if(combatEngine.shared?.world)combatEngine.shared.world.leave(session,oldMapId);
            if(combatEngine.shared?.world)combatEngine.shared.world.enter(session,session.state.mapId);
          }
          if(moved.ok){const greeting=npcGreeting(session);if(greeting)stepped={...stepped,notices:[...(stepped.notices??[]),greeting]};}
          return {...stepped,moveStep,...(plainStep&&stepped.ok&&stepped.event==='move'?{stepOnly:true}:{})};
        },plainStep?{scope:[data.sessionId],lazySave:true,areas:combatEngine.areasInSight(session.state.mapId,session.state.x,session.state.y,14).map(a=>a.id)}:undefined);
        return reply(result);
      }
      if (req.method==='GET' || req.method==='HEAD') {
        // /quests/ and /quests/<number>: the quest guide pages (one page, it reads the address).
        let file=PUBLIC.get(/^\/quests(\/(\d{1,5})?)?$/.test(url.pathname)?'/quests':url.pathname);
        // Exact filename allowlist: never expose raw DB exports or traversal paths.
        if (!file && url.pathname.startsWith('/assets/')) {
          const name=url.pathname.slice(8);
          if (ASSETS.has(name)) file=[`assets/${name}`,'image/png'];
        }
        // 4x interface art built by tools/hd_interface.py.
        if (!file && /^\/assets\/hd\/(interface|inventory|stats|InterfaceLights|menu)@4x\.webp$/.test(url.pathname)) file=[url.pathname.slice(1),'image/webp'];
        // Original client WAVs (DirectXClient/sound1-9.wav, modSound.bas PlayWav).
        if (!file && /^\/sounds\/sound[1-9]\.wav$/.test(url.pathname)) file=[`assets${url.pathname}`,'audio/wav'];
        // Original map music (DirectXClient/mus<N>.mid, modMusic.bas PlayMidi).
        // Streamed with byte ranges (the audio element asks for ranges, so a 6-8 MB
        // track plays as it downloads instead of being fetched whole on every zone
        // change); browsers keep it and revalidate (304) so a replaced track reaches
        // everyone at once.
        // Opus (.opus: the Ogg container holding Opus), recorded from Windows' own MIDI synth
        // (tools/record_music_windows.py).
        if (!file && /^\/music\/mus[0-9]{1,2}\.opus$/.test(url.pathname))return sendRange(req,res,path.join(ROOT,`assets${url.pathname}`),'audio/ogg');
        if (file) {
          // Kept in memory with a content ETag (a repeat visit gets 304, not the bytes again) and,
          // for text, a gzipped copy made once. Art and sounds may be kept a day; code and pages
          // are checked each load (cheap with the ETag). An asset replaced on disk is read again.
          const entry=await staticEntry(url.pathname,file);
          const headers={'Content-Type':file[1],'Cache-Control':file[0].startsWith('assets/')||file[1].startsWith('image/')?'public, max-age=86400':'no-cache',ETag:entry.etag,Vary:'Accept-Encoding'};
          if(req.headers['if-none-match']===entry.etag){res.writeHead(304,headers);return res.end();}
          const enc=entry.br&&acceptsBr(req)?'br':entry.gzip&&/\bgzip\b/.test(req.headers['accept-encoding']??'')?'gzip':null;
          const bytes=enc==='br'?entry.br:enc==='gzip'?entry.gzip:entry.bytes;
          res.writeHead(200,{...headers,'Content-Length':bytes.length,...(enc?{'Content-Encoding':enc}:{})});
          return res.end(req.method==='HEAD'?undefined:bytes);
        }
      }
      return json(404,{error:'Not found.'});
    } catch (error) {
      if (!res.headersSent) json(error.status||500,{error:error.status?error.message:'Server error.'});
      else res.end();
      if (!error.status) console.error(error);
    }
  });
  // Keep idle connections (Apache's to this server, browsers' between moves) open a minute rather
  // than Node's 5 s, so they are reused instead of set up again; headers must arrive within it.
  server.keepAliveTimeout=65000;server.headersTimeout=66000;
  {const close=server.close.bind(server);
    server.close=(...args)=>{flushLazySave();
      // The journal folded into the base on a clean stop (a quick start, and a complete base file).
      try{if(store.records>0)writeWholeSave();}catch(error){console.error('Could not write the whole save:',error.message);}

    liveRuntime.stop();
    perf.stop();
    try{contentStore.flush();
    contentStore.background=false;
    }catch(error){console.error('Could not save content edits:',error.message);
    }return close(...args);
    };
    server.on('listening',()=>{contentStore.background=true;liveRuntime.start();if(warmQuestGuides)setTimeout(warmGuides,3000).unref?.();});
    server.on('close',()=>{liveRuntime.stop();if(guideSaveTimer){clearTimeout(guideSaveTimer);saveGuides();}});
    if(worldSaveInterval){server.on('close',()=>{if(worldSaveInterval){clearInterval(worldSaveInterval);perf.stop();worldSaveInterval=null;saveWorldNow();}});
    }}
  // Test/tooling only: never enabled by the production entry point.
  // For content tools: save a script edit as the inspector does (checked; an unchanged original
  // drops the edit). Returns {ok, errors}.
  function saveScriptEdit(name,source){
    const key=String(name).toUpperCase();source=source.replace(/\r\n?/g,'\r\n');
    const check=checkScript(source,{name:key,...scriptCheckOptions()});if(!check.ok)return {ok:false,errors:check.errors};
    const edit=originalScripts.get(key)?.source===source?undefined:{name:key,source},before=contentEdits.scripts[key];
    if(edit===undefined)delete contentEdits.scripts[key];else contentEdits.scripts[key]=edit;
    try{contentStore.save();}catch(error){if(before===undefined)delete contentEdits.scripts[key];else contentEdits.scripts[key]=before;throw error;}
    applyScript(key,edit);return {ok:true};
  }
  const scriptText=name=>scriptRuntime.rows.get(String(name).toUpperCase())?.source??null;
  if(exposeInternals)server.internals={saveScriptEdit,scriptText,eventSchedule,worldEvents,clock:{hour:()=>hourAt(),set:h=>{setClock(h);applyClock();},view:()=>worldClock()},scriptRows:()=>scriptRuntime.rows,questRoutes,parties,guideFor:id=>questGuide(id),combatEngine,sessions,skills:skillsEngine,bank:bankEngine,guildService:guildService,get liveRuntime(){return liveRuntime;},maps,catalog,commit,guildService,sharedAccounts,runMinuteTimer,saveWorldNow,guidesKept,saveGuides,saveContent,packMap:id=>packMap(maps.get(id))};
  return server;
}

// A static file with HTTP byte-range support (RFC 9110 single ranges), streamed from disk.
async function sendRange(req,res,file,type){
  let info;try{info=await stat(file);}catch{res.writeHead(404,{'Content-Type':'application/json'});return res.end('{"error":"Not found."}');}
  const size=info.size,etag=`"${size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`;
  const headers={'Content-Type':type,'Accept-Ranges':'bytes','Cache-Control':'public, no-cache','ETag':etag};
  if(req.headers['if-none-match']===etag){res.writeHead(304,headers);return res.end();}
  const m=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range??'');
  let start=0,end=size-1,status=200;
  if(m&&(m[1]||m[2])){
    if(m[1]){start=Number(m[1]);if(m[2])end=Math.min(size-1,Number(m[2]));}else{start=Math.max(0,size-Number(m[2]));}
    if(start>end||start>=size){res.writeHead(416,{'Content-Range':`bytes */${size}`});return res.end();}
    status=206;headers['Content-Range']=`bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length']=end-start+1;res.writeHead(status,headers);
  if(req.method==='HEAD')return res.end();
  createReadStream(file,{start,end}).on('error',()=>res.destroy()).pipe(res);
}

if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  // Teleporting between maps is a developer tool; enable with ODYSSEY_DEV=1.
  const server=await createServer({warmQuestGuides:true,saveFile:process.env.SAVE_FILE||path.join(ROOT,'.saves/sessions.json'),devJump:process.env.ODYSSEY_DEV==='1',trustProxy:process.env.TRUST_PROXY==='1',
    // ODYSSEY_ADMINS="alice:4,bob:2" grants staff access levels (1–4) to those accounts.
    admins:Object.fromEntries((process.env.ODYSSEY_ADMINS??'').split(',').map(e=>e.trim().split(':')).filter(([n,l])=>n&&Number.isInteger(Number(l))).map(([n,l])=>[n.toLowerCase(),Math.max(0,Math.min(4,Number(l)))]))});
  const port=Number(process.env.PORT||8091), host=process.env.HOST||'127.0.0.1';
  server.listen(port,host,()=>console.log(`Odyssey Classic: http://${host}:${server.address().port}`));
  // Save the shared world before exiting (restarts, Ctrl+C).
  for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{server.closeAllConnections?.();server.close(()=>process.exit(0));setTimeout(()=>process.exit(0),3000).unref();});
}
