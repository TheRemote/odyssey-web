// Staff movement (DirectXClient/modOdyssey.bas CheckKeys, IsVacant, NoDirectionalWalls):
// staff cross a tile in two frames through walls and monsters; holding Shift they move like
// players (the original's key was Alt, the browser's Back shortcut). Players can't.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {start, player, settle} from '../helpers/live-world.mjs';
import {tileAt} from '../../game/world/map.mjs';
import {createMotion, sampleMotion} from '../../public/animation.mjs';

test('a staff step of 16 px crosses a tile in two frames', () => {
  const m = createMotion({mapId: 1, x: 4, y: 4}, {mapId: 1, x: 5, y: 4}, 0, {step: 16});
  assert.equal(sampleMotion(m, 26).x, 4 * 32 + 16);
  assert.equal(sampleMotion(m, 52).x, 5 * 32);
  assert.equal(sampleMotion(m, 52).moving, false);
});

test('staff walk through walls unless holding Shift; players never do', async t => {
  const api = await start(t);
  const world = api.internals.maps.get(1);
  // A wall with open ground on its left.
  let spot = null;
  for (const t2 of world.tiles) {
    if (t2.att !== 1) continue;
    const l = tileAt(world, t2.x - 1, t2.y);
    if (l && l.att === 0 && l.att2 === 0) {
      spot = {x: t2.x - 1, y: t2.y};
      break;
    }
  }
  assert.ok(spot, 'a wall with open ground beside it');
  const tryMove = async (p, body) => {
    api.internals.commit(p.id, () => {
      Object.assign(p.session.state, {mapId: 1, ...spot, direction: 3});
      return {ok: true};
    });
    p.session.lastMove = 0;
    const r = await api.post('/api/move', {sessionId: p.id, direction: 'right', ...body});
    await settle(50);
    return [r.status, p.session.state.x - spot.x, r.data.event];
  };
  const staff = await player(t, api, 'Staffer');
  staff.session.access = 1;
  const energy = staff.session.state.energy;
  assert.deepEqual(
    await tryMove(staff, {free: true}),
    [200, 1, 'move'],
    'a staff member walks onto the wall',
  );
  assert.equal(staff.session.state.energy, energy, 'without spending energy');
  assert.deepEqual(
    (await tryMove(staff, {running: true})).slice(0, 2),
    [200, 0],
    'holding Shift, the wall blocks',
  );
  const pc = await player(t, api, 'Player');
  assert.deepEqual(
    (await tryMove(pc, {free: true})).slice(0, 2),
    [200, 0],
    'a player asking for it is still blocked',
  );
  assert.equal(
    (await api.post('/api/move', {sessionId: pc.id, direction: 'right', free: 'yes'})).status,
    400,
  );
});

test('pressing Shift mid-run: the normal step right after a staff step is not refused', async t => {
  const api = await start(t);
  const staff = await player(t, api, 'Runner');
  staff.session.access = 1;
  // Open ground: two free tiles to the right of the start.
  const map = api.internals.maps.get(1);
  let spot = null;
  for (const t2 of map.tiles) {
    const a = tileAt(map, t2.x + 1, t2.y),
      b = tileAt(map, t2.x + 2, t2.y);
    if (t2.att === 0 && a?.att === 0 && b?.att === 0 && !a.att2 && !b.att2 && !t2.att2) {
      spot = {x: t2.x, y: t2.y};
      break;
    }
  }
  api.internals.commit(staff.id, () => {
    Object.assign(staff.session.state, {mapId: 1, ...spot, direction: 3});
    return {ok: true};
  });
  staff.session.lastMove = 0;
  const first = await api.post('/api/move', {sessionId: staff.id, direction: 'right', free: true});
  assert.equal(first.data.event, 'move');
  await settle(45);
  const second = await api.post('/api/move', {sessionId: staff.id, direction: 'right', running: true});
  assert.equal(second.data.event, 'move', 'not a cooldown');
  assert.equal(staff.session.state.x, spot.x + 2);
  // A player's steps keep the normal wait.
  const pc = await player(t, api, 'Walker');
  api.internals.commit(pc.id, () => {
    Object.assign(pc.session.state, {mapId: 1, ...spot, direction: 3});
    return {ok: true};
  });
  pc.session.lastMove = 0;
  // (a few steps bunched by the network are allowed; a rapid burst is not all accepted)
  const events = [];
  for (let i = 0; i < 8; i++)
    events.push(
      (await api.post('/api/move', {sessionId: pc.id, direction: i % 2 ? 'left' : 'right'})).data.event,
    );
  assert.ok(events.includes('cooldown'), events.join(','));
});

test('moves stream: several sent at once all apply, the pace still holds', async t => {
  const api = await start(t);
  const staff = await player(t, api, 'Runner');
  staff.session.access = 1;
  const place = () => {
    api.internals.commit(staff.id, () => {
      Object.assign(staff.session.state, {mapId: 1, x: 110, y: 92, direction: 3});
      return {ok: true};
    });
    staff.session.lastMove = 0;
  };
  place();
  // Four steps sent without waiting for answers (the client keeps up to four in flight).
  const sent = await Promise.all(
    [1, 2, 3, 4].map(() => api.post('/api/move', {sessionId: staff.id, direction: 'right', free: true})),
  );
  assert.deepEqual(
    sent.map(r => r.status),
    [200, 200, 200, 200],
  );
  await settle(100);
  assert.equal(staff.session.state.x, 114, 'all four applied, though they arrived together');
  // The average pace holds: steps beyond the allowance are refused until time catches up.
  place();
  let refused = 0;
  for (let i = 0; i < 10; i++) {
    const r = await api.post('/api/move', {sessionId: staff.id, direction: 'right', free: true});
    if (r.data.event === 'cooldown') refused++;
  }
  assert.ok(refused > 0, 'a burst of ten in a few milliseconds is not all accepted');
  await settle(300);
  assert.equal(
    (await api.post('/api/move', {sessionId: staff.id, direction: 'right', free: true})).data.event,
    'move',
    'once time has passed, moving again is fine',
  );
});

test('players are held to the game step time: a client sending steps faster than a walk is refused', async t => {
  const api = await start(t);
  const pc = await player(t, api, 'Hasty');
  // A long open row to walk along.
  const map = api.internals.maps.get(1);
  let spot = null;
  for (const t2 of map.tiles) {
    let ok = true;
    for (let i = 0; i <= 8 && ok; i++) {
      const u = tileAt(map, t2.x + i, t2.y);
      ok = !!u && u.att === 0 && !u.att2;
    }
    if (ok) {
      spot = {x: t2.x, y: t2.y};
      break;
    }
  }
  assert.ok(spot, 'open ground');
  api.internals.commit(pc.id, () => {
    Object.assign(pc.session.state, {mapId: 1, ...spot, direction: 3});
    return {ok: true};
  });
  pc.session.lastMove = 0;
  // Fourteen steps 120 ms apart (a walk is 416 ms a step): up to five go on the allowance for
  // steps the network bunches, then the client is held to a walk's pace.
  const events = [];
  for (let i = 0; i < 14; i++) {
    events.push((await api.post('/api/move', {sessionId: pc.id, direction: 'right'})).data.event);
    await new Promise(r => setTimeout(r, 120));
  }
  const moved = pc.session.state.x - spot.x;
  assert.ok(moved >= 5 && moved <= 10, `moved ${moved} tiles`);
  assert.ok(events.includes('cooldown'), 'later steps refused');
});
