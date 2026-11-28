import {tmpdir} from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

// Independent parser uses the SQL order, not the exporter's mapping or helpers.
test('Magic and affix catalogs preserve every schema field of every accepted source row',()=>{
  const expected=JSON.parse(execFileSync('python',['-c',`
import csv,json,re
from pathlib import Path
p=Path.cwd(); s=(p/'data/source/schema.sql').read_text(); out={}
for table in ['Magic','Prefix','Suffix']:
 b=s.split('CREATE TABLE ['+table+']',1)[1].split(');',1)[0]
 defs=re.findall(r'\\[([^]]+)\\]\\s+(Long Integer|Integer|Byte|Text \\(\\d+\\))',b)
 rows=[]
 for r in csv.reader((p/'data/source/tables'/ (table+'.csv')).open(newline='')):
  assert len(r)==len(defs)
  d={k:(v if t.startswith('Text') else int(v or 0)) for (k,t),v in zip(defs,r)}
  if d['Number']>0 and d['Name'] and (table!='Magic' or d['Level']!=255): rows.append(d)
 out[table]=sorted(rows,key=lambda d:d['Number'])
print(json.dumps(out))
`],{encoding:'utf8'}));
  const actual=JSON.parse(readFileSync('data/game/extended-catalog.json','utf8'));
  assert.equal(actual.schemaVersion,1);
  assert.deepEqual(actual.tables,expected);
  assert.deepEqual(Object.keys(actual).sort(),['schemaVersion','tables']);
  for(const table of Object.values(actual.tables)) assert.equal(new Set(table.map(r=>r.Number)).size,table.length);
});
test('extended catalog regeneration is deterministic outside project cwd',()=>{
  const text=execFileSync('python',[new URL('../../tools/export_extended_catalog.py',import.meta.url).pathname,'--stdout'],{cwd:tmpdir(),encoding:'utf8'});
  assert.equal(text,readFileSync('data/game/extended-catalog.json','utf8'));
});
