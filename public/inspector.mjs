// Odyssey Inspector: staff editors for the live world, modelled on the original
// client's frmMapProperties/frmMapAtt map editor and frmObject, frmMonster,
// frmNPC, frmMagic, frmPrefix/frmSuffix and frmHall forms.
const $=id=>document.getElementById(id);
const SESSION_KEY='odyssey.exploration.sessionId';
let sessionId=null,content=null,sheets=null,tab='maps',selected=null,draft=null,filter='';
const store={get:()=>{try{return localStorage.getItem(SESSION_KEY);}catch{return null;}},set:v=>{try{localStorage.setItem(SESSION_KEY,v);}catch{}}};

function h(tag,props={},...children){
  const el=document.createElement(tag);
  for(const [k,v] of Object.entries(props??{})){
    if(v==null||v===false)continue;
    if(k==='class')el.className=v;else if(k.startsWith('on'))el.addEventListener(k.slice(2),v);
    else if(k in el&&typeof v!=='string')el[k]=v;else el.setAttribute(k,v===true?'':v);
  }
  for(const c of children.flat())if(c!=null&&c!==false)el.append(c instanceof Node?c:String(c));
  return el;
}
async function api(path,body){
  const r=await fetch(path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify({sessionId,...body}):undefined,cache:'no-store'});
  const data=await r.json().catch(()=>({}));
  if(!r.ok){const e=new Error(data.error||`HTTP ${r.status}`);e.status=r.status;e.data=data;throw e;}
  return data;
}
const q=params=>'?'+new URLSearchParams({sessionId,...params});
let toastTimer;
function toast(text,error=false){const t=$('toast');t.textContent=text;t.classList.toggle('error',error);t.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.hidden=true,error?7000:3500);}

/* ---------------------------------------------------------------- artwork */
const img=src=>new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=src;});
function blackKey(image){const c=document.createElement('canvas');c.width=image.naturalWidth;c.height=image.naturalHeight;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(image,0,0);const p=x.getImageData(0,0,c.width,c.height);for(let i=0;i<p.data.length;i+=4)if(!p.data[i]&&!p.data[i+1]&&!p.data[i+2])p.data[i+3]=0;x.putImageData(p,0,0);return c;}
async function loadSheets(){
  const [tiles,sprites,objects,atts]=await Promise.all(['tiles','sprites','objects','atts'].map(n=>img(`/assets/${n}_rsc.png`)));
  return {tiles,overlay:blackKey(tiles),sprites:blackKey(sprites),objects:blackKey(objects),atts};
}
function icon(kind,number,size=24){
  const c=h('canvas',{width:32,height:32});c.style.width=c.style.height=size+'px';const x=c.getContext('2d');
  if(kind==='object'&&number>0)x.drawImage(sheets.objects,0,(number-1)*32,32,32,0,0,32,32);
  if(kind==='sprite'&&number>0)x.drawImage(sheets.sprites,96,(number-1)*32,32,32,0,0,32,32);
  if(kind==='att'&&number>0)x.drawImage(sheets.atts,((number-1)%7)*32,Math.floor((number-1)/7)*32,32,32,0,0,32,32);
  if(kind==='tile'&&number>0)x.drawImage(sheets.tiles,((number-1)%7)*32,Math.floor((number-1)/7)*32,32,32,0,0,32,32);
  return c;
}

/* ---------------------------------------------------------------- vocabularies (original editor captions) */
const OBJECT_TYPES=['None','Weapon','Shield','Armor','Helmet','Potion','Money','Key','Ring','Guild deed','Projectile weapon','Ammo'];
const OBJECT_DATA={1:['Durability (HP/10)','Strength'],2:['Durability (HP/10)','+Defense','+Magic defense'],3:['Durability (HP/10)','+Defense','+Magic defense'],4:['Durability (HP/10)','+Defense','+Magic defense'],
  5:['Potion type','Value'],7:['Unlimited use (0 = consumed)'],8:['Ring type','Durability / 10','Modifier'],10:['Strength','Ammo object','Ammo object 2','Ammo object 3'],11:['Bonus','Max','Projectile type']};
const POTION=['Gives HP','Takes HP','Gives mana','Takes mana','Gives energy','Takes energy'],RING=['Attack','Defense','Magic defense'];
const OBJECT_FLAGS=["Can't repair",'Indestructible','Undroppable','Two handed',"Can't bank",'Locked',"Can't trade"];
const MONSTER_FLAGS=['Guard (only criminals)','Supersight','Runner','Friendly','Elite','Fast hit','Attacks monsters','Flag 7'];
const NPC_FLAGS=['Banker','Can repair','Can sell to'];
const CLASSES=['Knight','Mage','Rogue','Cleric'];
const MOD_TYPES={8:'Max HP',9:'Max energy',10:'Max mana',11:'Damage',12:'Defense',13:'Magic defense'};
const MAP_FLAGS=['Friendly','Indoors','Always dark','Monsters start on map','Double monsters',"Can't attack monsters",'Anyone can fight (PK)','Arena'];
const MAP_FLAGS2=['Raining','Snowing',"Don't reset",'Flag 3','Flag 4','Flag 5','Flag 6','Flag 7'];
const ATT_NAMES={0:'None',1:'Wall',2:'Warp',3:'Key door',4:'Door',5:'Keep',6:'No attack',7:'Object',8:'Touch plate',9:'Damage',10:'No monster',11:'Script',12:'Click',13:'Fish',14:'Ore',15:'Wall (arrows pass)',16:'Tree',17:'Directional wall',18:'Attribute 18',19:'Light',20:'Light dampening',21:'Attribute 21',22:'Attribute 22'};

