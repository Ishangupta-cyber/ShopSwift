import { Redis } from 'ioredis';
import { env } from './env.js';

let client = null;
let lastState = null;
let closing = false;

function logState(state, detail = '') {
  if (state === lastState || closing) return; // avoid log spam while reconnecting
  lastState = state;
  if (state === 'ready') console.log('Redis connected');
  else console.warn(`Redis ${state}${detail ? `: ${detail}` : ''}. Serving without cache.`);
}

/**
 * Connects to Redis if REDIS_URL is set. The app never depends on Redis being up:
 * when it is down, getRedis() returns null and requests go straight to MongoDB.
 */
export async function connectRedis() {
  if (!env.redis.url || !env.cache.enabled) {
    console.log('Redis cache disabled');
    return null;
  }

  client = new Redis(env.redis.url, {
    lazyConnect: true,
    enableOfflineQueue: false, // fail fast instead of queueing commands while down
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    retryStrategy: (attempt) => Math.min(attempt * 500, 5000), // keep trying in background
  });

  client.on('ready', () => logState('ready'));
  client.on('error', (err) => logState('unavailable', err.message || err.code));
  client.on('end', () => logState('disconnected'));

  try {
    await client.connect();
  } catch {
    // already logged by the error handler; retryStrategy keeps reconnecting
  }
  return client;
}

/** Returns the client only when it can serve commands right now. */
export const getRedis = () => (client?.status === 'ready' ? client : null);

export const redisStatus = () => (client ? client.status : 'disabled');

export async function closeRedis() {
  if (!client) return;
  closing = true;
  try {
    await client.quit();
  } catch {
    client.disconnect();
  }
}
