import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const policy=()=>JSON.parse(readFileSync('data/source/game/hook-policy.json')); // the original-format policy (the world one renames hooks)
test('private hook metadata deterministically regenerates; audited source pin is checked',()=>{
 const text=execFileSync('python',['tools/export_hook_policy.py','--stdout'],{encoding:'utf8'});
 assert.equal(text,readFileSync('data/source/game/hook-policy.json','utf8'));
 const p=policy();assert.equal(p.present.length,2826);assert.ok(p.present.includes('USEOBJ1'));
 assert.deepEqual(Object.keys(p.translations),[]);
 assert.deepEqual(Object.keys(p.genericSources),['USEOBJ1','GETOBJ7','GETOBJ48','ENERGYRATION','RATION','GETOBJ407','USEOBJ56']);
 const independent=JSON.parse(execFileSync('python',['-c',`
import csv,json,re
from pathlib import Path
s=Path('data/source/schema.sql').read_text().split('CREATE TABLE [Scripts]',1)[1].split(');',1)[0]
columns=re.findall(r'\\[([^]]+)\\]',s)
rows=[dict(zip(columns,r)) for r in csv.reader(open('data/source/tables/Scripts.csv',newline=''))]
print(json.dumps(sorted(r['Name'].upper() for r in rows)))
`],{encoding:'utf8'}));
 assert.deepEqual(p.present,independent);
});
