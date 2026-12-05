// The files kept beside the save (settings, reports, quest guides) and other limits that one
// player must not be able to use up for everyone.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {FileWriter} from '../../server/files.mjs';
import {PlayerPrefs} from '../../server/prefs.mjs';
import {Reports} from '../../game/reports/reports.mjs';
import {start, player} from '../helpers/live-world.mjs';

const dir = () => mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), 'side-files-'));

test('a burst of changes is one write of the newest text; flushSync writes at once and is never overwritten by an older write', async () => {
  const file = path.join(dir(), 'f.json');
  let value = 0,
    makes = 0;
  const w = new FileWriter(
    file,
    () => {
      makes++;
      return String(value);
    },
    {delay: 30},
  );
  for (value = 1; value <= 5; value++) w.soon();
  value = 5;
  await new Promise(r => setTimeout(r, 120));
  assert.equal(readFileSync(file, 'utf8'), '5');
  assert.equal(makes, 1, 'one write for the burst');
  value = 6;
  w.soon();
  const running = new Promise(r => setTimeout(r, 35));
  await running; // the write is under way
  value = 7;
  w.soon();
  w.flushSync();
  assert.equal(readFileSync(file, 'utf8'), '7');
  await new Promise(r => setTimeout(r, 120));
  assert.equal(readFileSync(file, 'utf8'), '7', 'the slower write of an older text did not replace it');
});

test('settings: one file per character; an older single file is split once; pending changes are written on flush', () => {
  const d = dir(),
    save = path.join(d, 'sessions.json');
  writeFileSync(
    path.join(d, 'sessions-prefs.json'),
    JSON.stringify({
      version: 1,
      prefs: {'alice:Al': {data: '{"a":1}', at: 5}, 'bob:Bo': {data: '{"b":2}', at: 6}},
    }),
  );
  const p = new PlayerPrefs(save, {max: 1000});
  assert.equal(readdirSync(path.join(d, 'sessions-prefs')).length, 2);
  assert.ok(existsSync(path.join(d, 'sessions-prefs.json.migrated')));
  assert.equal(p.get({accountUsername: 'alice', name: 'Al'}).data, '{"a":1}');
  p.set({accountUsername: 'alice', name: 'Al'}, '{"a":3}');
  p.flushSync();
  const again = new PlayerPrefs(save, {max: 1000});
  assert.equal(again.get({accountUsername: 'alice', name: 'Al'}).data, '{"a":3}');
  assert.equal(again.get({accountUsername: 'bob', name: 'Bo'}).data, '{"b":2}');
});

test('reports: past the limit, handled reports go first, so new ones never push out open ones', () => {
  let now = 0;
  const r = new Reports(null, {now: () => now});
  const by = i => ({account: `acct${i}`, name: `Name${i}`});
  const first = r.add({kind: 'bug', text: 'the first open report'}, by(0), {}).report;
  for (let i = 1; i < 2000; i++) {
    now += 1;
    const x = r.add({kind: 'bug', text: `report number ${i}`}, by(i), {});
    r.update(x.report.id, {status: 'resolved'}, 'staff');
  }
  for (let i = 0; i < 50; i++) {
    now += 1;
    r.add({kind: 'bug', text: `flood ${i}`}, by(5000 + i), {});
  }
  assert.equal(r.list().length, 2000);
  assert.ok(r.list().includes(first), 'the oldest open report is kept');
});

test('a player can hold only a few unused stream tickets (asking in a loop does not fill the table)', async t => {
  const api = await start(t);
  const p = await player(t, api, 'Ticketer');
  const tickets = [];
  for (let i = 0; i < 8; i++)
    tickets.push((await api.post('/api/stream-ticket', {sessionId: p.id})).data.ticket);
  const open = async ticket => {
    const c = new AbortController();
    const r = await fetch(`${api.origin}/api/events?ticket=${ticket}`, {signal: c.signal});
    c.abort();
    return r.status;
  };
  assert.equal(await open(tickets[0]), 401, 'an old ticket was dropped');
  assert.equal(await open(tickets.at(-1)), 200);
});

test('reads are budgeted per player too: a client hammering GETs is refused for a moment, others are not', async t => {
  const api = await start(t);
  const a = await player(t, api, 'Reader'),
    b = await player(t, api, 'Other');
  const get = id => fetch(`${api.origin}/api/state`, {headers: {'X-Session-Id': id}}).then(r => r.status);
  const statuses = [];
  for (let i = 0; i < 140; i++) statuses.push(await get(a.id));
  assert.ok(
    statuses.slice(0, 100).every(s => s === 200),
    'normal use is never refused',
  );
  assert.ok(statuses.includes(429), 'a flood is');
  assert.equal(await get(b.id), 200, 'another player is unaffected');
});
