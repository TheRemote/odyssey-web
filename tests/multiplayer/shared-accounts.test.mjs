import test from 'node:test';
import assert from 'node:assert/strict';
import {SharedAccounts} from '../../game/accounts/accounts.mjs';

test('shared accounts: never create a state larger than the saved-account capacity', () => {
  const accounts = makeAccounts();
  for (let i = 0; i < 10000; i++) accounts.accounts.set(`fixture${i}`, {});
  const result = accounts.create('OverflowUser', 'password123');
  assert.equal(result.ok, false);
  assert.equal(accounts.accounts.size, 10000);
  assert.equal(accounts.accounts.has('overflowuser'), false);
});

function makeAccounts() {
  return new SharedAccounts();
}

test('shared accounts: malformed saved hashes and orphan sessions fail closed', () => {
  const accounts = makeAccounts();
  accounts.create('TestUser', 'password123');
  accounts.login('TestUser', 'password123');
  const original = accounts.serialize();
  const bad = structuredClone(original);
  bad.accounts.testuser.passwordHash = 'invalid';
  assert.throws(() => accounts.deserialize(bad), /Invalid saved account/);
  assert.deepEqual(accounts.serialize(), original, 'validation must not partially erase account state');
  const missingPlayer = structuredClone(original);
  missingPlayer.accounts.testuser.player = null;
  assert.throws(() => accounts.deserialize(missingPlayer), /Invalid saved account/);
  const orphan = structuredClone(original);
  Object.values(orphan.sessions)[0].accountUsername = 'missing';
  assert.throws(() => accounts.deserialize(orphan), /Invalid saved account/);
});

test('shared accounts: credentials use independent salted slow hashes', () => {
  const accounts = makeAccounts();
  accounts.create('FirstUser', 'password123');
  accounts.create('OtherUser', 'password123');
  const first = accounts.getByUsername('FirstUser').passwordHash,
    other = accounts.getByUsername('OtherUser').passwordHash;
  assert.match(first, /^scrypt2\$/);
  assert.notEqual(first, other);
  assert.equal(accounts.login('FirstUser', 'password123').ok, true);
  assert.equal(accounts.login('FirstUser', 'PASSWORD123').ok, false, 'case-sensitive');
  const reloaded = makeAccounts();
  reloaded.deserialize(accounts.serialize());
  assert.ok(reloaded.login('FirstUser', 'password123').ok, 'new hashes survive a save and load');
});

test('shared accounts: create account with username and password', async () => {
  const accounts = makeAccounts();
  const created = accounts.create('TestUser', 'password123');
  assert.equal(created.ok, true);
  const retrieved = accounts.getByUsername('TestUser');
  assert.equal(retrieved.username, 'TestUser');
  assert.ok(retrieved.passwordHash); // not plaintext
  assert.equal(retrieved.access, 0);
});

test('shared accounts: reject duplicate username (case-insensitive)', async () => {
  const accounts = makeAccounts();
  accounts.create('TestUser', 'password123');
  const dup = accounts.create('testuser', 'differentpass');
  assert.equal(dup.ok, false);
  assert.equal(dup.message, 'Username already exists.');
});

test('shared accounts: validate username length and format', async () => {
  const accounts = makeAccounts();
  assert.equal(accounts.create('Ab', 'pass-secret').ok, false, 'too short');
  assert.equal(accounts.create('A'.repeat(16), 'pass').ok, false, 'too long');
  assert.equal(accounts.create('Invalid@Name', 'pass-secret').ok, false, 'invalid chars');
  assert.equal(accounts.create('ValidName123', 'pass-secret').ok, true, 'valid');
});

test('shared accounts: validate password length', async () => {
  const accounts = makeAccounts();
  assert.equal(accounts.create('User1', '').ok, false, 'empty password');
  assert.equal(accounts.create('User2', 'a-secret'.repeat(16)).ok, false, 'too long');
  assert.equal(accounts.create('User3', 'validpass').ok, true);
});

test('shared accounts: login with correct password (name case-insensitive, password exact)', async () => {
  const accounts = makeAccounts();
  accounts.create('TestUser', 'Password123');
  assert.equal(accounts.login('testuser', 'password123').ok, false);
  const login = accounts.login('testuser', 'Password123');
  assert.equal(login.ok, true);
  assert.ok(login.sessionId);
  assert.equal(login.account.username, 'TestUser');
});

test('shared accounts: reject incorrect password', async () => {
  const accounts = makeAccounts();
  accounts.create('TestUser', 'Password123');
  const login = accounts.login('TestUser', 'wrongpass');
  assert.equal(login.ok, false);
  assert.equal(login.message, 'Invalid username or password.');
});

test('shared accounts: login kicks existing sessions for same account', async () => {
  const accounts = makeAccounts();
  accounts.create('TestUser', 'password123');
  const login1 = accounts.login('TestUser', 'password123');
  const login2 = accounts.login('TestUser', 'password123');
  assert.equal(login1.ok, true);
  assert.equal(login2.ok, true);
  // login2 should have kicked login1's session
  assert.equal(accounts.sessions.has(login1.sessionId), false);
  assert.equal(accounts.sessions.has(login2.sessionId), true);
  const account = accounts.getByUsername('TestUser');
  assert.equal(account.activeSessions?.size, 1);
});

test('shared accounts: session validation and expiry (configurable TTL)', async () => {
  let now = 1000;
  const accounts = new SharedAccounts({now: () => now});
  accounts.create('TestUser', 'password123');
  const login = accounts.login('TestUser', 'password123');
  assert.ok(accounts.validateSession(login.sessionId));
  now += 30 * 24 * 60 * 60 * 1000 + 1;
  assert.equal(accounts.validateSession(login.sessionId), false);
  assert.equal(accounts.getByUsername('TestUser').activeSessions.size, 0);
  assert.equal(accounts.usernameToSessions.has('testuser'), false);
});

test('shared accounts: character data persistence per account', async () => {
  const accounts = makeAccounts();
  accounts.create('TestUser', 'password123');
  const login = accounts.login('TestUser', 'password123');
  accounts.setCharacterData(login.sessionId, {classId: 1, experience: 0, gender: 0, sprite: 1});
  const login2 = accounts.login('TestUser', 'password123');
  const charData = accounts.getCharacterData(login2.sessionId);
  assert.deepEqual(charData.character, {classId: 1, experience: 0, gender: 0, sprite: 1});
  assert.equal(charData.gender, 0);
  assert.equal(charData.sprite, 1);
});

test('shared accounts: access level (admin/god) stored on account', async () => {
  const accounts = makeAccounts();
  const created = accounts.create('AdminUser', 'pass-secret');
  // Access level must be set on the actual account in the map
  const account = accounts.accounts.get('adminuser');
  account.access = 1;
  assert.equal(accounts.getByUsername('AdminUser').access, 1);
});

test('shared accounts: email optional on create', async () => {
  const accounts = makeAccounts();
  const created = accounts.create('UserWithEmail', 'pass-secret', 'user@test.com');
  assert.equal(created.ok, true);
  assert.equal(created.account.email, 'user@test.com');
  const noEmail = accounts.create('UserNoEmail', 'pass-secret');
  assert.equal(noEmail.ok, true);
  assert.equal(noEmail.account.email, '');
});
