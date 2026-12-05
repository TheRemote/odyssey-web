// Explicit, user-authorized source corrections for the port. Never change the
// original private corpus or relax native ABI/type checks. Spaces retain source
// offsets/line endings; receipts distinguish original and executed SHA-256.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parse, lex} from '../scripting/language.mjs';
// Applied at build time by tools/stitch_world.mjs (before the world conversion); the
// runtime corpus (data/game/scripts.json) already carries the corrected sources.
const approved = () =>
  JSON.parse(
    readFileSync(new URL('../../data/world/monster-script-corrections.json', import.meta.url), 'utf8'),
  );
const hash = text => createHash('sha256').update(text).digest('hex');
export function correctedMonsterCorpus(corpus, manifest = approved()) {
  if (manifest.version !== 1 || !Array.isArray(manifest.patches))
    throw new Error('Invalid script correction manifest');
  const pending = new Map(manifest.patches.map(p => [p.script.toUpperCase(), p]));
  if (pending.size !== manifest.patches.length) throw new Error('Duplicate script correction');
  const rows = corpus.rows.map(row => {
    const patch = pending.get(row.name.toUpperCase());
    if (!patch) return row;
    pending.delete(row.name.toUpperCase());
    if (hash(row.source) !== patch.originalSourceSha256 || row.sourceSha256 !== patch.originalSourceSha256)
      throw new Error(`Script correction source drift: ${row.name}`);
    const ast = parse(row.source, row.name),
      calls = [];
    const walk = n => {
      if (!n || typeof n !== 'object') return;
      if (n.kind === 'call' && n.name.toUpperCase() === 'SPAWNMONSTER' && n.args.length === 5) calls.push(n);
      for (const v of Object.values(n))
        if (v && typeof v === 'object') Array.isArray(v) ? v.forEach(walk) : walk(v);
    };
    walk(ast);
    if (calls.length !== patch.calls.length)
      throw new Error(`Script correction call-count drift: ${row.name}`);
    const text = row.source.split(''),
      tokens = lex(row.source, row.name),
      corrections = [];
    for (const entry of patch.calls) {
      const call = calls.find(
          c => c.loc.offset === entry.offset && c.loc.line === entry.line && c.loc.column === entry.column,
        ),
        arg = call?.args[4];
      if (!arg || arg.kind !== 'number' || arg.value !== entry.removedValue)
        throw new Error(`Script correction argument drift: ${row.name}`);
      const at = tokens.findIndex(t => t.offset === arg.loc.offset),
        comma = tokens
          .slice(0, at)
          .filter(t => t.kind !== 'newline')
          .at(-1);
      if (at < 0 || comma?.value !== ',') throw new Error(`Script correction token drift: ${row.name}`);
      text[comma.offset] = ' ';
      for (let i = 0; i < arg.value.length; i++) text[arg.loc.offset + i] = ' ';
      corrections.push({
        kind: 'remove-surplus-SpawnMonster-argument',
        line: entry.line,
        column: entry.column,
        removedValue: entry.removedValue,
      });
    }
    const source = text.join('');
    parse(source, row.name);
    return {
      ...row,
      source,
      sourceSha256: hash(source),
      originalSourceSha256: row.sourceSha256,
      compatibilityCorrections: corrections,
    };
  });
  if (pending.size) throw new Error('Approved correction source missing');
  return {...corpus, rows};
}
