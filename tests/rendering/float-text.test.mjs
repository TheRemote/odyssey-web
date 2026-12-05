import test from 'node:test';
import assert from 'node:assert/strict';
import {FloatTexts} from '../../public/float-text.mjs';
test('opcode112 client length quirk, QB colors, position, rising38 frames, map clear and20 slots', () => {
  const f = new FloatTexts(),
    effect = {mapId: 678, x: 4, y: 5, text: '20', color: 10};
  f.accept([effect, {...effect, text: '6'}], 678, 100);
  assert.deepEqual(f.sample(100), [{text: '20', color: '#00ff00', big: false, age: 0, x: 144, y: 128}]);
  assert.equal(f.sample(100 + 26 * 37)[0].y, 91);
  assert.deepEqual(f.sample(100 + 26 * 38), []);
  f.accept(Array(22).fill(effect), 678, 2000);
  assert.equal(f.sample(2000).length, 20);
  f.accept([], 1, 2001);
  assert.deepEqual(f.sample(2001), []);
  f.accept(
    [
      {...effect, mapId: 1},
      {...effect, x: -1},
      {...effect, color: 20},
    ],
    678,
    3000,
  );
  /* world maps: any tile x>=0 is on the map */ assert.deepEqual(f.sample(3000), []);
});
test('float text draws actual colored text with a dark outline through canvas API', () => {
  const f = new FloatTexts();
  f.accept([{mapId: 1, x: 5, y: 5, text: '20', color: 10}], 1, 100);
  const calls = [];
  const ctx = {
    save() {},
    restore() {},
    strokeText(...a) {
      calls.push({stroke: this.strokeStyle, args: a});
    },
    fillText(...a) {
      calls.push({color: this.fillStyle, args: a});
    },
  };
  f.draw(ctx, 100);
  assert.deepEqual(calls, [
    {stroke: 'rgba(0,0,0,0.85)', args: ['20', 176, 128, 96]},
    {color: '#00ff00', args: ['20', 176, 128, 96]},
  ]);
});
