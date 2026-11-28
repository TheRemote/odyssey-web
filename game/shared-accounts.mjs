// Shared accounts engine: global account registry with authentication.
// Original behavior: Server/modDatabase.bas Accounts table, modProcess.bas packet 0/1/3/4.
import {randomBytes,scryptSync,timingSafeEqual,randomUUID} from 'node:crypto';
const USERNAME_PATTERN=/^[A-Za-z][A-Za-z0-9_]{2,14}$/;
const PASSWORD_MAX=15;
const TTL=30*24*60*60*1000;
export class SharedAccounts {
  constructor({now=Date.now}={}) {
    this.accounts=new Map(); // lowerUsername -> {username,passwordHash,email,access,createdAt}
    this.sessions=new Map(); // sessionId -> {accountUsername, touched, data}
    this.usernameToSessions=new Map(); // lowerUsername -> Set(sessionId)
    this.now=now;
  }
  hashPassword(password){
    const salt=randomBytes(16).toString('hex');
    return `scrypt$${salt}$${scryptSync(password.toUpperCase(),salt,32).toString('hex')}`;
  }
  verifyPassword(password,hash){
    const [,salt,key]=hash.split('$');
    if(!salt||!key)return false;
    return timingSafeEqual(scryptSync(password.toUpperCase(),salt,32),Buffer.from(key,'hex'));
  }
  validateUsername(username){
    if(!username||typeof username!=='string')return 'Username is required.';
    if(!USERNAME_PATTERN.test(username))return 'Username must be 3-15 characters, start with a letter, and contain only letters, numbers, or underscores.';
    return null;
  }
  validatePassword(password){
    if(!password||typeof password!=='string')return 'Password is required.';
    if(password.length>PASSWORD_MAX)return `Password must be ${PASSWORD_MAX} characters or fewer.`;
    return null;
  }
  create(username,password,email=''){
    const userErr=this.validateUsername(username);
    if(userErr)return {ok:false,message:userErr};
    const passErr=this.validatePassword(password);
    if(passErr)return {ok:false,message:passErr};
    const lower=username.toLowerCase();
    if(this.accounts.has(lower))return {ok:false,message:'Username already exists.'};
    if(this.accounts.size>=2048)return {ok:false,message:'Account limit reached.'};
    if(typeof email!=='string'||email.length>255)return {ok:false,message:'Invalid email.'};
    const account={username,passwordHash:this.hashPassword(password),email:email.toLowerCase(),access:0,createdAt:this.now(),character:null,gender:undefined,sprite:undefined,activeSessions:new Set()};
    this.accounts.set(lower,account);
    return {ok:true,account:{...account,passwordHash:undefined,activeSessions:undefined}};
  }
  getByUsername(username){
    const account=this.accounts.get(username.toLowerCase());
    if(!account)return null;
    return {...account};
  }
  login(username,password){
    if(this.validateUsername(username)||this.validatePassword(password))return {ok:false,message:'Invalid username or password.'};
    const lower=username.toLowerCase();
    const account=this.accounts.get(lower);
    if(!account||!this.verifyPassword(password,account.passwordHash))return {ok:false,message:'Invalid username or password.'};
    // Kick existing sessions for this account
    if(account.activeSessions){
      for(const sid of account.activeSessions){
        this.sessions.delete(sid);
      }
      account.activeSessions.clear();
    }
    const sessionId=randomUUID();
    const session={accountUsername:lower,touched:this.now(),data:{}};
    this.sessions.set(sessionId,session);
    if(!account.activeSessions)account.activeSessions=new Set();
    account.activeSessions.add(sessionId);
    this.usernameToSessions.set(lower,new Set([sessionId]));
    return {ok:true,sessionId,account:{...account,passwordHash:undefined,activeSessions:undefined}};
  }
  changePassword(sessionId,currentPassword,newPassword){
    const session=this.sessions.get(sessionId),account=session?this.accounts.get(session.accountUsername):null;
    if(!account||!account.activeSessions?.has(sessionId)||this.now()-session.touched>TTL)return {ok:false,message:'Session expired. Please log in again.'};
    if(this.validatePassword(currentPassword)||this.validatePassword(newPassword))return {ok:false,message:'Passwords must contain 1–15 characters.'};
    if(!this.verifyPassword(currentPassword,account.passwordHash))return {ok:false,message:'Current password is incorrect.'};
    const passwordHash=this.hashPassword(newPassword),revoked=[...account.activeSessions];
    account.passwordHash=passwordHash;
    for(const id of revoked)this.logout(id);
    return {ok:true,revoked};
  }
  logout(sessionId){
    const session=this.sessions.get(sessionId);if(!session)return false;
    this.sessions.delete(sessionId);this.accounts.get(session.accountUsername)?.activeSessions.delete(sessionId);
    const ids=this.usernameToSessions.get(session.accountUsername);ids?.delete(sessionId);if(!ids?.size)this.usernameToSessions.delete(session.accountUsername);return true;
  }
  validateSession(sessionId){
    const session=this.sessions.get(sessionId);
    if(!session)return false;
    if(this.now()-session.touched>TTL){
      this.sessions.delete(sessionId);
      const account=this.accounts.get(session.accountUsername);
      if(account&&account.activeSessions){account.activeSessions.delete(sessionId);}
      const s=this.usernameToSessions.get(session.accountUsername);
      if(s){s.delete(sessionId);if(s.size===0)this.usernameToSessions.delete(session.accountUsername);}
      return false;
    }
    session.touched=this.now();
    return true;
  }
  getSession(sessionId){
    return this.sessions.get(sessionId)??null;
  }
  getSessionData(sessionId,key){
    const session=this.sessions.get(sessionId);
    if(!session)return undefined;
    return session.data[key];
  }
  setSessionData(sessionId,key,value){
    const session=this.sessions.get(sessionId);
    if(!session)return false;
    session.data[key]=value;session.touched=this.now();return true;
  }
  setCharacterData(sessionId,characterData){
    const session=this.sessions.get(sessionId);
    if(!session)return false;
    const account=this.accounts.get(session.accountUsername);
    if(!account)return false;
    account.character=characterData;
    account.gender=characterData.gender;
    account.sprite=characterData.sprite;
    return true;
  }
  getCharacterData(sessionId){
    const session=this.sessions.get(sessionId);
    if(!session)return null;
    const account=this.accounts.get(session.accountUsername);
    if(!account)return null;
    return {character:account.character,gender:account.gender,sprite:account.sprite};
  }
  serialize(){
    const accounts={};
    for(const [lower,acc] of this.accounts){
      accounts[lower]={...acc,passwordHash:acc.passwordHash,activeSessions:[...(acc.activeSessions??[])],character:acc.character,gender:acc.gender,sprite:acc.sprite};
    }
    const sessions={};
    for(const [id,s] of this.sessions)sessions[id]={...s,touched:s.touched,data:{...s.data}};
    return structuredClone({accounts,sessions});
  }
  deserialize(data){
    const record=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
    const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const invalid=()=>{throw new Error('Invalid saved account state.');};
    if(!record(data)||!record(data.accounts)||!record(data.sessions))invalid();
    const entries=Object.entries(data.accounts),tokens=Object.entries(data.sessions);
    if(entries.length>2048||tokens.length>2048)invalid();
    for(const [lower,acc] of entries){
      if(!record(acc)||this.validateUsername(acc.username)||lower!==acc.username.toLowerCase()||!/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/.test(acc.passwordHash)||typeof acc.email!=='string'||acc.email.length>255||!Number.isInteger(acc.access)||acc.access<0||acc.access>255||!Number.isFinite(acc.createdAt)||!Array.isArray(acc.activeSessions)||acc.activeSessions.length>1)invalid();
      if(Object.hasOwn(acc,'player')&&!record(acc.player))invalid();
      for(const id of acc.activeSessions)if(!idPattern.test(id)||data.sessions[id]?.accountUsername!==lower)invalid();
    }
    for(const [id,s] of tokens)if(!idPattern.test(id)||!record(s)||!Object.hasOwn(data.accounts,s.accountUsername)||!data.accounts[s.accountUsername].activeSessions.includes(id)||!Number.isFinite(s.touched)||!record(s.data))invalid();
    const copy=structuredClone(data);
    this.accounts.clear();this.sessions.clear();this.usernameToSessions.clear();
    for(const [lower,acc] of Object.entries(copy.accounts))this.accounts.set(lower,{...acc,activeSessions:new Set(acc.activeSessions)});
    for(const [id,s] of Object.entries(copy.sessions)){
      this.sessions.set(id,s);
      if(!this.usernameToSessions.has(s.accountUsername))this.usernameToSessions.set(s.accountUsername,new Set());
      this.usernameToSessions.get(s.accountUsername).add(id);
    }
  }
}