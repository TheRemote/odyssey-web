import test from 'node:test';
import assert from 'node:assert/strict';
import {TellHistory, formatTell} from '../../public/chat.mjs';
const message = (id, text = 'hello') => ({
  id,
  text,
  direction: 'incoming',
  sender: {id: 1, name: 'Red Fox'},
  recipient: {id: 2, name: 'Blue Fox'},
});

test('private tell history deduplicates, bounds memory, and clears on account switches/logout', () => {
  const history = new TellHistory();
  history.receive([message('one')], 'owner-a');
  history.receive([message('one')], 'owner-a');
  assert.equal(history.items.length, 1);
  history.receive([], 'owner-a');
  assert.equal(history.items.length, 1, 'ordinary world events retain only browser-local history');
  for (let i = 0; i < 110; i++) history.receive([message(String(i))], 'owner-a');
  assert.equal(history.items.length, 100);
  history.receive([message('new', 'other account')], 'owner-b');
  assert.equal(history.items.length, 1);
  assert.equal(history.items[0].text, 'other account');
  history.receive([], null);
  assert.equal(history.items.length, 0);
});

test('tell formatting uses public names and literal text, not HTML or account identity', () => {
  const incoming = message('one', '<img src=x onerror=alert(1)>');
  assert.equal(formatTell(incoming), 'Red Fox tells you, "<img src=x onerror=alert(1)>"');
  assert.equal(
    formatTell({...incoming, direction: 'outgoing'}),
    'You tell Blue Fox, "<img src=x onerror=alert(1)>"',
  );
});
