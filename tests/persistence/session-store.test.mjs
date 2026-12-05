import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync, statSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

function fixture(t) {
  const dir = mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), 'odyssey-save-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return path.join(dir, 'private', 'sessions.json');
}

test('save metadata round-trips and later saves preserve it; malformed present metadata fails closed', async t => {
  const {SessionStore} = await import('../../game/accounts/sessions.mjs');
  const file = fixture(t),
    store = new SessionStore(file);
  store.save(new Map(), {feature: {value: 7}});
  store.save(new Map());
  const loaded = new SessionStore(file);
  loaded.load();
  assert.deepEqual(loaded.metadata, {feature: {value: 7}});
  for (const metadata of [null, [], false]) {
    const text = JSON.stringify({version: 1, sessions: [], metadata});
    writeFileSync(file, text);
    assert.throws(() => loaded.load(), /metadata/);
    assert.equal(readFileSync(file, 'utf8'), text);
  }
});

test('private atomic saves survive a new store instance without losing equipped items or collected objects', async t => {
  const {SessionStore} = await import('../../game/accounts/sessions.mjs');
  const file = fixture(t),
    store = new SessionStore(file),
    id = randomUUID();
  assert.equal(store.load().size, 0);
  const sessions = new Map([
    [
      id,
      {
        state: {mapId: 206, x: 5, y: 4},
        inventory: {items: [{slot: 1, objectId: 1, equipped: true, quantity: 1, durability: 100}]},
        collected: ['206:5:4'],
        touched: Date.now(),
      },
    ],
  ]);
  store.save(sessions);
  assert.deepEqual(new SessionStore(file).load(), sessions);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(statSync(path.dirname(file)).mode & 0o777, 0o700);
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(parsed.version, 1);
  sessions.get(id).state.x = 6;
  store.save(sessions);
  assert.equal(new SessionStore(file).load().get(id).state.x, 6);
});

test('corrupt or incompatible saves fail closed and preserve the original bytes', async t => {
  const {SessionStore} = await import('../../game/accounts/sessions.mjs');
  const file = fixture(t),
    store = new SessionStore(file);
  store.save(new Map());
  for (const text of [
    '{',
    JSON.stringify({version: 999, sessions: []}),
    JSON.stringify({version: 1, sessions: [['invalid-id', {}]]}),
  ]) {
    writeFileSync(file, text);
    assert.throws(() => store.load());
    assert.equal(readFileSync(file, 'utf8'), text);
  }
});

test('in-memory mode performs no disk operations and load validation is enforced', async t => {
  const {SessionStore} = await import('../../game/accounts/sessions.mjs');
  const memory = new SessionStore();
  memory.save(new Map());
  assert.equal(memory.load().size, 0);
  const file = fixture(t),
    store = new SessionStore(file);
  store.save(new Map([[randomUUID(), {state: {mapId: 99999}}]]));
  assert.throws(() => store.load(s => s.state.mapId === 1), /invalid/i);
});

test('journal: changes append as lines and replay over the base; removals, tokens and metadata too', async t => {
  const {SessionStore} = await import('../../game/accounts/sessions.mjs');
  const file = fixture(t),
    store = new SessionStore(file),
    a = randomUUID(),
    b = randomUUID();
  store.save(new Map([[a, {n: 1}]]), {accounts: {accounts: {x: {v: 1}}, sessions: {}}, flag: 1});
  store.append(JSON.stringify({s: {[a]: {n: 2}, [b]: {n: 3}}}));
  store.append(JSON.stringify({s: {[a]: null}, a: {x: {v: 2}, y: {v: 3}}, t: {tok: {u: 'y'}}}));
  store.append(JSON.stringify({m: {flag: 2}}));
  const loaded = new SessionStore(file),
    sessions = loaded.load();
  assert.deepEqual([...sessions], [[b, {n: 3}]]);
  assert.deepEqual(loaded.metadata, {
    flag: 2,
    accounts: {accounts: {x: {v: 2}, y: {v: 3}}, sessions: {tok: {u: 'y'}}},
  });
  assert.equal(
    JSON.parse(readFileSync(file, 'utf8')).sessions.length,
    1,
    'the base itself is untouched by appends',
  );
});

test('journal: a line cut short by a crash is dropped and overwritten; a bad line before the end refuses the load', async t => {
  const {SessionStore} = await import('../../game/accounts/sessions.mjs');
  const fs = await import('node:fs');
  const file = fixture(t),
    store = new SessionStore(file),
    a = randomUUID();
  store.save(new Map([[a, {n: 1}]]));
  store.append(JSON.stringify({s: {[a]: {n: 2}}}));
  fs.appendFileSync(
    file + '.journal',
    '{"s":{"' + a + '":{"n":99,"pad":"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
  );
  const again = new SessionStore(file);
  assert.deepEqual(again.load().get(a), {n: 2}, 'the cut line is not applied');
  again.append(JSON.stringify({s: {[a]: {n: 3}}}));
  assert.deepEqual(
    new SessionStore(file).load().get(a),
    {n: 3},
    'the next line replaced the cut one (no garbage left after it)',
  );
  const text = readFileSync(file + '.journal', 'utf8').split('\n');
  text.splice(1, 0, 'not json');
  writeFileSync(file + '.journal', text.join('\n'));
  assert.throws(() => new SessionStore(file).load(), /journal/);
});

test('journal: folded into the base when it outgrows it; a journal of an older base is never replayed', async t => {
  const {SessionStore} = await import('../../game/accounts/sessions.mjs');
  const file = fixture(t),
    store = new SessionStore(file),
    a = randomUUID();
  store.save(new Map([[a, {n: 0}]]));
  const oldJournal = () => readFileSync(file + '.journal', 'utf8');
  store.append(JSON.stringify({s: {[a]: {n: 1}}}));
  const stale = oldJournal();
  let n = 1;
  while (!store.wantsCompaction()) store.append(JSON.stringify({s: {[a]: {n: ++n, pad: 'x'.repeat(2000)}}}));
  assert.ok(n > 2);
  // The whole save (as the server does when wantsCompaction), then a crash before the new journal:
  // the old journal is put back. It belongs to the previous base and must be ignored.
  store.save(new Map([[a, {n: 'whole'}]]));
  writeFileSync(file + '.journal', stale);
  assert.deepEqual(new SessionStore(file).load().get(a), {n: 'whole'});
});
