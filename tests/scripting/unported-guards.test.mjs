// Script natives that used to stop with "needs a feature that is not ported yet":
// equipment reads with a projectile weapon worn (the original wears it in the weapon slot,
// modProcess.bas 1370-1379, and its arrows in slot 6), and a negative GivePlayerExp
// (GainExp adds it as given; a saved character's experience stops at 0).
import test from 'node:test';
import assert from 'node:assert/strict';
import {start, player, settle} from '../helpers/live-world.mjs';

async function staffScript(t, api, name, source) {
  const gm = await player(t, api, 'Scripter');
  api.internals.sessions.get(gm.id).access = 2;
  const r = await api.post('/api/inspector/script-save', {sessionId: gm.id, name, source});
  assert.equal(r.status, 200, JSON.stringify(r.data));
}
test('a bow in the weapon slot: equipment natives read and mark it like any weapon', async t => {
  const api = await start(t);
  await staffScript(
    t,
    api,
    'BOWCHECK',
    [
      'Sub Main(Player As Long)',
      '  SetEquippedItemSuffix(Player, 1, 2)',
      '  PlayerMessage(Player, StrCat("suffix ", Str(GetEquippedItemSuffix(Player, 1))), 15)',
      'End Sub',
    ].join('\r\n'),
  );
  const pc = await player(t, api, 'Archer');
  api.internals.commit(pc.id, () => {
    pc.session.inventory.items = [
      {slot: 1, objectId: 30, quantity: 1, value: 0, equipped: true, durability: null},
      {slot: 2, objectId: 71, quantity: 20, value: 20, equipped: true, durability: null},
    ];
    return {ok: true};
  });
  const out = api.internals.combatEngine.runHook(pc.session, 'BOWCHECK', []);
  assert.equal(out.error, undefined, out.error);
  assert.equal(pc.session.inventory.items.find(i => i.objectId === 30).suffix, 2);
  assert.ok(
    out.notices.some(n => /suffix 2/.test(n.text)),
    JSON.stringify(out.notices),
  );
});
test('GivePlayerExp with a negative amount takes experience away, down to 0', async t => {
  const api = await start(t);
  await staffScript(
    t,
    api,
    'EXPDOWN',
    'Sub Main(Player As Long)\r\n  GivePlayerExp(Player, -300)\r\nEnd Sub',
  );
  const pc = await player(t, api, 'Learner');
  api.internals.commit(pc.id, () => {
    pc.session.character.experience = 500;
    return {ok: true};
  });
  let out = api.internals.combatEngine.runHook(pc.session, 'EXPDOWN', []);
  assert.equal(out.error, undefined, out.error);
  assert.equal(pc.session.character.experience, 200);
  out = api.internals.combatEngine.runHook(pc.session, 'EXPDOWN', []);
  assert.equal(out.error, undefined, out.error);
  assert.equal(pc.session.character.experience, 0);
});
