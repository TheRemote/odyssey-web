// /api/account: sign-up, sign-in, sign-out, password change and reset, recovery email.
import {HttpError, body, MAX_SESSIONS, checkOrigin} from '../common.mjs';
import {NEXT} from '../context.mjs';
import {sendMail} from '../../game/accounts/mail.mjs';

// The fields each account action may carry (anything else is refused); login is the default.
const ACCOUNT_FIELDS = new Map([
  ['email', ['action', 'sessionId', 'password', 'email']],
  ['recover', ['action', 'username']],
  ['reset', ['action', 'username', 'token', 'newPassword']],
  ['password', ['action', 'sessionId', 'currentPassword', 'newPassword']],
  ['logout', ['action', 'sessionId']],
  ['delete', ['action', 'sessionId', 'password']],
  ['register', ['action', 'username', 'password', 'email']],
]);

// POST /api/account; NEXT for any other request.
export async function accountRoutes(ctx, h) {
  const {json, req, url} = h;
  const {
    PUBLIC_URL,
    admins,
    bankEngine,
    charactersEngine,
    clientIp,
    combatEngine,
    commit,
    getSession,
    inventoryEngine,
    leaveGame,
    legacy,
    loginFailures,
    recoveries,
    registrations,
    sessions,
    sharedAccounts,
    stripRuntime,
    trustProxy,
    world,
  } = ctx;
  if (req.method === 'POST' && url.pathname === '/api/account') {
    checkOrigin(req);
    const data = await body(req);
    const fields = ACCOUNT_FIELDS.get(data.action) ?? ['action', 'username', 'password']; // login
    if (Object.keys(data).some(k => !fields.includes(k)))
      throw new HttpError(400, 'Unsupported account fields.');
    if (data.action === 'password') return changePassword(ctx, {data, json});
    // Deleting an account was removed from the web port (accounts are kept).
    if (data.action === 'delete') throw new HttpError(400, 'Accounts cannot be deleted.');
    if (data.action === 'logout') return logout(ctx, {data, json});
    // The recovery email (optional, a web-port addition): set, change or remove ('') with the
    // current password. It is never shown to anyone but the account.
    if (data.action === 'email') return setEmail(ctx, {data, json});
    // Forgotten password: a one-time link (an hour) to the account's email. The reply is the
    // same whether or not the account or its email exists; limited to 5 an hour per address and
    // one every 5 minutes per account. The mail goes after the reply (no timing tell).
    if (data.action === 'recover') return recoverPassword(ctx, {data, json, req});
    // A new password with the emailed link; every session of the account is signed out.
    if (data.action === 'reset') return resetPassword(ctx, {data, json});
    if (!['register', 'login'].includes(data.action)) throw new HttpError(400, 'Invalid account action.');
    if (typeof data.username !== 'string' || typeof data.password !== 'string')
      throw new HttpError(400, 'Username and password required.');
    if (data.action === 'register') return await register(ctx, {data, json, req});
    // Failed sign-ins: 5 a minute for one account from one address, 20 a minute from one address,
    // then that pair or address waits a minute. Failures on an account from everywhere only slow
    // its sign-ins down (up to 3 s each), never lock it: anyone could otherwise keep a player out
    // just by knowing their name.
    const now = Date.now(),
      user = String(data.username).toLowerCase(),
      ip = clientIp(req);
    const throttleKeys = [
        [`pair:${user}|${ip}`, 5],
        [`ip:${ip}`, 20],
      ],
      userKey = `user:${user}`;
    if (throttleKeys.some(([k]) => (loginFailures.get(k)?.until ?? 0) > now))
      throw new HttpError(429, 'Too many failed sign-ins. Wait a minute and try again.');
    const userFails = loginFailures.get(userKey),
      slow =
        userFails && now - userFails.first <= 60000
          ? Math.min(3000, 250 * Math.max(0, userFails.count - 5))
          : 0;
    if (slow) await new Promise(r => setTimeout(r, slow));
    const existingAccount = sharedAccounts.accounts.get(user);
    // The password is checked on the thread pool first; the checks below then find it ready.
    // A name with no account costs the same hash (its answer time doesn't tell names apart).
    if (existingAccount) await sharedAccounts.preverify(data.password, existingAccount.passwordHash);
    else await sharedAccounts.verifyNothing(data.password);
    if (
      !existingAccount ||
      sharedAccounts.validatePassword(data.password) ||
      !sharedAccounts.verifyPassword(data.password, existingAccount.passwordHash)
    ) {
      for (const [k, limit] of [...throttleKeys, [userKey, Infinity]]) {
        const r = loginFailures.get(k),
          rec = !r || now - r.first > 60000 ? {count: 0, first: now, until: 0} : r;
        if (++rec.count >= limit) rec.until = now + 60000;
        loginFailures.set(k, rec);
      }
      if (loginFailures.size > 10000)
        for (const [k, r] of loginFailures)
          if (now - r.first > 60000 && r.until < now) loginFailures.delete(k);
      throw new HttpError(401, 'Invalid username or password.');
    }
    loginFailures.delete(throttleKeys[0][0]);
    // An original-game (upper-cased) hash is replaced at this sign-in: made on the thread pool.
    if (sharedAccounts.isLegacyHash(existingAccount.passwordHash))
      await sharedAccounts.prehash(data.password);
    const revoked = [...(sharedAccounts.getByUsername(data.username)?.activeSessions ?? [])];
    // Logging in again while online (the password was verified above): the old
    // session leaves the game first (PARTGAME, "has left the game!"), then its
    // state is kept for the new one.
    for (const sid of revoked)
      try {
        leaveGame(sid);
      } catch (error) {
        console.error(error);
      }
    const result = commit(
      null,
      () => {
        const login = sharedAccounts.login(data.username, data.password);
        if (!login.ok) throw new HttpError(401, login.message);
        // Disconnect hooks run only after credentials are verified, inside rollback.
        for (const sid of revoked) {
          const s = sessions.get(sid);
          if (s) {
            const slot = ctx.liveRuntime.clients.get(sid)?.slot;
            if (slot) combatEngine.disconnect(s, slot);
            sharedAccounts.accounts.get(s.accountUsername).player = structuredClone(stripRuntime(s));
          }
        }
        if (sessions.size - revoked.length >= MAX_SESSIONS)
          throw new HttpError(503, 'Session limit reached.');
        const saved = sharedAccounts.getByUsername(data.username).player;
        // A new session starts where the original did: map 1 (5,5), now a block of the overworld.
        const origin = legacy[1] ?? {map: 1, x: 0, y: 0};
        const session = saved
          ? structuredClone(saved)
          : {
              state: world.createState(origin.map, origin.x + 5, origin.y + 5),
              inventory: inventoryEngine.createState(),
              bank: bankEngine.createState(),
            };
        const account = sharedAccounts.accounts.get(data.username.toLowerCase());
        // ODYSSEY_ADMINS bootstraps staff access (Accounts.Access in the original database).
        const granted = admins[account.username.toLowerCase()];
        if (Number.isInteger(granted)) account.access = granted;
        if (account.ban && account.ban.until > Date.now())
          throw new HttpError(
            403,
            `You are banned until ${new Date(account.ban.until).toUTCString()}${account.ban.reason ? `: ${account.ban.reason}` : ''}.`,
          );
        session.accountUsername = data.username.toLowerCase();
        session.user = account.username;
        session.touched = Date.now();
        session.lastMove = 0;
        session.access = account.access ?? 0;
        if (session.character) charactersEngine.apply(session);
        for (const sid of revoked) sessions.delete(sid);
        sessions.set(login.sessionId, session);
        return {sessionId: login.sessionId};
      },
      null,
      {scope: 'all'},
    );
    for (const sid of revoked) ctx.liveRuntime.evict(sid);
    return json(200, {ok: true, sessionId: result.sessionId, message: 'Login successful.'});
  }
  return NEXT;
}

