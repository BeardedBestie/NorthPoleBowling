/**
 * In-memory sliding-window rate limiter. Each key may pass `limit` times per
 * `windowMs`. State lives in this server instance only, which is enough to stop
 * one client from hammering an endpoint.
 */
export function createRateLimiter({ limit, windowMs, maxKeys = 5000 }) {
  const hits = new Map();

  function prune(now) {
    for (const [key, times] of hits) {
      if (times.length === 0 || now - times[times.length - 1] >= windowMs) hits.delete(key);
    }
    // Still over the cap after dropping idle keys: drop the oldest keys first
    for (const key of hits.keys()) {
      if (hits.size <= maxKeys) break;
      hits.delete(key);
    }
  }

  return {
    /** Records an attempt and returns whether it is within the limit. */
    allow(key, now = Date.now()) {
      if (hits.size >= maxKeys) prune(now);

      const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
      if (recent.length >= limit) {
        hits.set(key, recent);
        return false;
      }
      recent.push(now);
      hits.set(key, recent);
      return true;
    },
    get size() {
      return hits.size;
    }
  };
}