/* ---------------------------------------------------------------- generic helpers */
const kindKey=k=>['magic','prefix','suffix'].includes(k)?'Number':'id';
const nameOf=(k,r)=>k==='magic'||k==='prefix'||k==='suffix'?r.Name:r.name;
const getPath=(o,p)=>p.reduce((v,k)=>v?.[k],o);
function setPath(o,p,v){let t=o;for(const k of p.slice(0,-1))t=t[k];t[p.at(-1)]=v;}
function num(path,{min=0,max=2147483647,label,hint,onchange}={}){
  const v=getPath(draft,path);
  return h('label',{class:'field'},label??path.at(-1),h('input',{type:'number',min,max,step:1,value:v??0,oninput:e=>{const n=Number(e.target.value);if(Number.isInteger(n)){setPath(draft,path,n);onchange?.(n);}}}),hint?h('small',{},hint):null);
}
function txt(path,{label,max=255,wide=false,area=false}={}){
  const v=getPath(draft,path)??'';const input=area?h('textarea',{rows:3,maxlength:max,value:v}):h('input',{maxlength:max,value:v});
  input.addEventListener('input',e=>setPath(draft,path,e.target.value));
  return h('label',{class:`field${wide||area?' wide':''}`},label??path.at(-1),input);
}
function bits(path,names,{label}={}){
  const v=getPath(draft,path)??0;
  return h('div',{class:'field wide'},label??path.at(-1),h('div',{class:'checks'},names.map((n,i)=>h('label',{},h('input',{type:'checkbox',checked:!!(v&(1<<i)),onchange:e=>{const cur=getPath(draft,path);setPath(draft,path,e.target.checked?cur|(1<<i):cur&~(1<<i));}}),n))));
}
function pick(path,options,{label,onchange}={}){
  const v=getPath(draft,path);
  return h('label',{class:'field'},label??path.at(-1),h('select',{onchange:e=>{setPath(draft,path,Number(e.target.value));onchange?.(Number(e.target.value));}},options.map(([value,text])=>h('option',{value,selected:value===v},text))));
}
const objectOptions=()=>[[0,'(none)'],...content.objects.map(o=>[o.id,`${o.id} · ${o.name}`])];
const monsterOptions=()=>[[0,'(none)'],...content.monsters.map(m=>[m.id,`${m.id} · ${m.name}`])];
const npcOptions=()=>[[0,'(none)'],...content.npcs.map(n=>[n.id,`${n.id} · ${n.name}`])];
// Anything a form doesn't label explicitly is still editable, inferred from its value.
function inferred(path,value){
  if(typeof value==='number')return num(path);
  if(typeof value==='string')return txt(path,{wide:value.length>40});
  if(typeof value==='boolean')return h('label',{class:'field'},path.at(-1),h('input',{type:'checkbox',checked:value,onchange:e=>setPath(draft,path,e.target.checked)}));
  if(Array.isArray(value)&&value.every(v=>typeof v!=='object'))return h('div',{class:'field wide'},path.at(-1),h('div',{class:'checks'},value.map((v,i)=>inferred([...path,i],v))));
  if(value&&typeof value==='object')return h('div',{class:'field wide'},path.at(-1),h('div',{class:'form'},Object.entries(value).map(([k,v])=>inferred([...path,k],v))));
  return null;
}

/* ---------------------------------------------------------------- shell */
function edited(kind,id){return content.edited[kind]?.includes(id);}
function renderList(){
  const list=$('list'),f=filter.toLowerCase();
  if(tab==='world'){renderFlagList();return;}
  if(tab==='scripts'){
    const edits=new Set(content.edited.scripts??[]);
    list.replaceChildren(...content.scripts.filter(n=>n.toLowerCase().includes(f)).slice(0,800).map(n=>h('li',{'aria-selected':String(selected===n),onclick:()=>openScript(n)},h('span',{class:'name'},n),edits.has(n)?h('span',{class:'edited'},'edited'):null)));return;
  }
  const records=tab==='maps'?content.maps:content[tab],key=tab==='maps'?'id':kindKey(tab);
  const rows=records.filter(r=>String(r[key]).includes(f)||String(nameOf(tab,r)??'').toLowerCase().includes(f)).slice(0,2000);
  list.replaceChildren(...rows.map(r=>{
    const id=r[key],pic=tab==='objects'?icon('object',r.sprite):tab==='monsters'?icon('sprite',r.sprite):null;
    return h('li',{'aria-selected':String(selected===id),onclick:()=>openRecord(id)},h('span',{class:'id'},id),pic,h('span',{class:'name'},nameOf(tab,r)||'(unnamed)'),edited(tab,id)?h('span',{class:'edited'},'edited'):null);
  }));
}
function switchTab(next){
  if(tab==='scripts'&&!confirmDiscard())return;
  if(tab==='world'&&next!=='world'&&!leaveWorldEditor())return;
  script.dirty=false;tab=next;selected=null;draft=null;filter='';$('search').value='';
  for(const b of document.querySelectorAll('#tabs button'))b.setAttribute('aria-selected',String(b.dataset.tab===tab));
  $('new-record').hidden=tab==='world';$('search').placeholder=tab==='world'?'Flag number or script name':'Search by name or number';worldView.dirty=false;
  $('editor').replaceChildren(h('p',{class:'muted'},tab==='scripts'?'Select a script to view or edit it, or create a new one.':tab==='world'?'Choose the world options, or a world flag to view or change it.':'Select a record on the left, or create a new one.'));
  clearInterval(flagView.timer);
  if(tab==='world'){selected='options';loadFlags();openWorldOptions();flagView.timer=setInterval(()=>{if(tab==='world')loadFlags();},5000);return;}
  renderList();
}
for(const b of document.querySelectorAll('#tabs button'))b.addEventListener('click',()=>switchTab(b.dataset.tab));
$('search').addEventListener('input',e=>{filter=e.target.value;renderList();});
$('new-record').addEventListener('click',async()=>{
  if(tab==='world')return;
  if(tab==='scripts')return newScript();
  try{const {record}=await api('/api/inspector/new',{kind:tab});selected=record[tab==='maps'?'id':kindKey(tab)];draft=record;
    if(tab==='maps')openMapEditor(record,{isNew:true});else renderRecord(true);}catch(e){toast(e.message,true);}
});

async function save(kind,id){
  try{
    const r=await api('/api/inspector/save',{kind,id,record:draft});
    draft=structuredClone(r.record);
    if(kind==='maps'){const at=content.maps.findIndex(m=>m.id===id),entry={id,name:r.record.name,exits:r.record.exits};if(at>=0)content.maps[at]=entry;else{content.maps.push(entry);content.maps.sort((a,b)=>a.id-b.id);}}
    else{const list=content[kind],key=kindKey(kind),at=list.findIndex(x=>x[key]===id);if(at>=0)list[at]=structuredClone(r.record);else{list.push(structuredClone(r.record));list.sort((a,b)=>a[key]-b[key]);}}
    if(!edited(kind,id))content.edited[kind].push(id);
    toast(r.message);renderList();if(kind!=='maps')renderRecord();
  }catch(e){toast(e.message,true);}
}
async function revert(kind,id){
  try{
    const r=await api('/api/inspector/revert',{kind,id});content.edited[kind]=content.edited[kind].filter(x=>x!==id);toast(r.message);
    if(r.record){draft=structuredClone(r.record);if(kind==='maps')openRecord(id);else{const list=content[kind],at=list.findIndex(x=>x[kindKey(kind)]===id);if(at>=0)list[at]=structuredClone(r.record);renderRecord();}}
    renderList();
  }catch(e){toast(e.message,true);}
}

