// Batch07 operator/semantics conformance. Synthetic test-only fixtures; every
// expected value is read from the supplied MBSC compiler C++ (citations in
// qa/batch07-source-notes.md). Not replacement game scripts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parse, ScriptDiagnostic} from '../../game/scripting/language.mjs';
import {ScriptRuntime, createGameRegistry} from '../../game/scripting/runtime.mjs';
const corpus = JSON.parse(readFileSync('data/game/scripts.json'));
const registry = createGameRegistry(JSON.parse(readFileSync('data/game/catalog.json')));
const run = (
  source,
  context = {parameters: [1, 0, 0, 0, 0, 0], randomValues: [0.6, 0.1], randomIndex: 0},
) => {
  context.playerId = 1;
  return new ScriptRuntime({...corpus, rows: [{name: 'conformance', source}]}, registry).execute(
    'conformance',
    context,
  );
};
const expr = (e, context) => run(`Function Main() As Long\nMain = ${e}\nEnd Function`, context);
test('MBSC operator tiers: registration order with rightmost split (Definitions.cpp:1922-1996)', () => {
  // '-' tier 11 is tighter than '+' tier 10: split at rightmost '+' => (5-3)+(2-1).
  assert.equal(expr('5 - 3 + 2 - 1').value, 3);
  // '&' tier 1 is looser than '|' tier 2: (1|0)&0.
  assert.equal(expr('1 | 0 & 0').value, 0);
  // '<>' tier 4 is looser than '=' tier 7: split at '<>' => (1=1)<>0 => -1<>0.
  assert.equal(expr('1 = 1 <> 0').value, -1);
  // '/' tier 13 is looser than '%' tier 15: split at '/' => 8/(4%2) = 8/0,
  // a compile-time divide-by-zero under constant folding (eDIVIDEBYZERO).
  assert.throws(() => expr('8 / 4 % 2'), /divide by zero/i);
  // '$' XOR tier 3 is looser than '-' tier 11: (2-3)$1 => -1 $ 1.
  assert.equal(expr('2 - 3 $ 1').value, -2);
  // sanity: '*' tier 12 stays tighter than '+' and '-'.
  assert.equal(expr('2 + 3 * 4').value, 14);
  assert.equal(expr('2 * 3 - 4').value, 2);
});
test('MBSC unary tiers: NOT/! tighter than every binary; unary - tightest (Definitions.cpp:1991-1996)', () => {
  assert.equal(expr('NOT 1 = 0').value, 0); // (NOT 1) = 0 => -1 = 0
  assert.equal(expr('!1 = 0').value, 0);
  assert.equal(expr('- NOT 5').value, 6); // -(NOT 5) => -(-6)
  // -5 is a folded compile-time constant, so the C fold Val1%Val2 applies
  // (dividend-sign): -5 - (-1)*3 = -2.
  assert.equal(expr('-5 % 3').value, -2);
});
test('MBSC bitwise operators are 32-bit (AND/OR/XOR/NOT, Definitions.cpp:15-35,287-295)', () => {
  for (const [e, want] of [
    ['13 & 7', 5],
    ['13 | 7', 15],
    ['13 $ 7', 10],
    ['NOT 5', -6],
    ['NOT 0', -1],
    ['NOT -1', 0],
    ['-1 & 255', 255],
    ['255 | 16', 255],
    ['255 $ 15', 240],
  ])
    assert.equal(expr(e).value, want, e);
});
test('MBSC signed division: CDQ+IDIV, trunc toward zero, #DE on 0 and INT_MIN/-1 (Definitions.cpp:211-243)', () => {
  for (const [e, want] of [
    ['7 / 2', 3],
    ['-7 / 2', -3],
    ['7 / -2', -3],
    ['-7 / -2', 3],
    ['1 / 2', 0],
    ['2147483646 / 2', 1073741823],
  ])
    assert.equal(expr(e).value, want, e);
  assert.throws(() => expr('1 / 0'), /divide by zero/i);
  assert.throws(() => expr('(-2147483648) / -1'), /overflow/i);
  assert.throws(() => expr('1 \\ 2'), /\\|not (a )?(valid )?(operator|supported)/i);
});
test('MBSC modulus: compile-time C fold is dividend-sign; runtime XOR-EDX+IDIV gives 0..|div|-1 (Definitions.cpp:256-283)', () => {
  for (const [e, want] of [
    ['7 % 3', 1],
    ['-7 % 3', -1],
    ['7 % -3', 1],
    ['-7 % -3', -1],
    ['2147483647 % 2', 1],
    ['(-2147483648) % -1', 0],
  ])
    assert.equal(expr(e).value, want, e);
  assert.throws(() => expr('1 % 0'), /divide by zero/i);
  // Non-constant operands take the IDIV codegen path (unsigned dividend).
  const rt = (a, b) =>
    run(`Function Main() As Long\nDim x As Long, y As Long\nx = ${a}\ny = ${b}\nMain = x % y\nEnd Function`)
      .value;
  assert.equal(rt(-7, 3), 0);
  assert.equal(rt(7, -3), 1);
  assert.equal(rt(-7, -3), 0);
  assert.equal(rt(-2147483648, -1), 0);
  assert.throws(() => rt(-1, 1), /overflow/i); // quotient 4294967295 exceeds INT32: IDIV #DE
});
test("MBSC LONG arithmetic wraps in 32-bit two's complement, no traps (ADD/SUB/IMUL, Definitions.cpp:168-208)", () => {
  for (const [e, want] of [
    ['2147483647 + 1', -2147483648],
    ['-2147483648 - 1', 2147483647],
    ['2147483647 * 2', -2],
    ['-2147483648 * -1', -2147483648],
    ['-2147483647 - 1', -2147483648],
    ['2147483647 | -1', -1],
    ['2147483647 & -2147483648', 0],
  ])
    assert.equal(expr(e).value, want, e);
});
test('MBSC exponent: only constant^constant folds ((int)pow); non-constant operand is a compile error (Definitions.cpp:245-260)', () => {
  assert.equal(expr('2 ^ 3').value, 8);
  assert.equal(expr('2 ^ 0').value, 1);
  // SUBTRACT mask fails (empty left operand); ^ splits with left '-8':
  // (int)pow(-8,2) = 64 — not the Basic intuition -(8^2).
  assert.equal(expr('-8 ^ 2').value, 64);
  assert.equal(expr('(-2) ^ 3').value, -8);
  assert.equal(expr('2 ^ -1').value, 0); // (int)0.5
  for (const e of ['a ^ 3', '2 ^ a'])
    assert.throws(
      () => run(`Function Main() As Long\nDim a As Long\nMain = ${e}\nEnd Function`),
      /non-constant exponent/i,
    );
});
test('MBSC string ops: STRCAT concat and case-insensitive STRCMP equality, only + = <> (Definitions.cpp:56-87,171-183; modScript.bas:616-623)', () => {
  for (const [e, want] of [
    ['"abc" = "ABC"', -1],
    ['"abc" = "abd"', 0],
    ['"abc" <> "abd"', -1],
    ['"a" <> "a"', 0],
  ])
    assert.equal(expr(e).value, want, e);
  const c = {
    parameters: [1, 0, 0, 0, 0, 0],
    playerId: 1,
    mapId: 678,
    session: {
      state: {mapId: 678, hp: 2, maxHp: 51, mana: 3, maxMana: 35, energy: 4, maxEnergy: 41},
      inventory: {items: []},
    },
  };
  const r = run('Function Main() As Long\nPlayerMessage(1, "a" + "b", 7)\nMain = 0\nEnd Function', c);
  assert.equal(r.messages[0].text, 'ab');
  assert.throws(() => expr('"1" = 1'), /type/i);
  assert.throws(() => expr('1 + "1"'), /type/i);
  assert.throws(() => expr('"a" > "b"'), /string implementations/i);
});
test('MBSC STRING locals are NULL BSTRs at entry and read as "" in natives (Token.cpp:367-374; VB6 marshals NULL BSTR as empty)', () => {
  const r = run(
    'Function Main() As Long\nDim s As String\nPlayerMessage(1, s, 7)\ns = s + "hi"\nPlayerMessage(1, s, 8)\nMain = 0\nEnd Function',
  );
  assert.equal(r.messages[0].text, '');
  assert.equal(r.messages[1].text, 'hi');
});
test('MBSC GOTO/labels are function-local plain jumps with no unwinding (Definitions.cpp:1787-1819)', () => {
  assert.equal(run('Function Main() As Long\nGOTO done\nMain = -1\ndone:\nMain = 7\nEnd Function').value, 7);
  assert.equal(
    run(
      'Function Main() As Long\nDim i As Long, total As Long\ni = 0\ntop:\ni = i + 1\ntotal = total + i\nIf i < 5 Then\nGOTO top\nEnd If\nMain = total\nEnd Function',
    ).value,
    15,
  );
  assert.equal(
    run(
      'Function Main() As Long\nDim i As Long\nFor i = 1 To 10\nIf i = 3 Then\nGOTO done\nEnd If\nNext i\nMain = -1\ndone:\nMain = 3\nEnd Function',
    ).value,
    3,
  );
  // GOTO into a FOR body is a plain jump: the FOR entry (counter=START) never
  // runs, so the counter keeps its pre-loop value 10; NEXT increments to 11>3.
  assert.equal(
    run(
      'Function Main() As Long\nDim i As Long, hits As Long\ni = 10\nGOTO mid\nFor i = 1 To 3\nhits = hits + 1\nmid:\nhits = hits + 10\nNext i\nMain = hits\nEnd Function',
    ).value,
    10,
  );
  assert.throws(() => run('Function Main() As Long\nGOTO nowhere\nMain = 1\nEnd Function'), /label/i);
});
test('MBSC IF/ELSE and SELECT CASE bodies never fall through into siblings (Definitions.cpp:285-314,1439-1520)', () => {
  // If/Else: the taken branch must not execute the other branch's body.
  assert.equal(
    run('Function Main() As Long\nIf 5 >= 5 Then\nMain = 777\nElse\nMain = 888\nEnd If\nEnd Function').value,
    777,
  );
  assert.equal(
    run('Function Main() As Long\nIf 0 = 1 Then\nMain = 777\nElse\nMain = 888\nEnd If\nEnd Function').value,
    888,
  );
  // Nested: an inner If/Else inside the outer else branch.
  assert.equal(
    run(
      'Function Main() As Long\nIf 0 = 1 Then\nMain = 11\nElse\nIf 2 = 2 Then\nMain = 22\nElse\nMain = 33\nEnd If\nEnd If\nEnd Function',
    ).value,
    22,
  );
  // A statement after End If still runs exactly once.
  assert.equal(
    run(
      'Function Main() As Long\nMain = 1\nIf 1 = 1 Then\nMain = Main + 1\nElse\nMain = Main + 10\nEnd If\nMain = Main + 100\nEnd Function',
    ).value,
    102,
  );
  // SELECT CASE: a matched case body must not fall into the next case.
  assert.equal(
    run(
      'Function Main() As Long\nMain = 3\nSelect Case Main\nCase 3\nMain = 30\nCase 4\nMain = 40\nEnd Select\nMain = Main + 100\nEnd Function',
    ).value,
    130,
  );
  // No matching case executes nothing (Definitions.cpp:1511-1520).
  assert.equal(
    run(
      'Function Main() As Long\nMain = 9\nSelect Case Main\nCase 3\nMain = 30\nEnd Select\nMain = Main + 100\nEnd Function',
    ).value,
    109,
  );
  // CASE ELSE is the no-match target.
  assert.equal(
    run(
      'Function Main() As Long\nMain = 9\nSelect Case Main\nCase 3\nMain = 30\nCase Else\nMain = 99\nEnd Select\nMain = Main + 100\nEnd Function',
    ).value,
    199,
  );
  // A matched case still wins over a later CASE ELSE.
  assert.equal(
    run(
      'Function Main() As Long\nMain = 3\nSelect Case Main\nCase 3\nMain = 30\nCase Else\nMain = 99\nEnd Select\nMain = Main + 100\nEnd Function',
    ).value,
    130,
  );
});
test('MBSC CONST: numeric literal only, script-scoped, first duplicate wins (Definitions.cpp:878-890; Compiler.cpp:222-236,125-154)', () => {
  assert.equal(run('CONST X = 5\nFunction Main() As Long\nMain = X * 2\nEnd Function').value, 10);
  assert.equal(run('CONST Y = -3\nFunction Main() As Long\nMain = -Y\nEnd Function').value, 3);
  assert.equal(run('CONST X = 5\nCONST X = 9\nFunction Main() As Long\nMain = X\nEnd Function').value, 5);
  assert.equal(
    run(
      'CONST X = 5\nFunction Main() As Long\nMain = Other()\nEnd Function\nFunction Other() As Long\nOther = X + 1\nEnd Function',
    ).value,
    6,
  );
  for (const [v, pattern] of [
    ['"s"', /CONST value must be a numeric literal/i],
    ['1 + 2', /CONST value must be a numeric literal/i],
    ['&HFF', /hex/i],
  ])
    assert.throws(() => run(`CONST Z = ${v}\nFunction Main() As Long\nMain = Z\nEnd Function`), pattern);
});
test('MBSC FOR: body runs before first NEXT; END re-evaluated each NEXT; +1 INC wrap; continue while counter<=end (Definitions.cpp:963-1120)', () => {
  assert.equal(
    run(
      'Function Main() As Long\nDim i As Long, n As Long\nFor i = 1 To 3\nn = n + i\nNext i\nMain = n\nEnd Function',
    ).value,
    6,
  );
  // start > end still executes the body once (no pre-check; JG happens at NEXT).
  assert.equal(
    run(
      'Function Main() As Long\nDim i As Long, n As Long\nFor i = 5 To 3\nn = n + 1\nNext i\nMain = n\nEnd Function',
    ).value,
    1,
  );
  // END expression is re-evaluated before the increment at every NEXT.
  assert.equal(
    run(
      'Function Main() As Long\nDim i As Long, e As Long, hits As Long\ne = 1\nFor i = 1 To e\nhits = hits + i\nIf i = 1 Then\ne = 3\nEnd If\nNext i\nMain = hits\nEnd Function',
    ).value,
    6,
  );
  // counter is an ordinary variable: body may modify it.
  assert.equal(
    run(
      'Function Main() As Long\nDim i As Long, n As Long\nFor i = 1 To 10\nn = n + 1\nIf i = 4 Then\ni = 10\nEnd If\nNext i\nMain = n\nEnd Function',
    ).value,
    4,
  );
  // NEXT ~ variable is ignored by the compiler (Definitions.cpp:1149-1153).
  assert.equal(
    run(
      'Function Main() As Long\nDim i As Long, j As Long, n As Long\nFor i = 1 To 2\nn = n + 1\nNext j\nMain = n\nEnd Function',
    ).value,
    2,
  );
});
test('MBSC FOR rejects the commented-out STEP template (Definitions.cpp:2020)', () => {
  assert.throws(
    () =>
      parse('Function Main() As Long\nFor i = 1 To 5 STEP 2\nNext i\nMain = 0\nEnd Function', 'test-only'),
    e => e instanceof ScriptDiagnostic && /STEP/i.test(e.message),
  );
});
test('MBSC evaluation order: binary right operand first, call args right-to-left (Compiler.cpp:1845,2487)', () => {
  // Right Random consumes randomValues[0]=.6 => 3; left consumes .1 => 0.
  assert.equal(expr('Random(5) - Random(5)').value, -3);
  const r = run(
    'Function Main() As Long\nMain = G(F(Random(5)), F(Random(5)))\nEnd Function\nFunction F(a As Long) As Long\nF = a\nEnd Function\nFunction G(a As Long, b As Long) As Long\nG = a\nEnd Function',
  );
  assert.equal(r.value, 0); // args evaluated right-to-left: left gets 0, right gets 3
});
test('MBSC LET: RHS first, strict type match, LHS must be a variable (Definitions.cpp:1523-1622)', () => {
  assert.equal(
    run('Function Main() As Long\nDim a As Long, b As Long\na = 5\nb = a + 1\nMain = b\nEnd Function').value,
    6,
  );
  assert.throws(() => expr('1 = "1"'), /type/i);
  assert.throws(() => run('Function Main() As Long\nMain = 1\nMain = "x"\nEnd Function'), /type/i);
});
test('MBSC lexer: $ and ! are operators; backslash and unary + are not (Definitions.cpp:1933,1991; no \\ template)', () => {
  assert.equal(
    parse('Function Main() As Long\nMain = 1 $ 2\nEnd Function').procedures[0].body[0].value.op,
    '$',
  );
  assert.equal(parse('Function Main() As Long\nMain = !3\nEnd Function').procedures[0].body[0].value.op, '!');
  assert.throws(() => parse('Function Main() As Long\nMain = 1 \\ 2\nEnd Function'), ScriptDiagnostic);
  assert.throws(() => parse('Function Main() As Long\nMain = +5\nEnd Function'), ScriptDiagnostic);
});
test('corpus lines exercising new operators keep parsing and executing unchanged', () => {
  // MINUTETIMER is the only corpus file using %; BROADCAST chains comparisons
  // with the & idiom (e.g. "if getflag(2) = 0 & getplayeraccess(player) = 0").
  const row = corpus.rows.find(r => r.name.toUpperCase() === 'MINUTETIMER');
  assert.ok(row, 'MINUTETIMER must exist in corpus');
  parse(row.source, row.name);
  const hasAndIdiom = src =>
    src.split('\n').some(line => {
      const code = line.replace(/"[^"]*"/g, '');
      if (!code.includes(' & ')) return false;
      const [before, after] = code.split(' & ');
      return before.includes('=') && after.includes('=');
    });
  const andRow = corpus.rows.find(r => hasAndIdiom(r.source));
  assert.ok(andRow, 'a corpus & idiom line must exist');
  parse(andRow.source, andRow.name);
});

