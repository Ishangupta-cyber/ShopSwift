import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import {
  REFRESH_COOKIE,
  refreshCookieOptions,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../utils/tokens.js';

function sendAuth(res, user, status = 200) {
  res.cookie(REFRESH_COOKIE, signRefreshToken(user), refreshCookieOptions);
  res.status(status).json({ success: true, user, accessToken: signAccessToken(user) });
}

export async function register(req, res) {
  const { name, email, password } = req.body;
  if (await User.exists({ email })) throw ApiError.conflict('Email is already registered');
  const user = await User.create({ name, email, password });
  sendAuth(res, user, 201);
}

export async function login(req, res) {
  const { email, password } = req.body;
  const user = await User.findOne({ email }).select('+password');
  if (!user || !(await user.comparePassword(password))) {
    throw ApiError.unauthorized('Invalid email or password');
  }
  sendAuth(res, user);
}

export async function refresh(req, res) {
  const token = req.cookies?.[REFRESH_COOKIE];
  if (!token) throw ApiError.unauthorized('No refresh token');

  let payload;
  try {
    payload = verifyRefreshToken(token);
  } catch {
    throw ApiError.unauthorized('Refresh token invalid or expired');
  }

  const user = await User.findById(payload.sub);
  if (!user || user.tokenVersion !== payload.v) {
    throw ApiError.unauthorized('Refresh token revoked');
  }
  sendAuth(res, user); // rotate refresh token
}

export async function logout(_req, res) {
  res.clearCookie(REFRESH_COOKIE, { ...refreshCookieOptions, maxAge: undefined });
  res.json({ success: true, message: 'Logged out' });
}

export async function logoutAll(req, res) {
  // would sign out every visitor currently sharing the demo account
  if (req.user.isDemo) throw ApiError.forbidden('Not available for demo accounts');
  await User.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } });
  res.clearCookie(REFRESH_COOKIE, { ...refreshCookieOptions, maxAge: undefined });
  res.json({ success: true, message: 'Logged out from all devices' });
}

export async function me(req, res) {
  res.json({ success: true, user: req.user });
}

const DEMO_ACCOUNTS = {
  shopper: { email: 'demo-shopper@shopswift.dev', name: 'Demo Shopper', role: 'user' },
  admin: { email: 'demo-admin@shopswift.dev', name: 'Demo Admin', role: 'admin' },
};

export function demoConfig(_req, res) {
  res.json({ success: true, enabled: env.demo.enabled, roles: Object.keys(DEMO_ACCOUNTS) });
}

/**
 * One-click login into a shared demo account, so visitors (e.g. recruiters) can explore
 * without signing up. Accounts are created on first use with a random password nobody
 * knows, so they can only be entered through this endpoint.
 */
export async function demoLogin(req, res) {
  if (!env.demo.enabled) throw ApiError.notFound('Demo mode is not enabled');
  const account = DEMO_ACCOUNTS[req.body.role];

  let user = await User.findOne({ email: account.email });
  if (!user) {
    try {
      user = await User.create({
        ...account,
        password: crypto.randomBytes(24).toString('hex'),
        isDemo: true,
      });
    } catch (err) {
      if (err.code !== 11000) throw err;
      user = await User.findOne({ email: account.email }); // created by a concurrent request
    }
  }
  sendAuth(res, user);
}
