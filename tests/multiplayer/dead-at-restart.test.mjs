// A player who is dead when the server stops comes back dead after the restart (their death
// record keeps what killed them and where they wake, for the death screen); the server starts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {start, player} from '../helpers/live-world.mjs';
import {SourceLife} from '../../game/players/life.mjs';

test('a saved death with its cause and wake place is valid', () => {
  const v = SourceLife.prototype.validate;
  assert.equal(
    v({respawnAt: 5, sourceHp: 3, cause: {kind: 'monster', name: 'Guard'}, wake: 'one of the town inns'}),
    true,
  );
  assert.equal(v({respawnAt: 5, sourceHp: 3}), true);
  assert.equal(v({respawnAt: 5, sourceHp: 3, other: 1}), false);
});

test('the server starts with a player who died just before it stopped', async t => {
  const saveFile = path.join(mkdtempSync(path.join(os.tmpdir(), 'dead-restart-')), 'save.json');
  let api = await start(t, {saveFile});
  const a = await player(t, api, 'Fallen');
  api.internals.commit(a.id, () => {
    a.session.state.hp = 0;
    a.session.death = {
      respawnAt: Date.now() + 60000,
      sourceHp: 20,
      cause: {kind: 'monster', name: 'Guard'},
      wake: 'one of the town inns',
    };
    return {ok: true, event: 'test'};
  });
  await api.stop();
  api = await start(t, {saveFile});
  assert.ok(api.origin, 'started');
});
