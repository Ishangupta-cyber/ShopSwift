import { env } from '../config/env.js';

/** Turns REDIS_URL into ioredis options for BullMQ (which manages its own connections). */
export function redisOptionsFromUrl(url = env.redis.url) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port) || 6379,
    username: u.username || undefined,
    password: u.password ? decodeURIComponent(u.password) : undefined,
    db: Number(u.pathname.slice(1)) || 0,
    ...(u.protocol === 'rediss:' && { tls: {} }),
  };
}

export const QUEUE_NAMES = {
  emails: 'emails',
  flashSales: 'flash-sales',
};
