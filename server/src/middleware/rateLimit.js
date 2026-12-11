import { env } from '../config/env.js';
import { getRedis } from '../config/redis.js';

/*
 * Sliding-window rate limiter backed by a Redis sorted set.
 *
 * Each request is a member scored by its timestamp. One Lua script (atomic, a single
 * round trip) removes entries older than the window, counts the rest and adds the new
 * request only if it is under the limit. Time comes from Redis TIME, so every API
 * instance shares one clock and one counter. Unlike a fixed window, this cannot be
 * gamed by sending 2x the limit around a window boundary.
 */
const SLIDING_WINDOW_LUA = `
local key    = KEYS[1]
local window = tonumber(ARGV[1])
local limit  = tonumber(ARGV[2])
local t      = redis.call('TIME')
local now    = t[1] * 1000 + math.floor(t[2] / 1000)

redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
local count = redis.call('ZCARD', key)

if count < limit then
  redis.call('ZADD', key, now, now .. '-' .. ARGV[3])
  redis.call('PEXPIRE', key, window)
  return {1, limit - count - 1, window}
end

local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
return {0, 0, tonumber(oldest[2]) + window - now}
`;

function ensureCommand(redis) {
  if (!redis.slidingWindow) {
    redis.defineCommand('slidingWindow', { numberOfKeys: 1, lua: SLIDING_WINDOW_LUA });
  }
}

let warned = false;

/**
 * @param {object} opts
 * @param {string} opts.name      namespace, e.g. 'login'
 * @param {number} opts.windowSec window length in seconds
 * @param {number} opts.max       max requests per window
 * @param {(req) => string} [opts.key] identity to limit (default: client IP)
 * @param {string} [opts.message]
 */
export function rateLimit({ name, windowSec, max, key = (req) => req.ip, message }) {
  const windowMs = windowSec * 1000;

  return async (req, res, next) => {
    if (!env.rateLimit.enabled) return next();

    const redis = getRedis();
    if (!redis) {
      // fail open: a cache/limiter outage must not take the whole API down
      if (!warned) console.warn('Rate limiter disabled: Redis unavailable');
      warned = true;
      return next();
    }
    warned = false;

    let allowed, remaining, resetMs;
    try {
      ensureCommand(redis);
      [allowed, remaining, resetMs] = await redis.slidingWindow(
        `ratelimit:${name}:${key(req)}`,
        windowMs,
        max,
        Math.random().toString(36).slice(2, 10)
      );
    } catch (err) {
      console.warn('Rate limiter error, allowing request:', err.message);
      return next();
    }

    const resetSec = Math.ceil(resetMs / 1000);
    res.set({
      'RateLimit-Limit': String(max),
      'RateLimit-Remaining': String(remaining),
      'RateLimit-Reset': String(resetSec),
    });

    if (allowed === 1) return next();

    res.set('Retry-After', String(resetSec));
    res.status(429).json({
      success: false,
      message: message || `Too many requests. Try again in ${resetSec}s.`,
    });
  };
}

/* ---------- policies used by the routes ---------- */

// every API call, per IP
export const apiLimiter = rateLimit({ name: 'api', windowSec: 60, max: 300 });

// brute-force protection: per IP + email, so one attacker can't lock out other users
export const loginLimiter = rateLimit({
  name: 'login',
  windowSec: 15 * 60,
  max: 10,
  key: (req) => `${req.ip}:${String(req.body?.email || '').toLowerCase()}`,
  message: 'Too many login attempts. Please try again later.',
});

// sign-up spam protection, per IP
export const registerLimiter = rateLimit({
  name: 'register',
  windowSec: 60 * 60,
  max: 5,
  message: 'Too many accounts created from this IP. Please try again later.',
});

// one-click demo logins, per IP
export const demoLimiter = rateLimit({
  name: 'demo',
  windowSec: 15 * 60,
  max: 30,
  message: 'Too many demo logins from this network. Please try again later.',
});

// checkout abuse, per user (runs after protect)
export const orderLimiter = rateLimit({
  name: 'orders',
  windowSec: 60,
  max: 10,
  key: (req) => req.user._id.toString(),
  message: 'Too many orders in a short time. Please slow down.',
});
