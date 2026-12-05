import {calls} from './calls.mjs';
// The browser client's session lifecycle (split from public/app.mjs; app.mjs wires the page).
import {$} from './dom.mjs';
import {animations, canvas, music, publicChat, shown, tells, updateMusic} from './page.mjs';
import {api, clearSession, loadArtwork, readSession} from './utils.mjs';
import {closeWindow} from './window-control.mjs';
import {createConnection} from './connection.mjs';
import {refresh, renderOptions} from './window-render.mjs';
import {setMoney} from '../windows.mjs';
import {ui} from './state.mjs';
import {welcomeVoice} from './sound.mjs';

function showLogin(message = '', error = false) {
  renderOptions.emailLoaded = false;
  $('email-address').value = '';
  $('welcome')?.remove(); // only over the game
  $('game-screen').hidden = true;
  $('login-screen').hidden = false;
  $('account-status').textContent = message;
  $('account-status').classList.toggle('error', error);
  setTimeout(() => $('account-username').focus(), 0);
  updateMusic(); // the title music (mus16), once the browser allows audio
}

function endSession(message) {
  ui.connection?.close();
  ui.connection = null;
  ui.ready = false;
  ui.current = null;
  ui.sessionId = null;
  clearSession();
  animations.clear();
  closeWindow(false);
  for (const k of Object.keys(shown)) delete shown[k];
  music.stop();
  publicChat.receive([], null);
  tells.receive([], null);
  $('chat-log').replaceChildren();
  $('touch-pad').hidden = true;
  showLogin(message);
}

async function logout() {
  if (!ui.sessionId) return showLogin();
  try {
    await api('/api/account', {action: 'logout', sessionId: ui.sessionId});
  } catch {}
  endSession('You have logged out. Your character is saved.');
}

// Log in, or New account: a screen of its own (confirm the password, an optional email).
let accountMode = 'login';

function setAccountMode(mode) {
  accountMode = mode;
  const isNew = mode === 'new';
  $('account-new-fields').hidden = !isNew;
  $('account-mode-title').hidden = !isNew;
  $('account-forgot').hidden = isNew;
  $('account-confirm').required = isNew;
  $('account-password').autocomplete = isNew ? 'new-password' : 'current-password';
  $('account-login').textContent = isNew ? 'Create account' : 'Log in';
  $('account-register').textContent = isNew ? 'Back to log in' : 'New account';
  $('account-status').textContent = '';
  $('account-status').classList.remove('error');
  $('account-username').focus();
}

// Options → Recovery email: shows the account's own address; saving needs the password.
async function loadEmail() {
  try {
    const r = await api('/api/account-email');
    $('email-address').value = r.email ?? '';
  } catch {}
}

async function loadStatic() {
  if (ui.sheets) return;
  $('loading').hidden = false;
  $('loading-text').textContent = 'Loading original artwork…';
  const [art, objects, config, maps, health] = await Promise.all([
    loadArtwork(),
    api('/api/catalog'),
    api('/api/character-config'),
    api('/api/maps'),
    api('/api/health'),
  ]);
  ui.DEV = !!health.devTools;
  ui.build = health.build ?? null;
  // A server updated since this page loaded: offer a reload (its code may not match this page's).
  setInterval(async () => {
    try {
      const h = await api('/api/health');
      if (ui.build && h.build && h.build !== ui.build) $('update-banner').hidden = false;
    } catch {}
  }, 60000);
  ui.sheets = art;
  ui.catalog = new Map(objects.objects.map(o => [o.id, o]));
  setMoney(objects.moneyObjectId);
  ui.characterConfig = config;
  ui.mapIndex = maps;
  $('loading').hidden = true;
}

// The page's first load (art, maps, catalog): a login sent meanwhile waits for it (startupDone)
// instead of being dropped without a word.
let startupDone = Promise.resolve();

async function start() {
  if (ui.startupRunning) return;
  ui.startupRunning = true;
  let finished;
  startupDone = new Promise(r => {
    finished = r;
  });
  try {
    await loadStatic();
    // Opened from a password-reset link: the reset form first, not a saved session's game.
    if (new URLSearchParams(location.search).has('reset') && !ui.sessionId) {
      showLogin();
      return;
    }
    ui.sessionId = ui.sessionId || readSession();
    if (!ui.sessionId) {
      showLogin();
      return;
    }
    let snapshot;
    try {
      snapshot = await api('/api/state');
    } catch (error) {
      if ([400, 401, 404, 410].includes(error.status)) {
        ui.sessionId = null;
        clearSession();
        showLogin(error.status === 404 ? '' : error.message);
        return;
      }
      throw error;
    }
    ui.connection?.close();
    ui.connection = createConnection();
    $('login-screen').hidden = true;
    $('game-screen').hidden = false;
    welcomeVoice();
    await ui.connection.snapshot(snapshot);
    ui.ready = false;
    ui.connection.connect(snapshot.sessionId);
    canvas.focus();
  } catch (error) {
    showLogin(error.message || 'Could not connect to the server.', true);
  } finally {
    ui.startupRunning = false;
    finished();
    refresh();
  }
}

export {accountMode, endSession, loadEmail, logout, setAccountMode, start, startupDone};

// Called from lower parts of the client through calls (client/calls.mjs).
Object.assign(calls, {endSession, loadEmail});
