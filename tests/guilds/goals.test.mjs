// Guild goals (game/guilds/goals.mjs): a weekly target by guild size, paid once into the bank.
import test from 'node:test';
import assert from 'node:assert/strict';
import {countKill, weekly, guildRanking, targetFor} from '../../game/guilds/goals.mjs';

const MON = Date.UTC(2026, 10, 30, 12),
  NEXT = MON + 7 * 86400000;
const guild = (id, n) => ({
  id,
  name: `G${id}`,
  bank: 100,
  members: Object.fromEntries(Array.from({length: n}, (_, i) => [i, {name: 'm' + i}])),
});

test('the weekly target follows the guild size; reaching it pays the bank once', () => {
  assert.equal(targetFor(1), 750);
  assert.equal(targetFor(4), 1000);
  assert.equal(targetFor(40), 5000);
  const g = guild(1, 3);
  let paid = 0;
  for (let i = 0; i < 749; i++) paid += countKill(g, MON);
  assert.equal(paid, 0);
  assert.equal(countKill(g, MON), 750 * 25);
  assert.equal(g.bank, 100 + 750 * 25);
  assert.equal(countKill(g, MON), 0, 'once a week');
  weekly(g, NEXT);
  assert.equal(g.weekly.kills, 0);
  assert.deepEqual(g.weekly.last, {week: '2026-11-30', kills: 751, target: 750, done: true});
});

test("the ranking orders guilds by this week's kills and marks the fort holder, without changing them", () => {
  const a = guild(1, 3),
    b = guild(2, 5);
  for (let i = 0; i < 5; i++) countKill(a, MON);
  for (let i = 0; i < 9; i++) countKill(b, MON);
  const before = JSON.stringify([a, b]);
  const r = guildRanking([a, b], {now: MON, fortHolder: 1});
  assert.deepEqual(
    r.map(x => [x.name, x.kills, x.fort]),
    [
      ['G2', 9, false],
      ['G1', 5, true],
    ],
  );
  guildRanking([a, b], {now: NEXT});
  assert.equal(JSON.stringify([a, b]), before, 'reading leaves the records alone');
});
