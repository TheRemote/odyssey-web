// DirectXClient modProcess.bas Case 49 "Player Hit You": a player hit by another player hears
// the hit (sound 2); a script sound for another player reaches them (combat.mjs fanout).
import test from 'node:test';
import assert from 'node:assert/strict';
import {start, player, settle} from '../helpers/live-world.mjs';
import {tileAt, zoneAt} from '../../game/world/map.mjs';

test('the victim of a player attack hears the hit', async t => {
  const api = await start(t, {random: () => 0.5});
  const a = await player(t, api, 'Attacker'),
    b = await player(t, api, 'Victim');
  let spot = null;
  for (const [id, m] of api.internals.maps) {
    for (const tl of m.tiles ?? []) {
      if (tl.att || tl.att2) continue;
      const n = tileAt(m, tl.x + 1, tl.y);
      if (!n || n.att || n.att2) continue;
      const z = zoneAt(m, tl.x, tl.y);
      if (z.flags & 64 && !(z.flags & 1)) {
        spot = {mapId: id, x: tl.x, y: tl.y};
        break;
      }
    }
    if (spot) break;
  }
  assert.ok(spot, 'a PK area');
  for (const [p, dx, dir] of [
    [a, 0, 3],
    [b, 1, 2],
  ])
    api.internals.commit(p.id, () => {
      Object.assign(p.session.state, {mapId: spot.mapId, x: spot.x + dx, y: spot.y, direction: dir});
      return {ok: true};
    });
  api.internals.commit(b.id, () => {
    b.session.state.hp = b.session.state.maxHp;
    return {ok: true};
  });
  await settle(300);
  const slot = api.internals.liveRuntime.slot(b.session),
    before = b.session.state.hp;
  let hits = 0;
  for (let i = 0; i < 8 && hits === 0; i++) {
    const r = await api.post('/api/combat', {sessionId: a.id, action: 'attackPlayer', playerId: slot});
    if (r.data.event === 'player-hit') hits++;
    await settle(950);
  }
  assert.ok(hits > 0 && b.session.state.hp < before, 'the attack landed');
  await settle(300);
  assert.ok(
    b.events.some(e => e.type === 'notice' && e.notice?.sound === 2),
    'the victim got sound 2',
  );
});
