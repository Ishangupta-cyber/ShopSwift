import { getRedis } from '../config/redis.js';

/*
 * Cache-aside helpers.
 *
 * Invalidation uses a version number per namespace: keys look like
 * "products:v7:list:{...}". A write runs INCR on "cache:version:products", so every
 * old key becomes unreachable at once (and expires through its TTL). This avoids
 * KEYS/SCAN over the keyspace and works across many API instances.
 */

const inFlight = new Map();

const versionKey = (ns) => `cache:version:${ns}`;

async function getVersion(redis, ns) {
  return (await redis.get(versionKey(ns))) ?? '0';
}

/** Adds up to 10% random jitter so keys written together don't all expire together. */
const withJitter = (ttl) => ttl + Math.floor(Math.random() * Math.max(1, ttl * 0.1));

/** Builds a stable key from an object, regardless of property order. */
export function keyFrom(obj) {
  return Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort()
    .map((k) => `${k}=${obj[k]}`)
    .join('&');
}

/**
 * Returns { value, status } where status is HIT, MISS or BYPASS (Redis unavailable).
 * Concurrent misses for the same key share one loader call (no cache stampede).
 */
export async function cached(ns, key, ttlSeconds, loader) {
  const redis = getRedis();
  if (!redis) return { value: await loader(), status: 'BYPASS' };

  let fullKey;
  try {
    fullKey = `${ns}:v${await getVersion(redis, ns)}:${key}`;
    const hit = await redis.get(fullKey);
    if (hit !== null) return { value: JSON.parse(hit), status: 'HIT' };
  } catch {
    return { value: await loader(), status: 'BYPASS' };
  }

  if (!inFlight.has(fullKey)) {
    const promise = (async () => {
      const value = await loader();
      // awaited so the in-flight entry is only cleared once the key exists in Redis
      await redis.set(fullKey, JSON.stringify(value), 'EX', withJitter(ttlSeconds)).catch(() => {});
      return value;
    })().finally(() => inFlight.delete(fullKey));
    inFlight.set(fullKey, promise);
  }
  return { value: await inFlight.get(fullKey), status: 'MISS' };
}

/** Invalidates every cached entry in a namespace. Never throws. */
export async function invalidate(ns) {
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.incr(versionKey(ns));
  } catch (err) {
    console.warn(`Cache invalidation failed for "${ns}" (entries expire via TTL):`, err.message);
  }
}
