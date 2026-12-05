// Bounties (game/players/bounties.mjs): the same daily and weekly bounties for everyone,
// counted per character, claimed once, and starting over each day and week.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Bounties, validBounties} from '../../game/players/bounties.mjs';

const monsters = JSON.parse(
  readFileSync(new URL('../../data/game/monsters.json', import.meta.url), 'utf8'),
).monsters;
const wild = new Set(monsters.map(m => m.id));
const MON = Date.UTC(2026, 10, 30, 12),
  TUE = MON + 86400000,
  NEXT_MON = MON + 7 * 86400000;

test('three daily bounties (easy, middling, hard) and one weekly, the same for everyone', () => {
  const b = new Bounties({monsters, wild}),
    offers = b.offers(MON);
  assert.deepEqual(
    offers.map(o => o.period + ':' + o.tier),
    ['daily:easy', 'daily:middling', 'daily:hard', 'weekly:hard'],
  );
  assert.deepEqual(
    new Bounties({monsters, wild}).offers(MON).map(o => o.monster.id),
    offers.map(o => o.monster.id),
    'deterministic',
  );
  assert.notDeepEqual(
    b
      .offers(TUE)
      .slice(0, 3)
      .map(o => o.monster.id),
    offers.slice(0, 3).map(o => o.monster.id),
    'a new day, new dailies',
  );
  assert.equal(b.offers(TUE)[3].key, offers[3].key, 'the weekly one stays all week');
  assert.equal(new Set(offers.map(o => o.monster.id)).size, 4, 'four different monsters');
  for (const o of offers) assert.ok(o.reward.gold > 0 && o.reward.experience > 0);
});

test('kills count up to the bounty; it is claimed once; progress starts over the next day', () => {
  const b = new Bounties({monsters, wild}),
    s = {},
    easy = b.offers(MON)[0];
  for (let i = 0; i < easy.count - 1; i++) assert.deepEqual(b.count(s, easy.monster.id, MON), []);
  assert.equal(b.claim(s, easy.key, MON).ok, false, 'not finished');
  assert.match(b.count(s, easy.monster.id, MON)[0].text, /Bounty complete/);
  b.count(s, easy.monster.id, MON);
  assert.equal(s.bounties.kills[easy.key], easy.count, 'stops at the count');
  const r = b.claim(s, easy.key, MON);
  assert.equal(r.ok, true);
  assert.deepEqual(r.reward, easy.reward);
  assert.equal(b.claim(s, easy.key, MON).ok, false, 'only once');
  assert.ok(validBounties(s.bounties));
  b.describe(s, TUE);
  assert.equal(s.bounties.kills[easy.key], undefined, 'yesterday dropped');
  const weekly = b.offers(MON)[3];
  b.count(s, weekly.monster.id, MON);
  b.record(s, TUE);
  assert.equal(s.bounties.kills[weekly.key], 1, 'the weekly count stays through the week');
  b.record(s, NEXT_MON);
  assert.equal(s.bounties.kills[weekly.key], undefined);
  assert.equal(validBounties({day: 'x'}), false);
  assert.equal(validBounties(undefined), true);
});
