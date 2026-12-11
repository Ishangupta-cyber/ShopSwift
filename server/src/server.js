import mongoose from 'mongoose';
import { env } from './config/env.js';
import { connectDB } from './config/db.js';
import { closeRedis, connectRedis } from './config/redis.js';
import { closeQueues } from './queues/index.js';
import { closeSocket, initSocket } from './realtime/socket.js';
import { syncActiveSales } from './services/flashSale.service.js';
import app from './app.js';

async function start() {
  await connectDB();
  await connectRedis(); // never fatal: the API works without the cache

  // make sure running flash sales are in Redis (e.g. after a Redis restart)
  try {
    const n = await syncActiveSales();
    if (n) console.log(`Loaded ${n} active flash sale(s) into Redis`);
  } catch (err) {
    console.warn('Could not sync flash sales:', err.message);
  }

  const server = app.listen({ port: env.port, backlog: 2048 }, () => {
    console.log(`ShopSwift API running on port ${env.port} (${env.nodeEnv})`);
  });
  // keep idle connections open longer than the load balancer's idle timeout (Nginx/ALB
  // default 60s), so a traffic spike reuses connections instead of opening new ones at once
  server.keepAliveTimeout = 65 * 1000;
  server.headersTimeout = 66 * 1000;
  initSocket(server);

  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down gracefully...`);
    server.close(async () => {
      await Promise.allSettled([
        closeSocket(),
        mongoose.connection.close(),
        closeRedis(),
        closeQueues(),
      ]);
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