/* ---------------------------------------------------------------- world flags */
// World.Flag(0–255): the server-wide table scripts share through GetFlag/SetFlag
// (quests, events, scores). Values change live, so the list refreshes itself.
const flagView={data:null,timer:null,dirty:false};
async function loadFlags(){
  try{flagView.data=await api('/api/inspector/flags'+q({}));}catch(e){toast(e.message,true);return;}
  renderFlagList();
  if(Number.isInteger(selected)&&!flagView.dirty&&!$('editor').contains(document.activeElement))renderFlag(selected);
}
function flagScripts(i){const d=flagView.data;return {reads:d.reads[i]??[],writes:d.writes[i]??[]};}
function renderFlagList(){
  const d=flagView.data;if(!d){$('list').replaceChildren(h('li',{class:'muted'},'Loading…'));return;}
  const f=filter.trim().toLowerCase();
  const rows=d.flags.map((value,i)=>({i,value,...flagScripts(i)})).filter(r=>!f||String(r.i)===f||String(r.i).startsWith(f)&&/^\d+$/.test(f)||[...r.reads,...r.writes].some(n=>n.toLowerCase().includes(f)));
  const options=h('li',{class:'world-options-item','aria-selected':String(selected==='options'),onclick:()=>{if(!leaveWorldEditor())return;selected='options';renderFlagList();openWorldOptions();}},h('span',{class:'name'},'World options'));
  $('list').replaceChildren(options,h('li',{class:'list-heading'},'World flags'),...rows.map(r=>{
    const used=new Set([...r.reads,...r.writes]).size;
    return h('li',{'aria-selected':String(selected===r.i),onclick:()=>{if(selected!==r.i&&!leaveWorldEditor())return;selected=r.i;renderFlagList();renderFlag(r.i);}},
      h('span',{class:'id'},r.i),h('span',{class:r.value?'name flag-set':'name flag-zero'},String(r.value)),used?h('span',{class:'edited'},`${used} script${used===1?'':'s'}`):null);
  }));
}
function renderFlag(i){
  const d=flagView.data,value=d.flags[i],{reads,writes}=flagScripts(i),editable=d.editable;
  const input=h('input',{type:'number',min:-2147483648,max:2147483647,step:1,value:String(value),readOnly:!editable,'aria-label':`Value of world flag ${i}`,
    oninput:()=>{flagView.dirty=input.value!==String(value);}});
  const set=async v=>{
    if(!Number.isInteger(v)||v<-2147483648||v>2147483647){toast('Use a whole number from −2147483648 to 2147483647.',true);return;}
    try{const r=await api('/api/inspector/flag-set',{index:i,value:v});flagView.dirty=false;d.flags[i]=r.value;toast(r.message);renderFlagList();renderFlag(i);}catch(e){toast(e.message,true);}
  };
  input.addEventListener('keydown',e=>{if(e.key==='Enter'&&editable)set(Number(input.value));});
  const links=names=>names.length?h('ul',{class:'flag-scripts'},names.map(n=>h('li',{},h('a',{href:'#',onclick:e=>{e.preventDefault();if(!leaveWorldEditor())return;switchTab('scripts');openScript(n);}},n)))):h('p',{class:'muted'},'None.');
  $('editor').replaceChildren(
    h('h2',{},`World flag ${i}`),
    h('div',{class:'bar'},
      h('label',{class:'field'},'Value ',input),
      editable?h('button',{class:'primary',onclick:()=>set(Number(input.value))},'Save'):null,
      editable&&value!==0?h('button',{class:'danger',onclick:()=>set(0)},'Clear (0)'):null,
      h('button',{onclick:()=>{flagView.dirty=false;loadFlags();}},'Refresh'),
      h('span',{class:'spacer'}),
      h('span',{class:'muted'},editable?'Applies to the live world at once and is saved with it.':'Read-only: changing world flags needs access level 2 (God).')),
    h('p',{class:'muted'},'World flags are one server-wide table of 256 numbers that scripts share through GetFlag and SetFlag. The value updates every few seconds while scripts run.'),
    h('h3',{},'Read by (GetFlag)'),links(reads),
    h('h3',{},'Set by (SetFlag)'),links(writes),
    d.computed.length?h('p',{class:'muted'},`These scripts also use world flags whose number is computed while they run, so they are not listed per flag: ${d.computed.join(', ')}.`):null);
}

// World options: the original server's "Odyssey Server Options" form (the Data row).
const worldView={data:null,draft:null,dirty:false,errors:{}};
function leaveWorldEditor(){
  if((flagView.dirty||worldView.dirty)&&!confirm('Discard your unsaved changes?'))return false;
  flagView.dirty=false;worldView.dirty=false;return true;
}
async function openWorldOptions(){
  try{worldView.data=await api('/api/inspector/world'+q({}));}catch(e){toast(e.message,true);return;}
  worldView.draft=structuredClone(worldView.data.options);worldView.dirty=false;worldView.errors={};renderWorldOptions();
}
function renderWorldOptions(){
  const {fields,groups,defaults,editable}=worldView.data,draft=worldView.draft;
  const objectName=id=>id>0?(content.objects.find(o=>o.id===id)?.name??'no such object'):'none';
  const mapName=id=>content.maps.find(m=>m.id===id)?.name||(id>=1&&id<=3000?'blank map':'');
  const field=f=>{
    const hint=h('small',{class:'muted'}),err=h('small',{class:'field-error'},worldView.errors[f.key]??'');
    const describe=()=>{const v=draft[f.key];hint.textContent=[f.kind==='object'?objectName(v):f.key.startsWith('StartLocationMap')?mapName(v):'',v!==defaults[f.key]?`original: ${f.kind==='text'?`“${defaults[f.key]}”`:defaults[f.key]}`:''].filter(Boolean).join(' · ');};
    const input=f.kind==='text'
      ?h('input',{value:draft[f.key],maxlength:f.max,readOnly:!editable,'aria-label':f.label,class:'wide-input'})
      :h('input',{type:'number',value:String(draft[f.key]),min:f.min,max:f.max,step:1,readOnly:!editable,'aria-label':f.label});
    input.addEventListener('input',()=>{draft[f.key]=f.kind==='text'?input.value:Number(input.value);worldView.dirty=true;err.textContent='';describe();});
    describe();
    return h('label',{class:f.kind==='text'?'field wide':'field',title:f.note||''},
      h('span',{},f.label,draft[f.key]!==defaults[f.key]?h('span',{class:'pill'},'changed'):null),input,hint,f.note?h('small',{},f.note):null,err);
  };
  const save=async()=>{
    try{const r=await api('/api/inspector/world-save',{options:draft});worldView.data.options=r.options;worldView.data.edited=r.edited;worldView.draft=structuredClone(r.options);worldView.dirty=false;worldView.errors={};toast(r.message);renderWorldOptions();}
    catch(e){worldView.errors=Object.fromEntries((e.data?.errors??[]).map(x=>[x.key,x.message]));toast(e.message,true);renderWorldOptions();}
  };
  const revert=async()=>{
    if(!confirm('Set every world option back to the original value?'))return;
    try{const r=await api('/api/inspector/world-revert',{});worldView.data.options=r.options;worldView.data.edited=r.edited;worldView.draft=structuredClone(r.options);worldView.dirty=false;worldView.errors={};toast(r.message);renderWorldOptions();}
    catch(e){toast(e.message,true);}
  };
  const sections=groups.map(g=>{
    const list=fields.filter(f=>f.group===g);
    if(g==='Start locations'||g==='Starting objects'){
      const per=g==='Start locations'?4:2;
      const rows=[];for(let i=0;i<list.length;i+=per)rows.push(h('div',{class:'form row-form'},list.slice(i,i+per).map(field)));
      return h('fieldset',{class:'world-group'},h('legend',{},g),...rows);
    }
    return h('fieldset',{class:'world-group'},h('legend',{},g),h('div',{class:'form'},list.map(field)));
  });
  $('editor').replaceChildren(
    h('h2',{},'World options'),
    h('div',{class:'bar'},
      editable?h('button',{class:'primary',onclick:save},'Save'):null,
      editable&&worldView.data.edited.length?h('button',{class:'danger',onclick:revert},'Revert all to original'):null,
      worldView.data.edited.length?h('span',{class:'pill'},`${worldView.data.edited.length} changed`):null,
      h('span',{class:'spacer'}),
      h('span',{class:'muted'},editable?'Applies to the live world when saved; everyone online is recalculated.':'Read-only: changing world options needs access level 3.')),
    h('p',{class:'muted'},'The original server\'s options (the World data row). World flags are listed on the left, below these options.'),
    ...sections);
}

