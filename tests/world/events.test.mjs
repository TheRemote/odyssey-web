// World events (game/world/events.mjs): the board players see and the schedule that opens
// Carnage at nightfall and ToF Run at dawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  eventBoard,
  eventSummary,
  runSchedule,
  minutesUntil,
  crossed,
  champIn,
  carnageGame,
  CARNAGE_ORDER,
  CARNAGE_WAIT,
} from '../../game/world/events.mjs';

test('the clock: minutes until an hour (2 real minutes a world hour) and passing an hour', () => {
  assert.equal(minutesUntil(17, 18), 2);
  assert.equal(minutesUntil(20, 18), 44);
  assert.equal(minutesUntil(18, 18), 48, 'just passed: the next one');
  assert.ok(crossed(17.5, 18.2, 18));
  assert.ok(!crossed(18.2, 18.7, 18));
  assert.ok(crossed(23.8, 0.3, 0.1), 'past midnight');
  assert.ok(!crossed(null, 18.5, 18), 'no reading before: no event');
});

test('Solo the Champ opens at an hour mark when the hour count is a multiple of 7', () => {
  assert.equal(champIn(59, 6), 1, 'one minute: the mark makes hour 7');
  assert.equal(champIn(0, 0), 7 * 60);
  assert.equal(champIn(30, 13), 30);
});

test('the board: open events first, then the soonest; boss timers from the world flags', () => {
  const board = eventBoard({82: 1, 184: 12, 195: 4, 190: 9}, {hour: 12});
  assert.equal(board[0].id, 'carnage');
  assert.equal(board[0].open, true);
  const names = board.map(e => e.id);
  assert.ok(
    names.includes('lavos184') && !names.includes('ab') && names.includes('fort'),
    'the Ancient Battlegrounds guardians are not listed yet',
  );
  assert.match(board.find(e => e.id === 'tof').text, /dawn/);
  const held = eventBoard({193: 30, 186: 7}, {hour: 3, guildName: id => (id === 7 ? 'Wolves' : '')});
  assert.match(held.find(e => e.id === 'fort').text, /Held by Wolves/);
});

test('the schedule: Carnage opens at nightfall and starts 3 minutes later with two fighters', () => {
  const flags = {82: 0, 85: 1},
    ran = [],
    said = [];
  let waiting = 2;
  const ctx = (hour, before, now) => ({
    flags,
    hour,
    before,
    now,
    run: n => {
      ran.push(n);
      if (n === 'CARNHOST') flags[82] = flags[82] ? 0 : 1;
      else flags[82] = 0;
    },
    waiting: () => waiting,
    announce: t => said.push(t),
  });
  const state = {};
  runSchedule(state, ctx(15.5, 15, 0));
  assert.match(said[0] ?? '', /Carnage opens at nightfall, in about 5 minutes/);
  runSchedule(state, ctx(15.9, 15.5, 30000));
  assert.equal(said.length, 1, 'warned once');
  runSchedule(state, ctx(18.1, 17.6, 1e6));
  assert.deepEqual(ran, ['CARNHOST']);
  assert.equal(flags[82], 1);
  assert.match(said.at(-1), /Tonight's Carnage is /);
  runSchedule(state, ctx(18.6, 18.1, 1e6 + 60000));
  assert.deepEqual(ran, ['CARNHOST'], 'still waiting');
  runSchedule(state, ctx(19.6, 19.1, 1e6 + CARNAGE_WAIT));
  assert.deepEqual(ran, ['CARNHOST', state.game.script.toUpperCase()], "tonight's game starts");
  // The next night is an odd world day: no Carnage (every other day, for a small player base).
  ran.length = 0;
  runSchedule(state, ctx(18.2, 17.7, 48 * 60000 + 1e6));
  assert.deepEqual(ran, [], 'not on odd world days');
  // The night after, one fighter: called off (the waiting room closes again).
  waiting = 1;
  ran.length = 0;
  said.length = 0;
  runSchedule(state, ctx(18.2, 17.7, 2 * 48 * 60000 + 1e6));
  runSchedule(state, ctx(19.7, 19.2, 2 * 48 * 60000 + 1e6 + CARNAGE_WAIT));
  assert.deepEqual(ran, ['CARNHOST', 'CARNHOST']);
  assert.equal(flags[82], 0);
  assert.match(said.at(-1), /called off/);
});

test('the schedule: ToF Run opens at dawn only when closed', () => {
  const flags = {82: 1, 85: 0},
    ran = [];
  const c = (hour, before, now = 48 * 60000) => ({
    flags,
    hour,
    before,
    now, // an odd world day (ToF Run's; Carnage has the even ones)
    run: n => ran.push(n),
    waiting: () => 0,
    announce: () => {},
  });
  runSchedule({}, c(6.3, 5.8, 0));
  assert.deepEqual(ran, [], 'not on even world days');
  runSchedule({}, c(6.3, 5.8));
  assert.deepEqual(ran, ['TOFHOST']);
  flags[85] = 40;
  runSchedule({}, c(6.3, 5.8));
  assert.deepEqual(ran, ['TOFHOST'], 'already open');
});

test('Carnage rotates its games night by night, capture the flag among them; the badge lists every open event', () => {
  const kinds = new Set(),
    scripts = new Set();
  for (let d = 0; d < 60; d++) {
    const g = carnageGame(d);
    kinds.add(g.kind);
    scripts.add(g.script);
  }
  assert.deepEqual([...kinds].sort(), ['ctf', 'dodgeball', 'ffa', 'team']);
  assert.ok(scripts.has('teamfortress') && scripts.size > 8);
  assert.equal(carnageGame(5).kind, CARNAGE_ORDER[5]);
  const s = eventSummary(eventBoard({82: 1, 85: 30, 89: 20}, {hour: 12}));
  assert.equal(s.open, true);
  assert.equal(s.alsoOpen.length, 2);
});

test('a waiting room found open with no start time (after a restart) starts or closes three minutes later', () => {
  const flags = {82: 1, 85: 1},
    ran = [],
    state = {};
  const c = now => ({
    flags,
    hour: 12,
    before: 11.9,
    now,
    run: n => {
      ran.push(n);
      flags[82] = n === 'CARNHOST' ? (flags[82] ? 0 : 1) : 0;
    },
    waiting: () => 0,
    announce: () => {},
  });
  runSchedule(state, c(0));
  assert.equal(state.carnageAt, CARNAGE_WAIT);
  assert.deepEqual(ran, []);
  runSchedule(state, c(CARNAGE_WAIT));
  assert.deepEqual(ran, ['CARNHOST'], 'nobody came: closed');
  assert.equal(flags[82], 0);
});

test('the board counts to the next event day, and script minutes as real ones', () => {
  // Day 1 (odd), 10:00: Carnage's next nightfall is day 2's - 8 hours plus a world day on.
  const board = eventBoard({85: 4}, {hour: 10, now: 48 * 60000 + 1000});
  const carnage = board.find(e => e.id === 'carnage');
  assert.equal(carnage.minutes, Math.round(8 * 2) + 48);
  // ToF Run open with 4 script minutes left: 6 real minutes at 90 s each.
  assert.equal(board.find(e => e.id === 'tof').minutes, 6);
});
