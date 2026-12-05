// The browser client's character creation (split from public/app.mjs; app.mjs wires the page).
import {$, canvas, creatorChoice} from '../app.mjs';
import {chat} from './chat-log.mjs';
import {command} from './commands.mjs';
import {ui} from './state.mjs';

async function finishCreator() {
  $('creator-status').textContent = '';
  $('creator-status').classList.remove('error');
  if (!ui.current.character) {
    if (!creatorChoice.classId) return;
    if (!(await command('/api/character', {classId: creatorChoice.classId}))?.ok) return;
  }
  if (!ui.current.appearance) {
    if (creatorChoice.gender === null) return;
    if (!(await command('/api/appearance', {gender: creatorChoice.gender}))?.ok) return;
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
