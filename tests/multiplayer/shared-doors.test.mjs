import test from 'node:test';
import assert from 'node:assert/strict';
import {SharedDoors} from '../../game/world/doors.mjs';

function makeDoors() {
  return new SharedDoors({now: () => 1000});
}

function makeMap(att = 4, mapId = 5) {
  const tiles = Array(144)
    .fill(null)
    .map((_, i) => ({x: i % 12, y: Math.floor(i / 12), att: 0, att2: 0, attData: [0, 0, 0, 0]}));
  tiles[5 * 12 + 5] = {x: 5, y: 5, att, att2: 0, attData: [0, 0, 0, 0]};
  return {id: mapId, tiles};
}

test('shared ordinary doors: opened by one player is open for all on same map', async () => {
  const doors = makeDoors();
  const sessionA = {state: {mapId: 5, x: 4, y: 5, direction: 1}};
  const sessionB = {state: {mapId: 5, x: 4, y: 5, direction: 1}};
  const map = makeMap(4);
  const resultA = doors.tryOpenOrdinary(sessionA, map, 5, 5);
  assert.equal(resultA.ok, true);
  const resultB = doors.tryOpenOrdinary(sessionB, map, 5, 5);
  assert.equal(resultB.ok, true, 'B sees door already open');
  const openA = doors.listOpen(sessionA.state.mapId);
  const openB = doors.listOpen(sessionB.state.mapId);
  assert.equal(openA.length, 1);
  assert.equal(openB.length, 1);
  assert.equal(openA[0].key, '5:5:5');
  assert.equal(openB[0].key, '5:5:5');
});

test('shared key doors: opened by one player with key is open for all on same map', async () => {
  const doors = makeDoors();
  const sessionA = {state: {mapId: 5, x: 4, y: 5, direction: 1}};
  const sessionB = {state: {mapId: 5, x: 4, y: 5, direction: 1}};
  const map = makeMap(3);
  map.tiles[5 * 12 + 5].attData = [44, 0, 0, 0]; // Key 44
  const resultA = doors.tryOpenKey(sessionA, map, 5, 5, 44);
  assert.equal(resultA.ok, true);
  const resultB = doors.tryOpenKey(sessionB, map, 5, 5, 44);
  assert.equal(resultB.ok, true, 'B sees door already open');
  const openA = doors.listOpen(sessionA.state.mapId);
  assert.equal(openA.length, 1);
  assert.ok(openA.some(d => d.key === '5:5:5' && d.type === 'key'));
});

test('shared doors: capacity limit 10 per map is shared', async () => {
  const doors = makeDoors();
  const session = {state: {mapId: 5, x: 0, y: 0, direction: 3}};
  const map = {
    id: 5,
    tiles: Array(144)
      .fill(null)
      .map((_, i) => ({x: i % 12, y: Math.floor(i / 12), att: 4, att2: 0, attData: [0, 0, 0, 0]})),
  };
  for (let i = 0; i < 10; i++) {
    session.state.x = i % 12;
    session.state.y = Math.floor(i / 12);
    const r = doors.tryOpenOrdinary(session, map, session.state.x, session.state.y);
    assert.equal(r.ok, true, i);
  }
  session.state.x = 10;
  session.state.y = 10;
  const r = doors.tryOpenOrdinary(session, map, 10, 10);
  assert.equal(r.ok, false, '11th door fails');
  assert.equal(r.message, 'All ten native door slots are occupied.');
});

