// Optional recovery email and password reset (a web-port addition).
import test from 'node:test';
import assert from 'node:assert/strict';
import {SharedAccounts} from '../../game/accounts/accounts.mjs';

test('the recovery email is optional, checked, set with the password, and the only key to a reset', () => {
  let now = 1000;
  const a = new SharedAccounts({now: () => now});
  assert.equal(a.create('Alice', 'pw-secret', 'not-an-email').ok, false, 'a bad address is refused');
  assert.ok(a.create('Alice', 'pw-secret', '').ok, 'no email is fine');
  assert.equal(a.requestReset('Alice'), null, 'no email: no reset');
  const login = a.login('Alice', 'pw-secret');
  assert.ok(login.ok);
  assert.equal(a.setEmail(login.sessionId, 'wrong', 'a@b.co').ok, false, 'needs the password');
  assert.equal(a.setEmail(login.sessionId, 'pw-secret', 'A@Example.COM').email, 'a@example.com');
  assert.equal(a.emailOf(login.sessionId), 'a@example.com');
  const r = a.requestReset('alice');
  assert.equal(r.email, 'a@example.com');
  assert.ok(r.token.length >= 30);
  assert.ok(!JSON.stringify(a.accounts.get('alice')).includes(r.token), 'only a hash of the token is kept');
  assert.equal(a.resetPassword('Alice', 'wrong-token', 'new').ok, false);
  const done = a.resetPassword('Alice', r.token, 'new-secret');
  assert.ok(done.ok);
  assert.deepEqual(done.revoked, [login.sessionId], 'every session signed out');
  assert.ok(a.login('Alice', 'new-secret').ok);
  assert.equal(a.resetPassword('Alice', r.token, 'again').ok, false, 'one use');
  const r2 = a.requestReset('Alice');
  now += 60 * 60 * 1000 + 1;
  assert.equal(a.resetPassword('Alice', r2.token, 'late').ok, false, 'an hour at most');
});

test('forgot password: same reply for every name, the emailed link sets a new password once', async t => {
  const {mkdtempSync, writeFileSync, readFileSync, chmodSync, existsSync} = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const path = await import('node:path');
  const dir = mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), 'mail-')),
    out = path.join(dir, 'mail.txt'),
    fake = path.join(dir, 'sendmail');
  writeFileSync(fake, `#!/bin/sh\ncat > '${out}'\n`);
  chmodSync(fake, 0o755);
  process.env.SENDMAIL = fake;
  process.env.PUBLIC_URL = 'https://example.test';
  const {start} = await import('../helpers/live-world.mjs');
  const api = await start(t);
  const user = `m${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
  assert.equal(
    (
      await api.post('/api/account', {
        action: 'register',
        username: user,
        password: 'pw-secret',
        email: 'bad',
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await api.post('/api/account', {
        action: 'register',
        username: user,
        password: 'pw-secret',
        email: 'player@example.com',
      })
    ).status,
    201,
  );
  const none = await api.post('/api/account', {action: 'recover', username: 'nobodyhere'}),
    mine = await api.post('/api/account', {action: 'recover', username: user});
  assert.equal(none.status, 200);
  assert.equal(none.data.message, mine.data.message, 'the reply never tells whether the account exists');
  let mail = '';
  for (let i = 0; i < 100 && !/reset=/.test(mail); i++) {
    await new Promise(r => setTimeout(r, 20));
    mail = existsSync(out) ? readFileSync(out, 'utf8') : '';
  }
  assert.match(mail, /To: player@example\.com/);
  const link = /https:\/\/example\.test\/\?reset=([^&\s]+)&user=(\S+)/.exec(mail);
  assert.ok(link, 'the link uses the configured site address');
  const token = decodeURIComponent(link[1]);
  assert.equal(
    (await api.post('/api/account', {action: 'reset', username: user, token: 'nope', newPassword: 'x'}))
      .status,
    400,
  );
  assert.equal(
    (await api.post('/api/account', {action: 'reset', username: user, token, newPassword: 'newpw-secret'}))
      .status,
    200,
  );
  assert.equal(
    (await api.post('/api/account', {action: 'login', username: user, password: 'newpw-secret'})).status,
    200,
  );
  assert.equal(
    (await api.post('/api/account', {action: 'reset', username: user, token, newPassword: 'again'})).status,
    400,
    'one use',
  );
});
