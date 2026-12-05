// Original map music (DirectXClient/modMusic.bas PlayMidi): mus<N>.mid rendered to
// Opus, recorded from Windows' own MIDI synth by tools/record_music_windows.py.
// PlayMidi stops the current song before starting another and ignores a request
// for the song already playing; music 0 stops it.
//
// Changing song fades the previous one out (FADE_OUT ms) before the next starts,
// with a short fade-in, instead of cutting it off. Two audio elements take turns:
// the next song starts downloading while the previous one fades. Only one ever
// plays at a time, so an old track can never keep playing in the background.
// Fades are timed with setInterval, not animation frames, so they also finish in
// a background tab.
export const FADE_OUT = 700,
  FADE_IN = 400;
const STEP = 30;
const source = number => `/music/mus${number}.opus`; // Opus, recorded from Windows' MIDI synth
export class MapMusic {
  constructor({
    now = () => performance.now(),
    every = (f, ms) => setInterval(f, ms),
    cancel = id => clearInterval(id),
    create = () => new Audio(),
  } = {}) {
    this.number = 0;
    this.volume = 0.6;
    this.now = now;
    this.every = every;
    this.cancel = cancel;
    const make = () => {
      if (typeof Audio !== 'function' && create === undefined) return null;
      try {
        const a = create();
        a.loop = true;
        a.preload = 'auto';
        a.volume = 0;
        return a;
      } catch {
        return null;
      }
    };
    this.players = [make(), make()].filter(Boolean);
    this.current = this.players[0] ?? null; // the element playing (or last played)
    this.fade = null; // {from, to, startedAt, duration, element, then}
    this.timer = null;
  }
  // 0–1, from the Options music slider.
  setVolume(volume) {
    this.volume = Math.max(0, Math.min(1, volume));
    if (!this.fade && this.current && this.number) this.current.volume = this.volume;
  }
  play(number) {
    if (!this.current) return;
    if (!number) {
      this.stop();
      return;
    }
    if (number === this.number) {
      // Browsers start audio only after a user gesture; callers retry on input.
      if (this.current.paused && !this.fade) this.start(this.current);
      return;
    }
    this.number = number;
    const previous = this.current,
      next = this.players.find(p => p !== previous) ?? previous;
    if (next !== previous) {
      next.src = source(number);
      next.volume = 0;
    } // starts downloading now
    const begin = () => {
      if (next === previous) {
        previous.src = source(number);
      }
      this.current = next;
      this.start(next, true);
    };
    if (previous.paused || !previous.src || previous.volume === 0) {
      previous.pause();
      begin();
      return;
    }
    this.fadeTo(previous, 0, FADE_OUT, () => {
      previous.pause();
      if (next !== previous) previous.removeAttribute('src');
      begin();
    });
  }
  stop() {
    this.number = 0;
    const a = this.current;
    if (!a) return;
    const clear = () => {
      a.pause();
      a.removeAttribute('src');
      a.load?.();
    };
    if (a.paused || !a.src) {
      this.cancelFade();
      clear();
      return;
    }
    this.fadeTo(a, 0, FADE_OUT, clear);
  }
  start(element, fadeIn = false) {
    element.volume = fadeIn ? 0 : this.volume;
    const played = element.play?.();
    if (played?.catch) played.catch(() => {});
    if (fadeIn) this.fadeTo(element, this.volume, FADE_IN, null, true);
  }
  // Ramp an element's volume to `to` over `duration` ms, then run `then`.
  // dynamic: ramp toward the current slider volume (it may change mid-fade).
  fadeTo(element, to, duration, then, dynamic = false) {
    this.cancelFade();
    const fade = {element, from: element.volume, to, startedAt: this.now(), duration, then, dynamic};
    this.fade = fade;
    const tick = () => {
      if (this.fade !== fade) return;
      const t = Math.min(1, (this.now() - fade.startedAt) / fade.duration),
        target = fade.dynamic ? this.volume : fade.to;
      element.volume = Math.max(0, Math.min(1, fade.from + (target - fade.from) * t));
      if (t >= 1) {
        this.cancelFade();
        fade.then?.();
      }
    };
    this.timer = this.every(tick, STEP);
    tick();
  }
  cancelFade() {
    if (this.timer !== null) this.cancel(this.timer);
    this.timer = null;
    this.fade = null;
  }
}