/* ---------------------------------------------------------------- record editors */
async function openRecord(id){
  selected=id;renderList();
  if(tab==='maps'){try{const {map}=await api('/api/inspector/map'+q({id}));draft=structuredClone(map);openMapEditor(map);}catch(e){toast(e.message,true);}return;}
  draft=structuredClone(content[tab].find(r=>r[kindKey(tab)]===id));renderRecord();
}
function header(title,kind,id,isNew,extra=[]){
  return [h('h2',{},title),h('div',{class:'bar'},
    h('button',{class:'primary',onclick:()=>save(kind,id)},isNew?'Create':'Save'),
    edited(kind,id)?h('button',{class:'danger',onclick:()=>revert(kind,id)},'Revert to original'):null,
    edited(kind,id)?h('span',{class:'pill'},'edited'):null,...extra,h('span',{class:'spacer'}),
    h('span',{class:'muted'},kind==='prefix'||kind==='suffix'?'Applies after a server restart.':'Applies to the live world when saved.'))];
}
function renderRecord(isNew=false){
  const ed=$('editor'),id=draft[kindKey(tab)];
  const done=new Set();const mark=(...k)=>k.forEach(x=>done.add(x));const rest=()=>Object.entries(draft).filter(([k])=>!done.has(k)).map(([k,v])=>inferred([k],v));
  let body;
  if(tab==='objects'){
    mark('id','name','description','sprite','type','data','classRestrictionMask','levelRequired','sellPrice','flags');
    const labels=OBJECT_DATA[draft.type]??[];
    const dataField=i=>draft.type===5&&i===0?pick(['data',0],POTION.map((n,j)=>[j,n]),{label:labels[0]}):draft.type===8&&i===0?pick(['data',0],RING.map((n,j)=>[j,n]),{label:labels[0]})
      :draft.type===10&&i>0?pick(['data',i],objectOptions(),{label:labels[i]}):num(['data',i],{max:255,label:labels[i]??`Data ${i+1} (unused)`});
    const preview=h('div',{class:'swatch'},icon('object',draft.sprite,32),h('span',{class:'muted'},'Picture'));
    body=[h('div',{class:'form'},txt(['name'],{label:'Name',max:30}),num(['sprite'],{label:'Picture',min:0,max:997,onchange:()=>preview.replaceChildren(icon('object',draft.sprite,32))}),
      pick(['type'],OBJECT_TYPES.map((n,i)=>[i,n]),{label:'Type',onchange:()=>renderRecord(isNew)}),num(['levelRequired'],{label:'Level required',max:255}),num(['sellPrice'],{label:'Sell price'}),
      txt(['description'],{label:'Description',area:true})),preview,h('h3',{},'Data'),h('div',{class:'form'},[0,1,2,3].map(dataField)),
      h('h3',{},'Flags'),h('div',{class:'form'},bits(['flags'],OBJECT_FLAGS,{label:'Flags'}),bits(['classRestrictionMask'],CLASSES,{label:'Cannot be used by'}))];
  }else if(tab==='monsters'){
    mark('id','name','description','sprite','hp','strength','armor','speed','sight','agility','magicDefense','experience','flags','loot','version');
    const preview=h('div',{class:'swatch'},icon('sprite',draft.sprite,32));
    body=[h('div',{class:'form'},txt(['name'],{label:'Name',max:30}),num(['sprite'],{label:'Sprite',min:0,max:643,onchange:()=>preview.replaceChildren(icon('sprite',draft.sprite,32))}),
      ...[['hp','HP'],['strength','Strength'],['armor','Armor'],['magicDefense','Magic defense'],['speed','Speed'],['sight','Sight'],['agility','Agility'],['experience','Experience']].map(([k,l])=>num([k],{label:l})),
      txt(['description'],{label:'Description',area:true})),preview,h('h3',{},'Flags'),bits(['flags'],MONSTER_FLAGS,{label:'Flags'}),
      h('h3',{},'Loot (one roll per slot)'),h('div',{class:'rows'},draft.loot.map((l,i)=>h('div',{class:'row'},`Slot ${l.slot}`,pick(['loot',i,'objectId'],objectOptions(),{label:'Object'}),num(['loot',i,'value'],{label:'Value / amount'}))))];
  }else if(tab==='npcs'){
    mark('id','name','greeting','farewell','sayings','flags','offers');
    body=[h('div',{class:'form'},txt(['name'],{label:'Name',max:30}),bits(['flags'],NPC_FLAGS,{label:'Services'}),txt(['greeting'],{label:'Join text',area:true}),txt(['farewell'],{label:'Leave text',area:true})),
      h('h3',{},'Say texts (spoken after players talk)'),h('div',{class:'form'},draft.sayings.map((_,i)=>txt(['sayings',i],{label:`Say text ${i+1}`,wide:true}))),
      h('h3',{},'Sale items'),h('div',{class:'rows'},draft.offers.map((o,i)=>h('div',{class:'row'},`#${o.index}`,pick(['offers',i,'giveObjectId'],objectOptions(),{label:'Gives'}),num(['offers',i,'giveValue'],{label:'Amount'}),
        pick(['offers',i,'takeObjectId'],objectOptions(),{label:'For'}),num(['offers',i,'takeValue'],{label:'Amount'}),
        ...Object.keys(o).filter(k=>!['index','giveObjectId','giveValue','takeObjectId','takeValue'].includes(k)).map(k=>inferred(['offers',i,k],o[k])))))];
  }else if(tab==='magic'){
    mark('Number','Name','Level','Class','Description','CastTimer','Icon','IconType','Version');
    body=[h('div',{class:'form'},txt(['Name'],{label:'Name',max:30}),num(['Level'],{label:'Level',max:255}),num(['CastTimer'],{label:'Cast timer'}),num(['Icon'],{label:'Icon'}),num(['IconType'],{label:'Icon type',max:255}),
      txt(['Description'],{label:'Description',area:true})),bits(['Class'],CLASSES,{label:'Classes that can cast'}),
      h('p',{class:'muted'},'The spell itself is the original script ',h('a',{href:'#',class:'link',onclick:e=>{e.preventDefault();switchTab('scripts');openScript(`SPELL${id}`);}},`SPELL${id}`),'.')];
  }else if(tab==='prefix'||tab==='suffix'){
    mark('Number','Name','ModificationType','ModificationValue');
    body=[h('div',{class:'form'},txt(['Name'],{label:'Name',max:30}),pick(['ModificationType'],[...new Set([draft.ModificationType,...Object.keys(MOD_TYPES).map(Number)])].map(t=>[t,MOD_TYPES[t]??`Type ${t}`]),{label:'Modifies'}),num(['ModificationValue'],{label:'By',min:-2147483648}))];
  }else if(tab==='halls'){
    mark('id','name','price','upkeep','start');
    body=[h('div',{class:'form'},txt(['name'],{label:'Name',max:15}),num(['price'],{label:'Price (guild bank)'}),num(['upkeep'],{label:'Daily upkeep'}),
      num(['start','map'],{label:'Start map',max:3000}),num(['start','x'],{label:'Start X',max:11}),num(['start','y'],{label:'Start Y',max:11})),
      h('p',{class:'muted'},'A map belongs to a hall when it has a touch plate whose third value is this hall number.')];
  }
  const extras=rest().filter(Boolean);
  ed.replaceChildren(...[...header(`${isNew?'New ':''}${nameOf(tab,draft)||'(unnamed)'} · #${id}`,tab,id,isNew),...body,extras.length?h('h3',{},'Other fields'):null,extras.length?h('div',{class:'form'},extras):null].filter(Boolean));
}

