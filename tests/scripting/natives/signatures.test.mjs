// Synthetic compiler-boundary fixtures; no new live hooks or script rewrites.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ScriptRuntime, createGameRegistry} from '../../../game/scripting/runtime.mjs';
const corpus = JSON.parse(readFileSync('data/game/scripts.json'));
const registry = createGameRegistry(JSON.parse(readFileSync('data/game/catalog.json')));
const context = () => ({
  playerId: 1,
  parameters: [1, 0, 0, 0, 0, 0],
  session: {state: {mapId: 678, hp: 20, energy: 10}, inventory: {items: []}},
});
const run = (body, c) =>
  new ScriptRuntime(
    {...corpus, rows: [{name: 'signature-test', source: `Sub Main(p As Long)\n${body}\nEnd Sub`}]},
    registry,
  ).execute('signature-test', c);
test('declared native arity is exact, including Random and BootPlayer', () => {
  for (const body of [
    'GetPlayerMap()',
    'GetPlayerMap(p,2)',
    'Random()',
    'Random(4,2)',
    'BootPlayer(p)',
    'BootPlayer(p,"reason",3)',
  ]) {
    const c = context(),
      alias = c.session.state,
      before = structuredClone(c);
    assert.throws(() => run(`SetPlayerEnergy(p,20)\n${body}`, c), /arity/);
    assert.deepEqual(c, before);
    assert.deepEqual(alias, before.session.state);
  }
});
test('BootPlayer uses its declared STRING reason and cannot report a successful disconnect without lifecycle support', () => {
  const c = context(),
    before = structuredClone(c);
  assert.throws(() => run('BootPlayer(p,3)', c), /STRING/);
  assert.throws(() => run('BootPlayer(p,"reason")', c), /Unsupported native BootPlayer/);
  assert.deepEqual(c, before);
});