// action password: change it (needs the current one); every session of the account is signed out.
function changePassword(ctx, {data, json}) {
  const {combatEngine, commit, getSession, leaveGame, sessions, sharedAccounts, stripRuntime} = ctx;
  const s = getSession(data.sessionId);
  if (!s.accountUsername)
    throw new HttpError(409, 'Attach this traveler to an account before changing its password.');
  {
    const err = sharedAccounts.validatePassword(data.currentPassword)
      ? 'Current password is incorrect.'
      : sharedAccounts.validateNewPassword(data.newPassword);
    if (err) throw new HttpError(400, err);
  }
  // Changing the password logs every session out: leave the game properly first.
  const holder = sharedAccounts.accounts.get(s.accountUsername);
  if (holder && sharedAccounts.verifyPassword(data.currentPassword, holder.passwordHash))
    for (const id of [...(holder.activeSessions ?? [])])
      try {
        leaveGame(id);
      } catch (error) {
        console.error(error);
      }
  const changed = commit(
    null,
    () => {
      const result = sharedAccounts.changePassword(data.sessionId, data.currentPassword, data.newPassword);
      if (!result.ok) throw new HttpError(401, result.message);
      for (const id of result.revoked) {
        const player = sessions.get(id);
        if (player) {
          const slot = ctx.liveRuntime.clients.get(id)?.slot;
          if (slot) combatEngine.disconnect(player, slot);
          sharedAccounts.accounts.get(player.accountUsername).player = structuredClone(stripRuntime(player));
          sessions.delete(id);
        }
      }
      return result;
    },
    null,
    {scope: 'all'},
  );
  for (const id of changed.revoked) ctx.liveRuntime.evict(id);
  return json(200, {ok: true, message: 'Password changed. Log in again with the new password.'});
}