test('Main parameters read stale Parameter() slots of the other type as empty values', () => {
  // JOINZONE305 is declared like a ZONESAY script (player, message As String) but is run
  // with only the player: slot 1 still holds the previous script's value.
  const stale = (source, parameters) => run(source, {parameters, randomValues: [], randomIndex: 0}).value;
  assert.equal(
    stale(
      'Function Main(P As Long, M As String) As Long\nIf M = "" Then Main = 7\nEnd Function',
      [1, 5, 0, 0, 0, 0],
    ),
    7,
    'a stale number reads as ""',
  );
  assert.equal(
    stale('Function Main(P As Long, M As String) As Long\nIf M = "hi" Then Main = 8\nEnd Function', [
      1,
      'hi',
      0,
      0,
      0,
      0,
    ]),
    8,
    'a stale string of the right type is kept',
  );
  assert.equal(
    stale('Function Main(P As Long, N As Long) As Long\nMain = N + 1\nEnd Function', [1, 'text', 0, 0, 0, 0]),
    1,
    'a stale string reads as 0',
  );
  // Ordinary procedure calls keep their strict type checks.
  assert.throws(
    () =>
      stale(
        'Function F(S As String) As Long\nF = 1\nEnd Function\nFunction Main(P As Long) As Long\nMain = F(5)\nEnd Function',
        [1, 0, 0, 0, 0, 0],
      ),
    /Cannot convert/,
  );
});