test('shared doors: separate maps have independent door capacity', async () => {
  const doors = makeDoors();
  const session = {state: {mapId: 5, x: 0, y: 0, direction: 3}};
  const map5 = {
    id: 5,
    tiles: Array(144)
      .fill(null)
      .map((_, i) => ({x: i % 12, y: Math.floor(i / 12), att: 4, att2: 0, attData: [0, 0, 0, 0]})),
  };
  const map6 = {
    id: 6,
    tiles: Array(144)
      .fill(null)
      .map((_, i) => ({x: i % 12, y: Math.floor(i / 12), att: 4, att2: 0, attData: [0, 0, 0, 0]})),
  };
  for (let i = 0; i < 10; i++) {
    session.state.x = i % 12;
    session.state.y = Math.floor(i / 12);
    session.state.mapId = 5;
    doors.tryOpenOrdinary(session, map5, session.state.x, session.state.y);
  }
  for (let i = 0; i < 10; i++) {
    session.state.x = i % 12;
    session.state.y = Math.floor(i / 12);
    session.state.mapId = 6;
    doors.tryOpenOrdinary(session, map6, session.state.x, session.state.y);
  }
  session.state.x = 10;
  session.state.y = 10;
  session.state.mapId = 5;
  assert.equal(doors.tryOpenOrdinary(session, map5, 10, 10).ok, false, 'map5 full');
  session.state.mapId = 6;
  assert.equal(doors.tryOpenOrdinary(session, map6, 10, 10).ok, false, 'map6 full');
  // But opening on map5 shouldn't affect map6 capacity
  const open5 = doors.listOpen(5);
  const open6 = doors.listOpen(6);
  assert.equal(open5.length, 10);
  assert.equal(open6.length, 10);
});

test('shared doors: expiry removes door for all sessions', async () => {
  let now = 1000;
  const doors = new SharedDoors({now: () => now});
  const sessionA = {state: {mapId: 5, x: 4, y: 5, direction: 1}};
  const sessionB = {state: {mapId: 5, x: 4, y: 5, direction: 1}};
  const map = makeMap(4);
  doors.tryOpenOrdinary(sessionA, map, 5, 5);
  assert.equal(doors.listOpen(5).length, 1);
  now += 15000; // past 10 second expiry
  assert.equal(doors.listOpen(5).length, 0, 'expired door removed for all');
});

test('shared doors: key door requires correct key item', async () => {
  const doors = makeDoors();
  const session = {state: {mapId: 5, x: 4, y: 5, direction: 1}};
  const map = makeMap(3);
  map.tiles[5 * 12 + 5].attData = [99, 0, 0, 0]; // Wrong key
  const result = doors.tryOpenKey(session, map, 5, 5, 44);
  assert.equal(result.ok, false);
  assert.equal(result.message, 'This key does not fit a closed door directly ahead.');
});

test('shared doors: events stream for open/close', async () => {
  let now = 1000;
  const doors = new SharedDoors({now: () => now});
  const session = {state: {mapId: 5, x: 4, y: 5, direction: 1}};
  const map = makeMap(4);
  let events = [];
  doors.onEvent(e => events.push(e));
  doors.tryOpenOrdinary(session, map, 5, 5);
  assert.ok(events.some(e => e.type === 'door.open' && e.kind === 'ordinary' && e.key === '5:5:5'));
  // Fast-forward past expiry - close event emitted on next cleanExpired
  now = 20000;
  doors.cleanExpired();
  assert.ok(events.some(e => e.type === 'door.close' && e.kind === 'ordinary' && e.key === '5:5:5'));
});

test('shared doors: map reset clears doors on that map only', async () => {
  const worldListeners = [];
  const world = {onEvent: l => worldListeners.push(l), _emit: e => worldListeners.forEach(l => l(e))};
  const doors = new SharedDoors({now: () => 1000, world});
  const session = {state: {mapId: 5, x: 4, y: 5, direction: 1}};
  const map5 = makeMap(4, 5);
  const map6 = makeMap(4, 6);
  doors.tryOpenOrdinary(session, map5, 5, 5);
  const session2 = {state: {mapId: 6, x: 4, y: 5, direction: 1}};
  doors.tryOpenOrdinary(session2, map6, 5, 5);
  assert.equal(doors.listOpen(5).length, 1);
  assert.equal(doors.listOpen(6).length, 1);
  // Simulate map 5 reset via world event
  world._emit({type: 'map.reset', mapId: 5});
  assert.equal(doors.listOpen(5).length, 0, 'map5 doors cleared');
  assert.equal(doors.listOpen(6).length, 1, 'map6 doors preserved');
});
