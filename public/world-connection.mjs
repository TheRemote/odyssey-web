import {reduceWorldEvents} from './world-protocol.mjs';
import {expandMap} from './world-map.mjs';
// Commands carry intent/commit receipts. Only the stream updates renderer state.
export class WorldConnection {
  // ticket(sessionId): a one-time stream ticket (POST /api/stream-ticket), so the session token
  // never appears in the stream's address. With it the connection reconnects by itself after
  // an error, with a fresh ticket each time (the browser's own retry would reuse a spent one).
  constructor({
    loadMap,
    accept,
    status = () => {},
    open = url => new EventSource(url),
    recover = null,
    ackTimeout = 5000,
    ticket = null,
    later = (f, ms) => setTimeout(f, ms),
  }) {
    Object.assign(this, {loadMap, accept, status, open, recover, ackTimeout, ticket, later});
    this.failures = 0;
    this.maps = new Map();
    this.revision = -1;
    this.epoch = null;
    this.wire = {};
    this.queue = Promise.resolve();
    this.source = null;
    this.sequence = 0;
    this.generation = 0;
    this.results = new Map();
    this.waiters = new Map();
  }
  enqueue(work) {
    const task = this.queue.then(work);
    this.queue = task.catch(() => {});
    return task;
  }
  async apply(data) {
    if (data.worldEpoch === this.epoch && data.revision <= this.revision) return false;
    const ref = data.mapRef;
    if (!ref || data.state?.mapId !== ref.id) throw new Error('Invalid authoritative map reference.');
    const key = `${ref.id}:${ref.version}`;
    // World maps arrive compactly (12x12 chunks of packed tiles; docs/world-merge.md)
    // and are expanded once per version.
    const valid = raw =>
      raw?.id === ref.id &&
      Number.isInteger(raw.width) &&
      Number.isInteger(raw.height) &&
      raw.width % 12 === 0 &&
      raw.height % 12 === 0 &&
      Array.isArray(raw.chunks);
    if (!this.maps.has(key))
      this.maps.set(
        key,
        this.loadMap(ref)
          .then(raw => {
            if (!valid(raw)) throw new Error('Invalid map content.');
            return expandMap(raw);
          })
          .catch(error => {
            this.maps.delete(key);
            throw error;
          }),
      );
    const map = await this.maps.get(key);
    // Kept as is: the reducer copies a section before changing it, and the page does not change
    // what it is given (a deep copy of the whole state on every batch was a large share of a
    // crowd's work).
    this.accept({...data, map});
    this.wire = data;
    this.epoch = data.worldEpoch;
    this.revision = data.revision;
    this.status('connected');
    return true;
  }
  snapshot(data) {
    return this.enqueue(() => this.apply(data));
  }
  event(event, generation = this.generation) {
    return this.enqueue(async () => {
      if (generation !== this.generation) return;
      if (event.snapshot) {
        await this.apply({...event.snapshot, revision: event.revision});
        this.sequence = event.sequence;
        return;
      }
      if (event.sequence <= this.sequence) return;
      if (event.sequence !== this.sequence + 1) {
        await this.resynchronize();
        return;
      }
      if (event.revision > this.revision) {
        const value = reduceWorldEvents(this.wire, event.events);
        await this.apply({...value, revision: event.revision});
      }
      this.sequence = event.sequence;
      for (const result of event.events.filter(e => e.type === 'command.result')) {
        const key = `${this.epoch}:${result.id}`;
        this.results.set(key, result);
        for (const waiter of this.waiters.get(key) ?? []) {
          clearTimeout(waiter.timer);
          waiter.resolve(result);
        }
        this.waiters.delete(key);
        while (this.results.size > 128) this.results.delete(this.results.keys().next().value);
      }
    });
  }
  async resynchronize() {
    if (!this.recover) throw new Error('World event sequence gap; reconnect to resynchronize.');
    if (this.recovery) return this.recovery;
    this.status('reconnecting');
    this.recovery = (async () => {
      const value = await this.recover(this.sessionId ?? this.wire.sessionId);
      await this.apply(value);
      if (this.source) this.connect(this.sessionId);
      return value;
    })();
    try {
      return await this.recovery;
    } finally {
      this.recovery = null;
    }
  }
  async ack(receipt) {
    if (
      receipt.type !== 'ack' ||
      !Number.isInteger(receipt.commandId) ||
      !Number.isInteger(receipt.revision) ||
      receipt.worldEpoch !== this.epoch
    )
      throw new Error('Invalid or restarted command receipt; reconnect to synchronize.');
    const key = `${receipt.worldEpoch}:${receipt.commandId}`;
    let result;
    try {
      result =
        this.results.get(key) ??
        (await new Promise((resolve, reject) => {
          const waiter = {resolve, reject, timer: null};
          const waiting = this.waiters.get(key) ?? [];
          waiting.push(waiter);
          this.waiters.set(key, waiting);
          waiter.timer = setTimeout(() => {
            this.waiters.set(
              key,
              waiting.filter(w => w !== waiter),
            );
            if (!this.waiters.get(key)?.length) this.waiters.delete(key);
            reject(new Error('Committed result did not arrive; reconnect to synchronize.'));
          }, this.ackTimeout);
        }));
    } catch (error) {
      if (!this.recover) throw error;
      const state = await this.enqueue(() => this.resynchronize());
      if (state.worldEpoch === receipt.worldEpoch && state.revision < receipt.revision)
        throw new Error('Recovery has not reached the committed command.');
      return {
        ...receipt,
        recovered: true,
        message: 'Connection interrupted; committed state recovered without repeating the action.',
      };
    }
    return {...receipt, ...result, type: 'ack'};
  }
  connect(sessionId) {
    this.source?.close();
    this.source = null;
    this.sessionId = sessionId;
    this.sequence = 0;
    const generation = ++this.generation;
    // The first connection of a page load asks for the greeting (who is online, MOTD):
    // a refresh resumes the session without rejoining the game. Automatic reconnects don't.
    const greet = !this.greeted;
    this.greeted = true;
    const query = greet ? '&greet=1' : '';
    this.status('connecting');
    // The stream is opened with a one-time ticket (never the session in the address, which would
    // end up in proxy logs).
    if (!this.ticket) throw new Error('WorldConnection needs a ticket function to connect.');
    Promise.resolve()
      .then(() => this.ticket(sessionId))
      .then(
        ticket => {
          if (generation === this.generation)
            this.attach(`/api/events?ticket=${encodeURIComponent(ticket)}${query}`, generation);
        },
        error => {
          if (generation !== this.generation) return;
          if ([401, 403, 404].includes(error?.status)) {
            this.close();
            this.status('logged-out', error.message);
            return;
          }
          this.status('reconnecting');
          this.retry(generation);
        },
      );
  }
  attach(url, generation) {
    const source = this.open(url);
    this.source = source;
    for (const type of ['snapshot', 'events'])
      source.addEventListener(type, event => {
        if (this.source !== source) return;
        this.failures = 0;
        this.event(JSON.parse(event.data), generation).catch(error => this.status('error', error.message));
      });
    source.addEventListener('auth-expired', event => {
      if (this.source !== source) return;
      this.close();
      this.status('logged-out', JSON.parse(event.data).message);
    });
    source.addEventListener('world-error', event => {
      if (this.source === source) this.status('error', JSON.parse(event.data).message);
    });
    source.onerror = () => {
      if (this.source !== source) return;
      this.status('reconnecting');
      if (this.ticket) {
        source.close();
        this.source = null;
        this.retry(generation);
      }
    };
  }
  // Try again after 1, 2, 4, then 8 s.
  retry(generation) {
    const delay = 1000 * 2 ** Math.min(this.failures++, 3);
    this.later(() => {
      if (generation === this.generation && this.sessionId && !this.source) this.connect(this.sessionId);
    }, delay);
  }
  close() {
    this.source?.close();
    this.source = null;
    this.generation++;
  }
}
