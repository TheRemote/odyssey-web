import {calls} from './calls.mjs';
// The browser client's character creation (split from public/app.mjs; app.mjs wires the page).
import {$} from './dom.mjs';
import {canvas} from './page.mjs';
import {chat} from './chat-log.mjs';
import {command} from './commands.mjs';
import {ui} from './state.mjs';

async function finishCreator() {
  $('creator-status').textContent = '';
  $('creator-status').classList.remove('error');
  if (!ui.current.character) {
    if (!ui.creatorChoice.classId) return;
    if (!(await command('/api/character', {classId: ui.creatorChoice.classId}))?.ok) return;
  }
  if (!ui.current.appearance) {
    if (ui.creatorChoice.gender === null) return;
    if (!(await command('/api/appearance', {gender: ui.creatorChoice.gender}))?.ok) return;
  }
  if (!ui.current.identity?.name) {
    const input = $('identity-name');
    if (!input.reportValidity()) return;
    const r = await command('/api/identity', {name: input.value.trim()});
    if (!r?.ok) {
      $('creator-status').textContent = r?.message ?? 'That name could not be used.';
      $('creator-status').classList.add('error');
      return;
    }
    chat(`Welcome to Odyssey, ${ui.current.identity.name}! Type /help for commands.`, 15);
  }
  canvas.focus();
}

export {finishCreator};

// Called from lower parts of the client through calls (client/calls.mjs).
Object.assign(calls, {finishCreator});
