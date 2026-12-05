// KILLPLAYER can stop a kill ("God Death": staff can't die). The victim survives; it must not
// be left at 0 HP (which the port reads as dead: death screen, no moving, no regeneration).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {start, player, settle} from '../helpers/live-world.mjs';
import {tileAt, zoneAt} from '../../game/world/map.mjs';

const pkSpot = api => {
  for (const [id, m] of api.internals.maps) {
    for (const tl of m.tiles ?? []) {
      if (tl.att || tl.att2) continue;
      const n = tileAt(m, tl.x + 1, tl.y);
      if (!n || n.att || n.att2) continue;
      const z = zoneAt(m, tl.x, tl.y);
      if (z.flags & 64 && !(z.flags & 1)) return {mapId: id, x: tl.x, y: tl.y};
    }
  }
};

test('a staff member struck down by a player survives with 1 HP, alive and free to move', async t => {
  const api = await start(t, {random: () => 0.5});
  const a = await player(t, api, 'Attacker'),
    b = await player(t, api, 'Guardian');
  b.session.access = 2;
  const spot = pkSpot(api);
  for (const [p, dx, dir] of [
    [a, 0, 3],
    [b, 1, 2],
  ])
    api.internals.commit(p.id, () => {
      Object.assign(p.session.state, {mapId: spot.mapId, x: spot.x + dx, y: spot.y, direction: dir});
      return {ok: true};
    });
  api.internals.commit(b.id, () => {
    b.session.state.hp = 1;
    return {ok: true};
  });
  await settle(300);
  const slot = api.internals.liveRuntime.slot(b.session);
  let landed = false;
  for (let i = 0; i < 8 && !landed; i++) {
    const r = await api.post('/api/combat', {sessionId: a.id, action: 'attackPlayer', playerId: slot});
    landed = r.data.event === 'player-hit';
    await settle(950);
  }
  assert.ok(landed, 'the blow landed');
  assert.equal(b.session.death, undefined, 'not dead (God Death)');
  assert.equal(b.session.state.hp, 1, 'left with 1 HP, not 0');
  b.session.lastMove = 0;
  assert.equal((await api.post('/api/move', {sessionId: b.id, direction: 'up'})).status, 200);
});

test('a player saved alive at 0 HP gets 1 HP back when the server loads', async t => {
  const dir = mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'spared-'));
  const saveFile = path.join(dir, 's.json');
  let api = await start(t, {saveFile});
  const p = await player(t, api, 'Stuck', {username: 'stuckacct'});
  await api.stop();
  const save = JSON.parse(readFileSync(saveFile, 'utf8'));
  const sessions = Array.isArray(save.sessions)
    ? save.sessions.map(e => e[1] ?? e)
    : Object.values(save.sessions);
  for (const s of sessions)
    if (s.accountUsername === 'stuckacct') {
      s.state.hp = 0;
      delete s.death;
    }
  writeFileSync(saveFile, JSON.stringify(save));
  api = await start(t, {saveFile});
  const again = [...api.internals.sessions.values()].find(s => s.accountUsername === 'stuckacct');
  assert.equal(again.state.hp, 1);
  assert.equal(again.death, undefined);
});
