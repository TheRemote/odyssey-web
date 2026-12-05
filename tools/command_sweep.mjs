// Runs every command the original COMMAND, command2 and COMMAND3 scripts handle, as staff,
// with realistic arguments (no target, yourself, another online player) and lists the ones
// that fail. Usage: node tools/command_sweep.mjs
import {readFileSync} from 'node:fs';
import {start, player, settle} from '../tests/helpers/live-world.mjs';
const corpus = JSON.parse(readFileSync(new URL('../data/game/scripts.json', import.meta.url), 'utf8'));
const src = corpus.rows
  .filter(r => ['COMMAND', 'COMMAND2', 'COMMAND3'].includes(r.name.toUpperCase()))
  .map(r => r.source)
  .join('\n');
const names = [...new Set([...src.matchAll(/strcmp\(\s*Command\s*,\s*"([^"]+)"\)/gi)].map(m => m[1]))].filter(
  n => !['saveme', 'fille'].includes(n),
);
const party = [...new Set([...src.matchAll(/strcmp\(\s*Parm1\s*,\s*"([^"]+)"\)/gi)].map(m => m[1]))].filter(
  Boolean,
);
const t = {after() {}};
const api = await start(t);
const a = await player(t, api, 'TheRemote');
a.session.access = 4;
const b = await player(t, api, 'Other');
const cases = [];
for (const n of names) {
  cases.push([n, '', '', '']);
  cases.push([n, 'TheRemote', '50', '1']);
  cases.push([n, 'Other', '50', '1']);
  cases.push([n, 'Other', 'reason text', '']);
}
for (const p of party) cases.push(['party', p, 'Other', '']);
const failures = new Map();
for (const words of cases) {
  // restore vitals/position between runs so one command can't break the next
  for (const s of [a.session, b.session]) {
    Object.assign(s.state, {mapId: 1, x: 112, y: 89});
    s.state.hp = Math.max(1, s.state.hp);
    s.death = undefined;
  }
  let r;
  try {
    api.internals.commit(a.id, () => {
      r = api.internals.combatEngine.runHook(a.session, 'COMMAND', words);
      return {ok: true};
    });
  } catch (e) {
    r = {error: 'commit: ' + e.message};
  }
  if (r?.error) {
    const k = r.error.replace(/^[A-Z0-9_]+:\d+:\d+: /, '');
    const list = failures.get(k) ?? [];
    list.push(`/${words.filter(Boolean).join(' ')} [${r.error.split(':')[0]}]`);
    failures.set(k, list);
  }
}
console.log(`${cases.length} command runs, ${[...failures.values()].flat().length} failed`);
for (const [k, v] of [...failures].sort((x, y) => y[1].length - x[1].length))
  console.log(`- ${k} (${v.length}): ${v.slice(0, 6).join(', ')}`);
process.exit(0);
