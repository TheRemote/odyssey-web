import {calls} from './calls.mjs';
// The browser client's chat log (split from public/app.mjs; app.mjs wires the page).
import {$} from './dom.mjs';
import {CHANNEL_COLORS, formatMapChat, formatTell} from '../chat.mjs';
import {announce} from './status.mjs';
import {h} from '../windows.mjs';
import {prefs} from './settings.mjs';
import {publicChat, tells} from './page.mjs';
import {ui} from './state.mjs';

const MAX_LINES = 300;

// A chat line. kind: public (say, yell, emote, broadcast), guild, party, tell or system (the
// tabs filter by it); name: the player who spoke (click to send them a tell, right-click to
// inspect them if they are near). Party lines come as notices ("Name -> Party: text").
// A chat line's time, as the options say: 12- or 24-hour, with or without seconds.
function chatTime(ms) {
  return new Date(ms).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    ...(prefs.chatSeconds ? {second: '2-digit'} : {}),
    hour12: !prefs.chat24h,
  });
}

function retimeChat() {
  for (const t of document.querySelectorAll('#chat-log .chat-time'))
    t.textContent = t.parentElement.title = chatTime(Number(t.dataset.t));
}

function chat(text, color = 14, {kind = 'system', name = null} = {}) {
  const log = $('chat-log'),
    atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 30;
  const party = kind === 'system' && /^(.+?) -> Party: /.exec(text);
  if (party) {
    kind = 'party';
    name = party[1];
  }
  const time = Date.now();
  let parts = [text];
  const at = name ? text.indexOf(name) : -1;
  if (at >= 0)
    parts = [
      text.slice(0, at),
      h(
        'span',
        {
          class: 'chat-name',
          title: `Click: send ${name} a tell · right-click: inspect`,
          onclick: () => {
            const i = $('chat-input');
            i.value = `/t ${name} `;
            i.focus();
          },
          oncontextmenu: e => {
            e.preventDefault();
            const p = ui.current?.players?.find(p => p.name?.toUpperCase() === name.toUpperCase());
            if (p) calls.inspectPlayer(p.id);
            else announce(`${name} is not nearby.`);
          },
        },
        name,
      ),
      text.slice(at + name.length),
    ];
  log.append(
    h(
      'li',
      {class: `c${color}`, dataset: {kind}, title: chatTime(time)},
      h('time', {class: 'chat-time', dataset: {t: String(time)}}, chatTime(time)),
      ...parts,
    ),
  );
  while (log.children.length > MAX_LINES) log.firstChild.remove();
  if (atBottom) log.scrollTop = log.scrollHeight;
}

// frmMain.frm /ignore: chat and tells from ignored players are not shown.
const ignoring = name =>
  !!name && (prefs.ignored ?? []).some(n => n.toUpperCase() === String(name).toUpperCase());

function receiveChat(data) {
  for (const m of publicChat.receive(data.mapChat, data.sessionId)) {
    if (m.channel === 'broadcast' && m.direction === 'incoming' && !prefs.broadcasts) continue;
    if (m.direction === 'incoming' && ignoring(m.sender?.name)) continue;
    chat(formatMapChat(m), CHANNEL_COLORS[m.channel], {
      kind: m.channel === 'guild' ? 'guild' : 'public',
      name: m.sender?.name ?? null,
    });
  }
  const before = tells.items.length;
  tells.receive(data.tells, data.sessionId);
  for (const m of tells.items.slice(before)) {
    if (m.direction === 'incoming' && ignoring(m.sender?.name)) continue;
    chat(formatTell(m), 10, {
      kind: 'tell',
      name: m.direction === 'incoming' ? m.sender?.name : (m.recipient?.name ?? m.target ?? null),
    });
  }
}

export {chat, receiveChat, retimeChat};

// Called from lower parts of the client through calls (client/calls.mjs).
Object.assign(calls, {chat, retimeChat});
