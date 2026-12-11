import mongoose from 'mongoose';
import { env } from './config/env.js';
import { connectDB } from './config/db.js';
import { closeRedis, connectRedis } from './config/redis.js';
import { closeEmailQueue } from './queues/emailQueue.js';
import app from './app.js';

async function start() {
  await connectDB();
  await connectRedis(); // never fatal: the API works without the cache

  const server = app.listen(env.port, () => {
    console.log(`ShopSwift API running on port ${env.port} (${env.nodeEnv})`);
  });

  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down gracefully...`);
    server.close(async () => {
      await Promise.allSettled([mongoose.connection.close(), closeRedis(), closeEmailQueue()]);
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
