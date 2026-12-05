// Every script function the original exposes (the 208 of data/game/scripts.json `natives`, the
// FunctionTable of Server/modScript.bas plus the web port's zone/quest additions) runs through
// the live engine without an error, whether or not any original script calls it: no stubs.
// Each is called once, as a fresh player, with ordinary arguments for its declared parameters.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {start, player} from '../helpers/live-world.mjs';

const natives = JSON.parse(
  readFileSync(new URL('../../data/game/scripts.json', import.meta.url), 'utf8'),
).natives;
const PLAYER = /^(Player|Index|Attacker|Attackee|Player1|Player2|SourcePlayer|TargetPlayer|Except)$/;
function arg({name, type}, fn) {
  if (type === 'STRING')
    return name === 'Script' ? '"EVERYNATIVEHELPER"' : name === 'Filename' ? '"everynative"' : '"test"';
  if (PLAYER.test(name) && !/Monster/.test(fn)) return 'Player';
  if (name === 'Map') return 'GetPlayerMap(Player)';
  if (name === 'X' || name === 'X1' || name === 'X2') return 'GetPlayerX(Player)';
  if (name === 'Y' || name === 'Y1' || name === 'Y2') return 'GetPlayerY(Player)';
  if (name === 'Divisor') return '2';
  if (name === 'Monster' || (name === 'Index' && /Monster/.test(fn))) return '0';
  return '1';
}
test('every original script function runs in the live game without an error', async t => {
  const api = await start(t);
  const gm = await player(t, api, 'Builder');
  api.internals.sessions.get(gm.id).access = 4;
  const save = async (name, source) => {
    const r = await api.post('/api/inspector/script-save', {sessionId: gm.id, name, source});
    assert.equal(r.status, 200, `${name}: ${JSON.stringify(r.data)}`);
  };
  await save('EVERYNATIVEHELPER', 'Sub Main(Player As Long)\r\nEnd Sub');
  const pc = await player(t, api, 'Caller');
  const baseline = structuredClone(pc.session);
  // BootPlayer and BanPlayer are aimed at another player (they disconnect whoever they hit).
  const victim = await player(t, api, 'Victim');
  const victimSlot = api.internals.liveRuntime.slot(victim.session);
  const failures = [];
  // BootPlayer and BanPlayer disconnect the caller: last.
  const last = new Set(['BootPlayer', 'BanPlayer']);
  for (const n of [...natives.filter(n => !last.has(n.name)), ...natives.filter(n => last.has(n.name))]) {
    const call = `${n.name}(${n.params.map(p => (last.has(n.name) && p.name === 'Player' ? String(victimSlot) : arg(p, n.name))).join(', ')})`;
    const body =
      n.kind === 'FUNCTION' ? `Dim R As ${n.result === 'STRING' ? 'String' : 'Long'}\r\nR = ${call}` : call;
    const name = `EVERYNATIVE${n.index}`;
    await save(name, `Sub Main(Player As Long)\r\n${body}\r\nEnd Sub`);
    api.internals.commit(pc.id, () => {
      for (const k of Object.keys(pc.session)) if (!['combat', 'id'].includes(k)) delete pc.session[k];
      const {combat, id, ...rest} = structuredClone(baseline);
      Object.assign(pc.session, rest);
      return {ok: true};
    });
    let out;
    try {
      out = api.internals.combatEngine.runHook(pc.session, name, []);
    } catch (error) {
      failures.push(`${n.name}: threw ${error.message}`);
      break;
    }
    if (out.error) failures.push(`${n.name}: ${out.error}`);
  }
  assert.deepEqual(failures, [], failures.join('\n'));
});
