// Spell book (Magic table) and eligibility. Casting runs each spell's unchanged
// spell<n> script in the live world (server.mjs /api/cast, modProcess.bas Case 84).
const integer=(n,min=0,max=2147483647)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
export class Spells {
  constructor(catalog,policy) {
    if(policy?.schemaVersion!==1||!Array.isArray(policy.present))throw new Error('Spell source policy mismatch.');
    this.definitions=structuredClone(catalog.tables.Magic);this.present=new Set(policy.present.map(n=>n.toUpperCase()));
  }
  validate(s) {return s===undefined || !!s && !Array.isArray(s) && Object.keys(s).join(',')==='readyAt' && integer(s.readyAt,0,Number.MAX_SAFE_INTEGER);}
  // Original class bit + level requirement (modProcess.bas Case 84).
  eligible(s,d) {return integer(s.character?.classId,1,4)&&integer(s.inventory?.level,1,80)&&s.inventory.level>=d.Level&&!!(d.Class & (1<<(s.character.classId-1)));}
  describe(s) {return {readyAt:s.spellState?.readyAt??0,spells:this.definitions.filter(d=>this.eligible(s,d)).map(d=>({id:d.Number,name:d.Name,description:d.Description,level:d.Level,supported:this.present.has(`SPELL${d.Number}`)}))};}
}
