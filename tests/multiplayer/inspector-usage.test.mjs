// The inspector's "Used in" lists for objects and monsters (game/editor/usage.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {start, player} from '../helpers/live-world.mjs';

test('object and monster usage: maps, NPC trades, loot, spawn areas and scripts; staff only', async t => {
  const api = await start(t);
  const gm = await player(t, api, 'Gm');
  gm.session.access = 2;
  const pc = await player(t, api, 'Pc');
  const usage = async (kind, id, sid = gm.id) => {
    const r = await fetch(`${api.origin}/api/inspector/usage?kind=${kind}&id=${id}`, {
      headers: {'X-Session-Id': sid},
    });
    return {status: r.status, data: await r.json()};
  };
  assert.equal((await usage('objects', 6, pc.id)).status, 403);
  assert.equal((await usage('halls', 6)).status, 400);
  const gold = (await usage('objects', 6)).data.used,
    kinds = new Set(gold.map(u => u.kind));
  for (const k of ['map', 'npc', 'loot', 'script']) assert.ok(kinds.has(k), `gold is used in ${k}`);
  const bank = gold.find(u => u.kind === 'map' && u.map === 5);
  assert.equal(bank.as, 'Display object', 'the bank counter');
  assert.ok(gold.find(u => u.kind === 'map' && u.count > 1).at.every(p => p.length === 2));
  const key = (await usage('objects', 1)).data.used;
  assert.ok(key.some(u => u.kind === 'map' && u.as === 'Key door'));
  const rat = (await usage('monsters', 2)).data.used;
  assert.ok(rat.length > 10 && rat.every(u => u.kind === 'spawn' && u.slots > 0));
  assert.deepEqual((await usage('objects', 65000)).data.used, []);
  // NPCs: where they are placed (Granny Korgins runs the Potion Shop, map 7).
  const granny = (await usage('npcs', 2)).data.used;
  assert.ok(
    granny.some(u => u.kind === 'place' && u.map === 7 && u.at[0].length === 2 && u.radius > 0),
    JSON.stringify(granny),
  );
  assert.deepEqual((await usage('npcs', 65000)).data.used, []);
});
