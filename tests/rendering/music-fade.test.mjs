// Map music changes fade the previous song out before the next one starts
// (public/music.mjs), and the music route streams byte ranges.
import test from 'node:test';
import assert from 'node:assert/strict';
import {MapMusic, FADE_OUT, FADE_IN} from '../../public/music.mjs';

function rig() {
  let t = 0;
  const timers = new Map();
  let id = 0;
  const make = () => ({
    src: '',
    volume: 1,
    paused: true,
    loop: false,
    preload: '',
    play() {
      this.paused = false;
      return Promise.resolve();
    },
    pause() {
      this.paused = true;
    },
    removeAttribute(k) {
      if (k === 'src') this.src = '';
    },
    load() {},
  });
  const music = new MapMusic({
    now: () => t,
    every: (f, ms) => {
      timers.set(++id, f);
      return id;
    },
    cancel: i => timers.delete(i),
    create: make,
  });
  const advance = ms => {
    for (let s = 0; s < ms; s += 10) {
      t += 10;
      for (const f of [...timers.values()]) f();
    }
  };
  return {music, advance, players: music.players};
}

test('the previous song fades out, then the next fades in; only one plays at a time', () => {
  const {music, advance, players} = rig();
  music.setVolume(0.8);
  music.play(2);
  advance(FADE_IN + 20);
  const a = players.find(p => !p.paused),
    b = players.find(p => p !== a);
  assert.match(a.src, /mus2\.opus/);
  assert.equal(a.paused, false);
  assert.equal(a.volume, 0.8);
  music.play(18);
  assert.match(b.src, /mus18\.opus/, 'the next song starts downloading at once');
  assert.equal(b.paused, true, 'but waits for the fade');
  advance(FADE_OUT / 2);
  assert.ok(a.volume > 0.2 && a.volume < 0.6, `halfway through the fade-out: ${a.volume}`);
  assert.equal(b.paused, true);
  advance(FADE_OUT / 2 + 20);
  assert.equal(a.paused, true, 'the old song stopped after fading out');
  assert.equal(b.paused, false, 'the new song plays');
  assert.ok(b.volume < 0.8, 'and fades in');
  advance(FADE_IN + 20);
  assert.equal(b.volume, 0.8);
});

test('a zone with no music fades the song out; changing again mid-fade goes to the latest song', () => {
  const {music, advance, players} = rig();
  music.play(2);
  advance(FADE_IN + 20);
  music.play(5);
  advance(FADE_OUT / 3);
  music.play(7);
  advance(FADE_OUT + FADE_IN + 40);
  const playing = players.filter(p => !p.paused);
  assert.equal(playing.length, 1);
  assert.match(playing[0].src, /mus7\.opus/);
  music.play(0);
  advance(FADE_OUT + 20);
  assert.ok(
    players.every(p => p.paused),
    'silence',
  );
});
