import test from 'node:test';
import assert from 'node:assert/strict';
import {CharacterIdentity} from '../../game/players/identity.mjs';

test('source ValidName permits digit-leading names, spaces and underscores; VB Trim removes only ASCII spaces', () => {
  const identity = new CharacterIdentity();
  for (const name of ['123', 'Red Fox', '_Fox', 'A  B', 'A'.repeat(15)])
    assert.equal(identity.normalize(name), name);
  assert.equal(identity.normalize('  Red Fox  '), 'Red Fox');
  for (const name of [
    null,
    {},
    1,
    '',
    '  ',
    'Ab',
    'A'.repeat(16),
    'Red-Fox',
    '<Fox>',
    'Fóx',
    '\tFox',
    'Fox\n',
    '\u00a0Fox',
  ])
    assert.equal(identity.normalize(name), null, String(name));
});

test('live guild name reservations are case-insensitive without imposing creation rules on script-assigned names', () => {
  const identity = new CharacterIdentity(),
    s = {character: {classId: 1}, inventory: {items: []}};
  const before = structuredClone(s);
  assert.equal(identity.choose(s, 'Blue Guard', {guilds: [{name: 'bLuE gUaRd'}]}).ok, false);
  assert.deepEqual(s, before);
  assert.equal(identity.choose(s, 'Red Fox').ok, true);
  assert.equal(identity.validStored({}), true);
  assert.equal(identity.validStored({name: 'Script:display'}), true);
  for (const name of [null, 123, {}, 'a'.repeat(4097)]) assert.equal(identity.validStored({name}), false);
});
