// data/source/game/world-options.json is the original Data row (tools/export_world_options.py).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {WORLD_FIELDS} from '../../game/world/options.mjs';

const ROOT=new URL('../../',import.meta.url);
function csvRow(line){
  const out=[];let field='',quoted=false;
  for(let i=0;i<line.length;i++){
    const ch=line[i];
    if(quoted){if(ch==='"'&&line[i+1]==='"'){field+='"';i++;}else if(ch==='"')quoted=false;else field+=ch;}
    else if(ch==='"')quoted=true;else if(ch===','){out.push(field);field='';}else field+=ch;
  }
  out.push(field);return out;
}

test('the world options export is the original Data row, and every option has an editor field',()=>{
  const schema=readFileSync(new URL('data/source/schema.sql',ROOT),'utf8');
  const table=schema.slice(schema.indexOf('CREATE TABLE [Data]'));
  const columns=[...table.slice(0,table.indexOf(');')).matchAll(/^\s*\[(\w+)\]/gm)].map(m=>m[1]);
  const row=csvRow(readFileSync(new URL('data/source/tables/Data.csv',ROOT),'latin1').split(/\r?\n/)[0]);
  const original=Object.fromEntries(columns.map((c,i)=>[c,row[i]]).filter(([c])=>!['LastUpdate','ObjectData','Flags'].includes(c)));
  const exported=JSON.parse(readFileSync(new URL('data/source/game/world-options.json',ROOT),'utf8')).options;
  assert.deepEqual(Object.keys(exported).sort(),Object.keys(original).sort());
  for(const [k,v] of Object.entries(exported))assert.equal(String(v),original[k],k);
  assert.deepEqual(WORLD_FIELDS.map(f=>f.key).sort(),Object.keys(exported).sort());
});
