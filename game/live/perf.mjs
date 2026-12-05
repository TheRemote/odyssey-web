// Server performance tracing: what the event loop was doing when the game froze.
//  - busy(label): names the work starting now (requests, ticks, saves, route searches).
//  - timed(label, fn): runs fn and records it when it takes longer than SLOW_MS.
//  - a stall monitor (every 50 ms) records any freeze of the event loop over STALL_MS with the
//    label of the work that was running, and logs the larger ones.
// The newest records are kept in memory (the inspector's dashboard shows them).
import {performance} from 'node:perf_hooks';

const IDLE = 'between tasks (garbage collection or a timer)';
const SLOW_MS = 40,
  STALL_MS = 100,
  LOG_MS = 250,
  KEEP = 200;

export class PerfTrace {
  constructor({log = (...a) => console.warn(...a), now = () => performance.now()} = {}) {
    this.log = log;
    this.now = now;
    this.label = IDLE;
    this.since = now();
    this.records = [];
    this.totals = new Map();
    this.timer = null;
  }
  busy(label) {
    this.label = label;
    this.since = this.now();
  }
  // Work finished: a stall from now on is not that work's (a request's label would otherwise stay).
  idle() {
    this.busy(IDLE);
  }
  record(kind, label, ms) {
    this.records.unshift({at: Date.now(), kind, label, ms: Math.round(ms)});
    if (this.records.length > KEEP) this.records.length = KEEP;
    const t = this.totals.get(label) ?? {count: 0, total: 0, max: 0};
    t.count++;
    t.total += ms;
    t.max = Math.max(t.max, ms);
    this.totals.set(label, t);
    if (ms >= LOG_MS)
      this.log(
        `[perf] ${new Date().toISOString()} ${kind === 'stall' ? 'Event loop stalled' : 'Slow'} ${Math.round(ms)} ms: ${label}`,
      );
  }
  timed(label, fn) {
    const previous = this.label,
      start = this.now();
    this.busy(label);
    try {
      return fn();
    } finally {
      const ms = this.now() - start;
      if (ms >= SLOW_MS) this.record('slow', label, ms);
      this.label = previous;
    }
  }
  start() {
    if (this.timer) return;
    let last = this.now();
    this.timer = setInterval(() => {
      const now = this.now(),
        lag = now - last - 50;
      last = now;
      if (lag >= STALL_MS) this.record('stall', this.label, lag);
    }, 50);
    this.timer.unref?.();
  }
  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }
  // The newest records and, per label, how often and how slow (worst first).
  report() {
    return {
      recent: this.records.slice(0, 60),
      worst: [...this.totals]
        .map(([label, t]) => ({
          label,
          count: t.count,
          avg: Math.round(t.total / t.count),
          max: Math.round(t.max),
        }))
        .sort((a, b) => b.max - a.max)
        .slice(0, 30),
    };
  }
}
