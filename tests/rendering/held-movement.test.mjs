import test from 'node:test';
import assert from 'node:assert/strict';
import {bindMovementInput} from '../../public/movement-input.mjs';
import {createMotion, canStartMove} from '../../public/animation.mjs';
const event = (type, key, extra = {}) =>
  Object.assign(new Event(type, {cancelable: true}), {key, code: key, ...extra});
function fixture(move) {
  const doc = new EventTarget(),
    win = new EventTarget();
  doc.hidden = false;
  doc.activeElement = null;
  const input = bindMovementInput(doc, win, move);
  return {
    doc,
    win,
    input,
    down: (key, extra) => doc.dispatchEvent(event('keydown', key, extra)),
    up: (key, extra) => doc.dispatchEvent(event('keyup', key, extra)),
  };
}

test('a single held key starts consecutive full tile walks without any OS repeat event', () => {
  let now = 0,
    presentation = {},
    actor = {mapId: 1, x: 5, y: 5};
  const calls = [];
  const f = fixture(direction => {
    if (!canStartMove(presentation, now)) return;
    calls.push({now, direction});
    const next = {...actor, y: actor.y + 1};
    presentation = {motion: createMotion(actor, next, now)};
    actor = next;
  });
  f.down('ArrowDown');
  for (now = 16; now <= 1300; now += 16) f.input.poll();
  assert.deepEqual(
    calls.map(c => c.now),
    [0, 416, 832, 1248],
  );
  f.up('ArrowDown');
  for (; now <= 2000; now += 16) f.input.poll();
  assert.equal(calls.length, 4);
  f.input.dispose();
});

test('OS repeats do not issue extra immediate moves; physical aliases release independently', () => {
  const calls = [],
    f = fixture(d => calls.push(d));
  f.down('w', {code: 'KeyW'});
  assert.deepEqual(calls, ['up']);
  f.down('w', {code: 'KeyW', repeat: true});
  assert.equal(calls.length, 1);
  f.down('ArrowUp');
  f.up('w', {code: 'KeyW'});
  f.input.poll();
  assert.equal(calls.at(-1), 'up');
  f.up('ArrowUp');
  const n = calls.length;
  f.input.poll();
  assert.equal(calls.length, n);
  f.input.dispose();
});
test('simultaneous keys retain source up/down/left/right priority and released direction falls back', () => {
  const calls = [],
    f = fixture(d => calls.push(d));
  for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp']) f.down(key);
  for (const [key, expected] of [
    ['ArrowUp', 'down'],
    ['ArrowDown', 'left'],
    ['ArrowLeft', 'right'],
  ]) {
    f.up(key);
    f.input.poll();
    assert.equal(calls.at(-1), expected);
  }
  f.input.dispose();
});
test('keyup while a mutation is in flight leaves no invisible movement backlog', () => {
  let busy = true;
  const calls = [],
    f = fixture(d => {
      if (!busy) calls.push(d);
    });
  f.down('ArrowDown');
  for (let i = 0; i < 100; i++) f.input.poll();
  f.up('ArrowDown');
  busy = false;
  f.input.poll();
  assert.deepEqual(calls, []);
  f.down('ArrowDown');
  assert.deepEqual(calls, ['down']);
  f.input.dispose();
});
test('blur, hidden tab, editing focus and shortcuts clear held input instead of sticking', () => {
  const calls = [],
    f = fixture(d => calls.push(d));
  for (const clear of [
    () => f.win.dispatchEvent(new Event('blur')),
    () => {
      f.doc.hidden = true;
      f.doc.dispatchEvent(new Event('visibilitychange'));
      f.doc.hidden = false;
    },
    () => {
      f.doc.activeElement = {closest: () => ({})};
      f.doc.dispatchEvent(new Event('focusin'));
      f.doc.activeElement = null;
    },
    () => f.down('Alt', {altKey: true}),
  ]) {
    f.down('ArrowDown');
    clear();
    const n = calls.length;
    f.down('ArrowDown', {repeat: true});
    f.input.poll();
    assert.equal(calls.length, n);
  }
  f.doc.activeElement = {closest: () => ({})};
  const n = calls.length;
  f.down('ArrowDown');
  f.input.poll();
  assert.equal(calls.length, n);
  f.doc.activeElement = null;
  f.input.dispose();
  f.down('ArrowDown');
  f.input.poll();
  assert.equal(calls.length, n);
});

test('holding Ctrl to attack keeps the held direction walking, as CheckKeys polls both', () => {
  const calls = [],
    f = fixture(d => calls.push(d));
  f.down('ArrowRight');
  const n = calls.length;
  f.down('Control', {ctrlKey: true});
  f.input.poll();
  assert.ok(calls.length > n, 'still moving after Ctrl');
  assert.equal(calls.at(-1), 'right');
  f.down('ArrowUp', {ctrlKey: true});
  f.input.poll();
  assert.ok(calls.includes('up'), 'arrows still register while Ctrl is held');
});
