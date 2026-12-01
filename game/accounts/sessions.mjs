import {readFileSync,writeFileSync,mkdirSync,openSync,closeSync,fsyncSync,renameSync,unlinkSync,statSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import path from 'node:path';

const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BYTES=32*1024*1024;
// Synchronous commit keeps each small local-game mutation atomic with its save.
// This is intentionally a local save mechanism, not a multiplayer database.
export class SessionStore {
  constructor(file=null){this.file=file;this.metadata={};}
  load(validate=()=>true){
    if(!this.file)return new Map();
    let text;
    try {
      if(statSync(this.file).size>MAX_BYTES)throw new Error('Save exceeds size limit.');
      text=readFileSync(this.file,'utf8');
    } catch(error){if(error.code==='ENOENT')return new Map();throw error;}
    let payload;
    try{payload=JSON.parse(text);}catch{throw new Error('Invalid save JSON; original file preserved.');}
    if(payload?.version!==1 || !Array.isArray(payload.sessions) || payload.sessions.length>2048)throw new Error('Invalid or incompatible save format.');
    const sessions=new Map();
    // Metadata first: validators may depend on it (e.g. the world-merge marker).
    this.metadata=Object.hasOwn(payload,'metadata')?payload.metadata:{};
    for(const entry of payload.sessions){
      if(!Array.isArray(entry)||entry.length!==2||!ID.test(entry[0])||sessions.has(entry[0])||!entry[1]||!validate(entry[1]))throw new Error('Invalid saved session.');
      sessions.set(entry[0],entry[1]);
    }
    this.metadata=Object.hasOwn(payload,'metadata')?payload.metadata:{};
    if(!this.metadata||typeof this.metadata!=='object'||Array.isArray(this.metadata))throw new Error('Invalid save metadata.');
    return sessions;
  }
  save(sessions,metadata=this.metadata){
    if(!this.file)return;
    const data=JSON.stringify({version:1,sessions:[...sessions],...(Object.keys(metadata).length?{metadata}:{})})+'\n';
    if(sessions.size>2048)throw new Error('Save exceeds size limit.');
    this.write(data);this.metadata=structuredClone(metadata);
  }
  // The same file, from text already made: [[id, session JSON], ...] and the metadata's JSON
  // (the server keeps each session's and account's JSON from its last change check, so a save
  // re-serialises only what changed). metadata: the object kept as this.metadata.
  saveText(entries,metadataJson,metadata){
    if(!this.file)return;
    if(entries.length>2048)throw new Error('Save exceeds size limit.');
    const data=`{"version":1,"sessions":[${entries.map(([id,json])=>`[${JSON.stringify(id)},${json}]`).join(',')}]${metadataJson&&metadataJson!=='{}'?`,"metadata":${metadataJson}`:''}}\n`;
    this.write(data);this.metadata=metadata;
  }
  write(data){
    if(Buffer.byteLength(data)>MAX_BYTES)throw new Error('Save exceeds size limit.');
    const dir=path.dirname(this.file);mkdirSync(dir,{recursive:true,mode:0o700});
    const temporary=path.join(dir,`.sessions-${randomUUID()}.tmp`);
    let fd;
    try {
      // Every change is written and renamed into place at once (a crashed process loses nothing:
      // the system has the file). Forcing it onto the disk (fsync, which waits for the drive) is
      // done at most once a second: a write per player step was most of the server's time.
      const now=Date.now(),flush=now-(this.flushedAt??0)>=1000;
      fd=openSync(temporary,'wx',0o600);writeFileSync(fd,data);if(flush)fsyncSync(fd);closeSync(fd);fd=undefined;
      renameSync(temporary,this.file);
      // Persist directory entry on systems that support fsync on directories.
      if(flush){const directory=openSync(dir,'r');try{fsyncSync(directory);}finally{closeSync(directory);}this.flushedAt=now;}
    }catch(error){
      if(fd!==undefined)closeSync(fd);
      try{unlinkSync(temporary);}catch{}
      throw error;
    }
  }
}
