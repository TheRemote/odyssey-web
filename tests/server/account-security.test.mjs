// Sign-in hardening: case-sensitive passwords (original-game hashes still work and are upgraded),
// longer passwords, and failed sign-ins that slow an account down without letting anyone lock it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes, scryptSync} from 'node:crypto';
import {SharedAccounts} from '../../game/accounts/accounts.mjs';
import {start} from '../helpers/live-world.mjs';

test('passwords are case-sensitive, 8–64 characters when set; an original-game hash signs in any case once, then exactly', () => {
  const a = new SharedAccounts();
  assert.equal(a.create('Shorty', 'short').ok, false, 'under 8 refused');
  assert.equal(a.create('Longy', 'x-secret'.repeat(65)).ok, false, 'over 64 refused');
  assert.ok(a.create('Casey', 'Hunter2-long-passphrase').ok, 'longer than the old 15');
  assert.ok(a.login('Casey', 'Hunter2-long-passphrase').ok);
  assert.equal(a.login('Casey', 'HUNTER2-LONG-PASSPHRASE').ok, false, 'case matters');
  // An account from before: the hash of the upper-cased password.
  const salt = randomBytes(16).toString('hex');
  a.create('Oldie', 'placeholder-pw');
  a.accounts.get('oldie').passwordHash = `scrypt$${salt}$${scryptSync('OLDPASS', salt, 32).toString('hex')}`;
  assert.ok(a.login('Oldie', 'oldPass').ok, 'old hashes ignore case, as the original did');
  assert.ok(a.accounts.get('oldie').passwordHash.startsWith('scrypt2$'), 'and are replaced at that sign-in');
  assert.ok(a.login('Oldie', 'oldPass').ok);
  assert.equal(a.login('Oldie', 'OLDPASS').ok, false, 'from then on case matters');
});

test('failed sign-ins lock only that name from that address; elsewhere they just slow down', async t => {
  const api = await start(t, {trustProxy: true});
  const name = `g${Date.now() % 100000}`;
  const send = (body, ip) =>
    fetch(api.origin + '/api/account', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Forwarded-For': ip},
      body: JSON.stringify(body),
    }).then(r => r.status);
  assert.equal(
    await send({action: 'register', username: name, password: 'right-password'}, '198.51.100.1'),
    201,
  );
  for (let i = 0; i < 5; i++)
    assert.equal(await send({action: 'login', username: name, password: 'wrong' + i}, '203.0.113.66'), 401);
  assert.equal(
    await send({action: 'login', username: name, password: 'right-password'}, '203.0.113.66'),
    429,
    'that address is held off this name',
  );
  const t0 = Date.now();
  assert.equal(
    await send({action: 'login', username: name, password: 'right-password'}, '198.51.100.1'),
    200,
    'the owner elsewhere is not locked out',
  );
  assert.ok(Date.now() - t0 < 2000);
  for (let i = 0; i < 3; i++)
    assert.equal(await send({action: 'login', username: name, password: 'bad' + i}, `192.0.2.${i + 1}`), 401);
  const t1 = Date.now();
  assert.equal(
    await send({action: 'login', username: name, password: 'right-password'}, '198.51.100.1'),
    200,
    'still not locked',
  );
  assert.ok(Date.now() - t1 >= 500, 'but slowed down after many failures');
});
