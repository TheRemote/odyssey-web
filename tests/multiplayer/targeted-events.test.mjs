import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {LiveServer} from '../../game/live/live-server.mjs';

function fixture() {
  let view = {
    sessionId: 'private-test-only',
    worldEpoch: 'test-world',
    self: 1,
    mapRef: {id: 5, version: 'a'},
    state: {mapId: 5, x: 5, y: 5, direction: 1, hp: 20, maxHp: 20},
    players: [],
    combat: {
      supported: true,
      message: 'Source',
      monsters: [{instanceId: '5:1', x: 2, y: 3, direction: 1, hp: 40, maxHp: 40, sprite: 3}],
    },
    inventory: {capacity: 20, level: 1, items: []},
    groundItems: [],
    ordinaryDoors: [],
    unlockedDoors: [],
    character: null,
    appearance: null,
    shop: null,
    bank: null,
    repair: null,
    spells: null,
    death: null,
    projectileEffect: null,
    persistence: 'memory',
  };
  const session = {state: view.state},
    output = [];
  const res = Object.assign(new EventEmitter(), {
    writeHead() {},
    flushHeaders() {},
    write(text) {
      if (text.startsWith('event:')) output.push(JSON.parse(text.split('\ndata: ')[1]));
    },
    end() {},
    writableLength: 0,
  });
  const live = new LiveServer({
    session: () => session,
    view: () => view,
    advance() {},
    onError: e => {
      throw e;
    },
  });
  live.open('private-test-only', {}, res);
  return {
    live,
    output,
    get view() {
      return view;
    },
    set view(value) {
      view = value;
    },
  };
}

test('movement and monster damage publish named field events, never replacement actor/HUD views', () => {
  const f = fixture();
  assert.ok(f.output[0].snapshot, 'initial connection is an explicit full synchronization');
  f.view = structuredClone(f.view);
  f.view.state.y = 6;
  f.view.combat.monsters[0].hp = 35;
  f.live.revision++;
  f.live.publish(
    'private-test-only',
    {ok: true, event: 'hit', damage: 5, actorEvent: 'player-hit-monster'},
    null,
    7,
  );
  const update = f.output.at(-1);
  assert.ok(Array.isArray(update.events));
  assert.deepEqual(
    update.events.find(e => e.type === 'player.move'),
    {type: 'player.move', id: 1, changes: {y: 6}},
  );
  assert.deepEqual(
    update.events.find(e => e.type === 'monster.update'),
    {type: 'monster.update', id: '5:1', changes: {hp: 35}},
  );
  assert.equal(
    update.events.some(e => e.type.startsWith('inventory.') || e.type.startsWith('character.')),
    false,
  );
  assert.ok(update.events.some(e => e.type === 'command.result' && e.id === 7));
  assert.equal(Object.hasOwn(update, 'patch'), false);
  assert.equal(Object.hasOwn(update, 'snapshot'), false);
  assert.equal(JSON.stringify(update).includes('private-test-only'), false);
  const count = f.output.length;
  f.live.publish();
  assert.equal(f.output.length, count, 'unchanged world sends nothing');
});
