import mongoose from 'mongoose';
import { env } from './config/env.js';
import { connectDB } from './config/db.js';
import { closeRedis, connectRedis } from './config/redis.js';
import { closeQueues } from './queues/index.js';
import { closeSocket, initSocket } from './realtime/socket.js';
import { syncActiveSales } from './services/flashSale.service.js';
import app from './app.js';

// Docker sends SIGKILL 10s after SIGTERM: finish well before that
const SHUTDOWN_TIMEOUT_MS = 8000;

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

  // Express 5 passes listen errors (e.g. EADDRINUSE) to this callback instead of
  // throwing. Ignoring the argument left a process that looked alive but served nothing.
  const server = app.listen({ port: env.port, backlog: 2048 }, (err) => {
    if (err) {
      console.error(`Cannot listen on port ${env.port}: ${err.code || err.message}`);
      process.exit(1);
    }
    console.log(`ShopSwift API running on port ${env.port} (${env.nodeEnv})`);
  });
  // keep idle connections open longer than the load balancer's idle timeout (Nginx/ALB
  // default 60s), so a traffic spike reuses connections instead of opening new ones at once
  server.keepAliveTimeout = 65 * 1000;
  server.headersTimeout = 66 * 1000;
  initSocket(server);

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received, shutting down gracefully...`);

    // safety net: never hang past the container's stop timeout
    setTimeout(() => {
      console.error('Graceful shutdown timed out, forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS).unref();

    // stop accepting new connections; in-flight requests are allowed to finish
    server.close(async () => {
      await Promise.allSettled([
        closeSocket(),
        mongoose.connection.close(),
        closeRedis(),
        closeQueues(),
      ]);
      console.log('Shutdown complete');
      process.exit(0);
    });
    // idle keep-alive sockets would otherwise hold server.close() open for up to 65s
    server.closeIdleConnections();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
