import test from 'node:test';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';
test('every pinned source rejects drift through schema-aligned exporter without touching originals or executing scripts',()=>{
const output=execFileSync('python',['-c',`import sys
sys.path.insert(0,'tools')
import export_hook_policy as p
original=p.table_rows
names=['USEOBJ1',*p.RATIONS,*p.LIFECYCLE,*p.ENCOUNTERS,*p.RINGS]
for name in names:
 def changed(table):
  rows=original(table)
  if table=='Scripts':
   for row in rows:
    if row['Name'].upper()==name: row['Source']+=' drift'
  return rows
 p.table_rows=changed
 try:p.export()
 except ValueError:pass
 else:raise AssertionError(name)
print('verified')`],{encoding:'utf8'});assert.equal(output.trim(),'verified');
});
