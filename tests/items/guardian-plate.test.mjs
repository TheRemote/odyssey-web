// USEOBJ230 (the Guardian Plate) marks the plate with suffix 255 when it is used, a number with
// no row in the suffix table. The original's suffix array is 0-255 and a modifier whose row is
// blank adds nothing (modServer.bas Select Case ModificationType 8-13 only), so the plate is
// marked and equipped, with no bonus and no error.
import test from 'node:test';
import assert from 'node:assert/strict';
import {start, player, settle} from '../helpers/live-world.mjs';
import {Affixes} from '../../game/items/affixes.mjs';
import {readFileSync} from 'node:fs';

test('the Guardian Plate equips: its script sets suffix 255 (no row), which adds nothing', async t => {
  const api = await start(t);
  const pc = await player(t, api, 'Plated');
  api.internals.commit(pc.id, () => {
    pc.session.inventory.level = 60;
    pc.session.state.level = 60;
    pc.session.inventory.items = pc.session.inventory.items.filter(i => i.slot !== 1);
    pc.session.inventory.items.push({slot: 1, objectId: 230, quantity: 1, value: 0, equipped: false});
    return {ok: true};
  });
  const r = await api.post('/api/inventory', {sessionId: pc.id, action: 'use', slot: 1});
  await settle(100);
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  assert.doesNotMatch(r.data.message ?? '', /not ported/);
  const plate = pc.session.inventory.items.find(i => i.objectId === 230);
  assert.equal(plate.suffix, 255);
  assert.equal(plate.equipped, true);
  const affixes = new Affixes(
    JSON.parse(readFileSync(new URL('../../data/game/extended-catalog.json', import.meta.url), 'utf8')),
  );
  assert.deepEqual(affixes.effects({suffix: 255, prefix: 0}), {
    physicalAttack: 0,
    totalDefense: 0,
    magicDefense: 0,
    maxHp: 0,
    maxMana: 0,
    maxEnergy: 0,
  });
});