/* ---------------------------------------------------------------- scripts (original EDITSCRIPT) */
// Staff with access 2+ edit and save scripts; every save is syntax- and
// compile-checked by the server first, as the original client compiled with MBSC.
const script={name:null,saved:'',dirty:false,isNew:false,checkTimer:null,checkSerial:0,errors:[]};
const canEditScripts=()=>(content.access??0)>=(content.scriptEditAccess??2);
function confirmDiscard(){return !script.dirty||confirm(`Discard unsaved changes to ${script.name||'the new script'}?`);}
async function openScript(name){
  if(!confirmDiscard())return;
  selected=name;renderList();
  try{const r=await api('/api/inspector/script'+q({name}));renderScript({name:r.name,source:r.source,edited:r.edited,original:r.original});}
  catch(e){toast(e.message,true);}
}
addEventListener('beforeunload',e=>{if(script.dirty||flagView.dirty||worldView.dirty){e.preventDefault();e.returnValue='';}});
function newScript(){
  if(!confirmDiscard())return;
  selected=null;renderList();
  renderScript({name:'',source:'Sub Main(Player As Long)\r\n\r\nEnd Sub\r\n',edited:false,original:false,isNew:true});
}
function renderScript({name,source,edited,original,isNew=false}){
  Object.assign(script,{name,saved:source,dirty:false,isNew,errors:[]});
  const editable=canEditScripts();
  const nameInput=isNew?h('input',{id:'script-name',maxlength:25,placeholder:'SCRIPT_NAME (e.g. MAP12_5_5)','aria-label':'Script name',oninput:e=>{e.target.value=e.target.value.toUpperCase();script.name=e.target.value;script.dirty=true;}}):null;
  const area=h('textarea',{id:'script-source',class:'code-input',spellcheck:'false',autocomplete:'off',wrap:'off','aria-label':`Source of ${name||'new script'}`,readOnly:!editable});
  area.value=source.replace(/\r\n/g,'\n');
  const gutter=h('pre',{class:'code-gutter','aria-hidden':'true'});
  const status=h('p',{id:'script-status',class:'script-status',role:'status'});
  const errors=h('ol',{id:'script-errors',class:'script-errors','aria-label':'Script errors'});
  const lines=()=>{const n=area.value.split('\n').length;gutter.textContent=Array.from({length:n},(_,i)=>i+1).join('\n');};
  area.addEventListener('scroll',()=>{gutter.scrollTop=area.scrollTop;});
  area.addEventListener('input',()=>{lines();script.dirty=area.value!==script.saved.replace(/\r\n/g,'\n')||isNew;scheduleCheck();});
  area.addEventListener('keydown',e=>{
    if(e.key==='Tab'&&!e.shiftKey&&!area.readOnly){e.preventDefault();area.setRangeText('\t',area.selectionStart,area.selectionEnd,'end');area.dispatchEvent(new Event('input'));}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();saveScript();}
  });
  const bar=h('div',{class:'bar'},
    editable?h('button',{class:'primary',onclick:saveScript},isNew?'Create':'Save'):null,
    h('button',{onclick:()=>runCheck(true)},'Check syntax'),
    editable&&edited?h('button',{class:'danger',onclick:revertScript},original?'Revert to original':'Remove script'):null,
    editable&&!isNew?h('button',{class:'danger',onclick:deleteScript},'Delete'):null,
    edited?h('span',{class:'pill'},original?'edited':'new'):null,
    h('span',{class:'spacer'}),
    h('span',{class:'muted'},editable?'Ctrl+S saves. Saved scripts run immediately.':'Read-only: editing scripts needs access level 2 (God).'));
  $('editor').replaceChildren(h('h2',{},isNew?'New script':name),isNew?h('label',{class:'field'},'Name ',nameInput):h('p',{class:'muted'},hookHelp(name)),
    bar,status,errors,h('div',{class:'code-editor'},gutter,area));
  lines();runCheck(false);
  if(isNew)nameInput.focus();
}
function scheduleCheck(){clearTimeout(script.checkTimer);script.checkTimer=setTimeout(()=>runCheck(false),500);}
async function runCheck(announce){
  const area=$('script-source');if(!area)return;
  const serial=++script.checkSerial;
  try{
    const r=await api('/api/inspector/script-check',{name:script.name||'NEW_SCRIPT',source:area.value.replace(/\n/g,'\r\n')});
    if(serial!==script.checkSerial)return;
    showErrors(r.errors);if(announce&&r.ok)toast('No errors found.');
  }catch(e){if(serial===script.checkSerial)toast(e.message,true);}
}
function showErrors(errors){
  script.errors=errors;
  const list=$('script-errors'),status=$('script-status');if(!list)return;
  status.textContent=errors.length?`${errors.length} error${errors.length===1?'':'s'} — the script cannot be saved until ${errors.length===1?'it is':'they are'} fixed.`:'No errors.';
  status.classList.toggle('bad',errors.length>0);status.classList.toggle('good',errors.length===0);
  list.replaceChildren(...errors.map(e=>h('li',{},h('button',{type:'button',class:'link',onclick:()=>jumpTo(e.line,e.column)},`Line ${e.line}, column ${e.column}`),`: ${e.message}`)));
}
function jumpTo(line,column){
  const area=$('script-source');if(!area)return;
  const rows=area.value.split('\n');let at=0;for(let i=0;i<Math.min(line-1,rows.length);i++)at+=rows[i].length+1;
  at+=Math.max(0,Math.min(column-1,(rows[line-1]??'').length));
  area.focus();area.setSelectionRange(at,at);
  const lineHeight=parseFloat(getComputedStyle(area).lineHeight)||17;area.scrollTop=Math.max(0,(line-4)*lineHeight);
}
async function saveScript(){
  const area=$('script-source');if(!area||!canEditScripts())return;
  const name=(script.name||'').trim();
  if(!/^[A-Za-z0-9_]{1,25}$/.test(name)){toast('Give the script a name: 1–25 letters, digits or underscores.',true);$('script-name')?.focus();return;}
  if(script.isNew&&content.scripts.includes(name.toUpperCase())&&!confirm(`${name.toUpperCase()} already exists. Replace it?`))return;
  try{
    const r=await api('/api/inspector/script-save',{name,source:area.value.replace(/\n/g,'\r\n')});
    afterScriptChange(r);toast(r.message);
  }catch(e){
    if(e.data?.errors)showErrors(e.data.errors);
    toast(e.message,true);
  }
}
async function revertScript(){
  if(!confirm(`Revert ${script.name} and lose its edits?`))return;
  try{const r=await api('/api/inspector/script-revert',{name:script.name});afterScriptChange(r);toast(r.message);}catch(e){toast(e.message,true);}
}
async function deleteScript(){
  if(!confirm(`Delete ${script.name}? Players will no longer trigger it. You can revert this later.`))return;
  try{const r=await api('/api/inspector/script-save',{name:script.name,source:''});afterScriptChange(r);toast(r.message);}catch(e){toast(e.message,true);}
}
function afterScriptChange(r){
  const scripts=new Set(content.scripts);if(r.exists)scripts.add(r.name);else scripts.delete(r.name);content.scripts=[...scripts].sort();
  const edited=new Set(content.edited.scripts??[]);if(r.edited)edited.add(r.name);else edited.delete(r.name);content.edited.scripts=[...edited];
  script.dirty=false;selected=r.exists?r.name:null;renderList();
  if(r.exists)renderScript({name:r.name,source:r.source,edited:r.edited,original:r.original});
  else $('editor').replaceChildren(h('p',{class:'muted'},`${r.name} no longer exists.`),r.edited?h('div',{class:'bar'},h('button',{onclick:()=>{script.name=r.name;revertScript();}},'Undo delete (revert)')):null);
}
function hookHelp(n){
  if(/^MAP\d+_\d+_\d+$/.test(n))return 'Runs when a player steps onto that script tile.';
  const m=/^(USEOBJ|GETOBJ|DROPOBJ|SPELL|JOINMAP|PARTMAP|MAPSAY|MONSTERDIE|MONSTERSEE|ATTACKMONSTER|MONSTERKILL)(\d+)$/.exec(n);
  const what={USEOBJ:'Runs when a player uses object',GETOBJ:'Runs when a player picks up object',DROPOBJ:'Runs when a player drops object',SPELL:'Runs when a player casts spell',JOINMAP:'Runs when a player enters map',PARTMAP:'Runs when a player leaves map',MAPSAY:'Runs when a player speaks on map',MONSTERDIE:'Runs when monster dies:',MONSTERSEE:'Runs when monster notices a player:',ATTACKMONSTER:'Runs when a player attacks monster',MONSTERKILL:'Runs when monster kills a player:'};
  return m?`${what[m[1]]} ${m[2]}.`:'Helper script, called from other scripts and timers.';
}

