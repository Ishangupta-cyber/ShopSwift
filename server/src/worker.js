/**
 * Background worker: a separate process from the API (npm run worker).
 * Runs email jobs and flash-sale settlement jobs.
 * Scale it independently: run more workers when the queue backs up.
 */
import { UnrecoverableError, Worker } from 'bullmq';
import mongoose from 'mongoose';
import { connectDB } from './config/db.js';
import { closeRedis, connectRedis } from './config/redis.js';
import { env } from './config/env.js';
import { orderConfirmationEmail, orderStatusEmail } from './emails/templates.js';
import { Order } from './models/Order.js';
import './models/User.js'; // registers the model used by populate()
import { QUEUE_NAMES, redisOptionsFromUrl } from './queues/connection.js';
import { cleanupDemoOrders } from './services/demo.service.js';
import { settleOverdueSales, settleSale } from './services/flashSale.service.js';
import { sendMail } from './services/mailer.js';
import { invalidate } from './utils/cache.js';

if (!env.redis.url) {
  console.error('REDIS_URL is required to run the worker');
  process.exit(1);
}

const emailHandlers = {
  'order-confirmation': (order) => orderConfirmationEmail(order, order.user),
  'order-status': (order, data) => orderStatusEmail(order, order.user, data.status),
};

async function processEmail(job) {
  const build = emailHandlers[job.name];
  if (!build) throw new UnrecoverableError(`Unknown email job: ${job.name}`);

  const order = await Order.findById(job.data.orderId).populate('user', 'name email isDemo').lean();
  // nothing to retry if the order or user no longer exists
  if (!order?.user) throw new UnrecoverableError(`Order ${job.data.orderId} not found`);

  // shared demo accounts have no real inbox
  if (order.user.isDemo) return { to: order.user.email, subject: 'skipped (demo account)' };

  const email = build(order, job.data);
  await sendMail({ to: order.user.email, ...email }); // throws -> BullMQ retries with backoff
  return { to: order.user.email, subject: email.subject };
}

async function processFlashSale(job) {
  if (job.name !== 'settle') throw new UnrecoverableError(`Unknown flash-sale job: ${job.name}`);
  const result = await settleSale(job.data.saleId);
  if (!result.alreadySettled) await invalidate('products'); // product stock changed
  return result;
}

const SWEEP_EVERY_MS = 60 * 1000;
const DEMO_ORDER_TTL_MS = 30 * 60 * 1000; // demo orders are cancelled after 30 minutes
const SETTLE_GRACE_MS = 30 * 1000; // same grace as the API's scheduled settlement

async function sweepFlashSales() {
  try {
    const settled = await settleOverdueSales(SETTLE_GRACE_MS);
    for (const r of settled.filter((x) => !x.alreadySettled)) {
      console.log(`✔ sweep settled flash sale ${r.saleId}: ${r.sold} sold, ${r.unsold} returned to stock`);
    }
    if (settled.length) await invalidate('products');
  } catch (err) {
    console.warn('Flash-sale sweep failed:', err.message);
  }
  if (env.demo.enabled) {
    try {
      const n = await cleanupDemoOrders(DEMO_ORDER_TTL_MS);
      if (n) {
        console.log(`✔ cancelled ${n} expired demo order(s), stock returned`);
        await invalidate('products');
      }
    } catch (err) {
      console.warn('Demo cleanup failed:', err.message);
    }
  }
}

async function start() {
  await connectDB();
  await connectRedis(); // for cache invalidation after settlement

  const worker = new Worker(QUEUE_NAMES.emails, processEmail, {
    connection: { ...redisOptionsFromUrl(), maxRetriesPerRequest: null }, // required by BullMQ workers
    concurrency: 5,
    limiter: { max: 10, duration: 1000 }, // stay under the email provider's rate limit
  });

  const flashWorker = new Worker(QUEUE_NAMES.flashSales, processFlashSale, {
    connection: { ...redisOptionsFromUrl(), maxRetriesPerRequest: null },
    concurrency: 2,
  });
  flashWorker.on('completed', (job, r) =>
    console.log(
      r.alreadySettled
        ? `✔ flash sale ${job.data.saleId} already settled`
        : `✔ flash sale ${job.data.saleId} settled: ${r.sold} sold, ${r.unsold} returned to stock`
    )
  );
  flashWorker.on('failed', (job, err) => console.warn(`✖ settle ${job?.data.saleId} failed: ${err.message}`));

  worker.on('ready', () => console.log(`Worker ready (pid ${process.pid})`));
  worker.on('completed', (job, result) =>
    console.log(`✔ ${job.name} #${job.id} -> ${result.to}`)
  );
  worker.on('failed', (job, err) => {
    const attempts = job ? `${job.attemptsMade}/${job.opts.attempts}` : '';
    console.warn(`✖ ${job?.name} #${job?.id} failed (attempt ${attempts}): ${err.message}`);
  });
  worker.on('error', (err) => console.error('Worker error:', err.message));

  await sweepFlashSales(); // catch up on anything missed while the worker was down
  const sweepTimer = setInterval(sweepFlashSales, SWEEP_EVERY_MS);

  const shutdown = async (signal) => {
    console.log(`${signal} received, finishing active jobs...`);
    clearInterval(sweepTimer);
    await Promise.all([worker.close(), flashWorker.close()]); // waits for in-progress jobs
    await Promise.allSettled([mongoose.connection.close(), closeRedis()]);
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('Worker failed to start:', err);
  process.exit(1);
});
