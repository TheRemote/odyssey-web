import {mkdirSync, readFileSync, writeFileSync, chmodSync} from 'node:fs';
import {lex, parse} from '../game/scripting/language.mjs';
const corpus = JSON.parse(readFileSync(new URL('../data/game/scripts.json', import.meta.url)));
const usage = new Map(),
  unknown = new Map();
const record = (map, name, script) => {
  const key = name.toUpperCase();
  if (!map.has(key)) map.set(key, new Set());
  map.get(key).add(script);
};
function walk(node, script, locals) {
  if (!node || typeof node !== 'object') return;
  if (node.kind === 'call') {
    if (corpus.natives.some(n => n.name.toUpperCase() === node.name.toUpperCase()))
      record(usage, node.name, script);
    else if (!locals.has(node.name.toUpperCase())) record(unknown, node.name, script);
  }
  for (const [key, v] of Object.entries(node))
    if (key !== 'loc') {
      if (Array.isArray(v)) v.forEach(x => walk(x, script, locals));
      else if (v && typeof v === 'object') walk(v, script, locals);
    }
}
const rows = corpus.rows.map(row => {
  const result = {
    rowOrdinal: row.rowOrdinal,
    name: row.name,
    sourceSha256: row.sourceSha256,
    lines: row.lines,
    lexed: false,
    parsed: false,
  };
  try {
    const tokens = lex(row.source, row.name);
    result.lexed = true;
    result.tokens = tokens.length;
    result.commentOnly = tokens.every(t => ['newline', 'eof'].includes(t.kind));
    // Lexical call inventory also covers statements in files with parse errors.
    for (let i = 0; i < tokens.length - 1; i++)
      if (
        tokens[i].kind === 'identifier' &&
        corpus.natives.some(
          n =>
            n.name.toUpperCase() === tokens[i].value.toUpperCase() &&
            (tokens[i + 1].value === '(' || n.params.length === 0),
        )
      )
        record(usage, tokens[i].value, row.name);
    const ast = parse(row.source, row.name);
    result.parsed = true;
    walk(ast, row.name, new Set(ast.procedures.map(p => p.name.toUpperCase())));
  } catch (e) {
    result.diagnostic = {
      code: e.code ?? 'SCRIPT_SYNTAX',
      message: e.message,
      line: e.line,
      column: e.column,
      offset: e.offset,
    };
  }
  return result;
});
// Natives available to scripts in the live world (base registry plus live-only natives).
const {createServer} = await import('../server.mjs');
const implemented = new Set(
  (await createServer({exposeInternals: true})).internals.combatEngine.scripts.runtime.registry.keys(),
);
const natives = [...usage].sort().map(([name, scripts]) => ({
  ...corpus.natives.find(n => n.name.toUpperCase() === name),
  scripts: [...scripts].sort(),
  status: implemented.has(name)
    ? 'bounded single-player binding; see report'
    : 'unsupported: explicit runtime error',
}));
const report = {
  schemaVersion: 1,
  provenance: corpus.provenance,
  counts: {
    collected: rows.length,
    lexed: rows.filter(r => r.lexed).length,
    parsed: rows.filter(r => r.parsed).length,
    failed: rows.filter(r => !r.parsed).length,
    diagnostics: rows.filter(r => r.diagnostic).length,
    lines: rows.reduce((s, r) => s + r.lines, 0),
    empty: corpus.rows.filter(r => !r.source.trim()).length,
    commentOnly: rows.filter(r => r.commentOnly).length,
    nativeUsed: natives.length,
    nativeImplemented: natives.filter(n => implemented.has(n.name.toUpperCase())).length,
    nativeUnsupported: natives.filter(n => !implemented.has(n.name.toUpperCase())).length,
  },
  rows,
  natives,
  unresolvedCalls: [...unknown].map(([name, scripts]) => ({name, scripts: [...scripts]})),
};
mkdirSync(new URL('../qa/scripting/', import.meta.url), {recursive: true});
const out = new URL('../qa/scripting/coverage-detail.json', import.meta.url);
writeFileSync(out, JSON.stringify(report, null, 2));
writeFileSync(
  new URL('../qa/scripting/coverage-summary.json', import.meta.url),
  JSON.stringify(
    {
      counts: report.counts,
      failures: rows.filter(r => !r.parsed),
      nativeStatus: natives.map(({name, index, params, result, status}) => ({
        name,
        index,
        params,
        result,
        status,
      })),
      unresolvedCalls: report.unresolvedCalls,
    },
    null,
    2,
  ) + '\n',
);
console.log(JSON.stringify(report.counts));
console.log(
  rows
    .filter(r => !r.parsed)
    .slice(0, 20)
    .map(r => ({name: r.name, ...r.diagnostic})),
);
