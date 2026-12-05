// Staff commands through the original COMMAND scripts: output caps limit what is shown,
// never abort the script; out-of-range objects/scripts do nothing (as the original);
// Windows-1252 text (accented map names) is handled.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {start, player} from '../helpers/live-world.mjs';

const run = (api, a, words) => {
  let r;
  while (words.length < 4) words.push('');
  api.internals.commit(a.id, () => {
    r = api.internals.combatEngine.runHook(a.session, 'COMMAND', words);
    return {ok: true};
  });
  return r;
};

test('/level, /get, /take, /run and /search no longer stop on a missing feature', async t => {
  const api = await start(t);
  const a = await player(t, api, 'TheRemote');
  a.session.access = 4;
  let r = run(api, a, ['level', 'TheRemote', '80']);
  assert.equal(r.error, undefined);
  assert.equal(a.session.inventory.level, 80, 'about 80 experience grants, past the floating-text cap');
  assert.equal(a.session.state.hp, a.session.state.maxHp);
  for (const words of [
    ['get', 'x', '1'],
    ['take', 'x', '1'],
    ['run', ''],
  ]) {
    r = run(api, a, words);
    assert.equal(r.error, undefined, words.join(' '));
  }
  r = run(api, a, ['search', 'Th']);
  assert.equal(r.error, undefined);
  assert.equal(r.notices.length, 100, 'a long result is capped at 100 lines');
});

test('Windows-1252 text: accented map names can be searched and shown', async t => {
  const api = await start(t);
  const a = await player(t, api, 'TheRemote');
  a.session.access = 4;
  const r = run(api, a, ['search', 'TH GAR']);
  assert.equal(r.error, undefined);
  assert.ok(
    r.notices.some(n => n.text.includes('ÐÈÀTH GARÐÊN')),
    JSON.stringify(r.notices.slice(0, 3)),
  );
});
