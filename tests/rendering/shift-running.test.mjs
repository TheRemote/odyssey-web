import test from 'node:test';
import assert from 'node:assert/strict';
import {bindMovementInput} from '../../public/movement-input.mjs';
function fixture() {
  const doc = new EventTarget(),
    win = new EventTarget(),
    calls = [];
  doc.hidden = false;
  doc.activeElement = null;
  const input = bindMovementInput(doc, win, (direction, options) => calls.push({direction, options}));
  const send = (type, key, extra = {}) =>
    doc.dispatchEvent(Object.assign(new Event(type, {cancelable: true}), {key, code: key, ...extra}));
  return {doc, win, input, calls, send};
}
test('Shift held before direction is carried through each polled movement request', () => {
  const f = fixture();
  f.send('keydown', 'Shift', {code: 'ShiftLeft', shiftKey: true});
  f.send('keydown', 'ArrowDown', {shiftKey: true});
  f.input.poll();
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[0].direction, 'down');
  assert.equal(f.calls[0].options?.running, true);
  assert.equal(f.calls[1].options?.running, true);
  f.input.dispose();
});

test('pressing and releasing Shift while direction stays held changes subsequent steps only', () => {
  const f = fixture();
  f.send('keydown', 'ArrowDown');
  assert.equal(f.calls.at(-1).options.running, false);
  f.send('keydown', 'Shift', {code: 'ShiftLeft', shiftKey: true});
  f.input.poll();
  assert.equal(f.calls.at(-1).options.running, true);
  f.send('keyup', 'Shift', {code: 'ShiftLeft', shiftKey: false});
  f.input.poll();
  assert.equal(f.calls.at(-1).options.running, false);
  f.input.dispose();
});
test('Shift state survives releasing an alias and is cleared on blur', () => {
  const f = fixture();
  f.send('keydown', 'W', {code: 'KeyW', shiftKey: true});
  f.send('keydown', 'ArrowUp', {shiftKey: true});
  f.send('keyup', 'W', {code: 'KeyW', shiftKey: true});
  f.input.poll();
  assert.equal(f.calls.at(-1).options.running, true);
  f.win.dispatchEvent(new Event('blur'));
  f.send('keydown', 'ArrowDown');
  assert.equal(f.calls.at(-1).options.running, false);
  f.input.dispose();
});
