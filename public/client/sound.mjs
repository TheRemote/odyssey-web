// The browser client's sound (original WAVs) (split from public/app.mjs; app.mjs wires the page).
import {dustTile, groundKind} from '../fx.mjs';
import {prefs, stepMarks} from '../app.mjs';
import {tileAt} from '../world-map.mjs';
import {ui} from './state.mjs';
import {water} from './viewport.mjs';

// The original WAVs (modSound.bas PlayWav), each fetched and decoded once and then played
// from memory, so a burst of hits starts at once and makes no new audio element per
// sound. The audio context can start only after the player's first key or click.
// Without Web Audio, or if a sound won't decode, an <audio> element plays it instead.
const sounds = {},
  soundBuffers = new Map();

let audioContext = null;

function audio() {
  if (audioContext !== null) return audioContext || null;
  try {
    const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    audioContext = Context ? new Context() : false;
  } catch {
    audioContext = false;
  }
  // The sounds are fetched when the page is idle (not competing with the art and map at start).
  if (audioContext)
    (globalThis.requestIdleCallback ?? (f => setTimeout(f, 1500)))(() => {
      for (let n = 1; n <= 9; n++) soundBuffer(n);
    });
  return audioContext || null;
}

// The original client's greeting, "Welcome to Odyssey Classic" (sound 7, PlayWav 7 as it
// started): played once a page load on entering the game; a browser that won't play sound
// before the player has clicked or pressed a key gets it on the first one.
let welcomed = false;

function welcomeVoice() {
  if (welcomed) return;
  welcomed = true;
  const ctx = audio();
  if (ctx && ctx.state === 'suspended') {
    const go = () => {
      removeEventListener('pointerdown', go, true);
      removeEventListener('keydown', go, true);
      playSound(7);
    };
    addEventListener('pointerdown', go, true);
    addEventListener('keydown', go, true);
    return;
  }
  playSound(7);
}

function soundBuffer(n) {
  if (!soundBuffers.has(n))
    soundBuffers.set(
      n,
      fetch(`/sounds/sound${n}.wav`)
        .then(r => {
          if (!r.ok) throw new Error(r.status);
          return r.arrayBuffer();
        })
        .then(b => audioContext.decodeAudioData(b))
        .catch(() => null),
    );
  return soundBuffers.get(n);
}

function playElement(n, volume) {
  try {
    const a = (sounds[n] ??= new Audio(`/sounds/sound${n}.wav`)).cloneNode();
    a.volume = volume;
    a.play().catch(() => {});
  } catch {}
}

// at: {dx, dy} in tiles from you: the sound comes from there (left/right, ahead/behind, fainter
// with distance; Web Audio's HRTF panner). Without Web Audio, positioned sounds are not played.
let positional = [];

function playSound(n, at = null) {
  const volume = Math.min(1, prefs.soundVolume / 100);
  if (!(volume > 0)) return;
  const context = audio();
  if (!context) {
    if (!at) playElement(n, volume);
    return;
  }
  if (context.state === 'suspended') context.resume().catch(() => {});
  soundBuffer(n).then(buffer => {
    if (!buffer) {
      if (!at) playElement(n, volume);
      return;
    }
    const source = context.createBufferSource(),
      gain = context.createGain();
    source.buffer = buffer;
    gain.gain.value = volume;
    let out = gain;
    // Other players' sounds: plain left/right panning (HRTF, a head model per sound, was heavy with
    // a crowd walking), at most 6 in half a second (more is a blur anyway).
    if (at) {
      const t = performance.now();
      positional = positional.filter(x => t - x < 500);
      if (positional.length >= 6) return;
      positional.push(t);
      try {
        const p = context.createPanner();
        p.panningModel = 'equalpower';
        p.distanceModel = 'linear';
        p.refDistance = 1;
        p.maxDistance = 14;
        p.rolloffFactor = 1;
        // The screen is the ground seen from above: right is +x, up the screen is ahead (-z).
        if (p.positionX) {
          p.positionX.value = at.dx;
          p.positionY.value = 0;
          p.positionZ.value = at.dy;
        } else p.setPosition(at.dx, 0, at.dy);
        gain.connect(p);
        out = p;
      } catch {}
    }
    source.connect(gain);
    out.connect(context.destination);
    source.start();
  });
}

// Footsteps (DirectXClient modOdyssey.bas: sound 4 once a tile while walking): yours from the
// middle, other players' from where they are (a web-port addition).
const stepAt = new Map();

// Where a step lands: a ripple on water underfoot (the shimmer's mask), dust on sand and dirt paths.
const SANDY = t => [30, 75, 1395, 1396, 1397, 1401, 1402, 1404].includes(t.ground);

function stepMark(x, y) {
  if (!prefs.fx?.steps || !ui.current) return;
  const t = tileAt(ui.current.map, x, y);
  if (!t) return;
  // The step is marked where it pushed off: the tile left, at the feet (figures stand 16 px up).
  const now = performance.now(),
    px = x * 32 + 16,
    py = y * 32 + 14;
  if (water.wetAt(t, 16, 14)) {
    stepMarks.add('ripple', px, py, now);
    return;
  }
  // Sand anywhere on it; a path piece only where its middle is path (not grass beside a corner).
  if (dustTile(t) && (SANDY(t) || groundKind(water.feetColour(t)) === 'dust'))
    stepMarks.add('dust', px, py, now);
}

function footsteps(state, players, mapId) {
  if (!prefs.footsteps) return;
  // moved: the tile just left (a step to a neighbour on the same map), or null.
  const moved = (id, x, y, m) => {
    const last = stepAt.get(id);
    stepAt.set(id, {x, y, m});
    return last && last.m === m && Math.max(Math.abs(last.x - x), Math.abs(last.y - y)) === 1 ? last : null;
  };
  {
    const from = moved('self', state.x, state.y, mapId);
    if (from && state.hp > 0) {
      playSound(4);
      stepMark(from.x, from.y);
    }
  }
  for (const p of players ?? []) {
    if (p.dead || p.status === 25) continue;
    const dx = p.x - state.x,
      dy = p.y - state.y;
    const from = moved(p.id, p.x, p.y, mapId);
    if (from && Math.hypot(dx, dy) < 14) {
      playSound(4, {dx, dy});
      stepMark(from.x, from.y);
    }
  }
}

export {audio, footsteps, playSound, welcomeVoice};
