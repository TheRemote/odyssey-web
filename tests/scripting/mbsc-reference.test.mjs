// Synthetic conformance fixtures, expected semantics read from supplied MBSC C++.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../game/scripting/runtime.mjs';
const corpus = JSON.parse(readFileSync('data/game/scripts.json'));
const registry = createGameRegistry(JSON.parse(readFileSync('data/game/catalog.json')));
const run = (source, context = {parameters: [1, 0, 0, 0, 0, 0], randomValues: [0.6], randomIndex: 0}) => {
  context.playerId = 1;
  return new ScriptRuntime({...corpus, rows: [{name: 'conformance', source}]}, registry).execute(
    'conformance',
    context,
  );
};
test('MBSC zero-initializes LONG locals and LONG function result', () => {
  assert.equal(run('Function Main() As Long\nDim a As Long\nMain = a\nEnd Function').value, 0);
  assert.equal(run('Function Main() As Long\nEnd Function').value, 0);
});
test('SELECT preamble preserves emitted EAX clobber by Random, not a moved assignment or frozen selector', () => {
  const source =
    'Function Main() As Long\nDim a As Long, b As Long\nSelect Case a\na = Random(2)\nb = 123\nCase 1\nMain = 17\nCase Else\nMain = 29\nEnd Select\nEnd Function';
  const c = {parameters: [0, 0, 0, 0, 0, 0], randomValues: [0.6], randomIndex: 0};
  assert.equal(run(source, c).value, 17);
  assert.equal(c.randomIndex, 1);
  assert.equal(run(source, {parameters: [0, 0, 0, 0, 0, 0], randomValues: [0.1]}).value, 29);
  const literal =
    'Function Main() As Long\nDim a As Long\nSelect Case 42\na = 1\nCase 42\nMain = 7\nCase Else\nMain = 9\nEnd Select\nEnd Function';
  assert.equal(run(literal).value, 7, 'constant memory write must not replace EAX selector');
});
test('unimplemented SELECT preamble effects reject instead of silently skipping statements', () => {
  const c = {parameters: [1, 0, 0, 0, 0, 0], playerId: 1, randomValues: [0.6], randomIndex: 0};
  const before = structuredClone(c);
  assert.throws(
    () =>
      run(
        'Function Main() As Long\nSelect Case 1\nWhile 0\nWend\nCase 1\nMain = 3\nEnd Select\nEnd Function',
        c,
      ),
    /preamble register effects unsupported/,
  );
  assert.deepEqual(c, before);
});
test('comparison aliases execute as signed comparisons with MBSC true=-1', () => {
  for (const [op, a, b, want] of [
    ['> =', 4, 4, -1],
    ['=<', 3, 4, -1],
    ['=>', -1, 0, 0],
    ['><', 1, 2, -1],
  ])
    assert.equal(run(`Function Main() As Long\nMain = ${a} ${op} ${b}\nEnd Function`).value, want);
});
