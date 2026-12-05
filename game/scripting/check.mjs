// Compile-time check for staff-edited scripts (the original client compiled a
// script with MBSC before uploading it, frmMain EDITSCRIPT → opcode 60). Syntax
// comes from the same parser the runtime uses; the semantic checks mirror what
// the runtime would otherwise only discover when the script runs: Main present,
// declared locals and types, known functions/natives with the right argument
// count, natives that this server provides, and GOTO labels.
import {parse, ScriptDiagnostic} from './language.mjs';

const upper = s => String(s).toUpperCase();
const TYPES = new Set(['LONG', 'STRING']);
export const SCRIPT_NAME = /^[A-Za-z0-9_]{1,25}$/;
export const MAX_SCRIPT_SOURCE = 65536;

// natives: Map NAME -> {name,params,result} (corpus declarations);
// constants: Map NAME -> value; available: Set of native NAMEs the live server implements.
export function checkScript(source, {name = 'script', natives, constants, available}) {
  const errors = [],
    at = (loc, message) => errors.push({line: loc?.line ?? 1, column: loc?.column ?? 1, message});
  if (typeof source !== 'string')
    return {ok: false, errors: [{line: 1, column: 1, message: 'Source must be text.'}]};
  if (source.length > MAX_SCRIPT_SOURCE)
    return {
      ok: false,
      errors: [{line: 1, column: 1, message: `Scripts are limited to ${MAX_SCRIPT_SOURCE} characters.`}],
    };
  let ast;
  try {
    ast = parse(source, name);
  } catch (error) {
    if (error instanceof ScriptDiagnostic)
      return {
        ok: false,
        errors: [
          {line: error.line, column: error.column, message: error.message.replace(/^[^:]*:\d+:\d+: /, '')},
        ],
      };
    return {ok: false, errors: [{line: 1, column: 1, message: error.message}]};
  }
  const procs = new Map();
  for (const p of ast.procedures) {
    if (procs.has(upper(p.name))) at(p.loc, `${p.name} is defined more than once.`);
    procs.set(upper(p.name), p);
    if (natives.has(upper(p.name))) at(p.loc, `${p.name} is the name of a built-in function.`);
  }
  if (!procs.has('MAIN')) at({line: 1, column: 1}, 'A script needs a Sub Main or Function Main.');
  const scriptConstants = new Set(ast.constants.map(c => upper(c.name)));
  const isConstant = n => scriptConstants.has(n) || constants.has(n);
  for (const proc of ast.procedures) {
    const locals = new Map(),
      labels = new Set(),
      gotos = [];
    const declare = (n, type, loc) => {
      const k = upper(n);
      if (locals.has(k)) at(loc, `${n} is declared more than once in ${proc.name}.`);
      if (!TYPES.has(upper(type))) at(loc, `${n}: unknown type ${type} (use Long or String).`);
      locals.set(k, upper(type));
    };
    for (const p of proc.params) declare(p.name, p.type, proc.loc);
    if (proc.kind === 'FUNCTION') {
      if (!TYPES.has(proc.result)) at(proc.loc, `${proc.name}: unknown result type ${proc.result}.`);
      locals.set(upper(proc.name), proc.result);
    }
    // Dim declarations are procedure-wide wherever they appear (as at run time).
    const collect = body => {
      for (const s of body ?? []) {
        if (s.kind === 'dim') for (const d of s.declarations) declare(d.name, d.type, s.loc);
        if (s.kind === 'label') labels.add(upper(s.name));
        if (s.kind === 'goto') gotos.push(s);
        collect(s.yes);
        collect(s.no);
        collect(s.body);
        collect(s.preamble);
        for (const c of s.cases ?? []) collect(c.body);
      }
    };
    collect(proc.body);
    const visit = node => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        for (const n of node) visit(n);
        return;
      }
      switch (node.kind) {
        case 'assign':
        case 'for':
          if (!locals.has(upper(node.name)))
            at(node.loc, `${node.name} is not declared (add Dim ${node.name} As Long).`);
          break;
        case 'variable': {
          const k = upper(node.name);
          if (!locals.has(k) && !isConstant(k) && natives.get(k)?.params.length !== 0)
            at(node.loc, `Unknown name ${node.name}.`);
          else if (!locals.has(k) && !isConstant(k) && !available.has(k))
            at(node.loc, `${node.name} is not available on this server.`);
          break;
        }
        case 'call': {
          const k = upper(node.name),
            local = procs.get(k),
            native = natives.get(k);
          if (local) {
            if (node.args.length !== local.params.length)
              at(node.loc, `${node.name} takes ${local.params.length} argument(s), not ${node.args.length}.`);
          } else if (!native) at(node.loc, `Unknown function ${node.name}.`);
          else {
            if (node.args.length !== native.params.length)
              at(
                node.loc,
                `${native.name} takes ${native.params.length} argument(s) (${native.params.map(p => p.name).join(', ') || 'none'}), not ${node.args.length}.`,
              );
            if (!available.has(k)) at(node.loc, `${native.name} is not available on this server.`);
          }
          break;
        }
      }
      for (const [key, value] of Object.entries(node))
        if (key !== 'loc' && value && typeof value === 'object') visit(value);
    };
    visit(proc.body);
    for (const g of gotos)
      if (!labels.has(upper(g.target))) at(g.loc, `GoTo ${g.target}: no such label in ${proc.name}.`);
  }
  errors.sort((a, b) => a.line - b.line || a.column - b.column);
  return {ok: errors.length === 0, errors};
}
