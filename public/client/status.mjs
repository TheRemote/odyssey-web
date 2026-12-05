// The browser client's status line (split from public/app.mjs; app.mjs wires the page).
import {$} from '../app.mjs';
import {chat} from './chat-log.mjs';

let lastAnnounce = {text: '', at: 0};

function announce(text, error = false) {
  if (!text) return;
  const now = performance.now();
  if (text === lastAnnounce.text && now - lastAnnounce.at < 600) return;
  lastAnnounce = {text, at: now};
  chat(text, error ? 12 : 14);
}

function setConnection(text) {
  $('connection-banner').hidden = !text;
  $('connection-text').textContent = text || '';
}

export {announce, setConnection};
