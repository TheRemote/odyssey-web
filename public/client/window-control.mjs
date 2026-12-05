import {calls} from './calls.mjs';
// The browser client's windows (split from public/app.mjs; app.mjs wires the page).
import {$} from './dom.mjs';
import {announce} from './status.mjs';
import {api} from './utils.mjs';
import {refresh, renderWindow} from './window-render.mjs';
import {shown} from './page.mjs';
import {startDone} from './quests.mjs';
import {ui} from './state.mjs';

const NEEDS = {
  trade: c => (c.shop ? null : 'There is not a store here!'),
  sell: c => (c.shop?.npc?.flags & 4 ? null : 'You cannot sell items here!'),
  bank: c => (c.bank ? null : 'This is not a bank!'),
  repair: c => (c.repair ? null : 'You cannot repair items here!'),
};

function showWindow(name) {
  if (['trade', 'sell', 'bank', 'repair', 'npc'].includes(name)) startDone('talk');
  if (!ui.current) return;
  const problem = NEEDS[name]?.(ui.current);
  if (problem) {
    announce(problem);
    return;
  }
  closeWindow(false);
  ui.openWindow = name;
  $(`window-${name}`).hidden = false;
  if (name === 'guilds') refreshGuilds();
  refresh();
}

function closeWindow(redraw = true) {
  for (const w of document.querySelectorAll('.window[data-window]')) w.hidden = true;
  ui.openWindow = null;
  delete shown.window;
  $('amount-prompt').hidden = true;
  if (redraw) refresh();
}

async function refreshGuilds() {
  try {
    const [l, r] = await Promise.all([api('/api/guilds'), api('/api/guild-ranking').catch(() => null)]);
    ui.guildList = l.guilds ?? [];
    ui.guildRanking = r;
    renderWindow();
  } catch {}
}

export {closeWindow, refreshGuilds, showWindow};

// Called from lower parts of the client through calls (client/calls.mjs).
Object.assign(calls, {closeWindow, refreshGuilds, showWindow});
