import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parse} from '../../game/scripting/language.mjs';
const corpus = JSON.parse(readFileSync(new URL('../../data/source/game/scripts.json', import.meta.url))); // the original corpus (data/game holds the world conversion)
const hash = s => createHash('sha256').update(s).digest('hex');
test('MBSC source permits all six former syntax blockers unchanged', () => {
  const names = new Set([
    'map1578_2_2',
    'map1578_2_9',
    'map1578_9_2',
    'map1578_9_9',
    'map593_2_3',
    'BLOCKERCHECK',
  ]);
  const rows = corpus.rows.filter(r => names.has(r.name));
  assert.equal(rows.length, 6);
  for (const row of rows) {
    const ast = parse(row.source, row.name);
    assert.equal(hash(row.source), row.sourceSha256);
    if (row.name.startsWith('map1578_')) {
      const select = ast.procedures[0].body.find(s => s.kind === 'select');
      assert.equal(select.preamble.length, 1);
      assert.equal(select.preamble[0].kind, 'assign');
      assert.equal(select.preamble[0].loc.line, 6);
      assert.equal(select.preamble[0].value.name.toUpperCase(), 'RANDOM');
    }
  }
});
test('MBSC comparison templates include reversed aliases and expression whitespace', () => {
  for (const [text, op] of [
    ['> =', '>='],
    ['=>', '>='],
    ['=<', '<='],
    ['< =', '<='],
    ['><', '<>'],
  ]) {
    const ast = parse(`Function Main() As Long\nMain = 3 ${text} 4\nEnd Function`);
    assert.equal(ast.procedures[0].body[0].value.op, op);
  }
  assert.equal(
    parse('Function Main() As String\nMain = "> = and =<"\nEnd Function').procedures[0].body[0].value.value,
    '> = and =<',
  );
});