// action logout: leave the game and end this session.
function logout(ctx, {data, json}) {
  const {combatEngine, commit, getSession, leaveGame, sessions, sharedAccounts, stripRuntime} = ctx;
  const s = getSession(data.sessionId);
  leaveGame(data.sessionId);
  commit(
    null,
    () => {
      const slot = ctx.liveRuntime.clients.get(data.sessionId)?.slot;
      if (slot) combatEngine.disconnect(s, slot);
      const acc = sharedAccounts.accounts.get(s.accountUsername);
      if (acc) acc.player = structuredClone(stripRuntime(s));
      sharedAccounts.logout(data.sessionId);
      sessions.delete(data.sessionId);
    },
    null,
    {scope: 'all'},
  );
  ctx.liveRuntime.evict(data.sessionId);
  return json(200, {ok: true, message: 'Logged out.'});
}

// action email: set, change or remove the recovery email (needs the password).
function setEmail(ctx, {data, json}) {
  const {commit, getSession, sharedAccounts} = ctx;
  const s = getSession(data.sessionId);
  if (!s.accountUsername) throw new HttpError(409, 'Log in first.');
  if (typeof data.password !== 'string' || typeof data.email !== 'string')
    throw new HttpError(400, 'Password and email required.');
  const r = commit(
    null,
    () => {
      const r = sharedAccounts.setEmail(data.sessionId, data.password, data.email.trim());
      if (!r.ok) throw new HttpError(r.message.startsWith('Password') ? 401 : 400, r.message);
      return r;
    },
    null,
    {scope: 'all'},
  );
  return json(200, {
    ok: true,
    email: r.email,
    message: r.email ? 'Recovery email saved.' : 'Recovery email removed.',
  });
}

