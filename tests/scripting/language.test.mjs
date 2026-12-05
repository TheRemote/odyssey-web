import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {lex, parse, ScriptDiagnostic} from '../../game/scripting/language.mjs';
const corpus = JSON.parse(readFileSync(new URL('../../data/game/scripts.json', import.meta.url)));
// Synthetic conformance inputs are test-only, not replacement game scripts.
test('lexer preserves strings/comments and positions; parser builds generic AST', () => {
  const text =
    'FUNCTION Main(Player AS LONG) AS LONG\r\n\' comment\r\nDim a As Long\r\na = 1 + 2 * 3\r\nPlayerMessage(Player, "a\'b", GREY)\r\nMain = Continue\r\nEND FUNCTION';
  const tokens = lex(text, 'test-only');
  assert.equal(tokens.find(t => t.kind === 'string').value, "a'b");
  assert.equal(tokens.find(t => t.value === 'Dim').line, 3);
  const ast = parse(text, 'test-only');
  assert.equal(ast.procedures[0].body[1].value.op, '+');
  assert.equal(ast.procedures[0].body[1].value.right.op, '*');
  assert.throws(
    () => parse('Function Main() As Long\nIf 1 Then\nEnd Function', 'broken'),
    e => e instanceof ScriptDiagnostic && e.line === 3 && e.column === 5,
  );
  assert.throws(
    () => lex('"unterminated', 'broken'),
    e => e.line === 1 && e.column === 1,
  );
});
test('test-only symbolic operators, quoted operator text and nested inline If', () => {
  const ast = parse(
    'Sub Main(p As Long)\nIf p = 1 | p = 2 Then\nIf p % 2 = 0 Then PlayerMessage(p, "-", 7)\nElse\nPlayerMessage(p, "else", 7)\nEnd If\nEnd Sub',
  );
  assert.equal(ast.procedures[0].body[0].condition.op, '|');
  assert.equal(ast.procedures[0].body[0].no.length, 1);
});
test('unchanged verified tutorial and helper sources parse as ordinary procedures', () => {
  for (const name of ['USEOBJ1', 'GETOBJ7', 'GETOBJ48', 'ENERGYRATION', 'RATION']) {
    const row = corpus.rows.find(r => r.name.toUpperCase() === name);
    const ast = parse(row.source, row.name);
    assert.equal(ast.procedures[0].name.toUpperCase(), 'MAIN');
    assert.equal(ast.procedures[0].params[0].type, 'LONG');
  }
});
test('entire unchanged corpus has exact parse/diagnostic counts; no malformed-token repairs', () => {
  const failed = [];
  let lexed = 0,
    parsed = 0;
  for (const row of corpus.rows) {
    lex(row.source, row.name);
    lexed++;
    try {
      parse(row.source, row.name);
      parsed++;
    } catch (e) {
      assert.ok(e instanceof ScriptDiagnostic);
      failed.push([row.name, e.line, e.column]);
    }
  }
  assert.equal(corpus.rows.length, 2826);
  assert.equal(lexed, 2826);
  assert.equal(parsed, 2826);
  assert.deepEqual(failed, []);
});
