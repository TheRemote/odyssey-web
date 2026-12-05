// CheckKeys polls held direction flags (modOdyssey.bas:1258-1359).
// DOM events maintain flags; OS key-repeat timing never schedules steps.
// The arrows always move; bindings() adds the player's own keys (W, A, S, D unless changed).
const ARROWS = {arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right'};
const DEFAULT_KEYS = {...ARROWS, w: 'up', s: 'down', a: 'left', d: 'right'};
const priority = ['up', 'down', 'left', 'right'];
const control = target => !!target?.closest?.('input, select, textarea, button, [contenteditable]');
export function bindMovementInput(doc, win, move, bindings = () => DEFAULT_KEYS) {
  const held = new Map();
  let shift = false;
  const clear = () => {
    held.clear();
    shift = false;
  };
  const poll = () => {
    if (doc.hidden || control(doc.activeElement)) {
      clear();
      return;
    }
    const direction = priority.find(d => [...held.values()].includes(d));
    if (direction) move(direction, {running: shift});
  };
  const down = e => {
    // CheckKeys polls Ctrl (attack) and the arrows independently: holding Ctrl must
    // not drop held directions. Alt/Meta combinations are browser shortcuts.
    if (e.metaKey || e.altKey) {
      clear();
      return;
    }
    if (e.key === 'Control') return;
    if (e.ctrlKey && !e.key?.startsWith('Arrow')) return;
    if (control(e.target) || control(doc.activeElement) || doc.hidden) return;
    shift = !!e.shiftKey || e.key === 'Shift';
    const direction = {...bindings(), ...ARROWS}[e.key?.toLowerCase()];
    if (!direction) return;
    e.preventDefault();
    if (e.repeat) return;
    held.set(e.code || e.key.toLowerCase(), direction);
    poll();
  };
  const up = e => {
    held.delete(e.code || e.key?.toLowerCase());
    shift = !!e.shiftKey;
  };
  const focus = () => {
    if (control(doc.activeElement)) clear();
  };
  const visibility = () => {
    if (doc.hidden) clear();
  };
  const listeners = [
    [doc, 'keydown', down],
    [doc, 'keyup', up],
    [doc, 'focusin', focus],
    [doc, 'visibilitychange', visibility],
    [win, 'blur', clear],
  ];
  for (const [target, event, fn] of listeners) target.addEventListener(event, fn);
  return Object.freeze({
    poll,
    clear,
    dispose() {
      clear();
      for (const [target, event, fn] of listeners) target.removeEventListener(event, fn);
    },
  });
}
