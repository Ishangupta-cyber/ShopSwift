import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { verifyAccessToken } from '../utils/tokens.js';

export async function protect(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw ApiError.unauthorized();

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    throw ApiError.unauthorized('Access token invalid or expired');
  }

  const user = await User.findById(payload.sub);
  if (!user) throw ApiError.unauthorized('User no longer exists');

  req.user = user;
  next();
}

/**
 * Stateless auth for hot paths (flash-sale claims): trusts the signed JWT and skips the
 * MongoDB user lookup, so a burst of buyers costs zero database queries until Redis has
 * picked the winners. Trade-off: a user deleted within the access token's lifetime
 * (15 min) could still claim. Acceptable for this route; protect() is used everywhere else.
 */
export function protectStateless(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw ApiError.unauthorized();
  try {
    const payload = verifyAccessToken(token);
    req.user = { _id: new mongoose.Types.ObjectId(payload.sub), role: payload.role };
  } catch {
    throw ApiError.unauthorized('Access token invalid or expired');
  }
  next();
}

/** Attaches req.user when a valid token is sent, but never blocks the request. */
export async function optionalAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    try {
      const payload = verifyAccessToken(header.slice(7));
      req.user = await User.findById(payload.sub);
    } catch {
      // ignore invalid tokens on public routes
    }
  }
  next();
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function adminOnly(req, _res, next) {
  if (req.user?.role !== 'admin') throw ApiError.forbidden('Admin access required');
  // the public demo admin can look at everything but change nothing
  if (req.user.isDemo && !SAFE_METHODS.has(req.method)) {
    throw ApiError.forbidden('The demo admin is read-only: changes are disabled in demo mode.');
  }
  next();
}
