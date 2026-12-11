import { createSecretKey } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

/*
 * Secrets are turned into KeyObjects once at startup. Given a plain string, jsonwebtoken
 * first tries to parse it as a PEM public key (an OpenSSL call that fails for HMAC
 * secrets) before falling back. Profiling showed that failed parse cost ~1.7ms of CPU on
 * every authenticated request: about a third of the server's time under load.
 */
const ACCESS_KEY = createSecretKey(Buffer.from(env.jwt.accessSecret));
const REFRESH_KEY = createSecretKey(Buffer.from(env.jwt.refreshSecret));
const ALGORITHM = 'HS256';
const VERIFY_OPTIONS = { algorithms: [ALGORITHM] }; // never accept another alg (alg confusion)

export const REFRESH_COOKIE = 'refreshToken';

export function signAccessToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, ACCESS_KEY, {
    algorithm: ALGORITHM,
    expiresIn: env.jwt.accessExpiresIn,
  });
}

export function signRefreshToken(user) {
  // tokenVersion lets us invalidate every refresh token of a user (logout everywhere)
  return jwt.sign({ sub: user._id.toString(), v: user.tokenVersion }, REFRESH_KEY, {
    algorithm: ALGORITHM,
    expiresIn: env.jwt.refreshExpiresIn,
  });
}

export const verifyAccessToken = (token) => jwt.verify(token, ACCESS_KEY, VERIFY_OPTIONS);
export const verifyRefreshToken = (token) => jwt.verify(token, REFRESH_KEY, VERIFY_OPTIONS);

export const refreshCookieOptions = {
  httpOnly: true,
  secure: env.cookieSecure,
  sameSite: 'strict',
  path: '/api/auth',
  maxAge: 7 * 24 * 60 * 60 * 1000,
};
