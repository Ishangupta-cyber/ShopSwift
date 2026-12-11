import { createAdapter } from '@socket.io/redis-adapter';
import { Redis } from 'ioredis';
import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { stockStates } from '../services/flashSale.service.js';

/*
 * Live flash-sale stock over WebSockets.
 * Clients join a room per sale ("flash:<id>") and receive { saleId, remaining, version }
 * after every purchase. Clients drop updates with an older version (out-of-order delivery).
 * With the Redis adapter, an event emitted on one API instance reaches clients connected to any instance (needed behind the Nginx load balancer).
 */

let io = null;
let adapterClients = [];

const isObjectId = (v) => typeof v === 'string' && /^[a-f\d]{24}$/i.test(v);

export function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: env.clientUrl, credentials: true },
    serveClient: false,
  });

  if (env.redis.url) {
    const pub = new Redis(env.redis.url, { lazyConnect: false });
    const sub = pub.duplicate();
    const quiet = () => {}; // connection errors are already reported by the main Redis client
    pub.on('error', quiet);
    sub.on('error', quiet);
    adapterClients = [pub, sub];
    io.adapter(createAdapter(pub, sub));
  }

  io.on('connection', (socket) => {
    socket.on('flash:watch', async (saleIds) => {
      const ids = (Array.isArray(saleIds) ? saleIds : [saleIds]).filter(isObjectId).slice(0, 50);
      for (const id of ids) socket.join(`flash:${id}`);
      // send the current numbers right away so the client never shows stale data
      try {
        const states = await stockStates(ids);
        ids.forEach((id, i) => {
          if (states[i]) socket.emit('flash:stock', { saleId: id, ...states[i] });
        });
      } catch {
        /* Redis unavailable: the client keeps the value from the REST response */
      }
    });

    socket.on('flash:unwatch', (saleIds) => {
      for (const id of [].concat(saleIds).filter(isObjectId)) socket.leave(`flash:${id}`);
    });
  });

  return io;
}

export function emitStock(saleId, remaining, version) {
  io?.to(`flash:${saleId}`).emit('flash:stock', { saleId: String(saleId), remaining, version });
}

export async function closeSocket() {
  if (io) await new Promise((resolve) => io.close(() => resolve()));
  adapterClients.forEach((c) => c.disconnect());
}
