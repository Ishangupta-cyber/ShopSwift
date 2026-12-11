import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';
import os from 'node:os';
import { env } from './config/env.js';
import { redisStatus } from './config/redis.js';
import { errorHandler, notFound } from './middleware/error.js';
import { apiLimiter } from './middleware/rateLimit.js';
import adminRoutes from './routes/admin.routes.js';
import authRoutes from './routes/auth.routes.js';
import cartRoutes from './routes/cart.routes.js';
import flashSaleRoutes from './routes/flashSale.routes.js';
import orderRoutes from './routes/order.routes.js';
import productRoutes from './routes/product.routes.js';

const app = express();

app.set('trust proxy', 1); // will sit behind Nginx
app.use(helmet());
app.use(cors({ origin: env.clientUrl, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
if (!env.isProd) app.use(morgan('dev'));

/*
 * Health check used by Docker and Nginx. Returns 503 when MongoDB is down, so the
 * instance is marked unhealthy and taken out of rotation. Redis being down only
 * degrades the API (no cache / rate limiting), so it still reports 200.
 */
app.get('/api/health', (_req, res) => {
  const dbUp = mongoose.connection.readyState === 1;
  res.status(dbUp ? 200 : 503).json({
    status: dbUp ? 'ok' : 'unavailable',
    instance: os.hostname(), // container id: shows which replica answered
    uptime: Math.round(process.uptime()),
    db: dbUp ? 'connected' : 'disconnected',
    redis: redisStatus(),
  });
});

// after /health, so load balancer health checks are never rate limited
app.use('/api', apiLimiter);

app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/flash-sales', flashSaleRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
