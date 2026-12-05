// Shared accounts engine: global account registry with authentication.
// Original behavior: Server/modDatabase.bas Accounts table, modProcess.bas packet 0/1/3/4.
import {randomBytes, scryptSync, scrypt, timingSafeEqual, randomUUID, createHash} from 'node:crypto';
const scryptAsync = (password, salt, len) =>
  new Promise((ok, fail) => scrypt(password, salt, len, (error, key) => (error ? fail(error) : ok(key))));
const USERNAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{2,14}$/;
// Passwords are case-sensitive, up to 64 characters (a new one at least 8). The original
// game upper-cased passwords and allowed 15: hashes made that way ("scrypt$") still sign in,
// and are replaced with an exact-case hash ("scrypt2$") at the next successful sign-in.
const PASSWORD_MAX = 64,
  PASSWORD_MIN_NEW = 8;
const LEGACY = 'scrypt',
  CURRENT = 'scrypt2';
const hashInput = (password, tag) => (tag === LEGACY ? password.toUpperCase() : password);
// Checked when a name has no account, so a wrong name costs the same time as a wrong password.
const DUMMY_HASH = `${CURRENT}$${'0'.repeat(32)}$${'0'.repeat(64)}`;
const TTL = 30 * 24 * 60 * 60 * 1000;
// An optional email for account recovery (a web-port addition): plain address form, 254 at most.
const EMAIL_PATTERN = /^[^\s@<>()\[\],;:"]+@[^\s@<>()\[\],;:"]+\.[A-Za-z]{2,}$/;
const RESET_TTL = 60 * 60 * 1000;
const sha256 = t => createHash('sha256').update(t).digest('hex');
export class SharedAccounts {
  constructor({now = Date.now} = {}) {
    this.accounts = new Map(); // lowerUsername -> {username,passwordHash,email,access,createdAt}
    this.sessions = new Map(); // sessionId -> {accountUsername, touched, data}
    this.usernameToSessions = new Map(); // lowerUsername -> Set(sessionId)
    this.now = now;
  }
  // Password hashing is slow by design (~50 ms of CPU). The server does it on the thread pool
  // ahead of the synchronous account code (preverify / prehash), which then finds the answer
  // ready instead of stopping the whole game for it; without one it is worked out here as before.
  passKey(password) {
    return sha256(String(password));
  }
  async preverify(password, hash) {
    if (typeof password !== 'string' || typeof hash !== 'string') return;
    const [tag, salt, key] = hash.split('$');
    if (!salt || !key) return;
    try {
      const k = await scryptAsync(hashInput(password, tag), salt, 32);
      if (timingSafeEqual(k, Buffer.from(key, 'hex')))
        (this.verified ??= new Map()).set(`${hash}:${this.passKey(password)}`, Date.now() + 10000);
    } catch {
      // Not ready ahead of time: the check is simply done again on the game's thread.
    }
  }
  async prehash(password) {
    if (typeof password !== 'string') return;
    const salt = randomBytes(16).toString('hex');
    try {
      const k = await scryptAsync(password, salt, 32);
      (this.prehashed ??= new Map()).set(this.passKey(password), {
        value: `${CURRENT}$${salt}$${k.toString('hex')}`,
        until: Date.now() + 10000,
      });
    } catch {
      // Not ready ahead of time: the hash is simply made on the game's thread instead.
    }
  }
  hashPassword(password) {
    const key = this.passKey(password),
      ready = this.prehashed?.get(key);
    if (ready) {
      this.prehashed.delete(key);
      if (ready.until > Date.now()) return ready.value;
    }
    const salt = randomBytes(16).toString('hex');
    return `${CURRENT}$${salt}$${scryptSync(password, salt, 32).toString('hex')}`;
  }
  // The same work as checking a password, for a name with no account (no timing difference).
  async verifyNothing(password) {
    if (typeof password === 'string') await this.preverify(password, DUMMY_HASH);
  }
  // A hash made the original game's way (upper-cased): replaced after a correct sign-in.
  isLegacyHash(hash) {
    return typeof hash === 'string' && hash.startsWith(`${LEGACY}$`);
  }
  verifyPassword(password, hash) {
    const [tag, salt, key] = hash.split('$');
    if (!salt || !key || (tag !== LEGACY && tag !== CURRENT)) return false;
    const memo = `${hash}:${this.passKey(password)}`,
      until = this.verified?.get(memo);
    if (until !== undefined) {
      if (until > Date.now()) return true;
      this.verified.delete(memo);
    }
    if (this.verified?.size > 1000)
      for (const [k, t] of this.verified) if (t <= Date.now()) this.verified.delete(k);
    return timingSafeEqual(scryptSync(hashInput(password, tag), salt, 32), Buffer.from(key, 'hex'));
  }
  validateUsername(username) {
    if (!username || typeof username !== 'string') return 'Username is required.';
    if (!USERNAME_PATTERN.test(username))
      return 'Username must be 3-15 characters, start with a letter, and contain only letters, numbers, or underscores.';
    return null;
  }
  validatePassword(password) {
    if (!password || typeof password !== 'string') return 'Password is required.';
    if (password.length > PASSWORD_MAX) return `Password must be ${PASSWORD_MAX} characters or fewer.`;
    return null;
  }
  // A password being set (new account, change, reset).
  validateNewPassword(password) {
    const err = this.validatePassword(password);
    if (err) return err;
    if (password.length < PASSWORD_MIN_NEW)
      return `Password must be at least ${PASSWORD_MIN_NEW} characters.`;
    return null;
  }
  create(username, password, email = '') {
    const userErr = this.validateUsername(username);
    if (userErr) return {ok: false, message: userErr};
    const passErr = this.validateNewPassword(password);
    if (passErr) return {ok: false, message: passErr};
    const lower = username.toLowerCase();
    if (this.accounts.has(lower)) return {ok: false, message: 'Username already exists.'};
    if (this.accounts.size >= 10000) return {ok: false, message: 'Account limit reached.'};
    const emailErr = this.validateEmail(email);
    if (emailErr) return {ok: false, message: emailErr};
    const account = {
      username,
      passwordHash: this.hashPassword(password),
      email: email.toLowerCase(),
      access: 0,
      createdAt: this.now(),
      character: null,
      gender: undefined,
      sprite: undefined,
      activeSessions: new Set(),
    };
    this.accounts.set(lower, account);
    return {ok: true, account: {...account, passwordHash: undefined, activeSessions: undefined}};
  }
  getByUsername(username) {
    const account = this.accounts.get(username.toLowerCase());
    if (!account) return null;
    return {...account};
  }
  login(username, password) {
    if (this.validateUsername(username) || this.validatePassword(password))
      return {ok: false, message: 'Invalid username or password.'};
    const lower = username.toLowerCase();
    const account = this.accounts.get(lower);
    if (!account || !this.verifyPassword(password, account.passwordHash))
      return {ok: false, message: 'Invalid username or password.'};
    if (this.isLegacyHash(account.passwordHash)) account.passwordHash = this.hashPassword(password); // now case-sensitive, as typed
    // Kick existing sessions for this account
    if (account.activeSessions) {
      for (const sid of account.activeSessions) {
        this.sessions.delete(sid);
      }
      account.activeSessions.clear();
    }
    const sessionId = randomUUID();
    const session = {accountUsername: lower, touched: this.now(), data: {}};
    this.sessions.set(sessionId, session);
    if (!account.activeSessions) account.activeSessions = new Set();
    account.activeSessions.add(sessionId);
    this.usernameToSessions.set(lower, new Set([sessionId]));
    return {ok: true, sessionId, account: {...account, passwordHash: undefined, activeSessions: undefined}};
  }
  // '' (no email) or a plain address.
  validateEmail(email) {
    if (email === '') return null;
    if (typeof email !== 'string' || email.length > 254 || !EMAIL_PATTERN.test(email))
      return 'That email address doesn’t look right (or leave it blank).';
    return null;
  }
  // The account's own email (for its Options), or '' - never shown to anyone else.
  emailOf(sessionId) {
    const session = this.sessions.get(sessionId),
      account = session ? this.accounts.get(session.accountUsername) : null;
    return account?.email ?? '';
  }
  // Set, change or remove ('') the recovery email; needs the current password.
  setEmail(sessionId, password, email) {
    const session = this.sessions.get(sessionId),
      account = session ? this.accounts.get(session.accountUsername) : null;
    if (!account || !account.activeSessions?.has(sessionId) || this.now() - session.touched > TTL)
      return {ok: false, message: 'Session expired. Please log in again.'};
    if (this.validatePassword(password) || !this.verifyPassword(password, account.passwordHash))
      return {ok: false, message: 'Password is incorrect.'};
    const err = this.validateEmail(email);
    if (err) return {ok: false, message: err};
    account.email = email.toLowerCase();
    if (!account.email) delete account.reset;
    return {ok: true, email: account.email};
  }
  // A password reset: a one-time token (only its hash is kept) good for an hour, for an account
  // with an email. Returns {email, token} or null (no such account, or no email).
  requestReset(username) {
    if (typeof username !== 'string' || this.validateUsername(username)) return null;
    const account = this.accounts.get(username.toLowerCase());
    if (!account?.email) return null;
    const token = randomBytes(24).toString('base64url');
    account.reset = {hash: sha256(token), until: this.now() + RESET_TTL};
    return {email: account.email, username: account.username, token};
  }
  // Set a new password with a reset token; every session of the account is signed out.
  resetPassword(username, token, newPassword) {
    const fail = {ok: false, message: 'That reset link is invalid or has expired. Ask for a new one.'};
    if (
      typeof username !== 'string' ||
      typeof token !== 'string' ||
      token.length > 64 ||
      this.validateUsername(username)
    )
      return fail;
    const account = this.accounts.get(username.toLowerCase()),
      reset = account?.reset;
    if (!reset || reset.until < this.now()) return fail;
    const a = Buffer.from(sha256(token), 'hex'),
      b = Buffer.from(reset.hash, 'hex');
    if (a.length !== b.length || !timingSafeEqual(a, b)) return fail;
    const err = this.validateNewPassword(newPassword);
    if (err) return {ok: false, message: err};
    account.passwordHash = this.hashPassword(newPassword);
    delete account.reset;
    const revoked = [...(account.activeSessions ?? [])];
    for (const id of revoked) this.logout(id);
    return {ok: true, revoked, username: account.username};
  }
  changePassword(sessionId, currentPassword, newPassword) {
    const session = this.sessions.get(sessionId),
      account = session ? this.accounts.get(session.accountUsername) : null;
    if (!account || !account.activeSessions?.has(sessionId) || this.now() - session.touched > TTL)
      return {ok: false, message: 'Session expired. Please log in again.'};
    if (this.validatePassword(currentPassword)) return {ok: false, message: 'Current password is incorrect.'};
    const err = this.validateNewPassword(newPassword);
    if (err) return {ok: false, message: err};
    if (!this.verifyPassword(currentPassword, account.passwordHash))
      return {ok: false, message: 'Current password is incorrect.'};
    const passwordHash = this.hashPassword(newPassword),
      revoked = [...account.activeSessions];
    account.passwordHash = passwordHash;
    for (const id of revoked) this.logout(id);
    return {ok: true, revoked};
  }
  logout(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) return false;
    this.sessions.delete(sessionId);
    this.accounts.get(session.accountUsername)?.activeSessions.delete(sessionId);
    const ids = this.usernameToSessions.get(session.accountUsername);
    ids?.delete(sessionId);
    if (!ids?.size) this.usernameToSessions.delete(session.accountUsername);
    return true;
  }
  validateSession(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) return false;
    if (this.now() - session.touched > TTL) {
      this.sessions.delete(sessionId);
      const account = this.accounts.get(session.accountUsername);
      if (account && account.activeSessions) {
        account.activeSessions.delete(sessionId);
      }
      const s = this.usernameToSessions.get(session.accountUsername);
      if (s) {
        s.delete(sessionId);
        if (s.size === 0) this.usernameToSessions.delete(session.accountUsername);
      }
      return false;
    }
    session.touched = this.now();
    return true;
  }
  getSession(sessionId) {
    return this.sessions.get(sessionId) ?? null;
  }
  getSessionData(sessionId, key) {
    const session = this.sessions.get(sessionId);
    if (!session) return undefined;
    return session.data[key];
  }
  setSessionData(sessionId, key, value) {
    const session = this.sessions.get(sessionId);
    if (!session) return false;
    session.data[key] = value;
    session.touched = this.now();
    return true;
  }
  setCharacterData(sessionId, characterData) {
    const session = this.sessions.get(sessionId);
    if (!session) return false;
    const account = this.accounts.get(session.accountUsername);
    if (!account) return false;
    account.character = characterData;
    account.gender = characterData.gender;
    account.sprite = characterData.sprite;
    return true;
  }
  getCharacterData(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    const account = this.accounts.get(session.accountUsername);
    if (!account) return null;
    return {character: account.character, gender: account.gender, sprite: account.sprite};
  }
  serialize() {
    const accounts = {};
    for (const [lower, acc] of this.accounts) {
      accounts[lower] = {
        ...acc,
        passwordHash: acc.passwordHash,
        activeSessions: [...(acc.activeSessions ?? [])],
        character: acc.character,
        gender: acc.gender,
        sprite: acc.sprite,
      };
    }
    const sessions = {};
    for (const [id, s] of this.sessions) sessions[id] = {...s, touched: s.touched, data: {...s.data}};
    return structuredClone({accounts, sessions});
  }
  deserialize(data) {
    const record = v => !!v && typeof v === 'object' && !Array.isArray(v);
    const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const invalid = () => {
      throw new Error('Invalid saved account state.');
    };
    if (!record(data) || !record(data.accounts) || !record(data.sessions)) invalid();
    const entries = Object.entries(data.accounts),
      tokens = Object.entries(data.sessions);
    if (entries.length > 10000 || tokens.length > 10000) invalid();
    for (const [lower, acc] of entries) {
      if (
        !record(acc) ||
        this.validateUsername(acc.username) ||
        lower !== acc.username.toLowerCase() ||
        !/^scrypt2?\$[0-9a-f]{32}\$[0-9a-f]{64}$/.test(acc.passwordHash) ||
        typeof acc.email !== 'string' ||
        acc.email.length > 255 ||
        !Number.isInteger(acc.access) ||
        acc.access < 0 ||
        acc.access > 255 ||
        !Number.isFinite(acc.createdAt) ||
        !Array.isArray(acc.activeSessions) ||
        acc.activeSessions.length > 1
      )
        invalid();
      if (Object.hasOwn(acc, 'player') && !record(acc.player)) invalid();
      for (const id of acc.activeSessions)
        if (!idPattern.test(id) || data.sessions[id]?.accountUsername !== lower) invalid();
    }
    for (const [id, s] of tokens)
      if (
        !idPattern.test(id) ||
        !record(s) ||
        !Object.hasOwn(data.accounts, s.accountUsername) ||
        !data.accounts[s.accountUsername].activeSessions.includes(id) ||
        !Number.isFinite(s.touched) ||
        !record(s.data)
      )
        invalid();
    const copy = structuredClone(data);
    this.accounts.clear();
    this.sessions.clear();
    this.usernameToSessions.clear();
    for (const [lower, acc] of Object.entries(copy.accounts))
      this.accounts.set(lower, {...acc, activeSessions: new Set(acc.activeSessions)});
    for (const [id, s] of Object.entries(copy.sessions)) {
      this.sessions.set(id, s);
      if (!this.usernameToSessions.has(s.accountUsername))
        this.usernameToSessions.set(s.accountUsername, new Set());
      this.usernameToSessions.get(s.accountUsername).add(id);
    }
  }
}
