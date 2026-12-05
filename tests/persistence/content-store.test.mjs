// Content edits are written in the background on the running server: in order, newest wins,
// the inspector waits for its write, and a failing write is reported, not waited on forever.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync, chmodSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {ContentStore} from '../../game/editor/content.mjs';

test('background writes land in order and settle; flush writes what is pending', async () => {
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'content-')), 'c.json'),
    s = new ContentStore(file);
  s.background = true;
  for (let i = 1; i <= 5; i++) {
    s.edits.world.n = i;
    s.save();
  }
  assert.equal(await s.settled(), null);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).world.n, 5, 'the newest edits are on disk');
  s.edits.world.n = 6;
  s.save();
  s.flush();
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).world.n, 6, 'flush writes at once');
});

test('a write that cannot be made settles with its error instead of hanging', async t => {
  if (process.getuid?.() === 0) return t.skip('root can write anywhere');
  const dir = mkdtempSync(path.join(os.tmpdir(), 'content-ro-')),
    file = path.join(dir, 'c.json');
  writeFileSync(file, '{}');
  chmodSync(dir, 0o500);
  t.after(() => chmodSync(dir, 0o700));
  const s = new ContentStore(file);
  s.background = true;
  s.edits.world.n = 1;
  s.save();
  const error = await Promise.race([s.settled(), new Promise(r => setTimeout(() => r('timeout'), 3000))]);
  assert.ok(error instanceof Error, `settled with ${error}`);
  chmodSync(dir, 0o700);
});
