// Small in-memory TTL cache with single-flight loading.
// One process = one cache. To run several instances behind a load balancer, swap this for a
// shared store (Redis etc.) with the same get/set/wrap interface; nothing else needs to change.
export function createCache({ max = 200, ttlMs = 120_000, now = () => Date.now() } = {}) {
  const map = new Map();
  const inflight = new Map();
  const get = (k) => {
    const e = map.get(k);
    if (!e) return undefined;
    if (e.exp <= now()) { map.delete(k); return undefined; }
    map.delete(k); map.set(k, e); // refresh LRU position
    return e.v;
  };
  const set = (k, v, ttl = ttlMs) => {
    map.delete(k);
    map.set(k, { v, exp: now() + ttl });
    while (map.size > max) map.delete(map.keys().next().value);
  };
  return {
    get, set,
    delete: (k) => map.delete(k),
    clear: () => map.clear(),
    size: () => map.size,
    async wrap(k, fn, ttl) {
      const hit = get(k);
      if (hit !== undefined) return hit;
      if (inflight.has(k)) return inflight.get(k);
      const p = (async () => { const v = await fn(); set(k, v, ttl); return v; })().finally(() => inflight.delete(k));
      inflight.set(k, p);
      return p;
    },
  };
}
