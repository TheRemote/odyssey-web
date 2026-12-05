import {calls} from './calls.mjs';
// The browser client's chat commands (frmMain Form_KeyPress) (split from public/app.mjs; app.mjs wires the page).
import {$} from './dom.mjs';
import {announce} from './status.mjs';
import {api} from './utils.mjs';
import {chat} from './chat-log.mjs';
import {command} from './commands.mjs';
import {openBounties, openEvents} from './panels.mjs';
import {prefs, savePrefs} from './settings.mjs';
import {readNews} from './window-render.mjs';
import {showWindow} from './window-control.mjs';
import {tells} from './page.mjs';
import {ui} from './state.mjs';

// /help: every command, by group (/help <group> for one).
const HELP = [
  [
    'Talk',
    [
      ['just type', 'say it to the map'],
      ['/e text', 'emote'],
      ['/y text', 'yell (this map and the maps around)'],
      ['/b text  or  ; text', 'broadcast to everyone'],
      ["/t name text  or  ' name text", 'tell (a private message)'],
      ['/r text', 'reply to the last tell'],
      ['/p text', 'party chat'],
      ['/guild chat text', 'guild chat'],
      ['/ignore [name]', 'ignore a player (again to stop); alone, list them'],
    ],
  ],
  [
    'Party',
    [
      ['/party invite name', 'invite (starts a party if you have none)'],
      ['/party join  ·  /party decline', 'answer an invitation'],
      ['/party leave', 'leave your party'],
      ['/party leader name  ·  /party boot name', 'pass the lead, remove a member (leader)'],
      ['/party roll', 'roll 1-100 for everyone (leader)'],
      ['/party who  ·  /party list', 'your party; every party'],
      ['Party tab', 'the same with buttons; click a player and choose Invite to party'],
    ],
  ],
  [
    'Guild',
    [
      ['/guild invite name · join · leave', 'membership'],
      ['/guild pay amount · balance', 'the guild bank'],
      ['/guild motd [text] · who · hallinfo · buy · sprite', 'more; /guild help'],
      ['/guilds', 'the guild list'],
    ],
  ],
  [
    'Windows',
    [
      ['/trade  /sell  /bank  /repair', "an NPC's windows (near the NPC)"],
      ['/options', 'settings, keys and password'],
      ['/events', 'world events: Carnage, ToF, bosses and their timers'],
      ['/bounties', 'daily and weekly bounties and their rewards'],
    ],
  ],
  [
    'Info',
    [
      ['/who', 'who is online'],
      ['/where', 'where you are'],
      ['/desc text', 'your description (others see it when they click you)'],
      ['/report  ·  /report name text  ·  /report bug text', 'report a player or a bug to the staff'],
      ['/motd', 'the message of the day'],
      ['/news', 'what has changed in the game lately'],
      ['/rules', 'the rules of the game'],
    ],
  ],
  [
    'Staff',
    [
      ['/god …', 'staff commands (/god help)'],
      ['/god edit…', 'the inspector'],
      ['/god time [hh:mm | dawn | noon | dusk | midnight]', 'show or set the world time'],
      ['/boot name reason  ·  /ban name reason', 'remove a player'],
      ['/jail name minutes  ·  /squelch name minutes', 'jail, mute'],
    ],
    true,
  ],
];

function showHelp(topic) {
  const staff = (ui.current?.access ?? 0) > 0,
    groups = HELP.filter(([, , s]) => !s || staff),
    want = topic.trim().toLowerCase();
  const shown = want ? groups.filter(([g]) => g.toLowerCase().startsWith(want)) : groups;
  if (!shown.length) return chat(`No help for "${topic}". Groups: ${groups.map(([g]) => g).join(', ')}.`, 14);
  for (const [group, lines] of shown) {
    chat(`== ${group} ==`, 14);
    for (const [c, t] of lines) chat(`${c} — ${t}`, 15);
  }
  if (!want) chat(`/help <group> shows one group: ${groups.map(([g]) => g.toLowerCase()).join(', ')}.`, 7);
}

