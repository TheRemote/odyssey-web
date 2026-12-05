// Generic MBSC-facing source parser. Source is never rewritten or executed by JS.
export class ScriptDiagnostic extends Error {
  constructor(message, token, sourceName = 'script', code = 'SCRIPT_SYNTAX') {
    super(`${sourceName}:${token.line}:${token.column}: ${message}`);
    this.name = 'ScriptDiagnostic';
    this.sourceName = sourceName;
    this.code = code;
    this.line = token.line;
    this.column = token.column;
    this.offset = token.offset;
  }
}
export function lex(source, sourceName = 'script') {
  const tokens = [];
  let i = 0,
    line = 1,
    column = 1;
  const add = (kind, value, offset, l, c) => tokens.push({kind, value, offset, line: l, column: c});
  const fail = (message, offset = i, l = line, c = column) => {
    throw new ScriptDiagnostic(message, {offset, line: l, column: c}, sourceName);
  };
  while (i < source.length) {
    const start = i,
      l = line,
      c = column,
      ch = source[i];
    if (ch === ' ' || ch === '\t') {
      i++;
      column++;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && source[i + 1] === '\n') i++;
      i++;
      add('newline', '\n', start, l, c);
      line++;
      column = 1;
      continue;
    }
    if (ch === "'") {
      while (i < source.length && !['\r', '\n'].includes(source[i])) {
        i++;
        column++;
      }
      continue;
    }
    if (ch === '"') {
      i++;
      column++;
      let value = '';
      let closed = false;
      while (i < source.length && !['\r', '\n'].includes(source[i])) {
        if (source[i] === '"') {
          if (source[i + 1] === '"') {
            value += '"';
            i += 2;
            column += 2;
            continue;
          }
          i++;
          column++;
          closed = true;
          break;
        }
        value += source[i++];
        column++;
      }
      if (!closed) fail('Unterminated string', start, l, c);
      add('string', value, start, l, c);
      continue;
    }
    const id = /^[A-Za-z_][A-Za-z_0-9]*/.exec(source.slice(i));
    if (id) {
      i += id[0].length;
      column += id[0].length;
      add('identifier', id[0], start, l, c);
      continue;
    }
    const num = /^\d+/.exec(source.slice(i));
    if (/^&[Hh][0-9a-fA-F]/.test(source.slice(i)))
      fail(
        'Hex literal is not an MBSC numeric literal (IsNumber accepts digits and - only, Compiler.cpp:1514-1531)',
        start,
        l,
        c,
      );
    if (num) {
      i += num[0].length;
      column += num[0].length;
      add('number', num[0], start, l, c);
      continue;
    }
    // MBSC Compiler::Trim removes expression whitespace next to symbols;
    // Definitions.cpp registers both spellings of each comparison.
    const comparison = /^(?:<[ \t]*[=>]|>[ \t]*[=<]|=[ \t]*[<>])/.exec(source.slice(i));
    if (comparison) {
      const text = comparison[0],
        pair = text.replace(/[ \t]/g, '');
      i += text.length;
      column += text.length;
      add('symbol', {'=<': '<=', '=>': '>=', '><': '<>'}[pair] ?? pair, start, l, c);
      continue;
    }
    // MBSC operator symbols; '$' is XOR and '!' is NOT (Definitions.cpp:1933,1991);
    // no backslash operator and no unary '+' exist in the compiler templates.
    if ('()+-*/^&|%=<>:,$!'.includes(ch)) {
      i++;
      column++;
      add('symbol', ch, start, l, c);
      continue;
    }
    if (ch === '\\')
      fail(
        'Backslash is not a valid operator in MBSC (no backslash template, Definitions.cpp:1922-1996)',
        start,
        l,
        c,
      );
    fail(`Unexpected character U+${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
  }
  add('eof', '', i, line, column);
  return tokens;
}
// MBSC operator precedence is registration order in Definitions.cpp Initialize
// (first registered mask wins the split at its rightmost occurrence,
// Compiler.cpp:1547-1650): & (1922) | (1927) $ (1933) <> (1938) >= (1943)
// <= (1948) = (1953) < (1958) > (1963) + (1968) - (1973) * (1978) / (1983)
// ^ (1988) % (1993); unary NOT/! (1991) and unary - (1996) bind tightest.
const precedence = {
  '&': 1,
  AND: 1,
  '|': 2,
  OR: 2,
  $: 3,
  '<>': 4,
  '>=': 5,
  '<=': 6,
  '=': 7,
  '<': 8,
  '>': 9,
  '+': 10,
  '-': 11,
  '*': 12,
  '/': 13,
  '^': 14,
  '%': 15,
};
export function parse(source, sourceName = 'script') {
  const ts = lex(source, sourceName);
  let i = 0,
    inline = 0;
  const peek = () => ts[i];
  const at = v => !['string', 'number'].includes(peek().kind) && peek().value.toUpperCase() === v;
  const take = () => ts[i++];
  const error = (message, code) => {
    throw new ScriptDiagnostic(message, peek(), sourceName, code);
  };
  const expect = v => {
    if (!at(v)) error(`Expected ${v}, found ${peek().value || peek().kind}`);
    return take();
  };
  const id = () => {
    if (peek().kind !== 'identifier') error('Expected identifier');
    return take().value;
  };
  const eol = () => peek().kind === 'newline' || peek().kind === 'eof' || at(':');
  const separators = () => {
    while (peek().kind === 'newline' || at(':')) take();
  };
  const endline = () => {
    if (!eol() && !(inline && at('ELSE'))) error('Expected end of statement');
    if (!inline) separators();
  };
  function expr(min = 0) {
    const loc = peek();
    let left;
    if (at('-') || at('NOT') || at('!')) {
      const op = take().value.toUpperCase();
      left = {kind: 'unary', op, value: expr(op === '-' ? 17 : 16), loc};
    } else if (at('(')) {
      take();
      left = expr();
      expect(')');
    } else if (peek().kind === 'number') {
      left = {kind: 'number', value: take().value, loc};
    } else if (peek().kind === 'string') {
      left = {kind: 'string', value: take().value, loc};
    } else if (peek().kind === 'identifier') {
      const name = id();
      if (at('(')) {
        take();
        const args = [];
        if (!at(')')) {
          do {
            args.push(expr());
            if (!at(',')) break;
            take();
          } while (true);
        }
        expect(')');
        left = {kind: 'call', name, args, loc};
      } else left = {kind: 'variable', name, loc};
    } else {
      error('Expected expression');
    }
    while (true) {
      const op = peek().value.toUpperCase(),
        p = precedence[op];
      if (['string', 'number'].includes(peek().kind) || p === undefined || p < min) break;
      take();
      left = {kind: 'binary', op, left, right: expr(p + 1), loc};
    }
    return left;
  }
  function block(stop) {
    const body = [];
    separators();
    while (peek().kind !== 'eof' && !stop()) {
      body.push(statement());
      separators();
    }
    return body;
  }
  function statement() {
    const loc = peek();
    if (at('DIM')) {
      take();
      const declarations = [];
      do {
        const name = id();
        expect('AS');
        const type = id().toUpperCase();
        if (!['LONG', 'STRING'].includes(type)) error(`Unsupported declared type ${type}`);
        declarations.push({name, type});
        if (!at(',')) break;
        take();
      } while (true);
      endline();
      return {kind: 'dim', declarations, loc};
    }
    if (at('IF')) {
      take();
      const condition = expr();
      expect('THEN');
      if (!eol()) {
        inline++;
        const yes = [statement()];
        let no = [];
        if (at('ELSE')) {
          take();
          no = [statement()];
        }
        inline--;
        endline();
        return {kind: 'if', condition, yes, no, loc};
      }
      endline();
      const yes = block(() => at('ELSE') || at('ELSEIF') || at('END'));
      let no = [];
      if (at('ELSEIF')) {
        ts[i] = {...peek(), value: 'If'};
        no = [statement()];
        return {kind: 'if', condition, yes, no, loc};
      }
      if (at('ELSE')) {
        take();
        endline();
        no = block(() => at('END'));
      }
      expect('END');
      expect('IF');
      endline();
      return {kind: 'if', condition, yes, no, loc};
    }
    if (at('SELECT')) {
      take();
      expect('CASE');
      const value = expr();
      endline();
      const cases = [];
      // MBSC emits ordinary statements while a SELECT stack entry is active.
      // Preserve their position; the runtime must model selector clobbering.
      const preamble = block(() => at('CASE') || at('END'));
      while (at('CASE')) {
        take();
        let values = null;
        if (at('ELSE')) take();
        else {
          values = [];
          do {
            values.push(expr());
            if (!at(',')) break;
            take();
          } while (true);
        }
        endline();
        const body = block(() => at('CASE') || at('END'));
        cases.push({values, body});
      }
      expect('END');
      expect('SELECT');
      endline();
      return {kind: 'select', value, preamble, cases, loc};
    }
    if (at('FOR')) {
      take();
      const name = id();
      expect('=');
      const from = expr();
      expect('TO');
      const to = expr();
      if (at('STEP'))
        error('FOR...STEP is not a statement in MBSC (template commented out, Definitions.cpp:2020)');
      endline();
      const body = block(() => at('NEXT'));
      expect('NEXT');
      let next = null;
      if (!eol()) next = id();
      endline();
      return {kind: 'for', name, from, to, body, next, loc};
    }
    if (at('WHILE')) {
      take();
      const condition = expr();
      endline();
      const body = block(() => at('WEND'));
      expect('WEND');
      endline();
      return {kind: 'while', condition, body, loc};
    }
    if (at('EXIT')) {
      take();
      const target = id().toUpperCase();
      endline();
      return {kind: 'exit', target, loc};
    }
    if (at('GOTO')) {
      take();
      const target = id();
      endline();
      return {kind: 'goto', target, loc};
    }
    if (peek().kind === 'identifier' && ts[i + 1].value === ':') {
      const name = id();
      take();
      return {kind: 'label', name, loc};
    }
    if (peek().kind === 'identifier' && ts[i + 1].value === '=') {
      const name = id();
      take();
      const value = expr();
      if (!at('ELSE')) endline();
      return {kind: 'assign', name, value, loc};
    }
    const value = expr();
    if (value.kind !== 'call') error('Expected assignment or procedure call');
    if (!at('ELSE')) endline();
    return {kind: 'callStatement', value, loc};
  }
  const procedures = [],
    constants = [];
  separators();
  while (peek().kind !== 'eof') {
    const loc = peek();
    if (at('CONST')) {
      take();
      const name = id();
      expect('=');
      const value = expr();
      endline();
      constants.push({name, value, loc});
      continue;
    }
    const kind = take().value.toUpperCase();
    if (!['FUNCTION', 'SUB'].includes(kind)) error('Expected FUNCTION or SUB');
    const name = id();
    expect('(');
    const params = [];
    if (!at(')')) {
      do {
        const name = id();
        expect('AS');
        const type = id().toUpperCase();
        params.push({name, type});
        if (!at(',')) break;
        take();
      } while (true);
    }
    expect(')');
    let result = 'VOID';
    if (kind === 'FUNCTION') {
      expect('AS');
      result = id().toUpperCase();
    }
    endline();
    const body = block(() => at('END') && ['FUNCTION', 'SUB'].includes(ts[i + 1]?.value.toUpperCase()));
    expect('END');
    expect(kind);
    endline();
    procedures.push({name, kind, params, result, body, loc});
  }
  return {kind: 'program', sourceName, procedures, constants};
}