/* ---------------------------------------------------------------- map editor (frmMain map edit + frmMapAtt + frmMapProperties) */
const LAYERS=[['ground','Ground'],['ground2','Ground 2'],['bg1','Background 1'],['bg2','Background 2'],['fg1','Foreground 1'],['fg2','Foreground 2'],['att','Attribute'],['att2','Attribute 2']];
const ed={layer:'ground',tile:1,att:1,attData:[0,0,0,0],show:Object.fromEntries(LAYERS.map(([k])=>[k,true])),grid:false,undo:[],redo:[],painting:false,canvas:null};
function snapshot(){ed.undo.push(JSON.stringify(draft.tiles));if(ed.undo.length>200)ed.undo.shift();ed.redo=[];}
function applyUndo(from,to){if(!from.length)return;to.push(JSON.stringify(draft.tiles));draft.tiles=JSON.parse(from.pop());drawMap();}
function drawMap(){
  const c=ed.canvas;if(!c)return;const x=c.getContext('2d');x.imageSmoothingEnabled=false;x.fillStyle='#000';x.fillRect(0,0,384,384);
  for(const l of ['ground','ground2','bg1','bg2','fg1','fg2']){if(!ed.show[l])continue;
    for(const t of draft.tiles){const v=t[l];if(v>0)x.drawImage(l==='ground'?sheets.tiles:sheets.overlay,((v-1)%7)*32,Math.floor((v-1)/7)*32,32,32,t.x*32,t.y*32,32,32);}}
  // Attributes: full tiles while painting them, small corner badges otherwise.
  const full=ed.layer==='att'||ed.layer==='att2';x.globalAlpha=full?.75:.9;
  for(const t of draft.tiles){
    if(ed.show.att&&t.att>0)x.drawImage(sheets.atts,((t.att-1)%7)*32,Math.floor((t.att-1)/7)*32,32,32,t.x*32,t.y*32,full?32:13,full?32:13);
    if(ed.show.att2&&t.att2>0)x.drawImage(sheets.atts,((t.att2-1)%7)*32,Math.floor((t.att2-1)/7)*32,32,32,t.x*32+(full?12:19),t.y*32+(full?12:19),full?20:13,full?20:13);
  }
  x.globalAlpha=1;
  if(ed.grid){x.strokeStyle='#ffffff30';for(let i=1;i<12;i++){x.beginPath();x.moveTo(i*32+.5,0);x.lineTo(i*32+.5,384);x.moveTo(0,i*32+.5);x.lineTo(384,i*32+.5);x.stroke();}}
}
function tileAt(e){const r=ed.canvas.getBoundingClientRect(),tx=Math.floor((e.clientX-r.left)/r.width*12),ty=Math.floor((e.clientY-r.top)/r.height*12);return tx>=0&&tx<12&&ty>=0&&ty<12?draft.tiles[ty*12+tx]:null;}
function paint(t){
  if(!t)return false;
  if(ed.layer==='att'||ed.layer==='att2'){const same=t[ed.layer]===ed.att&&(ed.layer==='att2'||t.attData.every((v,i)=>v===ed.attData[i]));if(same)return false;t[ed.layer]=ed.att;if(ed.layer==='att')t.attData=ed.att?[...ed.attData]:[0,0,0,0];return true;}
  if(t[ed.layer]===ed.tile)return false;t[ed.layer]=ed.tile;return true;
}
function fill(start){
  const key=t=>ed.layer==='att'?`${t.att}:${t.attData}`:String(t[ed.layer]),target=key(start),seen=new Set(),stack=[start];snapshot();
  while(stack.length){const t=stack.pop();if(seen.has(t)||key(t)!==target)continue;seen.add(t);paint(t);for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){const nx=t.x+dx,ny=t.y+dy;if(nx>=0&&nx<12&&ny>=0&&ny<12)stack.push(draft.tiles[ny*12+nx]);}}
  drawMap();
}
function eyedrop(t){
  if(ed.layer==='att'){ed.att=t.att;ed.attData=[...t.attData];}else if(ed.layer==='att2')ed.att=t.att2;else ed.tile=t[ed.layer];
  renderTools();
}
function describeTile(t){
  if(!t)return '';
  const data=t.attData;let extra='';
  if(t.att===2)extra=` → map ${data[0]*256+data[1]} (${data[2]}, ${data[3]})`;
  if(t.att===3)extra=` → key object ${data[0]+data[1]*256}`;
  if(t.att===8)extra=` → opens (${data[0]}, ${data[1]})${data[2]?` · hall ${data[2]}`:''}`;
  if(t.att===9)extra=` → ${data[0]} damage`;
  const script=t.att===11||t.att2===11?`\nScript MAP${draft.id}_${t.x}_${t.y}${content.scripts.includes(`MAP${draft.id}_${t.x}_${t.y}`)?'':' (no script exists)'}`:'';
  return `Tile (${t.x}, ${t.y}) · ground ${t.ground}/${t.ground2} · background ${t.bg1}/${t.bg2} · foreground ${t.fg1}/${t.fg2}\n${ATT_NAMES[t.att]??t.att}${extra} · attribute 2: ${ATT_NAMES[t.att2]??t.att2} · data [${data.join(', ')}]${script}`;
}
// frmMapAtt: friendly fields that encode the four attribute bytes.
function attFields(){
  const d=ed.attData,set=(i,v)=>{ed.attData[i]=Math.max(0,Math.min(255,v|0));renderTools();};
  const field=(label,value,max,onchange)=>h('label',{class:'field'},label,h('input',{type:'number',min:0,max,value,onchange:e=>onchange(Number(e.target.value))}));
  const bit=(label,i,b)=>h('label',{},h('input',{type:'checkbox',checked:!!(d[i]&(1<<b)),onchange:e=>{d[i]=e.target.checked?d[i]|(1<<b):d[i]&~(1<<b);}}),label);
  switch(ed.att){
    case 2:return [field('Map',d[0]*256+d[1],65535,v=>{d[0]=v>>8&255;d[1]=v&255;renderTools();}),field('X',d[2],11,v=>set(2,v)),field('Y',d[3],11,v=>set(3,v))];
    case 3:return [field('Key object',d[0]+d[1]*256,65535,v=>{d[0]=v&255;d[1]=v>>8&255;renderTools();})];
    case 7:return [field('Object',d[0]+d[1]*256,65535,v=>{d[0]=v&255;d[1]=v>>8&255;renderTools();}),field('Value',d[2]*256+d[3],65535,v=>{d[2]=v>>8&255;d[3]=v&255;renderTools();})];
    case 8:return [field('Opens X',d[0],11,v=>set(0,v)),field('Opens Y',d[1],11,v=>set(1,v)),field('Hall (0 = anyone)',d[2],255,v=>set(2,v))];
    case 9:return [field('Damage',d[0],255,v=>set(0,v))];
    case 17:return [h('div',{class:'checks'},[0,1,2,3,4,5,6,7].map(b=>bit(`Direction bit ${b}`,0,b)),bit('Keep',1,0),bit('No monster',2,0))];
    case 19:return [field('Radius',d[0],255,v=>set(0,v)),field('Intensity',d[1],255,v=>set(1,v)),h('div',{class:'checks'},bit('Blocks movement',2,0))];
    case 20:return [h('div',{class:'checks'},[0,1,2,3].map(b=>bit(`Direction ${b}`,0,b)),bit('Wall',3,0),bit('Outdoor',3,1),bit('Indoor',3,2)),field('X',d[1],255,v=>set(1,v)),field('Y',d[2],255,v=>set(2,v))];
    default:return ed.att===0?[]:[h('div',{class:'checks'},[0,1,2,3].map(i=>field(`Data ${i+1}`,d[i],255,v=>set(i,v))))];
  }
}
function renderTools(){
  const box=$('map-tools');if(!box)return;
  const layerButtons=h('div',{class:'layers'},LAYERS.map(([k,l])=>h('button',{'aria-pressed':String(ed.layer===k),onclick:()=>{ed.layer=k;renderTools();drawMap();}},l)));
  const visible=h('div',{class:'checks'},LAYERS.map(([k,l])=>h('label',{},h('input',{type:'checkbox',checked:ed.show[k],onchange:e=>{ed.show[k]=e.target.checked;drawMap();}}),l)),
    h('label',{},h('input',{type:'checkbox',checked:ed.grid,onchange:e=>{ed.grid=e.target.checked;drawMap();}}),'Grid'));
  let palette;
  if(ed.layer==='att'||ed.layer==='att2'){
    palette=[h('div',{class:'atts'},Object.entries(ATT_NAMES).map(([n,l])=>h('button',{'aria-pressed':String(ed.att===Number(n)),onclick:()=>{ed.att=Number(n);if(ed.layer==='att')ed.attData=[0,0,0,0];renderTools();}},Number(n)?icon('att',Number(n),20):null,`${n} ${l}`))),
      ed.layer==='att'?h('div',{class:'form'},attFields()):h('p',{class:'muted'},'Attribute 2 has no data of its own; walls, doors and scripts still apply.')];
  }else{
    const sel=h('div');sel.style.cssText=`position:absolute;width:32px;height:32px;outline:2px solid #ff0;pointer-events:none;left:${((ed.tile-1)%7)*32}px;top:${Math.floor((ed.tile-1)/7)*32}px`;sel.hidden=!ed.tile;
    const sheet=h('img',{src:'/assets/tiles_rsc.png',width:224,alt:'Tile palette'});sheet.style.cssText='display:block;image-rendering:pixelated;cursor:pointer';
    sheet.addEventListener('click',e=>{const r=sheet.getBoundingClientRect();ed.tile=Math.floor((e.clientY-r.top)/32)*7+Math.floor((e.clientX-r.left)/32)+1;renderTools();});
    const wrap=h('div',{class:'palette-wrap'},h('div',{class:'palette-inner'},sheet,sel));
    palette=[h('div',{class:'bar'},h('div',{class:'swatch'},icon('tile',ed.tile,32),h('span',{},ed.tile?`Tile ${ed.tile}`:'Eraser')),h('button',{onclick:()=>{ed.tile=0;renderTools();}},'Eraser'),
      h('label',{},'Tile # ',h('input',{type:'number',min:0,max:content.tileCount,value:ed.tile,onchange:e=>{ed.tile=Number(e.target.value)|0;renderTools();}}))),wrap];
    requestAnimationFrame(()=>{if(ed.tile)wrap.scrollTop=Math.max(0,Math.floor((ed.tile-1)/7)*32-150);});
  }
  box.replaceChildren(h('h3',{},'Paint layer'),layerButtons,h('h3',{},'Show'),visible,h('h3',{},ed.layer.startsWith('att')?'Attribute':'Tile'),...palette,
    h('p',{class:'muted'},'Left-drag paints · Shift-click fills · Right-click picks · Ctrl+Z / Ctrl+Y undo/redo'));
}
function openMapEditor(map,{isNew=false}={}){
  ed.undo=[];ed.redo=[];
  const id=map.id,canvas=h('canvas',{width:384,height:384});ed.canvas=canvas;
  const hover=h('div',{class:'hover'});
  canvas.addEventListener('contextmenu',e=>e.preventDefault());
  canvas.addEventListener('mousedown',e=>{const t=tileAt(e);if(!t)return;
    if(e.button===2){eyedrop(t);return;}
    if(e.shiftKey){fill(t);return;}
    snapshot();ed.painting=true;if(paint(t))drawMap();});
  canvas.addEventListener('mousemove',e=>{const t=tileAt(e);hover.textContent=describeTile(t);if(ed.painting&&paint(t))drawMap();});
  addEventListener('mouseup',()=>{ed.painting=false;});
  const props=mapProperties();
  $('editor').replaceChildren(...header(`${isNew?'New map':draft.name||'(unnamed)'} · #${id}`,'maps',id,isNew,[
    h('button',{onclick:()=>applyUndo(ed.undo,ed.redo)},'Undo'),h('button',{onclick:()=>applyUndo(ed.redo,ed.undo)},'Redo')]),
    h('div',{class:'mapgrid'},h('div',{},h('div',{class:'stage'},canvas),hover),h('div',{id:'map-tools'})),h('h3',{},'Properties'),props);
  renderTools();drawMap();
}
function mapProperties(){
  return h('div',{},h('div',{class:'form'},txt(['name'],{label:'Name',max:30}),num(['midi'],{label:'Music (mus<N>.mid, 0 = none)',max:255}),pick(['npc'],npcOptions(),{label:'NPC'})),
    h('h3',{},'Exits'),h('div',{class:'form'},['up','down','left','right'].map(d=>num(['exits',d],{label:d[0].toUpperCase()+d.slice(1),max:3000}))),
    h('h3',{},'Boot and death locations'),h('div',{class:'form'},num(['boot','map'],{label:'Boot map',max:3000}),num(['boot','x'],{label:'Boot X',max:11}),num(['boot','y'],{label:'Boot Y',max:11}),
      num(['death','map'],{label:'Death map',max:3000}),num(['death','x'],{label:'Death X',max:11}),num(['death','y'],{label:'Death Y',max:11})),
    h('h3',{},'Flags'),bits(['flags'],MAP_FLAGS,{label:'Map flags'}),bits(['flags2'],MAP_FLAGS2,{label:'Weather and reset'}),
    h('h3',{},'Monster spawns'),h('div',{class:'rows'},draft.monsterSpawns.map((s,i)=>h('div',{class:'row'},`Slot ${i+1}`,pick(['monsterSpawns',i,'monster'],monsterOptions(),{label:'Monster'}),num(['monsterSpawns',i,'rate'],{label:'Rate (1 in N)',max:255})))));
}
addEventListener('keydown',e=>{
  if(tab!=='maps'||!ed.canvas||e.target.closest('input,textarea,select'))return;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();applyUndo(ed.undo,ed.redo);}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();applyUndo(ed.redo,ed.undo);}
});

/* ---------------------------------------------------------------- start */
$('login-form').addEventListener('submit',async e=>{
  e.preventDefault();const status=$('login-status');status.textContent='Signing in…';status.classList.remove('error');
  try{
    const r=await fetch('/api/account',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'login',username:$('login-user').value,password:$('login-pass').value})});
    const data=await r.json();if(!r.ok)throw new Error(data.error||'Sign-in failed.');
    sessionId=data.sessionId;store.set(sessionId);await start();
  }catch(err){status.textContent=err.message;status.classList.add('error');}
});
async function start(){
  sessionId=sessionId||store.get();
  if(!sessionId){$('login').hidden=false;return;}
  try{
    [content,sheets]=await Promise.all([api('/api/inspector/content'+q({})),sheets?Promise.resolve(sheets):loadSheets()]);
  }catch(e){
    $('login').hidden=false;$('app').hidden=true;
    $('login-status').textContent=e.status===403?e.message:'Sign in with a staff account.';
    if(e.status===403)$('login-status').classList.add('error');
    return;
  }
  $('login').hidden=true;$('app').hidden=false;$('who').textContent=`Staff access ${content.access}`;
  switchTab('maps');
}
start();
