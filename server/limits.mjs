// Request budgets (token buckets): each key may make `burst` requests at once and `perSecond`
// on average after that. Keys idle for a minute are forgotten once there are many.
export class RateLimit {
  constructor({burst, perSecond, now = Date.now}) {
    Object.assign(this, {burst, perSecond, now, buckets: new Map()});
  }
  // Spends one request for `key`; false when its budget is used up.
  take(key) {
    const now = this.now(),
      b = this.buckets.get(key) ?? {tokens: this.burst, at: now};
    b.tokens = Math.min(this.burst, b.tokens + ((now - b.at) / 1000) * this.perSecond);
    b.at = now;
    this.buckets.set(key, b);
    if (this.buckets.size > 4096)
      for (const [k, v] of this.buckets) if (now - v.at > 60000) this.buckets.delete(k);
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }
}
