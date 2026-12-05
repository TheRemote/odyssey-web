// Take player commands out of the COMMAND script: each `If strcmp(Command, "<name>") Then ...
// End If` block for the names given is removed (the rest of the script is unchanged).
//
//   node tools/remove_commands.mjs --save <sessions.json> sprite status push incognito pkremove [--apply]
// Without --apply it only prints what would go. Run it with the game server stopped.
import {createServer} from '../server.mjs';
const args = process.argv.slice(2),
  flag = n => {
    const i = args.indexOf(n);
    return i >= 0 ? args[i + 1] : null;
  };
const saveFile = flag('--save'),
  apply = args.includes('--apply');
const names = args
  .filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--save')
  .map(n => n.toLowerCase());
if (!saveFile || !names.length) {
  console.error('Usage: node tools/remove_commands.mjs --save <sessions.json> name... [--apply]');
  process.exit(2);
}
const server = await createServer({joinGame: false, exposeInternals: true, saveFile});
const src = server.internals.scriptText('COMMAND');
if (!src) {
  console.error('No COMMAND script.');
  process.exit(1);
}
const lines = src.split(/\r?\n/),
  out = [];
let removed = [];
for (let i = 0; i < lines.length; i++) {
  const m = /^\s*If\s+strcmp\s*\(\s*Command\s*,\s*"([^"]+)"\s*\)\s*Then\s*$/i.exec(lines[i]);
  if (m && names.includes(m[1].toLowerCase())) {
    // to the matching End If (nested Ifs counted; one-line Ifs ignored)
    let depth = 1,
      j = i + 1;
    for (; j < lines.length && depth > 0; j++) {
      const l = lines[j].replace(/'.*$/, '').trim();
      if (/^If\b.*\bThen$/i.test(l)) depth++;
      else if (/^End\s+If\b/i.test(l)) depth--;
    }
    removed.push(`${m[1]} (${j - i} lines)`);
    i = j - 1;
    if (out.length && !out.at(-1).trim() && !(lines[j] ?? '').trim()) i++;
    continue;
  }
  out.push(lines[i]);
}
console.log(`COMMAND: ${removed.length ? removed.join(', ') : 'nothing'} removed.`);
if (apply && removed.length) {
  const r = server.internals.saveScriptEdit('COMMAND', out.join('\r\n'));
  if (!r.ok) {
    console.error('NOT saved:', JSON.stringify(r.errors).slice(0, 400));
    process.exit(1);
  }
  console.log('Saved.');
} else if (!apply) console.log('Dry run: nothing saved (add --apply).');
process.exit(0);