// action recover: email a one-time reset link (the same reply for every name).
function recoverPassword(ctx, {data, json, req}) {
  const {PUBLIC_URL, clientIp, commit, recoveries, sharedAccounts} = ctx;
  const reply = {
    ok: true,
    message: 'If that account has a recovery email, a reset link is on its way. It works for one hour.',
  };
  if (typeof data.username !== 'string' || data.username.length > 15)
    throw new HttpError(400, 'Enter your account name.');
  const ip = clientIp(req),
    now = Date.now(),
    asked = (recoveries.get(ip) ?? []).filter(t => now - t < 3600000),
    acct = `user:${data.username.toLowerCase()}`;
  if (asked.length >= 5)
    throw new HttpError(429, 'Too many reset requests from this address. Try again later.');
  asked.push(now);
  recoveries.set(ip, asked);
  if (recoveries.size > 10000)
    for (const [k, v] of recoveries)
      if (Array.isArray(v) ? v.every(t => now - t >= 3600000) : now - v >= 300000) recoveries.delete(k);
  if (now - (recoveries.get(acct) ?? 0) < 300000) return json(200, reply);
  recoveries.set(acct, now);
  const request = commit(null, () => sharedAccounts.requestReset(data.username), null, {scope: 'all'});
  if (request) {
    const link = `${PUBLIC_URL}/?reset=${encodeURIComponent(request.token)}&user=${encodeURIComponent(request.username)}`;
    setImmediate(() =>
      sendMail({
        to: request.email,
        subject: 'Odyssey Classic: reset your password',
        text: `Hello ${request.username},\n\nSomeone (hopefully you) asked to reset the password for your Odyssey Classic account.\nOpen this link within an hour to choose a new one:\n\n${link}\n\nIf you didn't ask for this, ignore this email: your password stays as it is.\n`,
      }).then(sent => {
        if (!sent)
          console.error(
            `Password reset for ${request.username}: mail could not be sent (no working sendmail).`,
          );
      }),
    );
  }
  return json(200, reply);
}

// action reset: a new password from a reset link.
function resetPassword(ctx, {data, json}) {
  const {combatEngine, commit, sessions, sharedAccounts, stripRuntime} = ctx;
  {
    const err = sharedAccounts.validateNewPassword(data.newPassword);
    if (err) throw new HttpError(400, err);
  }
  const holder =
    typeof data.username === 'string' ? sharedAccounts.accounts.get(data.username.toLowerCase()) : null;
  const before = [...(holder?.activeSessions ?? [])];
  const r = commit(
    null,
    () => {
      const r = sharedAccounts.resetPassword(data.username, data.token, data.newPassword);
      if (!r.ok) throw new HttpError(400, r.message);
      for (const id of r.revoked) {
        const player = sessions.get(id);
        if (player) {
          const slot = ctx.liveRuntime.clients.get(id)?.slot;
          if (slot) combatEngine.disconnect(player, slot);
          sharedAccounts.accounts.get(player.accountUsername).player = structuredClone(stripRuntime(player));
          sessions.delete(id);
        }
      }
      return r;
    },
    null,
    {scope: 'all'},
  );
  for (const id of before) if (r.revoked.includes(id)) ctx.liveRuntime.evict(id);
  return json(200, {ok: true, message: 'Password changed. Log in with your new password.'});
}

// action register: a new account (5 an hour per address).
async function register(ctx, {data, json, req}) {
  const {clientIp, commit, registrations, sharedAccounts, trustProxy} = ctx;
  const ip = clientIp(req),
    now = Date.now(),
    made = (registrations.get(ip) ?? []).filter(t => now - t < 3600000);
  if (made.length >= 5 && (trustProxy || !['127.0.0.1', '::1'].includes(ip)))
    throw new HttpError(429, 'Too many new accounts from this address. Try again later.');
  if (!sharedAccounts.validatePassword(data.password)) await sharedAccounts.prehash(data.password); // hashed on the thread pool
  const result = commit(
    null,
    () => {
      const created = sharedAccounts.create(data.username, data.password, data.email ?? '');
      if (!created.ok) throw new HttpError(400, created.message);
      return {username: created.account.username};
    },
    null,
    {scope: 'all'},
  );
  made.push(now);
  registrations.set(ip, made);
  if (registrations.size > 10000)
    for (const [k, list] of registrations) if (list.every(t => now - t >= 3600000)) registrations.delete(k);
  return json(201, {ok: true, ...result, message: 'Account created. You may now log in.'});
}