// The death screen counts down to resurrection: the server sends the whole seconds left; the
// browser counts on from there.
let deathDeadline = null,
  deathKey = null,
  deathTimer = null;

// The death summary: what killed you, the damage taken in the last ten seconds, where you
// will wake. (Damage is the drops in your health the browser saw.)
let hpSeen = null;

const hpLosses = [];

function trackHp() {
  const hp = ui.current?.state?.hp;
  if (!Number.isFinite(hp)) return;
  if (hpSeen !== null && hp < hpSeen) hpLosses.push([performance.now(), hpSeen - hp]);
  hpSeen = hp;
  while (hpLosses.length && performance.now() - hpLosses[0][0] > 15000) hpLosses.shift();
}

let deathShown = null;

function renderDeathDetail() {
  const d = ui.current?.death,
    key = d ? `${d.respawnAt}` : null;
  if (key === deathShown) return;
  deathShown = key;
  if (!d) {
    $('death-detail').textContent = '';
    return;
  }
  const at = performance.now(),
    taken = hpLosses.filter(([t]) => at - t <= 10000).reduce((n, [, v]) => n + v, 0);
  const cause =
    d.cause?.kind === 'monster'
      ? `Killed by ${/^[aeiou]/i.test(d.cause.name ?? '') ? 'an' : 'a'} ${d.cause.name}.`
      : d.cause?.kind === 'player'
        ? `Killed by ${d.cause.name}.`
        : d.cause?.kind === 'place'
          ? 'Killed by your surroundings.'
          : '';
  $('death-detail').textContent = [
    cause,
    taken > 0 ? `You took ${taken} damage in the last 10 seconds.` : '',
    d.wake ? `You will wake at ${d.wake}.` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function deathCountdown() {
  const d = ui.current?.death,
    el = $('death-wait');
  if (!el) return;
  if (!d || !Number.isInteger(d.seconds)) {
    deathDeadline = null;
    deathKey = null;
    clearInterval(deathTimer);
    deathTimer = null;
    el.textContent = 'Waiting to be resurrected…';
    return;
  }
  const key = `${d.respawnAt}`;
  if (key !== deathKey) {
    deathKey = key;
    deathDeadline = performance.now() + d.seconds * 1000;
  }
  const left = Math.max(0, Math.ceil((deathDeadline - performance.now()) / 1000));
  el.textContent =
    left > 0 ? `Resurrected in ${left} second${left === 1 ? '' : 's'}…` : 'Waiting to be resurrected…';
  deathTimer ??= setInterval(deathCountdown, 250);
}

function lastTeller() {
  return tells.items.filter(m => m.direction === 'incoming').at(-1)?.sender?.name ?? null;
}

// The Report window: a player (named) or a bug, sent to the staff (/api/report).
function openReport(kind = 'bug', target = '') {
  for (const r of document.querySelectorAll('input[name="report-kind"]')) r.checked = r.value === kind;
  $('report-target').value = target;
  $('report-text').value = '';
  reportKind();
  showWindow('report');
  setTimeout(() => (kind === 'player' && !target ? $('report-target') : $('report-text')).focus(), 0);
}

function reportKind() {
  const player = document.querySelector('input[name="report-kind"]:checked')?.value === 'player';
  $('report-target').hidden = !player;
  $('report-target-label').hidden = !player;
}

function startsWith(word, full, min = 1) {
  word = word.toUpperCase();
  return word.length >= min && full.startsWith(word);
}

async function submitChat(raw) {
  const text = raw.trim();
  if (!text) return;
  if (/[^\x20-\x7e]/.test(text)) {
    announce('Only plain ASCII characters can be sent.', true);
    return;
  }
  const say = (channel, body) =>
    body ? command('/api/chat', {channel, text: body}) : announce('You must specify a message!');
  if (!text.startsWith('/')) return say('say', text);
  const [cmdRaw, ...rest] = text.slice(1).split(/\s+/);
  const cmd = cmdRaw.toUpperCase(),
    suffix = text.slice(1 + cmdRaw.length).trim();
  // /r (or /reply) answers the last player who sent you a tell.
  if (cmd === 'R' || cmd === 'REPLY') {
    const target = lastTeller();
    if (!target) return announce('Nobody has sent you a tell yet.');
    if (!suffix) return announce('Usage: /r message');
    return command('/api/tell', {target, text: suffix});
  }
  // /report: the Report window; /report bug text and /report name text send at once.
  if (startsWith(cmd, 'REPORT', 3)) {
    const [first, ...more] = rest;
    if (!first) return openReport('bug');
    if (first.toLowerCase() === 'bug')
      return more.length
        ? command('/api/report', {kind: 'bug', target: '', text: more.join(' ')})
        : openReport('bug');
    return more.length
      ? command('/api/report', {kind: 'player', target: first, text: more.join(' ')})
      : openReport('player', first);
  }
  if (startsWith(cmd, 'SAY')) return say('say', suffix);
  if (startsWith(cmd, 'BROADCAST')) return say('broadcast', suffix);
  if (startsWith(cmd, 'EMOTE')) return say('emote', suffix);
  if (startsWith(cmd, 'YELL', 2) || cmd === 'Y') return say('yell', suffix);
  if (startsWith(cmd, 'TELL')) {
    const [target, ...msg] = rest;
    if (!target || !msg.length) return announce('Usage: /tell name message');
    return command('/api/tell', {target, text: msg.join(' ')});
  }
  if (['DESCRIBE', 'DESCRIB', 'DESCRI', 'DESCR', 'DESC', 'DES', 'DE', 'D'].includes(cmd)) {
    if (!suffix) return announce('Usage: /desc your description');
    return command('/api/description', {description: suffix}, 'Your description has been changed.');
  }
  if (['BUY', 'TRADE'].includes(cmd)) return showWindow('trade');
  if (cmd === 'SELL') return showWindow('sell');
  if (cmd === 'BANK') return showWindow('bank');
  if (['REPAIR', 'REP', 'REPAIROBJECT'].includes(cmd)) return showWindow('repair');
  if (['OPTIONS', 'CHANGEPASSWORD'].includes(cmd)) return showWindow('options');
  if (cmd === 'GUILDS') return showWindow('guilds');
  // /god EDITMAP, EDITOBJECT, EDITNPC… opened the original's editors; here they live at /inspector.
  if (cmd === 'GOD' && /^EDIT[A-Z]*$/i.test(suffix.split(/\s+/)[0] ?? '')) {
    window.open('/inspector', 'odyssey-inspector');
    return;
  } // the inspector checks staff access itself
  if (cmd === 'GOD')
    return suffix ? command('/api/god', {text: suffix}) : announce('Usage: /god <command> … (staff only)');
  if (['WHO', 'WH', 'W'].includes(cmd)) {
    const r = await api('/api/info', {sessionId: ui.sessionId, topic: 'who'}).catch(() => null);
    if (!r) return;
    return chat(
      r.names.length
        ? `There are ${r.names.length} other players online: ${r.names.join(', ')}`
        : 'There are no other players online.',
      14,
    );
  }
  if (cmd === 'NEWS') return readNews();
  if (cmd === 'MOTD') {
    const r = await api('/api/info', {sessionId: ui.sessionId, topic: 'motd'}).catch(() => null);
    if (r) chat(r.motd || 'There is no message of the day.', 15);
    return;
  }
  if (cmd === 'IGNORE') {
    const ignored = (prefs.ignored ??= []);
    if (!suffix)
      return chat(
        ignored.length
          ? `You are currently ignoring ${ignored.length} people: ${ignored.join(', ')}`
          : 'You are not ignoring anybody!',
        14,
      );
    const p = (ui.current.players ?? []).find(p => p.name && p.name.toUpperCase() === suffix.toUpperCase());
    const at = ignored.findIndex(n => n.toUpperCase() === suffix.toUpperCase());
    if (at >= 0) {
      const [name] = ignored.splice(at, 1);
      savePrefs();
      return chat(`You are no longer ignoring ${name}.`, 14);
    }
    if (!p) return chat('No such player!', 14);
    ignored.push(p.name);
    savePrefs();
    return chat(`You are now ignoring ${p.name}.`, 14);
  }
  if (startsWith(cmd, 'WHERE', 3))
    return chat(
      `You are at ${ui.current.zone?.name || ui.current.map.name} (map ${ui.current.state.mapId}: ${ui.current.state.x}, ${ui.current.state.y}).`,
      15,
    );
  if (cmd === 'HELP') return showHelp(suffix);
  // /p message: party chat; /party …: the party system (on the server).
  if (cmd === 'P')
    return suffix ? command('/api/party', {action: 'chat', text: suffix}) : announce('Usage: /p message');
  if (cmd === 'EVENTS' || cmd === 'EVENT') {
    openEvents();
    return;
  }
  if (cmd === 'BOUNTIES' || cmd === 'BOUNTY') {
    openBounties();
    return;
  }
  if (cmd === 'GUILD') {
    const [sub = '', ...args] = rest,
      arg = args.join(' ');
    switch (sub.toUpperCase()) {
      case 'CHAT':
        return say('guild', arg);
      case 'INVITE':
        return arg
          ? command('/api/guild', {action: 'invite', target: arg})
          : announce('Usage: /guild invite name');
      case 'JOIN':
        return command('/api/guild', {action: 'join'});
      case 'LEAVE':
        return command('/api/guild', {action: 'leave'});
      case 'NEW':
        return arg
          ? command('/api/guild', {action: 'create', name: arg})
          : announce('Usage: /guild new name');
      case 'PAY': {
        const n = Number(arg);
        return n > 0
          ? command('/api/guild', {action: 'pay', amount: n})
          : announce('Usage: /guild pay amount');
      }
      case 'BUY':
        return command('/api/guild', {action: 'buyHall'});
      case 'EDIT':
        return showWindow('guilds');
      case 'HALLINFO':
        return command('/api/guild', {action: 'hallInfo'});
      case 'BALANCE':
        return command('/api/guild', {action: 'balance'});
      case 'SPRITE':
        return command('/api/guild', {action: 'restoreSprite'});
      case 'MOTD':
        return command('/api/guild', arg ? {action: 'motd', text: arg} : {action: 'viewMotd'});
      case 'WHO': {
        const r = await api('/api/info', {sessionId: ui.sessionId, topic: 'guildwho'}).catch(() => null);
        if (!r) return;
        if (!r.inGuild) return chat('You are not in a guild!', 14);
        return chat(
          r.names.length
            ? `There are ${r.names.length} other guild members online: ${r.names.join(', ')}`
            : 'There are no other guild members online.',
          14,
        );
      }
      case 'HELP':
        return chat(
          'Available Guild Commands:  CHAT, EDIT, NEW, HALLINFO, MOTD, SPRITE, PAY, BALANCE, JOIN, LEAVE, INVITE, BUY, WHO',
          14,
        );
      case '':
        return showWindow('guilds');
      default:
        return chat('Invalid guild command.', 14);
    }
  }
  // Everything else goes to the original COMMAND script (parties, quests, roll, …).
  return command('/api/command', {command: text});
}

// Up/Down in the chat box recall what you sent (the last 50, kept between visits).
const CHAT_HISTORY_KEY = 'odyssey.chatHistory';

ui.chatRecall = -1;
ui.chatDraft = '';

export {CHAT_HISTORY_KEY, lastTeller, openReport, reportKind, submitChat};

// Called from lower parts of the client through calls (client/calls.mjs).
Object.assign(calls, {deathCountdown, renderDeathDetail, trackHp});
