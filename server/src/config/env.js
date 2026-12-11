import dotenv from 'dotenv';

dotenv.config({ quiet: true });

const required = ['MONGO_URI', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  console.error(`Missing required env vars: ${missing.join(', ')}`);
  process.exit(1);
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGO_URI,
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  // Secure cookies need HTTPS; defaults to on in production, override with COOKIE_SECURE
  cookieSecure: process.env.COOKIE_SECURE
    ? process.env.COOKIE_SECURE === 'true'
    : process.env.NODE_ENV === 'production',
  redis: {
    url: process.env.REDIS_URL, // optional: without it the API runs without a cache
  },
  cache: {
    enabled: process.env.CACHE_ENABLED !== 'false',
    ttlSeconds: Number(process.env.CACHE_TTL_SECONDS) || 60,
  },
  email: {
    smtpUrl: process.env.SMTP_URL, // optional: without it emails are logged instead of sent
    from: process.env.EMAIL_FROM || 'ShopSwift <no-reply@shopswift.dev>',
  },
  // one-click demo accounts for visitors (shopper + read-only admin)
  demo: {
    enabled: process.env.DEMO_MODE === 'true',
  },
  rateLimit: {
    // set to false only for local load tests (all traffic comes from one IP)
    enabled: process.env.RATE_LIMIT_ENABLED !== 'false',
  },
  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET,
    refreshSecret: process.env.JWT_REFRESH_SECRET,
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  },
};
