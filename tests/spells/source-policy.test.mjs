import test from 'node:test';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';import {readFileSync} from 'node:fs';
test('spell policy independently regenerates from all normalized private names and every source pin fails closed on drift',()=>{
 const disk=JSON.parse(readFileSync('data/source/game/spell-policy.json'));assert.deepEqual(JSON.parse(execFileSync('python',['tools/export_spell_policy.py','--stdout'])),disk);
 const probe=`import sys,copy\nsys.path.insert(0,'tools')\nimport export_spell_policy as e\noriginal=e.table_rows\nrows=list(original('Scripts'))\nfor key in e.PINS:\n changed=copy.deepcopy(rows)\n next(r for r in changed if r['Name'].upper()==key)['Source']+=' '\n e.table_rows=lambda name: changed if name=='Scripts' else original(name)\n try: e.export()\n except ValueError: continue\n raise AssertionError(key+' accepted drift')\nprint('all spell source pins rejected drift')`;
 assert.match(execFileSync('python',['-c',probe],{encoding:'utf8'}),/all spell source pins rejected drift/);
});
