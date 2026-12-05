import test from 'node:test';
import assert from 'node:assert/strict';
import {SharedGuilds} from '../../game/guilds/state.mjs';

function makeGuilds() {
  return new SharedGuilds();
}

test('shared guilds: guild creation and retrieval by id', async () => {
  const guilds = makeGuilds();
  const created = guilds.create({id: 1, name: 'Test Guild', sprite: 10, bank: 1000});
  assert.equal(created.ok, true);
  const retrieved = guilds.get(1);
  assert.equal(retrieved.id, 1);
  assert.equal(retrieved.name, 'Test Guild');
  assert.equal(retrieved.sprite, 10);
  assert.equal(retrieved.bank, 1000);
  assert.deepEqual(retrieved.members, {});
  assert.deepEqual(retrieved.declarations, []);
});

test('shared guilds: bank operations persist and are visible globally', async () => {
  const guilds = makeGuilds();
  guilds.create({id: 2, name: 'Bank Guild', sprite: 11, bank: 500});
  const set = guilds.setBank(2, 1500);
  assert.equal(set.ok, true);
  const retrieved = guilds.get(2);
  assert.equal(retrieved.bank, 1500);
  // Second retrieval sees same bank
  const retrieved2 = guilds.get(2);
  assert.equal(retrieved2.bank, 1500);
});

test('shared guilds: member management with slot assignment', async () => {
  const guilds = makeGuilds();
  guilds.create({id: 3, name: 'Member Guild', sprite: 12, bank: 0});
  const add = guilds.addMember(3, {name: 'Player1', classId: 1, level: 10});
  assert.equal(add.ok, true);
  assert.equal(add.slot, 1);
  const add2 = guilds.addMember(3, {name: 'Player2', classId: 2, level: 15});
  assert.equal(add2.slot, 2);
  const retrieved = guilds.get(3);
  assert.equal(Object.keys(retrieved.members).length, 2);
  assert.equal(retrieved.members[1].name, 'Player1');
  assert.equal(retrieved.members[2].name, 'Player2');
  const remove = guilds.removeMember(3, 1);
  assert.equal(remove.ok, true);
  const retrieved2 = guilds.get(3);
  assert.equal(Object.keys(retrieved2.members).length, 1);
  assert.equal(retrieved2.members[2].name, 'Player2');
});

test('shared guilds: declarations (war/peace) tracked per guild', async () => {
  const guilds = makeGuilds();
  guilds.create({id: 4, name: 'War Guild', sprite: 13, bank: 0});
  guilds.create({id: 5, name: 'Peace Guild', sprite: 14, bank: 0});
  const declare = guilds.declare(4, 5, 1); // type 1 = war
  assert.equal(declare.ok, true);
  const retrieved = guilds.get(4);
  assert.equal(retrieved.declarations.length, 1);
  assert.equal(retrieved.declarations[0].guild, 5);
  assert.equal(retrieved.declarations[0].type, 1);
  const declare2 = guilds.declare(4, 5, 2); // type 2 = peace - should replace
  assert.equal(declare2.ok, true);
  const retrieved2 = guilds.get(4);
  assert.equal(retrieved2.declarations.length, 1);
  assert.equal(retrieved2.declarations[0].type, 2);
});

test('shared guilds: validation rejects invalid data', async () => {
  const guilds = makeGuilds();
  assert.equal(guilds.create({id: 6}).ok, false, 'missing name fails');
  assert.equal(guilds.create({id: 7, name: '', sprite: 1, bank: 0}).ok, false, 'empty name fails');
  assert.equal(guilds.create({id: 8, name: 'Test', sprite: -1, bank: 0}).ok, false, 'negative sprite fails');
  // Bank uses signed 32-bit; negative is valid per original game
  assert.equal(guilds.create({id: 9, name: 'Test', sprite: 1, bank: -100}).ok, true, 'negative bank allowed');
  assert.equal(guilds.setBank(999, 100).ok, false, 'nonexistent guild fails');
  assert.equal(
    guilds.addMember(999, {name: 'X', classId: 1, level: 1}).ok,
    false,
    'nonexistent guild add member fails',
  );
});

test('shared guilds: serialization round-trip preserves all state', async () => {
  const guilds = makeGuilds();
  guilds.create({id: 10, name: 'Persist Guild', sprite: 15, bank: 2500});
  guilds.create({id: 11, name: 'Target Guild', sprite: 16, bank: 0}); // needed for declaration
  guilds.setBank(10, 3000);
  guilds.addMember(10, {name: 'P1', classId: 1, level: 20});
  guilds.addMember(10, {name: 'P2', classId: 3, level: 25});
  guilds.declare(10, 11, 1);
  const data = guilds.serialize();
  const guilds2 = new SharedGuilds();
  guilds2.deserialize(data);
  const retrieved = guilds2.get(10);
  assert.equal(retrieved.id, 10);
  assert.equal(retrieved.name, 'Persist Guild');
  assert.equal(retrieved.sprite, 15);
  assert.equal(retrieved.bank, 3000);
  assert.equal(Object.keys(retrieved.members).length, 2);
  assert.equal(retrieved.members[1].name, 'P1');
  assert.equal(retrieved.members[2].name, 'P2');
  assert.equal(retrieved.declarations.length, 1);
  assert.equal(retrieved.declarations[0].guild, 11);
  assert.equal(retrieved.declarations[0].type, 1);
});
